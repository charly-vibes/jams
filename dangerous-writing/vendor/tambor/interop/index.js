// Purpose: interop.model — the public API barrel: ES module with named
//   exports and no top-level side effects (esm_named_exports), free
//   functions taking data first (free_functions).
// Responsibilities: re-export the interop surface under stable names,
//   including the runtime-invalidation commit types (ChangeSet,
//   DispatchCommit) that ride the dispatch surface.
// Rationale: openspec/specs/interop-model/spec.md is the design authority. Everything
//   here is a function, a constant or a sentinel — no methods, no
//   builder chains, no reliance on this; and importing this module runs
//   no side effect, so squint and shadow-cljs can require it plainly.
export { jsOps } from "./ops.js";
export { interDispatch, makeRegistry, seamDelete, seamSelect, seamSet, seamUpdate, } from "./seam.js";
export { makeOpsApp } from "./app.js";
export { label, vstack } from "./views.js";
export {} from "../effects/dispatch.js";
export { concatPath, each, filterNav, nthNav } from "./paths.js";
export { defui } from "./defui.js";
export { memo, createSelector } from "../components/memo/memo.js";
export { TERMINATED_MESSAGE, makeWorkerEffect, makeWorkerEffectRunner, } from "../components/worker_effect/client.js";
export { runWorkerEffect, } from "../components/worker_effect/envelope.js";
export { workerEffectHandler, } from "../components/worker_effect/effect.js";
export { canvasLayer, cachedRaster, rasterize, bufferEquals, } from "../components/canvas_layer/index.js";
export { appendSeries, boundedSeries, foldSeries, newestSeries, } from "../components/ring_buffer/ring_buffer.js";
