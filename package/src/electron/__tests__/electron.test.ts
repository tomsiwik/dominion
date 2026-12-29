// app, windows, WebContents, IPC and sessions on the real core with the fake system. The preload runs, but no real page.
import { existsSync, makeTempDir, remove, writeFileSync } from "cottontail:fs";
import { join } from "cottontail:path";
import { call as core } from "dominion:core";
import { expect, test } from "../../sdks/main/__tests__/expect.ts";
import { cancelQuitApproval, requestQuitApproval } from "../../sdks/main/proc/quit.ts";
import { app, appQuitAfter, ending, launch, type AppQuit } from "../app.ts";
import { AutoUpdater, updateAfter, type Update } from "../autoUpdater.ts";
import { decode, encode } from "../clone.ts";
import { ipcMain, receiveIpc } from "../ipc.ts";
import { askedAfter, protocol, type Asked } from "../protocol.ts";
import { downloadAfter, session, type Download } from "../session.ts";
import { webviewRequest } from "../../sdks/main/proc/webviewNative.ts";
import { pageAfter, WebContents, webContents, type Doc, type Load, type Page, type Script } from "../webContents.ts";
import { BaseWindow, BrowserWindow, lifeAfter, seatAfter, View, WebContentsView, type Life, type Seat } from "../window.ts";
import { FakePage, settle, system } from "./page.ts";

// Without a listener the app quits with its last window.
const stay = (): void => {};
app.on("window-all-closed", stay);

const folder: string = await makeTempDir("dominion-electron-");
const preload = (source: string): string => {
	const path = join(folder, `preload-${Math.random()}.js`);
	writeFileSync(path, source);
	return path;
};
const open = (options: object = {}) => {
	const w = new BrowserWindow({ show: false, x: 10, y: 20, width: 400, height: 300, ...options });
	return { w, page: FakePage.all.get(w.webContents.id)! };
};
const code = (run: () => unknown): string => { try { run(); return ""; } catch (error: any) { return `${error.code}: ${error.message}`; } };
const rejected = async (promise: Promise<unknown>): Promise<string> => { try { await promise; return ""; } catch (error: any) { return error.message; } };

test("the app becomes ready once, and knows its name and folders", async () => {
	await app.whenReady();
	expect(app.isReady()).toBe(true);
	app.setName("Probe");
	expect([app.name, app.getName()]).toEqual(["Probe", "Probe"]);
	expect(app.getPath("home").startsWith("/")).toBe(true);
	expect(app.getPath("userData")).toBe(join(app.getPath("appData"), "Probe"));
	expect(() => app.getPath("nowhere")).toThrow("Failed to get 'nowhere' path");
	expect(() => app.setPath("temp", "relative")).toThrow("absolute");
	expect(app.commandLine.hasSwitch("no-such-switch")).toBe(false);
	app.setBadgeCount(3);
	expect([app.badgeCount, app.dock.getBadge()]).toEqual([3, "3"]);
	app.setBadgeCount(0);
});

test("the app is ready even when a listener of its start throws", () => {
	for (const bad of ["will-finish-launching", "ready"]) {
		const seen: string[] = [];
		expect(() => launch((name) => { seen.push(name); if (name === bad) throw new Error("listener"); }, () => seen.push("is ready"))).toThrow("listener");
		expect(seen).toEqual(["will-finish-launching", "is ready", "ready"]);
	}
});

test("what Dominion lacks throws and names the API", () => {
	const { w } = open();
	const c = w.webContents as any;
	for (const [name, run] of [
		["app.getGPUInfo", () => (app as any).getGPUInfo("basic")], ["app.commandLine.appendArgument", () => (app.commandLine as any).appendArgument("a")],
		["BrowserWindow.setVibrancy", () => (w as any).setVibrancy("menu")], ["BrowserWindow.setOpacity", () => (w as any).setOpacity(0.5)],
		["WebContents.debugger", () => c.debugger], ["WebContents.userAgent", () => { c.userAgent = "x"; }], ["WebContents.savePage", () => c.savePage("/a", "MHTML")],
		["setPermissionCheckHandler", () => (session.defaultSession as any).setPermissionCheckHandler(null)],
		["protocol.handle('https')", () => protocol.handle("https", () => new Response(""))], ["protocol.interceptFileProtocol", () => (protocol as any).interceptFileProtocol("a", () => {})], ["webContents.loadURL with nobody:", () => w.loadURL("nobody://x/")], ["Cookies.flushStore", () => (session.defaultSession.cookies as any).flushStore()],
		["'select-bluetooth-device'", () => c.on("select-bluetooth-device", () => {})], ["'login'", () => app.once("login", () => {})],
		["the option 'kiosk'", () => open({ kiosk: true })], ["nodeIntegration", () => open({ webPreferences: { nodeIntegration: true } })],
		["sandbox", () => open({ webPreferences: { sandbox: false } })],
	] as [string, () => unknown][]) {
		const text = code(run);
		expect(text).toContain("ERR_DOMINION_NOT_IMPLEMENTED: ");
		expect(text).toContain(name);
	}
	w.destroy();
	expect(BaseWindow.getAllWindows()).toHaveLength(0);
});

test("a window has Electron's sizes, states and events", async () => {
	const seen: string[] = [];
	const { w } = open({ title: "One", minWidth: 100, minHeight: 50 });
	for (const name of ["show", "hide", "maximize", "unmaximize", "minimize", "restore", "enter-full-screen", "leave-full-screen", "always-on-top-changed"]) w.on(name, () => seen.push(name));
	expect(w.getBounds()).toEqual({ x: 10, y: 20, width: 400, height: 300 });
	expect([w.getTitle(), w.isVisible(), w.getMinimumSize(), w.isResizable(), w.isModal()]).toEqual(["One", false, [100, 50], true, false]);
	w.setBounds({ x: 30, width: 500 });
	expect([w.getPosition(), w.getSize()]).toEqual([[30, 20], [500, 300]]);
	w.setContentSize(320, 200);
	expect(w.getContentSize()).toEqual([320, 200]);
	const inner = w.getContentBounds();
	w.setContentBounds({ ...inner, x: 50, width: 330 });
	expect(w.getContentBounds()).toEqual({ ...inner, x: 50, width: 330 });
	w.title = "Two";
	expect(w.title).toBe("Two");
	w.showInactive();
	w.hide();
	w.maximize();
	expect(w.isMaximized()).toBe(true);
	w.restore();
	w.minimize();
	expect(w.isNormal()).toBe(false);
	w.restore();
	w.setAlwaysOnTop(true);
	w.setAlwaysOnTop(true);
	expect(w.isAlwaysOnTop()).toBe(true);
	w.setFullScreen(true);
	w.fullScreen = false;
	expect(seen).toEqual(["show", "hide", "maximize", "unmaximize", "minimize", "restore", "always-on-top-changed", "enter-full-screen", "leave-full-screen"]);
	system({ type: "windowFocus", id: w.id });
	await settle();
	expect(w.isFocused()).toBe(true);
	expect(BrowserWindow.getFocusedWindow() === w).toBe(true);
	expect([BrowserWindow.fromId(w.id) === w, BrowserWindow.fromWebContents(w.webContents) === w, WebContents.fromId(w.webContents.id) === w.webContents]).toEqual([true, true, true]);
	const { w: child } = open({ parent: w });
	expect([child.getParentWindow()!.id, w.getChildWindows()[0]!.id]).toEqual([w.id, child.id]);
	child.destroy();
	w.destroy();
	expect(() => w.getBounds()).toThrow("Object has been destroyed");
	expect(() => new BrowserWindow({ modal: true })).toThrow("parent");
});

