// Purpose: tambor's event bubble layer — intent interception, on-bubble
//   nodes, wrap-on middleware and multi-pair on (event.bubble spec).
// Responsibilities: the Intent shape, the on-bubble node (its function
//   receives the whole child intent list and its return replaces it),
//   wrap-on middleware (the handler receives the default handler
//   first), the multi-pair on constructor that nests single-pair
//   nodes, and the event-layer element type dispatch walks.
// Rationale: openspec/specs/event-bubble/spec.md is the design authority — a custom
//   on type replaces descendant intents of that type
//   (intercept_by_type), on-bubble receives the whole intent list of
//   its children and its return value replaces it (on_bubble_raw),
//   wrap-on handlers receive the default handler as their first
//   argument (wrap_on_middleware), the first wrap-on pair is outermost
//   (wrap_on_ordering), and on with several pairs equals nesting the
//   single-pair forms (on_multi_pairs).
import { on } from "../views/model.js";
export function onBubble(bubble, ...drawables) {
    return freeze({ type: "bubble", bubble, drawables });
}
// on accepts several event and handler pairs followed by one body and
// is equivalent to nesting the single-pair forms (on_multi_pairs); the
// first pair is outermost.
export function onPairs(pairs, body) {
    return pairs.reduceRight((acc, [type, handler]) => {
        // the innermost acc is the plain body; every wrapped layer is a
        // single-pair handler node, which is an Elem
        return on(type, handler, acc);
    }, body);
}
// wrap-on with several pairs: the first pair is outermost
// (wrap_on_ordering), so the pairs nest around the body.
export function wrapOn(pairs, body) {
    return pairs.reduceRight((acc, [type, handler]) => freeze({ type: "wrap", eventType: type, handler, drawables: [acc] }), body);
}
// Local deep freeze — same discipline as the view-model nodes.
function freeze(value) {
    if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) {
            freeze(value[key]);
        }
    }
    return value;
}
