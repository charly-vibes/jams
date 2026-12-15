// dangerous-writing — the Squibler dangerous-prompt clone, editor surface
// built on the vendored tambor library (vendor/tambor/ = @charly-vibes/tambor
// dist, plain ESM, imported by relative path — no bundler, no import map).
//
// Architecture (the tambor way):
//   - ONE app over ONE plain state cell; the view is a pure derivation.
//   - The tambor view owns the writing screen: prompt, textarea, grace
//     meter, HUD row (words, snooze, give-up).
//   - The host (this module) owns time: the grace timer and the snooze
//     pause, plus DOM overlays (landing / result). Host ↔ app
//     communication is dispatched intents; app → host notifications ride
//     commit subscribe. When the grace is spent the session STOPS —
//     failure, no deletion.
//   - Theme: michael's grayscale ramp only, via the same CSS-var
//     mechanism — tambor's DOM backend emits var(--tambor-<role>) for
//     token inks, the page defines those properties per scheme.

import {
    makeApp,
    defaultHandler,
    cell,
    CONTAINER_SIZE_KEY,
} from "./vendor/tambor/effects/dispatch.js";
import {
    applyTextareaIntents,
    initialTextareaExtra,
} from "./vendor/tambor/components/textarea/edit.js";
import { textarea } from "./vendor/tambor/components/textarea/textarea.js";
import {
    label,
    rectangle,
    button,
    translate,
    withColor,
    spacer,
} from "./vendor/tambor/views/nodes.js";
import { verticalLayout, horizontalLayout } from "./vendor/tambor/views/layout.js";
import { configureLabelMeasure, currentLabelMeasure } from "./vendor/tambor/views/nodes.js";
import {
    ambientColor,
    resolveAmbientTheme,
    ambientScheme,
} from "./vendor/tambor/ui/ambient-theme.js";
import { DomBackend } from "./vendor/tambor/render/dom.js";
import { realDomFactory } from "./vendor/tambor/interop/domhost.js";
import { domMeasure } from "./vendor/tambor/spa/font.js";
import {
    wireSurface,
    frameCoalescer,
    attachInputSurface,
} from "./vendor/tambor/spa/mount-wire.js";
import { wireSurfaceInput } from "./vendor/tambor/spa/surface-input.js";
import { wireExtentSizing } from "./vendor/tambor/spa/extent.js";
import { wireDebugSnapshot } from "./vendor/tambor/spa/mount-debug.js";
import {
    spaFocusView,
    registerSpaFocus,
    setFocusSurface,
} from "./vendor/tambor/spa/focus.js";
import { PROMPTS } from "./prompts.js";

// ── constants ───────────────────────────────────────────────────────

const LINE_HEIGHT = 18;          // must equal the body font-size (font.ts reads it)
const TEXTAREA_PAD = 16;         // wrap margin around the textarea box
const METER_HEIGHT = 4;
const SNOOZE_S = 5;
const MAX_SNOOZES = 2;

const TEXT_PATH = [["keypath", "text"]];
const EXTRA_PATH = [["keypath", "textarea-state"]];

const EDIT_INTENTS = new Set([
    "insert-text", "insert-newline", "delete-backward", "delete-forward",
    "backward-char", "forward-char", "previous-line", "next-line",
    "backward-word", "forward-word", "move-to-line-start", "move-to-line-end",
    "move-to-document-start", "move-to-document-end", "select-all",
    "undo", "redo",
]);

// ── module cells ────────────────────────────────────────────────────

const state = cell({
    text: null,                                   // string | null (textarea contract)
    "textarea-state": initialTextareaExtra(),
    prompt: "",
    phase: "idle",                                // idle | writing | failed | done | complete
    meter: 1,                                     // grace remaining 0..1
    blind: false,                                 // text hidden while writing
    snoozes: 0,                                   // snoozes used
    goalType: "none",                             // none | words | time
    goalValue: 0,                                 // target word count or seconds
    fulfillment: 0,                               // goal progress 0..1
    goalLabel: "",                                // the HUD's progress text
});