test("closing can be prevented, and the last window ends the app unless someone listens", async () => {
	const seen: string[] = [];
	const quit = ending.quit;
	ending.quit = (n) => void seen.push(`end ${n}`);
	const { w } = open();
	let keep = true;
	w.on("close", (e: any) => { seen.push("close"); if (keep) e.preventDefault(); });
	w.on("closed", () => seen.push("closed"));
	w.webContents.on("destroyed", () => seen.push("destroyed"));
	const all = () => seen.push("all");
	app.on("window-all-closed", all);
	w.close();
	await settle();
	expect([seen.join(), w.isDestroyed()]).toEqual(["close", false]);
	// A window that stays open also stops the quit.
	app.once("before-quit", () => seen.push("before-quit"));
	app.quit();
	await settle();
	expect(seen.join()).toBe("close,before-quit,close");
	keep = false;
	w.close();
	await settle();
	expect(seen.join()).toBe("close,before-quit,close,close,destroyed,closed,all");
	expect([w.isDestroyed(), w.webContents.isDestroyed()]).toEqual([true, true]);
	app.off("window-all-closed", all);
	app.off("window-all-closed", stay);

	seen.length = 0;
	app.once("will-quit", (e: any) => { seen.push("will-quit"); e.preventDefault(); });
	const { w: last } = open();
	last.close();
	await settle();
	expect(seen.join()).toBe("will-quit");
	// The system asks: Cmd-Q or a logout.
	app.once("before-quit", (e: any) => { seen.push("asked"); e.preventDefault(); });
	system({ type: "quitRequested" });
	await settle();
	expect(seen.join()).toBe("will-quit,asked");
	app.on("window-all-closed", stay);
	ending.quit = quit;
});

test("the app's quit goes from one named state to the next, and nowhere else", () => {
	const a = {}, b = {}, install = async () => {};
	const running: AppQuit = { at: "running" }, closing: AppQuit = { at: "closing", asked: new Set([a]), install: null };
	const exiting: AppQuit = { at: "exiting", code: 3 }, ended: AppQuit = { at: "ended", code: 0, install: null };
	expect(appQuitAfter(running, { type: "quit", windows: [a], install: null })).toEqual(closing);
	// A second quit adds the windows that came since, and an update to install.
	expect(appQuitAfter(closing, { type: "quit", windows: [a, b], install })).toEqual({ at: "closing", asked: new Set([a, b]), install });
	expect(appQuitAfter({ at: "closing", asked: new Set(), install }, { type: "quit", windows: [], install: null })).toEqual({ at: "closing", asked: new Set(), install });
	expect(appQuitAfter(closing, { type: "kept" })).toEqual(running);
	expect(appQuitAfter({ at: "closing", asked: new Set(), install }, { type: "end" })).toEqual({ at: "ended", code: 0, install });
	for (const state of [running, closing, exiting]) expect(appQuitAfter(state, { type: "exit", code: 3 })).toEqual(exiting);
	expect(appQuitAfter(exiting, { type: "end" })).toEqual({ at: "ended", code: 3, install: null });
	expect(appQuitAfter(ended, { type: "stayed" })).toEqual(running);
	// What doesn't belong changes nothing.
	for (const state of [exiting, ended]) expect(appQuitAfter(state, { type: "quit", windows: [a], install })).toBe(state);
	for (const state of [running, exiting, ended]) expect(appQuitAfter(state, { type: "kept" })).toBe(state);
	for (const state of [running, ended]) expect(appQuitAfter(state, { type: "end" })).toBe(state);
	for (const state of [running, closing, exiting]) expect(appQuitAfter(state, { type: "stayed" })).toBe(state);
	expect(appQuitAfter(ended, { type: "exit", code: 3 })).toBe(ended);
});

test("Cmd-Q without a window ends the program, and a program that stays can quit again", async () => {
	const seen: string[] = [];
	const quit = ending.quit;
	// As the real one, it asks the SDK's before-quit handlers, of which the app is one. It gives the approval back to stay alive.
	ending.quit = (n) => {
		const approval = requestQuitApproval();
		seen.push(approval ? `end ${n}` : "refused");
		if (approval) cancelQuitApproval(approval);
		return false;
	};
	expect(BaseWindow.getAllWindows()).toHaveLength(0);
	for (const name of ["before-quit", "will-quit", "quit"]) app.once(name, () => seen.push(name));
	system({ type: "quitRequested" });
	await settle();
	expect(seen.join()).toBe("before-quit,will-quit,quit,end 0");
	app.once("before-quit", (e: any) => { seen.push("again"); e.preventDefault(); });
	app.quit();
	expect(seen.at(-1)).toBe("again");
	ending.quit = quit;
});

test("a quit that didn't get through its windows can be asked again", async () => {
	const seen: string[] = [];
	const { error } = console;
	console.error = () => {};
	const asked = () => seen.push("before-quit");
	const stop = (e: any) => { seen.push("will-quit"); e.preventDefault(); };
	app.on("before-quit", asked);

	// A 'close' listener that throws leaves its window open, like one that prevents.
	const { w } = open();
	w.once("close", () => { throw new Error("expected in this test: a close listener fails"); });
	app.quit();
	await settle();
	console.error = error;
	expect(w.isDestroyed()).toBe(false);
	app.once("will-quit", stop);
	app.quit();
	await settle();
	expect([seen.join(), w.isDestroyed()]).toEqual(["before-quit,before-quit,will-quit", true]);

	// A window that is destroyed in its 'close' doesn't stay, so the quit goes on.
	seen.length = 0;
	const { w: first } = open(), { w: second } = open();
	second.once("close", (e: any) => { e.preventDefault(); second.destroy(); });
	const all = () => seen.push("all");
	app.on("window-all-closed", all);
	app.once("will-quit", stop);
	app.quit();
	await settle();
	app.off("will-quit", stop);
	expect([seen.join(), first.isDestroyed()]).toEqual(["before-quit,will-quit", true]);

	// A window made while the others close is closed by the next quit, without asking 'before-quit' again.
	seen.length = 0;
	const { w: early } = open();
	let late!: BrowserWindow;
	early.once("close", () => { late = open().w; });
	app.quit();
	await settle();
	expect([seen.join(), early.isDestroyed(), late.isDestroyed()]).toEqual(["before-quit", true, false]);
	app.once("will-quit", stop);
	app.quit();
	await settle();
	app.off("will-quit", stop);
	expect([seen.join(), late.isDestroyed()]).toEqual(["before-quit,will-quit", true]);
	if (!late.isDestroyed()) late.destroy();
	app.off("window-all-closed", all);
	app.off("before-quit", asked);
});

