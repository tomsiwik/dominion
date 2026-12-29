// The SDK's windows, displays, launch events and quit on the real core, with the fake system.
import { call as raw } from "dominion:core";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { beforeStop, cancelQuitApproval, quitAfter, quitAfterApproval, relaunch, requestQuitApproval, type Quit, type QuitApproval } from "../proc/quit.ts";
import { launchAPI, rollbackWindow, Screen, windowControls, windowRequest as w } from "../proc/windowNative.ts";
import { removeSocketForWebview, sendMessageToWebviewViaSocket } from "../core/Socket.ts";
import { VIEWS_FOLDER } from "../core/Paths.ts";
import { BuildConfig } from "../core/BuildConfig.ts";
import { expect, test } from "./expect.ts";

const system = (event: object) => raw("fake.event", event);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const frame = { x: 10, y: 20, width: 300, height: 200 };
const make = (more: object = {}) => w.createWindow({ title: "t", frame, styleMask: { Titled: true, Closable: true, Resizable: true }, titleBarStyle: "default", transparent: false, hidden: true, ...more });
const names = ["close", "will-close", "move", "resize", "focus", "blur"];

w.setExitOnLastWindowClosed({ enabled: false });

test("a window keeps what it is told", async () => {
	// The size is the content's when a window is made, and the frame's from then on, as in Electrobun.
	const id = make();
	const p = { winId: id };
	expect(w.getWindowPointer(p)).toBe(id);
	expect(w.getWindowFrame(p)).toEqual({ ...frame, height: 228 });
	expect(w.isWindowVisible(p)).toBe(false);
	w.showWindow({ ...p, activate: false });
	expect(w.isWindowVisible(p)).toBe(true);
	w.hideWindow(p);
	expect(w.isWindowVisible(p)).toBe(false);
	w.setWindowPosition({ ...p, x: 40, y: 50 });
	w.setWindowSize({ ...p, width: 500, height: 400 });
	expect(w.getWindowFrame(p)).toEqual({ x: 40, y: 50, width: 500, height: 400 });
	expect(w.getWindowContentSize(p).width).toBe(500);
	w.setWindowFrame({ ...p, ...frame });
	expect(w.getWindowFrame(p)).toEqual(frame);
	w.centerWindow(p);
	expect(w.getWindowFrame(p)).not.toEqual(frame);
	w.setWindowButtonPosition({ ...p, x: 7, y: 9 });
	expect(w.getWindowButtonPosition(p)).toEqual({ x: 7, y: 9 });
	w.setWindowAlwaysOnTop({ ...p, alwaysOnTop: true });
	expect(w.isWindowAlwaysOnTop(p)).toBe(true);
	w.setWindowVisibleOnAllWorkspaces({ ...p, visibleOnAllWorkspaces: true });
	expect(w.isWindowVisibleOnAllWorkspaces(p)).toBe(true);
	w.setWindowFullScreen({ ...p, fullScreen: true });
	expect(w.isWindowFullScreen(p)).toBe(true);
	w.setWindowFullScreen({ ...p, fullScreen: false });
	w.minimizeWindow(p);
	expect(w.isWindowMinimized(p)).toBe(true);
	w.restoreWindow(p);
	expect(w.isWindowMinimized(p)).toBe(false);
	w.maximizeWindow(p);
	expect(w.isWindowMaximized(p)).toBe(true);
	w.unmaximizeWindow(p);
	expect(w.isWindowMaximized(p)).toBe(false);
	w.setTitle({ ...p, title: "new" });
	w.activateWindow(p);
	w.closeWindow(p);
	await settle();
	expect(w.getWindowPointer(p)).toBeNull();
	expect(w.isWindowVisible(p)).toBe(false);
	expect(w.getWindowFrame(p)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
	w.closeWindow(p);
	expect(() => w.setTitle({ ...p, title: "x" })).toThrow("Can't set window title. Window no longer exists");
});

test("events reach the window's own handlers and the general ones, and will-close can refuse", async () => {
	const seen: string[] = [];
	const id = make();
	const note = (event: any) => void seen.push(`${event.name}:${event.data.id}`);
	const own = () => void seen.push("own");
	for (const n of names) electrobunEventEmitter.on(n, note);
	electrobunEventEmitter.on(`close-${id}`, own);
	system({ type: "windowFocus", id });
	system({ type: "windowBlur", id });
	w.setWindowPosition({ winId: id, x: 1, y: 2 });
	w.setWindowSize({ winId: id, width: 111, height: 112 });
	await settle();
	expect(seen).toEqual([`focus:${id}`, `blur:${id}`, `move:${id}`, `resize:${id}`]);
	seen.length = 0;
	const refuse = (event: any) => { event.response = { allow: false }; };
	electrobunEventEmitter.on(`will-close-${id}`, refuse);
	w.requestWindowClose({ winId: id });
	await settle();
	expect(w.getWindowPointer({ winId: id })).toBe(id);
	electrobunEventEmitter.off(`will-close-${id}`, refuse);
	w.requestWindowClose({ winId: id });
	await settle();
	expect(seen).toEqual([`will-close:${id}`, `will-close:${id}`, "own", `close:${id}`]);
	expect(w.getWindowPointer({ winId: id })).toBeNull();
	seen.length = 0;
	const failed = make();
	rollbackWindow(failed);
	await settle();
	expect(seen).toEqual([]);
	expect(w.getWindowPointer({ winId: failed })).toBeNull();
	for (const n of names) electrobunEventEmitter.off(n, note);
});

test("controls answer with core's status", () => {
	const a = make(), b = make();
	windowControls.setContentLimits(a, { minWidth: 100 });
	expect(() => windowControls.setContentLimits(a, { minWidth: 9, maxWidth: 3 })).toThrow("invalid_argument");
	windowControls.setResizable(a, false);
	windowControls.setParent(b, { id: a }, false);
	expect(() => windowControls.setParent(a, { id: b }, false)).toThrow("invalid_argument");
	windowControls.setParent(b, null, false);
	expect(() => windowControls.setResizable(999, true)).toThrow("invalid_handle");
	rollbackWindow(b);
	rollbackWindow(a);
});

test("displays, their geometry, the pointer and a capture", async () => {
	const all = Screen.getAllDisplays();
	const main = Screen.getPrimaryDisplay();
	expect(main.isPrimary).toBe(true);
	expect(all.some((d) => d.id === main.id)).toBe(true);
	const rect = { x: main.bounds.x + 10, y: main.bounds.y + 10, width: 20, height: 30 };
	expect(Screen.bestDisplay(rect)!.id).toBe(main.id);
	expect(Screen.bestDisplay(rect, [])).toBeNull();
	expect(() => Screen.bestDisplay({ ...rect, width: -1 })).toThrow("invalid_argument");
	const pixels = Screen.logicalToPhysical(main, rect);
	expect(pixels.width).toBe(20 * main.scaleFactor);
	expect(Screen.physicalToLogical(main, pixels)).toEqual(rect);
	expect(typeof Screen.getCursorScreenPoint().x).toBe("number");
	expect(typeof Screen.getMouseButtons()).toBe("bigint");
	expect(Screen.captureRegion({ x: 0.5, y: 0, width: 2, height: 3 })).toHaveLength(24);
	expect(Screen.captureRegion({ x: 0, y: 0, width: 0, height: 3 })).toBeNull();
	expect(Screen.captureRegion({ x: 0, y: 0, width: 1.5, height: 3 })).toBeNull();
	let changes = 0;
	const stop = Screen.onDisplaysChanged(() => { changes++; });
	system({ type: "displayChange" });
	await settle();
	// Core drops a report that changed no display.
	expect(changes).toBe(0);
	stop();
});

test("URLs wait for a listener, and the first process is primary", async () => {
	expect(launchAPI.available).toBe(true);
	system({ type: "launchURL", url: "app://one" });
	await settle();
	const urls: string[] = [];
	electrobunEventEmitter.on("open-url", (event) => urls.push(event.data.url));
	await settle();
	system({ type: "launchURL", url: "app://two" });
	await settle();
	expect(urls).toEqual(["app://one", "app://two"]);
	const options = { identifier: "local.test", channel: "dev" };
	expect(launchAPI.claim(options)).toBe(true);
	expect(() => launchAPI.claim(options)).toThrow("invalid_argument");
	launchAPI.release();
	expect(launchAPI.claim(options)).toBe(true);
	launchAPI.release();
});

test("reopen and a refused quit", async () => {
	const seen: string[] = [];
	electrobunEventEmitter.on("reopen", () => seen.push("reopen"));
	electrobunEventEmitter.on("before-quit", (event) => { seen.push("before-quit"); event.response = { allow: false }; });
	system({ type: "reopen" });
	system({ type: "quitRequested" });
	await settle();
	expect(seen).toEqual(["reopen", "before-quit"]);
	expect(relaunch(["a"])).toBe("cancelled");
	expect(relaunch(["\0"])).toBe("invalid_argument");
});

test("defaults outside an app bundle", () => {
	expect(VIEWS_FOLDER.endsWith("/Resources/app/views")).toBe(true);
	expect(BuildConfig.getSync()).toMatchObject({ channel: "dev", isPackaged: false, defaultRenderer: "native" });
	expect(BuildConfig.getCached()).toBe(BuildConfig.getSync());
	removeSocketForWebview(999);
	expect(sendMessageToWebviewViaSocket(999, { a: 1 })).toBe(false);
});

test("features keep running until a quit is certain", async () => {
	electrobunEventEmitter.removeAllListeners("before-quit");
	let stops = 0;
	beforeStop(() => { stops++; throw new Error("expected in this test: one feature's failure doesn't stop the others"); });
	beforeStop(() => { stops++; });
	// Too long for core, so nothing has stopped yet.
	expect(relaunch(["a".repeat(70000)])).toBe("invalid_argument");
	expect(stops).toBe(0);
	const approval = requestQuitApproval()!;
	expect(requestQuitApproval()).toBeNull();
	cancelQuitApproval(approval);
	expect(() => quitAfterApproval(approval)).toThrow("expired");
	expect(stops).toBe(0);
});

test("a quit goes from one named state to the next, and nowhere else", () => {
	const a = { a: 1 } as unknown as QuitApproval, b = { b: 1 } as unknown as QuitApproval, c = { c: 1 } as unknown as QuitApproval;
	const running: Quit = { at: "running" }, asking: Quit = { at: "asking", approval: a, over: null }, inner: Quit = { at: "asking", approval: b, over: a };
	const approved: Quit = { at: "approved", approval: a }, stopping: Quit = { at: "stopping", how: "quit" };
	expect(quitAfter(running, { type: "ask", approval: a })).toEqual(asking);
	// A handler may ask while it is asked, once.
	expect(quitAfter(asking, { type: "ask", approval: b })).toEqual(inner);
	expect(quitAfter(inner, { type: "ask", approval: c })).toBe(inner);
	expect(quitAfter(asking, { type: "answer", approval: a, allow: true })).toEqual(approved);
	expect(quitAfter(asking, { type: "answer", approval: a, allow: false })).toEqual(running);
	// The handler's own round: a no gives the turn back, a yes wins over the round it interrupted.
	expect(quitAfter(inner, { type: "answer", approval: b, allow: false })).toEqual(asking);
	expect(quitAfter(inner, { type: "answer", approval: b, allow: true })).toEqual({ at: "approved", approval: b });
	expect(quitAfter({ at: "approved", approval: b }, { type: "answer", approval: a, allow: true })).toEqual({ at: "approved", approval: b });
	expect(quitAfter(approved, { type: "cancel", approval: a })).toEqual(running);
	expect(quitAfter(approved, { type: "stop", approval: a, how: "relaunch" })).toEqual({ at: "stopping", how: "relaunch" });
	expect(quitAfter(stopping, { type: "failed" })).toEqual(running);
	// What doesn't belong changes nothing.
	for (const state of [running, asking, inner, approved, stopping]) {
		for (const event of [{ type: "answer", approval: c, allow: true }, { type: "cancel", approval: c }, { type: "stop", approval: c, how: "quit" }] as const) expect(quitAfter(state, event)).toBe(state);
	}
	for (const state of [approved, stopping]) expect(quitAfter(state, { type: "ask", approval: c })).toBe(state);
	for (const state of [running, asking, inner, approved]) expect(quitAfter(state, { type: "failed" })).toBe(state);
	for (const state of [running, asking, stopping]) expect(quitAfter(state, { type: "stop", approval: a, how: "quit" })).toBe(state);
});

test("a before-quit handler that says no can quit itself", () => {
	const got: (QuitApproval | null)[] = [];
	let asked = 0;
	const handler = (event: any): void => {
		// The second time it is its own question, as with Electron's app once its windows are closed.
		if (asked++) return;
		event.response = { allow: false };
		got.push(requestQuitApproval());
		// A third question in the same turn gets no round.
		got.push(requestQuitApproval());
	};
	electrobunEventEmitter.on("before-quit", handler);
	const outer = requestQuitApproval();
	electrobunEventEmitter.off("before-quit", handler);
	expect([outer, got[0] !== null, got[1], asked]).toEqual([null, true, null, 2]);
	cancelQuitApproval(got[0]!);
	const again = requestQuitApproval()!;
	expect(again !== null).toBe(true);
	cancelQuitApproval(again);
});