let handle = null;          // the live mount handle
let hostWidth = 0;          // measured surface width
let graceMs = 5000;         // difficulty
let blindMode = false;      // blind difficulty
let goalType = "none";      // none | words | time (the active landing selection)
let goalValue = 0;
let graceDeadline = 0;
let sessionStart = 0;
let activeWritingMs = 0;   // elapsed ms the grace loop actually ran (excludes snoozed gaps)
let lastActiveTick = 0;
let seenPhase = "idle";
let seenSnoozes = 0;

// ── text geometry: hard wrap (tambor labels never soft-wrap) ───────

// Greedy word-wrap to a pixel width using the SAME measure the layout
// paints with. Returns { text, map } where map[oldIndex] = newIndex
// (monotonic; map[oldLength] = newLength) so the cursor and selection
// survive the wrap. The space run at a break collapses into the newline;
// an unbreakable word hard-breaks mid-word.
function wrapToWidth(text, width, measure) {
    const map = new Array(text.length + 1);
    const outLines = [];
    let produced = 0;
    let cur = "";

    // produced counts EMITTED chars only (emitRun) plus inserted newlines;
    // a flush re-counts nothing.
    const emitRun = (startOld, s) => {
        for (let i = 0; i < s.length; i++) { map[startOld + i] = produced; produced += 1; }
        cur += s;
    };
    const flushLine = () => { outLines.push(cur); cur = ""; };
    const insertBreak = () => { flushLine(); produced += 1; };
    // the space run collapses into the newline: every old space maps to it
    const insertBreakAtSpace = (spaceOld, space) => {
        flushLine();
        for (let i = 0; i < space.length; i++) map[spaceOld + i] = produced;
        produced += 1;
    };
    // line terminator: flush cur, then account the old \n char (or the end)
    const endLine = (nlOld, isLast) => {
        flushLine();
        map[nlOld] = produced;
        if (!isLast) produced += 1;
    };

    const rawLines = text.split("\n");
    let base = 0; // old index of the current line's first char
    for (let li = 0; li < rawLines.length; li++) {
        const line = rawLines[li];
        const isLast = li === rawLines.length - 1;

        if (line === "" || measure(line)[0] <= width) {
            // fits: emit verbatim
            emitRun(base, line);
            endLine(base + line.length, isLast);
            base += line.length + 1;
            continue;
        }

        // needs wrapping: walk space runs and words
        const toks = [];
        const re = /\s+|\S+/g;
        let m;
        while ((m = re.exec(line))) toks.push({ s: m[0], old: base + m.index, ws: /^\s+$/.test(m[0]) });

        for (let ti = 0; ti < toks.length; ti++) {
            const t = toks[ti];
            if (t.ws) {
                const next = toks[ti + 1];
                if (next && !next.ws && cur !== "" && measure(cur + next.s)[0] > width) {
                    insertBreakAtSpace(t.old, t.s);
                } else {
                    emitRun(t.old, t.s);
                }
            } else if (cur === "" && measure(t.s)[0] > width) {
                // monster word: hard-break at the widest prefix that fits
                let off = 0;
                while (off < t.s.length) {
                    let fit = 1, lo = 1, hi = t.s.length - off;
                    while (lo <= hi) {
                        const mid = (lo + hi) >> 1;
                        if (measure(t.s.substr(off, mid))[0] <= width) { fit = mid; lo = mid + 1; }
                        else hi = mid - 1;
                    }
                    emitRun(t.old + off, t.s.substr(off, fit));
                    off += fit;
                    if (off < t.s.length) insertBreak();
                }
            } else {
                emitRun(t.old, t.s);
            }
        }
        endLine(base + line.length, isLast);
        base += line.length + 1;
    }
    map[text.length] = produced;
    return { text: outLines.join("\n"), map };
}

