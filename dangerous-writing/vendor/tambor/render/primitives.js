// Purpose: the backend.render primitive set that the view model does
//   not already carry — text-selection, text-cursor, image, arc, plus
//   the transform/clip wrappers rotate, scale and scissor — and the
//   AnyDraw target type that spans the view-model Elem union and these
//   backend-side nodes.
// Responsibilities: the frozen node constructors and their types; the
//   UnknownNode shape whose children a backend falls back to drawing
//   (primitive_set's unknown-node rule); AnyDraw as the draw target.
// Rationale: openspec/specs/backend-render/spec.md is the design authority —
//   primitive_set names exactly these primitives ("label, text-
//   selection, text-cursor, image, rectangle and rounded rectangle in
//   stroke or fill, path, arc, translate, rotate, scale, color, style,
//   stroke width and scissor, and unknown node types fall back to
//   drawing their children"). The view model's label/rectangle/
//   rounded-rectangle/path/translate/color/style/stroke-width nodes
//   already exist in src/views/model.ts; these are the remainder,
//   defined here because backend.render — not view.model — pins their
//   semantics. Nodes are frozen after construction like the view
//   model's (immutable_nodes). No behavior beyond the corpus.
import {} from "../views/model.js";
function freeze(value) {
    if (value !== null && typeof value === "object")
        Object.freeze(value);
    return value;
}
// The selected-text highlight: a filled rect behind text.
export function textSelection(width, height) {
    return freeze({ type: "text-selection", width, height });
}
// The caret: a one-cell-wide vertical bar.
export function textCursor(height) {
    return freeze({ type: "text-cursor", height });
}
// An image primitive: paints its buffer when given, a checkerboard
// pattern otherwise.
export function image(width, height, data) {
    const node = {
        type: "image",
        width,
        height,
    };
    if (data !== undefined)
        node.data = data;
    return freeze(node);
}
export function arc(cx, cy, radius, start, end) {
    return freeze({ type: "arc", cx, cy, radius, start, end });
}
export function rotate(theta, ...drawables) {
    return freeze({ type: "rotate", theta, drawables });
}
export function scale(x, y, ...drawables) {
    return freeze({ type: "scale", x, y, drawables });
}
export function scissor(x, y, width, height, ...drawables) {
    return freeze({ type: "scissor", x, y, width, height, drawables });
}
