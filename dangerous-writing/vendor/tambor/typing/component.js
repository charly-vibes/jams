// Purpose: the typed component layer of typing.model — defui, the
//   derived dollar props, and the declared-defaults transform.
// Responsibilities: defui infers the props type from the render
//   function and calling a component with a missing required prop or
//   an extra unknown prop fails to compile (component_generic); the
//   call-site props type keeps each key k and adds a dollar-k of type
//   Path<Root, P[k]> via template-literal key remapping
//   (dollar_keys_derived); a declared default makes the prop optional
//   at the call site and non-optional inside the component body
//   (defaults_typed); the render function receives the augmentable
//   AppContext (context_augmentable).
// Rationale: openspec/specs/typing-model/spec.md is the design authority. The dollar
//   keys and the optional-default transform are pure type-level
//   mappings over the inferred props; the runtime is the render call
//   with the defaults filled in, so nothing depends on a type
//   (types_erased). The dollar path's root is inferred at the call
//   site from the paths the caller passes.
export function defui(render, defaults) {
    const component = (props, context) => {
        // the body sees a defined value: the defaults are filled in before
        // the render function runs
        const effective = context ?? { focus: undefined };
        return render({ ...defaults, ...props }, effective);
    };
    return component;
}
