// Purpose: the state.paths walk engine — dispatch and entry points.
// Responsibilities: the single recursive walk dispatches each path step
//   to a per-navigator handler (special symbols in paths-walk-specials,
//   navigator tuples in paths-walk-navigators); select/set/update/
//   delete build a context and run the walk to a leaf.
// Rationale: openspec/specs/state-paths/spec.md is the design authority — never
//   improvise semantics beyond its constraint rows. Dispatch is a table
//   lookup so walk itself stays tiny; handlers receive the walk as
//   their first argument, keeping the module graph acyclic (tambor-272).
import { DELETED, normalize, selectLeaf, } from "./paths-core.js";
import { SPECIAL_HANDLERS } from "./paths-walk-specials.js";
import { NAV_HANDLERS } from "./paths-walk-navigators.js";
// The single recursive walk. In select mode it returns the value at the
// end of the path; in write mode it returns the (possibly new)
// container at the current level, or DELETED when a delete removed it.
export const walk = (value, path, i, ctx, leaf, writeKey = true) => {
    if (i >= path.length)
        return leaf(value, ctx.collects);
    const step = path[i];
    if (typeof step === "string") {
        const handler = SPECIAL_HANDLERS[step];
        if (handler === undefined)
            throw new Error(`unknown navigator: ${String(step)}`);
        return handler(walk, value, step, path, i, ctx, leaf, writeKey);
    }
    const name = step[0];
    const handler = NAV_HANDLERS[name];
    if (handler === undefined)
        throw new Error(`unknown navigator: ${String(name)}`);
    return handler(walk, value, step, path, i, ctx, leaf, writeKey);
};
// Shared walk for the elementwise sequence navigators (ALL): every
// element is a selected location.
export function walkSeq(value, path, i, ctx, leaf, start, end) {
    const children = [];
    for (let j = start; j < end; j++) {
        children.push(walk(value[j], path, i + 1, ctx, leaf, true));
    }
    if (ctx.mode === "select")
        return children;
    const kept = children.filter((c) => c !== DELETED);
    const unchanged = kept.length === value.length && kept.every((c, j) => c === value[j]);
    return unchanged ? value : kept;
}
export function select(state, path) {
    return walk(state, normalize(path), 0, { root: state, collects: [], mode: "select" }, selectLeaf);
}
export function setPath(state, path, v) {
    return walk(state, normalize(path), 0, { root: state, collects: [], mode: "write" }, () => v);
}
export function updatePath(state, path, f, ...args) {
    return walk(state, normalize(path), 0, { root: state, collects: [], mode: "write" }, (old, collects) => {
        const all = [...collects, old, ...args];
        return f(all[0], ...all.slice(1));
    });
}
export function deletePath(state, path) {
    return walk(state, normalize(path), 0, { root: state, collects: [], mode: "write" }, () => DELETED);
}
