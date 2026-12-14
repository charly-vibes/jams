// Purpose: path.derivation — the typed runtime ref strategy and the
//   explicit, macro-free tier for deriving dollar paths from bindings.
// Responsibilities: Ref<T> values carrying value and path, with
//   get/getIn/nth/seqNth/filter/take/drop/or/assoc/selectOne/raw/rest/
//   restMap/each navigation; when-let and if-let guards; the dollar
//   name registry (bound names resolve, unbound ones stay plain
//   symbols); literal and opaque constant refs; the explicit
//   each(xs, $xs, fn) API; and the removed loop forms that throw.
// Rationale: openspec/specs/path-derivation/spec.md is the design authority. The
//   known-call table maps nth/get/get-in/keyword call/filter/take/drop/
//   or/assoc/select-one/root-deref onto the navigators nth/keypath/
//   keypath-list/keypath/filter/take/drop/nil-to-val/identity/path/
//   rawPath — each ref operation below appends exactly its table
//   navigator. Derivation never reads types: paths are computed from
//   the dependencies at the time of binding (shadowing uses binding
//   time), so a later rebinding never changes an earlier ref's path.
import { select, setPath, updatePath, deletePath } from "./paths.js";
// The pure navigation methods: each appends exactly its known-call
// table navigator to the ref's path.
function navMethods(root, path) {
    return {
        get(key, defaultValue) {
            const steps = defaultValue === undefined
                ? [["keypath", key]]
                : [["keypath", key], ["nil-to-val", defaultValue]];
            return derive(root, [...path, ...steps]);
        },
        getIn(keys) {
            return derive(root, [...path, ["keypath-list", keys]]);
        },
        nth(i) {
            return derive(root, [...path, ["nth", i]]);
        },
        seqNth(i) {
            return derive(root, [...path, ["seq-nth", i]]);
        },
        filter(pred) {
            return derive(root, [...path, ["filter", pred]]);
        },
        take(n) {
            return derive(root, [...path, ["take", n]]);
        },
        drop(n) {
            return derive(root, [...path, ["drop", n]]);
        },
        or(defaultValue) {
            return derive(root, [...path, ["nil-to-val", defaultValue]]);
        },
    };
}
// The value-forming and iteration methods: assoc replaces the value at
// the same path; rest/restMap/raw/each navigate the remaining forms.
function valueMethods(root, path, value) {
    return {
        assoc(key, v) {
            // assoc is transparent: same path, updated value
            return makeRef(root, path, { ...(value ?? {}), [key]: v });
        },
        selectOne(p) {
            return derive(root, [...path, ["path", p]]);
        },
        rest(start) {
            // a rest binding takes the path of the remaining sequence
            return derive(root, [...path, ["drop", start]]);
        },
        restMap() {
            return derive(root, [...path, ["rest-args-map"]]);
        },
        raw() {
            // root-deref: the raw path itself, still navigable
            return derive(root, path);
        },
        each() {
            const items = entriesFor(value);
            return items.map((entry) => derive(root, [...path, ["seq-nth", entry.index]]));
        },
    };
}
function makeRef(root, path, value) {
    return {
        value,
        path,
        root,
        ...navMethods(root, path),
        ...valueMethods(root, path, value),
    };
}
// what does iterating this value yield? sequences yield their
// elements; maps yield their [key, value] entry pairs
function entriesFor(value) {
    if (Array.isArray(value)) {
        return value.map((_, index) => ({ index }));
    }
    if (value !== null && typeof value === "object") {
        return Object.keys(value).map((_, index) => ({ index }));
    }
    return [];
}
function derive(root, path) {
    return makeRef(root, path, select(root, path));
}
/** The root ref: an empty path over the whole state. */
export function rootRef(state) {
    return makeRef(state, [], state);
}
/** A literal value: a constant segment that can be read but not written. */
export function literalRef(value) {
    return makeRef(null, [["const", value]], value);
}
/**
 * The result of an unrecognised function call: an opaque path that is
 * readable as a value but never writable.
 */
export function opaqueRef(value) {
    return makeRef(null, [["const", value]], value);
}
// when-let with a nil or false value renders nothing and so produces
// no handlers; otherwise the body sees paths into the bound value.
export function whenLet(ref, body) {
    if (ref.value === null || ref.value === undefined || ref.value === false)
        return null;
    return body(ref);
}
// in if-let the then branch sees the new bindings and the else branch
// sees only the outer ones.
export function ifLet(ref, thenFn, elseFn) {
    if (ref.value === null || ref.value === undefined || ref.value === false) {
        return elseFn(rootRef(ref.root));
    }
    return thenFn(ref);
}
// the dollar name registry: every name bound by destructuring has a
// dollar path; a dollar name with no bound base name is left as a plain
// symbol and is never replaced.
const dollarTable = new Map();
export function bindDollar(name, ref) {
    dollarTable.set(name, ref);
}
export function dollar(name) {
    const ref = dollarTable.get(name);
    return ref ?? `$${name}`;
}
// The explicit, macro-free tier: path concatenation, a filter
// navigator, each(xs, $xs, fn).
export function each(xs, $xs, fn) {
    const out = [];
    for (const [i] of xs.entries()) {
        const item = derive($xs.root, [...$xs.path, ["seq-nth", i]]);
        out.push(fn(item));
    }
    return out;
}
// The removed forms raise an error saying they are no longer supported.
export function fori() {
    throw new Error("fori is no longer supported — use for");
}
export function forKv() {
    throw new Error("for-kv is no longer supported — use for");
}
export function forWithLast() {
    throw new Error("for-with-last is no longer supported — use for");
}
// re-exported for the transform law (transform(path, f) changes only x)
export { select, setPath, updatePath, deletePath };
