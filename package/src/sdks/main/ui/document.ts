// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// A small DOM-compatible facade over a UIBackend. Nodes mirror their
// tree in JS (so traversal is synchronous and free) and every mutation is
// appended to a command buffer that the backend gets once per microtask. The
// warren DOM renderer (browser/ui/dom.ts) runs on top of this unchanged, so
// the same JSX renders in a webview or in Dominion's own renderer.
import { EVENT_NAMES, Op, type UIBackend, type UIRect } from "./backend.ts";

const enc = new TextEncoder();

class CommandBuffer {
	bytes = new Uint8Array(1 << 16);
	view = new DataView(this.bytes.buffer);
	len = 0;

	private ensure(n: number) {
		if (this.len + n <= this.bytes.length) return;
		let cap = this.bytes.length * 2;
		while (cap < this.len + n) cap *= 2;
		const next = new Uint8Array(cap);
		next.set(this.bytes.subarray(0, this.len));
		this.bytes = next;
		this.view = new DataView(next.buffer);
	}
	u8(v: number) {
		this.ensure(1);
		this.bytes[this.len++] = v;
	}
	u32(v: number) {
		this.ensure(4);
		this.view.setUint32(this.len, v >>> 0, true);
		this.len += 4;
	}
	str(s: string) {
		// worst case 3 bytes per UTF-16 unit
		this.ensure(4 + s.length * 3);
		const res = enc.encodeInto(s, this.bytes.subarray(this.len + 4));
		this.view.setUint32(this.len, res.written!, true);
		this.len += 4 + res.written!;
	}
}

export const SVG_NS = "http://www.w3.org/2000/svg";

type Listener = (ev: NativeEvent) => void;
type EventHandler = Listener | { handleEvent: Listener };

export class NativeNode {
	parentNode: NativeElement | null = null;
	firstChild: NativeNode | null = null;
	lastChild: NativeNode | null = null;
	nextSibling: NativeNode | null = null;
	previousSibling: NativeNode | null = null;
	constructor(
		readonly ownerDocument: NativeDocument,
		readonly id: number,
		readonly nodeType: number,
	) {}

	get childNodes(): NativeNode[] {
		const out: NativeNode[] = [];
		for (let c = this.firstChild; c; c = c.nextSibling) out.push(c);
		return out;
	}
	get parentElement(): NativeElement | null {
		return this.parentNode;
	}
	get isConnected(): boolean {
		let n: NativeNode | null = this;
		while (n) {
			if (n === this.ownerDocument.body) return true;
			n = n.parentNode;
		}
		return false;
	}

	insertBefore<T extends NativeNode>(node: T, before: NativeNode | null): T {
		const doc = this.ownerDocument;
		if (node.parentNode) node.parentNode.unlink(node);
		const self = this as unknown as NativeElement;
		node.parentNode = self;
		if (before && before.parentNode === self) {
			node.nextSibling = before;
			node.previousSibling = before.previousSibling;
			if (before.previousSibling) before.previousSibling.nextSibling = node;
			else this.firstChild = node;
			before.previousSibling = node;
		} else {
			before = null;
			node.previousSibling = this.lastChild;
			node.nextSibling = null;
			if (this.lastChild) this.lastChild.nextSibling = node;
			else this.firstChild = node;
			this.lastChild = node;
		}
		doc.attached(node);
		doc.cmd(Op.insertBefore).u32(this.id);
		doc.buf.u32(node.id);
		doc.buf.u32(before ? before.id : 0);
		return node;
	}
	appendChild<T extends NativeNode>(node: T): T {
		return this.insertBefore(node, null);
	}
	removeChild<T extends NativeNode>(node: T): T {
		if (node.parentNode !== (this as unknown)) return node;
		this.unlink(node);
		const doc = this.ownerDocument;
		doc.cmd(Op.remove).u32(node.id);
		doc.detached(node);
		return node;
	}
	remove(): void {
		this.parentNode?.removeChild(this);
	}
	replaceWith(node: NativeNode): void {
		const p = this.parentNode;
		if (!p) return;
		p.insertBefore(node, this);
		p.removeChild(this);
	}
	/** internal: unlink from the JS mirror only */
	unlink(node: NativeNode): void {
		if (node.previousSibling) node.previousSibling.nextSibling = node.nextSibling;
		else this.firstChild = node.nextSibling;
		if (node.nextSibling) node.nextSibling.previousSibling = node.previousSibling;
		else this.lastChild = node.previousSibling;
		node.parentNode = null;
		node.nextSibling = null;
		node.previousSibling = null;
	}

