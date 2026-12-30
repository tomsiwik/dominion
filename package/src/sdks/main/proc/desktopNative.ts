// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
// Everything an app does outside its windows, on core: menus, the Dock, trays, images, dialogs, the clipboard, files,
// notifications, shortcuts, power, appearance and secrets.
import type { NormalizedNotificationOptions } from "../core/notificationOptions.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { attemptBytes } from "./answers.ts";
import { bytes, call, on, status, type CoreEvent } from "./core.ts";
import { statuses } from "./coreStatus.ts";
import { createClipboard } from "./clipboard.ts";
import { createFileDrag } from "./fileDrag.ts";
import { createGlobalShortcuts } from "./globalShortcuts.ts";
import { deserializeMenuAction } from "./menuActions.ts";
import { createPower } from "./power.ts";
import { beforeStop } from "./quit.ts";
import { createSaveDialogs, type PanelLook } from "./saveAs.ts";
import { createSecrets } from "./secrets.ts";
import { createSystemAppearance } from "./systemAppearance.ts";
import type { SetHandler } from "./systemObserver.ts";
import { createTrayControls } from "./trayControls.ts";
import type { Rectangle } from "./windowNative.ts";

export type MenuItemConfig =
	| { type: "divider" | "separator" }
	| {
			type: "normal";
			label: string;
			tooltip?: string;
			action?: string;
			data?: any;
			submenu?: Array<MenuItemConfig>;
			enabled?: boolean;
			checked?: boolean;
			hidden?: boolean;
	  };

/** Not in Electrobun: what a menu item can have besides. `iconImage` is nativeImageId() of an image, `icon` a file. */
export type MenuItemExtras = {
	sublabel?: string;
	icon?: string;
	iconImage?: number;
	iconTemplate?: boolean;
	/** The app's number for the submenu, for onMenuEvent. */
	menu?: number;
};

export type ApplicationMenuItemConfig =
	| { type: "divider" | "separator" }
	| {
			type?: "normal";
			label: string;
			tooltip?: string;
			action?: string;
			data?: any;
			submenu?: Array<ApplicationMenuItemConfig>;
			enabled?: boolean;
			checked?: boolean;
			hidden?: boolean;
			accelerator?: string;
	  }
	| {
			type?: "normal";
			label?: string;
			tooltip?: string;
			role?: string;
			data?: any;
			submenu?: Array<ApplicationMenuItemConfig>;
			enabled?: boolean;
			checked?: boolean;
			hidden?: boolean;
			accelerator?: string;
	  };

const core = { call, status, bytes };
type Tray = { id: number };
type Menu = { menuConfig: string };
/** Not in Electrobun: a number for onMenuEvent, and a point from the top left of a window's content. Without it, the mouse decides. */
export type ContextMenuPlace = { menu?: number } & ({ window: number; x: number; y: number; positioningItem?: number } | { x?: undefined; positioningItem?: number });

