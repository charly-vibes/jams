// Purpose: tambor's event data model — the unified pointer shape, event
//   constructors, and tap classification.
// Responsibilities: the plain-data event record (TamborEvent), the
//   pointer normalizer that maps mouse, touch and pen input onto one
//   pointer shape, and the tap-vs-drag classifier with its synthetic
//   mouse-down/mouse-up emission.
// Rationale: openspec/specs/event-model/spec.md is the design authority —
//   pointer_unified ("mouse, touch and pen input normalise to one
//   pointer shape with position, button, down flag, modifiers and
//   pointerType") and tap_vs_drag ("a pointer-up within 10 px and
//   300 ms of its pointer-down is a tap, which emits mouse-down then
//   mouse-up, and anything else is a drag"). Events are plain frozen
//   data (event_pure) and carry no behavior.
// Mouse, touch and pen input normalise to one pointer shape
// (pointer_unified). Membrane maps touch and pen onto the mouse
// protocol, so the canonical pointerType is "mouse" for every source.
export function normalizePointer(raw) {
    return deepFreeze({
        pos: raw.pos,
        button: raw.button,
        down: raw.down,
        mods: raw.mods,
        pointerType: "mouse",
    });
}
// tap_vs_drag thresholds: a pointer-up within 10 px and 300 ms of its
// pointer-down is a tap.
export const TAP_SLOP_PX = 10;
export const TAP_TIMEOUT_MS = 300;
// "A pointer-up within 10 px and 300 ms of its pointer-down is a tap
// ... and anything else is a drag" (tap_vs_drag).
export function classifyTap(down, up) {
    const dx = up.pos[0] - down.pos[0];
    const dy = up.pos[1] - down.pos[1];
    const withinSlop = dx * dx + dy * dy <= TAP_SLOP_PX * TAP_SLOP_PX;
    return withinSlop && up.time - down.time <= TAP_TIMEOUT_MS ? "tap" : "drag";
}
// A tap emits mouse-down then mouse-up (tap_vs_drag); a drag emits no
// synthetic mouse events.
export function tapEvents(down, up) {
    if (classifyTap(down, up) !== "tap")
        return [];
    return [pointerEvent("mouse-down", up.pos, true), pointerEvent("mouse-up", up.pos, false)];
}
// Event constructors — plain frozen data.
function pointerEvent(type, pos, down, extra = {}) {
    return deepFreeze({
        type,
        pos,
        button: 0,
        down,
        mods: [],
        pointerType: "mouse",
        ...extra,
    });
}
export function mouseDown(pos, extra = {}) {
    return pointerEvent("mouse-down", pos, true, extra);
}
export function mouseUp(pos, extra = {}) {
    return pointerEvent("mouse-up", pos, false, extra);
}
export function mouseMove(pos, extra = {}) {
    return pointerEvent("mouse-move", pos, false, extra);
}
export function mouseMoveGlobal(pos, extra = {}) {
    return pointerEvent("mouse-move-global", pos, false, extra);
}
export function mouseEnterGlobal(pos, extra = {}) {
    return pointerEvent("mouse-enter-global", pos, false, extra);
}
export function scroll(pos, extra = {}) {
    return pointerEvent("scroll", pos, false, extra);
}
export function drop(pos, extra = {}) {
    return pointerEvent("drop", pos, false, extra);
}
export function keyPress(key, extra = {}) {
    return deepFreeze({ type: "key-press", key, ...extra });
}
export function keyEvent(key, extra = {}) {
    return deepFreeze({ type: "key-event", key, ...extra });
}
export function clipboard(data, extra = {}) {
    return deepFreeze({ type: "clipboard", data, ...extra });
}
// Recursively freeze a constructed event value (event_pure: dispatch
// never mutates events either).
function deepFreeze(value) {
    if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) {
            deepFreeze(value[key]);
        }
    }
    return value;
}
