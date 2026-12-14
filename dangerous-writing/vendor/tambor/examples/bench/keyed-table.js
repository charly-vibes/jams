// Purpose: the keyed-table benchmark app (tambor-yx8) — B1 of the bench
//   core suite: a js-framework-benchmark-style table over 1000 keyed
//   rows, mounted as an ordinary gallery demo through the same
//   makeApp/SPA mount path as every other corpus app.
// Responsibilities: KeyedRow/KeyedTableState, keyedTableState (empty
//   rows), KEYED_ROWS_PATH, keyedTableView (three bands of op buttons
//   over the row stack), and the op builders — buildRows (1000 fresh
//   rows), replaceEveryTenth (10% relabel), swapFirstTwo (2-row swap),
//   insertFirst (fresh row at the front, the B2 mid-list churn op),
//   removeEveryHundredth (~10 rows), appendRows (1k more rows).
// Rationale: no benchmark-specific fast paths: the view is a pure
//   function of plain state and every op is an ordinary ["update", …]
//   intent applied by the registry-aware dispatcher — the same
//   plain-data edit shape the todo example's add-todo uses
//   (src/examples/todo/todo.ts). Rows are keyed by id and each drawn
//   label carries "row <id> — <label>", so the real DOM the backend
//   emits reflects the row identity the ops mutate; the demo starts
//   with empty rows so a "Build 1000" click is the measured creation
//   op (scenario keyed-table-build) and the ops scenario runs after an
//   untimed build (scenario keyed-table-ops).
//
//   Row labels render through the public memo component
//   (components.memo, tambor-54j.8.4): the row-label subtree is keyed
//   on the row object's identity, and the ops preserve the identity of
//   every row they don't touch (structural sharing), so a whole-view
//   re-derive after an op rebuilds only the changed rows' labels.
//
//   The controls stack in bands rather than one row: the drawn stage is
//   300 px wide, and after the 44 px button floor (add-demo-visual-
//   polish) the five-button row measured 488 px, so consecutive ops
//   pair into bands that each fit — still plain horizontalLayout rows
//   in one verticalLayout, so the click targets and their order are the
//   ones the bench scenarios bind by button text.
import { button, keyed, label as labelNode, spacer, translate, } from "../../views/model.js";
import { horizontalLayout } from "../../views/layout.js";
import { height, origin } from "../../views/geometry.js";
import { makeApp } from "../../effects/dispatch.js";
import { memo } from "../../components/memo/memo.js";
import { VIEWPORT } from "../../spa/viewport.js";
// The path the op buttons update.
export const KEYED_ROWS_PATH = [["keypath", "rows"]];
// The demo's initial state: zero rows — building them is the measured op.
export function keyedTableState() {
    return { rows: [] };
}
// The integers 0..n-1, ascending.
function range(n) {
    return Array.from({ length: n }, (_, i) => i);
}
// The largest id already in use (−1 when empty), so fresh ids never
// collide with rows still on screen after an append or rebuild.
function maxId(rows) {
    return rows.reduce((max, row) => Math.max(max, row.id), -1);
}
// Fresh rows labelled "row <n>" (js-framework-benchmark's create 1,000
// rows): ids continue after anything already present.
export function buildRows(current) {
    const start = maxId(current) + 1;
    return range(1000).map((i) => ({ id: start + i, label: `row ${start + i}` }));
}
// Replace every 10th row's label (js-framework-benchmark's partial
// update): ~10% of the table relabelled, ids untouched.
export function replaceEveryTenth(rows) {
    return rows.map((row, i) => i % 10 === 9 ? { ...row, label: "!!!" } : row);
}
// Swap the first two rows (js-framework-benchmark's swap rows).
export function swapFirstTwo(rows) {
    if (rows.length < 2)
        return rows;
    const [a, b, ...rest] = rows;
    return [b, a, ...rest];
}
// Insert one fresh row at the FRONT (js-framework-benchmark's insert
// row first): a NEW id at position 0 shifts every existing row's
// position — the mid-list insert the B2 baseline exists to measure
// (the positional rule rebuilds every row at and after the insert;
// keyed matching builds only the fresh row). Every existing row object
// is preserved untouched (structural sharing).
export function insertFirst(rows) {
    const id = maxId(rows) + 1;
    return [{ id, label: `row ${id}` }, ...rows];
}
// Remove every 100th row: ~10 of the 1000 rows leave the table.
export function removeEveryHundredth(rows) {
    return rows.filter((_, i) => i % 100 !== 99);
}
// Append 1,000 more rows (js-framework-benchmark's append).
export function appendRows(rows) {
    const start = maxId(rows) + 1;
    const extra = range(1000).map((i) => ({
        id: start + i,
        label: `row ${start + i}`,
    }));
    return [...rows, ...extra];
}
// One op button: an ordinary handler returning its plain-data update.
function opButton(text, op) {
    return button(text, () => [["update", KEYED_ROWS_PATH, op]]);
}
// The drawn row: one label carrying the row's id and label, inside a
// mutable translate wrapper — labelNode deep-freezes its node, so the
// per-frame y offset (written by keyedTableView's stack accumulate)
// lands on the unfrozen wrapper; the keyed wrapper's inner element
// stays identity-stable across frames.
function rowLabel(row) {
    return {
        type: "translate",
        x: 0,
        y: 0,
        drawable: labelNode(`row ${row.id} — ${row.label}`),
    };
}
// The memoized row label: keyed on the row object's identity, so an
// op that preserves a row's object (every row the ops don't touch)
// skips the label derive. Created once — the memoized function owns
// the cache; the view body stays a pure function of state.
const rowNode = memo(rowLabel);
// The keyed-table view: the control bands, a spacer, then the row stack.
// The buttons' update intents route through the app's dispatcher; the
// rows are plain labels — pure view, no state of their own.
//
// The ops split, in order, into bands of at most two buttons: the
// single five-button row measured 488 px against the 300 px stage once
// the 44 px button floor landed (add-demo-visual-polish). Each pair
// fits (208 px, 202 px) and the tail button stands alone (92 px);
// three in a band would miss by a pixel. The spacer(5, 0) gaps inside
// a band are the ones the single row carried.
export function keyedTableView(state) {
    const band1 = horizontalLayout([
        opButton("Build 1000", buildRows),
        spacer(5, 0),
        opButton("Replace 10%", replaceEveryTenth),
    ]);
    const band2 = horizontalLayout([
        opButton("Swap Rows", swapFirstTwo),
        spacer(5, 0),
        opButton("Remove 10", removeEveryHundredth),
    ]);
    // band3: the mid-list insert (B2's churn op) paired with the tail
    // append — "Insert first" measures like "Replace 10%" (~100 px), so
    // the pair fits the 300 px stage with the same spacer.
    const band3 = horizontalLayout([
        opButton("Insert first", insertFirst),
        spacer(5, 0),
        opButton("Append 1k", appendRows),
    ]);
    // The whole stack accumulates MANUALLY (the keyed-focus-list pattern):
    // the keyed reconcile plan (add-keyed-dom-reconciliation §2) only sees
    // keyed() siblings as DIRECT array children — a translate wrapper
    // (what verticalLayout would wrap every row in) hides the key and
    // every churn op falls back to M1's positional rule (the B2
    // baseline's ~3k mutations/frame). Control bands stay unkeyed (M1's
    // positional rule); rows are keyed by id with the offset written onto
    // the memoized node so the keyed wrapper's inner element stays
    // identity-stable across frames.
    const items = [
        band1,
        spacer(0, 4),
        band2,
        spacer(0, 4),
        band3,
        spacer(0, 10),
    ];
    const children = [];
    let offset = 0;
    for (const [i, item] of items.entries()) {
        if (i === 0) {
            children.push(item);
        }
        else {
            children.push(translate(0, offset, item));
        }
        offset += height(item) + origin(item)[1] + 1;
    }
    for (const row of state.rows) {
        const node = rowNode(row);
        node.y = offset;
        children.push(keyed(row.id, node));
        // next y = this y + height + gap: origin(node)[1] is the y just
        // set (translate origin = its own offset), so it must NOT re-enter
        // the accumulate
        offset += height(node) + 1;
    }
    return children;
}
// The bench app: the ordinary registry-aware makeApp mount, the same
// shape gallery.ts's demos use — no benchmark-specific path.
export function createKeyedTableApp() {
    return makeApp({
        view: (state) => keyedTableView(state),
        state: keyedTableState(),
        backend: { containerSize: VIEWPORT },
    });
}