	get textContent(): string {
		let s = "";
		for (let c = this.firstChild; c; c = c.nextSibling) s += c.textContent;
		return s;
	}
	set textContent(value: string) {
		while (this.firstChild) {
			const c = this.firstChild;
			this.removeChild(c);
		}
		if (value) this.appendChild(this.ownerDocument.createTextNode(value));
	}
}

export class NativeText extends NativeNode {
	private _data: string;
	constructor(doc: NativeDocument, id: number, data: string) {
		super(doc, id, 3);
		this._data = data;
	}
	get data(): string {
		return this._data;
	}
	set data(v: string) {
		if (v === this._data) return;
		this._data = v;
		this.ownerDocument.cmd(Op.setText).u32(this.id);
		this.ownerDocument.buf.str(v);
	}
	get nodeValue(): string {
		return this._data;
	}
	set nodeValue(v: string) {
		this.data = v;
	}
	override get textContent(): string {
		return this._data;
	}
	override set textContent(v: string) {
		this.data = v;
	}
}

export class NativeComment extends NativeNode {
	constructor(
		doc: NativeDocument,
		id: number,
		readonly data: string,
	) {
		super(doc, id, 8);
	}
	override get textContent(): string {
		return "";
	}
}

function kebab(name: string): string {
	if (name.startsWith("--")) return name;
	return name.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
}

