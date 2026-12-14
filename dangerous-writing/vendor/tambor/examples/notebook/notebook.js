// Purpose: the B9 reactive notebook demo app (tambor-54j.9) — the
//   handler + app wire over notebook-state.ts and notebook-view.ts:
//   every edit/slider-move launches the killable Worker run, every
//   reply applies through the same dispatch (the tambor-a45 lesson:
//   the async apply must route through the app's own dispatch so the
//   mount re-draws it).
// Responsibilities: NotebookHooks (the launch/kill cell the app fills
//   after construction — the logo.ts precedent); notebookHandler — the
//   makeApp handler that routes textarea editing intents through
//   applyTextareaIntents (text changes mark the cell dirty and launch;
//   cursor moves don't), recognizes sliders-path updates as slider
//   moves, applies the structural ops (+cell/+chain/+fan/+heavy/mode/
//   kill/reset) and the run-applied reply (merge by touched — untouched
//   values keep their IDENTITY; stale replies ignored; a killed reply
//   marks dirty ?? added with the typed killed error); applyRunReply;
//   launch (runId monotonic + pending bookkeeping); createNotebookApp —
//   the gallery-mountable App with the Worker-backed runner.
// Rationale: handlers are pure state transitions plus the ONE launch
//   side effect (the reply comes back through dispatch, never through
//   a render-time mutation). The merge-by-touched contract is what
//   keeps the incremental identity reuse true at app level even though
//   the Worker boundary clones every reply. Runtime.send is never
//   used — everything rides app.dispatch so the mount's draw wire and
//   the registry-aware dispatcher stay the only paths.
import { defaultHandler } from "../../effects/dispatch.js";
import { applyTextareaIntents } from "../../components/textarea/edit.js";
import { KILLED_MESSAGE, } from "./worker-client.js";
import { sliderIdOf, } from "./notebook-state.js";
// Launch one run: bump runId, record pending, hand the request to the
// runner. The reply applies later through ["run-applied", resp].
export function launch(s, hooks, dirty, added) {
    const runId = s.runId + 1;
    const req = {
        id: runId,
        cells: s.cells,
        sliders: s.sliders,
        prev: s.out,
        dirty,
    };
    hooks.current.launch(req);
    return { ...s, runId, pending: { dirty, added }, err: "" };
}
// The text path an editing intent carries (insert-text's path sits at
// position 2; the other text ops carry it at 1).
function textPathOf(effect) {
    return effect[0] === "insert-text" ? effect[2] : effect[1];
}
// The seq-nth index in a path (the cell position a textarea edits).
function seqIndexOf(path) {
    if (!Array.isArray(path))
        return null;
    for (const step of path) {
        if (Array.isArray(step) && step[0] === "seq-nth") {
            const idx = step[1];
            if (typeof idx === "number")
                return idx;
        }
    }
    return null;
}
// A text edit: apply the editing intent, then re-run the edited cell
// (clearing its moved slider value — the artifact's edit rule).
export function applyEdit(s, effect, hooks) {
    const next = applyTextareaIntents(s, [effect]).state;
    const idx = seqIndexOf(textPathOf(effect));
    if (idx === null)
        return next;
    const id = next.cells[idx]?.id;
    if (id === undefined)
        return next;
    const sliders = { ...next.sliders };
    delete sliders[id];
    return launch({ ...next, sliders }, hooks, [id], []);
}
// A slider move: apply the update builtin, then re-run that slider's
// cell (the only dirty seed — the incremental contraction).
export function applySliderMove(s, effect, ctx, hooks) {
    const next = defaultHandler(s, [effect], ctx);
    const id = sliderIdOf(effect[1]);
    if (id === null)
        return next;
    return launch(next, hooks, [id], []);
}
// The run reply: merge by touched (identity preserved for untouched
// cells), refresh info/stats, clear pending. Stale replies (a superseded
// run's) are ignored; the killed failure marks dirty ?? added.
export function applyRunReply(s, resp) {
    if (s.pending === null || resp.id !== s.runId)
        return s;
    if (!resp.ok) {
        if (resp.message === KILLED_MESSAGE)
            return markKilled(s);
        return { ...s, err: resp.message, pending: null };
    }
    const out = { ...s.out };
    for (const id of resp.touched) {
        const e = resp.out[id];
        if (e !== undefined)
            out[id] = e;
    }
    return {
        ...s,
        out,
        info: resp.info,
        stats: { ran: resp.ran, total: s.cells.length, ms: resp.ms },
        pending: null,
    };
}
// A killed run: the cells it was going to (re)compute report the typed
// killed error; every other value keeps its previous entry — the
// notebook stays consistent and usable (commit 2's contract).
function markKilled(s) {
    const ids = s.pending?.dirty ?? s.pending?.added ?? [];
    const out = { ...s.out };
    for (const id of ids)
        out[id] = { err: KILLED_MESSAGE };
    return { ...s, out, pending: null };
}
// The demo app wire lives on the intents side of the seam; re-exported
// here so the gallery and tests keep one import path.
export { createNotebookApp } from "./notebook-intents.js";
