// Purpose: opt-in phase timers for the dispatch pipeline (tambor-54j.1)
//   — the per-dispatch cost breakdown of the chat-repo cold read §4.5/H1
//   (docs/reference/chat-repo-cold-read): handler · view derivation ·
//   reconcile/layout · paint · GC, buffered per dispatch and exposed as
//   plain data through drain().
// Responsibilities: the DispatchTiming record shape and phase names;
//   enable/disable (disable clears the buffer); begin(event) opens one
//   record per wire invocation and closes a still-open predecessor;
//   startSpan/endSpan bracket a measured region inside the open record;
//   finishDraw closes the record at the draw site that completes it;
//   drain() finalizes any open record and hands out buffered records.
//   The add-runtime-invalidation §4.0 counters (count/counters) extend
//   the same seam: cumulative derive/rebuild/draw counts since enable(),
//   bumped at the derive spans and the dom draw/rebuild sites, zero-cost
//   when off, exposed on the mount handle next to drawCount.
// Rationale: the doc proposes the split handler · view derivation ·
//   reconcile/layout · paint · GC; the actual boundaries live in the
//   code and are instrumented where they happen:
//   - handler + derive: the wire sites — Runtime.send (render/backend.ts),
//     makeHeadlessApp.send (app/app.ts), the SPA surface wire
//     (spa/mount.ts). Derive is view re-derivation (accumulated across
//     both the pre-dispatch derivation and any derivation feeding the
//     draw); handler is event routing plus intent application.
//   - reconcile_layout + paint: the backend draw sites — canvas.ts
//     (buffer clear/matrix = reconcile, rasterize = paint), dom.ts
//     (element-tree rebuild = reconcile; paint is the browser's, after
//     the call, so it reads 0 here), text.ts (grid allocation =
//     reconcile, cell painting = paint).
//   - GC: not instrumentable in the dispatch path — JavaScript exposes
//     no per-dispatch collector attribution. The field exists in the
//     shape (the §4.5 split is the API) and reads 0 until an external
//     meter (e.g. --expose-gc heap deltas over N dispatches) populates
//     it; populating it from inside the pipeline would need a semantics
//     change, so it is left as data.
//   Zero cost when off: every seam function returns immediately when
//   disabled — no clock reads, no allocation, no timers in the hot
//   path. Enabling is an explicit enable() call at the meter, not
//   env-polling per dispatch. Attribution is per wire invocation; an
//   app that routes one event through two wires produces two records.
//   A draw with no open record (resize, a draw after the record
//   closed) drops its timing rather than inventing a record; with more
//   than one dispatch in flight per frame the deferred canvas paint
//   attributes to the newest open record (one dispatch per frame is the
//   corpus constraint, so the approximation is rare by design). Records
//   buffer until drain() — a meter must drain; the buffer is bounded
//   only by that contract.
function freshCounts() {
    return { derive: 0, rebuild: 0, draw: 0 };
}
let counts = freshCounts();
let recording = false;
let open = null;
let spanPhase = null;
let spanT0 = 0;
const buffer = [];
// The host clock, resolved once: the Web performance clock when the
// host provides one (browser, Node), falling back to Date.now on
// exotic hosts. performance sits outside tsconfig's ES2022 lib, so the
// lookup is a cast rather than a global reference.
const clock = globalThis.performance ??
    { now: () => Date.now() };
function now() {
    return clock.now();
}
function freshPhases() {
    return { handler: 0, derive: 0, reconcile_layout: 0, paint: 0, gc: 0 };
}
/** Turn the timers on: the wire and draw seams begin buffering records. */
export function enable() {
    recording = true;
    buffer.length = 0;
    open = null;
    spanPhase = null;
    counts = freshCounts();
}
/** Turn the timers off and clear the buffer: the seams are no-ops again. */
export function disable() {
    recording = false;
    buffer.length = 0;
    open = null;
    spanPhase = null;
    counts = freshCounts();
}
/** Whether the timers are on. */
export function enabled() {
    return recording;
}
/**
 * Open one record for a wire invocation (a routed event). Closes a
 * still-open predecessor first, so records never merge. No-op when
 * disabled.
 */
export function begin(event) {
    if (!recording)
        return;
    if (open !== null) {
        buffer.push(freeze(open));
    }
    open = { event, phases: freshPhases() };
}
/**
 * Start a measured region (a phase span) inside the open record.
 * No-op when disabled, when no record is open, or when a span is
 * already open (spans do not nest).
 */
export function startSpan(phase) {
    if (!recording || open === null || spanPhase !== null)
        return;
    spanPhase = phase;
    spanT0 = now();
}
/**
 * Close the open span, accumulating its elapsed milliseconds into the
 * record (a phase may be marked by several spans, e.g. the two view
 * derivations of one routed event). No-op when nothing is open.
 */
export function endSpan() {
    if (!recording || open === null || spanPhase === null)
        return;
    open.phases[spanPhase] += now() - spanT0;
    spanPhase = null;
}
/**
 * Close the open record at the draw site that completes it. No-op when
 * disabled or when no record is open (a recordless draw — resize,
 * late repaint — records nothing).
 */
export function finishDraw() {
    if (!recording || open === null)
        return;
    buffer.push(freeze(open));
    open = null;
}
/**
 * Bump one of the opt-in counters (add-runtime-invalidation task 4.0).
 * No-op when disabled — zero cost in the hot path, like the spans.
 */
export function count(name) {
    if (!recording)
        return;
    counts[name] += 1;
}
/**
 * The cumulative derive/rebuild/draw counters since enable(), as one
 * frozen plain-data snapshot. Reads stay at their defaults (zeros)
 * while the counters are off and never throw.
 */
export function counters() {
    return Object.freeze({ ...counts });
}
/**
 * Finalize any open record, hand out the buffered records as frozen
 * plain data, and empty the buffer. A meter must drain: the buffer has
 * no other bound.
 */
export function drain() {
    if (recording && open !== null) {
        buffer.push(freeze(open));
        open = null;
        spanPhase = null;
    }
    const out = Object.freeze(buffer.slice());
    buffer.length = 0;
    return out;
}
function freeze(record) {
    return Object.freeze({
        event: record.event,
        phases: Object.freeze({ ...record.phases }),
    });
}
/** The module surface, importable as one value. */
export const phaseTimers = {
    enable,
    disable,
    enabled,
    begin,
    startSpan,
    endSpan,
    finishDraw,
    drain,
    count,
    counters,
};