export const desktopRequest = {
	setApplicationMenu: (p: Menu): void => void call("setApplicationMenu", p),
	showContextMenu: (p: Menu & ContextMenuPlace): void => void call("showContextMenu", p),
	setDockMenu: (p: Menu): boolean => status("setDockMenu", p) === "ok",
	setDockBadge: ({ label }: { label: string }): boolean => status("setDockBadge", { text: label }) === "ok",
	setDockProgress: (p: { progress: number }): boolean => status("setDockProgress", p) === "ok",
	setDockIconVisible: (p: { visible: boolean }): void => void call("setDockIconVisible", p),
	isDockIconVisible: (): boolean => call("isDockIconVisible"),

	createTray: (p: { title: string; image: string; template: boolean; width: number; height: number }): number => call("createTray", p),
	setTrayTitle: (p: Tray & { title: string }): void => void call("setTrayTitle", p),
	setTrayImage: (p: Tray & { image: string }): void => void call("setTrayImage", p),
	setTrayMenu: (p: Tray & Menu & { menu?: number }): void => void call("setTrayMenu", p),
	/** Not in Electrobun. The id of a native image, or 0 for none. */
	setTrayPressedImage: (p: Tray & { image: number }): void => void call("setTrayPressedImage", p),
	showTray: (p: Tray): boolean => status("showTray", p) === "ok",
	hideTray: (p: Tray): void => void call("hideTray", p),
	removeTray: (p: Tray): void => {
		trayControls.remove(p.id);
		call("removeTray", p);
	},
	getTrayBounds: (p: Tray): Rectangle => call("getTrayBounds", p),

	listWindowIds: (): number[] => call("electrobunListWindowIds"),
	moveToTrash: (p: { path: string }): boolean => call("moveToTrash", p),
	showItemInFolder: (p: { path: string }): void => void call("showItemInFolder", p),
	openExternal: (p: { url: string }): boolean => call("openExternal", p),
	openPath: (p: { path: string }): boolean => call("openPath", p),
	openFileDialog: (p: {
		startingFolder: string; allowedFileTypes: string; canChooseFiles: boolean;
		canChooseDirectory: boolean; allowsMultipleSelection: boolean;
	} & PanelLook): string[] => call("openFileDialog", p),
	showMessageBox: (p: {
		type: string; title: string; message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number;
	}): number => call("showMessageBox", p),
	/** Not in Electrobun, up to accessibilityDisplay. The user's languages, the first one first; a name like en_US. */
	systemLocale: (): { languages: string[]; locale: string; country: string | null } => call("systemLocale"),
	/** null when the system can't tell. */
	networkOnline: (): boolean | null => call("networkOnline"),
	/** `steal` also takes the keyboard from the app that has it. */
	activateApp: (p: { steal?: boolean } = {}): void => void call("activateApp", p),
	hideApp: (): void => void call("hideApp"),
	showApp: (): void => void call("showApp"),
	appState: (): { active: boolean; hidden: boolean } => call("appState"),
	/** SystemAppearance.onChange also tells when one of these changes. */
	accessibilityDisplay: (): { reducedTransparency: boolean; differentiateWithoutColor: boolean; invertedColors: boolean } => {
		const { flags } = call("electrobunGetSystemAppearance") as { flags: number };
		return { reducedTransparency: !!(flags & 16), differentiateWithoutColor: !!(flags & 32), invertedColors: !!(flags & 64) };
	},
	/** Not in Electrobun: showMessageBox with a checkbox. */
	messageBoxWithCheckbox: (p: {
		type: string; title: string; message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number;
		checkboxLabel: string; checkboxChecked: boolean;
	}): { response: number; checked: boolean } => call("messageBoxWithCheckbox", p),
	showNotification: (p: NormalizedNotificationOptions): void => {
		if (!call<boolean>("showNotificationWithOptions", p)) throw new Error("Native notification request was not accepted");
	},
	// Not in Electrobun. A notification that the app closes sends no "notification-closed"; one that the user dismisses does.
	closeNotification: (p: { id: string }): void => void call("closeNotification", p),
	systemBeep: (): void => void call("systemBeep"),
	/** Seconds since the last input. */
	systemIdleTime: (): number => call("systemIdleTime"),
	/** The look of the app's own windows and menus. SystemAppearance goes on telling the system's. */
	setAppAppearance: (p: { source: "system" | "light" | "dark" }): void => void call("setAppAppearance", p),
	hasScreenCaptureAccess: (): boolean => call("hasScreenCaptureAccess"),
	requestScreenCaptureAccess: (): boolean => call("requestScreenCaptureAccess"),

	/** The user's home folder, and the folder for temporary files. */
	userFolders: (): { home: string; temp: string } => call("userFolders"),

	clipboardReadText: (): string | null => call("clipboardReadText"),
	clipboardWriteText: (p: { text: string }): void => void call("clipboardWriteText", p),
	clipboardReadImage: (): Uint8Array | null => {
		const image = attemptBytes(() => bytes("clipboardReadImage"));
		return image.status === "ok" ? image.value : null;
	},
	clipboardWriteImage: ({ pngData }: { pngData: Uint8Array }): void => void bytes("clipboardWriteImage", {}, pngData),
	clipboardClear: (): void => void call("clipboardClear"),
	clipboardAvailableFormats: (): string[] => call("clipboardAvailableFormats"),
};

