// A UIHost on Dominion's own renderer. The commands build a DOM (page.js), which sends the renderer's ops to core, as a window of a
// `dominion.json` app does. launcher/pages.blood has the functions called here.
import { readFileSync } from "cottontail:fs";
import { call, on, type CoreError } from "../proc/core.ts";
import { decodeCommands, type UIBackendMessage, type UIHost, type UIRect } from "./backend.ts";
import { page } from "./page.gen.ts";

/** The commands name no namespace, so these tags are SVG's wherever they are. */
const SVG_TAGS = new Set(("svg g path circle ellipse line polygon polyline rect text tspan defs use symbol marker mask pattern image clipPath linearGradient radialGradient stop filter foreignObject "
	+ "feBlend feColorMatrix feComposite feFlood feGaussianBlur feMerge feMergeNode feOffset feDropShadow").split(" "));

/** `text`, the number of what follows it, and 1: that follows even when the page stopped the event, 2: the rest waits for the page. */
type Send = [string, number, number];

/** An `<img>` can show a file, as in Electrobun. The renderer only opens files of a `dominion.json` app's own folder, so it gets the bytes. */
function picture(src: string): string {
	if (/^(?!file:)[a-z][a-z0-9+.-]*:/i.test(src)) return src;
	try {
		const path = src.startsWith("file:") ? decodeURIComponent(new URL(src).pathname) : src;
		const bytes = readFileSync(path);
		let text = "";
		for (let i = 0; i < bytes.length; i += 0x2000) text += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
		const svg = /\.svg$/i.test(path);
		return `data:image/${svg ? "svg+xml" : "png"};base64,${btoa(text)}`; // The decoder looks at the bytes, not at this name.
	} catch {
		return src; // The image says `error`.
	}
}

const pages = new Map<number, RendererHost>();
let listening = false;
const now = () => globalThis.performance?.now() ?? Date.now();

/** A page whose answer to an event is waited for. `resume` is true when the next step waits as well. */
type Waiter = { resume(): boolean };
/** Whose turn it is with core's one queue of input: it is handed on, or a page has to answer a copy, cut or paste first. */
export type Turn = { at: "free" } | { at: "waiting"; host: Waiter };
export type TurnEvent = { on: "waits"; host: Waiter } | { on: "answered"; waits: boolean };

/** Every way from one state to the next. A pair that is not here changes nothing. */
export function turnAfter(turn: Turn, event: TurnEvent): Turn {
	if (turn.at === "free" && event.on === "waits") return { at: "waiting", host: event.host };
	if (turn.at === "waiting" && event.on === "answered") return event.waits ? turn : { at: "free" };
	return turn;
}

let turn: Turn = { at: "free" };

/** Hands on what the user did, oldest first. `take` hands on one: null when there was none, and the page when the rest waits for it. */
export function handOn(take: () => Waiter | null | undefined) {
	// While a page answers, its answer goes on with the queue.
	if (turn.at !== "free") return;
	for (;;) {
		const host = take();
		if (host === null) return;
		if (host) { turn = turnAfter(turn, { on: "waits", host }); break; }
	}
	answer(take);
}
function answer(take: () => Waiter | null | undefined) {
	// The page's own answer to the event has to be there first.
	queueMicrotask(() => queueMicrotask(() => {
		if (turn.at !== "waiting") return;
		let waits = false;
		// A cut or paste waits twice: for the event itself, and then for what it would change.
		try { waits = turn.host.resume(); }
		finally { turn = turnAfter(turn, { on: "answered", waits }); }
		if (turn.at === "waiting") answer(take); else handOn(take);
	}));
}

function takeInput() {
	handOn(() => {
		const next = call<{ page: number; sends: Send[] } | null>("uiPageNext");
		if (!next) return null;
		const host = pages.get(next.page);
		return host && host.input(next.sends) ? host : undefined;
	});
}

export class RendererHost implements UIHost {
	onmessages: (() => void) | null = null;
	frames = 0;
	private page: number;
	private info: any;
	private window: any;
	private document: any;
	private nodes = new Map<number, any>();
	private ids = new WeakMap<object, number>();
	private listeners = new Map<string, (event: any) => void>();
	private serials = new WeakMap<object, number>();
	private lastSerial = 0;
	private sheets = new Map<number, any>();
	private lastSheet = 0;
	private queue: UIBackendMessage[] = [];
	private watched = new Map<number, string>();
	private timers = new Map<number, ReturnType<typeof setTimeout>>();
	private refreshing = false;
	private telling = false;
	private closed = false;