for (const contextIsolation of [undefined, false]) test(`messages and calls go both ways between a preload script and the main process, contextIsolation ${contextIsolation}`, async () => {
	const { warn } = console;
	console.warn = () => {};
	const { w, page } = open({ webPreferences: { contextIsolation, preload: preload(`
		const { contextBridge, ipcRenderer } = require("electron");
		ipcRenderer.on("news", (e, ...args) => ipcRenderer.send("got", ...args));
		globalThis.own = 1;
		contextBridge.exposeInMainWorld("api", {
			isolated: process.contextIsolated, ask: (...a) => ipcRenderer.invoke("ask", ...a), tell: (v) => ipcRenderer.send("tell", v), names: Object.keys(process.env), type: process.type,
		});
	`) } });
	const got: any[] = [];
	const listener = (e: any, ...args: unknown[]) => got.push([e.sender === w.webContents, e.senderFrame.url, ...args]);
	ipcMain.on("got", listener);
	ipcMain.on("tell", listener);
	ipcMain.handle("ask", (_e, a: number, b: Map<string, number>) => a + b.get("x")!);
	await page.load("https://a.example/");
	console.warn = warn;
	expect([page.window.api.isolated, page.window.own, typeof page.window.__dominionElectron, page.sandbox]).toEqual(contextIsolation === false ? [false, 1, "function", false] : [true, undefined, "undefined", true]);
	// The page and its preload script learn nothing of the environment.
	expect([page.window.api.names, page.window.api.type]).toEqual([[], "renderer"]);
	expect(await page.window.api.ask(2, new Map([["x", 3]]))).toBe(5);
	page.window.api.tell(new Date(5));
	w.webContents.send("news", "雪", undefined, [1]);
	await settle();
	expect(got).toHaveLength(2);
	expect(got[0][2].getTime()).toBe(5);
	expect(got[1]).toEqual([true, "https://a.example/", "雪", undefined, [1]]);
	ipcMain.removeHandler("ask");
	const { error } = console;
	console.error = () => {};
	expect(await rejected(page.window.api.ask(1))).toBe("Error invoking remote method 'ask': Error: No handler registered for 'ask'");
	w.webContents.ipc.handleOnce("ask", () => { throw new TypeError("no"); });
	expect(await rejected(page.window.api.ask(1))).toBe("Error invoking remote method 'ask': TypeError: no");
	console.error = error;
	ipcMain.removeAllListeners("got");
	ipcMain.removeAllListeners("tell");
	expect(() => ipcMain.handle("x", 5 as any)).toThrow("function");
	w.destroy();
});

test("a page can't pose as its preload script, nor hear the main process", async () => {
	const { w, page } = open({ webPreferences: { contextIsolation: false, preload: preload(`require("electron").ipcRenderer.on("a", () => {});`) } });
	const got: unknown[] = [];
	const listener = (...args: unknown[]) => got.push(args);
	ipcMain.on("steal", listener);
	await page.load("https://evil.example/");
	const wire = { a: [1] };
	for (const forged of [["guess", "ipc", "steal", 0, wire], [undefined, "ipc", "steal", 0, wire], ["", "ipc", "steal", 0, wire], { type: "message", id: "steal" }]) {
		page.window.__electrobunHostBridge.postMessage(JSON.stringify(forged));
	}
	expect(() => { "use strict"; page.window.__dominionElectron = 1; }).toThrow();
	await settle();
	// An isolated one has no bridge that the page can find. Events of the page don't count as its messages.
	const { w: isolated, page: other } = open({ webPreferences: { preload: preload(`require("electron").ipcRenderer.send("ready")`) } });
	await other.load("https://evil.example/");
	expect([other.window.__electrobunHostBridge, other.window.__dominionElectron]).toEqual([undefined, undefined]);
	for (const eventName of ["host-message", "world-message", "webviewWorld"]) {
		other.window.__electrobunEventBridge.postMessage(JSON.stringify({ id: "webviewEvent", type: "message", payload: { id: other.id, eventName, detail: JSON.stringify(["x", "ipc", "steal", 0, wire]) } }));
	}
	await settle();
	isolated.destroy();
	expect(got).toEqual([]);
	ipcMain.removeListener("steal", listener);
	w.destroy();

	// Without a preload script the page has no bridge to the host, and hears nothing.
	const { w: plain, page: alone } = open();
	await alone.load("https://a.example/");
	expect([alone.sandbox, alone.window.__electrobunHostBridge]).toEqual([true, undefined]);
	plain.webContents.send("secret");
	plain.destroy();
});

test("a preload script that can't run is reported, and gets no Node modules", async () => {
	const { error } = console;
	console.error = () => {};
	const failures: string[] = [];
	const { w, page: broken } = open({ webPreferences: { preload: preload("}); leak(") } });
	w.webContents.on("preload-error", (_e: unknown, _path: string, e: Error) => failures.push(e.name));
	await broken.load("https://a.example/");
	const { w: other, page } = open({ webPreferences: { preload: preload(`require("fs")`) } });
	other.webContents.on("preload-error", (_e: unknown, _path: string, e: Error) => failures.push(e.message));
	await page.load("https://a.example/");
	console.error = error;
	expect(failures).toHaveLength(2);
	expect(failures[0]).toBe("SyntaxError");
	expect(failures[1]).toContain("fs");
	w.destroy();
	other.destroy();
});

test("loading resolves, fails and reports as in Electron", async () => {
	const { w, page } = open();
	const c = w.webContents, seen: string[] = [];
	for (const name of ["did-start-loading", "did-navigate", "dom-ready", "did-finish-load", "did-stop-loading", "did-fail-load", "will-navigate", "page-title-updated"]) c.on(name, () => seen.push(name));
	let ready = 0;
	w.once("ready-to-show", () => ready++);
	const loaded = w.loadURL("https://a.example/");
	expect(c.isLoading()).toBe(true);
	await page.load("https://a.example/", "Hello");
	await loaded;
	expect(seen).toEqual(["did-start-loading", "did-navigate", "page-title-updated", "dom-ready", "did-finish-load", "did-stop-loading"]);
	expect([c.getURL(), c.getTitle(), w.getTitle(), c.isLoading(), ready]).toEqual(["https://a.example/", "Hello", "Hello", false, 1]);
	const failed = w.loadURL("https://gone.example/");
	system({ type: "webview.load", id: c.id, phase: "started", url: "https://gone.example/" });
	system({ type: "webview.load", id: c.id, phase: "failed", url: "https://gone.example/", code: -1003, reason: "no such host" });
	expect(await rejected(failed)).toContain("https://gone.example/");
	const first = w.loadURL("https://a.example/1");
	w.loadURL("https://a.example/2").catch(() => {});
	expect(await rejected(first)).toContain("ERR_ABORTED");
	expect(await rejected(w.loadURL("nothing"))).toContain("ERR_INVALID_URL");
	w.loadFile("page.html", { query: { a: "b c" }, hash: "h" }).catch(() => {});
	expect(c.view!.url!).toContain("/page.html?a=b");
	w.destroy();
});

test("JavaScript and CSS run in the page, and answer with its values", async () => {
	const { w, page } = open({ backgroundColor: "#80ff0000" });
	const c = w.webContents;
	await page.load("https://a.example/");
	expect(page.document.documentElement.children[0].textContent).toContain("#ff000080");
	w.setBackgroundColor("red");
	expect(page.document.documentElement.children[0].textContent).toContain("red");
	expect(() => w.setBackgroundColor("red} body{")).toThrow("CSS color");
	expect(await c.executeJavaScript("1 + 1 // two")).toBe(2);
	expect([...(await c.executeJavaScript("Promise.resolve(new Set([1]))"))]).toEqual([1]);
	expect(await rejected(c.executeJavaScript("(() => { throw new Error('page') })()"))).toContain("page");
	const key = await c.insertCSS("p{}");
	expect(page.document.head.children[0].textContent).toBe("p{}");
	await c.removeInsertedCSS(key);
	expect(page.document.head.children).toHaveLength(0);
	expect([c.findInPage("a"), c.findInPage("b", { forward: false })]).toEqual([1, 2]);
	c.stopFindInPage("clearSelection");
	expect(() => c.stopFindInPage("activateSelection")).toThrow("activateSelection");
	c.setZoomLevel(1);
	expect(c.zoomLevel).toBe(1);
	w.destroy();
	expect(await rejected(c.executeJavaScript("1"))).toContain("destroyed");
});

