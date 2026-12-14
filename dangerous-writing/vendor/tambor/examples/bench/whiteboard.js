// Purpose: the whiteboard bench app (tambor-54j.15) — BZ3 of the bench
//   business suite: a 10k-shape scene with drag, resize, undo and
//   remote cursors, mounted as an ordinary gallery demo through the
//   same makeApp/SPA mount path as every other corpus app.
// Responsibilities: whiteboardView (three control rows + the summary
//   line fitted to stage-width labels + the drawn scene window + the
//   cursor markers) and createWhiteboardApp; the op shapes live in
//   whiteboard-scene.ts.
// Rationale: every op is an ordinary ["update", …] intent applied by
//   the registry-aware dispatcher — no benchmark-specific path. The
//   drawn scene is the honest scene-layer cost: the ~700 shapes the
//   viewport window shows are re-derived (and redrawn) from the full
//   10k array on EVERY dispatch, so the naive cursor pump pays that
//   scene re-derive once per message while the folded burst pays it
//   once — the scene-vs-interaction candidate's data. The buttons:
//   Drag naive (full-scene snapshot per drag — the §4.3 O(n)-copy
//   hazard), Drag log (one old-rect entry), Drag grid (log + the
//   maintained bucket index — the 54j.10 hit-test seam), Undo, Resize
//   one, Cursor naive (one dispatch per message) and Cursor frame (the
//   burst folded into one update).
import { button, rectangle, spacer, translate, withColor, } from "../../views/model.js";
import { horizontalLayout, verticalLayout } from "../../views/layout.js";
import { fittedLabels } from "../../views/fit.js";
import { makeApp } from "../../effects/dispatch.js";
import { VIEWPORT } from "../../spa/viewport.js";
import { CURSOR_BURST, WIN_X, WIN_Y, dragGridOp, dragLogOp, dragNaiveOp, frameOp, naiveMsgOp, resizeLogOp, seedOp, summaryLine, undoOp, whiteboardState, } from "./whiteboard-scene.js";
// The whole-state path: one drag/undo/seed moves the scene, the
// counters and the history together (the plots shape).
export const STATE_PATH = [];
// Scene + cursor colors (normalized RGB triples, the corpus Color shape).
const SHAPE_COLOR = [0.25, 0.5, 0.9];
const CURSOR_COLOR = [0.9, 0.3, 0.1];
// One op button: an ordinary handler returning its plain-data update.
function opButton(text, op) {
    return button(text, () => [["update", STATE_PATH, op]]);
}
// The naive cursor pump: one dispatch PER message (80 per click) — the
// BZ1 per-message-dispatch baseline at cursor scale. The handler
// returns no intents: the dispatches it performed ARE the op (the
// stream-dashboard shape).
function naivePump(app, k) {
    for (let i = 0; i < k; i++) {
        app.dispatch(["update", STATE_PATH, naiveMsgOp]);
    }
}
// One drawn scene shape: translated into the viewport window's
// coordinates, drawn only when its bbox intersects the window.
function sceneShape(s) {
    if (s.x + s.w <= WIN_X || s.x >= WIN_X + VIEWPORT[0])
        return undefined;
    if (s.y + s.h <= WIN_Y || s.y >= WIN_Y + VIEWPORT[1])
        return undefined;
    return translate(s.x - WIN_X, s.y - WIN_Y, withColor(SHAPE_COLOR, rectangle(s.w, s.h)));
}
// The scene layer: the honest full-scene pass per derivation — the
// visibility filter walks ALL 10k shapes every dispatch.
function sceneLayer(shapes) {
    const visible = [];
    for (const s of shapes) {
        const node = sceneShape(s);
        if (node !== undefined)
            visible.push(node);
    }
    return translate(-WIN_X, -WIN_Y, visible);
}
// The interaction layer: one marker per remote cursor (view-space —
// cursor positions need no window transform).
function cursorLayer(users) {
    return translate(0, 0, users.map((c) => withColor(CURSOR_COLOR, translate(c.x, c.y, rectangle(6, 6)))));
}
// The control rows: three per row — five buttons overflow the 300px
// viewport's single row (the plots note).
function controlRows(appOf) {
    const row1 = horizontalLayout([
        opButton("Seed 10k", seedOp),
        spacer(5, 0),
        opButton("Drag naive", dragNaiveOp),
        spacer(5, 0),
        opButton("Drag log", dragLogOp),
    ]);
    const row2 = horizontalLayout([
        opButton("Drag grid", dragGridOp),
        spacer(5, 0),
        opButton("Undo", undoOp),
        spacer(5, 0),
        opButton("Resize one", resizeLogOp),
    ]);
    const row3 = horizontalLayout([
        button("Cursor naive", () => {
            naivePump(appOf(), CURSOR_BURST);
            return [];
        }),
        spacer(5, 0),
        opButton("Cursor frame", frameOp),
    ]);
    return [row1, spacer(0, 4), row2, spacer(0, 4), row3];
}
// The whiteboard view: the control rows, the summary (the no-op guard
// line, one label per fitted line — a single line overflowed the
// 300 px stage), then the scene + cursor layers — a pure function of
// state.
export function whiteboardView(state, appOf) {
    const summary = fittedLabels(summaryLine(state));
    const body = [
        ...controlRows(appOf),
        spacer(0, 4),
        ...summary,
        spacer(0, 4),
        sceneLayer(state.shapes),
        cursorLayer(state.cursors.users),
    ];
    return (verticalLayout(body) ?? summary);
}
// The bench app: the ordinary registry-aware makeApp mount. The app
// instance is captured so the naive pump can dispatch per-message.
export function createWhiteboardApp() {
    // eslint-disable-next-line prefer-const -- declared before the mount closure captures it; assigned exactly once at mount
    let app;
    const appOf = () => {
        if (app === undefined)
            throw new Error("whiteboard not mounted");
        return app;
    };
    app = makeApp({
        view: (state) => whiteboardView(state, appOf),
        state: whiteboardState(),
        backend: { containerSize: VIEWPORT },
    });
    return app;
}
