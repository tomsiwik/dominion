// Electron's system modules on the real core, with the fake system: nothing here reaches the Mac's own
// clipboard, keychain, shortcuts, notifications or Trash.
import { call as raw } from "dominion:core";
import { existsSync, makeTempDir, remove, writeFileSync } from "cottontail:fs";
import { expect, test as plainTest } from "../sdks/main/__tests__/expect.ts";
import { Tray as NativeTray } from "../sdks/main/core/Tray.ts";
import { windowRequest } from "../sdks/main/proc/windowNative.ts";
import { accelerator } from "./accelerator.ts";
import { clipboard, ClipboardItem } from "./clipboard.ts";
import { desktopCapturer } from "./desktopCapturer.ts";
import { dialog } from "./dialog.ts";
import { globalShortcut } from "./globalShortcut.ts";
import { host } from "./host.ts";
import { Menu, MenuItem, popupAfter, setDockMenu, type Popup } from "./menu.ts";
import { nativeImage, NativeImage } from "./nativeImage.ts";
import { nativeTheme } from "./nativeTheme.ts";
import { net, sendingAfter, type Sending } from "./net.ts";
import { Notification } from "./notification.ts";
import { powerMonitor } from "./powerMonitor.ts";
import { powerSaveBlocker } from "./powerSaveBlocker.ts";
import { createSafeStorage, safeStorage } from "./safeStorage.ts";
import { screen } from "./screen.ts";
import { shell } from "./shell.ts";
import { systemPreferences } from "./systemPreferences.ts";
import { shownAfter, Tray, type Shown } from "./tray.ts";
import { flowAfter, Output, splitter, utilityProcess, type Flow } from "./utilityProcess.ts";

const system = (event: object) => raw("fake.event", event);
const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const no = "isn't supported by Dominion";
async function fails(run: Promise<unknown>, text: string): Promise<void> {
	let message = "no error";
	try { await run; } catch (error) { message = String((error as Error)?.message ?? error); }
	expect(message).toContain(text);
}
/** Runs with other answers from the app and its windows. */
async function hosted(change: Partial<typeof host>, run: () => unknown): Promise<void> {
	const before = { ...host };
	Object.assign(host, change);
	try { await run(); } finally { Object.assign(host, before); }
}
/** Every test has an app without windows, whatever app.ts and window.ts have put into host. */
const test = (name: string, run: () => unknown) => plainTest(name, () => hosted({
	appName: () => "Dominion", isReady: () => true, quit: () => {}, focusedWindow: () => undefined, windowOf: () => undefined, protocolFetch: () => undefined,
}, run));
const command = (item: MenuItem) => String(item.commandId);

// ---------------------------------------------------------------- menus

test("accelerators get one spelling, and wrong ones none", () => {
	expect(["CmdOrCtrl+K", "shift+cmd+k", "Cmd++", "Cmd+Plus", "Ctrl+Alt+Delete", "F5", "Cmd+num1", "Option+Esc"].map((a) => accelerator(a)))
		.toEqual(["Command+k", "Command+Shift+k", "Command+plus", "Command+plus", "Control+Alt+delete", "None+f5", "Command+1", "Alt+escape"]);
	expect(["", "Cmd", "Cmd+", "Cmd+K+J", "Cmd+Nope", "Hyper+K"].map((a) => accelerator(a))).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
});

test("a template becomes items, with roles, ids and one checked radio item", () => {
	const menu = Menu.buildFromTemplate([
		{ type: "separator" },
		{ label: "One", id: "one", accelerator: "Cmd+1", toolTip: "First" },
		{ type: "separator" }, { type: "separator" },
		{ label: "a", type: "radio" }, { label: "b", type: "radio" },
		{ role: "copy" }, { role: "quit" },
		{ label: "More", submenu: [{ label: "Deep", id: "deep" }] },
		{ type: "separator" },
	]);
	expect(menu.items.map((i) => i.type)).toEqual(["normal", "separator", "radio", "radio", "normal", "normal", "submenu"]);
	expect(menu.items.map((i) => i.checked)).toEqual([false, false, true, false, false, false, false]);
	expect(menu.getMenuItemById("deep")?.label).toBe("Deep");
	expect(menu.getMenuItemById("none")).toBeNull();
	const [one, , , , copy, quit, more] = menu.config([]) as any[];
	expect(one).toEqual({ label: "One", enabled: true, hidden: false, checked: false, tooltip: "First", action: command(menu.items[0]!), accelerator: "Command+1" });
	expect([copy.role, copy.accelerator, quit.role, quit.label]).toEqual(["copy", "Command+c", undefined, "Quit Dominion"]);
	expect([more.submenu.length, more.action]).toEqual([1, undefined]);
	menu.items[3]!.checked = true;
	expect(menu.items.slice(2, 4).map((i) => i.checked)).toEqual([false, true]);
});

