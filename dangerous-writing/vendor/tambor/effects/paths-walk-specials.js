// Purpose: state.paths walk handlers for the special symbol steps
//   (ALL/FIRST/LAST/MAP-VALS/END/META).
// Responsibilities: one mode-aware handler per special symbol; each
//   receives the walk as its first argument so this module never
//   imports the dispatcher.
// Rationale: openspec/specs/state-paths/spec.md is the design authority — never
//   improvise semantics beyond its constraint rows (tambor-272).
import { ALL, DELETED, END, FIRST, LAST, MAP_VALS, META, entriesOf, isAbsent, } from "./paths-core.js";
import { walkSeq } from "./paths-walk.js";
function stepAll(_walk, value, _step, path, i, ctx, leaf) {
    if (ctx.mode === "select" && !Array.isArray(value))
        return undefined;
    if (!Array.isArray(value))
        throw new Error("ALL requires a sequence");
    return walkSeq(value, path, i, ctx, leaf, 0, value.length);
}
function stepMapVals(walk, value, _step, path, i, ctx, leaf) {
    if (ctx.mode === "select" && (value === null || typeof value !== "object"))
        return undefined;
    if (value === null || typeof value !== "object")
        throw new Error("MAP-VALS requires a map");
    const entries = entriesOf(value);
    const children = entries.map(([, v]) => walk(v, path, i + 1, ctx, leaf, true));
    if (ctx.mode === "select")
        return children;
    return writeBackMapEntries(value, entries, children);
}
function writeBackMapEntries(value, entries, children) {
    const out = {};
    let changed = false;
    for (const [j, [k]] of entries.entries()) {
        const child = children[j];
        if (child === DELETED) {
            changed = true;
        }
        else {
            out[k] = child;
            if (child !== value[k])
                changed = true;
        }
    }
    return changed ? out : value;
}
function stepFirst(walk, value, _step, path, i, ctx, leaf, writeKey) {
    return walk(value, [["nth", 0], ...path.slice(i + 1)], 0, ctx, leaf, writeKey);
}
function stepLast(walk, value, _step, path, i, ctx, leaf, writeKey) {
    if (ctx.mode === "select" && !Array.isArray(value))
        return undefined;
    if (!Array.isArray(value))
        throw new Error("LAST requires a sequence");
    const idx = value.length - 1;
    return walk(value, [["nth", idx], ...path.slice(i + 1)], 0, ctx, leaf, writeKey);
}
function stepEnd(walk, value, _step, path, i, ctx, leaf, writeKey) {
    // the insertion point after the last element
    const child = walk(undefined, path, i + 1, ctx, leaf, writeKey);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED)
        return value;
    if (!Array.isArray(value))
        return [child];
    return [...value, child];
}
function stepMeta(walk, value, _step, path, i, ctx, leaf, writeKey) {
    const meta = isAbsent(value) ? undefined : entriesOf(value).find(([k]) => k === "::meta")?.[1];
    const child = walk(meta, path, i + 1, ctx, leaf, writeKey);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED) {
        if (meta === undefined)
            return value;
        const out = { ...value };
        delete out["::meta"];
        return out;
    }
    if (child === meta)
        return value;
    if (isAbsent(value))
        return { "::meta": child };
    return { ...value, "::meta": child };
}
export const SPECIAL_HANDLERS = {
    [ALL]: stepAll,
    [MAP_VALS]: stepMapVals,
    [FIRST]: stepFirst,
    [LAST]: stepLast,
    [END]: stepEnd,
    [META]: stepMeta,
};
