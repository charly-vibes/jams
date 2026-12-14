// Purpose: the dashboard-derived benchmark app (tambor-28k B7) — a
//   dashboard of ~20 derived tiles over one shared plain-data series
//   (500 numbers), mounted as an ordinary gallery demo through the
//   same makeApp/SPA mount path as every other corpus app.
// Responsibilities: DashboardState (series + bumps), SERIES_PATH/
//   BUMPS_PATH and the collect-one bump paths, seedSeries (500 fresh
//   numbers), bumpOne/bumpHundred (one / 100 series edits), the derive
//   helpers — summarize (one pass), medianOf/topThird (one sort),
//   histogram (8 buckets), thresholdFlags, rollingMean, deltaOf —
//   deriveTiles (the 20 tile lines), tileGrid (label bands packed by the
//   live label measure), dashboardView (control row + tile grid), and
//   createDashboardDerivedApp.
// Rationale: the point of the benchmark is the honest cost of "many
//   derived values" over plain data — there is no memo, no computed,
//   no lazy: every tile is re-derived from the same series on every
//   view call, so one bumped element re-derives all ~20 reads (the
//   same whole-view re-derive the form-200 bench names as the weak
//   spot). No benchmark-specific fast paths: every op is an ordinary
//   ["update", …] intent applied by the registry-aware dispatcher;
//   the bump paths collect the bumps counter ahead of the series'
//   old value (state.paths collect_one, the save-restore-5k shape) so
//   the op reads what it needs from the dispatcher, never a closure.
//   The demo starts empty so "Seed" is the untimed setup op (scenario
//   dashboard-build) and Bump / Bump 100 cycle as the timed ops
//   (scenario dashboard-bump). The tile bands are packed against the
//   renderer's own label measure (fit.ts's packRows) rather than a
//   fixed five per row: the 44 px button floor widened the control rows,
//   and a tuned column count drew past the 300 px root (add-demo-visual-
//   polish task 4.x).
import { button, currentLabelMeasure, label as labelNode, spacer, } from "../../views/model.js";
import { horizontalLayout, verticalLayout } from "../../views/layout.js";
import { packRows } from "../../views/fit.js";
import { makeApp } from "../../effects/dispatch.js";
import { VIEWPORT } from "../../spa/viewport.js";
// The shared series the every tile reads (500 plain numbers).
export const SERIES_SIZE = 500;
// Histogram geometry: 8 equal buckets over the value range 0..1000.
export const BUCKET_COUNT = 8;
export const BUCKET_SIZE = 1000 / BUCKET_COUNT;
// The threshold flags' cuts.
export const ABOVE_THRESHOLD = 900;
export const BELOW_THRESHOLD = 100;
export const SERIES_PATH = [["keypath", "series"]];
export const BUMPS_PATH = [["keypath", "bumps"]];
// Bump paths: collect-one reads the bumps counter ahead of the path's
// own old value (the dispatcher hands both to the op — save-restore's
// collect-one shape), so a bump never closes over the view.
export const BUMP_PATH = [["collect-one", BUMPS_PATH], ["keypath", "series"]];
export const BUMP100_PATH = [["collect-one", BUMPS_PATH], ["keypath", "series"]];
// The demo's initial state: nothing seeded — seeding is the untimed
// setup op.
export function dashboardState() {
    return { series: [], bumps: 0 };
}
// 500 deterministic, varied numbers spanning the buckets: a sine spine
// plus a sawtooth wobble, so every tile has something to read.
export function seedSeries() {
    return Array.from({ length: SERIES_SIZE }, (_, i) => {
        const spine = 500 + 400 * Math.sin(i / 24);
        const wobble = ((i * 13) % 97) - 48;
        return Math.round(spine + wobble);
    });
}
// Bump one element: index and next value are pure functions of the
// counter and the series — deterministic, so tests can recompute.
export function bumpOp(count, series) {
    const s = series;
    if (s.length === 0)
        return s;
    const idx = count % s.length;
    const next = s.slice();
    next[idx] = ((next[idx] ?? 0) + 37 + count) % 1000;
    return next;
}
// Bump 100 elements: 100 distinct indices (gcd(7, 500) = 1 keeps the
// stride collision-free), each nudged by a fixed 53.
export function bump100Op(count, series) {
    const s = series;
    if (s.length === 0)
        return s;
    const next = s.slice();
    for (let j = 0; j < 100; j++) {
        const idx = (count + j * 7) % next.length;
        next[idx] = ((next[idx] ?? 0) + 53) % 1000;
    }
    return next;
}
// The bumps counter's increment (the bump buttons' second intent).
export function bumpTick(count) {
    return count + 1;
}
export function summarize(series) {
    let min = Infinity;
    let max = -Infinity;
    let total = 0;
    for (const v of series) {
        if (v < min)
            min = v;
        if (v > max)
            max = v;
        total += v;
    }
    const mean = series.length === 0 ? 0 : total / series.length;
    let sq = 0;
    for (const v of series)
        sq += (v - mean) * (v - mean);
    const stddev = series.length === 0 ? 0 : Math.sqrt(sq / series.length);
    return { count: series.length, min, max, mean, stddev };
}
// The median: one sorted copy (also serves the top-k read).
export function medianOf(sorted) {
    if (sorted.length === 0)
        return 0;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;
}
// Top-k read: the 3rd-largest value (k = 3, the dashboard's "top-3rd").
export function topThird(sorted) {
    return sorted.length < 3 ? 0 : sorted[sorted.length - 3];
}
// The 8 histogram cells: counts per equal bucket over 0..1000.
export function histogram(series) {
    const cells = Array.from({ length: BUCKET_COUNT }, () => 0);
    for (const v of series) {
        const cell = Math.min(BUCKET_COUNT - 1, Math.max(0, Math.floor(v / BUCKET_SIZE)));
        cells[cell] = cells[cell] + 1;
    }
    return cells;
}
// The threshold flags: how many read above 900 / below 100.
export function thresholdFlags(series) {
    let above = 0;
    let below = 0;
    for (const v of series) {
        if (v > ABOVE_THRESHOLD)
            above++;
        if (v < BELOW_THRESHOLD)
            below++;
    }
    return [above, below];
}
// A rolling-window mean: the last w values (or the whole series).
export function rollingMean(series, w) {
    if (series.length === 0)
        return 0;
    const start = Math.max(0, series.length - w);
    let total = 0;
    for (let i = start; i < series.length; i++)
        total += series[i];
    return total / (series.length - start);
}
// The drift read: last minus first.
export function deltaOf(series) {
    return series.length < 2 ? 0 : series[series.length - 1] - series[0];
}
// One drawn tile line: name + one-decimal value.
function tile(name, value) {
    return `${name} ${value.toFixed(1)}`;
}
// The ~20 derived tiles — every read the dashboard draws, recomputed
// from the same series on every call. Order is the draw order.
export function deriveTiles(series) {
    const s = summarize(series);
    const sorted = [...series].sort((a, b) => a - b);
    const cells = histogram(series);
    const [above, below] = thresholdFlags(series);
    return [
        tile("count", s.count),
        tile("min", s.min),
        tile("max", s.max),
        tile("mean", s.mean),
        tile("stddev", s.stddev),
        tile("median", medianOf(sorted)),
        tile("top-3rd", topThird(sorted)),
        ...cells.map((c, i) => tile(`bucket${i}`, c)),
        tile("above900", above),
        tile("below100", below),
        tile("roll10", rollingMean(series, 10)),
        tile("roll50", rollingMean(series, 50)),
        tile("delta", deltaOf(series)),
    ];
}
// The tile grid: the 20 lines greedily packed into bands whose measured
// label widths stay inside the 300 px drawn root. A fixed five per row
// was tuned to the old 28 px buttons; at the 44 px floor that row ran to
// x ≈ 412, so the column count follows the live label measure instead.
function tileGrid(tiles, fallback) {
    const measure = currentLabelMeasure();
    // +1 per tile budgets the one-pixel gap horizontalLayout puts between
    // neighbours, so the band's painted width — not just the sum of the
    // labels — stays inside 300.
    const rows = packRows(tiles, (t) => measure(t)[0] + 1).map((band) => horizontalLayout(band.map((t) => labelNode(t))));
    return (verticalLayout(rows) ?? fallback);
}
// The dashboard view: the control row, a spacer, then the tile grid.
// The buttons' update intents route through the app's dispatcher; the
// tiles are pure view — all ~20 reads re-derive on every view call.
export function dashboardView(state) {
    const controls = horizontalLayout([
        button("Seed", () => [
            ["update", SERIES_PATH, () => seedSeries()],
            ["update", BUMPS_PATH, () => 0],
        ]),
        spacer(5, 0),
        opButton("Bump", BUMP_PATH, bumpOp),
        spacer(5, 0),
        opButton("Bump 100", BUMP100_PATH, bump100Op),
    ]);
    return tileGrid(deriveTiles(state.series), controls);
}
// One op button: an ordinary handler returning its plain-data update.
function opButton(text, path, op) {
    return button(text, () => [["update", path, op]]);
}
// The bench app: the ordinary registry-aware makeApp mount, the same
// shape gallery.ts's demos use — no benchmark-specific path.
export function createDashboardDerivedApp() {
    return makeApp({
        view: (state) => dashboardView(state),
        state: dashboardState(),
        backend: { containerSize: VIEWPORT },
    });
}