test("a page's new windows wait for the handler", async () => {
	const { w, page } = open();
	const c = w.webContents, asked: string[] = [];
	await page.load("https://a.example/");
	c.setWindowOpenHandler(({ url }: any) => { asked.push(url); return { action: "deny" }; });
	system({ type: "webview.popup", id: c.id, url: "https://b.example/" });
	await settle();
	expect([asked, BrowserWindow.getAllWindows().length]).toEqual([["https://b.example/"], 1]);
	c.setWindowOpenHandler(() => ({ action: "allow", overrideBrowserWindowOptions: { show: false, width: 200 } }));
	let made: any;
	c.once("did-create-window", (window: any) => { made = window; });
	system({ type: "webview.popup", id: c.id, url: "https://b.example/" });
	await settle();
	expect([made.getSize()[0], made.webContents.view.url]).toEqual([200, "https://b.example/"]);
	made.destroy();
	w.destroy();
});

test("a page goes from one named state to the next, and nowhere else", () => {
	const load = { url: "https://a.example/" } as Load, other = { url: "https://b.example/" } as Load, script = { id: "1" } as Script;
	const none: Doc = { at: "none", waiting: [script] }, ready: Doc = { at: "ready", jobs: new Map() };
	const unattached: Page = { at: "unattached", load: null, zoom: null }, idle: Page = { at: "idle", doc: ready };
	const asked: Page = { at: "asked", to: load.url, load, doc: ready }, loading: Page = { at: "loading", navigation: 5, load, doc: ready };
	const crashed: Page = { at: "crashed", doc: { at: "none", waiting: [] } }, gone: Page = { at: "gone" };
	const fresh: Page = { at: "idle", doc: { at: "none", waiting: [] } };

	// Before there is a view, the last load and zoom are kept for it.
	const wanted = pageAfter(pageAfter(pageAfter(unattached, { type: "ask", to: load.url, load }), { type: "ask", to: other.url, load: other }), { type: "zoom", factor: 2 });
	expect(wanted).toEqual({ at: "unattached", load: other, zoom: 2 });
	expect(pageAfter(wanted, { type: "attach" })).toEqual({ at: "asked", to: other.url, load: other, doc: { at: "none", waiting: [] } });
	expect(pageAfter(unattached, { type: "attach" })).toEqual(fresh);
	for (const event of [{ type: "started", navigation: 1 }, { type: "committed" }, { type: "ready" }, { type: "finished", navigation: 1 }, { type: "crashed" }, { type: "decided" }, { type: "moved" }] as const) expect(pageAfter(unattached, event)).toBe(unattached);

	// The app's load: asked, begun by WebKit under a number, and over with that number only.
	expect(pageAfter(idle, { type: "ask", to: load.url, load })).toEqual(asked);
	expect(pageAfter(asked, { type: "decided" })).toEqual({ ...asked, to: null });
	expect(pageAfter(asked, { type: "started", navigation: 5 })).toEqual(loading);
	expect(pageAfter(loading, { type: "finished", navigation: 5 })).toEqual(idle);
	expect(pageAfter(loading, { type: "failed", navigation: 5, url: load.url, refused: false })).toEqual(idle);
	expect(pageAfter(loading, { type: "finished", navigation: 4 })).toBe(loading);
	expect(pageAfter(loading, { type: "failed", navigation: 4, url: "", refused: false })).toBe(loading);
	// News of the load before doesn't end what the app has asked for since. An address that core turns away does.
	expect(pageAfter(asked, { type: "failed", navigation: 4, url: "", refused: false })).toBe(asked);
	expect(pageAfter(asked, { type: "failed", navigation: 6, url: "https://a.example", refused: true })).toEqual(idle);
	expect(pageAfter(asked, { type: "failed", navigation: 6, url: "https://b.example/", refused: true })).toBe(asked);
	// A load of the page's own has no promise, and takes the place of one that was under way.
	expect(pageAfter(loading, { type: "started", navigation: 6 })).toEqual({ at: "loading", navigation: 6, load: null, doc: ready });
	expect(pageAfter(loading, { type: "ask", to: true, load: null })).toEqual({ at: "asked", to: true, load: null, doc: ready });

	// A step in the history that stays in the document ends without a load. Any other wish waits for WebKit.
	const back: Page = { at: "asked", to: true, load: null, doc: ready };
	expect(pageAfter(back, { type: "moved" })).toEqual(idle);
	for (const state of [asked, loading, idle, crashed, { ...back, to: null }] as Page[]) expect(pageAfter(state, { type: "moved" })).toBe(state);
	for (const state of [idle, loading, crashed, { ...asked, to: null }] as Page[]) expect(pageAfter(state, { type: "decided" })).toBe(state);

	// The document: scripts wait for the first one, and until renderer.ts runs in it.
	const first: Page = { at: "loading", navigation: 1, load, doc: none };
	const shown = pageAfter(first, { type: "committed" });
	expect(shown).toEqual({ ...first, doc: { at: "loading", waiting: [script] } });
	expect(pageAfter(shown, { type: "ready" })).toEqual({ ...first, doc: ready });
	expect(pageAfter(shown, { type: "finished", navigation: 1 })).toEqual(idle);
	expect(pageAfter(shown, { type: "failed", navigation: 1, url: "", refused: false })).toEqual(idle);
	expect(pageAfter(first, { type: "failed", navigation: 1, url: "", refused: false })).toEqual(fresh);
	expect(pageAfter(first, { type: "ready" })).toBe(first);
	expect(pageAfter(idle, { type: "ready" })).toBe(idle);
	expect(pageAfter(loading, { type: "committed" })).toEqual({ ...loading, doc: { at: "loading", waiting: [] } });

	// A crash takes the document and the load. A new load brings the page back.
	for (const state of [idle, asked, loading, shown] as Page[]) expect(pageAfter(state, { type: "crashed" })).toEqual(crashed);
	expect(pageAfter(crashed, { type: "crashed" })).toBe(crashed);
	expect(pageAfter(crashed, { type: "started", navigation: 7 })).toEqual({ at: "loading", navigation: 7, load: null, doc: { at: "none", waiting: [] } });
	expect(pageAfter(crashed, { type: "ask", to: load.url, load })).toEqual({ ...asked, doc: { at: "none", waiting: [] } });

	// Gone is the end.
	for (const state of [unattached, idle, asked, loading, crashed] as Page[]) expect(pageAfter(state, { type: "gone" })).toEqual(gone);
	for (const event of [{ type: "attach" }, { type: "ask", to: load.url, load }, { type: "started", navigation: 9 }, { type: "committed" }, { type: "crashed" }, { type: "gone" }] as const) expect(pageAfter(gone, event)).toBe(gone);
	for (const state of [idle, asked, loading, crashed] as Page[]) for (const event of [{ type: "attach" }, { type: "zoom", factor: 2 }] as const) expect(pageAfter(state, event)).toBe(state);
});

test("a load ends with its own news, not with that of the load before", async () => {
	const { w, page } = open();
	const c = w.webContents, seen: string[] = [];
	const tell = (phase: string, url: string, more: object = {}) => system({ type: "webview.load", id: c.id, phase, url, ...more });
	const state = (promise: Promise<unknown>): Promise<string> => Promise.race([rejected(promise).then((error) => error || "resolved"), settle().then(() => "pending")]);

	// A second loadURL while the first loads: core says that the first was cancelled, then that the second began.
	const a = w.loadURL("https://a.example/1");
	tell("started", "https://a.example/1");
	await settle();
	const b = w.loadURL("https://a.example/2");
	expect([await rejected(a), await state(b), c.isLoading()]).toEqual(["ERR_ABORTED (-3) loading 'https://a.example/1'", "pending", true]);
	await page.load("https://a.example/2");
	expect([await state(b), c.isLoading()]).toEqual(["resolved", false]);

	// A load that a listener begins when another is over is not over itself.
	let next!: Promise<void>;
	c.once("did-finish-load", () => { next = w.loadURL("https://a.example/3"); });
	c.on("did-stop-loading", () => seen.push("stop"));
	await page.load("https://a.example/2");
	expect([await state(next), c.isLoading()]).toEqual(["pending", true]);
	c.once("did-fail-load", () => { next = w.loadURL("https://a.example/4"); });
	tell("started", "https://a.example/3");
	tell("failed", "https://a.example/3", { code: -6, reason: "ERR_FILE_NOT_FOUND" });
	await settle();
	expect([await state(next), c.isLoading()]).toEqual(["pending", true]);
	await page.load("https://a.example/4");
	// Each of the three loads stopped once.
	expect([await state(next), c.isLoading(), seen.join()]).toEqual(["resolved", false, "stop,stop,stop"]);
	w.destroy();
});

