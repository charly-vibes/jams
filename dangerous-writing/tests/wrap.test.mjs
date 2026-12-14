// Standalone checks for wrapToWidth (extracted from main.js, no browser).
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../main.js", import.meta.url), "utf8");
const start = src.indexOf("function wrapToWidth");
const end = src.indexOf("// ── the app handler");
if (start < 0 || end < 0) throw new Error("wrapToWidth not found in main.js");
const fn = new Function(src.slice(start, end) + "\nreturn wrapToWidth;")();

const m10 = (t) => [t.length * 10]; // 10px per char

let failures = 0;
function check(name, cond, detail) {
    if (!cond) { failures += 1; console.log("FAIL", name, detail ?? ""); }
    else console.log("ok  ", name);
}
function mapIntact(name, w, srcText) {
    check(name + ": map covers all indices", w.map.length === srcText.length + 1
        && w.map.every((v) => typeof v === "number"), `len ${w.map.length} vs ${srcText.length + 1}`);
    check(name + ": monotonic", w.map.every((v, i) => i === 0 || v >= w.map[i - 1]));
    check(name + ": end maps to new end", w.map[srcText.length] === w.text.length);
}

// fits verbatim
const a = fn("short line", 200, m10);
check("fits: unchanged", a.text === "short line");
mapIntact("fits", a, "short line");

// wraps at spaces, cursor tracks its word: "brown"(10) stays line 1, "fox"(16) starts line 2
const b = fn("The quick brown fox jumps over the lazy dog", 150, m10);
check("wrap: three lines", b.text === "The quick brown\nfox jumps over\nthe lazy dog", JSON.stringify(b.text));
mapIntact("wrap", b, "The quick brown fox jumps over the lazy dog");
check("wrap: cursor on brown", b.text[b.map[10]] === "b", `text[${b.map[10]}] = ${JSON.stringify(b.text[b.map[10]])}`);
check("wrap: cursor on fox (line 2 start)", b.text[b.map[16]] === "f", `text[${b.map[16]}] = ${JSON.stringify(b.text[b.map[16]])}`);

// double spaces preserved on non-broken runs; collapsed at a break
const c = fn("a  double  space line here", 100, m10);
check("spaces: preserved mid-line", c.text.includes("a  double"), JSON.stringify(c.text));
mapIntact("spaces", c, "a  double  space line here");

// monster word hard-breaks, content preserved
const d = fn("superlongunbreakablewordcontinuesforever", 120, m10);
check("monster: content preserved", d.text.replace(/\n/g, "") === "superlongunbreakablewordcontinuesforever");
mapIntact("monster", d, "superlongunbreakablewordcontinuesforever");

// multiline untouched when wide
const e = fn("one\ntwo\nthree", 1000, m10);
check("multiline: unchanged", e.text === "one\ntwo\nthree");
mapIntact("multiline", e, "one\ntwo\nthree");

// selection spanning a break: both ends remap monotonically
const f = fn("aaaa bbbb cccc dddd eeee ffff", 100, m10);
const sel = f.map[10] < f.map[20];
check("selection: start < end after remap", sel);
mapIntact("selection", f, "aaaa bbbb cccc dddd eeee ffff");

// empty text
const g = fn("", 100, m10);
check("empty: identity", g.text === "" && g.map.length === 1 && g.map[0] === 0);

// realistic session text at narrow width (10px/char ≈ 35 chars)
const h = fn("Stopping now to watch t and then I keep going with more words to fill", 350, m10);
mapIntact("session", h, "Stopping now to watch t and then I keep going with more words to fill");
check("session: content preserved", h.text.replace(/\n/g, " ").replace(/  +/g, " ").trim()
    === "Stopping now to watch t and then I keep going with more words to fill".trim(), JSON.stringify(h.text));

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
