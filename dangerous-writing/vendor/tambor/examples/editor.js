// Purpose: the gallery editor demo (tambor-72m task 10.1) — a
//   multi-line markdown textarea mounted in the extended editing
//   profile: grapheme-aware cursor, shift-select, ctrl+z undo,
//   goal-column vertical movement and click placement on lower lines.
// Responsibilities: createEditorApp — the makeApp wire over a seeded
//   markdown state; editorHandler routes the extended editing intents
//   through applyTextareaIntents (the buffer-backed application seam)
//   and everything else through the builtins; editorMetrics builds the
//   buffer geometry from the SAME measure the layout uses
//   (text_measure_injected — design D3's mitigation: the measure that
//   lays the text out is the one the goal-column moves and the hit-test
//   consume).
// Rationale: the demo is mounting plumbing in the notebook's shape —
//   the view is spaFocusView-wrapped so the corpus request-focus effect
//   (registered per mount by the SPA input surface) flows to the
//   textarea as context focus, and every edit rides app.dispatch so the
//   mount's draw wire stays the only path (tambor-a45). The SEED buffer
//   is hard-wrapped to short lines: the view paints it as one unwrapped
//   label, so the seed text — not a textarea change — is what keeps the
//   drawn box inside the 300 px demo root.
import { defaultHandler, makeApp, } from "../effects/dispatch.js";
import { applyTextareaIntents, initialTextareaExtra } from "../components/textarea/edit.js";
import { textarea } from "../components/textarea/textarea.js";
import {} from "../components/textarea/buffer.js";
import { currentLabelMeasure } from "../views/nodes.js";
import { VIEWPORT } from "../spa/viewport.js";
import { spaFocusView } from "../spa/focus.js";
const TEXT_PATH = [["keypath", "text"]];
const EXTRA_PATH = [["keypath", "textarea-state"]];
// The seeded markdown: multi-line, with an accented word (a combining
// mark under NFC-free typing) and a ZWJ family emoji, so the demo shows
// cluster-aware cursor movement and deletion. Every line is hard-wrapped
// to at most 34 characters: the painter draws the whole buffer as ONE
// label and the textarea does not wrap, so a longer line would overdraw
// the demo's 300 px root.
const SEED = [
    "# slide deck",
    "",
    "- café — édité",
    "- family 👨‍👩‍👧 flag 🇺🇸",
    "",
    "Click a line, then:",
    "shift+arrows select,",
    "ctrl+z undo, up and down",
    "keep the column.",
].join("\n");
// The editing intents the extended textarea emits and the handler routes
// through the buffer-backed interpreter (the clipboard effects are
// builtins, request-focus is a registry effect — neither lands here).
const EDIT_INTENTS = new Set([
    "insert-text",
    "insert-newline",
    "delete-backward",
    "delete-forward",
    "backward-char",
    "forward-char",
    "previous-line",
    "next-line",
    "backward-word",
    "forward-word",
    "move-to-line-start",
    "move-to-line-end",
    "move-to-document-start",
    "move-to-document-end",
    "select-all",
    "undo",
    "redo",
]);
// The buffer geometry: the width measure is the label measure the layout
// itself uses (so x goals and click placement agree with what is drawn);
// the line pitch is the 16px line box the emitted span renders. Headless
// (no configured measure) this is the unit default, matching the tests.
function editorMetrics() {
    const measure = currentLabelMeasure();
    return { measure: (text) => measure(text)[0], lineHeight: 16 };
}
// The makeApp handler: editing intents route through the extended
// interpreter, the rest through the builtins (the notebook pattern).
function editorHandler() {
    return (state, effects, ctx) => {
        let s = state;
        for (const effect of effects) {
            if (EDIT_INTENTS.has(effect[0])) {
                s = applyTextareaIntents(s, [effect], {
                    profile: "extended",
                    metrics: editorMetrics(),
                }).state;
                continue;
            }
            s = defaultHandler(s, [effect], ctx);
        }
        return s;
    };
}
// The demo view: one extended-profile textarea bound to the app state;
// the focus comes from the spaFocusView context (focus_ctx).
function editorView(state, context) {
    const s = state;
    return textarea({
        text: s.text,
        textPath: TEXT_PATH,
        extraPath: EXTRA_PATH,
        state: s["textarea-state"],
        focus: context.focus ?? null,
        font: null,
        indexForPosition: () => 0,
        profile: "extended",
        metrics: editorMetrics(),
    });
}
// The gallery-mountable app (the registry's load() resolves this).
export function createEditorApp() {
    return makeApp({
        view: spaFocusView(editorView),
        state: { text: SEED, "textarea-state": initialTextareaExtra() },
        handler: editorHandler(),
        backend: { containerSize: VIEWPORT },
    });
}