test("scripts wait for a page, and end with it", async () => {
	const state = (promise: Promise<unknown>): Promise<unknown> => Promise.race([promise.catch((error) => error.message), settle().then(() => "pending")]);
	const { w, page } = open();
	const c = w.webContents;
	const tell = (phase: string, url: string, more: object = {}) => system({ type: "webview.load", id: c.id, phase, url, ...more });
	// Before the first page there is nothing that could answer.
	const early = c.executeJavaScript("1 + 1");
	expect(await state(early)).toBe("pending");
	await page.load("https://a.example/");
	expect(await state(early)).toBe(2);

	// The renderer dies: scripts and the load end. That a new load brings the page back is in the test of the states.
	const hangs = c.executeJavaScript("new Promise(() => {})");
	hangs.catch(() => {});
	const loaded = w.loadURL("https://a.example/2");
	tell("renderer-gone", "", { code: 9 });
	await settle();
	expect([await state(hangs), await state(loaded), c.isCrashed(), c.isLoading()]).toEqual(["The renderer process is gone", "ERR_FAILED (-1000) loading ''", true, false]);
	w.destroy();

	// A first load that fails leaves nothing to run a script in.
	const { w: second } = open();
	const never = second.webContents.executeJavaScript("1");
	never.catch(() => {});
	second.loadURL("https://gone.example/").catch(() => {});
	system({ type: "webview.load", id: second.webContents.id, phase: "started", url: "https://gone.example/" });
	system({ type: "webview.load", id: second.webContents.id, phase: "failed", url: "https://gone.example/", code: -105, reason: "ERR_NAME_NOT_RESOLVED" });
	await settle();
	expect(await state(never)).toBe("The page didn't load");
	const gone = second.webContents.executeJavaScript("1");
	gone.catch(() => {});
	second.destroy();
	expect([await state(gone), second.webContents.isFocused()]).toEqual(["Object has been destroyed", false]);
});

test("a view that comes into a window loads the last address it was given, once", async () => {
	const { w } = open();
	const asked: string[] = [];
	const { loadURLInWebView } = webviewRequest;
	webviewRequest.loadURLInWebView = (args) => { asked.push(args.url); return loadURLInWebView(args); };
	const view = new WebContentsView();
	const first = view.webContents.loadURL("https://a.example/1"), second = view.webContents.loadURL("https://a.example/2");
	view.webContents.setZoomFactor(2);
	view.setBounds({ x: 0, y: 0, width: 100, height: 50 });
	w.contentView.addChildView(view);
	webviewRequest.loadURLInWebView = loadURLInWebView;
	expect([asked, await rejected(first), view.webContents.getZoomFactor()]).toEqual([["https://a.example/2"], "ERR_ABORTED (-3) loading 'https://a.example/1'", 2]);
	await FakePage.all.get(view.webContents.id)!.load("https://a.example/2");
	expect(await rejected(second)).toBe("");
	w.destroy();
});

test("a step in the history that stays in the page doesn't hide the page's next move from the app", async () => {
	const { w, page } = open({ webPreferences: { preload: preload("") } });
	const c = w.webContents, seen: string[] = [];
	await page.load("https://a.example/");
	c.on("will-navigate", (_e: unknown, url: string) => seen.push(url));
	const { webviewCanGoBack } = webviewRequest;
	webviewRequest.webviewCanGoBack = () => true;
	c.goBack();
	webviewRequest.webviewCanGoBack = webviewCanGoBack;
	// The page says where it is now, and no load follows.
	page.url = "https://a.example/#before";
	page.window.__electrobunEventBridge.postMessage(JSON.stringify({ id: "webviewEvent", type: "message", payload: { id: page.id, eventName: "did-navigate-in-page", detail: "" } }));
	await settle();
	expect(c.getURL()).toBe("https://a.example/#before");
	system({ type: "webview.navigate", id: c.id, token: 41, url: "https://evil.example/", main: true });
	await settle();
	expect(seen).toEqual(["https://evil.example/"]);
	w.destroy();
});

test("a WebContentsView lives in a window's content view", async () => {
	// Closing the last window would end the app.
	const { w: keep } = open();
	const w = new BaseWindow({ show: false, width: 400, height: 300 });
	const view = new WebContentsView();
	const loaded = view.webContents.loadURL("https://a.example/");
	view.setBounds({ x: 10, y: 10, width: 100, height: 50 });
	const box = new View();
	box.setBounds({ x: 5, y: 5, width: 200, height: 200 });
	box.addChildView(view);
	expect(view.webContents.view).toBeUndefined();
	w.contentView.addChildView(box);
	const { id } = view.webContents;
	expect(webContents.fromId(id) === view.webContents).toBe(true);
	expect(view.webContents.view!.frame).toEqual({ x: 15, y: 15, width: 100, height: 50 });
	await FakePage.all.get(id)!.load("https://a.example/");
	await loaded;
	view.setVisible(false);
	view.setVisible(true);
	box.removeChildView(view);
	expect(box.children).toHaveLength(0);
	w.contentView.addChildView(view);
	const other = new BaseWindow({ show: false });
	expect(() => other.contentView.addChildView(view)).toThrow("another window");
	other.destroy();
	w.destroy();
	expect(view.webContents.isDestroyed()).toBe(true);
	keep.destroy();
});

test("a window's life and a view's place go from one named state to the next, and nowhere else", () => {
	const open: Life = { at: "open", focused: false }, focused: Life = { at: "open", focused: true }, gone: Life = { at: "gone" };
	expect([lifeAfter(open, "focus"), lifeAfter(focused, "blur"), lifeAfter(open, "gone"), lifeAfter(focused, "gone")]).toEqual([focused, open, gone, gone]);
	expect([lifeAfter(open, "blur") === open, lifeAfter(focused, "focus") === focused]).toEqual([true, true]);
	// A window that is gone can't have the keyboard.
	for (const event of ["focus", "blur", "gone"] as const) expect(lifeAfter(gone, event)).toBe(gone);

	const a = {}, b = {}, nowhere: Seat = { at: "nowhere" }, placed: Seat = { at: "placed", window: a, hidden: false };
	expect(seatAfter(nowhere, { type: "place", window: a })).toEqual(placed);
	expect(seatAfter(placed, { type: "hide", hidden: true })).toEqual({ ...placed, hidden: true });
	// A page's view stays in the window it was made in, and without one there is nothing to hide.
	expect(seatAfter(placed, { type: "place", window: b })).toBe(placed);
	expect(seatAfter(placed, { type: "hide", hidden: false })).toBe(placed);
	expect(seatAfter(nowhere, { type: "hide", hidden: true })).toBe(nowhere);
});