// Apply a wrap to app state: rewrite text, remap cursor + selection.
function wrapState(s, width, measure) {
    const t = s.text;
    if (!t) return s;
    const w = wrapToWidth(t, width, measure);
    const clampIdx = (i) => Math.max(0, Math.min(i, w.map.length - 1));
    const extra = s["textarea-state"];
    const sc = extra["select-cursor"];
    return {
        ...s,
        text: w.text,
        "textarea-state": {
            ...extra,
            cursor: w.map[clampIdx(extra.cursor)] ?? 0,
            "select-cursor": sc === null ? null : (w.map[clampIdx(sc)] ?? 0),
        },
    };
}

// ── the app handler: editing intents + this jam's custom intents ────

function metrics() {
    return { measure: (t) => currentLabelMeasure()(t)[0], lineHeight: LINE_HEIGHT };
}

function appHandler() {
    return (rawState, effects, ctx) => {
        let s = rawState;
        for (const effect of effects) {
            const name = effect[0];

            if (EDIT_INTENTS.has(name)) {
                s = applyTextareaIntents(s, [effect], { profile: "extended", metrics: metrics() }).state;
                // keep the buffer inside the surface: wrap on every edit
                if (s.text && hostWidth > 0) s = wrapState(s, hostWidth - TEXTAREA_PAD, currentLabelMeasure());
                continue;
            }

            switch (name) {
                case "meter":
                    s = { ...s, meter: effect[1] };
                    break;
                case "fulfillment":
                    s = { ...s, fulfillment: effect[1], goalLabel: effect[2] ?? "" };
                    break;
                case "snooze":
                    s = { ...s, snoozes: s.snoozes + 1 };
                    break;
                case "give-up":
                    s = { ...s, phase: "done" };
                    break;
                case "complete":
                    s = { ...s, phase: "complete" };
                    break;
                case "rewrap":
                    if (s.text) s = wrapState(s, effect[1], currentLabelMeasure());
                    break;
                case "start":
                    s = {
                        text: null,
                        "textarea-state": initialTextareaExtra(),
                        prompt: effect[1].prompt,
                        phase: "writing",
                        meter: 1,
                        blind: effect[1].blind === true,
                        snoozes: 0,
                        goalType: effect[1].goalType ?? "none",
                        goalValue: effect[1].goalValue ?? 0,
                        fulfillment: 0,
                        goalLabel: "",
                    };
                    break;
                default:
                    s = defaultHandler(s, [effect], ctx);
            }
        }
        return s;
    };
}

// ── blind mode mask ─────────────────────────────────────────

// Blind mode: same length, same newlines — every VISIBLE char is a
// middot, whitespace (spaces, tabs) keeps its natural width so the
// masked page still reads as a page (jam report #1: spaces used to show
// as dots). Deliberately per-UTF-16-code-unit, NOT per grapheme cluster:
// a surrogate-pair character (most emoji) shows as two middots instead
// of one, but shown.length stays exactly s.text.length, so all index
// math (cursor, selection, wrap) stays exact. Segmenting by grapheme
// would shorten the masked string and silently desync the cursor from
// the real text — cosmetic correctness is not worth that regression.
function maskText(text) {
    return text.replace(/\S/g, "·");
}

// ── the view: the writing screen, pure over state ───────────────────

function countWords(t) {
    if (!t) return 0;
    const m = t.trim().match(/\S+/g);
    return m ? m.length : 0;
}

// the track + translated fill shape both the grace meter and the
// fulfillment bar draw; the only difference between them is the fill
// color and which state field drives the fraction
function progressBar(trackW, fillColor, fraction) {
    return [
        withColor(ambientColor("border"), rectangle(trackW, METER_HEIGHT)),
        translate(0, 0, withColor(fillColor,
            rectangle(Math.max(0, Math.min(1, fraction)) * trackW, METER_HEIGHT))),
    ];
}

