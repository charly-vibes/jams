# dangerous-writing - Functionality Specification

## Purpose

A clone of the Squibler "Dangerous Writing Prompt App" (the most dangerous
writing app): you are given a writing prompt and a blank page, and if you
stop typing, your words begin to disappear. The editor surface is built with
`@charly-vibes/tambor` (vendored dist under `vendor/tambor/`), themed by two
palettes: the tambor demo palette and the michael grayscale ramp, both
scheme-aware.

## Features

- Writing prompts: a corpus of prompts, shuffled; the active prompt is shown
  above the editor while writing. The prompt is optional — a "no prompt"
  toggle on the landing screen starts from a blank page (shuffle is
  disabled while it is on).
- Difficulty: Chill (10 s grace), Brave (5 s), Insane (3 s). Independent
  of difficulty, a "hide text while writing" toggle masks every typed
  VISIBLE character as a middot; whitespace (spaces, tabs) keeps its
  natural width so the masked page still reads as a page, and newlines
  are untouched — same length either way, so cursor math is exact —
  combinable with any difficulty.
- Goal type (Words/Time) requires picking a value before Start writing
  is enabled; picking a type with no value no longer silently starts a
  goal-less session.
- Editor: tambor extended-profile textarea (grapheme-aware cursor,
  shift-select, undo, click placement). Lines hard-wrap to the measured
  pixel width of the surface (tambor labels never soft-wrap; the app wraps
  on edit and tracks the cursor through the wrap).
- The danger: the grace is the inactivity budget. When it is spent the
  session STOPS — no deletion, just failure. Any keystroke resets the
  grace. A single meter (in-surface, accent-colored) drains toward zero
  and is the only time signal — there is no clock.
- Snooze: pauses the countdown for 5 s (max 2 per session); afterwards a
  fresh grace period starts.
- Give up: ends the session keeping the text; download/copy enabled.
- Result screens (any outcome): the written text is shown in full — a
  read-only pre-wrapped panel between the stats and the actions — so the
  session's words can be read without downloading; hidden when empty.
  Downloads and word counts always reflect the real text.
- Failure screen: "the void ate your words" — word count, elapsed seconds
  and download/copy of the text written so far.
- Goal (fulfillment): optional, chosen on the landing screen — Free (no
  goal), Words (100/250/500/1000) or Time (5/10/15/30 min). A second bar
  beneath the grace meter tracks progress toward it; unlike the grace
  meter it only grows and never resets on inactivity. Reaching the goal
  ends the session as a WIN ("Goal reached."), independent of the grace
  meter — it does not stop the grace countdown from also failing the
  session first if the writer goes idle before the goal is met.
- HUD (rendered by tambor, in-surface): word count, grace meter, snooze
  and give-up buttons.
- Theme: michael's grayscale ramp only (light/dark follows
  `prefers-color-scheme`), through tambor's ink-var mapping: the page
  defines `--tambor-<role>` custom properties and every tambor-painted ink
  resolves at paint time.

## Requirements

- No frameworks, no build step: plain ESM importing the vendored tambor
  dist directly.
- Works served from any static host (GitHub Pages layout respected).
- The writing font is declared on `body` — tambor's `domMeasure` reads the
  computed body font so layout measures what the DOM paints.

## Behavior

- Start → landing overlay: prompt shown with shuffle, difficulty select,
  start button.
- Writing → overlay hides, editor surface active, grace meter drains.
  Keystrokes reset the grace. When the meter reaches zero the session
  fails immediately — the text is not deleted.
- Snoozing pauses the countdown for 5 s, then restarts a fresh grace.
- Failure screen (text kept, downloadable).
- Give up → done screen with the current text downloadable.
- Blind mode renders the buffer via maskText: every visible character is
  a middot, whitespace stays whitespace; the state text stays real;
  downloads and word counts always reflect the real text.
- Goal reached → "complete" screen, distinct copy from give-up ("done")
  and grace failure ("failed"); same download/copy affordances; the
  written text shown in full on every outcome screen.
- Resize → the surface remounts over the same state cell; text re-wraps to
  the new width.

## Known trade-offs

- The textarea's selection highlight and cursor stay tambor's literal
  colors (they are component constants, not ambient roles).
- VENDOR PATCH (textarea.js): the frame sizes itself from the label's
  measured box and the cursor/selection overlays are clamped to it —
  overlays sit at character-index coordinates, so unclamped they
  inflated the drawn surface's width once the cursor index passed the
  widest line's pixel width (~100 words): the box visibly grew to the
  right while the text kept its wrapped size. The overlays now park at
  the box edge; painting them at true glyph positions remains undone.
- Hard-wrapped text is what gets downloaded; wrapping inserts newlines.
