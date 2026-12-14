// Purpose: state.paths walk handlers for the navigator tuple steps
//   (keypath/nth/seq-nth/filter/take/drop/nil-to-val/keypath-list/
//   collect-one/rest-args-map/path/const).
// Responsibilities: one mode-aware handler per navigator plus its
//   write-back; structural-sharing helpers (cloneWith, withoutKey,
//   writeBackSubseq); the navigator dispatch table.
// Rationale: openspec/specs/state-paths/spec.md is the design authority — never
//   improvise semantics beyond its constraint rows. Handlers receive
//   the walk as their first argument so this module never imports the
//   dispatcher (tambor-272).
import { stepByKey } from "./paths-walk-keyed.js";
import { DELETED, cloneWith, entriesOf, isAbsent, keywordPred, normalize, selectLeaf, withoutKey, } from "./paths-core.js";
// Write a transformed sub-sequence back elementwise: every remaining
// element keeps its original position, deletions shrink the underlying
// sequence, and extras append after the last matched position.
function writeBackSubseq(value, matched, child) {
    const out = [...value];
    const lastMatched = matched.length > 0 ? matched[matched.length - 1] : -1;
    for (const [j, el] of child.entries()) {
        if (j < matched.length)
            out[matched[j]] = el;
        else
            out.splice(lastMatched + 1, 0, el); // extras append after the last match
    }
    for (let j = child.length; j < matched.length; j++) {
        out.splice(matched[j], 1); // deletions shrink the subseq
    }
    return out;
}
function stepKeypath(walk, value, step, path, i, ctx, leaf) {
    const k = step[1];
    if (value === null || value === undefined) {
        if (ctx.mode === "select")
            return undefined;
        return createAbsentKeypath(walk, k, value, path, i, ctx, leaf);
    }
    if (typeof value !== "object") {
        if (ctx.mode === "select")
            return undefined;
        throw new Error(`cannot navigate into ${typeof value}`);
    }
    const cur = value[k];
    const child = walk(cur, path, i + 1, ctx, leaf, true);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED)
        return withoutKey(value, k);
    if (child === cur)
        return value;
    return cloneWith(value, k, child);
}
// Absent locations are created on write (absent_write_creates).
function createAbsentKeypath(walk, k, value, path, i, ctx, leaf) {
    const child = walk(undefined, path, i + 1, ctx, leaf, true);
    if (child === DELETED || child === undefined)
        return value;
    return { [k]: child };
}
function stepNth(walk, value, step, path, i, ctx, leaf, writeKey) {
    const idx = step[1];
    if (idx === 0 && !writeKey && ctx.mode === "write") {
        throw new Error("cannot write a map key");
    }
    if (ctx.mode === "select" && isAbsent(value))
        return undefined;
    if (!Array.isArray(value))
        return nthAbsentOrThrow(walk, value, idx, path, i, ctx, leaf);
    const cur = value[idx];
    const child = walk(cur, path, i + 1, ctx, leaf, true);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED)
        return value.filter((_, j) => j !== idx);
    if (child === cur)
        return value;
    return cloneWith(value, idx, child);
}
function nthAbsentOrThrow(walk, value, idx, path, i, ctx, leaf) {
    if (ctx.mode === "select")
        return undefined;
    if (isAbsent(value)) {
        const child = walk(undefined, path, i + 1, ctx, leaf, true);
        if (child === DELETED)
            return value;
        const out = [];
        out[idx] = child;
        return out;
    }
    throw new Error("nth requires a sequence");
}
function stepSeqNth(walk, value, step, path, i, ctx, leaf) {
    const idx = step[1];
    if (ctx.mode === "select" && isAbsent(value))
        return undefined;
    if (Array.isArray(value)) {
        return walk(value, [["nth", idx], ...path.slice(i + 1)], 0, ctx, leaf, true);
    }
    const entries = seqNthEntriesOrThrow(value, idx, ctx);
    if (entries === undefined)
        return undefined;
    const [k, cur] = entries[idx];
    // the entry pair keeps its map shape on write-back; its key is
    // not writable (key_paths_read_only)
    const child = walk([k, cur], path, i + 1, ctx, leaf, false);
    if (ctx.mode === "select")
        return child;
    return writeBackSeqNth(value, entries, idx, k, cur, child);
}
// Guard the map-shape and range preconditions; undefined means the
// select short-circuits to undefined (absent_reads_undefined).
function seqNthEntriesOrThrow(value, idx, ctx) {
    if (value === null || value === undefined || typeof value !== "object") {
        if (ctx.mode === "select")
            return undefined;
        throw new Error("seq-nth requires a sequence or map");
    }
    const entries = entriesOf(value);
    if (idx >= entries.length) {
        if (ctx.mode === "select")
            return undefined;
        throw new Error(`seq-nth index out of range: ${idx}`);
    }
    return entries;
}
function writeBackSeqNth(value, entries, idx, k, cur, child) {
    if (child === DELETED)
        return withoutKey(value, k);
    if (Array.isArray(child) && child[1] === cur && child[0] === k)
        return value;
    const out = {};
    for (const [j, [ek, ev]] of entries.entries()) {
        out[ek] = j === idx ? child[1] : ev;
    }
    return out;
}
function stepFilter(walk, value, step, path, i, ctx, leaf) {
    if (ctx.mode === "select" && !Array.isArray(value))
        return undefined;
    if (!Array.isArray(value))
        throw new Error("filter requires a sequence");
    const pred = keywordPred(step[1]);
    const matched = [];
    for (const [j, el] of value.entries()) {
        if (pred(el))
            matched.push(j);
    }
    const subseq = matched.map((j) => value[j]);
    const child = walk(subseq, path, i + 1, ctx, leaf, true);
    if (ctx.mode === "select")
        return child;
    return writeBackFilter(value, matched, child);
}
function writeBackFilter(value, matched, child) {
    if (child === DELETED) {
        return value.filter((_, j) => !matched.includes(j));
    }
    // rewriting the sub-sequence elementwise keeps every matching
    // element in its original position and leaves non-matching
    // elements untouched
    if (Array.isArray(child)) {
        return writeBackSubseq(value, matched, child);
    }
    // a scalar write replaces every matching element
    const out = [...value];
    for (const j of matched)
        out[j] = child;
    return out;
}
function stepTakeDrop(walk, value, step, path, i, ctx, leaf) {
    const name = step[0];
    if (ctx.mode === "select" && !Array.isArray(value))
        return undefined;
    if (!Array.isArray(value))
        throw new Error(`${name} requires a sequence`);
    const n = step[1];
    const len = value.length;
    const start = name === "take" ? 0 : Math.min(n, len);
    const end = name === "take" ? Math.min(n, len) : len;
    const subseq = value.slice(start, end);
    const child = walk(subseq, path, i + 1, ctx, leaf, true);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED) {
        return value.filter((_, j) => j < start || j >= end);
    }
    if (!Array.isArray(child))
        throw new Error(`${name} writes a sequence`);
    return [...value.slice(0, start), ...child, ...value.slice(end)];
}
function stepNilToVal(walk, value, step, path, i, ctx, leaf, writeKey) {
    const dflt = step[1];
    const effective = isAbsent(value) ? dflt : value;
    const child = walk(effective, path, i + 1, ctx, leaf, writeKey);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED)
        return isAbsent(value) ? value : DELETED;
    if (child === effective)
        return value;
    return child;
}
function stepKeypathList(walk, value, step, path, i, ctx, leaf, writeKey) {
    const ks = step[1];
    const rest = [];
    for (const k of ks)
        rest.push(["keypath", k]);
    return walk(value, [...rest, ...path.slice(i + 1)], 0, ctx, leaf, writeKey);
}
function stepCollectOne(walk, value, step, path, i, ctx, leaf, writeKey) {
    // transparent for navigation; prepends the value at its path to
    // the arguments of the update function, in path order
    ctx.collects.push(walk(ctx.root, normalize(step[1]), 0, { root: ctx.root, collects: [], mode: "select" }, selectLeaf));
    return walk(value, path, i + 1, ctx, leaf, writeKey);
}
function stepRestArgsMap(walk, value, _step, path, i, ctx, leaf) {
    if (ctx.mode === "select" && !Array.isArray(value))
        return undefined;
    const flat = Array.isArray(value) ? value : [];
    const view = {};
    for (let j = 0; j + 1 < flat.length; j += 2)
        view[flat[j]] = flat[j + 1];
    const child = walk(view, path, i + 1, ctx, leaf, true);
    if (ctx.mode === "select")
        return child;
    if (child === DELETED)
        return [];
    if (child === view)
        return value;
    const out = [];
    for (const [k, v] of Object.entries(child)) {
        out.push(k, v);
    }
    return out;
}
function stepPathNav(walk, value, step, path, i, ctx, leaf, writeKey) {
    return walk(value, [...normalize(step[1]), ...path.slice(i + 1)], 0, ctx, leaf, writeKey);
}
function stepConst(_walk, _value, step, _path, _i, ctx) {
    if (ctx.mode === "write")
        throw new Error("cannot write a constant path segment");
    return step[1];
}
export const NAV_HANDLERS = {
    keypath: stepKeypath,
    nth: stepNth,
    "seq-nth": stepSeqNth,
    "by-key": stepByKey,
    filter: stepFilter,
    take: stepTakeDrop,
    drop: stepTakeDrop,
    "nil-to-val": stepNilToVal,
    "keypath-list": stepKeypathList,
    "collect-one": stepCollectOne,
    "rest-args-map": stepRestArgsMap,
    path: stepPathNav,
    const: stepConst,
};
