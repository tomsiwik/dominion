// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
// Webviews and sessions on the real core, with the fake system. No page runs here.
import { call as raw } from "dominion:core";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { BrowserView, viewLifeStep } from "../core/BrowserView.ts";
import { BrowserWindow } from "../core/BrowserWindow.ts";
import { webviewRequest } from "../proc/webviewNative.ts";
import { windowRequest } from "../proc/windowNative.ts";
import { Session } from "../proc/session.ts";
import { expect, test } from "./expect.ts";

const system = (event: object) => raw("fake.event", event);
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
const frame = { x: 0, y: 0, width: 500, height: 300 };
const origin = "https://app.example.org";
const policy = { origin, methods: { theme: () => "dark" } };
/** Views need a window. It stays open. */
const home = windowRequest.createWindow({ title: "t", frame, styleMask: {}, titleBarStyle: "default", transparent: false, hidden: true });
const load = (id: number, phase: string, url: string) => system({ type: "webview.load", id, phase, url });
const fromPage = (id: number, bridge: string, message: unknown) =>
	system({ type: "webview.message", id, bridge, text: typeof message === "string" ? message : JSON.stringify(message) });
raw("setExitOnLastWindowClosed", { enabled: false });
async function denied(run: Promise<unknown>) {
	let message = "";
	await run.catch((error) => { message = error.message; });
	expect(message).toContain("denied");
}

test("a page's requests and messages reach the handlers of its own view, and nobody else's", async () => {
	const seen: unknown[] = [];
	const rpc = BrowserView.defineRPC<any>({ handlers: {
		requests: { add: ({ a, b }: any) => a + b },
		messages: { note: (text: any) => void seen.push(text) },
	} } as any);
	const window = new BrowserWindow({ title: "t", frame, url: "views://app/index.html", rpc: rpc as any, hidden: true });
	const view = window.webview;
	const other = new BrowserView({ windowId: window.id, frame });
	const sent: any[] = [];
	view.executeJavascript = (js: string) => void sent.push(js);
	fromPage(view.id, "host", { type: "request", id: 1, method: "add", params: { a: 2, b: 3 } });
	fromPage(view.id, "host", { type: "message", id: "note", payload: "雪" });
	fromPage(other.id, "host", { type: "message", id: "note", payload: "wrong" });
	fromPage(view.id, "host", "junk");
	// None of these may end the app: a page writes them with one line.
	for (const bad of [{ type: "x" }, [], { id: 1 }, { type: "message", id: "__proto__", payload: 1 }, { type: "message", id: "constructor", payload: 1 },
		{ type: "request", id: 2, method: "constructor", params: {} }, { type: "response", id: 99, success: true }]) fromPage(view.id, "host", bad);
	await settle();
	expect(seen).toEqual(["雪"]);
	expect(sent).toHaveLength(2);
	expect(sent.join("\n")).toContain('receiveMessageFromHost({"type":"response","id":1,"success":true,"payload":5})');
	expect(sent.join("\n")).toContain('"id":2,"success":false');
	window.close();
	await settle();
	expect(view.isRemoved && other.isRemoved).toBe(true);
	expect(BrowserView.getById(view.id)).toBeUndefined();
});

test("events reach general and own handlers, with JSON details parsed", async () => {
	const view = new BrowserView({ windowId: home, frame, url: "https://a.example/" });
	const seen: unknown[] = [];
	view.on("did-navigate", (event: any) => seen.push(event.data.detail));
	const popups = (event: any) => seen.push(event.data.detail.url);
	electrobunEventEmitter.on("new-window-open", popups);
	load(view.id, "finished", "https://a.example/");
	system({ type: "webview.popup", id: view.id, url: "https://b.example/" });
	fromPage(view.id, "event", { id: "webviewEvent", type: "message", payload: { id: view.id, eventName: "toString", detail: "x" } });
	await settle();
	electrobunEventEmitter.off("new-window-open", popups);
	expect(seen).toEqual(["https://a.example/", "https://b.example/"]);
	view.setPageZoom(1.5);
	expect(view.getPageZoom()).toBe(1.5);
	view.setNavigationRules(["^*"]);
	view.findInPage("a");
	view.reload();
	view.remove();
	view.remove();
	// Steering a view that is gone does nothing.
	view.setPageZoom(2);
	view.loadURL("https://c.example/");
	expect(view.setSpellCheck(true)).toBe(false);
	expect(view.canGoBack()).toBe(false);
	expect(view.ptr).toBeNull();
	expect(() => new BrowserView({ navigationRules: "{" })).toThrow();
});