test("items go where before, after and the groups say", () => {
	const labels = (t: any[]) => Menu.buildFromTemplate(t).items.map((i) => (i.type === "separator" ? "-" : i.id));
	const item = (id: string, more = {}) => ({ id, label: id, ...more });
	expect(labels([item("1"), item("2"), item("3", { before: ["1"] })])).toEqual(["3", "1", "2"]);
	expect(labels([item("1"), item("2"), item("3", { after: ["1"] })])).toEqual(["1", "3", "2"]);
	expect(labels([item("1"), { type: "separator" }, item("2"), item("3", { beforeGroupContaining: ["2"] })])).toEqual(["1", "-", "3", "2"]);
	expect(labels([item("1"), { type: "separator" }, item("2"), item("3", { afterGroupContaining: ["1"] })])).toEqual(["1", "3", "-", "2"]);
});

test("wrong templates and items are refused", () => {
	expect(() => Menu.buildFromTemplate("x" as any)).toThrow(TypeError);
	expect(() => Menu.buildFromTemplate([{ enabled: true }])).toThrow(TypeError);
	expect(() => new MenuItem({ role: "nonsense" as any })).toThrow("Unknown menu role");
	expect(() => new MenuItem({ label: "x", type: "submenu" })).toThrow("Invalid submenu");
	expect(() => new Menu().insert(1, new MenuItem({ label: "x" }))).toThrow(RangeError);
	for (const o of [{ accessibilityLabel: "x" }, { badge: {} }, { type: "header" }, { type: "palette", submenu: [] }]) expect(() => new MenuItem({ label: "x", ...o } as any)).toThrow(no);
});

test("clicks in the application, context and Dock menus reach their items", async () => {
	const seen: string[] = [];
	const make = (name: string) => Menu.buildFromTemplate([{ label: "Top", submenu: [{ label: name, click: (item) => seen.push(item.label) }] }]);
	const app = make("app"), context = make("context"), dock = make("dock");
	const action = (m: Menu) => command(m.items[0]!.submenu!.items[0]!);
	Menu.setApplicationMenu(app);
	expect(Menu.getApplicationMenu() === app).toBe(true);
	setDockMenu(dock);
	await hosted({ windowOf: () => 1 }, () => context.popup());
	expect(() => context.popup()).toThrow("without a BrowserWindow");
	system({ type: "application-menu-clicked", id: 0, action: action(app) });
	system({ type: "context-menu-clicked", id: 0, action: action(context) });
	system({ type: "dock-menu-clicked", id: 0, action: action(dock) });
	system({ type: "application-menu-clicked", id: 0, action: "999999" });
	await settle();
	expect(seen.sort()).toEqual(["app", "context", "dock"]);
	setDockMenu(null);
	Menu.setApplicationMenu(null);
	expect(Menu.getApplicationMenu()).toBeNull();
	expect(() => (app as any).closePopup()).toThrow(no);
});

test("menus tell when they open and close, and a popup calls back once", async () => {
	const seen: string[] = [];
	const menu = Menu.buildFromTemplate([{ label: "A", sublabel: "small", icon: dot(true) as any, submenu: [{ label: "B" }] }]), inner = menu.items[0]!.submenu!;
	for (const name of ["menu-will-show", "menu-will-close"]) { menu.on(name, () => seen.push(name)); inner.on(name, () => seen.push(`inner ${name}`)); }
	const images: any[] = [], [a] = menu.config(images) as any[];
	expect([a.sublabel, a.iconTemplate, typeof a.iconImage, a.menu, images.length]).toEqual(["small", true, "number", inner.number, 1]);
	for (const i of images) i.release();
	await hosted({ windowOf: () => 1 }, () => {
		expect(() => menu.popup({ x: 1 })).toThrow(TypeError);
		menu.popup({ x: 5, y: 6, positioningItem: 0, callback: () => seen.push("done") });
	});
	for (const [id, open] of [[menu.number, true], [inner.number, true], [inner.number, false], [menu.number, false]]) system({ type: "menu-state", menu: id, open });
	system({ type: "menu-done", menu: menu.number });
	system({ type: "menu-done", menu: menu.number });
	system({ type: "menu-state", menu: 999999, open: true });
	await settle();
	expect(seen).toEqual(["menu-will-show", "inner menu-will-show", "inner menu-will-close", "menu-will-close", "done"]);
	Menu.setApplicationMenu(menu);
	menu.items[0]!.icon = undefined;
	menu.items[0]!.sublabel = "";
	await settle();
	expect((menu.config([]) as any[])[0].iconImage).toBeUndefined();
	system({ type: "menu-state", menu: inner.number, open: true });
	await settle();
	expect(seen.at(-1)).toBe("inner menu-will-show");
	Menu.setApplicationMenu(null);
	expect(() => new MenuItem({ label: "x", icon: "/no/such.png" })).toThrow("Failed to load image");
});

