// Purpose: shared atoms of the state.paths path system — symbols,
//   types and path normalization.
// Responsibilities: define the special symbols (ALL/FIRST/LAST/
//   MAP-VALS/END/META), the Navigator/Step/Path types, the navigator
//   vocabulary, and normalize (nested path arrays flatten; keypath-list
//   expands to nested keypath steps; the path navigator splices its
//   path); small value helpers shared by the walk.
// Rationale: openspec/specs/state-paths/spec.md is the design authority. Splitting
//   the atoms out keeps paths.ts a thin public-API surface and the
//   walk machinery self-contained (tambor-272).
export const ALL = "ALL";
export const FIRST = "FIRST";
export const LAST = "LAST";
export const MAP_VALS = "MAP-VALS";
export const END = "END";
export const META = "META";
const SPECIALS = new Set([ALL, FIRST, LAST, MAP_VALS, END, META]);
const NAVIGATORS = new Set([
    "keypath",
    "nth",
    "seq-nth",
    "by-key",
    "filter",
    "take",
    "drop",
    "nil-to-val",
    "keypath-list",
    "collect-one",
    "rest-args-map",
    "path",
    "const",
]);
export function isNavigator(step) {
    return Array.isArray(step) && typeof step[0] === "string" && NAVIGATORS.has(step[0]);
}
export function isSpecial(step) {
    return typeof step === "string" && SPECIALS.has(step);
}
// Nested path arrays flatten (nested_paths_flatten); keypath-list
// expands to nested keypath steps; the path navigator splices its path.
export function normalize(path) {
    const out = [];
    for (const step of path) {
        if (isSpecial(step) || isNavigator(step)) {
            if (Array.isArray(step)) {
                const name = step[0];
                if (name === "keypath-list") {
                    for (const k of step[1])
                        out.push(["keypath", k]);
                }
                else if (name === "path") {
                    out.push(...normalize(step[1]));
                }
                else {
                    out.push(step);
                }
            }
            else {
                out.push(step);
            }
        }
        else if (Array.isArray(step)) {
            out.push(...normalize(step));
        }
        else {
            throw new Error(`unknown navigator: ${String(step)}`);
        }
    }
    return out;
}
export const DELETED = Symbol("deleted");
export function selectLeaf(old) {
    return old;
}
// Structural-sharing write helpers.
export function cloneWith(value, key, child) {
    if (Array.isArray(value)) {
        const out = [...value];
        out[key] = child;
        return out;
    }
    return { ...value, [key]: child };
}
export function withoutKey(value, key) {
    if (Array.isArray(value)) {
        return value.filter((_, i) => i !== key);
    }
    const out = { ...value };
    delete out[key];
    return out;
}
export function isAbsent(value) {
    return value === null || value === undefined;
}
export function entriesOf(value) {
    return Object.entries(value);
}
export function keywordPred(pred) {
    if (typeof pred === "string")
        return (x) => Boolean(x?.[pred]);
    return pred;
}
