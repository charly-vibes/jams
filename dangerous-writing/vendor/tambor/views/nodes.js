// Purpose: tambor's immutable view-node model — the vocabulary and the
//   node constructors.
// Responsibilities: the primitive types (Vec2, Color, MeasureFn, Style,
//   Handler, StretchOptions), the drawable node interfaces, the
//   Node/Elem unions, isGroup, deepFreeze, the default measure, and the
//   constructors (label, rectangle, roundedRectangle, path, spacer,
//   translate, button, on, checkbox, withColor, withStyle,
//   withStrokeWidth) plus the ui checkbox draw geometry.
// Rationale: openspec/specs/view-model/spec.md is the design authority; nodes are
//   frozen after construction (immutable_nodes) and label size comes
//   from an injected measure function (text_measure_injected). Split
//   from model.ts so the model stays a thin hub (tambor-272). No
//   behavior beyond the corpus.
// Array.isArray does not narrow readonly arrays, so groups get an
// explicit predicate.
export function isGroup(elem) {
    return Array.isArray(elem);
}
// Recursively freeze a constructed node and its nested arrays/objects
// (immutable_nodes: nodes are frozen after construction).
export function deepFreeze(value) {
    if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) {
            deepFreeze(value[key]);
        }
    }
    return value;
}
// Headless default measure: one cell per character, matching the text
// backend's metrics (backend.render.text_backend_metrics). Real
// backends inject their own measureText-derived function.
export const defaultMeasure = (text) => [text.length, 1];
// Startup metrics override (tambor-0rp): the advisory text_backend_metrics
// invariant lays apps out in unit cells, but a real-DOM or canvas rendering
// paints glyphs at real font metrics — siblings offset by unit measures
// overlap ('addcomplete' overdraw). A browser entry configures a real
// measureText-derived function BEFORE constructing views; every label
// built afterwards captures it (text_measure_injected: the measure rides
// the node). Unset (tests, headless) the corpus unit default applies.
let measureOverride;
export function configureLabelMeasure(measure) {
    measureOverride = measure;
}
function currentMeasure() {
    return measureOverride ?? defaultMeasure;
}
// The active label measure — for emitters that must compute the SAME box
// the layout math used (dom-painters button sizing: button_bounds = label
// bounds + 12, geometry.ts). Exported so rendered geometry equals layout
// geometry and hit-testing geometry (tambor-0rp alignment).
export function currentLabelMeasure() {
    return currentMeasure();
}
export function label(text, measure = currentMeasure()) {
    return deepFreeze({ type: "label", text, measure });
}
export function rectangle(width, height, stretch = {}) {
    return deepFreeze({ type: "rectangle", width, height, ...stretch });
}
export function roundedRectangle(width, height, radius, stretch = {}) {
    return deepFreeze({ type: "rounded-rectangle", width, height, radius, ...stretch });
}
export function path(...points) {
    return deepFreeze({ type: "path", points });
}
export function spacer(x, y, stretch = {}) {
    return deepFreeze({ type: "spacer", x, y, ...stretch });
}
export function translate(x, y, drawable) {
    return deepFreeze({ type: "translate", x, y, drawable });
}
export function button(text, onClick) {
    const node = {
        type: "button",
        text,
    };
    if (onClick !== undefined)
        node.onClick = onClick;
    return deepFreeze(node);
}
export function on(eventType, handler, ...drawables) {
    return deepFreeze({ type: "handler", eventType, handler, drawables });
}
export function checkbox(checked) {
    return deepFreeze({ type: "checkbox", checked });
}
export function withColor(color, ...drawables) {
    return deepFreeze({ type: "with-color", color, drawables });
}
export function withStyle(style, ...drawables) {
    return deepFreeze({ type: "with-style", style, drawables });
}
export function withStrokeWidth(strokeWidth, ...drawables) {
    return deepFreeze({ type: "with-stroke-width", strokeWidth, drawables });
}
// key a node (the row's handler/translate node), not a bare group —
// groups cannot carry a field, and an already-keyed wrapper would nest
// lookups the renderer cannot resolve (keyedInner unwraps one level; a
// fresh nested wrapper never identity-matches, so the row would
// silently always-build). Both are rejected loudly at construction,
// mirroring memo's loud contract. A fresh wrapper per call:
// keyed(k, x) !== keyed(k, x) — the wrapper is never an identity
// signal, the renderer looks through it.
export function keyed(key, drawable) {
    const valid = (typeof key === "string" && key.length > 0) ||
        (typeof key === "number" && Number.isFinite(key));
    if (!valid)
        throw new TypeError(`keyed: key must be a non-empty string or a finite number, got ${String(key)}`);
    if (Array.isArray(drawable))
        throw new TypeError("keyed: groups cannot be keyed — key a node (the row's handler/translate node), not a bare group");
    if (isKeyed(drawable))
        throw new TypeError("keyed: already-keyed drawables cannot be re-keyed — key the row's node, not a wrapper");
    // shallow freeze: the WRAPPER is fresh per call and immutable, but the
    // CALLER's node keeps its own mutability contract — corpus constructors
    // already deep-freeze their nodes, and an app-owned node (the memoized
    // keyed row whose position the view re-skins per frame) must stay
    // assignable or the keyed splice cannot move it (§5.1 focus demo).
    const wrapper = { type: "keyed", key, drawables: [drawable] };
    Object.freeze(wrapper);
    Object.freeze(wrapper.drawables);
    return wrapper;
}
// Look through the keyed wrapper to the drawable that actually builds:
// the renderer reads the wrapper's key for lookup but builds, records
// ranges and compares identity by the INNER Elem (the wrapper is fresh
// per call and never compared by its own identity).
export function keyedInner(draw) {
    return isKeyed(draw) ? draw.drawables[0] : draw;
}
// Is this draw a keyed wrapper? (The renderer's keyed matching checks
// this before reading child.key.)
export function isKeyed(draw) {
    return (draw !== null &&
        typeof draw === "object" &&
        !Array.isArray(draw) &&
        draw.type === "keyed");
}
// The default reconcile key extractor: read the declared `key` field —
// undefined for unkeyed children (they keep M1's positional rule).
export function declaredKey(draw) {
    return isKeyed(draw) ? draw.key : undefined;
}
// The ui checkbox draw: a 12 by 12 rounded square with radius 2, gray
// stroke when unchecked, and when checked a blue fill and border with a
// white check path through [2, 6], [5, 9], [10, 2] (checkbox_geometry).
const CHECK_PATH = [
    [2, 6],
    [5, 9],
    [10, 2],
];
const CHECKBOX_GRAY = 0.6862745098039216;
const CHECKBOX_BORDER = [0.14901960784313725, 0.5254901960784314, 0.9882352941176471];
const CHECKBOX_FILL = [0.2, 0.5607843137254902, 0.9882352941176471];
export function checkboxDraw(checked) {
    const square = roundedRectangle(12, 12, 2);
    if (!checked) {
        return withStyle("stroke", withColor([CHECKBOX_GRAY, CHECKBOX_GRAY, CHECKBOX_GRAY], square));
    }
    return withStyle("stroke", [
        withStyle("fill", withColor(CHECKBOX_FILL, square)),
        withColor(CHECKBOX_BORDER, square),
        translate(0, 1, withStrokeWidth(1.5, withColor([0, 0, 0, 0.3], path(...CHECK_PATH)))),
        withStrokeWidth(1.5, withColor([1, 1, 1], path(...CHECK_PATH))),
    ]);
}
