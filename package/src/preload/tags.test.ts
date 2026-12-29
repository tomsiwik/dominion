// The tags as the page has them: the linked preload script, in a page that has only what a tag touches.
import { expect, test } from "../sdks/main/__tests__/expect.ts";
import { preloadScript } from "./compiled.ts";

type Sent = { type: string; id: string; method?: string; payload?: any; params?: any };

function page() {
	const tags = new Map<string, new () => any>();
	const window: any = new EventTarget();
	const sent: Sent[] = [];
	const frames: (() => void)[] = [];
	Object.assign(window, {
		__electrobunPlatform: "macos", __electrobunWebviewId: 7, __electrobunWindowId: 3,
		__electrobunSecretKeyBytes: Array(32).fill(7), crypto, history: { pushState() {}, replaceState() {} },
		location: { href: "views://app/" }, devicePixelRatio: 1,
		__electrobunEventBridge: { postMessage() {} },
		__electrobunInternalBridge: { postMessage: (batch: string) => { for (const one of JSON.parse(batch)) sent.push(JSON.parse(one)); } },
	});
	window.top = window.window = window;
	const element = () => ({ style: {}, setAttribute() {}, appendChild() {} });
	const document: any = Object.assign(new EventTarget(), {
		readyState: "loading", location: window.location, head: null, defaultView: window, documentElement: null,
		createElement: element, createTextNode: element, querySelector: () => null, querySelectorAll: () => [],
	});
	class Element {
		attributes = new Map<string, string>();
		style: Record<string, string> = {};
		id = "";
		parentElement = null;
		getAttribute(name: string) { return this.attributes.get(name) ?? null; }
		hasAttribute(name: string) { return this.attributes.has(name); }
		setAttribute(name: string, value: string) {
			const old = this.getAttribute(name);
			this.attributes.set(name, value);
			(this as any).attributeChangedCallback?.(name, old, value);
		}
		getBoundingClientRect() { return { x: 1, y: 2, width: 30, height: 40 }; }
	}
	class Observer { observe() {} disconnect() {} }
	const customElements = { get: (name: string) => tags.get(name), define: (name: string, tag: new () => any) => void tags.set(name, tag) };
	const names = ["window", "document", "history", "customElements", "HTMLElement", "MutationObserver", "ResizeObserver", "requestAnimationFrame"];
	new Function(...names, preloadScript)(window, document, window.history, customElements, Element, Observer, Observer, (frame: () => void) => void frames.push(frame));
	/** The page puts the tag in the document, or takes it out. */
	const connect = (tag: any) => { tag.isConnected = true; tag.connectedCallback(); };
	const disconnect = (tag: any) => { tag.isConnected = false; tag.disconnectedCallback(); };
	/** Runs the frames asked for, then lets the messages leave. */
	const frame = async () => { for (const run of frames.splice(0)) run(); await settle(); };
	const answer = async (request: Sent, payload: unknown, success = true) => {
		window.__electrobun.receiveInternalMessageFromHost({ type: "response", id: request.id, success, payload });
		await settle();
	};
	const asked = (method: string) => sent.filter((one) => one.method === method);
	const told = (name: string) => sent.filter((one) => one.type === "message" && one.id === name).map((one) => one.payload);
	return { tags, connect, disconnect, frame, answer, asked, told };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
const quiet = async (run: () => Promise<void>) => {
	const error = console.error;
	console.error = () => {};
	try { await run(); } finally { console.error = error; }
};

test("a webview tag taken out of the page while its view is made has the view removed when it comes", async () => {
	const { tags, connect, disconnect, frame, answer, asked, told } = page();
	const tag = new (tags.get("dominion-webview")!)();
	connect(tag);
	await frame();
	expect(asked("webviewTagInit")).toHaveLength(1);
	disconnect(tag);
	await answer(asked("webviewTagInit")[0], 41);
	expect(told("webviewTagRemove")).toEqual([{ id: 41 }]);
	expect(tag.webviewId).toBeNull();
});

test("a webview tag that left before its first frame asks for no view, and one put back twice asks once", async () => {
	const { tags, connect, disconnect, frame, asked } = page();
	const Tag = tags.get("dominion-webview")!;
	const gone = new Tag();
	connect(gone);
	disconnect(gone);
	await frame();
	expect(asked("webviewTagInit")).toHaveLength(0);
	const moved = new Tag();
	connect(moved);
	disconnect(moved);
	connect(moved);
	await frame();
	expect(asked("webviewTagInit")).toHaveLength(1);
});

test("a webview tag that leaves the page gives up its view, and gets a new one when it comes back", async () => {
	const { tags, connect, disconnect, frame, answer, asked, told } = page();
	const tag = new (tags.get("dominion-webview")!)();
	tag.setAttribute("src", "https://a.example");
	connect(tag);
	await frame();
	tag.setAttribute("src", "https://first.example");
	tag.setAttribute("src", "https://latest.example");
	await answer(asked("webviewTagInit")[0], 41);
	expect([tag.webviewId, tag.id]).toEqual([41, "electrobun-webview-41"]);
	// The request had the first address. Only the latest of those asked for since is sent after it.
	expect(told("webviewTagUpdateSrc")).toEqual([{ id: 41, url: "https://latest.example" }]);
	disconnect(tag);
	expect(told("webviewTagRemove")).toEqual([{ id: 41 }]);
	expect(tag.webviewId).toBeNull();
	tag.reload();
	expect(told("webviewTagReload")).toEqual([]);
	connect(tag);
	await frame();
	await answer(asked("webviewTagInit")[1], 42);
	expect(tag.webviewId).toBe(42);
	disconnect(tag);
	await settle();
	expect(told("webviewTagRemove")).toEqual([{ id: 41 }, { id: 42 }]);
});

test("after core refused the view, loadHTML is kept in the attribute for the next try", () => quiet(async () => {
	const { tags, connect, disconnect, frame, answer, asked } = page();
	const tag = new (tags.get("dominion-webview")!)();
	connect(tag);
	await frame();
	await answer(asked("webviewTagInit")[0], "Failed", false);
	tag.loadHTML("<p>later</p>");
	expect(tag.getAttribute("html")).toBe("<p>later</p>");
	disconnect(tag);
	connect(tag);
	await frame();
	expect(asked("webviewTagInit")[1].params.html).toBe("<p>later</p>");
}));

test("a UI tag says which UI to mount once its view is there, and tells late listeners it is ready", async () => {
	const { tags, connect, disconnect, frame, answer, asked, told } = page();
	const tag = new (tags.get("electrobun-ui")!)();
	tag.setAttribute("name", "panel");
	const ready: number[] = [];
	tag.on("ready", (event: any) => {
		ready.push(event.detail.id);
		// One added while the others are told is told once.
		if (ready.length === 1) tag.on("ready", (again: any) => void ready.push(-again.detail.id));
	});
	connect(tag);
	await frame();
	expect(tag.wgpuViewId).toBeNull();
	await answer(asked("wgpuTagInit")[0], 5);
	expect([tag.wgpuViewId, tag.id]).toEqual([5, "electrobun-wgpu-5"]);
	expect(told("uiTagMount")).toEqual([{ id: 5, name: "panel" }]);
	expect(ready).toEqual([5, -5]);
	tag.on("ready", (event: any) => void ready.push(event.detail.id * 10));
	await settle();
	expect(ready).toEqual([5, -5, 50]);
	disconnect(tag);
	await settle();
	expect([tag.wgpuViewId, told("wgpuTagRemove")]).toEqual([null, [{ id: 5 }]]);
});

test("a GPU tag taken out while its view is made has it removed, and one put back in time keeps it", async () => {
	const { tags, connect, disconnect, frame, answer, asked, told } = page();
	const Tag = tags.get("electrobun-wgpu")!;
	const gone = new Tag();
	connect(gone);
	await frame();
	disconnect(gone);
	await answer(asked("wgpuTagInit")[0], 8);
	expect([gone.wgpuViewId, told("wgpuTagRemove")]).toEqual([null, [{ id: 8 }]]);
	const back = new Tag();
	connect(back);
	await frame();
	disconnect(back);
	connect(back);
	await frame();
	expect(asked("wgpuTagInit")).toHaveLength(2);
	await answer(asked("wgpuTagInit")[1], 9);
	expect([back.wgpuViewId, told("wgpuTagRemove")]).toEqual([9, [{ id: 8 }]]);
});
