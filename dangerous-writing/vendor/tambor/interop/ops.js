// Purpose: interop.model — the DataOps seam, the one optional adapter
//   between the library and a host language's collections.
// Responsibilities: define the five-function ops shape (get, assoc,
//   toArray, tag, plus dissoc where deletion is used) and the default
//   jsOps implementation over plain JavaScript data, defaulting to
//   plain JS operations when no ops are given (data_ops_seam).
// Rationale: openspec/specs/interop-model/spec.md is the design authority. The
//   library never knows what a host keyword or a persistent map is:
//   tag normalization (tag_namespace_kept) and collection access live
//   entirely inside the caller-supplied ops object, so ClojureScript
//   data crosses the boundary unconverted (no_boundary_conversion) and
//   two apps with different ops can coexist (ops_bound_to_app). The
//   shape mirrors experiments/tambor-ops.mjs, the probe that measured
//   the seam at about 0.07 ms per dispatch on a 5000-item state.
/** The default ops: plain JavaScript operations on plain data. */
export const jsOps = {
    get: (container, key) => container === null || container === undefined ? undefined : container[key],
    assoc: (container, key, value) => {
        if (container === null || container === undefined) {
            return { [key]: value };
        }
        if (Array.isArray(container)) {
            const out = [...container];
            out[key] = value;
            return out;
        }
        return { ...container, [key]: value };
    },
    dissoc: (container, key) => {
        if (Array.isArray(container)) {
            return container.filter((_, i) => i !== key);
        }
        const out = { ...container };
        delete out[key];
        return out;
    },
    toArray: (x) => {
        if (x === null || x === undefined)
            return [];
        if (Array.isArray(x))
            return [...x];
        const iterable = x;
        if (typeof iterable[Symbol.iterator] === "function")
            return Array.from(iterable);
        return [x];
    },
    // a plain-JS tag is already its opaque string form
    tag: (x) => x,
};
