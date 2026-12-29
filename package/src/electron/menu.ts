import * as ApplicationMenu from "../sdks/main/core/ApplicationMenu.ts";
import * as ContextMenu from "../sdks/main/core/ContextMenu.ts";
import * as Dock from "../sdks/main/core/Dock.ts";
import { type NativeImage as Pixels, nativeImageId } from "../sdks/main/core/NativeImage.ts";
import { type ApplicationMenuItemConfig, onMenuEvent } from "../sdks/main/proc/desktopNative.ts";
import { accelerator } from "./accelerator.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { host } from "./host.ts";
import { type NativeImage, toImage } from "./nativeImage.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

type Options = Electron.MenuItemConstructorOptions;
type Config = ApplicationMenuItemConfig;
interface Role {
	label: string | (() => string);
	accelerator?: string;
	/** Core's name for it. It goes to whatever has the focus, and the system enables the item when something answers it. */
	core?: string;
	click?: (w: any) => void;
	submenu?: () => Options[];
	/** Dominion can't do it. The item is grey, and calling click() throws. */
	missing?: true;
}
const named = (s: string) => () => `${s} ${host.appName()}`;
const separator: Options = { type: "separator" };
const zoom = (w: any, by: number) => { if (w) w.webContents.zoomLevel += by; };
const roles: Record<string, Role> = {
	undo: { label: "Undo", accelerator: "CmdOrCtrl+Z", core: "undo" },
	redo: { label: "Redo", accelerator: "Shift+CmdOrCtrl+Z", core: "redo" },
	cut: { label: "Cut", accelerator: "CmdOrCtrl+X", core: "cut" },
	copy: { label: "Copy", accelerator: "CmdOrCtrl+C", core: "copy" },
	paste: { label: "Paste", accelerator: "CmdOrCtrl+V", core: "paste" },
	pasteandmatchstyle: { label: "Paste and Match Style", accelerator: "Cmd+Option+Shift+V", core: "pasteAndMatchStyle" },
	delete: { label: "Delete", core: "delete" },
	selectall: { label: "Select All", accelerator: "CmdOrCtrl+A", core: "selectAll" },
	about: { label: named("About"), core: "about" },
	close: { label: "Close Window", accelerator: "CmdOrCtrl+W", core: "close" },
	quit: { label: named("Quit"), accelerator: "CmdOrCtrl+Q", click: () => host.quit() },
	minimize: { label: "Minimize", accelerator: "CmdOrCtrl+M", core: "minimize" },
	zoom: { label: "Zoom", core: "zoom" },
	front: { label: "Bring All to Front", core: "bringAllToFront" },
	hide: { label: named("Hide"), accelerator: "Command+H", core: "hide" },
	hideothers: { label: "Hide Others", accelerator: "Command+Alt+H", core: "hideOthers" },
	unhide: { label: "Show All", core: "showAll" },
	togglefullscreen: { label: "Toggle Full Screen", accelerator: "Control+Command+F", core: "toggleFullScreen" },
	startspeaking: { label: "Start Speaking", core: "startSpeaking" },
	stopspeaking: { label: "Stop Speaking", core: "stopSpeaking" },
	reload: { label: "Reload", accelerator: "CmdOrCtrl+R", click: (w) => w?.webContents.reload() },
	forcereload: { label: "Force Reload", accelerator: "Shift+CmdOrCtrl+R", click: (w) => w?.webContents.reloadIgnoringCache() },
	toggledevtools: { label: "Toggle Developer Tools", accelerator: "Alt+Command+I", click: (w) => w?.webContents.toggleDevTools() },
	resetzoom: { label: "Actual Size", accelerator: "CmdOrCtrl+0", click: (w) => { if (w) w.webContents.zoomLevel = 0; } },
	zoomin: { label: "Zoom In", accelerator: "CmdOrCtrl+Plus", click: (w) => zoom(w, 0.5) },
	zoomout: { label: "Zoom Out", accelerator: "CmdOrCtrl+-", click: (w) => zoom(w, -0.5) },
	togglespellchecker: { label: "Check Spelling While Typing", missing: true },
	showsubstitutions: { label: "Show Substitutions", missing: true },
	togglesmartquotes: { label: "Smart Quotes", missing: true },
	togglesmartdashes: { label: "Smart Dashes", missing: true },
	toggletextreplacement: { label: "Text Replacement", missing: true },
	toggletabbar: { label: "Toggle Tab Bar", missing: true },
	selectnexttab: { label: "Select Next Tab", missing: true },
	selectprevioustab: { label: "Select Previous Tab", missing: true },
	showalltabs: { label: "Show All Tabs", missing: true },
	mergeallwindows: { label: "Merge All Windows", missing: true },
	movetabtonewwindow: { label: "Move Tab to New Window", missing: true },
	clearrecentdocuments: { label: "Clear Menu", missing: true },
	recentdocuments: { label: "Open Recent", missing: true },
	services: { label: "Services", missing: true },
	sharemenu: { label: "Share", missing: true },
	window: { label: "Window" },
	help: { label: "Help" },
	appmenu: {
		label: () => host.appName(),
		submenu: () => [{ role: "about" }, separator, { role: "services" }, separator, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, separator, { role: "quit" }],
	},
	filemenu: { label: "File", submenu: () => [{ role: "close" }] },
	editmenu: {
		label: "Edit",
		submenu: () => [{ role: "undo" }, { role: "redo" }, separator, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "pasteAndMatchStyle" }, { role: "delete" }, { role: "selectAll" }, separator,
			{ label: "Speech", submenu: [{ role: "startSpeaking" }, { role: "stopSpeaking" }] }],
	},
	viewmenu: {
		label: "View",
		submenu: () => [{ role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" }, separator, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, separator, { role: "togglefullscreen" }],
	},
	windowmenu: { label: "Window", submenu: () => [{ role: "minimize" }, { role: "zoom" }, separator, { role: "front" }] },
};

let lastCommand = 0, lastMenu = 0;
/** Properties of an item that a shown menu follows. */
const live = ["label", "sublabel", "toolTip", "icon", "enabled", "visible", "checked"] as const;
/** What core's menus have no place for. */
const never = ["accessibilityLabel", "badge", "sharingItem"] as const;

export class MenuItem {
	type: string;
	role?: string;
	submenu?: Menu;
	id: string;
	accelerator: string | null;
	/** Of no effect on macOS, as in Electron. */
	registerAccelerator: boolean;
	acceleratorWorksWhenHidden: boolean;
	commandId = ++lastCommand;
	menu: Menu | undefined;
	click: (e?: any, w?: any, contents?: unknown) => void;
	label!: string;
	/** macOS shows it since 14.4. */
	sublabel!: string;
	icon: NativeImage | string | undefined;
	toolTip!: string;
	enabled!: boolean;
	visible!: boolean;
	checked!: boolean;
	readonly userAccelerator = null;
	#live: Record<string, any>;
	#own: boolean;

	constructor(o: Options) {
		const role = o.role?.toLowerCase(), r = role ? roles[role] : undefined;
		if (role && !r) throw new Error(`Unknown menu role: ${o.role}`);
		refuseOptions("MenuItem", o, never);
		const submenu = o.submenu ?? r?.submenu?.();
		this.type = o.type ?? (submenu ? "submenu" : "normal");
		if (this.type === "header" || this.type === "palette") unsupported(`MenuItem: the type '${this.type}'`);
		if (!["normal", "separator", "submenu", "checkbox", "radio"].includes(this.type)) throw new Error(`Unknown menu item type: ${this.type}`);
		if (submenu) this.submenu = submenu instanceof Menu ? submenu : Menu.buildFromTemplate(submenu as Options[]);
		if (this.type === "submenu" && !this.submenu) throw new Error("Invalid submenu");
		this.role = role;
		this.id = o.id ?? "";
		this.accelerator = o.accelerator ?? r?.accelerator ?? null;
		this.registerAccelerator = o.registerAccelerator ?? true;
		this.acceleratorWorksWhenHidden = o.acceleratorWorksWhenHidden ?? true;
		this.#own = !!o.click;
		this.#live = {
			label: o.label ?? (typeof r?.label === "function" ? r.label() : r?.label) ?? "", sublabel: o.sublabel ?? "", toolTip: o.toolTip ?? "", icon: o.icon && toImage(o.icon, "icon"),
			enabled: o.enabled ?? (!r?.missing || this.#own), visible: o.visible ?? true, checked: o.checked ?? false,
		};
		for (const k of live) Object.defineProperty(this, k, {
			enumerable: true, get: () => this.#live[k],
			set: (v) => {
				if (k === "checked" && this.type === "radio") { if (v) this.menu?.radio(this); return; }
				this.#live[k] = k === "icon" && v ? toImage(v, "icon") : v;
				this.menu?.changed();
			},
		});
		this.click = (e = {}, w = host.focusedWindow()) => {
			if (this.type === "checkbox") this.checked = !this.checked;
			if (this.type === "radio") this.checked = true;
			if (o.click) o.click(this as any, w, e);
			else if (r?.click) r.click(w);
			else if (r && !this.submenu) unsupported(r.missing ? `The menu role '${o.role}'` : `MenuItem.click() of the role '${o.role}'`);
		};
	}
	/** Called by the menu's radio(). */
	setChecked(on: boolean): void { this.#live.checked = on; }

	/** What core shows. It needs the icons, which go into `images`, until it has the menu. */
	config(images: Pixels[]): Config {
		if (this.type === "separator") return { type: "separator" };
		const r = this.role ? roles[this.role] : undefined;
		const keys = this.accelerator && (this.visible || this.acceleratorWorksWhenHidden) ? accelerator(this.accelerator) : undefined;
		const icon = this.#live.icon as NativeImage | undefined, image = icon && !icon.isEmpty() ? icon.pixels() : undefined;
		if (image) images.push(image);
		return {
			label: this.label, enabled: this.enabled, hidden: !this.visible, checked: this.checked,
			...(this.toolTip && { tooltip: this.toolTip }),
			...(this.sublabel && { sublabel: this.sublabel }), ...(image && { iconImage: nativeImageId(image), iconTemplate: icon!.isTemplateImage() }),
			...(this.submenu ? { submenu: this.submenu.config(images), menu: this.submenu.number }
				: r?.core && !this.#own ? { role: r.core } : { action: String(this.commandId) }),
			...(keys && !this.submenu && { accelerator: keys }),
		} as Config;
	}
}
complete(MenuItem, "MenuItem", [], true);

/** The menus on screen. Each is sent to core again after a change in it. */
const shown = new Map<Menu, Set<() => void>>();
export function show(menu: Menu, send: () => void): () => void {
	const all = shown.get(menu) ?? new Set();
	shown.set(menu, all.add(send));
	return () => { if (all.delete(send) && !all.size) shown.delete(menu); };
}

let applicationMenu: Menu | null = null;
let hideBar = () => {};

export class Menu extends EventEmitter {
	items: MenuItem[] = [];
	/** Items that open this menu. */
	parents = new Set<MenuItem>();
	/** Core's name for it, in the events that tell when it opens and closes. */
	number = ++lastMenu;
	#waiting = false;

	static buildFromTemplate(template: (Options | MenuItem)[]): Menu {
		if (!Array.isArray(template)) throw new TypeError("Invalid template for Menu: Menu template must be an array");
		for (const t of template) if (t === null || typeof t !== "object" || !("label" in t || "role" in t || (t as Options).type === "separator")) throw new TypeError("Invalid template for MenuItem: must have at least one of label, role or type");
		const menu = new Menu();
		for (const t of tidy(arrange(template as Options[]))) menu.append(t instanceof MenuItem ? t : new MenuItem(t));
		return menu;
	}
	static setApplicationMenu(menu: Menu | null): void {
		if (menu && !(menu instanceof Menu)) throw new TypeError("Invalid menu");
		// Without a menu the bar still shows the app's name.
		const bar = menu ?? Menu.buildFromTemplate([{ label: host.appName(), submenu: [] }]);
		const send = () => bar.give((items) => ApplicationMenu.setApplicationMenu(items));
		send();
		applicationMenu = menu;
		hideBar();
		hideBar = show(bar, send);
	}
	static getApplicationMenu(): Menu | null { return applicationMenu; }

	append(item: MenuItem): void { this.insert(this.items.length, item); }
	insert(at: number, item: MenuItem): void {
		if (!(item instanceof MenuItem)) throw new TypeError("Invalid item");
		if (at < 0) throw new RangeError(`Position ${at} cannot be less than 0`);
		if (at > this.items.length) throw new RangeError(`Position ${at} cannot be greater than the total MenuItem count`);
		this.items.splice(at, 0, item);
		item.menu = this;
		item.submenu?.parents.add(item);
		if (item.type === "radio") {
			const group = this.#group(item), on = group.filter((i) => i.checked);
			if (on.length !== 1) this.radio(on.length ? item : group[0]!);
		}
		this.changed();
	}
	/** Radio items next to each other form a group, of which one is checked. */
	#group(item: MenuItem): MenuItem[] {
		let a = this.items.indexOf(item), b = a;
		while (this.items[a - 1]?.type === "radio") a--;
		while (this.items[b + 1]?.type === "radio") b++;
		return this.items.slice(a, b + 1);
	}
	radio(item: MenuItem): void {
		for (const i of this.#group(item)) i.setChecked(i === item);
		this.changed();
	}
	getMenuItemById(id: string): MenuItem | null { return this.find((i) => i.id === id); }
	find(is: (item: MenuItem) => boolean): MenuItem | null {
		for (const i of this.items) { const found = is(i) ? i : i.submenu?.find(is); if (found) return found; }
		return null;
	}
	config(images: Pixels[]): Config[] { return this.items.map((i) => i.config(images)); }
	/** Hands the menu to core, which copies the icons. */
	give<T>(to: (items: Config[]) => T): T {
		const images: Pixels[] = [];
		try { return to(this.config(images)); } finally { for (const i of images) i.release(); }
	}
	/** Sends every menu on screen that this one is part of again, once for all the changes of a turn. */
	changed(): void {
		for (const p of this.parents) p.menu?.changed();
		if (this.#waiting || !shown.has(this)) return;
		this.#waiting = true;
		Promise.resolve().then(() => {
			this.#waiting = false;
			for (const send of shown.get(this) ?? []) send();
		});
	}
	/** A click, as core reports it. */
	clicked(action: string): void { this.find((i) => String(i.commandId) === action)?.click(event({ triggeredByAccelerator: false }), host.focusedWindow()); }

	closePopup(): never { return unsupported("Menu.closePopup", "no JavaScript runs while a menu is open"); }
	popup(o: Electron.PopupOptions = {}): void {
		refuseOptions("Menu.popup", o, ["frame"]);
		const { x, y, positioningItem = -1, callback } = o, window = host.windowOf(o.window ?? host.focusedWindow()), menu = this.number;
		if (window === undefined) throw new Error("Cannot open Menu without a BrowserWindow present");
		if ((x === undefined) !== (y === undefined)) throw new TypeError("x and y must be given together");
		const item = positioningItem >= 0 && { positioningItem };
		const place = x === undefined || y === undefined ? { menu, ...item } : { menu, window, x, y, ...item };
		this.give((items) => ContextMenu.showContextMenu(items, place));
		popups.push({ menu: this, state: { at: "open", callback } });
	}
}
complete(Menu, "Menu", ["menu-will-show", "menu-will-close"], true);

/** A context menu is open, with what to call when it has closed, from popup() until core says that it is done. */
export type Popup = { at: "open"; callback: (() => void) | undefined } | { at: "closed" };
/** Every legal step. Any other pair changes nothing. */
export function popupAfter(state: Popup, event: "done"): Popup {
	return state.at === "open" && event === "done" ? { at: "closed" } : state;
}
/**
 * Context menus, the oldest first: those that haven't closed yet, and the one that closed last. Core tells of a click and of
 * the closing apart, so a click is looked up in all of them.
 */
const popups: { menu: Menu; state: Popup }[] = [];
function numbered(menus: Iterable<Menu>, number: number): Menu | undefined {
	for (const m of menus) {
		const found = m.number === number ? m : numbered(m.items.flatMap((i) => i.submenu ?? []), number);
		if (found) return found;
	}
	return;
}
/**
 * The application and Dock menus themselves are never reported, only the menus in them. No JavaScript runs while a menu is open,
 * so an app hears of its opening and closing together, after it has closed. closePopup can't reach an open menu for the same reason.
 */
onMenuEvent((number, what) => {
	if (what === "done") {
		const popup = popups.find((p) => p.state.at === "open" && p.menu.number === number);
		if (!popup) return;
		const was = popup.state;
		popup.state = popupAfter(was, "done");
		// Only the menu that closed last is kept besides the open ones.
		for (let i = popups.length; i--;) if (popups[i] !== popup && popups[i]!.state.at === "closed") popups.splice(i, 1);
		if (was.at === "open") was.callback?.();
	} else numbered([...popups.map((p) => p.menu), ...shown.keys()], number)?.emit(`menu-${what}`, event());
});

let dock: Menu | null = null, hideDock = () => {};
const action = (e: any): string => String(e.data?.action ?? "");
ApplicationMenu.on("application-menu-clicked", (e) => applicationMenu?.clicked(action(e)));
/** Every item has its own number, so the click finds its menu also when another one was shown since. */
ContextMenu.on("context-menu-clicked", (e) => popups.find((p) => p.menu.find((i) => String(i.commandId) === action(e)))?.menu.clicked(action(e)));
Dock.on("dock-menu-clicked", (e: any) => dock?.clicked(action(e)));

/** app.dock.setMenu */
export function setDockMenu(menu: Menu | null): void {
	if (menu && !(menu instanceof Menu)) throw new TypeError("Invalid menu");
	const send = () => { if (!(menu ? menu.give((items) => Dock.setMenu(items)) : Dock.setMenu([]))) throw new Error("The Dock refused the menu"); };
	send();
	dock = menu;
	hideDock();
	hideDock = menu ? show(menu, send) : () => {};
}

/** Moves items to where `before`, `after` and the group options put them. */
function arrange(template: Options[]): Options[] {
	const at = (list: Options[], ids?: string[]) => { for (const id of ids ?? []) { const i = list.findIndex((t) => t.id === id); if (i >= 0) return i; } return -1; };
	const placed = template.filter((t) => !(t.before || t.after || t.beforeGroupContaining || t.afterGroupContaining));
	for (const t of template) {
		if (placed.includes(t)) continue;
		const before = at(placed, t.before), after = at(placed, t.after), group = at(placed, t.beforeGroupContaining ?? t.afterGroupContaining);
		let i = before >= 0 ? before : after >= 0 ? after + 1 : placed.length;
		if (before < 0 && after < 0 && group >= 0) {
			i = group;
			if (t.beforeGroupContaining) while (i > 0 && placed[i - 1]!.type !== "separator") i--;
			else while (i < placed.length && placed[i]!.type !== "separator") i++;
		}
		placed.splice(i, 0, t);
	}
	return placed;
}
/** Drops separators next to each other and at the ends, as Electron does. */
function tidy(template: Options[]): Options[] {
	const separator = (t: Options) => t.type === "separator" && t.visible !== false;
	return template.filter((t, i) => !separator(t) || i === 0 || template[i - 1]!.type !== "separator").filter((t, i, all) => !separator(t) || (i !== 0 && i !== all.length - 1));
}