function editorView(backend) {
    return (rawState, context) => {
        const s = rawState;
        const size = context?.[CONTAINER_SIZE_KEY] ?? [300, 300];
        const W = Math.max(200, Math.floor(size[0]));

        if (s.phase !== "writing") {
            return withColor(ambientColor("muted"), label(""));
        }

        const measure = currentLabelMeasure();
        const muted = ambientColor("muted");
        const ink = ambientColor("foreground");

        // prompt: reuses wrapToWidth (the same hard-break-aware wrap the
        // textarea itself uses) instead of a second, weaker wrap
        // implementation — a long unbreakable word in a prompt now gets
        // the same binary-search hard break the editor's text does.
        const promptRows = wrapToWidth(s.prompt, W - TEXTAREA_PAD * 2, measure).text
            .split("\n")
            .filter(Boolean)
            .map((l) => withColor(muted, label(l)));

        // grace meter: the inactivity budget draining toward zero
        const trackW = W - TEXTAREA_PAD * 2;
        const meterRow = progressBar(trackW, ambientColor("accent"), s.meter);

        // fulfillment bar: the goal's progress, independent of the grace
        // meter — it only grows (words written / time survived), it never
        // resets on typing, and reaching 1 ends the session as a WIN
        // (phase "complete"), never a failure.
        const hasGoal = s.goalType !== "none" && s.goalValue > 0;
        const fulfillRows = hasGoal
            ? [withColor(muted, label(s.goalLabel || "")), progressBar(trackW, ink, s.fulfillment)]
            : [];

        // HUD row: words · snooze · give up (no clock — the meter is the
        // only time signal)
        const snoozeLeft = MAX_SNOOZES - s.snoozes;
        const hud = horizontalLayout([
            withColor(ink, label(`${countWords(s.text)} words`)),
            spacer(14, LINE_HEIGHT),
            snoozeLeft > 0
                ? button(`snooze (${snoozeLeft})`, () => [["snooze"]])
                : withColor(muted, label("no snooze")),
            spacer(14, LINE_HEIGHT),
            button("give up", () => [["give-up"]]),
        ]);

        // blind mode: maskText keeps whitespace as whitespace (report #1)
        // and the length contract intact
        const shown = s.blind && s.text ? maskText(s.text) : s.text;

        const editor = textarea({
            text: shown,
            textPath: TEXT_PATH,
            extraPath: EXTRA_PATH,
            state: s["textarea-state"],
            focus: context.focus ?? null,
            font: null,
            indexForPosition: (font, text, x, y) => backend.indexForPosition(font, text, x, y),
            profile: "extended",
            metrics: metrics(),
            // bordered (default): its stroke is an ambient role and its body
            // is unfilled, so the frame themes in both schemes. The light
            // variant paints a literal near-white fill — wrong on dark.
        });

        return verticalLayout([
            ...promptRows,
            spacer(1, 8),
            editor,
            spacer(1, 10),
            meterRow,
            spacer(1, 10),
            ...fulfillRows,
            ...(hasGoal ? [spacer(1, 10)] : []),
            hud,
        ]);
    };
}

// ── mount: the mountDemo wire, with a real container size ───────────

function mountEditor(doc, container, width, height) {
    registerSpaFocus();
    resolveAmbientTheme((q) => (doc.matchMedia ? doc.matchMedia(q) : null));
    ambientScheme();

    const backend = new DomBackend({
        createElement: realDomFactory(doc),
        containerSize: [width, height],
        measure: domMeasure(doc),
    });

    const app = makeApp({
        view: spaFocusView(editorView(backend)),
        cell: state,   // shared atom: the host machine reads state.value live
        handler: appHandler(),
        backend,
    });

    const coalescer = frameCoalescer((cb) => requestAnimationFrame.call(globalThis, cb));
    const wire = wireSurface(backend, app, coalescer.paint);

    const root = backend.root;
    container.appendChild(root.host);
    const surface = attachInputSurface(backend, root);
    // attachInputSurface hardcodes the demo VIEWPORT (300×300); this jam
    // mounts at the real editor box size
    surface.host.style.setProperty("width", `${width}px`);
    surface.host.style.setProperty("height", `${height}px`);
    wireSurfaceInput(surface, wire.route, backend);
    wireExtentSizing(backend, root.host);
    // note: wireSurfaceInput already registered the focus surface wrapper
    // debug snapshot (globalThis.__tambor) is opt-in only: it is NOT
    // enabled on the shipped page unconditionally — append ?debug to the
    // URL to get it for local inspection
    const debugOn = new URLSearchParams(location.search).has("debug");
    const clearDebug = wireDebugSnapshot(app, backend, { debug: debugOn, demo: "dangerous-writing" });
    backend.draw(wire.viewFor());

    return {
        backend, app, root, surface,
        flush: () => coalescer.flush(),
        unmount: () => {
            container.removeChild(root.host);
            setFocusSurface(null);
            clearDebug?.();
            coalescer.drop();
        },
    };
}