/** Writes the state to `out` and answers Electrobun's status number, for loginItem(). */
function login(name: string, args: object, out: Uint32Array): number {
	try {
		out[0] = call<{ state: number }>(name, args).state;
		return 0;
	} catch (error) {
		// The user may have to approve it. Core reads the state again for that.
		const current = attemptState();
		if (current !== undefined) out[0] = current;
		return statuses.indexOf((error as { status: typeof statuses[number] }).status);
	}
}
function attemptState(): number | undefined {
	try { return call<{ state: number }>("electrobunGetLoginItem").state; } catch { return undefined; }
}
export const loginItemNative = {
	get: (out: Uint32Array): number => login("electrobunGetLoginItem", {}, out),
	set: (enabled: boolean, out: Uint32Array): number => login("electrobunSetLoginItem", { enabled }, out),
};

export const trayControls = createTrayControls(core);
export const clipboard = createClipboard(core);
export const fileDrag = createFileDrag(core);
const saveDialogs = createSaveDialogs(core);
export const { saveAs, saveDialog, saveDialogSync } = saveDialogs;

type OpenOptions = Parameters<typeof desktopRequest.openFileDialog>[0] & { noResolveAliases?: boolean };
type AlertOptions = Parameters<typeof desktopRequest.showMessageBox>[0] & { checkboxLabel?: string; checkboxChecked: boolean };
type AlertAnswer = { response: number; checked: boolean };
const panels = new Map<string, { window: number; finish(result?: unknown): void }>();

/** One token per native sheet. Its owner going away has the same result as Cancel. */
function panel<T>(name: string, window: number, options: object, cancelled: T, signal?: AbortSignal): Promise<T> {
	if (signal?.aborted) return Promise.resolve(cancelled);
	if (signal && (typeof signal.addEventListener !== "function" || typeof signal.removeEventListener !== "function")) throw new TypeError("Expected an AbortSignal");
	const { token } = call<{ token: string }>(name, { ...options, window });
	return new Promise((resolve) => {
		const abort = () => finish();
		function finish(result?: unknown) {
			if (!panels.delete(token)) return;
			signal?.removeEventListener("abort", abort);
			if (result === undefined) status("cancelPanel", { token });
			resolve(result === undefined ? cancelled : result as T);
		}
		panels.set(token, { window, finish });
		signal?.addEventListener("abort", abort, { once: true });
	});
}

export const openFilePanel = (window: number, options: OpenOptions) => panel<string[]>("openFilePanel", window, options, []);
export const messagePanel = (window: number, options: AlertOptions, signal?: AbortSignal) =>
	panel<AlertAnswer>("messagePanel", window, options, { response: -1, checked: options.checkboxChecked }, signal);

on("panel-ready", ({ token, result }) => panels.get(token)?.finish(result));

on("tray-activated", trayControls.dispatch);
on("save-as-ready", ({ token }) => saveDialogs.ready(token));
on("file-drop-ready", ({ id }) => fileDrag.dropReady(id));
on("drag-files-ready", ({ token }) => fileDrag.dragReady(token));
on("windowClose", ({ id }) => {
	saveDialogs.close(id);
	for (const panel of panels.values()) if (panel.window === id) panel.finish();
});

/** Call when a view is gone. */
export const desktopViewClosed = (id: number): void => fileDrag.close(id);

function watch(type: string, setter: string): SetHandler {
	let stop: (() => void) | undefined;
	return (handler) => {
		const result = status(setter, { enabled: handler !== null });
		if (result === "ok") {
			stop?.();
			stop = handler ? on(type, handler) : undefined;
		}
		return result;
	};
}

const power = createPower(core, watch("power-changed", "electrobunSetPowerEventHandler"));
export const Power = {
	/** Unknown fields are null. Returns null when the system has no power data. */
	getState: power.getState,
	/** Later state changes, sleep and wake. Returns a function that stops, or null when the system has no such events. */
	onEvent: power.onEvent,
	/** Keeps the system or the display awake until `release` is called or the app quits. */
	acquireSleepInhibitor: power.acquireSleepInhibitor,
};

