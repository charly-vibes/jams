// Purpose: the typed lens layer of typing.model — Path<S, T> over the
//   state.paths runtime navigators, plus the typed select/set/update
//   API and the typed navigator constructors.
// Responsibilities: a Path<S, T> is a lens from the state S to the
//   focused type T carrying the runtime navigator steps it delegates
//   to; composing Path<S, A> with Path<A, B> yields Path<S, B>;
//   select returns T; set requires a T; the navigators key, nth,
//   filter, take, drop, nilToVal and collectOne carry the documented
//   inferred types (key narrows to the property type, nth to the
//   element type, filter/take/drop keep the array type, nilToVal
//   removes undefined, collectOne prepends the collected type to the
//   update function parameters).
// Rationale: openspec/specs/typing-model/spec.md is the design authority; path
//   derivation (path.derivation) uses typed runtime refs rather than
//   macros and these types sit on top of that — the lens phantoms are
//   erased at runtime and every operation delegates to the exact
//   navigator steps the state.paths spec defines, so no behaviour
//   depends on a type (types_erased). CollectPath is deliberately NOT
//   a subtype of Path: the `__collect: true` marker versus Path's
//   `__collect?: undefined` blocker keeps the two update shapes apart
//   so a plain path can never be mistaken for a collect path.
import { select as rawSelect, setPath as rawSetPath, updatePath as rawUpdatePath, } from "../effects/paths.js";
/** The root path: the whole state. */
export function root() {
    return { steps: [] };
}
/** key narrows to the property type. */
export function key(p, k) {
    return { steps: [...p.steps, ["keypath", k]] };
}
/** nth narrows to the element type. */
export function nth(p, i) {
    return { steps: [...p.steps, ["nth", i]] };
}
/** filter keeps the array type. */
export function filter(p, pred) {
    // adapt the typed predicate to the runtime Pred shape
    return { steps: [...p.steps, ["filter", (x) => pred(x)]] };
}
/** take keeps the array type. */
export function take(p, n) {
    return { steps: [...p.steps, ["take", n]] };
}
/** drop keeps the array type. */
export function drop(p, n) {
    return { steps: [...p.steps, ["drop", n]] };
}
/** nilToVal removes undefined: the default replaces a nil location. */
export function nilToVal(p, v) {
    return { steps: [...p.steps, ["nil-to-val", v]] };
}
/** collectOne collects the value at the target path and prepends it to
 * the update function parameters; the location itself is transparent. */
export function collectOne(target) {
    return { steps: [["collect-one", target.steps]], __collect: true };
}
export function compose(p1, p2) {
    const steps = [...p1.steps, ...p2.steps];
    if (p1.__collect === true)
        return { steps, __collect: true };
    return { steps };
}
/** select returns T. */
export function select(state, p) {
    return rawSelect(state, p.steps);
}
/** set requires a T at a Path<S, T>. */
export function set(state, p, value) {
    return rawSetPath(state, p.steps, value);
}
export function update(state, p, f) {
    const lowered = f;
    return rawUpdatePath(state, p.steps, lowered);
}