function dispatch(effect) {
    if (handle) handle.app.dispatch([effect]);
}

// ── the grace machine (host-side timers; expiry fails — no deletion) ─

const timers = { meter: null, snooze: null };

function clearTimers() {
    for (const k of Object.keys(timers)) {
        if (timers[k] !== null) { clearInterval(timers[k]); timers[k] = null; }
    }
}

function formatGoalLabel(type, value, progress) {
    if (type === "words") return `${progress} / ${value} words`;
    if (type === "time") {
        const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
        return `${fmt(Math.min(progress, value))} / ${fmt(value)}`;
    }
    return "";
}

// Time-goal progress must track ACTIVE writing time, not wall clock
// since session start — otherwise a snooze pause (meant only to delay
// grace failure) would silently advance a writing-time goal too. Each
// tick adds the wall-clock delta since the LAST tick to activeWritingMs;
// (re)starting the loop (session start, or resuming after a snooze)
// resets lastActiveTick, so the paused gap is never added.
function startGraceLoops() {
    if (timers.meter === null) {
        lastActiveTick = performance.now();
        timers.meter = setInterval(() => {
            if (state.value.phase !== "writing") return;
            const now = performance.now();
            activeWritingMs += now - lastActiveTick;
            lastActiveTick = now;

            const left = Math.max(0, graceDeadline - now);
            dispatch(["meter", left / graceMs]);
            if (left <= 0) {
                // the grace is spent: the session stops — no deletion,
                // just failure (the subscribe listener shows the screen)
                dispatch(["set", [["keypath", "phase"]], "failed"]);
                handle?.flush();
                return;
            }

            // the fulfillment bar: it only grows, never resets, and
            // reaching 1 ends the session as a WIN ("complete"), never
            // the grace's failure
            const s = state.value;
            if (s.goalType !== "none" && s.goalValue > 0) {
                const progress = s.goalType === "words"
                    ? countWords(s.text)
                    : Math.floor(activeWritingMs / 1000);
                const fulfillment = Math.min(1, progress / s.goalValue);
                dispatch(["fulfillment", fulfillment, formatGoalLabel(s.goalType, s.goalValue, progress)]);
                if (fulfillment >= 1) {
                    dispatch(["complete"]);
                    handle?.flush();
                }
            }
        }, 100);
    }
}

// typing is the only thing that resets the grace period
function markActivity() {
    if (state.value.phase !== "writing") return;
    graceDeadline = performance.now() + graceMs;
}

function snooze() {
    if (state.value.phase !== "writing" || state.value.snoozes >= MAX_SNOOZES) return;
    clearTimers();
    let left = SNOOZE_S;
    snoozeChip.classList.remove("hidden");
    document.getElementById("snooze-count").textContent = String(left);
    timers.snooze = setInterval(() => {
        left -= 1;
        if (left <= 0) {
            snoozeChip.classList.add("hidden");
            timers.snooze = null;
            if (state.value.phase === "writing") {
                graceDeadline = performance.now() + graceMs;
                dispatch(["meter", 1]);
                startGraceLoops();
            }
        } else {
            document.getElementById("snooze-count").textContent = String(left);
        }
    }, 1000);
}

// ── overlays & DOM ──────────────────────────────────────────────────

const appEl = document.getElementById("app");
const landingEl = document.getElementById("landing");
const resultEl = document.getElementById("result");
const promptTextEl = document.getElementById("prompt-text");
const snoozeChip = document.getElementById("snooze-chip");

let prompts = [...PROMPTS].sort(() => Math.random() - 0.5);
let promptIdx = 0;
let currentPrompt = "";
let promptOff = false;   // "no prompt" picked: start with an empty page