test("a window that can't be made leaves nothing behind", () => {
	const { w: keep } = open(), { w: dead } = open();
	dead.destroy();
	let made = 0;
	const count = () => made++;
	app.on("browser-window-created", count);
	expect(() => new BaseWindow({ show: false, parent: dead })).toThrow("destroyed");
	expect(() => new BrowserWindow({ show: false, parent: dead })).toThrow("destroyed");
	app.off("browser-window-created", count);
	expect([BaseWindow.getAllWindows().length, made]).toEqual([1, 0]);
	keep.destroy();
});

test("a view's page ends with the window it was made in, and a view that can't move stays where it is", () => {
	const { w: keep } = open();
	const w = new BaseWindow({ show: false }), other = new BaseWindow({ show: false });
	const view = new WebContentsView();
	view.setBounds({ x: 0, y: 0, width: 100, height: 50 });
	w.contentView.addChildView(view);
	expect(() => other.contentView.addChildView(view)).toThrow("another window");
	expect([w.contentView.children.includes(view), other.contentView.children.includes(view)]).toEqual([true, false]);
	// Taken out of the tree, its page is still in the window.
	w.contentView.removeChildView(view);
	let ended = 0;
	view.webContents.on("destroyed", () => ended++);
	other.destroy();
	expect([ended, view.webContents.isDestroyed()]).toEqual([0, false]);
	w.destroy();
	expect([ended, view.webContents.isDestroyed()]).toEqual([1, true]);

	// A page that can't get its view is over, and isn't tried again.
	const host = new BaseWindow({ show: false }), broken = new WebContentsView();
	broken.setBounds({ x: 0, y: 0, width: 100, height: 50 });
	const { isolateWebview } = webviewRequest;
	webviewRequest.isolateWebview = () => false;
	expect(() => host.contentView.addChildView(broken)).toThrow("isolated");
	webviewRequest.isolateWebview = isolateWebview;
	expect(broken.webContents.isDestroyed()).toBe(true);
	broken.setVisible(false);
	host.destroy();
	keep.destroy();
});

test("downloads go through the session, and cookies stay in theirs", async () => {
	const { w } = open({ webPreferences: { partition: "persist:shop" } });
	const shop = session.fromPartition("persist:shop"), c = w.webContents;
	let created = "";
	app.once("session-created", (s: any) => { created = s.partition; });
	session.fromPartition("persist:new");
	expect(created).toBe("persist:new");
	expect([c.session === shop, shop.isPersistent(), session.fromPartition("x").isPersistent()]).toEqual([true, true, false]);
	const states: string[] = [];
	const get = (download: number, phase: string, more: object = {}) => system({ type: "webview.download", id: c.id, download, phase, url: "https://a.example/f.txt", filename: "f.txt", ...more });
	shop.on("will-download", (_e: any, item: any, from: unknown) => {
		states.push(`${item.getFilename()} ${item.getState()} ${from === c}`);
		item.once("done", (_e: unknown, state: string) => states.push(state));
		item.setSavePath(join(folder, "never-written.txt"));
	});
	get(1, "requested");
	await settle();
	get(1, "failed", { message: "disk" });
	await settle();
	expect(states).toEqual(["f.txt progressing true", "interrupted"]);
	await shop.cookies.set({ url: "https://a.example/x", name: "n", value: "v", httpOnly: true });
	expect(await shop.cookies.get({ name: "n" })).toMatchObject([{ value: "v", domain: "a.example", session: true }]);
	expect(await session.defaultSession.cookies.get({})).toEqual([]);
	await shop.cookies.remove("https://a.example/x", "n");
	expect(await shop.cookies.get({})).toEqual([]);
	w.destroy();
});

test("a download ends once, also when a listener cancels it or its page goes", async () => {
	const live: Download[] = ["asking", "refused", "progressing"], ends: Download[] = ["completed", "cancelled", "interrupted"];
	expect(live.map((state) => downloadAfter(state, "cancel"))).toEqual(["refused", "refused", "progressing"]);
	expect(live.map((state) => downloadAfter(state, "begin"))).toEqual(["progressing", "refused", "progressing"]);
	for (const state of live) expect((["completed", "cancelled", "failed"] as const).map((event) => downloadAfter(state, event))).toEqual(ends);
	for (const state of ends) for (const event of ["cancel", "begin", "completed", "cancelled", "failed"] as const) expect(downloadAfter(state, event)).toBe(state);

	const { w } = open();
	const c = w.webContents, view = c.view as any, calls: string[] = [], states: string[] = [], items: any[] = [];
	for (const name of ["acceptDownload", "cancelDownload"]) {
		const own = view[name].bind(view);
		view[name] = (...args: unknown[]) => { calls.push(name); return own(...args); };
	}
	const get = (download: number, phase: string) => system({ type: "webview.download", id: c.id, download, phase, url: "https://a.example/f.txt", filename: "f.txt" });
	const listen = (cancel: boolean) => session.defaultSession.once("will-download", (_e: any, item: any) => {
		items.push(item);
		item.on("done", (_e: unknown, state: string) => states.push(state));
		item.setSavePath(join(folder, `download-${items.length}.txt`));
		if (cancel) item.cancel();
	});
	// Cancelled while the app is asked: core hears one thing, and it isn't a place to save to.
	listen(true);
	get(1, "requested");
	await settle();
	expect([calls.join(), items[0].getState()]).toEqual(["cancelDownload", "cancelled"]);
	get(1, "cancelled");
	await settle();
	expect(states).toEqual(["cancelled"]);

	// Under way when its page goes: nothing more would be heard of it.
	listen(false);
	get(2, "requested");
	await settle();
	items[1].setSavePath("/too/late.txt");
	expect([items[1].getState(), items[1].getSavePath()]).toEqual(["progressing", join(folder, "download-2.txt")]);
	w.destroy();
	expect([states, items[1].getState()]).toEqual([["cancelled", "cancelled"], "cancelled"]);
});

test("a call from a page gets an answer, whatever the page sent", () => {
	const answers: unknown[] = [];
	expect(() => receiveIpc({ id: 1 }, "channel", 7, { x: ["@", 5] } as any, "https://a.example/", (answer) => answers.push(answer))).toThrow("Bad reference");
	expect(answers).toEqual(["TypeError: Bad reference"]);
});

test("autoUpdater tells what the updater found", async () => {
	const run = async (first: object, then: object = {}) => {
		const seen: string[] = [];
		const updater = new AutoUpdater({
			checkForUpdate: async () => ({ version: "2", hash: "", updateAvailable: false, updateReady: false, error: "", ...first }),
			downloadUpdate: async () => {}, updateInfo: () => ({ version: "2", hash: "", updateAvailable: true, updateReady: true, error: "", ...then }),
			channelBucketUrl: async () => "https://u.example/", applyUpdate: async () => void seen.push("applied"),
		} as any);
		for (const name of ["checking-for-update", "update-available", "update-not-available", "update-downloaded", "error", "before-quit-for-update"]) {
			updater.on(name, (_a: any, b: any, version: any) => seen.push(name + (name === "error" ? ` ${b}` : name === "update-downloaded" ? ` ${version}` : "")));
		}
		updater.checkForUpdates();
		await settle();
		return { seen, updater };
	};
	expect((await run({})).seen).toEqual(["checking-for-update", "update-not-available"]);
	expect((await run({ error: "offline" })).seen).toEqual(["checking-for-update", "error offline"]);
	expect((await run({ updateAvailable: true }, { updateReady: false, error: "broken" })).seen).toEqual(["checking-for-update", "update-available", "error broken"]);
	// The update is installed as the last step of the app's own quit.
	const { seen, updater } = await run({ updateAvailable: true });
	const quit = ending.quit;
	ending.quit = (n) => { seen.push(`end ${n}`); return false; };
	for (const name of ["before-quit", "will-quit", "quit"]) app.once(name, () => seen.push(name));
	updater.quitAndInstall();
	await settle();
	ending.quit = quit;
	expect(seen).toEqual(["checking-for-update", "update-available", "update-downloaded 2", "before-quit-for-update", "before-quit", "will-quit", "quit", "applied", "end 0"]);
	expect(() => new AutoUpdater({} as any).quitAndInstall()).toThrow("No update available");
});

