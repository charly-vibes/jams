// Purpose: the textarea component — the basic_components.cljc port of
//   `textarea` (and its `textarea-light` variant).
// Responsibilities: the component view (bordered by default with
//   padding 5 on x and 2 on y and an ambient border-role stroke whose
//   light value is the 0.65 gray; the light variant has no border and
//   a 0.97 gray fill; a selection draws a highlight
//   over its range; a focused textarea draws a translucent gray
//   cursor), and the event handlers that return the editing intents:
//   a pointer down inside yields request-focus followed by the cursor
//   effects (pointer_down_cursor), a pointer move with down-pos set
//   stores mpos (drag_tracks), key-press maps the named keys and
//   inserts any string while focused (key_map), and clipboard events
//   copy, cut and paste while focused (clipboard rules).
// Rationale: openspec/specs/components-textarea/spec.md is the design authority.
//   Focus is a path: the textarea is focused exactly when the context
//   focus deep-equals its text path (focus_by_path). Editing state is
//   split: text and focus are app state; cursor, select-cursor,
//   down-pos, mpos and last-click live in the textarea-state extra map
//   (text_state_split), so the handlers close over the current extra
//   map at render time and every edit they return is a data intent —
//   raw updates against the extra paths, or named editing effects that
//   carry their text and extra paths, all applied by
//   applyTextareaIntents. indexForPosition is a backend service
//   (backend.render.backend_contract) injected through the props; the
//   `now` prop is the clock for the double-click detector
//   (double_click_word). Clipboard encoding: a clipboard event whose
//   data is "copy"/"cut" triggers the copy/cut op; any other data
//   string is a paste carrying its string (interim convention flagged
//   to the corpus owner).
import { onPairs } from "../../events/bubble.js";
import { bounds, label, rectangle, translate, withColor, withStyle } from "../../views/model.js";
import { ambientColor } from "../../ui/ambient-theme.js";
import { tokenValue } from "../../ui/theme.js";
import { fixedMetrics } from "./buffer.js";
import { DEFAULT_TEXTAREA_PROFILE } from "./edit.js";
import { onClipboard, onKeyPress, onMouseDown, onMouseMove, onMouseUp, selectionRange } from "./handlers.js";
// border_default colors. BORDER_COLOR is the light border token (the
// corpus value); the drawn stroke reads the ambient border role at
// render time (add-demo-visual-polish D6).
export const BORDER_COLOR = tokenValue("border", "light");
export const LIGHT_FILL = [0.97, 0.97, 0.97];
// selection_drawn: a selection draws a highlight over its range and a
// focused textarea draws a translucent gray cursor.
export const SELECTION_HIGHLIGHT = [0.68, 0.85, 0.99, 0.5];
export const CURSOR_COLOR = [0, 0, 0, 0.3];
// Deep equality for path values (focus_by_path: context focus
// deep-equals the text path).
function deepEqual(a, b) {
    if (a === b)
        return true;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
    }
    return false;
}
// focus_by_path: a textarea is focused exactly when the context focus
// deep-equals its text path.
export function isFocused(focus, textPath) {
    return deepEqual(focus, textPath);
}
// The drawn content: highlight (when a selection is present), the text
// label, and the cursor (when focused). Geometry uses the default
// one-cell-per-character measure, so glyph positions are character
// indices; multiline layout is the backend's drawing concern.
export function textareaBody(props) {
    const t = props.text ?? "";
    const extra = props.state;
    const focused = isFocused(props.focus, props.textPath);
    // The overlays sit at character-index coordinates while the box is
    // measured in pixels: left unclamped, bounds(body) inflates once the
    // cursor index passes the text's pixel width, and the frame — with it
    // the whole drawn surface — grew to the right on every keystroke
    // (dangerous-writing jam report: "width starts growing after ~100
    // words"). Clamping to the label's measured box keeps bounds honest;
    // at corpus geometry (1 char = 1 cell) it is a no-op, and the painted
    // overlays park at the box edge instead of escaping the frame.
    const [lw] = bounds([label(t)]);
    const nodes = [];
    const range = selectionRange(extra);
    if (range) {
        const [start, end] = range;
        const x = Math.min(start, lw);
        const w = Math.max(0, Math.min(end, lw) - x);
        nodes.push(translate(x, 0, withColor(SELECTION_HIGHLIGHT, rectangle(w, 1))));
    }
    nodes.push(label(t));
    if (focused) {
        nodes.push(translate(Math.min(extra.cursor, lw), 0, withColor(CURSOR_COLOR, rectangle(1, 1))));
    }
    return nodes;
}
// border_default: the bordered variant strokes the body's bounds with
// border padding; the light variant fills the bounds with no padding.
function textareaFrame(variant, body, bw, bh, padX, padY) {
    return variant === "light"
        ? [withStyle("fill", withColor(LIGHT_FILL, rectangle(bw, bh))), body]
        : [withStyle("stroke", withColor(ambientColor("border"), rectangle(bw + 10, bh + 4))), translate(padX, padY, body)];
}
// The textarea component: the framed, handler-wrapped view.
export function textarea(props) {
    const focused = isFocused(props.focus, props.textPath);
    const t = props.text ?? "";
    const padX = props.variant === "light" ? 0 : 5;
    const padY = props.variant === "light" ? 0 : 2;
    const body = textareaBody(props);
    // The frame wraps the TEXT box, not the body overlays: the selection
    // and cursor rectangles sit at character-index coordinates (1 char =
    // 1 unit), so bounds(body) inflates once the cursor index passes the
    // widest line's pixel width — the frame, and with it the whole drawn
    // surface, grew to the right on every keystroke (dangerous-writing
    // jam report: "width starts growing after ~100 words"). The label is
    // the honest box; the overlays keep painting but no longer drive
    // layout bounds.
    const [bw, bh] = bounds([label(t)]);
    const frame = textareaFrame(props.variant, body, bw, bh, padX, padY);
    const c = {
        props,
        extra: props.state,
        t,
        focused,
        profile: props.profile ?? DEFAULT_TEXTAREA_PROFILE,
        metrics: props.metrics ?? fixedMetrics,
        u: (key, value) => [
            "update",
            [...props.extraPath, ["keypath", key]],
            () => value,
        ],
        toTextPos: (pos) => [pos[0] - padX, pos[1] - padY],
        indexAt: (pos) => props.indexForPosition(props.font, t, pos[0], pos[1]),
    };
    // onPairs over handler-only pairs returns a handler node — an Elem
    // (EventElem only widens when wrap/bubble pairs are used).
    return onPairs([
        ["mouse-down", (...args) => onMouseDown(c, args)],
        ["mouse-move", (...args) => onMouseMove(c, args)],
        ["mouse-up", (...args) => onMouseUp(c, args)],
        ["key-press", (key, mods) => onKeyPress(c, key, mods)],
        ["clipboard", (...args) => onClipboard(c, args)],
    ], frame);
}