test("a tag's view arrives with its RPC bound, and leaves with its tag", async () => {
	const host = new BrowserView({ windowId: home, frame, url: "views://app/index.html" });
	const made: BrowserView[] = [];
	const got: unknown[] = [];
	const off = BrowserView.on("created", (view) => {
		made.push(view);
		view.rpc = BrowserView.defineRPC<any>({ handlers: { messages: { "*": (_name: any, data: any) => void got.push(data) } } } as any) as any;
		view.initializeRpcTransport();
	});
	const packet = { type: "request", method: "webviewTagInit", id: "r1", params: { url: "https://tag.example/", frame, windowId: 99, hostWebviewId: 99 } };
	fromPage(host.id, "internal", JSON.stringify([JSON.stringify(packet)]));
	await settle();
	off();
	expect(made).toHaveLength(1);
	expect(made[0]!.hostWebviewId).toBe(host.id);
	// Not toBe: it prints the view as JSON, and `rpc.request` takes the toJSON it is asked for as a request to the page.
	expect(BrowserView.getById(made[0]!.id) === made[0]).toBe(true);
	fromPage(made[0]!.id, "host", { type: "message", id: "x", payload: "hi" });
	await settle();
	expect(got).toEqual(["hi"]);
	fromPage(host.id, "internal", JSON.stringify([JSON.stringify({ type: "message", id: "webviewTagRemove", payload: { id: made[0]!.id } })]));
	await settle();
	expect(made[0]!.isRemoved).toBe(true);
	host.remove();
});

test("a policy makes the view strict, and what fails takes the window back", async () => {
	const window = new BrowserWindow({ title: "t", url: origin + "/index.html", policy, frame, hidden: true });
	const view = window.webview;
	expect(window.sandbox && view.sandbox).toBe(true);
	expect(view.rpc).toBeUndefined();
	expect(() => view.initializeRpcTransport()).toThrow("denied");
	expect(() => view.createTransport()).toThrow("denied");
	expect(() => view.sendHostMessageToWebviewViaExecute({})).toThrow("denied");
	expect(() => view.loadHTML("page")).toThrow("denied");
	expect(() => BrowserView.adoptExisting(view.id, { policy })).toThrow("denied");
	await denied(view.queueHostMessageToWebview({}));
	view.remove();
	window.close();
	await settle();
	const count = BrowserView.getAll().length;
	expect(() => new BrowserWindow({ url: origin + "/", policy, frame, onDownload() {}, hidden: true })).toThrow("denied");
	expect(() => new BrowserWindow({ url: "https://evil.example/", policy, frame, hidden: true })).toThrow("invalid_argument");
	const resources = { origin: "views://app", handle: () => ({ mime: "a/b", total: 0, read: () => new Uint8Array(0) }) };
	expect(() => new BrowserView({ windowId: home, url: "views://app/page.html", resources })).toThrow("unavailable");
	expect(BrowserView.getAll()).toHaveLength(count);
	new BrowserView({ windowId: home, url: origin, policy: { origin, grants: ["camera"] } }).remove();
});

test("lifecycle, downloads and output work through core", async () => {
	const phases: string[] = [];
	const off = BrowserView.onLifecycle((event) => phases.push(event.phase))!;
	const files: string[] = [];
	const view = new BrowserView({ windowId: home, url: "https://a.example/", frame, onDownload: (event) => files.push(`${event.phase} ${event.filename}`) });
	load(view.id, "started", "https://a.example/");
	load(view.id, "committed", "https://a.example/");
	load(view.id, "finished", "https://a.example/");
	system({ type: "webview.download", id: view.id, download: 1, phase: "requested", url: "https://a.example/f", filename: "../f.txt" });
	await settle();
	expect(phases).toEqual(["started", "committed", "finished"]);
	expect(view.getLifecycleState()).toMatchObject({ committedURL: "https://a.example/", loading: false, rendererGone: false });
	expect(files).toEqual(["requested f.txt"]);
	expect(view.acceptDownload(1, "relative")).toBe("invalid_argument");
	expect(view.acceptDownload(1, "/tmp/f.txt")).toBe("ok");
	expect(view.cancelDownload(9)).toBe("invalid_handle");
	expect(view.getOutputCapabilities()).toMatchObject({ print: true, pdf: true, png: true, pdfPageSettings: false });
	expect(await view.exportPDF({ path: "x.pdf" })).toEqual({ status: "invalid_argument" });
	const pending = view.exportPDF({ path: "/tmp/dominion-never-written.pdf" });
	view.remove();
	expect(await pending).toEqual({ status: "invalid_handle" });
	await settle();
	expect(phases.at(-1)).toBe("destroyed");
	expect(view.getLifecycleState()).toBeNull();
	off();
});

