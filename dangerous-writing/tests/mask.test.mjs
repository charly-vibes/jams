// Blind mode must show whitespace AS whitespace (jam report #1): only
// visible characters become middots — spaces, tabs and newlines keep
// their natural width so the masked page still reads as a page.
// The mask is 1:1 per UTF-16 code unit so cursor/selection/wrap index
// math stays exact (same contract as before, minus the dot-eaten spaces).
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../main.js", import.meta.url), "utf8");
const start = src.indexOf("function maskText");
const end = src.indexOf("// ── the view: the writing screen");
if (start < 0 || end < 0) throw new Error("maskText not found in main.js");
const maskText = new Function(src.slice(start, end) + "\nreturn maskText;")();

let failures = 0;
function check(name, cond, detail) {
    if (!cond) { failures += 1; console.log("FAIL", name, detail ?? ""); }
    else console.log("ok  ", name);
}

const t = "two  words\nand a tab\there";
const m = maskText(t);

check("length preserved", m.length === t.length);
check("newlines survive", m.split("\n").length === t.split("\n").length);
check("whitespace positions preserved",
    [...t].every((ch, i) => /\s/.test(ch) === /\s/.test(m[i])), JSON.stringify(m));
check("visible chars masked", !/[^\s·]/.test(m), JSON.stringify(m));

// maskText applied to the same text twice is stable (pure function)
check("mask is stable", maskText(m) === m);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
