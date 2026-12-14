// Purpose: the canvas backend — the default backend of the corpus, a
//   Canvas2D painter that renders view trees into an image buffer,
//   sizes its backing store by devicePixelRatio, coalesces repaints
//   per animation frame, normalises and forwards input in view space,
//   mirrors interactive nodes in an offscreen accessibility tree,
//   respects safe-area insets and hosts the app runtime wire.
// Responsibilities: the BackendContract services (draw, measureText,
//   indexForPosition, copyToClipboard, subscribe), attach(surface) for
//   the mounted-canvas behaviors (dpr sizing, css size, touch-action,
//   event listeners), requestDraw with raf coalescing, resize with
//   relayout and redraw, and the observable stack depth, draw count
//   and a11y tree the predicates read.
// Rationale: openspec/specs/backend-render/spec.md is the design authority. The
//   rasterization target is the module's own ImageBuffer through
//   image.ts's Painter — headless_render ("a view can be rendered to
//   an image buffer with no window and no mounted DOM") is the
//   canvas backend's native mode, and a mounted surface only adds the
//   backing attributes, css size, touch-action and listeners. The
//   drawing traversal covers the whole primitive_set, pushing and
//   popping one save/restore per wrapper so the stack balances
//   (transform_stack_balanced), and unknown node types fall back to
//   drawing their children. The dpr scale is the painter's base
//   matrix, so the backing store is css times dpr while the css size
//   and the coordinate space stay unchanged (dpr_scaled). No behavior
//   beyond the corpus.
import { Runtime, indexForPosition, measureUnit, Subscriptions, } from "./backend.js";
import { ImageBuffer, IDENTITY, Painter, matScale } from "./image.js";
import {} from "./domsim.js";
import { normalizeDOMEvent } from "./input.js";
import { phaseTimers } from "../events/phase-timers.js";
import { accessibilityTree } from "./a11y.js";
import { PAINTERS } from "./canvas-painters.js";
// The device pixel ratio default: the host's, or 1 headless.
function hostDpr() {
    const dpr = globalThis.devicePixelRatio;
    return typeof dpr === "number" && dpr > 0 ? dpr : 1;
}
export class CanvasBackend {
    containerSize;
    dpr;
    image;
    painter;
    a11y = [];
    drawCount = 0;
    runtime;
    subs = new Subscriptions();
    clipboard;
    measure;
    insets;
    surface;
    scheduled = false;
    last = null;
    constructor(options = {}) {
        this.containerSize = options.containerSize ?? [512, 512];
        this.dpr = options.dpr ?? hostDpr();
        this.clipboard = options.clipboard;
        this.measure = options.measure ?? measureUnit;
        this.insets = options.safeAreaInsets;
        const [w, h] = this.backingSize();
        this.image = new ImageBuffer(w, h);
        this.painter = new Painter(this.image);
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
    backingSize() {
        return [
            Math.round(this.containerSize[0] * this.dpr),
            Math.round(this.containerSize[1] * this.dpr),
        ];
    }
    // The save-stack depth after the last draw: pushes of transforms,
    // clips and styles minus pops (transform_stack_balanced).
    get stackDepth() {
        return this.painter.depth;
    }
    // draw(view): rasterize the tree into the image buffer. Every draw
    // clears first (two draws of the same view produce identical
    // pixels, draw_deterministic).
    draw(view) {
        // Phase-timer seams (tambor-54j.1, opt-in): the buffer clear and
        // matrix set are the reconcile/layout side of a draw, the
        // rasterization (including the safe-area clip and the a11y tree
        // derivation) is the paint side; the record closes here. All seam
        // calls are no-ops while the timers are off.
        this.last = view;
        this.drawCount++;
        phaseTimers.startSpan("reconcile_layout");
        this.image.clear();
        this.painter.setMatrix(matScale(IDENTITY, this.dpr, this.dpr));
        phaseTimers.endSpan();
        phaseTimers.startSpan("paint");
        this.painter.save();
        const insets = this.insets;
        if (insets) {
            // safe_area_respected: root content is inset by the insets and
            // clipped to the remaining box
            const [w, h] = this.containerSize;
            this.painter.scissor(insets.left, insets.top, Math.max(0, w - insets.left - insets.right), Math.max(0, h - insets.top - insets.bottom));
            this.painter.translate(insets.left, insets.top);
        }
        this.paintTree(view);
        this.painter.restore();
        this.a11y = accessibilityTree(view);
        phaseTimers.endSpan();
        phaseTimers.finishDraw();
        return this;
    }
    drawView() {
        if (this.runtime)
            this.draw(this.runtime.render());
    }
    // requestDraw: multiple repaint requests in one frame produce one
    // draw (raf_coalesced).
    requestDraw() {
        if (this.scheduled)
            return this;
        const raf = globalThis.requestAnimationFrame;
        if (typeof raf !== "function") {
            // headless host without frames: repaint immediately
            this.draw(this.last);
            return this;
        }
        this.scheduled = true;
        raf(() => {
            this.scheduled = false;
            this.draw(this.last);
        });
        return this;
    }
    // resize: a viewport change relayouts and redraws, passing the new
    // container size to the app (resize_redraws).
    resize(size) {
        this.containerSize = size;
        const [w, h] = this.backingSize();
        this.image = new ImageBuffer(w, h);
        this.painter.setBuffer(this.image);
        if (this.surface)
            this.syncSurface();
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
        // clipboard_service: writes where permitted
        this.clipboard?.writeText(text);
    }
    subscribe(fn) {
        return this.subs.subscribe(fn);
    }
    // attach: mount the canvas — backing attributes scaled by dpr, the
    // css size unchanged, computed touch-action none, and the event
    // listeners that normalise raw input into forwarded events.
    attach(surface) {
        this.surface = surface;
        this.syncSurface();
        const origin = () => {
            const r = surface.getBoundingClientRect();
            return [r.x, r.y];
        };
        const forward = (raw) => {
            const ev = normalizeDOMEvent(raw, origin());
            if (ev)
                this.deliver(ev);
        };
        surface.addEventListener("pointerdown", forward);
        surface.addEventListener("pointermove", forward);
        surface.addEventListener("pointerup", forward);
        surface.addEventListener("keydown", forward);
        surface.addEventListener("paste", forward);
    }
    syncSurface() {
        const surface = this.surface;
        if (!surface)
            return this;
        const [w, h] = this.containerSize;
        surface.attrs["width"] = Math.round(w * this.dpr);
        surface.attrs["height"] = Math.round(h * this.dpr);
        // the css size is unchanged (dpr_scaled)
        surface.style["width"] = `${w}px`;
        surface.style["height"] = `${h}px`;
        // the canvas disables browser panning and zoom so the router owns
        // touch (touch_action_none)
        surface.style["touchAction"] = "none";
        return this;
    }
    // One forwarded event: subscribers see it, the runtime routes it,
    // and a runtime redraw is scheduled on the next frame.
    deliver(event) {
        this.subs.emit(event);
        this.runtime?.send(event);
        if (this.runtime)
            this.requestDraw();
    }
    // The drawing traversal over the primitive_set.
    paintTree(view) {
        if (view == null)
            return this;
        if (Array.isArray(view)) {
            for (const child of view)
                this.paintTree(child);
            return this;
        }
        const node = view;
        const painter = PAINTERS[node.type];
        if (painter === undefined) {
            // unknown node types fall back to drawing their children
            // (primitive_set)
            for (const child of node.drawables ?? [])
                this.paintTree(child);
            return this;
        }
        painter(this.paintTree.bind(this), this.painter, node);
        return this;
    }
}
