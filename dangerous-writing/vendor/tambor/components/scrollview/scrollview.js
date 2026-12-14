// Purpose: the scrollview component — a clipped, scrollable content
//   container scrolled by wheel, touch drag and scrollbar drags
//   (components.scrollview).
// Responsibilities: the scrollview component with props offset
//   (default [0, 0]), scroll-bounds ([w, h]) and body; the view
//   assembly — the body drawn translated by [-ox, -oy] with the clip
//   gating pointer events to the viewport region, and the conditional
//   scrollbars; the wheel update logic, the touch drag scroll function
//   and the momentum frames as pure functions of their inputs.
// Rationale: openspec/specs/components-scrollview/spec.md is the design authority.
//   The stored offset is never clamped at render — a stale offset after
//   a resize renders as-is and snaps back at the next scroll update
//   (stale_offset_snaps) — and the wheel update reads the stored offset
//   through the update effect, so the snap is a clamp against the
//   stored value (wheel_updates_offset, range_formula).
//
//   Corpus gap, reported to the orchestrator rather than improvised:
//   the landed event model's scroll event carries a position but no
//   wheel delta and no pointer type (openspec/specs/event-model/spec.md defines no
//   delta field, and handlers receive only the position), so nothing in
//   the corpus says how a wheel delta or a one-finger gesture reaches
//   the scrollview through dispatch. wheelIntents, dragScrollf and
//   momentumFrames therefore take their inputs as plain data — exactly
//   the spec rows' generators — and the event-side plumbing (delta and
//   pointerType transport) is the backend-render / app-toplevel
//   integration's to define. The integration side is now defined for
//   the SPA surface (tambor-gov): its wheel listener forwards the raw
//   deltas on the scroll event's delta field (src/events/event.ts) and
//   scrollviewView's scroll wrap consumes them, so wheelIntents has a
//   producer through dispatch here; the canvas backend still forwards
//   no wheel. One-finger drag scrolling and the scrollbar drags (wired
//   through the start-scroll intent that app.toplevel handles) remain
//   integration work.
import { bounds, translate, } from "../../views/model.js";
import { wrapOn, } from "../../events/bubble.js";
import { defineComponent, } from "../../model/component.js";
import { clampScalar, scrollMax } from "./geometry.js";
import { horizontalScrollbar, verticalScrollbar } from "./scrollbar.js";
// The update both the wheel and the drag share: it reads the stored
// offset and adds the delta within the range, so a stale stored value
// snaps back (stale_offset_snaps).
function clampedStep(max, delta) {
    return (old) => {
        const o = old;
        return [
            clampScalar(o[0] + delta[0], max[0]),
            clampScalar(o[1] + delta[1], max[1]),
        ];
    };
}
// Wheel scrolling: when the clamped new offset differs from the current
// one on either axis, an update is returned setting both axes to
// clamp(old + delta); when both are unchanged, nothing is returned
// (wheel_updates_offset).
export function wheelIntents(offset, delta, total, viewport, $offset) {
    const max = scrollMax(total, viewport);
    const changed = clampScalar(offset[0] + delta[0], max[0]) !== offset[0] ||
        clampScalar(offset[1] + delta[1], max[1]) !== offset[1];
    if (!changed)
        return [];
    return [["update", $offset, clampedStep(max, delta)]];
}
// Touch dragging: a one-finger drag over content that has no handler
// for the gesture scrolls by the drag delta, clamped to the range
// (touch_drag_scrolls). Like the wheel update, the update reads the
// stored offset so a stale value snaps back.
export function dragScrollf(_offset, total, viewport, $offset) {
    const max = scrollMax(total, viewport);
    return (delta) => [["update", $offset, clampedStep(max, delta)]];
}
// Momentum: a flick continues with decaying velocity and stops at the
// range ends; disabled under reduced motion (momentum, advisory). The
// frames are the offsets of successive animation ticks; the velocity
// decays geometrically and an axis stops when its velocity dies out or
// its offset is pinned at a range end by the clamped step.
export const MOMENTUM_DECAY = 0.95;
const MOMENTUM_EPSILON = 0.1;
const MOMENTUM_MAX_FRAMES = 600;
export function momentumFrames(start, velocity, total, viewport, reducedMotion) {
    if (reducedMotion)
        return [];
    const max = scrollMax(total, viewport);
    let o = start;
    let v = velocity;
    const frames = [];
    for (let i = 0; i < MOMENTUM_MAX_FRAMES; i++) {
        if (!axisMoving(o, v, max, 0) && !axisMoving(o, v, max, 1))
            break;
        o = [
            clampScalar(o[0] + v[0], max[0]),
            clampScalar(o[1] + v[1], max[1]),
        ];
        frames.push(o);
        v = [v[0] * MOMENTUM_DECAY, v[1] * MOMENTUM_DECAY];
    }
    return frames;
}
// An axis is still moving while its velocity lives and its clamped step
// would actually move the offset; a velocity pushing outward from a
// range end is already stopped there ("stops at the range ends").
function axisMoving(o, v, max, axis) {
    const vel = v[axis];
    if (Math.abs(vel) < MOMENTUM_EPSILON)
        return false;
    return clampScalar(o[axis] + vel, max[axis]) !== o[axis];
}
// The scroll pair's wrap handler (tambor-gov): the clip gate first —
// content outside the viewport receives no pointer events either
// (clip_events) — then the child intents when non-empty so that a
// nested scrollview wins (wheel_defers_to_children), and otherwise the
// wheel update built from the delta the scroll event carries (the
// transport the integration defines) through wheelIntents
// (wheel_updates_offset). Without a delta the event produces nothing:
// a scroll event forwarded by a surface that transports no deltas is
// not a wheel gesture this component can act on.
function wheelGate(viewport, offset, total, $offset) {
    return (defaultHandler, pos, event) => {
        const p = (pos ?? [0, 0]);
        if (p[0] < 0 || p[0] >= viewport[0] || p[1] < 0 || p[1] >= viewport[1]) {
            return [];
        }
        const child = defaultHandler();
        if (child.length > 0)
            return child;
        const delta = event?.delta;
        if (delta === undefined)
            return [];
        return wheelIntents(offset, delta, total, viewport, $offset);
    };
}
// The pointer kinds the clip gates: content outside the viewport
// receives no pointer events (clip_events), hit-tested half-open like
// the event model (hit_half_open).
const CLIP_KINDS = [
    "mouse-down",
    "mouse-up",
    "mouse-move",
    "scroll",
    "drop",
];
function clipGate(viewport) {
    return (defaultHandler, pos) => {
        const p = (pos ?? [0, 0]);
        if (p[0] < 0 || p[0] >= viewport[0] || p[1] < 0 || p[1] >= viewport[1]) {
            return [];
        }
        return defaultHandler();
    };
}
// The scrollview's view: the body translated by the negated offset
// under the clip gates, plus the conditional scrollbars. The stored
// offset is used as-is (stale_offset_snaps: no clamp at render).
export function scrollviewView(props) {
    const offset = props["offset"] ?? [0, 0];
    const viewport = props["scroll-bounds"];
    const body = props["body"];
    const $offset = props["$offset"];
    const total = bounds(body);
    const gated = wrapOn(CLIP_KINDS.map((kind) => [
        kind,
        kind === "scroll"
            ? wheelGate(viewport, offset, total, $offset)
            : clipGate(viewport),
    ]), translate(-offset[0], -offset[1], body));
    const bars = [];
    if (total[1] > viewport[1]) {
        bars.push(verticalScrollbar({ offset, total, viewport, $offset }));
    }
    if (total[0] > viewport[0]) {
        bars.push(horizontalScrollbar({ offset, total, viewport, $offset }));
    }
    return [gated, ...bars];
}
// The scrollview component: offset defaults to [0, 0] (default_offset).
export const scrollview = defineComponent("scrollview", [{ keys: ["offset", "scroll-bounds", "body"], defaults: { offset: [0, 0] } }], (props) => scrollviewView(props));