test("a click in a context menu reaches it, also when another one was shown since", async () => {
	const open: Popup = { at: "open", callback: undefined }, closed: Popup = { at: "closed" };
	expect([popupAfter(open, "done"), popupAfter(closed, "done") === closed]).toEqual([closed, true]);

	const seen: string[] = [];
	const make = (name: string) => Menu.buildFromTemplate([{ label: name, click: () => seen.push(name) }]);
	const first = make("first"), second = make("second"), third = make("third");
	await hosted({ windowOf: () => 1 }, () => {
		first.popup({ callback: () => seen.push("first done") });
		second.popup({ callback: () => seen.push("second done") });
	});
	// Core opens them one after the other, and JavaScript hears of both afterwards.
	system({ type: "context-menu-clicked", id: 0, action: command(first.items[0]!) });
	system({ type: "menu-done", menu: first.number });
	system({ type: "context-menu-clicked", id: 0, action: command(second.items[0]!) });
	system({ type: "menu-done", menu: second.number });
	await settle();
	expect(seen).toEqual(["first", "first done", "second", "second done"]);
	// A click that comes after the closing still finds the menu that closed last, and no older one.
	system({ type: "menu-done", menu: second.number });
	system({ type: "context-menu-clicked", id: 0, action: command(second.items[0]!) });
	system({ type: "context-menu-clicked", id: 0, action: command(first.items[0]!) });
	await settle();
	expect(seen.slice(4)).toEqual(["second"]);
	// The same menu shown twice calls back once for each.
	await hosted({ windowOf: () => 1 }, () => { for (const n of [1, 2]) third.popup({ callback: () => seen.push(`third done ${n}`) }); });
	for (const _ of [1, 2, 3]) system({ type: "menu-done", menu: third.number });
	await settle();
	expect(seen.slice(5)).toEqual(["third done 1", "third done 2"]);
});

test("roles act on the focused window, and those Dominion lacks are grey and throw", async () => {
	const seen: string[] = [];
	const contents = { zoomLevel: 1, reload: () => seen.push("reload"), reloadIgnoringCache: () => seen.push("force"), toggleDevTools: () => seen.push("tools") };
	await hosted({ focusedWindow: () => ({ webContents: contents }), quit: () => seen.push("quit") }, () => {
		for (const role of ["reload", "forceReload", "toggleDevTools", "zoomIn", "quit"] as const) new MenuItem({ role }).click();
		expect(contents.zoomLevel).toBe(1.5);
		new MenuItem({ role: "resetZoom" }).click();
		expect(contents.zoomLevel).toBe(0);
	});
	expect(seen).toEqual(["reload", "force", "tools", "quit"]);
	const services = new MenuItem({ role: "services" });
	expect(services.enabled).toBe(false);
	expect(() => services.click()).toThrow(no);
	const box = new MenuItem({ label: "x", type: "checkbox" });
	box.click();
	expect(box.checked).toBe(true);
});

// ---------------------------------------------------------------- images and the tray

test("bitmaps keep their pixels, scales and parts", () => {
	const bgra = new Uint8Array([10, 20, 30, 255, 0, 0, 0, 0, 1, 2, 3, 255, 50, 50, 50, 128]);
	const image = nativeImage.createFromBitmap(bgra, { width: 2, height: 2, scaleFactor: 2 });
	expect([...image.toBitmap()]).toEqual([...bgra]);
	expect([image.getSize(), image.getScaleFactors(), image.isEmpty(), image.getAspectRatio()]).toEqual([{ width: 1, height: 1 }, [2], false, 1]);
	const one = nativeImage.createFromBitmap(bgra, { width: 2, height: 2 });
	expect([...one.crop({ x: 0, y: 1, width: 1, height: 1 }).toBitmap()]).toEqual([1, 2, 3, 255]);
	expect(one.crop({ x: 5, y: 5, width: 1, height: 1 }).isEmpty()).toBe(true);
	one.addRepresentation({ scaleFactor: 2, width: 2, height: 2, buffer: bgra });
	expect(one.getScaleFactors()).toEqual([1, 2]);
	expect(one.isTemplateImage()).toBe(false);
	one.setTemplateImage(true);
	expect([one.isTemplateImage(), one.isMacTemplateImage]).toEqual([true, true]);
});

test("empty and wrong images", () => {
	const empty = nativeImage.createEmpty();
	expect([empty.isEmpty(), empty.getSize(), empty.toPNG().length, empty.toBitmap().length]).toEqual([true, { width: 0, height: 0 }, 0, 0]);
	expect(nativeImage.createFromPath("/no/such.png").isEmpty()).toBe(true);
	expect(nativeImage.createFromDataURL("nonsense").isEmpty()).toBe(true);
	expect(() => nativeImage.createFromBitmap(new Uint8Array(3), { width: 1, height: 1 })).toThrow("invalid buffer size");
	expect(() => nativeImage.createFromBuffer("x" as any)).toThrow(TypeError);
	expect(() => (empty as any).getNativeHandle()).toThrow(no);
	expect(() => (nativeImage as any).createFromNamedImage("NSStopProgressTemplate")).toThrow(no);
});

const dot = (template = false) => { const i = NativeImage.fromRGBA(new Uint8Array([1, 2, 3, 255]), 1, 1); i.setTemplateImage(template); return i; };

