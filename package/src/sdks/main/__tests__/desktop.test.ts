// The SDK's menus, trays, images, dialogs, clipboard and the rest on the real core, with the fake system.
// The menu, tray and image tests follow Electrobun's fixtures (https://github.com/blackboardsh/electrobun), MIT License.
// See package/NOTICE.md.
import { call as raw } from "dominion:core";
import { makeTempDir, remove, writeFile } from "cottontail:fs";
import * as ApplicationMenu from "../core/ApplicationMenu.ts";
import * as ContextMenu from "../core/ContextMenu.ts";
import * as Dock from "../core/Dock.ts";
import { NativeImage, nativeImageId } from "../core/NativeImage.ts";
import { Tray, trayStep, type TrayEvent, type TrayLife } from "../core/Tray.ts";
import * as Utils from "../core/Utils.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { desktopRequest, GlobalShortcut, onAppActive, onMenuEvent, onNotificationClose, Power, Secrets, SystemAppearance, trayControls } from "../proc/desktopNative.ts";
import { createMenuActionScope, retainedMenuDataCount } from "../proc/menuActions.ts";
import { windowRequest } from "../proc/windowNative.ts";
import { expect, test } from "./expect.ts";

const system = (event: object) => raw("fake.event", event);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** What the next menu item with data will be called, as its click will say it. */
function nextAction(action: string): string {
	const scope = createMenuActionScope();
	const id = Number(/menuData_(\d+)/.exec(scope.serialize("x", 1))![1]);
	scope.dispose();
	return `|EB|menuData_${id + 1}|${action}`;
}
/** More items than core allows. */
const tooDeep = () => {
	let menu: any[] = [{ label: "x", data: "unused" }];
	for (let i = 0; i < 100; i++) menu = [{ label: "x", submenu: menu }];
	return menu;
};

test("the Dock menu keeps its data until it is replaced, and a refused one changes nothing", async () => {
	expect(Dock.isSupported()).toBe(true);
	const seen: unknown[] = [];
	const stop = Dock.on("dock-menu-clicked", ({ data }) => seen.push(data));
	const document = { name: "notes" };
	const action = nextAction("open");
	expect(Dock.setMenu([
		{ label: "Recent", data: "unused parent", submenu: [{ label: "Notes", action: "open", data: document }] },
		{ role: "quit", data: "unused role" },
	])).toBe(true);
	expect(retainedMenuDataCount()).toBe(1);
	system({ type: "dock-menu-clicked", id: 0, action });
	system({ type: "dock-menu-clicked", id: 0, action });
	await settle();
	expect(seen).toEqual([{ action: "open", data: document }, { action: "open", data: document }]);
	expect((seen[0] as { data: unknown }).data).toBe(document);

	expect(Dock.setMenu(tooDeep())).toBe(false);
	expect(retainedMenuDataCount()).toBe(1);
	for (let i = 0; i < 200; i++) expect(Dock.setMenu([{ label: "Current", action: "select", data: i }])).toBe(true);
	expect(retainedMenuDataCount()).toBe(1);
	system({ type: "dock-menu-clicked", id: 0, action });
	await settle();
	expect(seen).toHaveLength(2);
	stop();
	stop();
	expect(Dock.setMenu(null)).toBe(true);
	expect(retainedMenuDataCount()).toBe(0);
});

test("the Dock's badge and progress reach core, and wrong progress doesn't", () => {
	expect(Dock.setBadge("3")).toBe(true);
	expect(Dock.setBadge("")).toBe(true);
	for (const value of [0, 0.5, 1, null]) expect(Dock.setProgress(value)).toBe(true);
	for (const value of [NaN, Infinity, -Infinity, -0.01, 1.01]) expect(() => Dock.setProgress(value)).toThrow(RangeError);
	const visible = Utils.isDockIconVisible();
	Utils.setDockIconVisible(!visible);
	expect(Utils.isDockIconVisible()).toBe(!visible);
	Utils.setDockIconVisible(visible);
});