test("autoUpdater goes from one named state to the next, and nowhere else", async () => {
	const states: Update[] = ["idle", "checking", "ready", "rechecking"];
	expect(states.map((state) => updateAfter(state, "check"))).toEqual(["checking", "checking", "rechecking", "rechecking"]);
	expect(states.map((state) => updateAfter(state, "downloaded"))).toEqual(["idle", "ready", "ready", "ready"]);
	// A check that found nothing or failed leaves an update that was downloaded before.
	expect(states.map((state) => updateAfter(state, "done"))).toEqual(["idle", "idle", "ready", "ready"]);

	// A listener that throws doesn't leave the check running forever.
	let checks = 0;
	const source = {
		checkForUpdate: async () => ({ version: "2", hash: "", updateAvailable: !!checks++, updateReady: false, error: "" }),
		downloadUpdate: async () => {}, updateInfo: () => ({ version: "2", hash: "", updateAvailable: true, updateReady: true, error: "" }),
		channelBucketUrl: async (): Promise<string> => { throw new Error("no address"); }, applyUpdate: async () => {},
	};
	const updater = new AutoUpdater(source as any);
	const seen: string[] = [];
	updater.once("checking-for-update", () => { throw new Error("expected in this test"); });
	updater.on("error", (_e: unknown, message: string) => seen.push(message));
	expect(() => updater.checkForUpdates()).toThrow("expected in this test");
	updater.checkForUpdates();
	await settle();
	expect(checks).toBe(1);
	// Without 'update-downloaded' there is nothing to install.
	updater.checkForUpdates();
	await settle();
	expect([checks, seen.join()]).toEqual([2, "no address"]);
	expect(() => updater.quitAndInstall()).toThrow("No update available");
});

test("values survive the way between the processes", () => {
	const cyclic: any = { n: NaN, u: undefined, big: 5n, bytes: new Uint8Array([1, 2, 255]), date: new Date(3), map: new Map([[1, { a: [-0] }]]) };
	cyclic.self = cyclic;
	const back: any = decode(JSON.parse(JSON.stringify(encode(cyclic))));
	expect([Number.isNaN(back.n), "u" in back, back.big === 5n, [...back.bytes], back.date.getTime(), Object.is(back.map.get(1).a[0], -0), back.self === back]).toEqual([true, true, true, [1, 2, 255], 3, true, true]);
	expect(() => encode(() => {})).toThrow("could not be cloned");
});

test("a PDF comes back as bytes, and its folder goes", async () => {
	const { w, page } = open();
	await page.load("https://a.example/");
	let path = "";
	w.webContents.view!.exportPDF = async (options: any) => {
		writeFileSync(path = options.path, "%PDF");
		return { status: "ok" } as any;
	};
	expect([...(await w.webContents.printToPDF())]).toEqual([37, 80, 68, 70]);
	expect([path.includes("/dominion-output-"), existsSync(path.slice(0, path.lastIndexOf("/")))]).toEqual([true, false]);
	w.destroy();
});

test("a scheme of the app is answered by its handler, for its own session", async () => {
	const asked: string[] = [];
	expect(() => protocol.registerSchemesAsPrivileged([{ scheme: "late" }])).toThrow("before app is ready");
	protocol.handle("probe", async (request) => {
		asked.push(`${request.method} ${request.url} ${request.headers.get("x-one")} ${await request.text()}`);
		if (request.url.endsWith("/bad")) throw new Error("no");
		if (request.url.endsWith("/moved")) return Response.redirect("https://a.example/");
		return new Response("a page", { status: 201, headers: { "content-type": "text/html" } });
	});
	expect([protocol.isProtocolHandled("probe"), protocol.isProtocolHandled("https"), protocol.isProtocolHandled("other")]).toEqual([true, true, false]);
	expect(() => protocol.handle("probe", () => new Response(""))).toThrow("Failed to register");
	expect(session.defaultSession.protocol === protocol).toBe(true);
	const { w } = open(), { w: other } = open({ webPreferences: { partition: "persist:elsewhere" } });
	w.loadURL("probe://host/page").catch(() => {});
	expect(w.webContents.view!.url).toBe("probe://host/page");
	expect(() => other.loadURL("probe://host/page")).toThrow("before the window is made");
	const { error } = console, failures: string[] = [];
	console.error = (text: string, e: Error) => void failures.push(`${text} ${e.message}`);
	for (const [n, path] of [[1, "page"], [2, "bad"], [3, "moved"]]) system({ type: "webview.scheme", id: w.webContents.id, token: n, url: `probe://host/${path}`, method: "POST", headers: { "X-One": "two" }, body: btoa("hi") });
	system({ type: "webview.scheme", id: other.webContents.id, token: 4, url: "probe://host/page", method: "GET", headers: {}, body: "" });
	await settle();
	console.error = error;
	expect(asked).toEqual(["POST probe://host/page two hi", "POST probe://host/bad two hi", "POST probe://host/moved two hi"]);
	expect(failures).toEqual(["The handler for probe://host/bad failed: no", "The handler for probe://host/moved failed: A redirect from a handler of protocol.handle isn't supported by Dominion"]);
	const { net } = await import("../net.ts");
	const answer = await net.fetch("probe://host/net");
	expect([answer.status, await answer.text()]).toEqual([201, "a page"]);
	protocol.unhandle("probe");
	expect(() => protocol.unhandle("probe")).toThrow("Failed to unhandle");
	w.destroy();
	other.destroy();
});

test("a request of a page goes from one named state to the next, and its handler hears that the page left", async () => {
	const asked: Asked = { at: "asked" }, answering: Asked = { at: "answering" }, over = (why: "sent" | "failed" | "left"): Asked => ({ at: "over", why });
	expect([askedAfter(asked, "begin"), askedAfter(answering, "sent"), askedAfter(asked, "fail"), askedAfter(answering, "fail"), askedAfter(asked, "leave"), askedAfter(answering, "leave")])
		.toEqual([answering, over("sent"), over("failed"), over("failed"), over("left"), over("left")]);
	// Nothing is sent before the answer has begun, an answer begins once, and what is over stays as it ended.
	expect([askedAfter(asked, "sent") === asked, askedAfter(answering, "begin") === answering]).toEqual([true, true]);
	for (const end of [over("sent"), over("failed"), over("left")]) for (const event of ["begin", "sent", "fail", "leave"] as const) expect(askedAfter(end, event)).toBe(end);

	const seen: string[] = [], signals: AbortSignal[] = [];
	const answer: ((r: Response) => void)[] = [];
	protocol.handle("slow", (request) => {
		signals.push(request.signal);
		if (request.url.endsWith("/never")) return new Promise<Response>((resolve) => void answer.push(resolve));
		// One part, and then nothing more.
		return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode("part")), cancel: () => void seen.push("stream cancelled") }), { headers: { "content-type": "text/plain" } });
	});
	const { w } = open(), { w: stays } = open();
	const ask = (id: number, token: number, path: string) => system({ type: "webview.scheme", id, token, url: `slow://host/${path}`, method: "GET", headers: {}, body: "" });
	ask(w.webContents.id, 21, "never");
	ask(w.webContents.id, 22, "stream");
	ask(stays.webContents.id, 23, "never");
	await settle();
	expect(signals.map((s) => s.aborted)).toEqual([false, false, false]);
	w.destroy();
	await settle();
	// Only the requests of the page that left are told.
	expect([signals.map((s) => s.aborted), seen]).toEqual([[true, true, false], ["stream cancelled"]]);
	// An answer that comes too late is dropped without a word.
	const { error } = console, failures: unknown[] = [];
	console.error = (...args: unknown[]) => void failures.push(args);
	answer[0]!(new Response(new ReadableStream({ cancel: () => void seen.push("late answer cancelled") })));
	await settle();
	console.error = error;
	expect([seen, failures]).toEqual([["stream cancelled", "late answer cancelled"], []]);
	stays.destroy();
	await settle();
	expect(signals[2]!.aborted).toBe(true);
	protocol.unhandle("slow");
});

