// Purpose: the minimal DOM surface the canvas and dom backends attach
//   to — a stand-in element with the attributes, style, class list,
//   bounds and event listeners a mounted canvas exercises.
// Responsibilities: SimElement (attrs, style, classList,
//   getBoundingClientRect, addEventListener, dispatchEvent, child
//   list), SimCanvas with width/height attrs, computedStyle returning
//   kebab-case computed values, and the SimEvent shape the tests
//   dispatch.
// Rationale: openspec/specs/backend-render/spec.md is the design authority. The
//   backends are headless-renderable (headless_render), so the DOM
//   touchpoints are kept to the slice the corpus names: the canvas
//   element's backing attributes and css size (dpr_scaled), its
//   computed touch-action (touch_action_none), its bounding rect for
//   view-space coordinates (input_forwarded), key and clipboard
//   events (key_normalisation, clipboard_service). Like the interop
//   wave's host stand-ins, the shim records what the backend writes —
//   the corpus semantics live in the backend, not the shim.
export class SimElement {
    tagName;
    attrs = {};
    style = {};
    children = [];
    // the unique current parent, maintained by append/remove — the
    // keyed splice's adopt-in-place guard reads it (dom-reuse.ts
    // adoptOrAppend); real-DOM hosts carry the same field natively
    parentElement = null;
    textContent = "";
    rect = { x: 0, y: 0, width: 0, height: 0 };
    listeners = new Map();
    constructor(tagName) {
        this.tagName = tagName;
    }
    get classList() {
        const names = new Set();
        const current = this.attrs["class"];
        if (typeof current === "string")
            for (const n of current.split(/\s+/))
                if (n)
                    names.add(n);
        return {
            add: (...added) => {
                for (const n of added)
                    names.add(n);
                this.attrs["class"] = [...names].join(" ");
            },
            remove: (...removed) => {
                for (const n of removed)
                    names.delete(n);
                this.attrs["class"] = [...names].join(" ");
            },
            contains: (n) => names.has(n),
        };
    }
    getBoundingClientRect() {
        return this.rect;
    }
    addEventListener(type, fn) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
        return this;
    }
    removeEventListener(type, fn) {
        const list = this.listeners.get(type) ?? [];
        const i = list.indexOf(fn);
        if (i >= 0)
            list.splice(i, 1);
        return this;
    }
    // Invoke the registered listeners of the event's type.
    dispatch(ev) {
        const list = this.listeners.get(ev.type);
        if (!list)
            return false;
        for (const fn of [...list])
            fn(ev);
        return true;
    }
    appendChild(child) {
        // SimElement move semantics (the keyed splice reorders siblings):
        // appending a child this parent already holds MOVES it to the end —
        // drop the old slot first, or children[] double-counts moved rows
        // and positional bookkeeping (the keyed orphan sweep) reads
        // phantom entries. domhost mirrors this contract on the real DOM.
        const at = this.children.indexOf(child);
        if (at >= 0)
            this.children.splice(at, 1);
        if (child.parentElement !== null && child.parentElement !== this) {
            // the element was attached elsewhere: detach there first, the
            // real-DOM move does the same
            const old = child.parentElement.children.indexOf(child);
            if (old >= 0)
                child.parentElement.children.splice(old, 1);
        }
        child.parentElement = this;
        this.children.push(child);
        return child;
    }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0)
            this.children.splice(i, 1);
        if (child.parentElement === this)
            child.parentElement = null;
        return child;
    }
    insertBefore(child, ref) {
        // move semantics mirror appendChild: detach from the old slot (here
        // or from another parent) before recording the insert
        if (child.parentElement !== null && child.parentElement !== this)
            child.parentElement.removeChild(child);
        else {
            const here = this.children.indexOf(child);
            if (here >= 0)
                this.children.splice(here, 1);
        }
        const at = ref === null ? this.children.length : this.children.indexOf(ref);
        if (at < 0)
            this.children.push(child);
        else
            this.children.splice(at, 0, child);
        child.parentElement = this;
        return child;
    }
    setAttribute(name, value) {
        this.attrs[name] = value;
        return this;
    }
}
// A canvas element: the attrs the backing store is sized by.
export class SimCanvas extends SimElement {
    constructor() {
        super("canvas");
    }
}
export function createCanvas() {
    return new SimCanvas();
}
// The computed style: the element's inline style with camelCase
// properties mapped to their kebab-case computed names.
export function computedStyle(el) {
    const out = {};
    for (const [key, value] of Object.entries(el.style)) {
        out[key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)] = value;
    }
    return out;
}
