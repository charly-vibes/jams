// Purpose: the Worker-boundary client of the example.logo demo
//   (tambor-y9d.10) — spawn the killable off-thread run, or degrade to the
//   in-thread interpreter when the host has no Worker.
// Responsibilities: the structural WorkerLike seam (no lib.dom — the core
//   stays DOM-free); makeRunner — a Worker-backed runner when the host has
//   a Worker constructor (browsers; node >= 12 harnesses), the in-thread
//   fallback otherwise; the fallback answers the same
//   Promise<RunResponse> contract but bounds the run at the in-thread
//   STEP_BUDGET, so a runaway errors instead of freezing; per-id reply
//   routing so a superseded run's late reply resolves only its own
//   promise; the load-failure downgrade — if the worker asset never loads
//   (a deploy without the worker chunk), in-flight runs resolve as typed
//   failures and later runs use the bounded fallback, so the demo never
//   sticks in a silent running state.
// Rationale: per the typed-outcome lens (wanna) the boundary never freezes —
//   the caller gets a typed answer either way. Graceful degradation keeps
//   the jsdom/node demo harnesses (no Worker global) on today's sync
//   behavior. build:spa emits the worker as a second bundled entry
//   (dist/worker.js, tambor-amb) and the client constructs the Worker
//   against that emitted asset name relative to the bundled spa.js — a
//   Pages deploy carries the killable worker instead of 404-ing it into
//   the silent fallback; the onerror downgrade stays as the safety net
//   for any future deploy that ships the SPA without the worker chunk.
import { STEP_BUDGET } from "./interpreter.js";
import { runProgram } from "./worker-main.js";
// The Worker-backed runner: in-flight requests are routed by their echoed
// id, so a second Run supersedes the first without cross-resolving. If the
// worker fails to load (a deploy that ships no worker asset), every
// in-flight run resolves as a typed failure carrying its own request id —
// the typed apply turns it into a failed outcome, never a stuck running
// state — and the runner permanently downgrades to the bounded in-thread
// fallback (graceful degradation all the way down).
export function makeWorkerRunner(W, URLC) {
    let w;
    try {
        // import.meta.url is the bundler-resolved module address; reached
        // structurally (the ES2022 lib has no ImportMeta.url declaration)
        const here = import.meta.url;
        // the asset name build:spa emits (demo-dist/worker.js) — add-spa-
        // delivery: splitting puts this client in chunks/<demo>-<hash>.js,
        // while the worker entries keep stable demo-dist root names, so
        // resolve against the chunk's PARENT (the demo-dist root), not the
        // chunk address itself
        const root = here.replace(/\/chunks\/[^/]*$/, "/");
        w = new W(new URLC("./worker.js", root), { type: "module" });
    }
    catch {
        return null; // construction can fail even where Worker exists
    }
    const fallback = threadRunner();
    let dead = false;
    const pending = new Map();
    w.onmessage = (e) => {
        const r = e.data;
        pending.get(r.id)?.(r);
        pending.delete(r.id);
    };
    w.onerror = () => {
        dead = true;
        const msg = "logo worker failed to load — runs are bounded in-thread";
        for (const [id, resolve] of pending)
            resolve({ id, ok: false, message: msg });
        pending.clear();
    };
    return {
        worker: true,
        run: (req) => {
            if (dead)
                return fallback.run(req);
            return new Promise((resolve) => {
                pending.set(req.id, resolve);
                w.postMessage(req);
            });
        },
        terminate: () => {
            w.terminate();
        },
    };
}
// The in-thread fallback: same contract, bounded by the interpreter's own
// step budget — a runaway program is a typed failure, never a frozen host.
function threadRunner() {
    return {
        worker: false,
        run: (req) => Promise.resolve(runProgram({ ...req, budget: STEP_BUDGET })),
        terminate: () => { },
    };
}
/** The demo's runner: Worker-backed when the host offers one, the bounded
 * in-thread fallback otherwise (graceful degradation — tambor-y9d.10). */
export function makeRunner() {
    const W = globalThis.Worker;
    const URLC = globalThis.URL;
    if (W !== undefined && URLC !== undefined) {
        const w = makeWorkerRunner(W, URLC);
        if (w !== null)
            return w;
    }
    return threadRunner();
}