test("the application menu and context menus keep only their newest data", async () => {
	const seen: unknown[] = [];
	ApplicationMenu.on("application-menu-clicked", (event: any) => seen.push(["app", event.data.action, event.data.data]));
	ContextMenu.on("context-menu-clicked", (event: any) => seen.push(["context", event.data.action, event.data.data]));
	for (let generation = 0; generation < 100; generation++) {
		const menu = Array.from({ length: 16 }, (_, index) => ({ label: `Item ${index}`, action: "select", data: { generation, index } }));
		ApplicationMenu.setApplicationMenu(menu);
		ContextMenu.showContextMenu(menu);
		expect(retainedMenuDataCount()).toBe(32);
	}
	const app = nextAction("a|b");
	ApplicationMenu.setApplicationMenu([{ label: "A", action: "a|b", data: 1 }]);
	const context = nextAction("c");
	ContextMenu.showContextMenu([{ label: "C", action: "c", data: 2 }]);
	expect(() => ApplicationMenu.setApplicationMenu(tooDeep())).toThrow();
	system({ type: "application-menu-clicked", id: 0, action: app });
	system({ type: "context-menu-clicked", id: 0, action: context });
	await settle();
	expect(seen).toEqual([["app", "a|b", 1], ["context", "c", 2]]);
	ApplicationMenu.setApplicationMenu([{ label: "Role", role: "quit", data: "unused" }]);
	ContextMenu.showContextMenu([]);
	expect(retainedMenuDataCount()).toBe(0);
});

test("a context menu has icons and a place, and tells when it opens and closes", async () => {
	const seen: unknown[] = [];
	const stop = onMenuEvent((menu, event) => seen.push([menu, event]));
	const image = NativeImage.fromRGBA(new Uint8Array(4), 1, 1);
	const item = { label: "A", sublabel: "B", iconImage: nativeImageId(image), iconTemplate: true, menu: 4, submenu: [] };
	ContextMenu.showContextMenu([item], { menu: 3, window: 1, x: 5, y: 6, positioningItem: 0 });
	system({ type: "menu-state", menu: 3, open: true });
	system({ type: "menu-state", menu: 3, open: false });
	system({ type: "menu-done", menu: 3 });
	await settle();
	expect(seen).toEqual([[3, "will-show"], [3, "will-close"], [3, "done"]]);
	const tray = new Tray({ title: "T" });
	expect(desktopRequest.setTrayPressedImage({ id: tray.id, image: nativeImageId(image) })).toBeUndefined();
	tray.remove();
	image.release();
	// The menu's icon is gone, and core says so.
	expect(() => ContextMenu.showContextMenu([item])).toThrow();
	stop();
	system({ type: "menu-done", menu: 3 });
	await settle();
	expect(seen).toHaveLength(3);
});

test("a tray's menu, clicks and data end with it", async () => {
	const a = new Tray({ title: "A" });
	const b = new Tray();
	expect(a.visible && b.visible && a.id !== b.id).toBe(true);
	expect(Tray.getById(a.id)).toBe(a);
	expect(Tray.getAll()).toHaveLength(2);
	const clicks: unknown[] = [];
	a.on("tray-clicked", (event: any) => clicks.push(event.data));
	const old = nextAction("old");
	a.setMenu([{ type: "normal", label: "Container", data: "unused", submenu: [{ type: "normal", label: "Old", action: "old", data: "old data" }] }]);
	b.setMenu([{ type: "normal", label: "Other", action: "other", data: "other data" }]);
	expect(retainedMenuDataCount()).toBe(2);
	system({ type: "tray-clicked", id: a.id, action: old });
	system({ type: "tray-clicked", id: b.id, action: old });
	await settle();
	expect(clicks).toEqual([{ id: a.id, action: "old", data: "old data" }]);

	const previous = a.menu;
	expect(() => a.setMenu(tooDeep())).toThrow();
	expect(a.updateMenu(tooDeep())).toBe("invalid_argument");
	expect(a.updateMenu(null as any)).toBe("invalid_argument");
	expect(a.menu).toBe(previous);
	expect(retainedMenuDataCount()).toBe(2);
	expect(a.updateMenu([{ type: "normal", label: "Live", action: "now", data: "live" }])).toBe("ok");
	system({ type: "tray-clicked", id: a.id, action: old });
	await settle();
	expect(clicks).toHaveLength(1);

	const id = a.id;
	a.remove();
	expect([a.id, a.visible, a.menu]).toEqual([0, false, null]);
	expect(a.updateMenu([])).toBe("invalid_handle");
	expect(electrobunEventEmitter.listenerCount(`tray-clicked-${id}`)).toBe(0);
	expect(retainedMenuDataCount()).toBe(1);
	Tray.removeById(b.id);
	expect(Tray.getAll()).toHaveLength(0);
	expect(retainedMenuDataCount()).toBe(0);
});

