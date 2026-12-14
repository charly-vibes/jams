// Purpose: the bench demos' fitted text helper (add-demo-visual-polish
//   task 2.4) — long status/summary lines become several single-line
//   labels that stay inside the 300 px drawn root after the 44 px
//   button floor grew every control row.
// Responsibilities: `fittedLabels(text, maxWidth?)` greedily wraps a
//   string at spaces against the injected live label measure and returns
//   one frozen label node per line; `fitRows` splits a row of elements
//   into chunks whose measured widths stay inside the stage width.
// Rationale: corpus labels are single-line by definition (tambor-0rp),
//   so the pure-realm answer to a line wider than the stage is several
//   labels, not a CSS patch — the same rule docs/page.ts applies to
//   prose. `currentLabelMeasure` is the measure the renderer will use,
//   so a wrapped line cannot drift from its painted width. Words wider
//   than the stage ride as their own line (a line cannot shrink below
//   its longest word).
import { currentLabelMeasure, label, } from "../../views/nodes.js";
import { VIEWPORT } from "../../spa/viewport.js";
const STAGE_WIDTH = VIEWPORT[0];
// Greedy word wrap against the live label measure: one line per label.
export function fittedLabels(text, maxWidth = STAGE_WIDTH) {
    const measure = currentLabelMeasure();
    if (measure(text)[0] <= maxWidth)
        return [label(text)];
    const lines = [];
    let line = "";
    for (const word of text.split(" ")) {
        const candidate = line === "" ? word : `${line} ${word}`;
        if (line === "" || measure(candidate)[0] <= maxWidth) {
            line = candidate;
        }
        else {
            lines.push(line);
            line = word;
        }
    }
    if (line !== "")
        lines.push(line);
    return lines.map((entry) => label(entry));
}
// Greedy packing of already-built elements into horizontal bands whose
// measured widths stay inside the stage: the answer for grids and tile
// rows whose column count was tuned to the old 28 px buttons.
export function packRows(items, widthOf, maxWidth = STAGE_WIDTH) {
    const rows = [];
    let row = [];
    let used = 0;
    for (const item of items) {
        const width = widthOf(item);
        if (row.length > 0 && used + width > maxWidth) {
            rows.push(row);
            row = [item];
            used = width;
        }
        else {
            row.push(item);
            used += width;
        }
    }
    if (row.length > 0)
        rows.push(row);
    return rows;
}