const answers = (): string[] => JSON.parse(JSON.stringify(core("fake.webviewAnswers")));

test("will-navigate can keep a page from leaving, but not the app", async () => {
	const { w, page } = open();
	const c = w.webContents, seen: string[] = [];
	const go = (token: number, url: string) => { system({ type: "webview.navigate", id: c.id, token, url, main: true }); return settle(); };
	c.on("will-navigate", (e: any, url: string) => { seen.push(url, e.url); if (url.includes("evil")) e.preventDefault(); if (url.includes("broken")) throw new Error("listener"); });
	w.loadURL("https://a.example/evil").catch(() => {});
	answers();
	// The page before runs until the new one is there.
	await go(6, "https://evil.example/first");
	expect([seen.splice(0).length, answers()]).toEqual([2, ["allow 6 0"]]);
	await go(1, "https://a.example/evil");
	await page.load("https://a.example/evil");
	expect(seen).toEqual([]);
	await go(2, "https://evil.example/");
	await go(3, "https://b.example/");
	// A place in the same page.
	await go(4, "https://a.example/evil#there");
	expect(seen).toEqual(["https://evil.example/", "https://evil.example/", "https://b.example/", "https://b.example/"]);
	expect(answers().filter((a) => a.startsWith("allow"))).toEqual(["allow 1 1", "allow 2 0", "allow 3 1", "allow 4 1"]);
	w.destroy();
	await go(5, "https://b.example/");
	expect(answers()).toContain("allow 5 0");
});

test("the permission handler decides about camera and microphone, else WebKit asks", async () => {
	const { w, page } = open();
	const c = w.webContents, s = session.defaultSession, asked: unknown[] = [];
	await page.load("https://a.example/room");
	const ask = async (token: number, origin = "https://a.example", main = true) => {
		answers();
		system({ type: "webview.grant", id: c.id, token, origin, main, names: ["camera", "microphone"] });
		await settle();
		return answers();
	};
	expect(await ask(1)).toEqual(["allow 1 2"]);
	expect(await ask(2, "views://main")).toEqual(["allow 2 1"]);
	let done: (ok: boolean) => void = () => {};
	s.setPermissionRequestHandler((contents, permission, callback, details) => { asked.push(contents === c, permission, details); done = callback; });
	// It waits.
	expect(await ask(3)).toEqual([]);
	done(true);
	await settle();
	expect(answers()).toEqual(["allow 3 1"]);
	expect(asked).toEqual([true, "media", { isMainFrame: true, requestingUrl: "https://a.example/room", securityOrigin: "https://a.example/", mediaTypes: ["video", "audio"] }]);
	s.setPermissionRequestHandler((_contents, _permission, callback) => callback("yes" as any));
	expect(await ask(4, "https://ad.example", false)).toEqual(["allow 4 0"]);
	s.setPermissionRequestHandler(null);
	expect(await ask(5)).toEqual(["allow 5 2"]);
	expect(() => s.setPermissionRequestHandler(1 as any)).toThrow("function or null");
	w.destroy();
});

for (const contextIsolation of [true, false]) test(`the main process hears the console, contextIsolation ${contextIsolation}`, async () => {
	const { w, page } = open({ webPreferences: { contextIsolation, preload: preload("console.warn('from preload')") } });
	const c = w.webContents, seen: unknown[] = [];
	c.on("console-message", (e: any, level: number, message: string) => seen.push([e.level, level, message]));
	await page.load("https://a.example/");
	page.run("console.log('a', 1, { toString() { throw 1; } }); console.error('b')");
	await settle();
	expect(seen).toEqual([["warning", 2, "from preload"], ["info", 1, "a 1 [object]"], ["error", 3, "b"]]);
	expect(page.printed[0]).toHaveLength(contextIsolation ? 2 : 3);
	w.destroy();
});

/** As the user makes it. */
const trusted = (name: string): Event => Object.defineProperty(new Event(name, { cancelable: true }), "isTrusted", { value: true });

for (const contextIsolation of [true, false]) test(`a page's address changes within its site, contextIsolation ${contextIsolation}`, async () => {
	const { w, page } = open({ webPreferences: { contextIsolation, preload: preload("window.later = () => require('electron').ipcRenderer.send('from')") } });
	const c = w.webContents, seen: unknown[] = [], senders: any[] = [];
	const says = (detail: string) => {
		system({ type: "webview.message", id: c.id, bridge: "event", text: JSON.stringify({ id: "webviewEvent", type: "message", payload: { id: c.id, eventName: "did-navigate-in-page", detail } }) });
		return settle();
	};
	c.on("did-navigate-in-page", (_e: unknown, url: string) => seen.push(url));
	ipcMain.on("from", (e: any) => senders.push(e.senderFrame));
	await page.load("https://a.example/one");
	page.url = "https://a.example/two";
	await says("https://bank.example/");
	expect([seen, c.getURL()]).toEqual([["https://a.example/two"], "https://a.example/two"]);
	// As when news of the page before comes late.
	page.url = "https://b.example/";
	await says("https://b.example/");
	expect([seen.length, c.getURL()]).toEqual([1, "https://a.example/two"]);
	(contextIsolation ? page.hidden : page.window).later();
	await settle();
	expect([senders[0].url, senders[0].origin, WebContents.fromFrame(senders[0]) === c]).toEqual(["https://b.example/", "https://b.example", true]);
	ipcMain.removeAllListeners("from");
	w.destroy();
});

test("the main process hears that the user came to the page", async () => {
	const { w, page } = open(), seen: string[] = [];
	for (const name of ["focus", "blur"]) w.webContents.on(name, () => seen.push(name));
	await page.load("https://a.example/");
	for (const name of ["focus", "blur"]) page.hidden.dispatchEvent(trusted(name));
	await settle();
	expect(seen).toEqual(["focus", "blur"]);
	// The next page says for itself whether it has the keyboard, so the one that goes gives it up.
	page.hidden.dispatchEvent(trusted("focus"));
	await settle();
	await page.load("https://a.example/next");
	expect([seen, w.webContents.isFocused()]).toEqual([["focus", "blur", "focus", "blur"], false]);
	w.destroy();
});

test("the main process hears where the user asks for a menu", async () => {
	const { w, page } = open();
	const c = w.webContents, seen: any[] = [];
	c.on("context-menu", (_e: unknown, params: unknown) => seen.push(params));
	await page.load("https://a.example/");
	page.hidden.dispatchEvent(Object.assign(trusted("contextmenu"), { clientX: 3.4, clientY: 4, composedPath: () => [page.document] }));
	await settle();
	expect([seen.length, seen[0].x, seen[0].y, seen[0].mediaType, seen[0].isEditable, seen[0].frame === c.mainFrame]).toEqual([1, 3, 4, "none", false, true]);
	w.destroy();
});

test("the preload scripts of these tests are deleted", async () => {
	await remove(folder, { recursive: true });
	expect(existsSync(folder)).toBe(false);
});
