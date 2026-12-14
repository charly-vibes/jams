// Purpose: effect.commits — the commit/publication machinery of a
//   dispatching app (split out of effects/dispatch.ts).
// Responsibilities: define the runtime-invalidation ChangeSet (known
//   keypaths vs the conservative unknown fallback) and the frozen
//   DispatchCommit (previousState, state, ChangeSet, sequence starting
//   at 1, strictly increasing); own per-dispatch change collection —
//   builtin path edits record their paths, custom effects flip the
//   ChangeSet to unknown — scoped so nested (synchronous) dispatches
//   each publish against their own collector; publish one frozen commit
//   per top-level dispatch and deliver it to subscribers in
//   registration order, isolating a throwing listener — later listeners
//   still receive the commit and the first error is re-thrown after the
//   delivery pass — while a dispatch made during delivery queues as its
//   own later commit.
// Rationale: openspec/specs/effect-dispatch/spec.md and the
//   add-runtime-invalidation change are the design authorities. This
//   module is publication-only: it never applies effects or schedules
//   repaints, so the dispatch loop (dispatch.ts) depends on it one-way.
//   The DispatchFn type is a type-only import — erased at runtime, so
//   no import cycle exists despite dispatch.ts re-exporting these
//   symbols for its existing importers.
// keypath steps unwrap to their bare keys so a one-keypath path reads
// as ["n"]; non-keypath navigators pass through untouched.
export function plainPath(path) {
    return path.map((step) => Array.isArray(step) && step[0] === "keypath" ? step[1] : step);
}
// Change collection is per top-level dispatch; the active dispatch sets
// it and restores the outer value in its finally, so nested (synchronous)
// dispatches each publish against their own collector.
let currentCollector = null;
/** the collector of the dispatch currently applying, if any */
export function activeCollector() {
    return currentCollector;
}
/** runs fn with collector active, restoring the outer collector afterwards */
export function scopedCollector(collector, fn) {
    const outerCollector = currentCollector;
    currentCollector = collector;
    try {
        return fn();
    }
    finally {
        currentCollector = outerCollector;
    }
}
// the ChangeSet freezes too (the commit freeze is shallow): the known
// paths array is COPIED so a listener cannot mutate the collector's
// live array through the published commit
function buildCommit(state, previousState, collector) {
    const changes = collector.unknownReason !== null
        ? Object.freeze({ kind: "unknown", reason: collector.unknownReason })
        : Object.freeze({ kind: "known", paths: Object.freeze([...collector.paths]) });
    // the applied batch rides the commit as frozen plain data
    // (add-gallery-inspector §1); absent for seams that never fill it
    const intents = collector.intents === undefined
        ? {}
        : { intents: Object.freeze([...collector.intents]) };
    return Object.freeze({
        previousState,
        state: state.getState(),
        changes,
        ...intents,
        sequence: state.sequence,
    });
}
// Throw isolation (add-runtime-invalidation task 2.3): a throwing
// listener does not prevent later listeners from receiving the commit —
// each delivery is wrapped, the FIRST error is collected, and it is
// re-thrown only after every listener was served (delivery order
// otherwise unchanged; no-op when nothing throws).
function deliverCommit(state, commit) {
    let firstError = null;
    // snapshot at dispatch start: unsubscribes during delivery affect
    // only the NEXT commit
    for (const listener of [...state.listeners]) {
        try {
            listener(commit);
        }
        catch (error) {
            firstError ??= { error };
        }
    }
    return firstError;
}
// a listener's reentrant dispatch lands as its own new commit with a
// strictly greater sequence
function drainPending(state) {
    while (state.pending.length > 0) {
        const next = state.pending.shift();
        state.getDispatch()(next.input, ...next.rest);
    }
}
// publishes the frozen commit after a top-level dispatch's effects
// apply, then delivers it to the snapshot of subscribers in
// registration order
function publishCommit(state, previousState, collector) {
    state.sequence += 1;
    const commit = buildCommit(state, previousState, collector);
    state.delivering = true;
    let firstError;
    let hasFirstError = false;
    try {
        const delivered = deliverCommit(state, commit);
        if (delivered !== null) {
            firstError = delivered.error;
            hasFirstError = true;
        }
    }
    finally {
        state.delivering = false;
    }
    // the drain runs before the collected error surfaces so a THROWING
    // reentrant effect cannot swallow firstError — the first collected
    // error surfaces even when the queue itself fails mid-drain (throw
    // isolation, task 2.3); the drain's own error surfaces only when no
    // listener error was collected
    let drainError = null;
    try {
        drainPending(state);
    }
    catch (error) {
        drainError = { error };
    }
    if (hasFirstError)
        throw firstError;
    if (drainError !== null)
        throw drainError.error;
}
// subscription takes effect immediately; an unsubscribe made during
// delivery affects only the NEXT commit (delivery snapshots the list)
function subscribeListener(listeners, listener) {
    listeners.push(listener);
    return () => {
        const index = listeners.indexOf(listener);
        if (index !== -1)
            listeners.splice(index, 1);
    };
}
/**
 * The per-app commit stream: sequence, subscriber list, delivery pass
 * and the reentrant-dispatch queue. `getState` reads the app's current
 * state at publish time; `getDispatch` yields the app's outer dispatch,
 * which drains the pending queue after delivery.
 */
export function makeCommitStream(getState, getDispatch) {
    // runtime-invalidation: per-app commit sequence starting at 1; a
    // dispatch made during delivery queues as its own later commit
    // (strictly increasing sequences, no deadlock)
    const state = {
        sequence: 0,
        delivering: false,
        listeners: [],
        pending: [],
        getState,
        getDispatch,
    };
    return {
        publish: (previousState, collector) => publishCommit(state, previousState, collector),
        subscribe: (listener) => subscribeListener(state.listeners, listener),
        isDelivering: () => state.delivering,
        enqueue: (input, rest) => {
            state.pending.push({ input, rest });
        },
    };
}
