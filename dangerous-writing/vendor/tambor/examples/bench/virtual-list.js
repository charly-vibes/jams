// Purpose: the virtual-list benchmark app (tambor-54j.8.2) — a 10k-row
//   list whose rows are derived from the index (the raw stream is never
//   stored: the state is the summary triple count + offset + mode),
//   mounted as an ordinary gallery demo through the same makeApp/SPA
//   mount path as every other corpus app.
// Responsibilities: VirtualListState (count, offset, mode),
//   LIST_COUNT_PATH/OFFSET_PATH/MODE_PATH, the op builders — drawAll /
//   windowAll (10k items, whole-view vs windowed mode), scrollRows
//   (+1 row, the measured op) — and virtualListView: a two-row control
//   stack (draw strategies over the scroll op) above the mode's body.
// Rationale: no benchmark-specific fast paths: every op is an ordinary
//   ["update", …] intent applied by the registry-aware dispatcher. The
//   whole-view mode is the honest failing-before meter (tambor-54j.8.2):
//   every scroll op re-derives and re-draws all 10k rows — the same
//   whole-view redraw the notebook-chain-200 finding names as the
//   dominant cost, at 50× the card count. The windowed mode draws only
//   the visible window through the components.virtual_list component
//   (src/components/virtual_list). The offset is the scroll position in
//   pixels — rows * pitch — in BOTH modes, so the same +1-row op drives
//   both bodies and the component's $offset wheel binding stays
//   pixel-consistent. Rows are label text derived from the index — no
//   list is ever materialised in state, which is the windowing
//   acceptance from the component side too.
import { button, label as labelNode, spacer, height, translate, } from "../../views/model.js";
import { horizontalLayout, verticalLayout } from "../../views/layout.js";
import { makeApp } from "../../effects/dispatch.js";
import { render, call } from "../../model/component.js";
import { virtualList, windowSummary } from "../../components/virtual_list/index.js";
import { VIEWPORT } from "../../spa/viewport.js";
// The bench's row count: one draw op materialises this many rows.
export const LIST_COUNT = 10000;
// The row gap (the layout gap the whole-view stack uses).
export const ROW_GAP = 1;
// The paths the op buttons update.
export const LIST_COUNT_PATH = [["keypath", "count"]];
export const OFFSET_PATH = [["keypath", "offset"]];
export const MODE_PATH = [["keypath", "mode"]];
// The demo's initial state: zero rows at offset 0, whole-view mode —
// the draw op is the measured setup.
export function virtualListState() {
    return { count: 0, offset: 0, mode: "full" };
}
// The drawn row: one label carrying the index — derived from the
// index, never stored.
function rowLabel(i) {
    return labelNode(`row ${i}`);
}
// The row pitch: the measured label height plus the layout gap, so a
// one-row scroll moves the same distance in both modes.
export function rowPitch() {
    return height(rowLabel(0)) + ROW_GAP;
}
// Draw all: the count becomes the full list size in whole-view mode.
export function drawAll() {
    return LIST_COUNT;
}
// One row further: the measured op (+1 row on the offset, exactly the
// state transition a scroll gesture produces — the offset is pixels,
// so one row is one pitch).
export function scrollRows(rows) {
    return (old) => old + rows * rowPitch();
}
// The whole-view body: every row drawn, translated by the offset —
// re-derived whole on every op (the honest whole-view measure,
// form-200's weak-spot shape at 10k; the translate mirrors what the
// scrollview assembly does, so both modes make the same state
// transition visible).
function wholeView(state) {
    const readout = labelNode(`drawn ${state.count}`);
    const rows = verticalLayout(range(state.count).map(rowLabel)) ?? [];
    const scrolled = translate(0, -state.offset, rows);
    const body = [readout, spacer(0, 10), scrolled];
    return (verticalLayout(body) ?? readout);
}
// The control stack shared by both modes: the two draw strategies (the
// measured setup ops) on the first row and the scroll op both modes
// measure on the second. The rows are stacked rather than laid side by
// side because the single row measured 326px — beyond the 300px bench
// container (add-demo-visual-polish); every button and handler is
// unchanged, only the row break moves.
function controlsRow(state) {
    const scrollOp = () => [["update", OFFSET_PATH, scrollRows(1)]];
    const drawOp = (mode) => [
        ["update", LIST_COUNT_PATH, drawAll],
        ["update", MODE_PATH, () => mode],
        ["update", OFFSET_PATH, () => 0],
    ];
    const drawRow = horizontalLayout([
        button("Draw all 10k", () => drawOp("full")),
        spacer(5, 0),
        button("Window 10k", () => drawOp("window")),
    ]);
    const scrollRow = horizontalLayout([
        button("Scroll down", scrollOp),
        ...(state.mode === "window" ? [spacer(5, 0)] : []),
    ]);
    return (verticalLayout([drawRow, scrollRow]) ?? labelNode(""));
}
// The windowed body: the components.virtual_list component drawing
// only the rows intersecting the viewport, over the same summaries.
// The readout's from/at lines are ratios of the row pitch — the first
// window index and the offset in rows — so they are metric-independent
// guards (a dropped op or a mode flip changes them). The component's
// wrap nodes are event wrappers the layout geometry cannot measure, so
// the measurable head stack (controls + readout) is laid out normally
// and the component is translated below it.
function windowedView(state) {
    const pitch = rowPitch();
    const controls = controlsRow(state);
    const lineH = height(labelNode("window"));
    const headH = height(controls) + 10 + lineH;
    const viewport = [VIEWPORT[0], VIEWPORT[1] - headH - 10];
    const summary = windowSummary(state.count, pitch - ROW_GAP, ROW_GAP, state.offset, viewport[1]);
    const readout = labelNode(`window from ${summary.first} at ${Math.round(state.offset / pitch)}`);
    const head = (verticalLayout([controls, spacer(0, 10), readout]) ?? readout);
    const component = render(call(virtualList, {
        count: state.count,
        "row-height": pitch - ROW_GAP,
        gap: ROW_GAP,
        "scroll-bounds": viewport,
        offset: [0, state.offset],
        row: rowLabel,
        $offset: OFFSET_PATH,
    }));
    return [head, translate(0, headH + 10, component)];
}
// The virtual-list view: the control stack over the mode's body.
export function virtualListView(state) {
    if (state.mode === "window")
        return windowedView(state);
    const controls = controlsRow(state);
    const stack = [controls, spacer(0, 10), wholeView(state)];
    return (verticalLayout(stack) ?? controls);
}
// The integers 0..n-1, ascending.
function range(n) {
    return Array.from({ length: n }, (_, i) => i);
}
// The bench app: the ordinary registry-aware makeApp mount, the same
// shape gallery.ts's demos use — no benchmark-specific path.
export function createVirtualListApp() {
    return makeApp({
        view: (state) => virtualListView(state),
        state: virtualListState(),
        backend: { containerSize: VIEWPORT },
    });
}
