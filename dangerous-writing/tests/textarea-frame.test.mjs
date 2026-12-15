// The textarea frame must wrap the TEXT box, never the cursor/selection
// overlays: those sit at character-index coordinates (1 char = 1 px at
// cellScale 1), so once the cursor index passes the widest wrapped line's
// pixel width the frame — and the whole drawn surface — grew to the
// right on every keystroke (jam report: "width starts growing after
// ~100 words while the text keeps its size").
import { readFileSync } from "node:fs";

const taPath = new URL("../vendor/tambor/components/textarea/textarea.js", import.meta.url);
const geomPath = new URL("../vendor/tambor/views/geometry.js", import.meta.url);
const nodesPath = new URL("../vendor/tambor/views/nodes.js", import.meta.url);

const { textarea } = await import(taPath);
const { bounds } = await import(geomPath);
const { label } = await import(nodesPath);

let failures = 0;
function check(name, cond, detail) {
    if (!cond) { failures += 1; console.log("FAIL", name, detail ?? ""); }
    else console.log("ok  ", name);
}

const FOCUS = [["keypath", "text"]];
function build(text, cursor, selectCursor) {
    return textarea({
        text,
        textPath: FOCUS,
        extraPath: [["keypath", "ta"]],
        state: { cursor, "select-cursor": selectCursor ?? null, "down-pos": null, mpos: null, "last-click": null },
        focus: FOCUS,
        profile: "extended",
        metrics: null,
    });
}

const text = "hello wrapped editor line";
const labelW = bounds(label(text))[0];
const frameW = bounds(build(text, 5))[0]; // cursor inside the text: the honest frame

check("frame wraps the text box", frameW === labelW + 10,
    `frame ${frameW} vs label ${labelW} + 10`);

const far = build(text, 3000);
check("cursor past the text does not grow the frame", bounds(far)[0] === frameW,
    `bounds ${JSON.stringify(bounds(far))} vs frame ${frameW}`);

const sel = build(text, 5, 2900);
check("a long selection does not grow the frame", bounds(sel)[0] === frameW,
    `bounds ${JSON.stringify(bounds(sel))} vs frame ${frameW}`);

// regression anchor: the source computes frame bounds from the body,
// not from the label — the patch makes it label-based
const src = readFileSync(taPath, "utf8");
check("frame bounds derive from the label", src.includes("bounds([label(t)])"),
    "expected textarea() to size its frame via bounds([label(t)])");

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
