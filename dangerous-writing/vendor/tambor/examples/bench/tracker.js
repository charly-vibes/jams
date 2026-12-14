// Purpose: the BZ4 tracker benchmark app (tambor-54j.16) — a Jira-like
//   board over 5 000 issues in five columns, mounted as an ordinary
//   gallery demo through the same makeApp/SPA mount path as every
//   other corpus app.
// Responsibilities: TrackerState wrapper + TRACKER_PATH and the op
//   intents — seedTracker (the untimed setup), moveNaive/moveWindow
//   (the §4.3 rendering-every-row hazard vs the virtual-window
//   candidate), filterNaive/filterMemo (the recomputed-filters hazard
//   vs the memoised-derived-paths candidate) and editOptimistic — plus
//   trackerView (two control rows, the fitted status labels, the
//   five-column board packed into bands) and createTrackerApp.
// Rationale: the op strategies live in tracker-board.ts as pure
//   functions over plain state; this file is only the view. Every
//   button is an ordinary ["update", …] intent applied by the
//   registry-aware dispatcher — drag-drop is simulated as the move-one
//   op the harness replays as a click. The board renders
//   state.drawIds (the plots-precedent draw-in-state), so the naive
//   and candidate ops differ only in what they put there; the status
//   line (counts + revision checksum) is the no-op guard both variants
//   must leave identical. The 44 px touch floor grew every control
//   row, so the drawn surface now fits the stage by composition: the
//   status string becomes several labels (fittedLabels keeps the same
//   words) and the five columns pack into horizontal bands measured
//   against the viewport, each band stacked inside the root.
import { button, label as labelNode, spacer, width, } from "../../views/model.js";
import { horizontalLayout, verticalLayout } from "../../views/layout.js";
import { fittedLabels, packRows } from "../../views/fit.js";
import { makeApp } from "../../effects/dispatch.js";
import { VIEWPORT } from "../../spa/viewport.js";
import { COLUMN_KEYS, editOptimistic, filterMemo, filterNaive, moveNaive, moveWindow, seedTracker, statusLine, trackerState, } from "./tracker-board.js";
// The whole-state path: one op moves/issues/edits and redraws together
// (the stream-dashboard shape).
export const TRACKER_PATH = [];
// The demo's initial state: an empty board — seeding is the untimed
// setup op.
export function trackerDemoState() {
    return trackerState();
}
// The op intents, as ordinary update intents over the whole state.
const SEED_INTENT = [["update", TRACKER_PATH, () => seedTracker()]];
const MOVE_NAIVE_INTENT = [["update", TRACKER_PATH, moveNaive]];
const MOVE_WINDOW_INTENT = [["update", TRACKER_PATH, moveWindow]];
const FILTER_NAIVE_INTENT = [["update", TRACKER_PATH, filterNaive]];
const FILTER_MEMO_INTENT = [["update", TRACKER_PATH, filterMemo]];
const EDIT_INTENT = [["update", TRACKER_PATH, editOptimistic]];
// One op button: an ordinary handler returning its plain-data update.
function opButton(text, intent) {
    return button(text, () => intent);
}
// One board column: the header label (the column's true count) over
// the drawn issue rows (all of them, or the window slice — whatever
// the op put in drawIds).
function boardColumn(key, state, col) {
    const header = labelNode(`${key} ${state.columns[col]?.length ?? 0}`);
    const rows = (state.drawIds[col] ?? []).map((id) => {
        const issue = state.issues[id];
        return labelNode(`#${id} v${issue?.version ?? 0}`);
    });
    const body = [header, ...rows];
    return (verticalLayout(body) ?? header);
}
// The one-pixel gap the layout combinators insert between siblings:
// band packing counts it so a band's drawn width cannot exceed the
// stage by its internal gaps alone.
const BOARD_GAP = 1;
// The board: the five columns, packed into horizontal bands whose
// measured width (column plus the inter-column gap) fits the viewport,
// with the bands stacked — same model, same column contents, just
// reflowed for the post-44 px stage.
function board(state) {
    const columns = COLUMN_KEYS.map((key, c) => boardColumn(key, state, c));
    const bands = packRows(columns, (column) => width(column) + BOARD_GAP, VIEWPORT[0]);
    const bandRows = bands.map((band) => horizontalLayout(band, BOARD_GAP) ?? labelNode("no board"));
    return (verticalLayout(bandRows, BOARD_GAP) ??
        labelNode("no board"));
}
// The tracker view: the control rows, the fitted status labels, then
// the board — a pure function of the plain-data state.
export function trackerView(state) {
    const row1 = horizontalLayout([
        opButton("Seed", SEED_INTENT),
        spacer(5, 0),
        opButton("Move naive", MOVE_NAIVE_INTENT),
        spacer(5, 0),
        opButton("Move window", MOVE_WINDOW_INTENT),
    ]);
    const row2 = horizontalLayout([
        opButton("Filter naive", FILTER_NAIVE_INTENT),
        spacer(5, 0),
        opButton("Filter memo", FILTER_MEMO_INTENT),
        spacer(5, 0),
        opButton("Opt edit", EDIT_INTENT),
    ]);
    const body = [
        row1,
        spacer(0, 4),
        row2,
        spacer(0, 4),
        ...fittedLabels(statusLine(state)),
        spacer(0, 4),
        board(state),
    ];
    return (verticalLayout(body) ?? row1);
}
// The bench app: the ordinary registry-aware makeApp mount, the same
// shape gallery.ts's demos use — no benchmark-specific path.
export function createTrackerApp() {
    return makeApp({
        view: (state) => trackerView(state),
        state: trackerDemoState(),
        backend: { containerSize: VIEWPORT },
    });
}
