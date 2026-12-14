// Purpose: the notebook expression interpreter (tambor-54j.9) — the
//   tokenizer, Pratt parser, identifier collection and the no-eval
//   evaluator over Float64Array array ops, ported from the chat-repo
//   artifact (docs/reference/chat-repo-cold-read/artifacts/
//   tambor-notebook.html.txt) and kept DOM-free and eval-free: a
//   published page may block eval, and arbitrary code execution is the
//   risk the interpreter replaces.
// Responsibilities: MAXN (the array-length cap); tokenize/parse (the
//   expression grammar: numbers, identifiers, calls, + - * / % ^ and
//   unary minus with the artifact's precedence); idsOf (the identifiers
//   an AST reads — the dependency-inference input); the F1 elementwise
//   math table and the FN array table (sin cos tan abs sqrt exp log
//   floor round / sum len mean min max range linspace plot); ev (the
//   evaluator against a look(name) callback — unknown functions and
//   length mismatches throw per-cell errors).
// Rationale: the in-process evaluator is the same interpreter the
//   Worker wraps (worker-main.ts), so the core contract tests and the
//   killable off-thread run exercise one implementation. Everything here
//   is pure: no DOM, no host globals, every failure a thrown Error the
//   caller attaches to its cell.
// The array-length cap: range/linspace allocations above it are a cell
// error, not an OOM (the artifact's budget).
export const MAXN = 1e6;
// The binary operator table and its precedence (the artifact's grammar).
const OPS = {
    "+": (a, b) => a + b,
    "-": (a, b) => a - b,
    "*": (a, b) => a * b,
    "/": (a, b) => a / b,
    "%": (a, b) => a % b,
    "^": Math.pow,
};
// The elementwise math functions (F1): broadcast over arrays.
const F1 = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    abs: Math.abs,
    sqrt: Math.sqrt,
    exp: Math.exp,
    log: Math.log,
    floor: Math.floor,
    round: Math.round,
};
// The elementwise map: a scalar maps directly, an array elementwise.
function map1(f, a) {
    if (!(a instanceof Float64Array))
        return f(a);
    const r = new Float64Array(a.length);
    for (let i = 0; i < a.length; i++)
        r[i] = f(a[i]);
    return r;
}
// The binary zip: scalar/scalar is scalar; an array operand broadcasts
// the other side; two arrays must match length. Length checking and
// element addressing live in the zipXxx helpers (pretender script
// thresholds — keep the branches out of the hot loop's owner).
function zip(f, a, b) {
    const sa = !(a instanceof Float64Array);
    const sb = !(b instanceof Float64Array);
    if (sa && sb)
        return f(a, b);
    checkZipLengths(a, b, sa, sb);
    const n = zipLength(a, b, sa);
    const r = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        r[i] = f(zipAt(a, i, sa), zipAt(b, i, sb));
    }
    return r;
}
// Two array operands must match element counts (the broadcast error).
function checkZipLengths(a, b, sa, sb) {
    if (!sa && !sb && a.length !== b.length) {
        throw new Error(`length mismatch ${a.length} vs ${b.length}`);
    }
}
// The zip's element count: the array side's length when one operand is
// an array; the scalar-broadcast path defaults to length 1.
function zipLength(a, b, sa) {
    if (sa)
        return b.length;
    return a instanceof Float64Array ? a.length : 1;
}
// One zip element: the scalar operand broadcasts unchanged.
function zipAt(v, i, scalar) {
    return scalar ? v : v[i];
}
// The array reduction core.
function red(a, f, z) {
    if (!(a instanceof Float64Array))
        return a;
    let s = z;
    for (let i = 0; i < a.length; i++)
        s = f(s, a[i]);
    return s;
}
// The array function table (FN): reductions, constructors, plot.
// sumOf/lenOf are hoisted so mean can compose them without a
// self-referential table lookup.
function sumOf(a) {
    return red(a, (s, x) => s + x, 0);
}
function lenOf(a) {
    return a instanceof Float64Array ? a.length : 1;
}
const FN = {
    sum: (a) => sumOf(a),
    len: (a) => lenOf(a),
    mean: (a) => sumOf(a) / lenOf(a),
    min: (a) => red(a, Math.min, Number.POSITIVE_INFINITY),
    max: (a) => red(a, Math.max, Number.NEGATIVE_INFINITY),
    range: (a, b) => {
        const to = Number(b === undefined ? a : b);
        const from = b === undefined ? 0 : Number(a);
        const n = Math.max(0, Math.ceil(to - from));
        if (n > MAXN)
            throw new Error("array too large");
        const r = new Float64Array(n);
        for (let i = 0; i < n; i++)
            r[i] = from + i;
        return r;
    },
    linspace: (a, b, n) => {
        const count = Math.floor(n);
        if (!(count >= 2) || count > MAXN)
            throw new Error("linspace needs 2 ≤ n ≤ 1e6");
        const from = Number(a);
        const to = Number(b);
        const r = new Float64Array(count);
        for (let i = 0; i < count; i++)
            r[i] = from + (to - from) * i / (count - 1);
        return r;
    },
    plot: (x, y) => {
        if (!(x instanceof Float64Array) || !(y instanceof Float64Array) || x.length !== y.length) {
            throw new Error("plot needs two arrays of equal length");
        }
        return { plot: [x, y] };
    },
};
// Is `name` a built-in function (elementwise or array)? Definitions
// may not shadow the vocabulary (the artifact's built-in rule).
export function isBuiltin(name) {
    return name in F1 || name in FN;
}
// The identifiers an AST reads, in order (dependency inference).
export function idsOf(n) {
    const o = [];
    const walk = (node) => {
        if (node.t === "id")
            o.push(node.n);
        else if (node.t === "neg")
            walk(node.e);
        else if (node.t === "bin") {
            walk(node.l);
            walk(node.r);
        }
        else if (node.t === "call")
            node.args.forEach(walk);
    };
    walk(n);
    return o;
}
// The evaluator: numbers, identifier lookups, elementwise negation,
// zipped binary ops, and calls over F1/FN. A call to an unknown
// function is a per-cell error (never eval, never a global lookup).
export function ev(n, look) {
    switch (n.t) {
        case "num":
            return n.v;
        case "id":
            return look(n.n);
        case "neg":
            return map1((x) => -x, ev(n.e, look));
        case "bin": {
            const op = OPS[n.o];
            return zip(op, ev(n.l, look), ev(n.r, look));
        }
        case "call": {
            const a = n.args.map((x) => ev(x, look));
            const f1 = F1[n.f];
            if (f1 !== undefined)
                return map1(f1, a[0]);
            const fn = FN[n.f];
            if (fn !== undefined)
                return fn(...a);
            throw new Error(`unknown function ${n.f}`);
        }
    }
}