function renderPrompt() {
    if (promptOff) {
        promptTextEl.textContent = "— writing without a prompt —";
        promptTextEl.classList.add("muted");
    } else {
        promptTextEl.textContent = "“" + currentPrompt + "”";
        promptTextEl.classList.remove("muted");
    }
}

function nextPrompt() {
    if (promptIdx >= prompts.length) {
        prompts = [...PROMPTS].sort(() => Math.random() - 0.5);
        promptIdx = 0;
    }
    currentPrompt = prompts[promptIdx++];
    renderPrompt();
}

// outcome: "failed" (grace spent), "done" (gave up), "complete" (goal met)
function showResult(outcome) {
    const s = state.value;
    const text = s.text || "";
    const words = countWords(text);
    const secs = sessionStart ? Math.max(1, Math.round((performance.now() - sessionStart) / 1000)) : 0;
    const titles = {
        failed: "The void ate your words.",
        complete: "Goal reached.",
        done: "You walked away.",
    };
    const copies = {
        failed: "You stopped typing, and it noticed.",
        complete: "You wrote through to the end.",
        done: "Survived — this time.",
    };
    document.getElementById("result-title").textContent = titles[outcome];
    document.getElementById("result-copy").textContent = copies[outcome];
    document.getElementById("result-stats").textContent =
        `${words} word${words === 1 ? "" : "s"} written · ${secs}s${s.blind ? " · blind" : ""}`;
    // the session's words, readable on every outcome (report #4): the
    // REAL text — blind mode never touched it — wraps and scrolls here
    const resultTextEl = document.getElementById("result-text");
    resultTextEl.textContent = text;
    resultTextEl.hidden = text.length === 0;
    document.getElementById("download-btn").onclick = () => downloadText(text);
    document.getElementById("copy-btn").onclick = async () => {
        try { await navigator.clipboard.writeText(text); } catch { /* best effort */ }
    };
    resultEl.classList.remove("hidden");
}