test("a session keeps its cookies apart, and its proxy is chosen once", () => {
	const { cookies } = Session.fromPartition("persist:one");
	expect(Session.fromPartition("persist:one").cookies).toBe(cookies);
	expect(cookies.set({ name: "a", value: "1", domain: "a.example" })).toBe(true);
	expect(cookies.set({ name: "", value: "1" })).toBe(false);
	expect(cookies.get({ domain: "a.example" }).map((c) => c.value)).toEqual(["1"]);
	expect(Session.defaultSession.cookies.get()).toEqual([]);
	expect(cookies.remove("https://a.example/", "a")).toBe(true);
	expect(cookies.get()).toEqual([]);
	cookies.set({ name: "b", value: "2", domain: "a.example" });
	Session.fromPartition("persist:one").clearStorageData(["cookies"]);
	expect(cookies.get()).toEqual([]);
	expect(Session.configureNetwork("persist:two", { proxy: "http://proxy.invalid:80" })).toBe("ok");
	expect(Session.configureNetwork("persist:two", { proxy: "http://proxy.invalid:80" })).toBe("denied");
	expect(Session.configureNetwork("persist:three", { rules: [{ origin: "https://a.example", action: "block" }] })).toBe("unavailable");
	expect(Session.readNetwork("persist:two")).toEqual({ status: "ok", matches: [] });
});

/** The core functions that `run` calls through webviewRequest, with their arguments. Core answers as always. */
function requests(run: () => void): unknown[] {
	const seen: unknown[] = [];
	const own = { ...webviewRequest } as Record<string, (args: any) => unknown>;
	for (const name in own) (webviewRequest as any)[name] = (args: any) => (seen.push([name, args]), own[name]!(args));
	try { run(); } finally { Object.assign(webviewRequest, own); }
	return seen;
}

test("history goes back and forward", () => {
	const view = new BrowserView({ windowId: home, frame, url: "https://a.example/1" });
	expect([view.canGoBack(), view.canGoForward()]).toEqual([false, false]);
	view.loadURL("https://a.example/2");
	expect([view.canGoBack(), view.canGoForward()]).toEqual([true, false]);
	view.goBack();
	expect([view.canGoBack(), view.canGoForward()]).toEqual([false, true]);
	view.goForward();
	expect([view.canGoBack(), view.canGoForward()]).toEqual([true, false]);
	view.remove();
	expect(view.canGoForward()).toBe(false);
	expect(requests(() => { view.goBack(); view.goForward(); })).toEqual([]);
});

test("developer tools and the end of a search reach core for this view only", () => {
	const view = new BrowserView({ windowId: home, frame });
	const { id } = view;
	expect(requests(() => { view.openDevTools(); view.closeDevTools(); view.toggleDevTools(); view.findInPage("a"); view.stopFindInPage(); })).toEqual([
		["webviewOpenDevTools", { id }], ["webviewCloseDevTools", { id }], ["webviewToggleDevTools", { id }],
		["webviewFindInPage", { id, searchText: "a", forward: true, matchCase: false }], ["webviewStopFind", { id }],
	]);
	view.remove();
	// Core no longer knows the view. That is not an error.
	view.openDevTools();
	view.stopFindInPage();
});

test("every view has its own key, and internal messages run in its page", async () => {
	const view = new BrowserView({ windowId: home, frame });
	const other = new BrowserView({ windowId: home, frame });
	expect(view.secretKey).toHaveLength(32);
	expect(String(view.secretKey) === String(other.secretKey)).toBe(false);
	expect(requests(() => view.sendInternalHostMessageViaExecute({ id: "雪" }))).toEqual([
		["getWebviewPointer", { id: view.id }],
		["evaluateJavascriptWithNoCompletion", { id: view.id, js: 'window.__electrobun.receiveInternalMessageFromHost({"id":"雪"})' }],
	]);
	const got: unknown[] = [];
	view.rpcHandler = (message) => got.push(message);
	fromPage(view.id, "host", { any: 1 });
	await settle();
	expect(got).toEqual([{ any: 1 }]);
	const sent: string[] = [];
	view.executeJavascript = (js) => void sent.push(js);
	const handed = view.queueHostMessageToWebview({ n: 1 });
	await view.flushHostMessageSendQueue();
	await handed;
	expect(sent).toEqual(['window.__electrobun.receiveMessageFromHost({"n":1})']);
	expect(BrowserView.ensureWrapped(view.id) === view).toBe(true);
	expect(BrowserView.ensureWrapped(99999)).toBeUndefined();
	view.remove();
	expect(view.rpcHandler).toBeUndefined();
	other.remove();
});