test("a removed tray stays removed: showing it makes no new one", () => {
	const tray = new Tray({ title: "gone" });
	const before = Tray.getAll().length;
	tray.remove();
	tray.setVisible(true);
	expect([tray.id, tray.visible, Tray.getAll().length]).toEqual([0, false, before - 1]);
	tray.remove();
	expect(tray.setTooltip("x")).toBe("invalid_handle");
});

test("a tray goes from one named state to the next, and nowhere else", () => {
	const states: TrayLife[] = [{ at: "none" }, { at: "shown", id: 4 }, { at: "hidden", id: 4 }, { at: "removed" }];
	const events: TrayEvent[] = [{ on: "created", id: 9 }, { on: "released" }, { on: "shown" }, { on: "hidden" }, { on: "removed" }];
	const show = (life: TrayLife) => "id" in life ? `${life.at}(${life.id})` : life.at;
	const legal: string[] = [];
	for (const was of states) for (const event of events) {
		const next = trayStep(was, event);
		if (next !== was) legal.push(`${show(was)} ${event.on} -> ${show(next)}`);
	}
	expect(legal).toEqual([
		"none created -> shown(9)",
		"none removed -> removed",
		"shown(4) released -> none",
		"shown(4) hidden -> hidden(4)",
		"shown(4) removed -> removed",
		"hidden(4) released -> none",
		"hidden(4) shown -> shown(4)",
		"hidden(4) removed -> removed",
	]);
});

test("a tray that could not be made gets its menu and handlers on a later try", async () => {
	const tray = new Tray({ width: 99999 });
	expect([tray.id, tray.visible]).toEqual([0, false]);
	const clicks: unknown[] = [];
	tray.on("tray-clicked", (event: any) => clicks.push(event.data.data));
	tray.setTitle("later");
	tray.setMenu([{ type: "normal", label: "Open", action: "open", data: "new" }]);
	tray.setVisible(true);
	expect(tray.visible).toBe(false);
	expect(retainedMenuDataCount()).toBe(0);
	tray.width = 16;
	const action = nextAction("open");
	tray.setVisible(true);
	expect(Tray.getById(tray.id)).toBe(tray);
	system({ type: "tray-clicked", id: tray.id, action });
	await settle();
	tray.setVisible(false);
	expect(tray.getVisibleBounds()).toEqual({ status: "unavailable" });
	tray.setVisible(true);
	expect(tray.visible).toBe(true);
	system({ type: "tray-clicked", id: tray.id, action });
	await settle();
	expect(clicks).toEqual(["new", "new"]);
	tray.remove();
});