test("a tray reports its clicks and shows its menu", async () => {
	const seen: any[] = [];
	const tray = new Tray(dot());
	const id = NativeTray.getAll().at(-1)!.id;
	tray.setTitle("Hi");
	tray.setToolTip("Tip");
	expect([tray.getTitle(), tray.isDestroyed(), Object.keys(tray.getBounds())]).toEqual(["Hi", false, ["x", "y", "width", "height"]]);
	tray.on("click", (e: any) => seen.push(["click", e.shiftKey]));
	tray.on("right-click", () => seen.push("right"));
	const menu = Menu.buildFromTemplate([{ label: "Go", click: () => seen.push("go") }]);
	system({ type: "tray-press", id, button: 1, modifiers: 1 });
	await settle();
	tray.setContextMenu(menu);
	// A left click now opens the menu.
	const log = console.error;
	const errors: string[] = [];
	console.error = (text: string) => errors.push(text);
	system({ type: "tray-press", id, button: 1, modifiers: 0 });
	await settle();
	console.error = log;
	// The fake icon has no place on the screen, so its menu can't open.
	expect(errors).toHaveLength(1);
	expect(() => tray.popUpContextMenu()).toThrow("unavailable");
	system({ type: "tray-press", id, button: 2, modifiers: 0 });
	system({ type: "tray-clicked", id, action: command(menu.items[0]!) });
	await settle();
	expect(seen).toHaveLength(3);
	expect(seen[0]).toEqual(["click", true]);
	expect(seen).toContain("right");
	expect(seen).toContain("go");
	menu.items[0]!.label = "Went";
	await settle();
	tray.setImage(dot(true));
	expect([NativeTray.getAll().at(-1)!.template, tray.getTitle()]).toEqual([true, "Hi"]);
	expect(() => tray.on("double-click", () => {})).toThrow(no);
	tray.setPressedImage(dot());
	tray.setImage(dot());
	tray.setPressedImage(nativeImage.createEmpty());
	expect(() => new Tray(dot(), "guid")).toThrow(no);
	expect(() => new Tray("/no/such.png")).toThrow("Failed to load image");
	tray.destroy();
	expect(tray.isDestroyed()).toBe(true);
	expect(() => tray.setTitle("x")).toThrow("destroyed");
});

test("a tray goes from one named state to the next, and nowhere else", () => {
	type S = Shown<string, string>;
	const hide = () => {}, fresh: S = { at: "new" }, gone: S = { at: "gone" }, shown: S = { at: "shown", native: "a", sent: null, hide };
	const made = shownAfter(fresh, { type: "made", native: "a" });
	expect([made.at, (made as any).native, (made as any).sent]).toEqual(["shown", "a", null]);
	const menu = shownAfter(shown, { type: "sent", menu: "m", hide });
	expect(menu).toEqual({ at: "shown", native: "a", sent: "m", hide });
	// Another item for the same tray keeps the menu.
	expect(shownAfter(menu, { type: "made", native: "b" })).toEqual({ at: "shown", native: "b", sent: "m", hide });
	expect(shownAfter(menu, { type: "destroy" })).toEqual(gone);
	// Without an item there is no menu to send and nothing to destroy, and a tray that is gone stays gone.
	expect([shownAfter(fresh, { type: "sent", menu: "m", hide }), shownAfter(fresh, { type: "destroy" })]).toEqual([fresh, fresh]);
	for (const event of [{ type: "made", native: "b" }, { type: "sent", menu: "m", hide }, { type: "destroy" }] as const) expect(shownAfter(gone, event)).toBe(gone);

	// The class asks that one value: after destroy() the menu isn't sent again, and a second destroy() does nothing.
	const tray = new Tray(dot()), items = Menu.buildFromTemplate([{ label: "Go" }]);
	tray.setContextMenu(items);
	tray.destroy();
	tray.destroy();
	items.items[0]!.label = "Went";
	expect([tray.isDestroyed(), tray.getIgnoreDoubleClickEvents()]).toEqual([true, false]);
	expect(() => tray.setContextMenu(items)).toThrow("destroyed");
});

// ---------------------------------------------------------------- dialogs, clipboard, shell

test("message boxes give the app's number of the button", async () => {
	expect(await dialog.showMessageBox({ message: "Sure?", detail: "It's final", buttons: ["Yes", "Cancel"], defaultId: 1, cancelId: 1 })).toEqual({ response: 0, checkboxChecked: false });
	// The fake system always takes the first button, and says that the checkbox is off.
	expect(await dialog.showMessageBox({ message: "x", buttons: ["a", "b"], cancelId: 1, checkboxLabel: "y", checkboxChecked: true })).toEqual({ response: 0, checkboxChecked: false });
	expect(dialog.showMessageBoxSync({ message: "Fine" })).toBe(0);
	dialog.showErrorBox("Oh", "No");
	await fails(dialog.showMessageBox({ message: "x", checkboxChecked: true }), "requires that checkboxLabel");
	await fails(dialog.showMessageBox({ message: "x", textWidth: 9 }), no);
	expect(() => dialog.showMessageBoxSync({ message: 1 as any })).toThrow("Message must be a string");
	await hosted({ isReady: () => false }, () => {
		expect(() => dialog.showMessageBoxSync({ message: "a" })).toThrow("after app is ready");
		dialog.showErrorBox("a", "b");
	});
});