	constructor(viewId: number, options: { dark: boolean }) {
		const opened = call<{ page: number; width: number; height: number; scale: number }>("uiPageOpen", { view: viewId });
		this.page = opened.page;
		const { width, height, scale } = opened;
		// Only what the DOM reads. Nothing about the user or the environment.
		this.info = { name: "", version: "", platform: "darwin", arch: "arm64", appPath: "", exePath: "", home: "", temp: "", userData: "", argv: [], env: {}, locale: "en-US", dark: options.dark, width, height, scale };
		const bridge: any = { ctx: this.page, info: this.info, onmessage: null, send: (json: string) => this.send(json), sync: (json: string) => this.ask(json) };
		this.bridge = bridge;
		try {
			this.window = page().openPage(bridge);
		} catch (error) {
			call("uiPageClose", { page: this.page });
			throw error;
		}
		this.document = this.window.document;
		this.nodes.set(1, this.document.body);
		this.ids.set(this.document.body, 1);
		pages.set(this.page, this);
		if (!listening) {
			listening = true;
			on("uiInput", takeInput);
		}
	}
	private bridge: any;

	// ---- Between the DOM and core ----

	private send(json: string) {
		if (this.closed) return;
		if (json.startsWith('{"k":"ops","o":')) {
			const messages = call<object[]>("uiPageApply", { page: this.page, ops: JSON.parse(json).o });
			// The DOM forgets these ops only when this returns, so nothing may ask it about layout before.
			queueMicrotask(() => this.frame(messages));
			return;
		}
		const m = JSON.parse(json);
		if (m.k === "raf") this.refresh();
		else if (m.k === "timer") this.timers.set(m.id, setTimeout(() => { this.timers.delete(m.id); this.tell({ k: "timer", id: m.id }); }, m.ms));
		else if (m.k === "untimer") { clearTimeout(this.timers.get(m.id)); this.timers.delete(m.id); }
		// The view has no title, no address and no storage of its own.
		else if (m.k === "call") queueMicrotask(() => this.tell({ k: "reply", id: m.id, ok: true, v: null }));
		else if (m.k === "log" && (m.level === "warn" || m.level === "error")) console[m.level as "warn" | "error"](m.text);
	}
	private ask(json: string): string {
		return this.closed ? "null" : JSON.stringify(call("uiPageAsk", { page: this.page, question: JSON.parse(json) }) ?? null);
	}
	private tell(message: object): boolean {
		return this.closed ? false : this.hand(JSON.stringify(message));
	}
	private hand(json: string): boolean {
		return this.bridge.onmessage?.(json) === true;
	}
	/** What a frame did to the page, such as scrolling. */
	private frame(messages: object[]) {
		this.frames++;
		for (const m of messages) this.tell(m);
		this.lookAtRects();
	}
	private refresh() {
		if (this.refreshing || this.closed) return;
		this.refreshing = true;
		call("uiPageRefresh", { page: this.page });
	}

	/** True when the rest waits for the page. */
	input(sends: Send[]): boolean {
		for (const [json, act, kind] of sends) {
			if (this.closed) return false;
			const raf = json.startsWith('{"k":"raf"');
			if (raf) this.refreshing = false;
			const stopped = json !== "" && this.hand(json);
			if (raf && !this.closed) { this.measure(); this.frame(call("uiPageFrame", { page: this.page })); }
			if ((!stopped || kind === 1) && !this.closed) {
				const more = call<Send[]>("uiPageFollow", { page: this.page, act });
				if (more.length && this.input(more)) return true;
			}
			if (kind === 2) return !stopped;
		}
		// Scrolling and selecting change no DOM, so nothing else would show them.
		if (!this.closed) for (const m of call<object[]>("uiPageFrame", { page: this.page })) this.tell(m);
		this.lookAtRects();
		return false;
	}
	/** Goes on after a wait. True when what follows waits again. */
	resume(): boolean {
		return !this.closed && this.input(call("uiPageResume", { page: this.page }));
	}

