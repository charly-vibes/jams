// Purpose: tambor's event router — hit-testing and delivery of input
//   events through view trees (event.model spec).
// Responsibilities: dispatch(view, event) — pure, returns the intents
//   produced by the matching descendants under the delivery rule of the
//   event type — plus the capability queries (has-key-press,
//   has-key-event, has-mouse-move-global).
// Rationale: openspec/specs/event-model/spec.md is the design authority. Pointer
//   events (mouse-down, mouse-up, mouse-move, scroll, drop) are
//   first-match-wins: children are tried last to first and the first
//   non-empty intent list stops the search (pointer_first_match).
//   Key-press, key-event, clipboard and mouse-enter-global events
//   concatenate the intents of all children in order (key_concat).
//   mouse-move-global is delivered to every descendant with the offset
//   adjusted by each origin (global_move_all). Hit-testing is
//   half-open: 0 <= local x < width and the same on y
//   (hit_half_open). Descending through Translate subtracts x and y
//   from the event position (coords_translated). An on-mouse-down node
//   calls its handler terminally on a matching down and forwards other
//   pointer events to its children (down_handler_terminal,
//   up_handler_descends). After the child results are collected the
//   node applies its bubble function once, default identity
//   (bubble_after_children). A button returns its on-click result on a
//   mouse-down inside bounds and nothing on mouse-up
//   (button_fires_on_down). Everything is pure (event_pure).
import { bounds, children, } from "../views/model.js";
import { dispatchPointerGroup } from "./group-index.js";
// Delivery-rule families of openspec/specs/event-model/spec.md.
const POINTER_KINDS = [
    "mouse-down",
    "mouse-up",
    "mouse-move",
    "scroll",
    "drop",
];
const CONCAT_KINDS = [
    "key-press",
    "key-event",
    "clipboard",
    "mouse-enter-global",
];
const GLOBAL_MOVE_KIND = "mouse-move-global";
// The input event kinds with corpus-defined delivery rules; any other
// handler type is a custom intent interceptor (event.bubble).
const INPUT_KINDS = [...POINTER_KINDS, ...CONCAT_KINDS, GLOBAL_MOVE_KIND];
function isPointerKind(type) {
    return POINTER_KINDS.includes(type);
}
// Array.isArray does not narrow readonly arrays over the event-layer
// union, so groups get an explicit predicate (views/model's isGroup is
// scoped to the Elem union, which excludes the event layer's nodes).
function isGroupElem(elem) {
    return Array.isArray(elem);
}
function isInputKind(type) {
    return INPUT_KINDS.includes(type);
}
// dispatch(view, event) returns the list of intents produced by the
// matching descendants (event.model). Pure: it never mutates the tree
// or the event (event_pure).
export function dispatch(elem, event) {
    if (elem == null)
        return [];
    if (isGroupElem(elem))
        return dispatchGroup(elem, event);
    const wire = WIRES[elem.type];
    if (wire === undefined) {
        // leaves (label, rectangle, path, spacer, ...) produce no intents
        return [];
    }
    return wire((elem2, event2) => dispatch(elem2, event2), elem, event);
}
function wireTranslate(dispatch, elem, event) {
    // Descending through Translate subtracts x and y from the event
    // position (coords_translated).
    const node = elem;
    const shifted = event.pos
        ? { ...event, pos: [event.pos[0] - node.x, event.pos[1] - node.y] }
        : event;
    return dispatch(node.drawable, shifted);
}
function wireDrawables(_dispatch, elem, event) {
    return dispatchGroup(elem.drawables, event);
}
function wireCheckbox(_dispatch, elem, event) {
    // the checkbox draw (its only child) is traversed like any group
    return dispatchGroup(children(elem), event);
}
function wireBubble(_dispatch, elem, event) {
    // after the child results are collected the node applies its
    // bubble function once (bubble_after_children, on_bubble_raw)
    const node = elem;
    return node.bubble(dispatchGroup(node.drawables, event));
}
const WIRES = {
    "translate": wireTranslate,
    "with-color": wireDrawables,
    "with-style": wireDrawables,
    "with-stroke-width": wireDrawables,
    "checkbox": wireCheckbox,
    "handler": (_dispatch, elem, event) => dispatchHandler(elem, event),
    "button": (_dispatch, elem, event) => dispatchButton(elem, event),
    "bubble": wireBubble,
    "wrap": (_dispatch, elem, event) => dispatchWrap(elem, event),
};
// Group delivery under the rule of the event type: pointer kinds try
// children last to first and stop at the first non-empty list
// (pointer_first_match); concat and global kinds visit every child in
// order and concatenate (key_concat, global_move_all). The pointer
// branch is served by the spatial group index above its threshold
// (pointer_group_index, tambor-54j.3 Phase 4) — the indexed seam lives
// in group-index.ts, byte-identical to the reverse walk.
function dispatchGroup(elems, event) {
    if (isPointerKind(event.type))
        return dispatchPointerGroup(elems, event, dispatch);
    const out = [];
    for (const elem of elems)
        out.push(...dispatch(elem, event));
    return out;
}
// Hit-testing is half-open: 0 <= x < width and 0 <= y < height, so the
// right and bottom edges are exclusive (hit_half_open). The position
// is already node-local — every Translate on the way down shifted it
// (coords_translated, local_pos_passed).
function insideBounds(elem, pos) {
    const [w, h] = bounds(elem);
    return pos[0] >= 0 && pos[0] < w && pos[1] >= 0 && pos[1] < h;
}
// Handler nodes deliver under the rule of their event type. A matching
// pointer event is terminal: the handler fires inside bounds and the
// children are not consulted for that event (down_handler_terminal). A
// mismatched pointer event forwards to the children in reverse order
// behind the node's own bounds gate (up_handler_descends). Key, key-
// event, clipboard and mouse-enter-global events visit every child in
// order, concatenate the results, and append the node's own handler on
// a match (key_concat). mouse-move-global visits every descendant with
// the position minus each origin (global_move_all).
function dispatchHandler(node, event) {
    const kind = node.eventType;
    if (!isInputKind(kind)) {
        // a custom type is an intent interceptor (event.bubble): the
        // children dispatch under the event's own rule, then every
        // descendant intent whose first element equals the type is replaced
        // by the handler applied to the remaining elements, spliced in
        // place (intercept_by_type, intercept_args_spread,
        // intercept_may_expand, intercept_builtin_effects)
        return intercept(dispatchGroup(node.drawables, event), kind, node.handler);
    }
    if (event.type === kind) {
        if (isPointerKind(kind)) {
            const pos = event.pos ?? [0, 0];
            if (!insideBounds(node, pos))
                return [];
            // pointer handlers receive the local position first and the event
            // object second (local_pos_passed; the second argument extends T2
            // delivery additively per orchestrator ruling — hover's
            // touch_no_hover needs the pointerType at the handler)
            return asIntents(node.handler(pos, event));
        }
        // concat and global kinds: children first, then the node's handler;
        // the global move handler also receives the event object (same
        // additive extension)
        const res = [...dispatchGroup(node.drawables, event)];
        const args = kind === GLOBAL_MOVE_KIND ? [...handlerArgs(event), event] : handlerArgs(event);
        res.push(...asIntents(node.handler(...args)));
        return res;
    }
    if (isPointerKind(event.type)) {
        // a mismatched pointer kind forwards to the children behind the
        // node's own bounds gate (up_handler_descends)
        const pos = event.pos ?? [0, 0];
        if (!insideBounds(node, pos))
            return [];
        return dispatchGroup(node.drawables, event);
    }
    return dispatchGroup(node.drawables, event);
}
// A ui button returns its on-click result on a mouse-down inside its
// bounds and nothing on mouse-up (button_fires_on_down).
function dispatchButton(node, event) {
    if (event.type !== "mouse-down" || !node.onClick)
        return [];
    const pos = event.pos ?? [0, 0];
    if (!insideBounds(node, pos))
        return [];
    return asIntents(node.onClick(pos));
}
// Replace every descendant intent whose first element equals type with
// fn applied to the remaining elements; intents of any other type pass
// through unchanged and keep their relative order (intercept_by_type,
// other_intents_pass). Nested interceptors apply from the innermost to
// the outermost as the intents bubble up (innermost_first) — recursion
// already rewrites the child results before the outer node sees them.
function intercept(intents, type, fn) {
    const out = [];
    for (const intent of intents) {
        if (Array.isArray(intent) && intent[0] === type) {
            out.push(...asIntents(fn(...intent.slice(1))));
        }
        else {
            out.push(intent);
        }
    }
    return out;
}
// Wrap-on middleware: on a matching event the handler receives the
// default handler — the dispatch of the wrapped body under the same
// event — as its first argument and may call it, change its output, or
// skip it (wrap_on_middleware). Any other event dispatches the body
// unchanged.
function dispatchWrap(node, event) {
    if (event.type === node.eventType) {
        const defaultHandler = (..._args) => dispatchGroup(node.drawables, event);
        return asIntents(node.handler(defaultHandler, ...handlerArgs(event)));
    }
    return dispatchGroup(node.drawables, event);
}
// Handler argument convention: pointer handlers receive the position
// relative to their own node origin (local_pos_passed); key handlers
// receive the key and (tambor-hyw) the pressed modifiers, so a
// ctrl/meta combo reaches components as a distinct event; clipboard
// handlers the data. Scroll wrap handlers
// additionally receive the event object so the scrollview's wheel rules
// can read the delta the input surface transported on it (the delta
// transport components-scrollview's header delegates to the
// integration) — the same additive extension the pointer handlers'
// second argument follows.
function handlerArgs(event) {
    switch (event.type) {
        case "key-press":
        case "key-event":
            return [event.key, event.mods ?? []];
        case "clipboard":
            return [event.data];
        case "scroll":
            return [event.pos ?? [0, 0], event];
        default:
            // mouse-enter-global and mouse-move-global handlers receive the
            // (already origin-adjusted) position
            return [event.pos ?? [0, 0]];
    }
}
// Handlers return a list of intents or nil (raw mode returns nil and
// still triggers a repaint); nil normalises to the empty list.
function asIntents(result) {
    if (result == null)
        return [];
    return result;
}
// has-key-press, has-key-event and has-mouse-move-global are true when
// the node or any descendant handles that event, so a backend can skip
// delivery (capability_queries).
function hasHandler(elem, kind) {
    if (elem == null)
        return false;
    if (isGroupElem(elem))
        return elem.some((child) => hasHandler(child, kind));
    const search = HANDLER_SEARCH[elem.type];
    return search !== undefined && search(elem, kind);
}
// Where a node kind can carry a handler of the event kind: the handler
// node itself (matching eventType), the wrappers that pass through, and
// the checkbox draw traversed like a group. Buttons and leaves hold
// none.
const HANDLER_SEARCH = {
    "handler": (elem, kind) => {
        const node = elem;
        return node.eventType === kind || node.drawables.some((child) => hasHandler(child, kind));
    },
    "translate": (elem, kind) => hasHandler(elem.drawable, kind),
    "with-color": (elem, kind) => elem.drawables.some((child) => hasHandler(child, kind)),
    "with-style": (elem, kind) => elem.drawables.some((child) => hasHandler(child, kind)),
    "with-stroke-width": (elem, kind) => elem.drawables.some((child) => hasHandler(child, kind)),
    "bubble": (elem, kind) => elem.drawables.some((child) => hasHandler(child, kind)),
    "checkbox": (elem, kind) => children(elem).some((child) => hasHandler(child, kind)),
};
export function hasKeyPress(elem) {
    return hasHandler(elem, "key-press");
}
export function hasKeyEvent(elem) {
    return hasHandler(elem, "key-event");
}
export function hasMouseMoveGlobal(elem) {
    return hasHandler(elem, "mouse-move-global");
}