test("open and save panels", async () => {
	expect(await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] })).toEqual({ canceled: true, filePaths: [] });
	expect(dialog.showOpenDialogSync({})).toBeUndefined();
	expect(await dialog.showOpenDialog({ buttonLabel: "Pick", message: "Which?", properties: ["openDirectory", "showHiddenFiles", "createDirectory"] })).toEqual({ canceled: true, filePaths: [] });
	expect(await dialog.showOpenDialog({ properties: ["treatPackageAsDirectory", "noResolveAliases"] })).toEqual({ canceled: true, filePaths: [] });
	expect(await dialog.showSaveDialog({ nameFieldLabel: "x", showsTagField: false })).toEqual({ canceled: true, filePath: "" });
	expect(dialog.showSaveDialogSync({})).toBeUndefined();
	const winId = windowRequest.createWindow({ title: "t", url: null, frame: { x: 0, y: 0, width: 100, height: 100 }, styleMask: {}, titleBarStyle: "default", transparent: false, hidden: true } as any) as number;
	try {
		host.windowOf = () => winId;
		const answer = dialog.showSaveDialog({ defaultPath: "/tmp/a.txt", buttonLabel: "Keep", message: "Where?", properties: ["showHiddenFiles", "createDirectory"], filters: [{ name: "Text", extensions: ["txt"] }] });
		await settle();
		windowRequest.closeWindow({ winId });
		expect(await answer).toEqual({ canceled: true, filePath: "" });
	} finally { windowRequest.closeWindow({ winId }); }
});

test("the clipboard holds text, HTML, pictures and files", async () => {
	await clipboard.writeText("héllo");
	expect([await clipboard.readText(), await clipboard.has("text/plain"), await clipboard.has("image/png")]).toEqual(["héllo", true, false]);
	await clipboard.write([new ClipboardItem({ "text/html": "<b>x</b>", "text/plain": "x" })]);
	const [item] = await clipboard.read();
	expect(await (await item!.getType("text/html")).text()).toBe("<b>x</b>");
	await clipboard.write([new ClipboardItem({ "text/uri-list": "# mine\r\nfile:///tmp/a%20b.txt" })]);
	expect(await (await (await clipboard.read())[0]!.getType("text/uri-list")).text()).toBe("file:///tmp/a%20b.txt");
	clipboard.clear();
	expect(await clipboard.read()).toEqual([]);
	await fails(clipboard.write([new ClipboardItem({ "text/rtf": "x" })]), no);
	await fails(clipboard.has("text/rtf"), no);
	await fails(item!.getType("image/png"), "not found");
});

test("the shell opens and trashes only what is there", async () => {
	await shell.openExternal("https://example.com/");
	await fails(shell.openExternal("nonsense"), "Invalid URL");
	await fails(shell.openExternal("https://example.com/", { activate: false }), no);
	const dir = await makeTempDir(), file = `${dir}/a.txt`;
	try {
		writeFileSync(file, "x");
		expect(await shell.openPath(file)).toBe("");
		await shell.trashItem(file);
		shell.showItemInFolder(file);
	} finally { await remove(dir, { recursive: true }); }
	expect(await shell.openPath(file)).toBe("Failed to open path");
	await fails(shell.trashItem(file), "doesn't exist");
	shell.beep();
	expect(() => (shell as any).readShortcutLink("x")).toThrow(no);
});

// ---------------------------------------------------------------- shortcuts, notifications, displays, looks, power

test("global shortcuts", async () => {
	const go = () => {};
	expect([globalShortcut.register("CmdOrCtrl+Shift+K", go), globalShortcut.register("Shift+Cmd+K", go), globalShortcut.register("nonsense+", go)]).toEqual([true, false, false]);
	expect([globalShortcut.isRegistered("Command+Shift+K"), globalShortcut.isRegistered("Cmd+K")]).toEqual([true, false]);
	globalShortcut.setSuspended(true);
	expect([globalShortcut.isSuspended(), globalShortcut.isRegistered("Command+Shift+K")]).toEqual([true, true]);
	globalShortcut.setSuspended(false);
	globalShortcut.unregister("Command+Shift+K");
	expect(globalShortcut.isRegistered("Command+Shift+K")).toBe(false);
	globalShortcut.registerAll(["Cmd+1", "Cmd+2"], go);
	globalShortcut.unregisterAll();
	expect(globalShortcut.isRegistered("Cmd+1")).toBe(false);
	await hosted({ isReady: () => false }, () => expect(() => globalShortcut.register("Cmd+1", go)).toThrow("before the app is ready"));
});

