// Purpose: tambor's immutable view-node model (view.model spec).
// Responsibilities: the discriminated union of drawable nodes — label,
//   rectangle, rounded-rectangle, path, spacer, translate, style
//   wrappers — plus the pure queries the corpus names: origin, bounds,
//   width, height, children, makeNode.
// Rationale: openspec/specs/view-model/spec.md is the design authority; nodes are
//   frozen after construction (immutable_nodes), bounds are pure
//   functions (bounds_total, container_bounds_max), label size comes
//   from an injected measure function (text_measure_injected), and
//   containers reduce to the max of child origin plus size
//   (container_bounds_max). No behavior beyond the corpus.
export { isGroup, label, rectangle, roundedRectangle, path, spacer, translate, button, on, checkbox, withColor, withStyle, withStrokeWidth, keyed, defaultMeasure, currentLabelMeasure, } from "./nodes.js";
export { origin, bounds, isElem, width, height, children, setWidth, setHeight, makeNode, } from "./geometry.js";
