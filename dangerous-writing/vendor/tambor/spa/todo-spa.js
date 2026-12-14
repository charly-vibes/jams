// Purpose: the original SPA todo mount (tambor-e2y) — a makeApp over
//   the todoApp view and todoState mounted through the corpus wire.
// Responsibilities: createTodoApp (registry-aware dispatcher: defeffect
//   effects like add-todo apply, focus-context merged via spaFocusView)
//   and mountSpa(doc, container, opts?) — DomBackend with the realDomFactory
//   plus mountDemo's subscription loop (opts carries the frame-coalescing
//   mode, add-frame-coalescing D3).
// Rationale: add-spa-delivery moved this wiring OUT of mount.ts —
//   mount.ts is the npm ./spa subpath and the initial SPA chunk; a
//   static todoApp import there pulled src/examples/todo into every
//   initial chunk. The todo wiring is demo/example code: it lives
//   behind this module (imported by tests and nothing in the entry).
//   openspec/specs/example-todo/spec.md stays the design authority.
import { todoApp, todoState } from "../examples/todo/todo.js";
import { makeApp } from "../effects/dispatch.js";
import { spaFocusView } from "./focus.js";
import { VIEWPORT } from "./viewport.js";
import { mountDemo } from "./mount.js";
// The focus entry is merged into the context the view sees (tambor-e5n):
// makeApp only injects the container size, so the mount wraps the view
// with the SPA's focus-context merge (focus_ctx) — the todoApp view
// reads context.focus for the textareas' focused state.
export function createTodoApp() {
    return makeApp({
        view: spaFocusView((state, context) => todoApp(state, context)),
        state: todoState(),
        backend: { containerSize: VIEWPORT },
    });
}
export function mountSpa(doc, container, opts) {
    return mountDemo(doc, container, createTodoApp, opts);
}