test("notifications are shown, and what they lack throws", async () => {
	const seen: string[] = [];
	const n = new Notification({ title: "Hi", body: "There" });
	n.on("show", () => seen.push("show"));
	n.on("failed", (_e: unknown, why: string) => seen.push(why));
	n.show();
	await settle();
	expect(seen).toEqual(["show"]);
	for (const o of [{ hasReply: true }, { icon: "/x.png" }, { sound: "x" }, { actions: [{ type: "button", text: "x" }] }]) expect(() => new Notification(o as any)).toThrow(no);
	n.on("close", () => seen.push("close"));
	n.close();
	n.close();
	await settle();
	expect(seen).toEqual(["show", "close"]);
	expect(() => n.on("reply", () => {})).toThrow(no);
	// The system has one notification for an id: the next one takes the place of the first, which hears that it is gone.
	const first = new Notification({ id: "same", title: "One" }), second = new Notification({ id: "same", title: "Two" });
	first.on("close", () => seen.push("first closed"));
	second.on("close", () => seen.push("second closed"));
	first.show();
	second.show();
	await settle();
	expect(seen).toEqual(["show", "close", "first closed"]);
	second.close();
	await settle();
	expect(seen).toEqual(["show", "close", "first closed", "second closed"]);
});

test("displays", async () => {
	const main = screen.getPrimaryDisplay();
	expect([main.id, main.size, main.workArea.y, main.scaleFactor]).toEqual([1, { width: 1440, height: 900 }, 25, 2]);
	expect(screen.getAllDisplays()).toHaveLength(1);
	expect(screen.getCursorScreenPoint()).toEqual({ x: 12, y: 34 });
	expect([screen.getDisplayNearestPoint({ x: 9999, y: 9999 }).id, screen.getDisplayMatching({ x: 0, y: 0, width: 5, height: 5 }).id]).toEqual([1, 1]);
	expect(() => main.rotation).toThrow(no);
	const seen: unknown[] = [];
	screen.on("display-metrics-changed", () => seen.push(1));
	system({ type: "displayChange" });
	await settle();
	expect(seen).toEqual([]);
	await hosted({ isReady: () => false }, () => expect(() => screen.getAllDisplays()).toThrow("ready"));
});

test("the look of the system", async () => {
	expect([nativeTheme.themeSource, typeof nativeTheme.shouldUseDarkColors, typeof nativeTheme.shouldUseHighContrastColors, nativeTheme.inForcedColorsMode]).toEqual(["system", "boolean", "boolean", false]);
	nativeTheme.themeSource = "system";
	let updates = 0;
	nativeTheme.on("updated", () => updates++);
	nativeTheme.themeSource = "dark";
	expect([nativeTheme.themeSource, nativeTheme.shouldUseDarkColors]).toEqual(["dark", true]);
	nativeTheme.themeSource = "light";
	expect(nativeTheme.shouldUseDarkColors).toBe(false);
	nativeTheme.themeSource = "system";
	nativeTheme.themeSource = "system";
	expect(() => { nativeTheme.themeSource = "blue" as any; }).toThrow(TypeError);
	await settle();
	expect(updates).toBe(3);
	// The fake system tells nothing about its look.
	expect(systemPreferences.getEffectiveAppearance()).toBe("unknown");
	expect(() => systemPreferences.getAccentColor()).toThrow(no);
	expect(typeof systemPreferences.getAnimationSettings().prefersReducedMotion).toBe("boolean");
	expect(() => systemPreferences.getMediaAccessStatus("camera")).toThrow(no);
	expect(() => (systemPreferences as any).getColor("control")).toThrow(no);
});

test("power", async () => {
	const seen: string[] = [];
	// Every way of listening begins the watching.
	powerMonitor.prependListener("suspend", () => seen.push("suspend"));
	system({ type: "power", event: 1 });
	await settle();
	expect(seen).toEqual(["suspend"]);
	powerMonitor.on("resume", () => seen.push("resume"));
	system({ type: "power", event: 2 });
	await settle();
	expect(seen).toEqual(["suspend", "resume"]);
	expect(() => powerMonitor.on("shutdown", () => {})).toThrow(no);
	expect(typeof powerMonitor.getSystemIdleTime()).toBe("number");
	expect(powerMonitor.getSystemIdleState(1e9)).toBe("active");
	expect(() => powerMonitor.getSystemIdleState(0)).toThrow(TypeError);
	expect(() => (powerMonitor as any).getCurrentThermalState()).toThrow(no);
	const id = powerSaveBlocker.start("prevent-display-sleep");
	expect([powerSaveBlocker.isStarted(id), powerSaveBlocker.stop(id), powerSaveBlocker.isStarted(id), powerSaveBlocker.stop(id)]).toEqual([true, true, false, false]);
	expect(() => powerSaveBlocker.start("x")).toThrow(TypeError);
});

// ---------------------------------------------------------------- storage, capture, net, other programs