function downloadText(text) {
    const blob = new Blob([text || ""], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "dangerous-writing.txt";
    a.click();
    URL.revokeObjectURL(a.href);
}

function beginWriting() {
    landingEl.classList.add("hidden");
    resultEl.classList.add("hidden");
    seenPhase = "writing";
    seenSnoozes = 0;
    dispatch(["start", { prompt: promptOff ? "" : currentPrompt, blind: blindMode, goalType, goalValue }]);
    handle.flush();
    sessionStart = performance.now();
    activeWritingMs = 0;
    graceDeadline = sessionStart + graceMs;
    dispatch(["meter", 1]);
    startGraceLoops();
    // place the caret in the textarea without a click: the corpus
    // request-focus effect sets the focus path and focuses the surface
    dispatch(["request-focus", TEXT_PATH]);
    handle.flush();
}

// ── mount / remount ─────────────────────────────────────────────────

function mount() {
    hostWidth = Math.max(200, Math.floor(appEl.getBoundingClientRect().width));
    const h = Math.max(320, Math.round(window.innerHeight * 0.55));
    handle = mountEditor(document, appEl, hostWidth, h);

    // typing is the only activity the grace period respects
    const onKey = () => markActivity();
    handle.surface.host.addEventListener("keydown", onKey);
    handle.surface.host.addEventListener("compositionend", onKey);
    handle.surface.host.addEventListener("paste", onKey);

    // app → host: phase and snooze transitions
    handle.app.subscribe?.(() => {
        const s = state.value;
        if (s.phase !== seenPhase) {
            seenPhase = s.phase;
            if (s.phase === "failed" || s.phase === "done" || s.phase === "complete") {
                clearTimers();
                showResult(s.phase);
            }
        }
        if (s.snoozes !== seenSnoozes) {
            seenSnoozes = s.snoozes;
            snooze();
        }
    });
}

function remount() {
    if (!handle) return;
    const prev = handle;
    handle = null;
    prev.unmount();
    mount();
    // same cell: the new app resumes exactly where the old one stopped
    if (state.value.phase === "writing") {
        dispatch(["rewrap", hostWidth - TEXTAREA_PAD]);
        graceDeadline = performance.now() + graceMs;
        startGraceLoops();
    }
}
// ── boot ────────────────────────────────────────────────────────────

async function boot() {
    // fonts first: layout must measure the face the DOM will paint
    try { if (document.fonts?.ready) await document.fonts.ready; } catch { /* ok */ }
    configureLabelMeasure(domMeasure(document));
    nextPrompt();
    mount();

    let resizeTimer = null;
    new ResizeObserver(() => {
        const w = Math.floor(appEl.getBoundingClientRect().width);
        if (w > 0 && Math.abs(w - hostWidth) > 2) {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(remount, 150);
        }
    }).observe(appEl);

    // landing
    const startBtn = document.getElementById("start-btn");
    // disabled while a goal TYPE is chosen but no VALUE yet — picking
    // "Words"/"Time" and starting anyway used to silently run a Free
    // session with zero feedback; this makes the missing step visible
    // instead of swallowing the user's choice
    function updateStartButton() {
        startBtn.disabled = goalType !== "none" && goalValue === 0;
    }
    updateStartButton();

    const shuffleBtn = document.getElementById("shuffle-btn");
    shuffleBtn.addEventListener("click", nextPrompt);
    // prompt is optional (report #3): "no prompt" starts from a blank
    // page; shuffle is meaningless while off and re-arms when toggled back
    const noPromptBtn = document.getElementById("no-prompt-btn");
    noPromptBtn.addEventListener("click", () => {
        promptOff = !promptOff;
        noPromptBtn.classList.toggle("active", promptOff);
        noPromptBtn.setAttribute("aria-pressed", String(promptOff));
        shuffleBtn.disabled = promptOff;
        renderPrompt();
    });
    startBtn.addEventListener("click", beginWriting);
    document.getElementById("again-btn").addEventListener("click", () => {
        resultEl.classList.add("hidden");
        seenPhase = "idle";
        nextPrompt();
        landingEl.classList.remove("hidden");
    });
    for (const btn of document.querySelectorAll(".diff-btn")) {
        btn.addEventListener("click", () => {
            for (const b of document.querySelectorAll(".diff-btn")) b.classList.remove("active");
            btn.classList.add("active");
            graceMs = Number(btn.dataset.grace);
        });
    }

    // hide text while writing: an independent toggle, not a difficulty
    // (it used to be a 4th mutually-exclusive "Blind" difficulty button,
    // which meant Insane+hidden-text or Chill+hidden-text couldn't be
    // combined)
    const blindToggle = document.getElementById("blind-toggle");
    blindToggle.addEventListener("click", () => {
        blindMode = !blindMode;
        blindToggle.classList.toggle("active", blindMode);
        blindToggle.setAttribute("aria-pressed", String(blindMode));
    });

    // goal (fulfillment): type selector shows its value row; a value pick
    // sets the target; "Free" clears both
    const wordsRow = document.getElementById("goal-words");
    const timeRow = document.getElementById("goal-time");
    for (const btn of document.querySelectorAll(".goal-btn")) {
        btn.addEventListener("click", () => {
            for (const b of document.querySelectorAll(".goal-btn")) b.classList.remove("active");
            btn.classList.add("active");
            goalType = btn.dataset.type;
            goalValue = 0;
            for (const row of [wordsRow, timeRow]) {
                row.classList.add("hidden");
                for (const v of row.querySelectorAll(".goal-val")) v.classList.remove("active");
            }
            if (goalType === "words") wordsRow.classList.remove("hidden");
            if (goalType === "time") timeRow.classList.remove("hidden");
            updateStartButton();
        });
    }
    for (const btn of document.querySelectorAll(".goal-val")) {
        btn.addEventListener("click", () => {
            const row = btn.closest(".goal-values");
            for (const v of row.querySelectorAll(".goal-val")) v.classList.remove("active");
            btn.classList.add("active");
            goalValue = Number(btn.dataset.value);
            updateStartButton();
        });
    }
}

boot();
