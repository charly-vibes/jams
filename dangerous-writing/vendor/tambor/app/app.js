// Purpose: the headless app wire — the e2e loop that routes an input
//   event through the view tree, hands the resulting intents to the
//   dispatcher (make-app applies them against the state), and triggers
//   exactly one repaint per routed event, including in raw mode.
// Responsibilities: makeHeadlessApp(options) wraps a make-app instance;
//   send(event) is one routed event: dispatch the current view tree,
//   apply any intents through the app dispatcher, and when a raw-mode
//   event yields no intents (a handler mutated external state and
//   returned nil) trigger one repaint anyway; render() is the current
//   view tree.
// Rationale: openspec/specs/example-counter/spec.md raw_mode_supported is the design
//   authority: "a handler that mutates external state and returns nil is
//   allowed in raw mode and triggers a repaint" — the no-framework
//   version of the counter example, where the view reads the atom at
//   render time like membrane's `#(my-app @counter-atom)` run loop.
//   The repaint is scheduled on the next animation frame through the
//   host capability query (typeof requestAnimationFrame), the same
//   boundary single_repaint pins for the dispatch path. An empty intent
//   list outside raw mode still triggers no repaint (empty_batch_noop).
//   No behavior beyond the corpus.
import { dispatch } from "../events/dispatch.js";
import { phaseTimers } from "../events/phase-timers.js";
import { makeApp } from "../effects/dispatch.js";
export function makeHeadlessApp(options) {
    const app = makeApp({
        view: options.view,
        ...(options.state !== undefined ? { state: options.state } : {}),
        ...(options.cell !== undefined ? { cell: options.cell } : {}),
    });
    return {
        // One routed event with the opt-in phase-timer seams (tambor-54j.1):
        // derive is the view derivation feeding the route, handler is the
        // routing plus the intent application; in raw mode the rAF repaint's
        // re-derivation closes the record. All seam calls are no-ops while
        // the timers are off.
        send(event) {
            phaseTimers.begin(event.type);
            phaseTimers.startSpan("derive");
            const view = app.view();
            phaseTimers.endSpan();
            phaseTimers.startSpan("handler");
            const intents = dispatch(view, event);
            if (intents.length > 0) {
                // the framework path: the batch applies in order and make-app
                // schedules exactly one repaint
                app.dispatch(intents);
            }
            phaseTimers.endSpan();
            if (intents.length === 0 && options.raw === true) {
                // raw mode: the handler may have mutated external state and
                // returned nil — still exactly one repaint
                scheduleRepaint(app);
            }
            // an empty batch outside raw mode triggers no repaint
            // (empty_batch_noop)
        },
        render: () => app.view(),
        getState: () => app.getState(),
    };
}
// The host capability query: repaints ride the host's animation frame
// when it provides one; a headless host without one repaints nothing.
// The repaint's view re-derivation is the closing derive span of the
// dispatch record when the timers are on (tambor-54j.1); the headless
// app has no backend draw, so the record closes here.
function scheduleRepaint(app) {
    if (typeof globalThis.requestAnimationFrame === "function") {
        globalThis.requestAnimationFrame(() => {
            phaseTimers.startSpan("derive");
            app.view();
            phaseTimers.endSpan();
            phaseTimers.finishDraw();
        });
    }
}