test("safeStorage encrypts with one key from the keychain", async () => {
	let kept: Uint8Array | undefined;
	const storage = createSafeStorage({
		get: () => (kept ? { status: "ok", value: new Uint8Array(kept) } : { status: "not_found" }) as any,
		add: (_name: string, value: any) => { kept = new Uint8Array(value); return "ok" as any; },
	});
	expect(await storage.isAsyncEncryptionAvailable()).toBe(true);
	const a = await storage.encryptStringAsync("sécret"), b = await storage.encryptStringAsync("sécret");
	expect(kept).toHaveLength(32);
	expect(a.join() === b.join()).toBe(false);
	expect(await storage.decryptStringAsync(a)).toEqual({ shouldReEncrypt: false, result: "sécret" });
	await fails(storage.decryptStringAsync(new Uint8Array(40)), "does not appear to be encrypted");
	a[a.length - 1]! ^= 1;
	let broken = false;
	try { await storage.decryptStringAsync(a); } catch { broken = true; }
	expect(broken).toBe(true);
	const c = storage.encryptString("naïve");
	expect([storage.isEncryptionAvailable(), storage.decryptString(c), (await storage.decryptStringAsync(c)).result]).toEqual([true, "naïve", "naïve"]);
	expect(storage.decryptString(storage.encryptString(""))).toBe("");
	expect(() => storage.decryptString(a)).toThrow("authentication failed");
	expect(() => storage.decryptString(c.slice(0, 10))).toThrow();
	expect(() => storage.encryptString(1 as any)).toThrow(TypeError);
	kept = undefined;
	expect(() => storage.decryptString(c)).toThrow("not_found");
	// Another process writes its key just before this one: that key stays, and is the one to use.
	let other: Uint8Array | undefined;
	const raced = createSafeStorage({
		get: () => (other ? { status: "ok", value: new Uint8Array(other) } : { status: "not_found" }) as any,
		add: () => { other = new Uint8Array(32).fill(7); return "exists" as any; },
	});
	expect(raced.decryptString(raced.encryptString("x"))).toBe("x");
	const denied = createSafeStorage({ get: () => ({ status: "denied" }), add: () => "denied" } as any);
	expect(denied.isEncryptionAvailable()).toBe(false);
	expect(() => denied.encryptString("x")).toThrow("denied");
	// The fake program has no app identity, so it has no keychain of its own.
	expect(safeStorage.isEncryptionAvailable()).toBe(false);
	expect(() => (safeStorage as any).getSelectedStorageBackend()).toThrow(no);
});

test("screens can be captured, windows can't", async () => {
	const [source] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
	expect([source!.id, source!.display_id, source!.thumbnail.isEmpty()]).toEqual(["screen:1:0", "1", true]);
	await fails(desktopCapturer.getSources({ types: ["window"] }), no);
});

test("net asks the app's protocols first, and follows redirects", async () => {
	const asked: string[] = [];
	const answers: Record<string, () => Response> = {
		"http://a.test/": () => new Response("hello", { headers: { "x-a": "1" } }),
		"http://a.test/old": () => new Response(null, { status: 302, headers: { location: "http://b.test/new" } }),
		"http://b.test/new": () => new Response("new"),
	};
	await hosted({
		protocolFetch: async (r: Request) => { asked.push(`${r.method} ${r.url} ${r.headers.get("authorization")} ${await r.text()}`); return answers[r.url]!(); },
	}, async () => {
		expect(await (await net.fetch("http://a.test/")).text()).toBe("hello");
		const get = (o: any, body?: string) => new Promise<any>((done, bad) => {
			const seen: any[] = [], r = net.request(o);
			r.on("redirect", (code: number, method: string, url: string) => seen.push([code, method, url]));
			r.on("error", bad);
			r.on("response", (m: any) => {
				let text = "";
				m.on("data", (c: Uint8Array) => { text += new TextDecoder().decode(c); });
				m.on("end", () => done([m.statusCode, text, seen]));
			});
			r.end(body);
		});
		expect(await get("http://a.test/")).toEqual([200, "hello", []]);
		asked.length = 0;
		expect(await get({ url: "http://a.test/old", method: "POST", headers: { Authorization: "me" } }, "body")).toEqual([200, "new", [[302, "GET", "http://b.test/new"]]]);
		// The next server gets neither the body nor the secret.
		expect(asked).toEqual(["POST http://a.test/old me body", "GET http://b.test/new null "]);
		await fails(get({ url: "http://a.test/old", redirect: "error" }), "redirect policy");
		await fails(get({ url: "http://a.test/old", redirect: "manual" }), "cancelled");
	});
	expect(() => net.request({ url: "http://a.test/", partition: "x" })).toThrow(no);
});

test("a child's output waits for a listener, and ends after its last chunk", () => {
	const flows: Flow[] = ["open", "closing", "ended"];
	expect(flows.map((flow) => flowAfter(flow, "end", 0))).toEqual(["ended", "closing", "ended"]);
	expect(flows.map((flow) => flowAfter(flow, "end", 2))).toEqual(["closing", "closing", "ended"]);
	expect(flows.map((flow) => flowAfter(flow, "drained", 0))).toEqual(["open", "ended", "ended"]);
	expect(flows.map((flow) => flowAfter(flow, "drained", 1))).toEqual(["open", "closing", "ended"]);

	const out = new Output(), seen: unknown[] = [];
	out.push(new Uint8Array([1]));
	out.push(new Uint8Array([2]));
	out.on("end", () => seen.push("end"));
	out.end();
	expect(seen).toEqual([]);
	// A listener for one chunk leaves the rest for the next.
	out.once("data", (c: Uint8Array) => seen.push(c[0]));
	expect(seen).toEqual([1]);
	out.on("data", (c: Uint8Array) => seen.push(c[0]));
	expect(seen).toEqual([1, 2, "end"]);
	out.push(new Uint8Array([3]));
	out.end();
	expect(seen).toEqual([1, 2, "end"]);
});