	/** The view may have another size. */
	measure() {
		if (this.closed) return;
		let size: number[];
		try {
			size = call<number[]>("uiPageSize", { page: this.page });
		} catch {
			return; // The view is gone, and its owner will close this.
		}
		const [width, height, scale] = size as [number, number, number];
		if (width === this.info.width && height === this.info.height && scale === this.info.scale) return;
		this.tell({ k: "ev", n: "window:resize", d: { width, height, scale }, w: this.page });
		this.lookAtRects();
	}

	// ---- UIBackend ----

	apply(commands: Uint8Array) {
		for (const c of decodeCommands(commands)) {
			const node = this.nodes.get(c.id);
			switch (c.op) {
				case "createElement": this.keep(c.id, SVG_TAGS.has(c.tag) ? this.document.createElementNS("http://www.w3.org/2000/svg", c.tag) : this.document.createElement(c.tag)); break;
				case "createText": this.keep(c.id, this.document.createTextNode(c.text)); break;
				case "createComment": this.keep(c.id, this.document.createComment("")); break;
				case "insertBefore": this.nodes.get(c.parent)?.insertBefore(node, this.nodes.get(c.before) ?? null); break;
				case "remove": node?.remove(); break;
				case "destroy":
					this.nodes.delete(c.id);
					this.watched.delete(c.id);
					for (const key of this.listeners.keys()) if (key.startsWith(`${c.id} `)) this.listeners.delete(key);
					break;
				case "setAttribute":
					node?.setAttribute(c.name, c.name === "src" && node.localName === "img" ? picture(c.value) : c.value);
					// Here the attribute is the state, also after the user changed it.
					if (c.name === "checked" || c.name === "selected") node[c.name] = true;
					break;
				case "removeAttribute":
					node?.removeAttribute(c.name);
					if (c.name === "checked" || c.name === "selected") node[c.name] = false;
					break;
				case "setText": if (node) node.data = c.text; break;
				case "setStyle": c.value === "" ? node?.style.removeProperty(c.name) : node?.style.setProperty(c.name, c.value); break;
				case "listen": this.listen(c.id, node, c.type); break;
				case "unlisten": {
					const key = `${c.id} ${c.type}`, fn = this.listeners.get(key);
					this.listeners.delete(key);
					if (fn) node?.removeEventListener(c.type, fn);
					break;
				}
				case "setValue": if (node) node.value = c.value; break;
				case "focus": c.id ? node?.focus() : this.document._active?.blur(); break;
			}
		}
	}
	private keep(id: number, node: any) {
		this.nodes.set(id, node);
		this.ids.set(node, id);
	}
	private listen(id: number, node: any, type: string) {
		const key = `${id} ${type}`;
		if (!node || this.listeners.has(key)) return;
		const fn = (event: any) => {
			// Without this, a form would load its address.
			if (type === "submit") event.preventDefault();
			let serial = this.serials.get(event);
			if (serial === undefined) this.serials.set(event, serial = ++this.lastSerial);
			let target = event.target;
			while (target && !this.ids.has(target)) target = target.parentNode;
			const edit = type === "input" || type === "change";
			this.say({
				kind: "event", type, serial, current: id, target: (target && this.ids.get(target)) || id,
				x: event.clientX ?? 0, y: event.clientY ?? 0, button: Math.max(0, event.button ?? 0), detail: typeof event.detail === "number" ? event.detail : 0,
				modifiers: (event.shiftKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.altKey ? 4 : 0) | (event.metaKey ? 8 : 0),
				deltaX: event.deltaX ?? 0, deltaY: event.deltaY ?? 0, key: event.key ?? "",
				data: edit ? String(event.target?.value ?? "") : typeof event.data === "string" ? event.data : "",
			});
		};
		this.listeners.set(key, fn);
		node.addEventListener(type, fn, type === "wheel" ? { passive: true } : undefined);
	}
	private say(message: UIBackendMessage) {
		this.queue.push(message);
		if (this.telling) return;
		this.telling = true;
		queueMicrotask(() => { this.telling = false; this.onmessages?.(); });
	}
	poll() {
		return this.queue.splice(0);
	}