test("tray options and detailed clicks", async () => {
	const tray = new Tray();
	expect(tray.setTooltip("Ω")).toBe("ok");
	expect(tray.setMenuTrigger("manual")).toBe("ok");
	tray.setImage("/tmp/a.png");
	expect(tray.image).toBe("/tmp/a.png");
	expect(tray.resolveImagePath("views://x/a.png").endsWith("/app/views/x/a.png")).toBe(true);
	expect(tray.getBounds()).toEqual({ x: 0, y: 0, width: 0, height: 0 });
	const clicks: unknown[] = [];
	expect(tray.setClickHandler((click) => clicks.push(click))).toBe("ok");
	system({ type: "tray-press", id: tray.id, button: 2, modifiers: 8 });
	await settle();
	expect(clicks).toEqual([{ id: tray.id, button: "right", modifiers: 8 }]);
	expect(tray.setClickHandler(null)).toBe("ok");
	system({ type: "tray-press", id: tray.id, button: 2, modifiers: 8 });
	await settle();
	expect(clicks).toHaveLength(1);
	const { id } = tray;
	tray.remove();
	expect(trayControls.setTooltip(id, "gone")).toBe("invalid_handle");
});

test("native images check their input, change size and end with release", async () => {
	const rgba = Uint8Array.of(255, 0, 0, 255, 0, 0, 255, 255);
	const invalid = "invalid_argument";
	expect(() => NativeImage.fromRGBA(rgba, 0, 2)).toThrow(invalid);
	expect(() => NativeImage.fromRGBA(rgba, 2, 1, 16001)).toThrow(invalid);
	expect(() => NativeImage.fromRGBA(rgba, 2.5, 1)).toThrow(invalid);
	expect(() => NativeImage.fromRGBA(rgba, 1, 1)).toThrow(invalid);
	expect(() => NativeImage.decode(rgba, { maxEdge: 8193 })).toThrow(invalid);
	expect(() => NativeImage.decode(new Uint8Array())).toThrow(invalid);
	expect(() => NativeImage.decode(rgba)).toThrow(invalid);

	const image = NativeImage.fromRGBA(rgba, 2, 1, 2000);
	expect(image.info()).toEqual({ width: 2, height: 1, scale: 2000 });
	expect(JSON.stringify(image)).toBe("{}");
	expect(() => image.withScale(0)).toThrow(invalid);
	expect(() => image.crop(-1, 0, 1, 1)).toThrow(invalid);
	expect(() => image.crop(2, 0, 1, 1)).toThrow(invalid);
	expect(() => image.resize(8192, 8192)).toThrow(invalid);
	expect(() => image.copy("png", 1)).toThrow(invalid);
	expect(() => image.copy("jpeg", 101)).toThrow(invalid);
	expect(image.copy("rgba")).toEqual(rgba);
	// The fake system has no codecs.
	expect(() => image.copy("png")).toThrow("unavailable");
	expect(() => image.writeClipboard()).toThrow("unavailable");

	const big = image.resize(8, 6);
	expect(big.info()).toEqual({ width: 8, height: 6, scale: 2000 });
	const right = image.crop(1, 0, 1, 1);
	expect(right.copy("rgba")).toEqual(Uint8Array.of(0, 0, 255, 255));
	const plain = image.withScale(1000);
	expect(plain.info()).toEqual({ width: 1, height: 1, scale: 1000 });

	const tray = new Tray({ image: "/original.png" });
	tray.setNativeImage(image);
	expect(tray.image).toBe("");
	for (const each of [big, right, plain, image, image]) each.release();
	expect(() => image.info()).toThrow("invalid_handle");
	expect(() => tray.setNativeImage(image)).toThrow("invalid_handle");
	tray.remove();

	const folder = await makeTempDir("dominion-image-");
	try {
		await writeFile(`${folder}/絵.png`, rgba);
		expect(() => NativeImage.fromFile(`${folder}/絵.png`)).toThrow(invalid);
		expect(() => NativeImage.fromFile(`${folder}/missing.png`)).toThrow("failed");
		expect(() => NativeImage.fromFile(folder)).toThrow(invalid);
		expect(() => NativeImage.fromFile("relative.png")).toThrow(invalid);
	} finally {
		await remove(folder, { recursive: true });
	}
});

