// Purpose: the real-DOM host adapter (tambor-2v8) — the bridge that lets
//   DomBackend build its element tree in a live document instead of the
//   domsim recording shim, so a tambor view can land in a browser.
// Responsibilities: RealDomElement implementing the SimElement surface
//   over a structural HostElement (attrs → setAttribute, style writes →
//   setProperty with kebab mapping, classList/textContent/
//   getBoundingClientRect delegation, appendChild nesting so the drawn
//   tree mirrors automatically); real-DOM events mapped to the SimEvent
//   shape on listener registration while dispatch() keeps invoking the
//   original listeners; realDomFactory — the createElement factory
//   handed to DomBackend via its new option.
// Rationale: openspec/specs/backend-render/spec.md stays the design
//   authority — draw semantics are untouched, only where elements come
//   from changes. The adapter is deliberately structural (HostDoc /
//   HostElement interfaces, no lib.dom) so core stays DOM-free and
//   jsdom satisfies the seams in tests; the SPA entry module is the
//   only place that hands over the real document. Like domsim, the
//   adapter records/mirrors what the backend writes — the corpus
//   semantics live in the backend, not here.
function num(v) {
    return typeof v === "number" ? v : undefined;
}
function str(v) {
    return typeof v === "string" ? v : undefined;
}
function bool(v) {
    return typeof v === "boolean" ? v : undefined;
}
// Narrow a real event's type string to the SimEvent union — the
// fallback is safe because attach() only registers the five known types.
function simType(v, fallback) {
    if (v === "pointerdown" ||
        v === "pointermove" ||
        v === "pointerup" ||
        v === "keydown" ||
        v === "paste") {
        return v;
    }
    return fallback;
}
// camelCase → kebab-case so style writes land in real CSS.
function kebab(name) {
    return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}
// The shim's public surface, implemented structurally — NOT by
// subclassing SimElement: its textContent/style/attrs are class fields,
// and instance own-properties would shadow the delegating accessors.
export class RealDomElement {
    tagName;
    attrs;
    style;
    children = [];
    // the unique current parent, maintained by append/remove — the keyed
    // splice's adopt-in-place guard reads it (dom-reuse.ts adoptOrAppend)
    parentRef = null;
    rect = { x: 0, y: 0, width: 0, height: 0 };
    host;
    byType = new Map();
    wrapped = new Map();
    attrRecord = new Map();
    constructor(tagName, doc) {
        this.tagName = tagName;
        // svg subtree elements need the svg namespace to render (the dom
        // painters emit path/arc strokes as inline svg — tambor-0rp)
        const SVG_NS = "http://www.w3.org/2000/svg";
        this.host =
            tagName === "svg" || tagName === "path"
                ? (doc.createElementNS?.(SVG_NS, tagName) ?? doc.createElement(tagName))
                : doc.createElement(tagName);
        // attrs: write-through proxy — buildImage writes el.attrs directly,
        // so every record write mirrors onto the host element.
        this.attrs = new Proxy({}, {
            set: (_t, key, value) => {
                const name = String(key);
                this.attrRecord.set(name, value);
                this.host.setAttribute(name, String(value));
                return true;
            },
            get: (_t, key) => this.attrRecord.get(String(key)),
        });
        // style: write-through proxy with kebab mapping (the backend writes
        // kebab names; camelCase writes still land correctly in real CSS).
        this.style = new Proxy({}, {
            set: (_t, key, value) => {
                const name = kebab(String(key));
                this.host.style.setProperty(name, String(value));
                return true;
            },
            get: (_t, key) => this.host.style.getPropertyValue(kebab(String(key))),
        });
    }
    get classList() {
        return this.host.classList;
    }
    get textContent() {
        return this.host.textContent;
    }
    set textContent(value) {
        this.host.textContent = value;
    }
    getBoundingClientRect() {
        const r = this.host.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    appendChild(child) {
        // The shim's rebuild pattern is children.length = 0 then appends;
        // an append into an emptied array means the tree was rebuilt, so
        // the stale mirrored children come off the host first.
        if (this.children.length === 0) {
            for (const existing of [...this.host.childNodes]) {
                this.host.removeChild(existing);
            }
        }
        // SimElement move semantics (the keyed splice reorders siblings):
        // a real-DOM appendChild MOVES an existing child to the end, so the
        // mirror must drop the child's old slot before recording the append
        // — otherwise children[] double-counts moved rows and positional
        // bookkeeping (the keyed orphan sweep) reads phantom entries. The
        // same move detaches the child from a DIFFERENT mirrored parent.
        const at = this.children.indexOf(child);
        if (at >= 0)
            this.children.splice(at, 1);
        if (child.parentRef !== null && child.parentRef !== this) {
            const old = child.parentRef.children.indexOf(child);
            if (old >= 0)
                child.parentRef.children.splice(old, 1);
        }
        child.parentRef = this;
        this.children.push(child);
        this.host.appendChild(child.host);
        return child;
    }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0)
            this.children.splice(i, 1);
        if (child.parentRef === this)
            child.parentRef = null;
        this.host.removeChild(child.host);
        return child;
    }
    insertBefore(child, ref) {
        // move semantics mirror appendChild: detach from the old slot (here
        // or from another mirrored parent) before recording the insert
        if (child.parentRef !== null && child.parentRef !== this) {
            child.parentRef.removeChild(child);
        }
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
        child.parentRef = this;
        this.host.insertBefore(child.host, ref === null ? null : ref.host);
        return child;
    }
    // the unique current parent (see parentRef above)
    get parentElement() {
        return this.parentRef;
    }
    setAttribute(name, value) {
        this.attrs[name] = value;
        return this;
    }
    // Registration maps real DOM events to the SimEvent shape the
    // backend's forward() expects; dispatch() (the shim path) still
    // invokes the original listeners untouched.
    addEventListener(type, fn) {
        const list = this.byType.get(type) ?? [];
        list.push(fn);
        this.byType.set(type, list);
        const wrapped = (raw) => {
            const ev = raw;
            fn({
                type: simType(str(ev.type), type),
                clientX: num(ev.clientX),
                clientY: num(ev.clientY),
                key: str(ev.key),
                ctrlKey: bool(ev.ctrlKey),
                metaKey: bool(ev.metaKey),
                shiftKey: bool(ev.shiftKey),
                altKey: bool(ev.altKey),
                buttons: num(ev.buttons),
                ...(ev.clipboardData ? { text: ev.clipboardData.getData("text") } : {}),
            });
        };
        this.wrapped.set(fn, wrapped);
        this.host.addEventListener(type, wrapped);
        return this;
    }
    removeEventListener(type, fn) {
        const list = this.byType.get(type);
        if (list !== undefined) {
            const i = list.indexOf(fn);
            if (i >= 0)
                list.splice(i, 1);
        }
        const wrapped = this.wrapped.get(fn);
        if (wrapped !== undefined) {
            this.wrapped.delete(fn);
            this.host.removeEventListener(type, wrapped);
        }
        return this;
    }
    // Invoke the registered listeners of the event's type (shim path).
    dispatch(ev) {
        const list = this.byType.get(ev.type);
        if (!list)
            return false;
        for (const fn of [...list])
            fn(ev);
        return true;
    }
}
// The createElement factory handed to DomBackend's createElement option.
export function realDomFactory(doc) {
    return (tag) => new RealDomElement(tag, doc);
}
