// Purpose: the canvas backend's offscreen accessibility tree — the
//   mirror of a view's interactive nodes.
// Responsibilities: the A11yNode record (role, label, checked) and
//   accessibilityTree(view): one accessible node per interactive node
//   (button, checkbox), in draw order, traversing groups, wrappers,
//   handlers, translates and unknown nodes' children.
// Rationale: openspec/specs/backend-render/spec.md is the design authority —
//   a11y_mirror ("the canvas backend keeps an offscreen accessibility
//   tree mirroring interactive nodes") and p_a11y ("views with
//   buttons: one accessible node per interactive node"). Buttons mirror
//   with their label text and checkboxes with their checked state;
//   everything else contributes no node of its own but is traversed.
//   No behavior beyond the corpus.
// The offscreen accessibility tree of a view (a11y_mirror).
export function accessibilityTree(view) {
    const out = [];
    collect(view, out);
    return out;
}
function collect(elem, out) {
    if (elem == null)
        return;
    if (Array.isArray(elem)) {
        for (const child of elem)
            collect(child, out);
        return;
    }
    const node = elem;
    switch (node.type) {
        case "button":
            out.push({ role: "button", label: node.text ?? "" });
            return;
        case "checkbox":
            out.push({ role: "checkbox", checked: node.checked === true });
            return;
        case "translate":
            if (node.drawable !== undefined)
                collect(node.drawable, out);
            return;
        default: {
            const kids = node.drawables ?? [];
            for (const kid of kids)
                collect(kid, out);
            return;
        }
    }
}
