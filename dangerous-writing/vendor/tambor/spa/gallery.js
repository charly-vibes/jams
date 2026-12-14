// Purpose: the gallery SPA (tambor-cie.2) — one interactive demo per
//   corpus-documented component/example, mounted through the same
//   DomBackend + event-router wire as the todo SPA.
// Responsibilities: DEMOS — the ordered demo registry (id, title, blurb,
//   load() app factory); each demo is a pure view over plain state
//   mounted via mountDemo (mount.ts). Example-backed demos resolve
//   their module through a dynamic import() (add-spa-delivery): the
//   registry metadata is synchronous and example modules never ride
//   the initial chunk — esbuild splits one chunk per example.
// Rationale: openspec/specs/<name>/spec.md files are the design
//   authorities — demos change no semantics; they exercise the corpus
//   components through the real-DOM host so a visitor can feel the
//   pure-data model. Demo views are pure functions of state; intents
//   route through dispatch → makeApp's registry-aware dispatcher.
import { render, call } from "../model/component.js";
import { counter } from "../components/numeric/counter.js";
import { dropdown } from "../components/select/dropdown.js";
import { makeApp } from "../effects/dispatch.js";
import { VIEWPORT } from "./viewport.js";
// --- example-todo ----------------------------------------------------------
async function loadTodoDemo() {
    const { todoApp, todoState } = await import("../examples/todo/todo.js");
    return makeApp({
        view: (state, context) => todoApp(state, context),
        state: todoState(),
        backend: { containerSize: VIEWPORT },
    });
}
// --- components.numeric (counter) ------------------------------------------
const NUM_PATH = [["keypath", "num"]];
// The counter call rendered against the app state: num is read from
// the state each render, $num addresses it (counter_buttons routes
// dec/inc intents at that path).
function counterView(state) {
    const s = state;
    return render(call(counter, { num: s.num, $num: NUM_PATH }));
}
function createCounterDemo() {
    return makeApp({
        view: (state) => counterView(state),
        state: { num: 5 },
        backend: { containerSize: VIEWPORT },
    });
}
// --- components.select (dropdown) ------------------------------------------
const SELECTED_PATH = [["keypath", "selected"]];
const OPEN_PATH = [["keypath", "open?"]];
const EXTRA_ROOT = [["keypath", "::extra"]];
const OPTIONS = [
    ["uno", "Uno"],
    ["dos", "Dos"],
    ["tres", "Tres"],
];
// The dropdown call rendered against the app state; the scratch tree
// lives at the root ::extra entry (component.model top-level-ui
// semantics, same shape the components.select contracts use).
function dropdownView(state) {
    const s = state;
    return render(call(dropdown, {
        selected: s.selected,
        options: OPTIONS,
        $selected: SELECTED_PATH,
        "open?": s["open?"],
        "$open?": OPEN_PATH,
    }, { extra: s["::extra"], $extra: EXTRA_ROOT }));
}
function createSelectDemo() {
    return makeApp({
        view: (state) => dropdownView(state),
        state: { selected: null, "open?": false, "::extra": {} },
        backend: { containerSize: VIEWPORT },
    });
}
// --- example-logo (the wanna-chat Logo world) -------------------------------
// The live-world demo: the state is plain data, the world is re-derived
// from fold(entries[0..cursor]) every render, and run/clear route
// through the demo's per-app registry (makeOpsApp), never the global
// effect registry.
async function loadLogoDemo() {
    const { createLogoApp } = await import("../examples/logo/logo.js");
    return createLogoApp();
}
// --- registry ---------------------------------------------------------------
export const DEMOS = [
    {
        id: "todo",
        title: "todo",
        blurb: "example.todo — add, complete, filter. Clicks route through the corpus event router.",
        load: loadTodoDemo,
    },
    {
        id: "counter",
        title: "counter",
        blurb: "components.numeric — the - / label / + row; dec and inc are plain-data effects applied at $num.",
        load: () => Promise.resolve(createCounterDemo()),
    },
    {
        id: "select",
        title: "dropdown",
        blurb: "components.select — tap the header to open, tap an option to select; select closes the list.",
        load: () => Promise.resolve(createSelectDemo()),
    },
    {
        id: "editor",
        title: "editor",
        blurb: "components.textarea — the extended editing profile: a multi-line markdown buffer with a grapheme-aware cursor. Click a lower line to place the cursor; shift+arrows select, ctrl+z undoes, up and down keep the column.",
        load: async () => (await import("../examples/editor.js")).createEditorApp(),
    },
    {
        id: "logo",
        title: "logo",
        blurb: "example.logo — the world is never stored: world = fold(entries[0..cursor]). Run programs, rewind with the slider, redefine a procedure for late binding.",
        load: loadLogoDemo,
    },
    {
        id: "notebook",
        title: "notebook",
        blurb: "example.notebook — reactive cells as a dependency graph: dependencies are inferred from identifiers, edits and slider moves re-run only the transitive dependents (mode toggle for full), evaluation runs in a killable Worker, no eval. Try +200 chained, then move the chain slider in both modes.",
        load: async () => (await import("../examples/notebook/notebook.js")).createNotebookApp(),
    },
    {
        id: "keyed-table",
        title: "keyed-table",
        blurb: "bench key-table — 1000 keyed rows over plain state: Build 1000, Replace 10%, Swap Rows, Remove 10, Append 1k, each an ordinary update intent.",
        load: async () => (await import("../examples/bench/keyed-table.js")).createKeyedTableApp(),
    },
    {
        id: "keyed-focus-list",
        title: "keyed-focus-list",
        blurb: "keyed focus verification — 200 keyed button rows over plain state: focus a row, then Insert first / Remove first and watch focus stay on the SAME moved element (add-keyed-dom-reconciliation §5.1 real-browser proof).",
        load: async () => (await import("../examples/bench/keyed-focus-list.js")).createKeyedFocusListApp(),
    },
    {
        id: "turtle-20k",
        title: "turtle-20k",
        blurb: "bench turtle — 20k path segments derived by the corpus logo interpreter: Draw 20k + Recolor as ordinary update intents.",
        load: async () => (await import("../examples/bench/turtle-20k.js")).createTurtle20kApp(),
    },
    {
        id: "todomvc",
        title: "todomvc",
        blurb: "bench todo — the example.todo app at scale (200 seeded todos): add, complete, delete through the ordinary effects.",
        load: async () => (await import("../examples/bench/todomvc.js")).createTodoBenchApp(),
    },
    {
        id: "save-restore-5k",
        title: "save-restore-5k",
        blurb: "bench state — 5k plain-data items: Save serialises the whole state to one JSON string, Restore rehydrates it and verifies the checksum — no component-tree traversal.",
        load: async () => (await import("../examples/bench/save-restore-5k.js")).createSaveRestore5kApp(),
    },
    {
        id: "form-200",
        title: "form-200",
        blurb: "bench form — 200 labeled fields over plain state: every interaction re-derives the whole view (the honest weak-spot measurement).",
        load: async () => (await import("../examples/bench/form-200.js")).createForm200App(),
    },
    {
        id: "time-travel-10k",
        title: "time-travel-10k",
        blurb: "bench time travel — a 10k-step log over plain state: Build 10k, Scrub to 5k/10k and Undo one move the cursor as ordinary update intents (the log is never rewritten).",
        load: async () => (await import("../examples/bench/time-travel-10k.js")).createTimeTravel10kApp(),
    },
    {
        id: "dashboard-derived",
        title: "dashboard-derived",
        blurb: "bench dashboard — ~20 derived tiles over one 500-number series: Seed, Bump and Bump 100 are ordinary update intents, and every bump re-derives every tile (no memo, no computed — the honest cost of many derived values).",
        load: async () => (await import("../examples/bench/dashboard-derived.js")).createDashboardDerivedApp(),
    },
    {
        id: "log-stream",
        title: "log-stream",
        blurb: "bench log stream — simulated log batches (100k lines/min): naive Append 250 (unbounded ingest), the bounded Ring append 250 candidate, and main-thread Search all / Search ring over the plain state.",
        load: async () => (await import("../examples/bench/log-stream-view.js")).createLogStreamApp(),
    },
    {
        id: "review-faults",
        title: "review-faults",
        blurb: "bench faults — a 200-item review session (draft → submitted → acked/rejected): duplicate, stale and lost acks are injected as ordinary update intents; echoed ids and typed outcomes keep the queue consistent.",
        load: async () => (await import("../examples/bench/review-faults.js")).createReviewFaultsApp(),
    },
    {
        id: "stream-dashboard",
        title: "stream-dashboard",
        blurb: "bench stream — 500 tickers with sparklines and a top-of-book line fed by a simulated quote stream: Stream naive dispatches one intent per message (a full re-derive each), Stream frame folds the whole 80-message burst into one update — same final state, one repaint.",
        load: async () => (await import("../examples/bench/stream-dashboard.js")).createStreamDashboardApp(),
    },
    {
        id: "plots",
        title: "plots",
        blurb: "bench plots — two linked charts over one 100k-point domain (zoom + pan): Pan naive re-derives the window decimation from the raw points and copies them per op, Pan tx slices the precomputed band index — same drawn geometry, different work shape.",
        load: async () => (await import("../examples/bench/plots.js")).createPlotsApp(),
    },
    {
        id: "spreadsheet",
        title: "spreadsheet",
        blurb: "bench spreadsheet — a 1M-cell logical grid (10000×100) with 100k defined cells: 10k literals plus 90k three-ref formulas. Seed builds the dependency index; Edit naive recomputes every formula after each edit, Edit graph recomputes only the edited cell's transitive dependents — same final state (the status line's edits counter and values checksum guard it), measured per edit.",
        load: async () => (await import("../examples/bench/spreadsheet.js")).createSpreadsheetApp(),
    },
    {
        id: "whiteboard",
        title: "whiteboard",
        blurb: "bench whiteboard — a 10k-shape scene (drag, resize, undo, remote cursors): Drag naive checkpoints the whole scene per op, Drag log records one old rect, Drag grid hit-tests through a maintained bucket index; Cursor naive dispatches one update per message, Cursor frame folds the 80-move burst into one — same final state (the summary line's counters and checksum guard it).",
        load: async () => (await import("../examples/bench/whiteboard.js")).createWhiteboardApp(),
    },
    {
        id: "tracker",
        title: "tracker",
        blurb: "bench tracker — a Jira-like board over 5000 issues in five columns: Move naive derives + draws every issue row per op while Move window draws only the visible 8×5 slice; Filter naive rescans all issues per toggle while Filter memo reads the maintained column indexes; Opt edit applies the optimistic write and settles the clean ack — all ordinary update intents guarded by one status line.",
        load: async () => (await import("../examples/bench/tracker.js")).createTrackerApp(),
    },
    {
        id: "virtual-list",
        title: "virtual-list",
        blurb: "bench virtual list — a 10k-row list over summaries (count + offset; rows derive from the index): Draw all 10k redraws the whole view per scroll op, Window 10k draws only the visible window through components.virtual_list — same scroll op, different draw strategy.",
        load: async () => (await import("../examples/bench/virtual-list.js")).createVirtualListApp(),
    },
    {
        id: "environment",
        title: "environment",
        blurb: "bench environment — a Smalltalk-like inspector over 100k logical objects with a 4096-entry edit history: Edit naive re-folds every window entry per op, Edit fold re-folds only the edited entry; Rewind replay rebuilds the world by folding the whole history, Rewind ckpt restores the nearest checkpoint snapshot — same final state (the status line's counters and window checksum guard it).",
        load: async () => (await import("../examples/bench/environment.js")).createEnvironmentApp(),
    },
];