test("the clipboard gives back what was written", () => {
	const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
	Utils.clipboardWriteText("絵");
	expect(Utils.clipboardReadText()).toBe("絵");
	expect(Utils.clipboardReadImage()).toBeNull();
	Utils.clipboardWriteImage(png);
	expect(Utils.clipboardReadImage()).toEqual(png);
	expect(Utils.clipboardReadText()).toBeNull();
	expect(Utils.clipboardWrite({ text: "t", html: "<b>t</b>", files: ["/a,b"] })).toBe("ok");
	expect(Utils.clipboardAvailableFormats()).toEqual(["text", "files", "html"]);
	expect(Utils.clipboardRead("html")).toEqual({ status: "ok", value: "<b>t</b>" });
	expect(Utils.clipboardRead("files")).toEqual({ status: "ok", value: ["/a,b"] });
	expect(Utils.clipboardRead("png")).toEqual({ status: "unavailable" });
	expect(Utils.clipboardWrite({ text: "t", png: png.slice(0, 20) })).toBe("invalid_argument");
	expect(Utils.clipboardReadText()).toBe("t");
	Utils.clipboardClear();
	expect(Utils.clipboardAvailableFormats()).toEqual([]);
});

test("save as answers the chosen path, and ends with its window", async () => {
	const window = () => windowRequest.createWindow({
		title: "t", frame: { x: 0, y: 0, width: 100, height: 100 }, styleMask: { Titled: true, Closable: true },
		titleBarStyle: "default", transparent: false, hidden: true,
	});
	const first = window(), second = window();
	const save = Utils.saveAs({ windowId: first, filename: "a.txt", buttonLabel: "Keep", panelMessage: "Where?", showsHiddenFiles: true, canCreateDirectories: false });
	expect(await Utils.saveAs({ windowId: first })).toEqual({ status: "would_block" });
	// 0x5341000000000001 is core's first token.
	system({ type: "save-panel", token: "5999076178634211329", status: 0, path: "/tmp/é.txt" });
	expect(await save).toEqual({ status: "ok", path: "/tmp/é.txt" });
	const open = Utils.saveAs({ windowId: second });
	windowRequest.closeWindow({ winId: second });
	expect(await open).toEqual({ status: "invalid_handle" });
	const controller = new AbortController();
	const aborted = Utils.saveAs({ windowId: first, signal: controller.signal });
	controller.abort();
	expect(await aborted).toEqual({ status: "cancelled" });
	windowRequest.closeWindow({ winId: first });
	expect(await Utils.saveAs({ windowId: 0 })).toEqual({ status: "invalid_argument" });
});

test("Utils opens files, links and dialogs", async () => {
	expect(Utils.moveToTrash("/a")).toBe(true);
	expect(Utils.showItemInFolder("/a")).toBeUndefined();
	expect(Utils.openExternal("https://example.com")).toBe(true);
	expect(Utils.openPath("/a")).toBe(true);
	expect(await Utils.openFileDialog()).toEqual([]);
	expect(await Utils.showMessageBox({ title: "T", buttons: ["Yes", "No"] })).toEqual({ response: 0 });
	expect(desktopRequest.messageBoxWithCheckbox({
		type: "info", title: "T", message: "M", detail: "D", buttons: ["Yes", "No"], defaultId: 1, cancelId: 0, checkboxLabel: "Always", checkboxChecked: true,
	})).toEqual({ response: 0, checked: false });
	expect(Utils.screenCapture.hasAccess()).toBe(false);
	const id = windowRequest.createWindow({
		title: "t", frame: { x: 0, y: 0, width: 9, height: 9 }, styleMask: { Titled: true }, titleBarStyle: "default", transparent: false, hidden: true,
	});
	expect(Utils.listWindowIds()!.includes(id)).toBe(true);
	windowRequest.closeWindow({ winId: id });
});

test("the app knows the locale, the network and whether it is active", async () => {
	expect(desktopRequest.systemLocale()).toEqual({ languages: ["en-US"], locale: "en_US", country: "US" });
	expect(desktopRequest.networkOnline()).toBe(true);
	desktopRequest.hideApp();
	expect(desktopRequest.appState()).toEqual({ active: false, hidden: true });
	desktopRequest.showApp();
	desktopRequest.activateApp({ steal: true });
	expect(desktopRequest.appState()).toEqual({ active: true, hidden: false });
	expect(desktopRequest.accessibilityDisplay()).toEqual({ reducedTransparency: false, differentiateWithoutColor: false, invertedColors: false });
	const seen: boolean[] = [];
	const stop = onAppActive((active) => seen.push(active));
	system({ type: "app-active", active: false });
	await settle();
	stop();
	system({ type: "app-active", active: true });
	await settle();
	expect(seen).toEqual([false]);
});

