// Purpose: the typed effect layer of typing.model — the Effect
//   discriminated tuple union over the EffectMap registry, dispatch
//   that accepts only union members with the right arguments, the
//   typed on-intercept constructor, the function-bearing mark and the
//   raw-effect bridge to the effect.dispatch runtime.
// Responsibilities: EffectMap names the effect types and their
//   argument tuples (the built-ins update, set, get and delete carry
//   typed paths; applications register custom effects by extending the
//   interface by declaration merging); Effect is the union of
//   [type, ...args] tuples derived from the map; FunctionBearing marks
//   the kinds whose arguments carry functions; on(type, fn) infers the
//   parameters of fn from the registered effect type; dispatch accepts
//   only members of the union and hands them to the runtime
//   dispatcher; toRaw lowers a typed batch to the runtime effect data
//   (paths become their navigator steps).
// Rationale: openspec/specs/typing-model/spec.md is the design authority. The type
//   system does all the rejection work (dispatch_checked) — at runtime
//   the batch is plain data forwarded to the effect.dispatch spec's
//   dispatcher unchanged, so no behaviour depends on a type
//   (types_erased). toRaw lowers a path argument by its `steps`
//   payload; that duck type names exactly what this layer constructs.
import { makeApp } from "../effects/dispatch.js";
/**
 * on(type, fn): the parameters of fn infer from the registered effect
 * type, so the argument types are checked (intercept_typed). The
 * result is the [type, handler] pair the event.bubble layer nests
 * around a body.
 */
export function on(type, fn) {
    return [type, fn];
}
/** Is this argument a typed path (lowered by its steps)? */
function isPath(x) {
    return (typeof x === "object" &&
        x !== null &&
        !Array.isArray(x) &&
        Array.isArray(x.steps));
}
/** Lower a typed batch to the runtime effect data: path arguments
 * become the navigator steps the runtime dispatcher navigates. */
export function toRaw(effects) {
    const batch = (Array.isArray(effects) ? effects : [effects]);
    return batch.map((effect) => {
        const [type, ...args] = effect;
        return [type, ...args.map((arg) => (isPath(arg) ? arg.steps : arg))];
    });
}
/**
 * dispatch accepts only members of the Effect union and rejects an
 * unregistered effect type or wrong argument types at compile time
 * (dispatch_checked); at runtime the batch is forwarded to the
 * effect.dispatch dispatcher unchanged.
 */
export function dispatch(effects) {
    const app = makeApp({ view: () => null });
    app.dispatch(toRaw(effects));
}
