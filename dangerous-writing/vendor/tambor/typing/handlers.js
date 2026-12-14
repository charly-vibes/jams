// Purpose: the typed event-handler signatures of typing.model — the
//   fixed signature family the event handlers carry.
// Responsibilities: a mouse-down handler takes a Vec2 and returns
//   readonly Effect[]; the wrap-on handler receives the typed default
//   handler as its first argument (handler_signatures).
// Rationale: openspec/specs/typing-model/spec.md is the design authority. These are
//   type contracts over the spine's event data: a handler's return is
//   the effect batch the dispatcher applies, and wrap-on middleware
//   wraps the default handler (wrap_on_middleware), so its typed first
//   parameter is that default handler.
export {};
