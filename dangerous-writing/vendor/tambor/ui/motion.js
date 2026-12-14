// Purpose: the reduced-motion gate of the corpus — with
//   prefers-reduced-motion set, momentum and transitions are disabled.
// Responsibilities: prefersReducedMotion reads the media query through
//   an injected matcher; momentumSchedule turns a flick's velocity into
//   the scrollview's decaying momentum frames and schedules one
//   animation frame per frame through the host — none at all when the
//   media query is on.
// Rationale: openspec/specs/ui-mobile/spec.md reduced_motion is the design
//   authority: "with prefers-reduced-motion set, momentum and
//   transitions are disabled". The momentum frames themselves are the
//   scrollview's own (components.scrollview.momentum, which already
//   takes the reduced-motion flag and returns no frames when it is
//   set); this layer connects the media query to that flag and owns
//   the scheduling, so "no momentum frames are scheduled" is literally
//   zero animation frames when the query matches. No behavior beyond
//   the corpus.
import { momentumFrames } from "../components/scrollview/scrollview.js";
// The media query the corpus names.
export const REDUCED_MOTION_QUERY = "prefers-reduced-motion";
// Whether the host reports prefers-reduced-motion as set.
export function prefersReducedMotion(match) {
    return match(REDUCED_MOTION_QUERY)?.matches === true;
}
// Schedule a flick's momentum: the scrollview's decaying frames, one
// animation frame each, in order — and no frames at all when the
// reduced-motion media query is on (reduced_motion).
export function momentumSchedule(start, velocity, total, viewport, host) {
    const frames = momentumFrames(start, velocity, total, viewport, prefersReducedMotion(host.matchMedia));
    for (const frame of frames) {
        host.raf(() => host.apply(frame));
    }
    return frames;
}
