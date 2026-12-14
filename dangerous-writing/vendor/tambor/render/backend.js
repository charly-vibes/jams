// Purpose: the backend contract the three backends implement, plus the
//   services they share — text measurement, text hit-testing, the
//   clipboard handle, input subscription and the app runtime wire.
// Responsibilities: the BackendContract interface (draw, measureText,
//   indexForPosition, copyToClipboard, subscribe), Font and Insets
//   types, the unit measure (one cell per character), the shared
//   indexForPosition over a measure function, the shared
//   subscription set, and the runtime that routes forwarded events
//   through the app view and hands the intents to the handler.
// Rationale: openspec/specs/backend-render/spec.md is the design authority —
//   backend_contract ("a backend implements draw(view),
//   measureText(text, font), indexForPosition(font, text, x, y),
//   copyToClipboard(s), and an input subscription"),
//   text_backend_metrics ("the text backend treats one cell as one
//   unit of width and height"), index_for_position_inverse and
//   backends_swappable. The index over per-glyph cumulative widths is
//   monospace-equivalent: the cell containing x, clamped to 0..len, so
//   positions left of the first glyph give 0 and beyond the last give
//   len. No behavior beyond the corpus.
import { dispatch } from "../events/dispatch.js";
import { phaseTimers } from "../events/phase-timers.js";
import { defaultHandler, } from "../effects/dispatch.js";
// The unit measure: one cell per character (text_backend_metrics),
// scaled by the font's size.
export function measureUnit(text, font) {
    const size = font === undefined || font === null ? 1 : font.size;
    return [text.length * size, size];
}
// indexForPosition over a measure function: the glyph cell containing
// x, clamped to 0..len(text) (index_for_position_inverse: monotone in
// x, left of the first glyph is 0, beyond the last is len).
export function indexForPosition(measure, font, text, x, 
// single-line hit-testing: y does not move the index
_y) {
    const chars = [...text];
    const len = chars.length;
    let acc = 0;
    let index = 0;
    for (let i = 0; i < len; i++) {
        const w = measure(chars[i], font)[0];
        if (x >= acc + w) {
            acc += w;
            index = i + 1;
        }
        else {
            break;
        }
    }
    return index;
}
export class Runtime {
    state;
    opts;
    containerSize;
    clipboard;
    constructor(opts, containerSize, clipboard) {
        this.opts = opts;
        this.state = opts.state;
        this.containerSize = containerSize;
        this.clipboard = clipboard;
    }
    // The current view tree with the container size in the render
    // context, the same placement make-app uses.
    render() {
        const view = this.opts.view;
        if (!view)
            return [];
        const context = {};
        const size = this.containerSize();
        if (size !== undefined)
            context["stretch/container-size"] = size;
        return view(this.state, context);
    }
    // Route one forwarded event: dispatch → intents → handler batch.
    // Phase-timer seams (tambor-54j.1, opt-in): derive is the view
    // re-derivation feeding the route, handler is the routing plus the
    // intent application; the record closes at the backend's draw. All
    // seam calls are no-ops while the timers are off.
    send(event) {
        if (!this.opts.view)
            return;
        phaseTimers.begin(event.type);
        phaseTimers.startSpan("derive");
        const view = this.render();
        phaseTimers.endSpan();
        phaseTimers.startSpan("handler");
        const intents = dispatch(view, event);
        if (intents.length === 0) {
            phaseTimers.endSpan();
            return;
        }
        const ctx = {
            backend: {
                containerSize: this.containerSize(),
                copyToClipboard: (text) => this.clipboard()?.writeText(text),
            },
        };
        const handler = this.opts.handler ?? defaultHandler;
        this.state = handler(this.state, intents, ctx);
        phaseTimers.endSpan();
    }
}
// The subscription set the backends share: every subscriber sees every
// forwarded event, in order.
export class Subscriptions {
    subs = new Set();
    subscribe(fn) {
        this.subs.add(fn);
        return () => {
            this.subs.delete(fn);
        };
    }
    emit(event) {
        for (const fn of [...this.subs])
            fn(event);
    }
}
