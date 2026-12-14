// Purpose: the pure geometry queries of tambor's view-node model.
// Responsibilities: origin, bounds (total over the node union via
//   groupBounds), width, height, children, setWidth, setHeight and
//   makeNode — each dispatching per node type through a table so no
//   function carries the whole vocabulary.
// Rationale: openspec/specs/view-model/spec.md is the design authority; bounds are
//   pure functions (bounds_total, container_bounds_max), containers
//   reduce to the max of child origin plus size (container_bounds_max),
//   and set_size_single_child governs setWidth/setHeight. Split from
//   model.ts so the model stays a thin hub (tambor-272). bounds() is
//   memoised in a WeakMap keyed on immutable nodes (tambor-54j.2) —
//   nodes are deep-frozen at construction (immutable_nodes) so their
//   bounds never change; the memo is semantics-invisible (identical
//   outputs, tests/view-bounds-memo.test.ts) and private to this module
//   (no public API change). No behavior beyond the corpus.
import { isGroup, deepFreeze, keyed, keyedInner, label, translate, withColor, withStyle, withStrokeWidth, on, checkbox, checkboxDraw, } from "./nodes.js";
const atZero = () => [0, 0];
// origin_default: [0, 0] except for Translate and other explicitly
// offset types.
const ORIGINS = {
    "label": atZero,
    "rectangle": atZero,
    "rounded-rectangle": atZero,
    "path": atZero,
    "spacer": atZero,
    "translate": (n) => [n.x, n.y],
    "with-color": atZero,
    "with-style": atZero,
    "with-stroke-width": atZero,
    "button": atZero,
    "handler": atZero,
    "checkbox": atZero,
    // keyed wrapper (add-keyed-dom-reconciliation): transparent — the
    // key is metadata, origin reads through to the inner node.
    "keyed": (n) => origin(keyedInner(n)),
};
// The top left corner of an elem's bounds (origin_default: [0, 0]
// except for Translate and other explicitly offset types).
export function origin(elem) {
    if (elem == null || isGroup(elem))
        return [0, 0];
    const f = ORIGINS[elem.type];
    if (f === undefined)
        throw new Error(`unreachable node type: ${elem.type}`);
    return f(elem);
}
// Bounds of a group: max over children of origin plus size, starting
// from [0, 0] (container_bounds_max).
function groupBounds(elems) {
    let w = 0;
    let h = 0;
    for (const elem of elems) {
        const [ox, oy] = origin(elem);
        const [ew, eh] = bounds(elem);
        w = Math.max(w, ox + ew);
        h = Math.max(h, oy + eh);
    }
    return [w, h];
}
// Membrane semantics: the max coordinate on each axis.
function pathBounds(n) {
    let maxX = 0;
    let maxY = 0;
    for (const [x, y] of n.points) {
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }
    return [maxX, maxY];
}
// The corpus button_bounds — label bounds plus 12 on each axis, floored
// at 44 per axis (ui.mobile.mobile_first touch floor applied to what
// the visitor sees; add-demo-visual-polish D2, tambor-8cu). geometry
// owns the formula; dom-painters imports it so laid-out == rendered ==
// hit-tested geometry.
export function buttonBounds(labelBounds) {
    const [w, h] = labelBounds;
    return [Math.max(w + 12, 44), Math.max(h + 12, 44)];
}
// The [width, height] of an elem's bounds with respect to its origin.
const SIZES = {
    "label": (n) => n.measure(n.text),
    "rectangle": (n) => [n.width, n.height],
    "rounded-rectangle": (n) => [n.width, n.height],
    "path": pathBounds,
    "spacer": (n) => [n.x, n.y],
    "translate": (n) => {
        // child-bounds: origin plus bounds of the drawable.
        const d = n.drawable;
        const [ox, oy] = origin(d);
        const [w, h] = bounds(d);
        return [ox + w, oy + h];
    },
    "with-color": (n) => groupBounds(n.drawables),
    "with-style": (n) => groupBounds(n.drawables),
    "with-stroke-width": (n) => groupBounds(n.drawables),
    "handler": (n) => groupBounds(n.drawables),
    "button": (n) => {
        // button_bounds: label bounds + 12, floored at 44 per axis
        // (buttonBounds — the shared formula).
        return buttonBounds(bounds(label(n.text)));
    },
    "checkbox": (n) => groupBounds([checkboxDraw(n.checked)]),
    // keyed wrapper: transparent — bounds read through to the inner node.
    "keyed": (n) => bounds(keyedInner(n)),
};
// Compute (no cache read): the bounds_total reduction per node type.
function computeBounds(elem) {
    const f = SIZES[elem.type];
    if (f === undefined)
        throw new Error(`unreachable node type: ${elem.type}`);
    return f(elem);
}
// WeakMap memoisation of bounds() keyed on the node object
// (tambor-54j.2). Freshness guard: only frozen nodes are cached — every
// constructor deep-freezes (immutable_nodes), so frozen == immutable;
// an unfrozen (mutable) surface bypasses the cache so in-place
// mutation stays visible. IMMUTABLE_VERIFIED records already-probed
// nodes so the frozenness check (O(own props) — significant on large
// frozen groups) runs once per node, not on every call.
const BOUNDS_CACHE = new WeakMap();
const IMMUTABLE_VERIFIED = new WeakSet();
function cacheable(elem) {
    if (IMMUTABLE_VERIFIED.has(elem))
        return true;
    if (Object.isFrozen(elem)) {
        IMMUTABLE_VERIFIED.add(elem);
        return true;
    }
    return false;
}
// The [width, height] of an elem's bounds with respect to its origin
// (bounds_total: finite and non-negative for every node, nil is
// [0, 0]). Repeat calls on the same immutable node return the cached
// value; the memo is invisible to results and dispatch.
export function bounds(elem) {
    if (elem == null)
        return [0, 0];
    if (cacheable(elem)) {
        const cached = BOUNDS_CACHE.get(elem);
        if (cached !== undefined)
            return cached;
    }
    const computed = isGroup(elem) ? groupBounds(elem) : computeBounds(elem);
    if (cacheable(elem))
        BOUNDS_CACHE.set(elem, computed);
    return computed;
}
// Type guard for the corpus Elem union (tambor#1): true exactly for the
// trees bounds() is total over — the node types SIZES covers, and
// (possibly nested) arrays of them. The backend-only render shapes
// (text-selection, text-cursor) and unknown foreign nodes are excluded;
// bounds() throws on those.
export function isElem(view) {
    if (Array.isArray(view))
        return view.every(isElem);
    return isElemNode(view);
}
function isElemNode(view) {
    if (typeof view !== "object" || view === null)
        return false;
    if (!("type" in view) || typeof view.type !== "string")
        return false;
    return SIZES[view.type] !== undefined;
}
export function width(elem) {
    return bounds(elem)[0];
}
export function height(elem) {
    return bounds(elem)[1];
}
// group_is_node: a vector's children are its elements, nil is empty.
const CHILDREN = {
    "label": () => [],
    "rectangle": () => [],
    "rounded-rectangle": () => [],
    "path": () => [],
    "spacer": () => [],
    "button": () => [],
    "translate": (n) => [n.drawable],
    "with-color": (n) => n.drawables,
    "with-style": (n) => n.drawables,
    "with-stroke-width": (n) => n.drawables,
    "handler": (n) => n.drawables,
    "checkbox": (n) => [checkboxDraw(n.checked)],
    // keyed wrapper: its one child is the inner drawable (wrapper with a
    // drawable, like translate).
    "keyed": (n) => [keyedInner(n)],
};
// Sub elements of an elem (group_is_node: a vector's children are its
// elements, nil is empty).
export function children(elem) {
    if (elem == null)
        return [];
    if (isGroup(elem))
        return elem;
    const f = CHILDREN[elem.type];
    if (f === undefined)
        throw new Error(`unreachable node type: ${elem.type}`);
    return f(elem);
}
// setWidth/setHeight (set_size_single_child): on the handler wrapper
// they succeed only when it has exactly one child and otherwise throw;
// they delegate to the child. Sizeable nodes assoc the new size and
// return a new node; everything else throws.
export function setWidth(elem, newWidth) {
    return setSize(elem, "width", "x", newWidth);
}
export function setHeight(elem, newHeight) {
    return setSize(elem, "height", "y", newHeight);
}
function setSize(elem, sizeKey, spacerKey, v) {
    if (elem == null || isGroup(elem))
        throw new Error(`can't set ${sizeKey}`);
    switch (elem.type) {
        case "rectangle":
        case "rounded-rectangle":
            return deepFreeze({ ...elem, [sizeKey]: v });
        case "spacer":
            return deepFreeze({ ...elem, [spacerKey]: v });
        case "handler": {
            if (elem.drawables.length !== 1)
                throw new Error(`can't set ${sizeKey}`);
            return deepFreeze({
                ...elem,
                drawables: [setSize(elem.drawables[0], sizeKey, spacerKey, v)],
            });
        }
        default:
            throw new Error(`can't set ${sizeKey}`);
    }
}
// Rebuild a node with new children so generic traversal can rebuild
// trees (make_node_roundtrip).
export function makeNode(elem, newChildren) {
    if (elem == null) {
        if (newChildren.length !== 0)
            throw new Error("can't add children to nil");
        return elem;
    }
    if (isGroup(elem))
        return deepFreeze([...newChildren]);
    const rebuild = REBUILDERS[elem.type];
    if (rebuild === undefined)
        throw new Error(`unreachable node type: ${elem.type}`);
    return rebuild(elem, newChildren);
}
// Leaf nodes hold no children; the wrapper nodes rebuild through
// their constructor.
const REBUILDERS = {
    "translate": (e, cs) => {
        if (cs.length !== 1)
            throw new Error("translate holds exactly one drawable");
        return translate(e.x, e.y, cs[0]);
    },
    "with-color": (e, cs) => withColor(e.color, ...cs),
    "with-style": (e, cs) => withStyle(e.style, ...cs),
    "with-stroke-width": (e, cs) => withStrokeWidth(e.strokeWidth, ...cs),
    "handler": (e, cs) => on(e.eventType, e.handler, ...cs),
    "checkbox": (e) => checkbox(e.checked),
    "label": leaf,
    "rectangle": leaf,
    "rounded-rectangle": leaf,
    "path": leaf,
    "spacer": leaf,
    "button": leaf,
    // keyed wrapper: rebuild through the constructor so the fresh node
    // stays frozen plain data (make_node_roundtrip).
    "keyed": (e, cs) => {
        if (cs.length !== 1)
            throw new Error("keyed holds exactly one drawable");
        return keyed(e.key, cs[0]);
    },
};
function leaf(elem, newChildren) {
    if (newChildren.length !== 0) {
        throw new Error(`${elem.type} holds no children`);
    }
    return elem;
}
