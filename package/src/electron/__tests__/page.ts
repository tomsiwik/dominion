// A page without a browser: runs the preload that a WebContents gives its view, against the real core on the fake system.
import { call as raw } from "dominion:core";
import { webviewRequest } from "../../sdks/main/proc/webviewNative.ts";

export const system = (event: object): unknown => raw("fake.event", event);
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 15));

export class FakePage {
	static all = new Map<number, FakePage>();
	window: any;
	document: any;
	id: number;
	sandbox: boolean;
	/** The global object of the preload script's world. */
	hidden: any;
	isolated = "";
	url = "";
	location = Object.defineProperty({}, "href", { get: () => this.url });
	/** What each console printed, the page's first. */
	printed: [unknown[][], unknown[][]] = [[], []];
	#consoles = this.printed.map((lines) => Object.fromEntries(["debug", "log", "info", "warn", "error"].map((name) => [name, (...args: unknown[]) => void lines.push([name, ...args])])));
	#script: string;
	#names: Record<string, unknown> = {};
	constructor(id: number, script: string, sandbox: boolean) {
		this.id = id;
		this.#script = script;
		this.sandbox = sandbox;
		FakePage.all.set(id, this);
	}
	/** Loads a page as WebKit would: events around it, and the preload before the page's own scripts. */
	async load(url: string, title = "Page"): Promise<void> {
		this.url = url;
		for (const phase of ["started", "committed"]) system({ type: "webview.load", id: this.id, phase, url });
		await settle();
		const post = (bridge: string) => ({ postMessage: (text: string) => void system({ type: "webview.message", id: this.id, bridge, text }) });
		const node = (tag: string): any => Object.assign(new Element(), {
			tag, children: [] as any[], textContent: "", parent: undefined as any,
			prepend(child: any) { this.children = [child, ...this.children.filter((c: any) => c !== child)]; child.parent = this; },
			append(child: any) { this.children.push(child); child.parent = this; },
			remove() { this.parent.children = this.parent.children.filter((c: any) => c !== this); },
		});
		class ShadowRoot { firstChild: any; append(child: any) { this.firstChild = child; } }
		class Element extends EventTarget { shadowRoot: any; tag: any; attachShadow() { if (this.tag !== "span") throw new Error("NotSupportedError"); return (this.shadowRoot = new ShadowRoot()); } getRootNode() { return this; } }
		class CustomEvent extends Event { constructor(name: string, init: any = {}) { super(name); Object.defineProperty(this, "own", { value: init.detail }); } }
		Object.defineProperty(CustomEvent.prototype, "detail", { get() { return this.own; } });
		class MouseEvent extends Event { constructor(name: string, init: any = {}) { super(name); Object.defineProperty(this, "own", { value: init.relatedTarget }); } }
		Object.defineProperty(MouseEvent.prototype, "relatedTarget", { get() { return this.own; } });
		this.#names = { Element, ShadowRoot, CustomEvent, MouseEvent };
		const root = node("html"), head = node("head");
		this.document = Object.assign(new EventTarget(), { title, documentElement: root, head, createElement: node, createElementNS: (_space: string, tag: string) => node(tag) });
		this.window = Object.assign(new EventTarget(), { __electrobunWebviewId: this.id, __electrobunEventBridge: post("event") });
		if (!this.sandbox) this.window.__electrobunHostBridge = post("host");
		this.run(this.#script);
		if (this.isolated) {
			this.hidden = Object.assign(new EventTarget(), { webkit: { messageHandlers: { dominionWorld: post("world") } } });
			this.run(this.isolated, this.hidden);
		}
		this.document.dispatchEvent(new Event("DOMContentLoaded"));
		system({ type: "webview.load", id: this.id, phase: "finished", url });
		await settle();
	}
	#watching: (() => void)[] = [];
	#observer = ((watching) => class { run: () => void; constructor(run: () => void) { this.run = run; } observe() { watching.push(this.run); } })(this.#watching);
	/** The head has changed. */
	async changed(): Promise<void> { for (const run of this.#watching) run(); await settle(); }
	/** Runs code as a script of the page. */
	run(js: string, world = this.window): unknown {
		const kinds = Object.fromEntries(["HTMLElement", "HTMLAnchorElement", "HTMLImageElement", "HTMLMediaElement", "HTMLVideoElement", "HTMLCanvasElement", "HTMLTextAreaElement", "HTMLInputElement", "HTMLButtonElement", "HTMLSelectElement"].map((name) => [name, class {}]));
		const names = { ...kinds, getSelection: () => "", location: this.location, ...this.#names, window: world, document: this.document, globalThis: world, MutationObserver: this.#observer, console: this.#consoles[world === this.window ? 0 : 1] };
		return new Function(...Object.keys(names), js)(...Object.values(names));
	}
}

const { createWebview, evaluateJavascriptWithNoCompletion } = webviewRequest;
webviewRequest.createWebview = (options) => {
	const id = createWebview(options);
	new FakePage(id, options.preload ?? "", options.sandbox);
	return id;
};
webviewRequest.evaluateJavascriptWithNoCompletion = (args) => {
	evaluateJavascriptWithNoCompletion(args);
	const page = FakePage.all.get(args.id);
	if (page?.window) page.run(args.js);
};
const { isolateWebview, evaluateInIsolatedWorld } = webviewRequest;
webviewRequest.isolateWebview = (args) => {
	FakePage.all.get(args.id)!.isolated = args.script;
	return isolateWebview(args);
};
webviewRequest.evaluateInIsolatedWorld = (args) => {
	evaluateInIsolatedWorld(args);
	const page = FakePage.all.get(args.id);
	if (page?.hidden) page.run(args.js, page.hidden);
};
