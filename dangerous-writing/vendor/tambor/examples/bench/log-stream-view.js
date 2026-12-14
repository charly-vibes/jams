// Purpose: the drawn half of the log-stream benchmark app (tambor-54j.17
//   BZ5) — the view and the makeApp mount, split from log-stream.ts's
//   state/ops half to stay inside the pretender file budget.
// Responsibilities: opButton/controlRow (the ingest/search buttons),
//   logStreamView (summary lines, match sample, fixed-height ring
//   window, the naive corpus's unbounded label stack) and
//   createLogStreamApp (the ordinary registry-aware makeApp mount).
// Rationale: openspec/specs/components-ring_buffer/spec.md is the
//   design authority for the bounded store this view rides; the drawn
//   window is newestSeries (only the newest WINDOW_DRAWN lines drawn —
//   the fixed-height candidate half of BZ5).
import { button, label as labelNode, spacer, } from "../../views/model.js";
import { horizontalLayout, verticalLayout } from "../../views/layout.js";
import { makeApp } from "../../effects/dispatch.js";
import { VIEWPORT } from "../../spa/viewport.js";
import { newestSeries } from "../../components/ring_buffer/ring_buffer.js";
import { LINES_PATH, RING_APPEND_PATH, RING_NEXT_PATH, SEARCH_ALL_PATH, SEARCH_RING_PATH, TOTAL_PATH, WINDOW_DRAWN, appendNaiveOp, logStreamState, ringAppendOp, ringNextTick, searchAllOp, searchRingOp, summaryLines, totalTick, } from "./log-stream.js";
// One op button: an ordinary handler returning its plain-data updates.
function opButton(text, intents) {
    return button(text, () => intents);
}
// The ingest/search buttons, two per row: four buttons overflow the
// 300px viewport's single row and the real-text-metric layout then
// diverges from the in-process replay coordinates the bench points
// resolve from (the drive.ts divergence note) — a two-row control
// keeps every drawn button under the point its scan computes. The
// search buttons ingest-then-search: one click is one stream cycle
// (batch lands, then the scan runs), so the scan covers the fresh
// batch too.
function controlRow() {
    const ingest = horizontalLayout([
        opButton("Append 250", [
            ["update", LINES_PATH, appendNaiveOp],
            ["update", TOTAL_PATH, totalTick],
        ]),
        spacer(5, 0),
        opButton("Ring append 250", [
            ["update", RING_APPEND_PATH, ringAppendOp],
            ["update", RING_NEXT_PATH, ringNextTick],
            ["update", TOTAL_PATH, totalTick],
        ]),
    ]);
    const search = horizontalLayout([
        opButton("Search all", [
            ["update", LINES_PATH, appendNaiveOp],
            ["update", TOTAL_PATH, totalTick],
            ["update", SEARCH_ALL_PATH, searchAllOp],
        ]),
        spacer(5, 0),
        opButton("Search ring", [
            ["update", RING_APPEND_PATH, ringAppendOp],
            ["update", RING_NEXT_PATH, ringNextTick],
            ["update", TOTAL_PATH, totalTick],
            ["update", SEARCH_RING_PATH, searchRingOp],
        ]),
    ]);
    return (verticalLayout([ingest, search]) ?? ingest);
}
// The log-stream view: the control row, then the summary lines, the
// match sample, the fixed-height ring window, and the naive corpus's
// full (unbounded — the failure the scenario measures) label stack.
export function logStreamView(state) {
    const summaries = summaryLines(state).map((text) => labelNode(text));
    const matches = state.results.sample.map((line) => labelNode(`match ${line.id} — ${line.msg}`));
    const window = newestSeries(state.ring, WINDOW_DRAWN).map((line) => labelNode(`kept ${line.id} — ${line.msg}`));
    const body = state.lines.map((line) => labelNode(line.msg));
    const head = [...summaries, ...matches, ...window];
    const stack = [...head, ...body];
    const controls = controlRow();
    return (verticalLayout([controls, spacer(0, 10), ...stack]) ??
        controls);
}
// The bench app: the ordinary registry-aware makeApp mount, the same
// shape gallery.ts's demos use — no benchmark-specific path.
export function createLogStreamApp() {
    return makeApp({
        view: (state) => logStreamView(state),
        state: logStreamState(),
        backend: { containerSize: VIEWPORT },
    });
}
