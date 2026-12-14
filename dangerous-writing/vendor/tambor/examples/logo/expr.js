// Purpose: the Logo tokenizer and expression reader of the example.logo
//   demo (tambor-y9d.2) — pure text → tokens and token-stream → value
//   machinery, with no world or state access.
// Responsibilities: tokenize (comment stripping, bracket splitting,
//   operator splitting — unspaced operator runs become separate tokens
//   while a leading minus stays with its number, tambor-mgb;
//   lowercasing); stripDefs (skip `to … end` bodies — registration
//   happens in the fold, not during execution); defsOf (collect the
//   `to name :params body end` definitions of one entry); readBlock
//   (balanced-bracket block reader); the expression grammar expr/sum/
//   term/fac with :variable lookup and truthy-number coercion; num —
//   the numeric coercion that rejects non-finite values as a typed
//   error (tambor-mgb).
// Rationale: the wanna-chat session demo is the design authority for
//   the grammar (insights/dynamic-environment.md); this port changes
//   presentation only. Demo-local logic — no corpus semantics live
//   here; see interpreter.ts for the fold.
// Tokenize: strip comments, split brackets onto their own tokens, split
// operator runs onto their own tokens (standard Logo tokenizer behavior,
// tambor-mgb: `10+5`, `360/5`, `:n*2` read as three tokens each),
// lowercase, drop empties. A minus preceded by a token character is
// subtraction and splits; a leading minus is a negative number and stays
// with its digits (`fd -5` keeps `-5` whole) — the negative-number vs
// subtraction ambiguity resolves to the pinned prefix reading.
export function tokenize(src) {
    return src
        .replace(/;.*$/gm, "")
        .replace(/[[\]()]/g, " $& ")
        .replace(/([+*/<>=])/g, " $1 ")
        .replace(/(?<=\S)-/g, " - ")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
}
// Skip the body of a `to … end` definition.
export function stripDefs(toks) {
    const out = [];
    let skipping = false;
    for (const t of toks) {
        if (skipping) {
            if (t === "end")
                skipping = false;
            continue;
        }
        if (t === "to") {
            skipping = true;
            continue;
        }
        out.push(t);
    }
    return out;
}
// Collect the `to … end` definitions of one token stream into procs.
export function defsOf(toks, procs) {
    for (let i = 0; i < toks.length; i++) {
        if (toks[i] !== "to")
            continue;
        const name = toks[i + 1];
        if (typeof name !== "string")
            return;
        let j = i + 2;
        const params = [];
        while (typeof toks[j] === "string" && toks[j][0] === ":") {
            params.push(toks[j].slice(1));
            j++;
        }
        const body = [];
        while (j < toks.length && toks[j] !== "end") {
            body.push(toks[j]);
            j++;
        }
        procs[name] = { params, body };
        i = j; // the for's i++ lands past the matching end
    }
}
// Balanced-bracket block reader: the tokens between [ and its match.
export function readBlock(P) {
    const open = P.t[P.i];
    if (open !== "[")
        throw new Error("expected [");
    let depth = 0;
    const start = P.i;
    do {
        if (P.t[P.i] === "[")
            depth++;
        if (P.t[P.i] === "]")
            depth--;
        P.i++;
        if (P.i > P.t.length + 1)
            throw new Error("missing ]");
    } while (depth > 0 && P.i <= P.t.length);
    if (depth > 0)
        throw new Error("missing ]");
    return P.t.slice(start + 1, P.i - 1);
}
// Arithmetic contexts coerce the boolean comparison result truthily
// (true = 1, false = 0) — the original's loose typing, made explicit —
// and reject non-finite values as a typed error (tambor-mgb): a
// division by zero (or any other non-finite result) must never poison
// the turtle with Infinity/NaN and corrupt the SVG path data; every
// number entering the world flows through this coercion.
export function num(v) {
    const n = typeof v === "number" ? v : v ? 1 : 0;
    if (!Number.isFinite(n))
        throw new Error("a finite number was expected, got " + String(n));
    return n;
}
// Expression grammar: expr = sum ((<|>|=) sum)?; sum = term ((+|-) term)*;
// term = factor ((*|/) factor)*; factor = number | :var | (expr) | -factor.
// The comparison operators return a boolean consumed truthily by `if`.
export function expr(P, env) {
    const a = sum(P, env);
    const op = P.t[P.i];
    if (op === "<" || op === ">" || op === "=") {
        P.i++;
        const b = sum(P, env);
        return op === "<" ? a < b : op === ">" ? a > b : a === b;
    }
    return a;
}
function sum(P, env) {
    let a = term(P, env);
    while (P.t[P.i] === "+" || P.t[P.i] === "-") {
        const op = P.t[P.i++];
        const b = term(P, env);
        a = op === "+" ? a + b : a - b;
    }
    return a;
}
function term(P, env) {
    let a = fac(P, env);
    while (P.t[P.i] === "*" || P.t[P.i] === "/") {
        const op = P.t[P.i++];
        const b = fac(P, env);
        a = op === "*" ? a * b : a / b;
    }
    return a;
}
function fac(P, env) {
    const t = P.t[P.i++];
    if (t === undefined)
        throw new Error("a number was expected");
    if (t === "-")
        return -fac(P, env);
    if (t === "(") {
        const v = expr(P, env);
        P.i++;
        return num(v);
    }
    if (t[0] === ":") {
        const k = t.slice(1);
        if (!(k in env))
            throw new Error("no value for :" + k);
        return env[k];
    }
    const n = Number(t);
    if (Number.isNaN(n))
        throw new Error("a number was expected, got " + t);
    return n;
}
