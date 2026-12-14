// Purpose: the dom backend — the accessible, selectable-text backend:
//   it renders view trees as real DOM elements and shares the canvas
//   backend's input normalisation and backend services.
// Responsibilities: the BackendContract services, draw(view) building
//   an element tree under its root element with the whole-view identity
//   short-circuit and the per-frame render hint (add-runtime-invalidation),
//   attach(surface) wiring the same listeners, resize redrawing, and the
//   runtime wire. draw() bumps the opt-in §4.0 counters: draw on every
//   draw, rebuild only when the element tree is rebuilt.
// Rationale: openspec/specs/backend-render/spec.md is the design authority. The dom
//   backend draws "accessible, selectable text": labels become text
//   nodes, buttons become real button elements (natively accessible
//   and focusable), rectangles become styled divs, and wrappers nest
//   containers; unknown node types fall back to drawing their children
//   (primitive_set). Drawing produces elements — no pixels — so only
//   measureText and drawing differ between the backends
//   (backends_swappable). Input normalisation is the shared
//   normalizeDOMEvent (input_forwarded). No behavior beyond the corpus.
import { bounds, isElem } from "../views/model.js";
import { Runtime, indexForPosition, measureUnit, Subscriptions, } from "./backend.js";
import { SimElement } from "./domsim.js";
import { isKeyed, keyedInner } from "../views/nodes.js";
import { normalizeDOMEvent } from "./input.js";
import { phaseTimers } from "../events/phase-timers.js";
import { ambientScheme } from "../ui/ambient-theme.js";
import { buildArrayChildren } from "./dom-reuse.js";
import { buildArc, buildPath } from "./dom-painters-svg.js";
import { buildButton, buildChildrenOf, buildImage, buildLabel, buildRectangle, buildTextCursor, buildTextSelection, buildTranslate, buildWithStyle, buildWrapperWithColor, buildWrapperWithStrokeWidth, settleFillExtents, } from "./dom-painters.js";
// The 1px pre-scale grid (cellScale > 1, tambor#1): text renders at 1px
// so the scale(k) wrapper shows one readable cell per unit, and button
// chrome is zeroed because browser-intrinsic padding/border/background
// would inflate the cell grid past the layout math.
function clampCell(el, tag) {
    el.style["font-size"] = "1px";
    if (tag === "button") {
        el.style["border"] = "0";
        el.style["background"] = "transparent";
    }
    return el;
}
// Pointer positions arrive in real px (the scaled surface's rect is
// bounds×k) and routing is in unit space — divide the coordinates back;
// wheel deltas are also device px per tick, so they divide too. Events
// without coordinates (keyboard, clipboard) pass through untouched.
function unscaleEvent(ev, k) {
    if (ev.pos === undefined && ev.delta === undefined)
        return ev;
    return {
        ...ev,
        ...(ev.pos !== undefined ? { pos: [ev.pos[0] / k, ev.pos[1] / k] } : {}),
        ...(ev.delta !== undefined
            ? { delta: [ev.delta[0] / k, ev.delta[1] / k] }
            : {}),
    };
}
export class DomBackend {
    containerSize;
    root;
    drawCount = 0;
    cellScale;
    runtime;
    subs = new Subscriptions();
    clipboard;
    measure;
    make;
    // the persistent scale(k) wrapper under the root (cellScale > 1)
    cellWrap;
    // Whole-view short-circuit state (add-runtime-invalidation §3): the
    // last drawn view identity plus the ambient conditions it was drawn
    // under; every draw re-records them, a hintless draw clears the
    // scheme so the next hinted draw cannot skip on stale ambience.
    lastView = null;
    // Seeded from the ambient scheme (not null): the mount's initial draw
    // is hintless, and a null seed would make the first hinted wire draw —
    // whose scheme IS the ambient one — mismatch and rebuild for nothing.
    lastScheme = ambientScheme();
    lastSize = null;
    // Per-child reuse state (tasks 3.5/3.6): the previous frame's
    // Elem→range map (swapped after every build).
    reusePrev = new WeakMap();
    keyedPrev;
    // §5.1: boxes a matching keyed path kept (the draw swap keeps these)
    keptContainers = new Set();
    reuseDisabled = true;
    // The current frame's render hint (see FrameHint): undefined until
    // the spa mount sets it for the next wire draw.
    frameHint;
    constructor(options = {}) {
        this.containerSize = options.containerSize ?? [512, 512];
        this.clipboard = options.clipboard;
        this.measure = options.measure ?? measureUnit;
        this.cellScale = options.cellScale ?? 1;
        const baseMake = options.createElement ?? ((tag) => new SimElement(tag));
        // the clamp: at cellScale > 1 every drawn element renders on the 1px
        // pre-scale grid (the wrapper scales it back up) — text at 1px and
        // zeroed button chrome, so browser-intrinsic sizes cannot inflate the
        // cell grid (tambor#1)
        this.make =
            this.cellScale === 1
                ? baseMake
                : (tag) => clampCell(baseMake(tag), tag);
        this.root = this.make("div");
        // Anchor the drawn tree inside the mount container (tambor-0rp): the
        // emission is absolutely positioned, so without this the translate
        // wrappers anchor to the document and demo content escapes #app.
        this.root.style["position"] = "relative";
        if (options.view) {
            this.runtime = new Runtime({
                view: options.view,
                ...(options.state !== undefined ? { state: options.state } : {}),
                ...(options.handler !== undefined
                    ? { handler: options.handler }
                    : {}),
            }, () => this.containerSize, () => this.clipboard);
        }
    }
    // draw(view): rebuild the element tree under the root.
    // Phase-timer seam (tambor-54j.1, opt-in): the rebuild is the
    // reconcile/layout side of a draw and closes the record; the paint
    // phase reads 0 here — the dom backend produces elements, the
    // browser paints after the call (see phase-timers.ts header). The
    // seam calls are no-ops while the timers are off.
    draw(view) {
        this.drawCount++;
        // Opt-in counters (add-runtime-invalidation §4.0): every draw, a
        // rebuild only when the tree actually rebuilds. No-ops when off.
        phaseTimers.count("draw");
        const hint = this.frameHint; // whole-view short-circuit below
        const skip = this.shouldSkipDraw(view, hint);
        this.lastView = view;
        // A hintless draw (mount's initial draw, non-wire callers) carries
        // no scheme: PRESERVE the last ambience (never reset to null), or
        // the first hinted wire draw always mismatches.
        this.lastScheme = hint?.scheme ?? this.lastScheme;
        this.lastSize = [this.containerSize[0], this.containerSize[1]];
        if (skip) {
            phaseTimers.finishDraw();
            return this;
        }
        // Per-child reuse gate (task 3.6): unknown/hintless frames
        // disable splicing for this build.
        this.reuseDisabled =
            hint === undefined || hint.changes.kind !== "known";
        phaseTimers.startSpan("reconcile_layout");
        phaseTimers.count("rebuild");
        // §5.1: build while the previous frame stays attached (a pre-build
        // clear drops focus before the keyed splice could keep it)
        const target = this.cellTarget(view);
        const previous = [...target.children];
        this.keptContainers = new Set();
        this.build(view, target);
        for (const old of previous)
            if (!this.keptContainers.has(old))
                target.removeChild(old);
        phaseTimers.endSpan();
        phaseTimers.finishDraw();
        return this;
    }
    // Whole-view identity short-circuit (add-runtime-invalidation §3):
    // identity-equal view + no overlay + no lane movement + unchanged
    // scheme/size + known ChangeSet; unknown forces the rebuild (never
    // stale), a hintless draw never skips.
    shouldSkipDraw(view, hint) {
        return (hint !== undefined &&
            hint.changes.kind === "known" &&
            hint.overlayNull &&
            hint.lane[0] === 0 &&
            hint.lane[1] === 0 &&
            hint.scheme === this.lastScheme &&
            this.lastView === view &&
            this.lastSize !== null &&
            this.lastSize[0] === this.containerSize[0] &&
            this.lastSize[1] === this.containerSize[1]);
    }
    // The build target: the anchored root at cellScale 1, else the
    // persistent scale(k) wrapper (root sized bounds(view)×k, tambor#1);
    // geometry stays in unit space, the transform does all the scaling.
    cellTarget(view) {
        if (this.cellScale === 1)
            return this.root;
        // The stage reserves the drawn extent (bounds×k); backend-only
        // shapes (which build an empty box) keep the container extent.
        const [w, h] = isElem(view) ? bounds(view) : this.containerSize;
        this.root.style["width"] = `${w * this.cellScale}px`;
        this.root.style["height"] = `${h * this.cellScale}px`;
        let wrap = this.cellWrap;
        if (wrap === undefined) {
            wrap = this.make("div");
            wrap.style["transform-origin"] = "0px 0px";
            this.cellWrap = wrap;
        }
        wrap.style["transform"] = `scale(${this.cellScale})`;
        wrap.style["width"] = `${w}px`;
        wrap.style["height"] = `${h}px`;
        // no wrap pre-clear: the draw swaps the old frame out after the
        // build (see draw) so splices move focused elements, not detach them
        this.root.appendChild(wrap);
        return wrap;
    }
    drawView() {
        if (this.runtime)
            this.draw(this.runtime.render());
    }
    // resize: a viewport change relayouts and redraws (resize_redraws).
    resize(size) {
        this.containerSize = size;
        this.drawView();
        return this;
    }
    measureText(text, font) {
        return this.measure(text, font);
    }
    indexForPosition(font, text, x, y) {
        return indexForPosition(this.measure, font, text, x, y);
    }
    copyToClipboard(text) {
        this.clipboard?.writeText(text);
    }
    subscribe(fn) {
        return this.subs.subscribe(fn);
    }
    // attach: the same raw-event wiring the canvas backend mounts.
    attach(surface) {
        const origin = () => {
            const r = surface.getBoundingClientRect();
            return [r.x, r.y];
        };
        const forward = (raw) => {
            const ev = normalizeDOMEvent(raw, origin());
            if (ev)
                this.deliver(this.cellScale === 1 ? ev : unscaleEvent(ev, this.cellScale));
        };
        surface.addEventListener("pointerdown", forward);
        surface.addEventListener("pointermove", forward);
        surface.addEventListener("pointerup", forward);
        surface.addEventListener("keydown", forward);
        surface.addEventListener("paste", forward);
    }
    // One forwarded event: subscribers see it, the runtime routes it.
    deliver(event) {
        this.subs.emit(event);
        this.runtime?.send(event);
        if (this.runtime)
            this.drawView();
    }
    // The element-building traversal (primitive_set): one builder per
    // drawable type; unknown node types draw their children.
    build(view, parent) {
        if (view == null)
            return this;
        // One ctx per root build: the mutable style field threads the
        // with-style mode down the subtree (tambor-0rp — a fresh ctx per
        // recursion would drop it); fills settle once attached.
        const ctx = {
            make: (tag) => this.make(tag),
            build: (v, p) => this.buildWith(ctx, v, p),
            style: undefined,
            stroke: undefined,
            strokeWidth: undefined,
            fills: [],
            reusePrev: this.reuseDisabled
                ? undefined
                : this.reusePrev,
            reuseNext: new WeakMap(),
            reuseUsed: new Set(),
            keyedPrev: this.reuseDisabled ? undefined : this.keyedPrev,
            keyedNext: new Map(), keyedPath: [], keyedEnterIndex: 0,
            keptContainers: this.keptContainers,
        };
        this.buildWith(ctx, view, parent);
        // the tree is attached bottom-up, so percentage sizes only resolve
        // now (see settleFillExtents)
        settleFillExtents(ctx);
        // this frame's ranges feed the next build's reuse (task 3.5); the
        // keyed container records swap alongside them
        this.reusePrev = ctx.reuseNext;
        this.keyedPrev = ctx.keyedNext;
        return this;
    }
    buildWith(ctx, view, parent) {
        if (view == null)
            return this;
        if (Array.isArray(view)) {
            // bare sequence: box anchors the children (tambor-0rp); the body
            // lives in dom-reuse.ts with the keyed records (ap8 §2)
            buildArrayChildren(ctx, view, parent);
            return this;
        }
        // keyed wrapper: unwrapped BEFORE dispatch (output-equality, no el)
        if (isKeyed(view))
            return this.buildWith(ctx, keyedInner(view), parent);
        const node = view;
        const builder = BUILDERS[node.type];
        if (builder === undefined) {
            buildChildrenOf(ctx, node, parent);
            return this;
        }
        builder(ctx, node, parent);
        return this;
    }
}
// One builder per drawable type; the pass-through types (with-style,
// with-stroke-width, handler) just build their children. The painters live
// in dom-painters.ts (tambor-0rp split): every emission is absolutely
// positioned at its containing origin so the DOM composites like the canvas
// backend (bare groups superimpose; translate carries the coordinates).
const BUILDERS = {
    label: buildLabel,
    button: buildButton,
    rectangle: buildRectangle,
    "rounded-rectangle": buildRectangle,
    translate: buildTranslate,
    spacer: () => { },
    rotate: buildWrapperWithColor,
    scale: buildWrapperWithColor,
    scissor: buildWrapperWithColor,
    "with-color": buildWrapperWithColor,
    "with-style": buildWithStyle,
    "with-stroke-width": buildWrapperWithStrokeWidth,
    handler: buildChildrenOf,
    "text-selection": buildTextSelection,
    "text-cursor": buildTextCursor,
    image: buildImage,
    arc: buildArc,
    path: buildPath,
};
