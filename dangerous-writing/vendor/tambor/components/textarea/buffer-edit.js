// Purpose: the editor-buffer intent application for the textarea's
//   extended profile edits — the single application point that routes an
//   editing intent through the editor-buffer operation and writes the
//   buffer result back through the textarea's paths (design D5/D6/D8).
// Responsibilities: derive the editor buffer state from the textarea
//   state through the carried paths, apply the editor-buffer operation
//   the intent names, and write the buffer result back through the text
//   and extra paths in one atomic pass (text, cursor, selection, goal-x,
//   history).
// Rationale: design D8 — the extended profile routes editing effects
//   through the editor-buffer operations; design D5 — the hit-test and
//   design D6 — the undo timeline each live in their own seam module, and
//   this is their intent-application twin (the buffer facade stays the
//   stable public surface).
import { select, setPath } from "../../effects/paths.js";
import { initialUndoHistory } from "./undo.js";
import { deleteByCluster, deleteForward, insertText, moveByCluster, moveByLine, moveByWord, moveToDocumentBoundary, moveToLineBoundary, redo, selectAll, undo, } from "./buffer.js";
// The editor buffer state an editing op works on, derived from the
// textarea state through its carried paths (text_state_split plus the
// extended state: goal-x and history).
export function editorBufferFrom(state, textPath, extraPath) {
    const text = select(state, textPath);
    const cursor = select(state, [...extraPath, ["keypath", "cursor"]]);
    const selectCursor = select(state, [...extraPath, ["keypath", "select-cursor"]]);
    const history = select(state, [...extraPath, ["keypath", "history"]]) ?? initialUndoHistory();
    const goalX = select(state, [...extraPath, ["keypath", "goal-x"]]) ?? 0;
    return { text, anchor: selectCursor ?? cursor, head: cursor, goalX, history };
}
// Write a computed editor-buffer result back through the textarea's
// paths in one pass: the text through its app-state path, the cursor and
// selection through the extra map's keypaths, and the goal x and history
// through the extra map's keypaths — the atomic multi-path edit update
// (text_state_split, design D4/D6).
export function writeBufferState(state, next, textPath, extraPath) {
    let out = setPath(state, textPath, next.text);
    out = setPath(out, [...extraPath, ["keypath", "cursor"]], next.head);
    out = setPath(out, [...extraPath, ["keypath", "select-cursor"]], next.anchor === next.head ? null : next.anchor);
    out = setPath(out, [...extraPath, ["keypath", "goal-x"]], next.goalX);
    out = setPath(out, [...extraPath, ["keypath", "history"]], next.history);
    return out;
}
const opFns = {
    "delete-backward": (buf) => deleteByCluster(buf),
    "delete-forward": (buf) => deleteForward(buf),
    "backward-char": (buf, extend, metrics) => moveByCluster(buf, -1, extend, metrics),
    "forward-char": (buf, extend, metrics) => moveByCluster(buf, 1, extend, metrics),
    "previous-line": (buf, extend, metrics) => moveByLine(buf, -1, metrics, extend),
    "next-line": (buf, extend, metrics) => moveByLine(buf, 1, metrics, extend),
    "backward-word": (buf, extend, metrics) => moveByWord(buf, -1, extend, metrics),
    "forward-word": (buf, extend, metrics) => moveByWord(buf, 1, extend, metrics),
    "move-to-line-start": (buf, extend, metrics) => moveToLineBoundary(buf, "start", extend, metrics),
    "move-to-line-end": (buf, extend, metrics) => moveToLineBoundary(buf, "end", extend, metrics),
    "move-to-document-start": (buf, extend, metrics) => moveToDocumentBoundary(buf, "start", extend, metrics),
    "move-to-document-end": (buf, extend, metrics) => moveToDocumentBoundary(buf, "end", extend, metrics),
    "select-all": (buf) => selectAll(buf),
    undo: (buf) => undo(buf),
    redo: (buf) => redo(buf),
};
// The editor-buffer operation an extended editing intent routes to, and
// the write-back of the resulting buffer state (design D5/D6/D8).
export function applyBufferIntent(state, intent, metrics) {
    const op = intent[0];
    const rest = intent.slice(1);
    const textPath = rest[0];
    const extraPath = rest[1];
    const extend = rest[2] ?? false;
    if (op === "insert-text") {
        const buf = editorBufferFrom(state, rest[1], rest[2]);
        const next = insertText(buf, rest[0], { now: rest[3] ?? 0, metrics });
        return writeBufferState(state, next, rest[1], rest[2]);
    }
    if (op === "insert-newline") {
        const buf = editorBufferFrom(state, textPath, extraPath);
        const next = insertText(buf, "\n", { now: rest[2] ?? 0, metrics });
        return writeBufferState(state, next, textPath, extraPath);
    }
    const opFn = opFns[op];
    if (opFn === undefined)
        return state;
    const next = opFn(editorBufferFrom(state, textPath, extraPath), extend, metrics);
    return writeBufferState(state, next, textPath, extraPath);
}