test("a view that core has and JavaScript lost gets a wrapper again", () => {
	const view = new BrowserView({ windowId: home, frame });
	// As core's own views are: known by id, without a wrapper.
	const { id } = view;
	const remove = webviewRequest.webviewRemove;
	webviewRequest.webviewRemove = () => {};
	view.remove();
	webviewRequest.webviewRemove = remove;
	const again = BrowserView.ensureWrapped(id, { windowId: home, url: "https://a.example/" })!;
	expect(again === view).toBe(false);
	expect([again.id, again.windowId, again.url]).toEqual([id, home, "https://a.example/"]);
	expect(BrowserView.getById(id) === again).toBe(true);
	again.remove();
});

test("downloads can't pause on WebKit, and a view that is gone has none", async () => {
	const view = new BrowserView({ windowId: home, frame, url: "https://a.example/", onDownload() {} });
	system({ type: "webview.download", id: view.id, download: 1, phase: "requested", url: "https://a.example/f", filename: "f.txt" });
	await settle();
	expect(view.acceptDownload(1, "/tmp/dominion-never-written.txt")).toBe("ok");
	// WebKit has neither for a running download.
	expect([view.pauseDownload(1), view.resumeDownload(1)]).toEqual(["unavailable", "unavailable"]);
	expect(view.pauseDownload(9)).toBe("invalid_handle");
	expect(await view.saveDownloadAs(9)).toBe("invalid_handle");
	view.remove();
	expect([view.pauseDownload(1), view.resumeDownload(1), await view.saveDownloadAs(1)]).toEqual(["invalid_handle", "invalid_handle", "invalid_handle"]);
});

test("a PNG needs a new absolute path that ends in .png", async () => {
	const view = new BrowserView({ windowId: home, frame });
	expect(await view.capturePNG({ path: "/tmp/a.pdf" })).toEqual({ status: "invalid_argument" });
	// Nothing to capture yet.
	expect(await view.capturePNG({ path: "/tmp/dominion-never-written.png" })).toEqual({ status: "would_block" });
	for (const phase of ["started", "committed", "finished"]) load(view.id, phase, "https://a.example/");
	await settle();
	const pending = view.capturePNG({ path: "/tmp/dominion-never-written.png" });
	view.remove();
	expect(await pending).toEqual({ status: "invalid_handle" });
});

test("a view whose transport refuses to let go is removed all the same", () => {
	const rpc = BrowserView.defineRPC<any>({ handlers: { requests: {}, messages: {} } } as any);
	const view = new BrowserView({ windowId: home, frame, rpc: rpc as any });
	const { id } = view;
	expect(view.life).toBe("live");
	(rpc as any).setTransport = () => { throw new Error("stuck"); };
	expect(() => view.remove()).toThrow("stuck");
	expect([view.life, view.isRemoved, typeof view.rpcHandler, typeof BrowserView.getById(id)]).toEqual(["removed", true, "undefined", "undefined"]);
	// Core let go of it too: nothing is left to wrap.
	expect(!!webviewRequest.getWebviewPointer({ id })).toBe(false);
	expect(BrowserView.ensureWrapped(id)).toBeUndefined();
	// A second time does nothing, and does not ask the transport again.
	view.remove();
});

test("a view goes from making to live to removed, and nowhere else", () => {
	expect(viewLifeStep("making", "made")).toBe("live");
	expect(viewLifeStep("live", "remove")).toBe("removed");
	// Not there yet: nothing to remove.
	expect(viewLifeStep("making", "remove")).toBe("making");
	expect(viewLifeStep("live", "made")).toBe("live");
	expect(viewLifeStep("removed", "made")).toBe("removed");
	expect(viewLifeStep("removed", "remove")).toBe("removed");
});