function createStyle(el: NativeElement): Record<string, any> {
	const values = new Map<string, string>();
	const api = {
		setProperty(name: string, value: string) {
			const k = kebab(name);
			if (value === "" || value == null) values.delete(k);
			else values.set(k, String(value));
			el.ownerDocument.cmd(Op.setStyle).u32(el.id);
			el.ownerDocument.buf.str(k);
			el.ownerDocument.buf.str(value == null ? "" : String(value));
		},
		removeProperty(name: string) {
			api.setProperty(name, "");
		},
		getPropertyValue(name: string) {
			return values.get(kebab(name)) ?? "";
		},
		get cssText() {
			return Array.from(values, ([k, v]) => `${k}: ${v}`).join("; ");
		},
		set cssText(text: string) {
			values.clear();
			for (const decl of text.split(";")) {
				const i = decl.indexOf(":");
				if (i > 0) values.set(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
			}
			el.setAttribute("style", text);
		},
	};
	return new Proxy(api as Record<string, any>, {
		get(target, key) {
			if (typeof key !== "string") return undefined;
			if (key in target) return target[key];
			return values.get(kebab(key)) ?? "";
		},
		set(target, key, value) {
			if (typeof key !== "string") return false;
			if (key === "cssText") {
				target["cssText"] = value;
				return true;
			}
			api.setProperty(key, value);
			return true;
		},
	});
}

export class NativeElement extends NativeNode {
	readonly tagName: string;
	readonly localName: string;
	private attrs = new Map<string, string>();
	private listeners = new Map<string, Set<EventHandler>>();
	private _style: Record<string, any> | null = null;
	private classes: Set<string> | null = null;
	constructor(
		doc: NativeDocument,
		id: number,
		tag: string,
		readonly namespaceURI: string | null,
	) {
		super(doc, id, 1);
		this.localName = tag.toLowerCase();
		this.tagName = tag.toUpperCase();
	}

	getAttribute(name: string): string | null {
		return this.attrs.get(name.toLowerCase()) ?? null;
	}
	hasAttribute(name: string): boolean {
		return this.attrs.has(name.toLowerCase());
	}
	setAttribute(name: string, value: string): void {
		const n = name.toLowerCase();
		const v = String(value);
		this.attrs.set(n, v);
		if (n === "class") this.classes = null;
		this.ownerDocument.cmd(Op.setAttribute).u32(this.id);
		this.ownerDocument.buf.str(n);
		this.ownerDocument.buf.str(v);
	}
	removeAttribute(name: string): void {
		const n = name.toLowerCase();
		if (!this.attrs.delete(n)) return;
		if (n === "class") this.classes = null;
		this.ownerDocument.cmd(Op.removeAttribute).u32(this.id);
		this.ownerDocument.buf.str(n);
	}
	toggleAttribute(name: string, force?: boolean): boolean {
		const on = force ?? !this.hasAttribute(name);
		if (on) this.setAttribute(name, "");
		else this.removeAttribute(name);
		return on;
	}

	get id_(): string {
		return this.getAttribute("id") ?? "";
	}
	get className(): string {
		return this.getAttribute("class") ?? "";
	}
	set className(v: string) {
		if (v) this.setAttribute("class", v);
		else this.removeAttribute("class");
	}
	get classList() {
		const self = this;
		const set = () => {
			if (!self.classes) self.classes = new Set(self.className.split(/\s+/).filter(Boolean));
			return self.classes;
		};
		const commit = () => self.setAttribute("class", Array.from(set()).join(" "));
		return {
			add(...names: string[]) {
				names.forEach((n) => set().add(n));
				commit();
			},
			remove(...names: string[]) {
				names.forEach((n) => set().delete(n));
				commit();
			},
			contains(n: string) {
				return set().has(n);
			},
			toggle(n: string, force?: boolean) {
				const s = set();
				const on = force ?? !s.has(n);
				if (on === s.has(n)) return on;
				if (on) s.add(n);
				else s.delete(n);
				commit();
				return on;
			},
		};
	}
	get style(): Record<string, any> {
		if (!this._style) this._style = createStyle(this);
		return this._style;
	}

	// ---- form control properties ----
	get value(): string {
		if (this.localName === "option") return this.getAttribute("value") ?? this.textContent;
		return this.ownerDocument.readValue(this);
	}
	set value(v: string) {
		// <option>.value reflects its attribute, which <select> reads
		if (this.localName === "option") {
			this.setAttribute("value", String(v ?? ""));
			return;
		}
		const s = v == null ? "" : String(v);
		// A controlled input echoes each input event's value back. Events are
		// handled after the fact, so by then the user may have typed more:
		// writing the echo would undo those keystrokes. The engine already
		// holds the value it last reported (or that was last set), so skip it.
		// Without a value listener, native edits go unreported and even a
		// repeated assignment may need to restore the previous value.
		const observing = this.listeners.has("input") || this.listeners.has("change");
		if (observing && this.ownerDocument.valueCache.get(this.id) === s) return;
		this.ownerDocument.cmd(Op.setValue).u32(this.id);
		this.ownerDocument.buf.str(s);
		if (observing) this.ownerDocument.valueCache.set(this.id, s);
	}
	get checked(): boolean {
		return this.ownerDocument.readChecked(this);
	}
	set checked(on: boolean) {
		if (on) this.setAttribute("checked", "");
		else this.removeAttribute("checked");
	}
	set selected(on: boolean) {
		this.toggleAttribute("selected", !!on);
	}
	get selected(): boolean {
		return this.hasAttribute("selected");
	}
	set disabled(on: boolean) {
		this.toggleAttribute("disabled", !!on);
	}
	get disabled(): boolean {
		return this.hasAttribute("disabled");
	}
	set innerHTML(html: string) {
		this.textContent = "";
		this.ownerDocument.appendHtml(this, html);
	}

	focus(): void {
		this.ownerDocument.cmd(Op.focus).u32(this.id);
	}
	blur(): void {
		this.ownerDocument.cmd(Op.focus).u32(0);
	}
	scrollIntoView(): void {
		this.ownerDocument.scrollIntoView(this);
	}
	getBoundingClientRect() {
		return this.ownerDocument.rectOf(this);
	}

	// ---- events ----
	addEventListener(type: string, fn: EventHandler): void {
		const name = type.toLowerCase();
		let set = this.listeners.get(name);
		if (!set) {
			set = new Set();
			// Mouse and pointer aliases share one native subscription.
			if (!this.hasNativeListener(name)) this.ownerDocument.listen(this, name);
			this.listeners.set(name, set);
		}
		set.add(fn);
	}
	private hasNativeListener(name: string): boolean {
		const canonical = EVENT_ALIASES[name] ?? name;
		const alias = MOUSE_ALIASES.get(canonical);
		return this.listeners.has(canonical) || (alias !== undefined && this.listeners.has(alias));
	}
	removeEventListener(type: string, fn: EventHandler): void {
		const name = type.toLowerCase();
		const set = this.listeners.get(name);
		if (!set?.delete(fn) || set.size) return;
		this.listeners.delete(name);
		if (!this.hasNativeListener(name)) {
			this.ownerDocument.unlisten(this, name, this.listeners.keys());
		}
	}
	/** internal */
	fire(type: string, ev: NativeEvent): void {
		const set = this.listeners.get(type);
		if (!set) return;
		// A queued event can outlive its subscription. Only cache delivered values.
		if (type === "input" || type === "change") this.ownerDocument.valueCache.set(this.id, ev.data);
		for (const fn of Array.from(set)) {
			try {
				if (typeof fn === "function") fn(ev);
				else fn.handleEvent(ev);
			} catch (err) {
				console.error(err);
			}
		}
	}
}

export interface NativeEvent {
	type: string;
	target: NativeElement | null;
	currentTarget: NativeElement | null;
	clientX: number;
	clientY: number;
	x: number;
	y: number;
	button: number;
	detail: number;
	key: string;
	shiftKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
	metaKey: boolean;
	deltaX: number;
	deltaY: number;
	data: string;
	defaultPrevented: boolean;
	preventDefault(): void;
	stopPropagation(): void;
}

const EVENT_ALIASES: Record<string, string> = {
	mousedown: "pointerdown",
	mouseup: "pointerup",
	mousemove: "pointermove",
	mouseenter: "pointerenter",
	mouseleave: "pointerleave",
	mouseover: "pointerover",
	mouseout: "pointerout",
};

const MOUSE_ALIASES = new Map(Object.entries(EVENT_ALIASES).map(([alias, name]) => [name, alias]));

/** Where a document's commands are: none wait, a flush is due at the end of this microtask, or the document is over and they go nowhere. */
export type DocumentState = "idle" | "scheduled" | "disposed";

/** Every way from one state to the next. Nothing leads out of "disposed". */
export function documentAfter(state: DocumentState, event: "write" | "flush" | "dispose"): DocumentState {
	if (state === "disposed" || event === "dispose") return "disposed";
	return event === "write" ? "scheduled" : "idle";
}

export class NativeDocument {
	readonly buf = new CommandBuffer();
	readonly body: NativeElement;
	readonly documentElement: NativeElement;
	readonly valueCache = new Map<number, string>();
	private nextId = 2;
	private state: DocumentState = "idle";
	/** Asked anew each time, since a listener or the backend may have ended the document meanwhile. */
	private get disposed(): boolean {
		return this.state === "disposed";
	}
	// The mirror tree keeps connected nodes alive. An event subscription
	// must not root a detached subtree and prevent native finalization.
	private listening = new Map<number, WeakRef<NativeElement>>();
	private stopped = new Set<number>();
	private finalizer = new FinalizationRegistry<number>((id) => {
		if (this.disposed) return;
		this.listening.delete(id);
		this.valueCache.delete(id);
		this.cmd(Op.destroy).u32(id);
	});

	constructor(
		readonly ui: number,
		private readonly backend: UIBackend,
	) {
		this.body = new NativeElement(this, 1, "body", null);
		this.documentElement = this.body;
	}

	/** Start a command and schedule a flush at the end of this microtask. */
	cmd(op: Op): CommandBuffer {
		const was = this.state;
		// Nobody takes them any more, so they must not pile up.
		if (was === "disposed") this.buf.len = 0;
		this.buf.u8(op);
		this.state = documentAfter(was, "write");
		if (was === "idle") queueMicrotask(() => this.flush());
		return this.buf;
	}

	flush(): void {
		this.state = documentAfter(this.state, "flush");
		if (this.buf.len === 0 || this.disposed) return;
		const { len } = this.buf;
		// What the backend does may write new commands; they must not mix with these.
		const commands = this.buf.bytes.slice(0, len);
		this.buf.len = 0;
		this.backend.apply(commands);
	}

	createElement(tag: string): NativeElement {
		const id = this.nextId++;
		this.cmd(Op.createElement).u32(id);
		this.buf.str(tag);
		const el = new NativeElement(this, id, tag, null);
		this.finalizer.register(el, id, el);
		return el;
	}
	createElementNS(ns: string, tag: string): NativeElement {
		const id = this.nextId++;
		this.cmd(Op.createElement).u32(id);
		this.buf.str(tag);
		const el = new NativeElement(this, id, tag, ns);
		this.finalizer.register(el, id, el);
		return el;
	}
	createTextNode(data: string): NativeText {
		const id = this.nextId++;
		this.cmd(Op.createText).u32(id);
		this.buf.str(data);
		const t = new NativeText(this, id, data);
		this.finalizer.register(t, id, t);
		return t;
	}
	createComment(data = ""): NativeComment {
		const id = this.nextId++;
		this.cmd(Op.createComment).u32(id);
		const c = new NativeComment(this, id, data);
		this.finalizer.register(c, id, c);
		return c;
	}

	/** internal hooks from the node mirror */
	attached(_node: NativeNode): void {}
	detached(node: NativeNode): void {
		// Discard input echoes, but leave handlers intact for reattachment.
		if (!this.valueCache.size) return;
		this.valueCache.delete(node.id);
		for (let child = node.firstChild; child && this.valueCache.size; child = child.nextSibling) {
			this.detached(child);
		}
	}

	private eventType(name: string): number {
		const n = EVENT_ALIASES[name] ?? name;
		return EVENT_NAMES.indexOf(n);
	}

	listen(el: NativeElement, name: string): void {
		const t = this.eventType(name);
		if (t < 0) return;
		if (!this.listening.has(el.id)) this.listening.set(el.id, new WeakRef(el));
		this.cmd(Op.listen).u32(el.id);
		this.buf.u8(t);
	}

	unlisten(el: NativeElement, name: string, remaining: Iterable<string>): void {
		const t = this.eventType(name);
		if (t < 0) return;
		if (name === "input" || name === "change") this.valueCache.delete(el.id);
		this.cmd(Op.unlisten).u32(el.id);
		this.buf.u8(t);
		for (const other of remaining) if (this.eventType(other) >= 0) return;
		this.listening.delete(el.id);
	}

	readValue(el: NativeElement): string {
		this.flush();
		return this.backend.value(el.id);
	}
	readChecked(el: NativeElement): boolean {
		this.flush();
		return this.backend.checked(el.id);
	}
	rectOf(el: NativeElement) {
		this.flush();
		const { x, y, width, height } = this.backend.rect(el.id);
		return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height };
	}
	scrollIntoView(el: NativeElement): void {
		this.flush();
		this.backend.scrollIntoView(el.id);
	}
	appendHtml(el: NativeElement, html: string): void {
		this.flush();
		this.backend.appendHtml(el.id, html);
	}

	/** Drain queued native events and dispatch them to listeners. */
	pump(): void {
		if (this.disposed) return;
		this.flush();
		this.stopped.clear();
		for (const m of this.backend.poll()) {
			// A listener may have disposed of the document.
			if (this.disposed) return;
			if (m.kind === "event") {
				const { type, serial, x, y, modifiers: mods } = m;
				const cur = this.listening.get(m.current)?.deref() ?? null;
				if (!cur || this.stopped.has(serial)) continue;
				const doc = this;
				const ev: NativeEvent = {
					type,
					target: this.listening.get(m.target)?.deref() ?? cur,
					currentTarget: cur,
					clientX: x,
					clientY: y,
					x,
					y,
					button: m.button,
					detail: m.detail,
					key: m.key,
					shiftKey: (mods & 1) !== 0,
					ctrlKey: (mods & 2) !== 0,
					altKey: (mods & 4) !== 0,
					metaKey: (mods & 8) !== 0,
					deltaX: m.deltaX,
					deltaY: m.deltaY,
					data: m.data,
					defaultPrevented: false,
					preventDefault() {
						this.defaultPrevented = true;
					},
					stopPropagation() {
						doc.stopped.add(serial);
					},
				};
				// keyboard names follow the DOM
				cur.fire(type, ev);
				const alias = MOUSE_ALIASES.get(type);
				if (alias) cur.fire(alias, ev);
			} else if (m.kind === "handler") this.onHandler?.(m.name, m.args);
			else for (const fn of this.rectWatchers.get(m.id) ?? []) fn(m.rect);
		}
	}

	onHandler: ((name: string, args: unknown[]) => void) | null = null;

	private rectWatchers = new Map<number, Set<(rect: UIRect) => void>>();

	/**
	 * Call `fn` with the element's window rect after every frame in which it
	 * changed (layout, scroll, resize) and when it is hidden or removed. Any
	 * number of watchers may observe one element; each gets the current rect
	 * on the next frame. Returns a function that stops watching.
	 */
	watchRect(el: NativeElement, fn: (rect: UIRect) => void): () => void {
		this.flush();
		// (re)registering resets the backend's last-reported rect, so every
		// watcher - including this new one - hears the current rect
		if (!this.backend.watchRect(el.id, true)) throw new Error("watchRect: element is not in the document");
		let set = this.rectWatchers.get(el.id);
		if (!set) this.rectWatchers.set(el.id, (set = new Set()));
		set.add(fn);
		return () => {
			const cur = this.rectWatchers.get(el.id);
			if (!cur?.delete(fn) || cur.size > 0) return;
			this.rectWatchers.delete(el.id);
			if (!this.disposed) this.backend.watchRect(el.id, false);
		};
	}

	dispose(): void {
		this.flush();
		this.state = documentAfter(this.state, "dispose");
		this.listening.clear();
		this.valueCache.clear();
		this.rectWatchers.clear();
		this.onHandler = null;
	}
}