test("screenCapture asks for access and opens the settings", () => {
	expect(Utils.screenCapture.requestAccess()).toBe(false);
	expect(Utils.screenCapture.openSettings()).toBeUndefined();
});

test("emitEvent reaches the listeners of the name, or only those of one id", () => {
	const heard: string[] = [];
	const all = () => heard.push("all"), one = () => heard.push("one");
	electrobunEventEmitter.on("tray-clicked", all);
	electrobunEventEmitter.on("tray-clicked-912", one);
	const event = electrobunEventEmitter.events.tray.trayClicked({ id: 912, action: "a" });
	electrobunEventEmitter.emitEvent(event);
	electrobunEventEmitter.emitEvent(event, 912);
	electrobunEventEmitter.emitEvent(event, 913);
	electrobunEventEmitter.off("tray-clicked", all);
	electrobunEventEmitter.off("tray-clicked-912", one);
	electrobunEventEmitter.emitEvent(event);
	expect(heard).toEqual(["all", "one"]);
});

test("Utils reads and changes the login item", () => {
	expect(Utils.getLoginItem()).toEqual({ status: "ok", state: "disabled" });
	expect(Utils.setLoginItem(true)).toEqual({ status: "ok", state: "enabled" });
	expect(Utils.setLoginItem("yes" as any)).toEqual({ status: "invalid_argument", state: null });
	expect(Utils.setLoginItem(false)).toEqual({ status: "ok", state: "disabled" });
});

test("a notification has an id, and its click carries the data", async () => {
	expect(Utils.notificationCapabilities).toMatchObject({ clickEvents: true, foregroundPresentation: true });
	expect(Utils.showNotification({ title: "T", id: "mine" })).toBe("mine");
	const seen: unknown[] = [];
	const stop = Utils.onNotificationClick((click) => seen.push(click));
	const click = { type: "notification-click", metadata: JSON.stringify({ id: "mine", data: [1] }), action: "com.apple.UNNotificationDefaultActionIdentifier" };
	system(click);
	await settle();
	expect(seen).toEqual([{ id: "mine", data: [1], actionIdentifier: "default" }]);
	stop();
	system(click);
	await settle();
	expect(seen).toHaveLength(1);
});

test("a notification can be closed, and its dismissal is told while somebody listens", async () => {
	const seen: unknown[] = [];
	const gone = { type: "notification-click", metadata: JSON.stringify({ id: "mine", data: 1 }), action: "com.apple.UNNotificationDismissActionIdentifier" };
	const stop = onNotificationClose((closed) => seen.push(closed));
	system(gone);
	await settle();
	expect(seen).toEqual([{ id: "mine", data: 1 }]);
	stop();
	system(gone);
	await settle();
	expect(seen.length).toBe(1);
	expect(desktopRequest.closeNotification({ id: "mine" })).toBeUndefined();
});

test("the app beeps, forces its look and asks how long nobody typed", () => {
	expect(desktopRequest.systemBeep()).toBeUndefined();
	expect(desktopRequest.systemIdleTime()).toBe(0);
	for (const source of ["dark", "light", "system"] as const) expect(desktopRequest.setAppAppearance({ source })).toBeUndefined();
	expect(() => desktopRequest.setAppAppearance({ source: "blue" as never })).toThrow();
});