test("a request closes once", async () => {
	const states: Sending[] = ["open", "sent", "closed"];
	expect(states.map((state) => sendingAfter(state, "end"))).toEqual(["sent", "sent", "closed"]);
	expect(states.map((state) => sendingAfter(state, "abort"))).toEqual(["closed", "closed", "closed"]);
	expect(states.map((state) => sendingAfter(state, "done"))).toEqual(["open", "closed", "closed"]);
	await hosted({ protocolFetch: async () => new Response("hello") }, async () => {
		const seen: string[] = [], r = net.request("http://a.test/");
		for (const name of ["finish", "response", "abort", "close"]) r.on(name, () => seen.push(name));
		r.end();
		await settle(20);
		r.abort();
		r.abort();
		expect(seen).toEqual(["finish", "response", "close", "abort"]);
		// Before it is sent, abort is the end, and nothing is sent.
		seen.length = 0;
		const early = net.request("http://a.test/");
		for (const name of ["finish", "response", "abort", "close"]) early.on(name, () => seen.push(name));
		early.abort();
		early.end();
		await settle(20);
		expect(seen).toEqual(["abort", "close"]);
	});
});

test("a request that fails tells its error and closes once", async () => {
	await hosted({ protocolFetch: async () => { throw new Error("no way"); } }, async () => {
		const seen: string[] = [], heard = net.request("http://a.test/");
		for (const name of ["finish", "response", "close"]) heard.on(name, () => seen.push(name));
		heard.on("error", (error: Error) => seen.push(`error ${error.message}`));
		heard.end();
		await settle(20);
		expect(seen).toEqual(["finish", "error no way", "close"]);
		heard.abort();
		expect(seen).toEqual(["finish", "error no way", "close"]);
	});
});

test("messages are taken out of a child's output, however it is cut", () => {
	const bytes = new TextEncoder().encode('a\0b\0dominion:message {"x":1}\nc\n\0dominion:message 2\n\0dom');
	for (let size = 1; size <= bytes.length; size++) {
		let text = "";
		const messages: string[] = [], s = splitter((b) => { text += new TextDecoder().decode(b); }, (m) => messages.push(m));
		for (let i = 0; i < bytes.length; i += size) s.push(bytes.slice(i, i + size));
		s.end();
		expect([text, messages]).toEqual(["a\0bc\n\0dom", ['{"x":1}', "2"]]);
	}
});

test("a utility process talks to the app, and gets only the environment it is given", async () => {
	const dir = await makeTempDir(), file = `${dir}/child.mjs`;
	try {
		writeFileSync(file, `
			import { env } from "cottontail:process";
			console.log("started");
			process.parentPort.on("message", ({ data }) => {
				if (data === "end") process.exit(3);
				process.parentPort.postMessage({ data, argv: process.argv.slice(2), names: Object.keys(env).sort() });
			});`);
		const child = utilityProcess.fork(file, ["--one"], { env: { ONLY: "1" }, stdio: "pipe" });
		let out = "";
		child.stdout!.on("data", (b: Uint8Array) => { out += new TextDecoder().decode(b); });
		const next = (name: string) => new Promise<any>((done) => child.once(name, done));
		child.postMessage({ n: 1 });
		const got = await next("message");
		expect([got.data, got.argv]).toEqual([{ n: 1 }, ["--one"]]);
		expect(got.names.filter((n: string) => !n.startsWith("__CF"))).toEqual(["ONLY"]);
		expect(() => child.postMessage(new Map())).toThrow(no);
		// A listener that throws doesn't end the reading of what the child says next.
		const { error } = console;
		console.error = () => {};
		child.once("message", () => { throw new Error("expected in this test: a message listener fails"); });
		const third = new Promise<any>((done) => child.on("message", (m: any) => { if (m.data.n === 3) done(m.data.n); }));
		child.postMessage({ n: 2 });
		child.postMessage({ n: 3 });
		expect(await Promise.race([third, settle(3000).then(() => "nothing")])).toBe(3);
		console.error = error;
		child.removeAllListeners("message");
		const plainChild = utilityProcess.fork(file);
		plainChild.postMessage(1);
		const names: string[] = (await new Promise<any>((done) => plainChild.once("message", done))).names;
		expect(names.filter((n) => !n.startsWith("__CF") && !["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"].includes(n))).toEqual([]);
		expect(plainChild.kill()).toBe(true);
		expect(await new Promise((done) => plainChild.once("exit", done))).toBe(15);
		child.postMessage("end");
		expect(await next("exit")).toBe(3);
		expect([out, child.pid, child.kill()]).toEqual(["started\n", undefined, false]);
	} finally { await remove(dir, { recursive: true }); }
	expect(existsSync(dir)).toBe(false);
	expect(() => utilityProcess.fork("relative.js")).toThrow(TypeError);
	expect(() => utilityProcess.fork("/no/such.mjs")).toThrow("Cannot find module");
	expect(() => utilityProcess.fork("/bin/ls", [], { execArgv: ["--x"] })).toThrow(no);
});
