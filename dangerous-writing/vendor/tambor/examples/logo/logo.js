// Purpose: the example.logo demo app (tambor-y9d.2) — the wanna-chat
//   Logo world rebuilt on the real library: a live world whose state is
//   plain data and whose view re-derives from
//   `fold(entries[0..cursor])` every render.
// Responsibilities: the LogoState shape (src, entries, cursor, late?,
//   dialect, err, sel) and initial data; the run/clear handlers as per-app
//   registry entries (makeOpsApp — never the global registry); the
//   select-path effect entry routing through select.ts (tambor-y9d.6);
//   the killable Worker run boundary (tambor-y9d.10): run parks the
//   candidate as a typed running outcome and the off-thread reply is
//   applied by the typed apply (run.ts), with the in-thread fallback for
//   Worker-less hosts; CURSOR/SRC/LATE paths; the pure view — the canvas
//   (canvas.ts: trace segments, turtle marker, halo handles), the
//   inspector pane (inspector.ts), the time-travel slider bound to the
//   cursor, the ◀ ▶ stepper buttons, the example and procedure buttons,
//   the corpus textarea bound to src, the run-outcome/error label, the
//   empty-world procedure placeholder wrapped into stage-wide labels
//   (views/fit.ts) — and the corpus App wire (view/dispatch/getState)
//   over makeOpsApp for mountDemo.
// Rationale: the wanna-chat session demo (insights/dynamic-environment.md)
//   is the design authority for the fold/liveness semantics;
//   openspec/specs/interop-model/spec.md governs the per-app seam
//   (ops_bound_to_app: the registry is constructor state, never module
//   state) and openspec/specs/example-todo/spec.md the textarea and
//   wrapOn wiring the SPA runs through. All widgets are corpus
//   components: slider, textarea, buttons returning effect vectors.
//   Corpus labels are single-line (tambor-0rp), so the placeholder line
//   that outgrew the 300 px stage becomes several labels rather than a
//   CSS patch; fittedLabels measures against the renderer's own measure.
import { makeOpsApp } from "../../interop/app.js";
import { makeRunner } from "./worker-client.js";
import { applyRun, outcomeLabel, startRun, stopLogo, } from "./run.js";
import { makeRegistry } from "../../interop/seam.js";
import { button, label as labelNode, } from "../../views/model.js";
import { verticalLayout } from "../../views/layout.js";
import { slider } from "../../components/numeric/slider.js";
import { call, render } from "../../model/component.js";
import { textarea } from "../../components/textarea/textarea.js";
import { initialTextareaExtra } from "../../components/textarea/edit.js";
import { derive, EXAMPLES, EXAMPLES_ES, procText, } from "./interpreter.js";
import { selectLogo, } from "./select.js";
import { logoCanvas } from "./canvas.js";
import { inspectorPane } from "./inspector.js";
import { fittedLabels } from "../../views/fit.js";
// runLogo moved to run.ts (the typed outcome module) — re-exported here so
// the demo's public surface keeps its shape (tambor-y9d.10).
export { runLogo } from "./run.js";
export const LOGO_TITLE = "tambor logo";
export function logoState() {
    return {
        src: EXAMPLES["spiral"],
        entries: [],
        cursor: 0,
        "late?": false,
        dialect: "en",
        err: "",
        outcome: { kind: "idle" },
        runId: 0,
        "slider-mdown?": false,
        sel: null,
    };
}
// The paths the demo edits. The demo runs on the ops seam (makeOpsApp):
// there a path is a plain array of host-data steps, carried opaquely by
// the corpus components and applied directly by seamSet/seamUpdate —
// the keypath navigator form belongs to the global-dispatch tier
// (interop-model: paths are host data, passed untouched).
const step = (...steps) => steps;
export const SRC_PATH = step("src");
export const CURSOR_PATH = step("cursor");
export const LATE_PATH = step("late?");
export const DIALECT_PATH = step("dialect");
export const SLIDER_MDOWN_PATH = step("slider-mdown?");
// clear: the world is empty again (and any run outcome with it).
export function clearLogo(s) {
    return { ...s, entries: [], cursor: 0, err: "", outcome: { kind: "idle" } };
}
// The per-app registry: run/stop/run-applied and clear, closed over per
// app (ops_bound_to_app — never a global registration). `hooks` is the
// cell createLogoApp fills with the runner wiring; `worker` selects the
// off-thread park-and-apply path vs the in-thread fallback.
export function logoRegistry(hooks, worker) {
    const r = makeRegistry();
    r.set("run", (state) => startRun(state, hooks.current, worker));
    r.set("stop", (state) => {
        hooks.current.stop();
        return stopLogo(state);
    });
    r.set("run-applied", (state, ...args) => applyRun(state, (args[0] ?? null)));
    r.set("clear", (state) => clearLogo(state));
    // the select-path effect: the carried path is data, applied by the
    // pure toggle handler — never imperative mutation
    r.set("select", (state, ...args) => selectLogo(state, (args[0] ?? null)));
    return r;
}
// The demo app on the corpus wire: view/dispatch/getState, dispatch
// routed through the per-app ops seam.
export function createLogoApp() {
    // the runner: Worker-backed where the host has one, the bounded
    // in-thread fallback otherwise (graceful degradation — tambor-y9d.10)
    const runner = makeRunner();
    // the hooks cell: filled after opsApp exists so the launch hook can
    // dispatch the worker's reply back through the same per-app seam
    const hooks = { current: { launch: () => { }, stop: () => { } } };
    const opsApp = makeOpsApp({ state: logoState(), registry: logoRegistry(hooks, runner.worker) });
    // the app object is built before the hooks so the async worker reply
    // can route through the demo's OWN dispatch (the host-visible apply
    // path the mount wraps — tambor-a45): it applies outside the event
    // wire; only a public dispatch re-draws.
    const app = {
        view: () => logoView(opsApp.getState(), {}),
        dispatch: (batch, ...rest) => {
            void rest;
            opsApp.dispatch(batch);
        },
        getState: () => opsApp.getState(),
        // the demo's own lane store (ops-app is the interop seam, not an
        // effects.makeApp, so it carries no lane of its own)
        getLane: () => lane,
        // no subscribe member: ops-app publishes no commits (no
        // effects.makeApp seam); the mount treats absence as the
        // documented no-op (subscribe is OPTIONAL on App)
    };
    const lane = {};
    hooks.current = {
        launch: (req) => {
            void runner.run(req).then((resp) => app.dispatch([["run-applied", resp]]), () => app.dispatch([["run-applied", null]]));
        },
        stop: () => runner.terminate(),
    };
    return app;
}
function emptyWorld() {
    return derive([], false);
}
// A button whose click returns the one effect vector its arguments
// spell (an IntentList: the list containing that vector).
function fxButton(text, ...vector) {
    return button(text, () => [vector]);
}
// The time-travel row: ◀ / slider / ▶ / "cursor/entries".
function timeTravel(s) {
    const n = s.entries.length;
    return verticalLayout([
        fxButton("◀", "set", CURSOR_PATH, Math.max(0, s.cursor - 1)),
        render(call(slider, {
            num: s.cursor,
            min: 0,
            max: n,
            "integer?": true,
            "mdown?": s["slider-mdown?"],
            "max-width": 150,
            $num: CURSOR_PATH,
            "$mdown?": SLIDER_MDOWN_PATH,
        })),
        fxButton("▶", "set", CURSOR_PATH, Math.min(n, s.cursor + 1)),
        labelNode(`${s.cursor}/${n}`),
    ]);
}
// The editor: example loaders, the src textarea, the error label.
function editor(s, focus) {
    const shown = s.dialect === "es" ? EXAMPLES_ES : EXAMPLES;
    const examples = Object.keys(shown).map((k) => fxButton(k, "set", SRC_PATH, shown[k]));
    const errLabel = s.err.length === 0 ? null : verticalLayout(fittedLabels(s.err));
    const ta = textarea({
        text: s.src,
        textPath: SRC_PATH,
        extraPath: TEXTAREA_EXTRA_PATH,
        focus,
        state: initialTextareaExtra(),
        font: null,
        indexForPosition: () => 0,
        now: 0,
    });
    return verticalLayout([
        verticalLayout(examples),
        ta,
        errLabel,
    ]);
}
export const TEXTAREA_EXTRA_PATH = step("::extra", "logo-src");
// The procedure row: every definition loads back into the editor.
// The empty-world placeholder is wider than the 300 px stage, and a
// corpus label is single-line by definition, so it rides as several
// labels — the same words, stacked where the one label sat.
function procsRow(w) {
    const names = Object.keys(w.procs);
    const btns = names.map((k) => fxButton(`${k} ✎`, "set", SRC_PATH, procText(k, w.procs[k])));
    const none = verticalLayout(fittedLabels("None yet — define one with to name :arg … end."));
    return names.length === 0 ? none : btns;
}
// The world is never stored — re-derived every render.
export function logoView(s, context = {}) {
    const focus = context.focus ?? null;
    let w;
    let err = s.err;
    try {
        w = derive(s.entries.slice(0, s.cursor), s["late?"], s.dialect);
    }
    catch (e) {
        w = emptyWorld();
        err = err.length === 0 ? (e instanceof Error ? e.message : String(e)) : err;
    }
    const lateLabel = `Late binding: ${s["late?"] ? "on" : "off"}`;
    return verticalLayout([
        labelNode(LOGO_TITLE),
        logoCanvas(s, w),
        inspectorPane(s, w),
        timeTravel(s),
        editor(s, focus),
        verticalLayout([
            fxButton("Run", "run"),
            fxButton("Stop", "stop"),
            fxButton("Clear world", "clear"),
            fxButton(lateLabel, "set", LATE_PATH, !s["late?"]),
            fxButton(s.dialect === "es" ? "English" : "Español", "set", DIALECT_PATH, s.dialect === "es" ? "en" : "es"),
        ]),
        outcomeLabel(s.outcome, err),
        procsRow(w),
    ]);
}
