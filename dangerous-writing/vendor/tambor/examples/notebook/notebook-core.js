// Purpose: the reactive notebook core model (tambor-54j.9) — the pure,
//   DOM-free, Node-testable half of the B9 example: dependency
//   inference from identifiers, one definition per name, topological
//   order, and incremental evaluation that re-runs only the transitive
//   dependents of the dirty set (plus previously-errored cells) while
//   untouched values are reused BY IDENTITY. Ported from the chat-repo
//   artifact; tambor's real model/views/effects replace the mini-port's
//   DOM layer.
// Responsibilities: the Cell/Val/OutEntry/CellInfo shapes; analyze
//   (per-cell parse, reads inference, name/defs map, cycle and
//   duplicate-definition reporting, slider-input validation); the
//   affected-set closure (dirty seeds + transitive dependents over the
//   reverse reader index + previously-errored cells); runAll (the
//   topological evaluation loop with the identity-reuse merge, per-cell
//   error capture and the touched list the Worker merge needs).
// Rationale: state is plain data — cells `{id, src}`, sliders as a map,
//   out as a map of plain entries — so the view stays a pure function
//   and the Worker boundary is a structured clone away. No eval: the
//   evaluator is notebook-eval.ts's interpreter, the same one the
//   Worker wraps. `touched` (everything not reused this run) lets the
//   app merge a Worker reply without losing the identity reuse the
//   incremental contract pins.
import { ev, idsOf, isBuiltin } from "./notebook-eval.js";
import { parse, tokenize } from "./notebook-parse.js";
// The host clock, resolved structurally (performance sits outside the
// ES2022 lib — the phase-timers pattern).
function clock() {
    return globalThis
        .performance ?? { now: () => Date.now() };
}
// Parse one cell's expression part and collect its reads; a `name =`
// prefix defines a name (the definition form), otherwise the cell is
// an output. Every failure becomes inf.err — never a thrown analysis.
function parseCell(c) {
    const m = /^\s*([A-Za-z_]\w*)\s*=(?!=)([\s\S]*)$/.exec(c.src);
    const name = m === null || m[1] === undefined ? null : m[1];
    const body = m === null || m[2] === undefined ? c.src : m[2];
    const base = { name, reads: [], err: null, input: null };
    if (body.trim().length === 0)
        return { inf: { ...base, err: "empty cell" }, ast: null, body: null };
    try {
        const ast = parse(tokenize(body));
        const reads = [...new Set(idsOf(ast))];
        const input = sliderInput(name, ast);
        return { inf: { ...base, reads, input }, ast, body };
    }
    catch (e) {
        return { inf: { ...base, err: e instanceof Error ? e.message : String(e) }, ast: null, body: null };
    }
}
// A slider cell must define a name and carry four numeric arguments —
// anything else is the usage error (the artifact's slider rule).
function sliderInput(name, ast) {
    if (!(ast.t === "call" && ast.f === "slider"))
        return null;
    const args = ast.args;
    const numeric = args.length === 4 && args.every((a) => a.t === "num");
    if (name === null || !numeric)
        throw new Error("use: name = slider(min, max, step, value)");
    return [args[0], args[1], args[2], args[3]].map((a) => a.v);
}
// The definition pass: the first definition of a name wins; a second
// definition (or a built-in shadow) errs the LATER cell — matching the
// artifact's one-definition-per-name rule.
function define(info, defs, id) {
    const inf = info[id];
    if (inf === undefined)
        return;
    const name = inf.name;
    if (name === null || inf.err !== null)
        return;
    if (name in defs) {
        info[id] = { ...inf, err: `${name} is defined twice` };
        return;
    }
    if (isBuiltin(name)) {
        info[id] = { ...inf, err: `${name} is a built-in` };
        return;
    }
    defs[name] = id;
}
// Depth-first topological visit: dependencies first, cycle detection
// over the mark map (1 = on stack, 2 = done); a back edge errs the
// reading cell with the cycle path.
function visit(id, path, info, defs, mark, order) {
    const m = mark[id];
    if (m === 2)
        return;
    mark[id] = 1;
    const inf = info[id];
    if (inf === undefined)
        return;
    for (const r of inf.reads) {
        const d = defs[r];
        if (d === undefined)
            continue;
        if (d === id || mark[d] === 1) {
            info[id] = { ...inf, err: `cycle: ${[...path, id, r].join(" → ")}` };
            continue;
        }
        visit(d, [...path, id], info, defs, mark, order);
    }
    mark[id] = 2;
    if (info[id]?.err === null)
        order.push(id);
}
// analyze: parse every cell, resolve definitions, then topo-visit.
export function analyze(cells) {
    const info = {};
    const defs = {};
    const asts = {};
    for (const c of cells) {
        const parsed = parseCell(c);
        info[c.id] = parsed.inf;
        asts[c.id] = parsed.ast;
        define(info, defs, c.id);
    }
    const mark = {};
    const order = [];
    for (const c of cells) {
        if (info[c.id]?.err === null)
            visit(c.id, [], info, defs, mark, order);
    }
    return { info, defs, order, asts };
}
// The affected set: full (every cell) when dirty is null (Full mode /
// structural ops), otherwise the dirty seeds plus their transitive
// dependents over the reverse reader index, plus every
// previously-errored cell (an upstream fix may un-error them).
function affected(cells, info, prev, dirty, readers) {
    if (dirty === null)
        return new Set(cells.map((c) => c.id));
    const aff = new Set();
    const q = [...dirty];
    for (const c of cells) {
        if (prev[c.id]?.err !== undefined)
            q.push(c.id);
    }
    while (q.length > 0) {
        const id = q.pop();
        if (id === undefined || aff.has(id))
            continue;
        aff.add(id);
        const name = info[id]?.name;
        if (name !== undefined && name !== null) {
            for (const x of readers[name] ?? [])
                q.push(x);
        }
    }
    return aff;
}
// Evaluate one ordered cell: a slider reads its current value (the
// sliders map, else its default); anything else evaluates the AST
// against the running values — an upstream failure surfaces as the
// per-cell "upstream error".
function evalCell(id, inf, ast, sliders, look) {
    try {
        if (inf.input !== null) {
            const v = sliders[id] ?? inf.input[3];
            return { v };
        }
        if (ast === null)
            return { err: inf.err ?? "not run" };
        return { v: ev(ast, look) };
    }
    catch (e) {
        return { err: e instanceof Error ? e.message : String(e) };
    }
}
// runAll: analyze, close the affected set, evaluate in topological
// order (reusing prev BY IDENTITY outside the affected set), then error
// every cell that never produced an entry. `ran` counts real
// evaluations; `touched` is the identity-reuse complement (the merge
// contract).
export function runAll(cells, sliders, prev, dirty) {
    const t0 = clock().now();
    const { info, defs, order, asts } = analyze(cells);
    const readers = {};
    for (const c of cells) {
        for (const r of info[c.id]?.reads ?? [])
            (readers[r] ??= []).push(c.id);
    }
    const aff = affected(cells, info, prev, dirty, readers);
    const out = {};
    const vals = {};
    const reused = new Set();
    let ran = 0;
    const look = (n) => {
        if (n in vals)
            return vals[n];
        const d = defs[n];
        throw new Error(d !== undefined ? `upstream error in ${n}` : `${n} is not defined`);
    };
    for (const id of order) {
        const inf = info[id];
        if (inf === undefined)
            continue;
        const p = prev[id];
        if (!aff.has(id) && p !== undefined) {
            reuseCell(id, p, out, reused);
        }
        else {
            ran++;
            out[id] = evalCell(id, inf, asts[id] ?? null, sliders, look);
        }
        const v = out[id]?.v;
        if (inf.name !== null && v !== undefined)
            vals[inf.name] = v;
    }
    fillMissingOut(cells, info, out);
    const touched = cells.map((c) => c.id).filter((id) => !reused.has(id));
    return { out, info, touched, ran, ms: clock().now() - t0 };
}
// An untouched cell keeps its previous entry BY IDENTITY (the
// incremental contract) and is marked reused for the touched report.
function reuseCell(id, p, out, reused) {
    out[id] = p;
    reused.add(id);
}
// Cells the topological pass never reached get their per-cell error or
// a "not run" marker.
function fillMissingOut(cells, info, out) {
    for (const c of cells) {
        if (!(c.id in out))
            out[c.id] = { err: info[c.id]?.err ?? "not run" };
    }
}