const appearance = createSystemAppearance(core, watch("system-appearance-changed", "electrobunSetSystemAppearanceChangeHandler"));
export const SystemAppearance = {
	/** Read system preferences without applying an app theme. Null if unavailable. */
	get: appearance.get,
	/** Later changes. Returns a function that stops, or null if unavailable. */
	onChange: appearance.onChange,
};

export const Secrets = createSecrets(core);

export const GlobalShortcut = createGlobalShortcuts({
	install(dispatch) {
		call("setGlobalShortcutCallback", { enabled: true });
		return on("global-shortcut", ({ accelerator }) => dispatch(accelerator));
	},
	register: (accelerator) => call("registerGlobalShortcut", { accelerator }),
	unregister: (accelerator) => call("unregisterGlobalShortcut", { accelerator }),
	unregisterAll: () => void call("unregisterAllGlobalShortcuts"),
	isRegistered: (accelerator) => call("isGlobalShortcutRegistered", { accelerator }),
});

const menuEvents = { "menu-will-show": "will-show", "menu-will-close": "will-close", "context-menu-closed": "done" } as const;
/**
 * Not in Electrobun: menus with a number open and close. JavaScript stands still while a menu is open, so all of it comes
 * after the menu has closed. "done" comes once for every context menu with a number, also when it
 * could not open. Returns a function that stops.
 */
export function onMenuEvent(callback: (menu: number, event: "will-show" | "will-close" | "done") => void): () => void {
	const stops = Object.entries(menuEvents).map(([type, event]) => on(type, ({ menu }) => callback(menu, event)));
	return () => { for (const stop of stops) stop(); };
}

/** Not in Electrobun: when the user dismisses a notification that was shown after this call. Returns a function that stops. */
export function onNotificationClose(callback: (closed: { id: string; data?: unknown }) => void): () => void {
	call("setNotificationCloseHandler", { enabled: true });
	return on("notification-closed", ({ type: _type, ...closed }) => callback(closed as { id: string; data?: unknown }));
}

/** Not in Electrobun: when the app becomes active, or stops being it. Returns a function that stops. */
export function onAppActive(callback: (active: boolean) => void): () => void {
	call("setAppActiveHandler", { enabled: true });
	return on("app-active-changed", ({ active }) => callback(active as boolean));
}

/** Bit 0 is the options of a notification, bit 1 its clicks. */
export const hasNotificationCallbacks = (): boolean => call<number>("notificationCapabilities") === 3;

const { app, tray } = electrobunEventEmitter.events;

function menuClick(type: string, send: (event: CoreEvent, clicked: { action: string; data: unknown }) => void) {
	on(type, (event) => {
		const { action, data, stale } = deserializeMenuAction(event.action);
		// A click on a menu that has been replaced since.
		if (!stale) send(event, { action, data });
	});
}
menuClick("tray-clicked", ({ id }, clicked) => {
	const event = tray.trayClicked({ id, ...clicked });
	// Per-tray listeners first: a throwing global listener must not
	// starve the handler the application registered via Tray.on().
	electrobunEventEmitter.emitEvent(event, id);
	electrobunEventEmitter.emitEvent(event);
});
menuClick("application-menu-clicked", ({ id }, clicked) => electrobunEventEmitter.emitEvent(app.applicationMenuClicked({ id, ...clicked })));
menuClick("context-menu-clicked", (_event, clicked) => electrobunEventEmitter.emitEvent(app.contextMenuClicked(clicked)));
menuClick("dock-menu-clicked", (_event, clicked) => electrobunEventEmitter.emitEvent(app.dockMenuClicked(clicked)));

on("notification-clicked", ({ type: _type, ...data }) =>
	electrobunEventEmitter.emitEvent(app.notificationClicked(data as Parameters<typeof app.notificationClicked>[0])));
call("setNotificationHandler", { enabled: true });

// Open dialogs and drags end with "closed".
beforeStop(() => {
	fileDrag.stop();
	saveDialogs.stop();
	for (const panel of panels.values()) panel.finish();
	power.stop();
	appearance.stop();
	trayControls.stop();
});