test("Utils knows the user's folders", () => {
	const { home } = Utils.paths;
	expect(home).toBe("/Users/me");
	expect(Utils.paths.downloads).toBe(`${home}/Downloads`);
	expect(Utils.paths.videos).toBe(`${home}/Movies`);
	expect(Utils.paths.appData).toBe(`${home}/Library/Application Support`);
	expect(Utils.paths.logs).toBe(`${home}/Library/Logs`);
	expect(Utils.paths.temp).toBe("/tmp/me");
	expect(Utils.paths.documents).toBe(`${home}/Documents`);
	expect(Utils.paths.music).toBe(`${home}/Music`);
	expect(Utils.paths.cache).toBe(`${home}/Library/Caches`);
	// Tests run outside an app bundle, where the app has no folder of its own.
	expect(Utils.paths.userCache).toBe(Utils.paths.cache);
	expect(Utils.paths.userLogs).toBe(Utils.paths.logs);
	expect(Utils.paths.userData.startsWith(Utils.paths.appData)).toBe(true);
});

test("the installed folder is found by its files, and never outside the identifier", () => {
	const info = { identifier: "com.example.application", channel: "canary", hash: "abc123", name: "Example", displayName: "Example App" };
	const root = (files: string[], more: object = {}) =>
		Utils.resolveInstalledRootNameForPaths({ ...info, ...more }, "macos", "", "/data", (path) => files.includes(path));
	expect(root([])).toBe("canary");
	expect(root(["/data/com.example.application/Example App-canary/self-extraction/abc123.tar"])).toBe("Example App-canary");
	expect(root(["/data/com.example.application/Example/.electrobun-uninstall.json"])).toBe("Example");
	expect(root([], { identifier: ".." })).toBe("");
	expect(root([], { channel: "production" })).toBe("");
});

test("global shortcuts call their handler until they are removed", async () => {
	let hits = 0;
	expect(GlobalShortcut.register("Cmd+Shift+K", () => hits++)).toBe(true);
	expect(GlobalShortcut.register("Cmd+Shift+K", () => hits++)).toBe(false);
	expect(GlobalShortcut.register("Cmd+Nonsense", () => hits++)).toBe(false);
	expect(GlobalShortcut.isRegistered("Cmd+Shift+K")).toBe(true);
	system({ type: "hot-key", id: 1 });
	await settle();
	expect(hits).toBe(1);
	expect(GlobalShortcut.unregister("Cmd+Shift+K")).toBe(true);
	expect(GlobalShortcut.isRegistered("Cmd+Shift+K")).toBe(false);
	system({ type: "hot-key", id: 1 });
	await settle();
	expect(hits).toBe(1);
	GlobalShortcut.unregisterAll();
});

test("Power and SystemAppearance report events only while somebody listens", async () => {
	const power: string[] = [];
	const looks: unknown[] = [];
	const stop = Power.onEvent(({ type }) => power.push(type))!;
	const stopLooks = SystemAppearance.onChange((look) => looks.push(look))!;
	system({ type: "power", event: 1 });
	system({ type: "power", event: 2 });
	await settle();
	expect(power).toEqual(["will-sleep", "did-wake"]);
	stop();
	stopLooks();
	system({ type: "power", event: 1 });
	system({ type: "appearance" });
	await settle();
	expect(power).toHaveLength(2);
	expect(looks).toHaveLength(0);
	const awake = Power.acquireSleepInhibitor("system", "a test");
	if (awake.status !== "ok") throw new Error(awake.status);
	expect(awake.release()).toBe("ok");
	expect(awake.release()).toBe("invalid_handle");
});

test("secrets need an installed app", () => {
	expect(Secrets.get("a")).toEqual({ status: "unavailable" });
	expect(Secrets.set("a", Uint8Array.of(1))).toBe("unavailable");
	expect(Secrets.add("a", Uint8Array.of(1))).toBe("unavailable");
	expect(Secrets.delete("a")).toBe("unavailable");
});

test("a tray icon takes no menu that core refuses", () => {
	const id = desktopRequest.createTray({ title: "", image: "", template: true, width: 16, height: 16 });
	expect(() => desktopRequest.setTrayMenu({ id, menuConfig: "{" })).toThrow();
	desktopRequest.removeTray({ id });
});
