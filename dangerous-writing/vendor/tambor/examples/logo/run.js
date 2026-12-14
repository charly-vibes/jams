// Purpose: the typed run outcome of the example.logo demo (tambor-y9d.10) —
//   a run is a discriminated union in the demo state (idle → running →
//   ok/failed/terminated), surfaced as a distinct label by the view, so a
//   killed run is a typed state, never a silent freeze.
// Responsibilities: the RunOutcome union; RunHooks (the launch/stop hooks
//   the registry closes over — the worker lives in createLogoApp's wiring);
//   runLogo (the in-thread fallback: append the editor source and validate,
//   or record the failure); startRun (worker mode: park the run as running
//   and hand the request to the launch hook; fallback: the sync runLogo
//   path); applyRun (the typed apply — ok appends and moves the cursor,
//   failed records the message, a stale reply is ignored by its echoed id);
//   stopLogo (running → terminated only); outcomeLabel (the status/error
//   lines the view renders, word-wrapped to the stage width).
// Rationale: per the typed-outcome lens (wanna) the Worker boundary must
//   return typed answers — terminate() kills the spinning worker and the
//   state records the kill. The interpreter fold itself stays pure: these
//   handlers are plain state → state functions plus the two hooks; the
//   sync fallback keeps today's bounded behavior for hosts without a
//   Worker (tests, jsdom) so the demo degrades, never hangs. Corpus labels
//   are single-line, so every outcome branch runs through fittedLabels: a
//   long terminated or interpreter message becomes stacked labels inside
//   the 300 px root instead of one label escaping it. The terminated amber
//   is darkened enough to clear the 4.5:1 AA floor on the white shell.
import { derive } from "./interpreter.js";
import { WORKER_BUDGET } from "./worker-main.js";
import { fittedLabels } from "../../views/fit.js";
import { verticalLayout } from "../../views/layout.js";
import { label as labelNode, withColor } from "../../views/model.js";
// The error label's color (moved from logo.ts — the label lives here now).
const ERROR = [0.7, 0.149, 0.118];
// The terminated-run label's color: amber, distinct from a red failure,
// darkened to ≈6.9:1 on white so the ink clears the AA floor.
const KILLED = [0.55, 0.28, 0];
// run: keep entries[0..cursor], append the editor source, validate by
// deriving, move the cursor to the end — or record the typed failure
// without touching entries (the in-thread fallback path).
export function runLogo(s) {
    const entries = [
        ...s.entries.slice(0, s.cursor),
        { text: s.src },
    ];
    try {
        derive(entries, s["late?"], s.dialect);
        return { ...s, entries, cursor: entries.length, err: "", outcome: { kind: "ok" } };
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { ...s, err: msg, outcome: { kind: "failed", message: msg } };
    }
}
// run, worker mode: park the candidate run as a typed running outcome and
// hand the request to the launch hook — the entry is appended only by the
// typed apply, so an infinite loop never reaches the fold in-thread.
export function startRun(s, hooks, worker) {
    if (!worker)
        return runLogo(s);
    const runId = s.runId + 1;
    const req = {
        id: runId,
        entries: [...s.entries.slice(0, s.cursor), { text: s.src }],
        late: s["late?"],
        dialect: s.dialect,
        budget: WORKER_BUDGET,
    };
    hooks.launch(req);
    return { ...s, runId, err: "", outcome: { kind: "running" } };
}
// The typed apply: the worker's reply either appends the entry (ok — the
// program was validated off-thread), records the failure, or is ignored
// (stale: its id no longer matches the state's run id).
export function applyRun(s, resp) {
    if (resp === null || resp.id !== s.runId)
        return s;
    if (!resp.ok) {
        return { ...s, err: resp.message, outcome: { kind: "failed", message: resp.message } };
    }
    const entries = [
        ...s.entries.slice(0, s.cursor),
        { text: s.src },
    ];
    return { ...s, entries, cursor: entries.length, outcome: { kind: "ok" } };
}
// stop: a running run becomes a typed terminated outcome — the host has
// (or will) kill the worker; anything else is untouched.
export function stopLogo(s) {
    return s.outcome.kind === "running" ? { ...s, outcome: { kind: "terminated" } } : s;
}
// The status/error label: running and terminated get their own typed
// labels; otherwise today's error label (blank filler when clean). Every
// branch is fitted, and the ink rides each fitted LINE (never the stack):
// a with-color wrapper around a group sizes itself from the stage
// percentage rules and shifts the whole demo below the fold.
export function outcomeLabel(o, err) {
    if (o.kind === "running") {
        const text = "running — off-thread; Stop kills it";
        return verticalLayout(fittedLabels(text)) ?? labelNode(text);
    }
    if (o.kind === "terminated") {
        const text = "terminated — the runaway program was killed";
        const lines = fittedLabels(text).map((line) => withColor(KILLED, line));
        return verticalLayout(lines) ?? labelNode(text);
    }
    const text = err.length === 0 ? " " : err;
    const lines = fittedLabels(text).map((line) => withColor(ERROR, line));
    return verticalLayout(lines) ?? labelNode(text);
}