	value(id: number) {
		return String(this.nodes.get(id)?.value ?? "");
	}
	checked(id: number) {
		return this.nodes.get(id)?.checked === true;
	}
	rect(id: number) {
		const r = this.nodes.get(id)?.getBoundingClientRect();
		return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : { x: 0, y: 0, width: 0, height: 0 };
	}
	scrollIntoView(id: number) {
		this.nodes.get(id)?.scrollIntoView();
	}
	appendHtml(id: number, html: string) {
		this.nodes.get(id)?.insertAdjacentHTML("beforeend", html);
	}
	watchRect(id: number, on: boolean) {
		if (!on) return this.watched.delete(id);
		if (!this.nodes.get(id)?.isConnected) return false;
		this.watched.set(id, "");
		this.requestFrame();
		return true;
	}
	private lookAtRects() {
		for (const [id, last] of this.watched) {
			if (this.closed) return;
			const node = this.nodes.get(id), there = node?.isConnected === true;
			const { x, y, width, height } = there ? this.rect(id) : { x: 0, y: 0, width: 0, height: 0 };
			const rect: UIRect = { x, y, width, height, visible: there && width > 0 && height > 0 && this.window.getComputedStyle(node).visibility !== "hidden" };
			const text = JSON.stringify(rect);
			if (text === last) continue;
			this.watched.set(id, text);
			this.say({ kind: "rect", id, rect });
		}
	}

	// ---- UIHost ----

	addStylesheet(css: string) {
		const el = this.document.createElement("style");
		el.textContent = css;
		this.document.head.append(el);
		this.sheets.set(++this.lastSheet, el);
		return this.lastSheet;
	}
	removeStylesheet(handle: number) {
		this.sheets.get(handle)?.remove();
		this.sheets.delete(handle);
	}
	setDark(dark: boolean) {
		this.tell({ k: "ev", n: "theme", d: { dark }, w: this.page });
	}
	requestFrame() {
		page().flush(this.document);
		this.refresh();
	}
	accessibility() {
		if (this.closed) return [];
		page().flush(this.document);
		type Entry = { role: string; name: string; value?: string; focus?: boolean; disabled?: boolean; aria?: Record<string, string> };
		return call<Entry[]>("uiPageAccess", { page: this.page }).map((e) =>
			`${e.role}|${e.name}|${e.value ?? ""}|${e.aria?.checked === "true" ? "checked " : ""}${e.focus ? "focused " : ""}${e.disabled ? "disabled" : ""}`);
	}
	/** Core draws the page once more without the GPU, which leaves out what only the compositor draws. */
	pixel(x: number, y: number): [number, number, number, number] {
		page().flush(this.document);
		for (let el of this.document.querySelectorAll("*")) {
			const r = el.getBoundingClientRect();
			if (x < r.x || y < r.y || x >= r.right || y >= r.bottom) continue;
			const style = this.window.getComputedStyle(el);
			const what = el.localName === "canvas" ? "a canvas" : style.filter !== "none" ? "a filter" : style.backdropFilter !== "none" ? "a backdrop filter"
				: style.mixBlendMode !== "normal" ? "blending" : /matrix3d/.test(style.transform) ? "a 3D transform" : "";
			if (what) throw new Error(`dominion UI: pixel(${x}, ${y}) can't be read, because ${what} is there`);
		}
		return call("uiPagePixel", { page: this.page, x, y });
	}
	mouse(kind: 1 | 2 | 3 | 4, x: number, y: number, mods: number, dx = 0, dy = 0) {
		if (!call<boolean>("uiPageMouse", { page: this.page, kind, x, y, mods, dx, dy })) throw new Error("dominion UI: the view is in no window");
	}
	key(key: string, mods: number) {
		if (!call<boolean>("uiPageKey", { page: this.page, key, mods })) throw new Error(`dominion UI: there is no key ${JSON.stringify(key)}, or the view is in no window`);
	}
	text(text: string) {
		const node = this.document._active?._o?.id;
		if (node) call("uiPageText", { page: this.page, node, text });
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		pages.delete(this.page);
		for (const t of this.timers.values()) clearTimeout(t);
		this.timers.clear();
		page().forget(this.document);
		call("uiPageClose", { page: this.page });
	}
}

/** Whether this program can show such pages. */
export function hasRenderer(): boolean {
	try {
		call("uiPageOpen", { view: 0 });
		return true;
	} catch (error) {
		return (error as CoreError).status !== "unavailable";
	}
}
