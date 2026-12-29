// Windows, displays, launch events and the end of the program, on core. After Electrobun's proc/native.ts, MIT; see
// package/NOTICE.md. The names and errors are Electrobun's.
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { bytes, call, lastError, on, status } from "./core.ts";
import { statuses } from "./coreStatus.ts";
import { claimInstance, releaseInstance, watchLaunchEvents, type InstanceOptions } from "./launch.ts";
import { quit } from "./quit.ts";
import { check, createWindowControls, displayObserver } from "./windowDisplay.ts";

export interface Rectangle { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }
export interface Display {
	id: number;
	bounds: Rectangle;
	workArea: Rectangle;
	scaleFactor: number;
	isPrimary: boolean;
}

/** Electrobun's status number. */
const code = (name: string, args?: object): number => statuses.indexOf(status(name, args));

type Win = { winId: number };
export type WindowStyle = Partial<Record<
	"Borderless" | "Titled" | "Closable" | "Miniaturizable" | "Resizable" | "UnifiedTitleAndToolbar" | "FullScreen" |
	"FullSizeContentView" | "UtilityWindow" | "DocModalWindow" | "NonactivatingPanel" | "HUDWindow", boolean>>;
export type CreateWindow = {
	url?: string | null;
	title: string;
	frame: Rectangle;
	styleMask: WindowStyle;
	titleBarStyle: string;
	transparent: boolean;
	hidden?: boolean;
	activate?: boolean;
	centered?: boolean;
	trafficLightOffset?: Point;
};

const isOpen = (id: number): boolean => call("getWindowPointer", { id }) !== null;

/** Runs a window function. Throws Electrobun's text when the window is gone. */
function act<T extends Win>(name: string, what: string, { winId, ...rest }: T): void {
	if (!isOpen(winId)) throw `Can't ${what}. Window no longer exists`;
	call(name, { id: winId, ...rest });
}

/** Reads from a window, or answers `closed` when it is gone. */
const read = <T>(name: string, id: number, closed: T): T => isOpen(id) ? call<T>(name, { id }) : closed;

export const windowRequest = {
	createWindow({ title, frame, styleMask, titleBarStyle, transparent, hidden = false, activate = true, centered = false, trafficLightOffset = { x: 0, y: 0 } }: CreateWindow): number {
		const id = call<number>("createWindow", {
			...frame, title, titleBarStyle, transparent, hidden, activate, centered,
			styleMask: call("getWindowStyle", styleMask),
			trafficLightOffsetX: trafficLightOffset.x,
			trafficLightOffsetY: trafficLightOffset.y,
			shouldClose: true,
		});
		if (!id) throw lastError() || "Failed to create window";
		return id;
	},
	/** A window's handle is its id. */
	getWindowPointer: ({ winId }: Win): number | null => call("getWindowPointer", { id: winId }),
	setTitle: (p: Win & { title: string }) => act("setWindowTitle", "set window title", p),
	/** Does nothing when the window has closed already. */
	closeWindow: ({ winId }: Win): void => { if (isOpen(winId)) call("closeWindow", { id: winId }); },
	requestWindowClose: ({ winId }: Win): void => { if (isOpen(winId)) call("requestWindowClose", { id: winId }); },
	showWindow: ({ winId, activate = true }: Win & { activate?: boolean }) => act("showWindow", "show window", { winId, activate }),
	activateWindow: (p: Win) => act("activateWindow", "activate window", p),
	hideWindow: (p: Win) => act("hideWindow", "hide window", p),
	minimizeWindow: (p: Win) => act("minimizeWindow", "minimize window", p),
	restoreWindow: (p: Win) => act("restoreWindow", "restore window", p),
	maximizeWindow: (p: Win) => act("maximizeWindow", "maximize window", p),
	unmaximizeWindow: (p: Win) => act("unmaximizeWindow", "unmaximize window", p),
	setWindowFullScreen: (p: Win & { fullScreen: boolean }) => act("setWindowFullScreen", "set fullscreen", p),
	setWindowAlwaysOnTop: (p: Win & { alwaysOnTop: boolean }) => act("setWindowAlwaysOnTop", "set always on top", p),
	setWindowVisibleOnAllWorkspaces: (p: Win & { visibleOnAllWorkspaces: boolean }) =>
		act("setWindowVisibleOnAllWorkspaces", "set visible on all workspaces", p),
	setWindowPosition: (p: Win & Point) => act("setWindowPosition", "set window position", p),
	centerWindow: (p: Win) => act("centerWindow", "center window", p),
	setWindowButtonPosition: (p: Win & Point) => act("setWindowButtonPosition", "set window button position", p),
	setWindowSize: (p: Win & { width: number; height: number }) => act("setWindowSize", "set window size", p),
	setWindowFrame: (p: Win & Rectangle) => act("setWindowFrame", "set window frame", p),
	isWindowVisible: ({ winId }: Win): boolean => call("isWindowVisible", { id: winId }),
	isWindowMinimized: ({ winId }: Win): boolean => call("isWindowMinimized", { id: winId }),
	isWindowMaximized: ({ winId }: Win): boolean => call("isWindowMaximized", { id: winId }),
	isWindowFullScreen: ({ winId }: Win): boolean => call("isWindowFullScreen", { id: winId }),
	isWindowAlwaysOnTop: ({ winId }: Win): boolean => call("isWindowAlwaysOnTop", { id: winId }),
	isWindowVisibleOnAllWorkspaces: ({ winId }: Win): boolean => call("isWindowVisibleOnAllWorkspaces", { id: winId }),
	getWindowButtonPosition: ({ winId }: Win): Point => read("getWindowButtonPosition", winId, { x: 0, y: 0 }),
	getWindowFrame: ({ winId }: Win): Rectangle => read("getWindowFrame", winId, { x: 0, y: 0, width: 0, height: 0 }),
	getWindowContentSize: ({ winId }: Win): { width: number; height: number } => read("getWindowContentSize", winId, { width: 0, height: 0 }),
	setExitOnLastWindowClosed: ({ enabled }: { enabled: boolean }): void => void call("setExitOnLastWindowClosed", { enabled }),
};

/** Closes a window whose construction failed. Nobody hears of it, and it doesn't quit the app. */
export const rollbackWindow = (id: number): void => void call("electrobunRollbackWindow", { id });

export const windowControls = createWindowControls(() => ({
	electrobunSetWindowContentLimits: (id, minWidth, minHeight, maxWidth, maxHeight) =>
		code("electrobunSetWindowContentLimits", { id, minWidth, minHeight, maxWidth, maxHeight }),
	electrobunSetWindowResizable: (id, enabled) => code("electrobunSetWindowResizable", { id, enabled }),
	electrobunSetWindowParent: (child, parent, modal) => code("electrobunSetWindowParent", { child, parent, modal }),
}));

const window = electrobunEventEmitter.events.window;

on("windowClose", ({ id }) => {
	const event = window.close({ id });
	// The window's own handlers run before the general ones. One that throws must not keep the general ones,
	// which drop the wrappers of the window and its views, from hearing that it closed.
	try {
		electrobunEventEmitter.emitEvent(event, id);
	} catch (error) {
		console.error(error);
	}
	electrobunEventEmitter.emitEvent(event);
});

on("windowShouldClose", ({ id }) => {
	const event = window.willClose({ id });
	// A handler that throws has not refused. Without this the window could never be closed.
	for (const specifier of [id, undefined]) {
		try {
			electrobunEventEmitter.emitEvent(event, specifier);
		} catch (error) {
			console.error(error);
		}
	}
	if (!event.responseWasSet || event.response?.allow !== false) windowRequest.closeWindow({ winId: id });
});

function forward<T extends { id: number }>(type: string, make: (data: T) => ReturnType<typeof window.focus>, pick: (event: any) => T): void {
	on(type, (e) => {
		const event = make(pick(e));
		electrobunEventEmitter.emitEvent(event);
		electrobunEventEmitter.emitEvent(event, e.id);
	});
}
forward("windowMove", window.move, ({ id, x, y }) => ({ id, x, y }));
forward("windowResize", window.resize, ({ id, x, y, width, height }) => ({ id, x, y, width, height }));
forward("windowFocus", window.focus, ({ id }) => ({ id }));
forward("windowBlur", window.blur, ({ id }) => ({ id }));

const getAllDisplays = (): Display[] => call("getAllDisplays");

const displayEvents = displayObserver((wake) => {
	stopDisplays?.();
	stopDisplays = undefined;
	const result = code("electrobunSetDisplayChangeHandler", { enabled: !!wake });
	if (wake && result === 0) stopDisplays = on("displayChange", wake);
	return result;
}, getAllDisplays);
let stopDisplays: (() => void) | undefined;

function geometry<T>(name: string, args: object): T {
	check(code(name, args));
	return call<T>(name, args);
}

export const Screen = {
	getPrimaryDisplay: (): Display => call("getPrimaryDisplay") ?? {
		id: 0,
		bounds: { x: 0, y: 0, width: 0, height: 0 },
		workArea: { x: 0, y: 0, width: 0, height: 0 },
		scaleFactor: 1,
		isPrimary: true,
	},
	getAllDisplays,
	/** Subscribe before taking the initial snapshot. Returns an unsubscribe function. */
	onDisplaysChanged: displayEvents.subscribe,
	/** Largest logical overlap or nearest display. Ties prefer the primary display. */
	bestDisplay: (rect: Rectangle, displays: readonly Display[] = getAllDisplays()): Display | null =>
		displays.length ? displays[geometry<number>("electrobunBestDisplay", { rect, displays })]! : null,
	/** Global logical coordinates to backing pixels relative to this display. */
	logicalToPhysical: (display: Display, rect: Rectangle): Rectangle => geometry("electrobunLogicalToPhysical", { display, rect }),
	/** Display-relative backing pixels to global logical coordinates. */
	physicalToLogical: (display: Display, rect: Rectangle): Rectangle => geometry("electrobunPhysicalToLogical", { display, rect }),
	getCursorScreenPoint: (): Point => call("getCursorScreenPoint"),
	/**
	 * A part of the desktop as RGBA pixels, one per point, rows from the top. Fractional origins go down to the grid.
	 * Null when the rectangle is invalid, or the system or the user doesn't allow it.
	 */
	captureRegion({ x, y, width, height }: Rectangle): Uint8Array | null {
		if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0)) return null;
		try {
			return bytes("captureScreenRegion", { x: Math.floor(x), y: Math.floor(y), width, height });
		} catch {
			return null;
		}
	},
	/** Bit 0 is the left button, bit 1 the right, bit 2 the middle. */
	getMouseButtons: (): bigint => BigInt(call<number>("getMouseButtons")),
};

// Core hands over one event at a time. One that didn't fit waits here for the next read.
let held: Uint8Array | undefined;
function readLaunchEvent(into: Uint8Array, capacity: number, length: Uint32Array): number {
	if (!held) {
		let event: unknown;
		try { event = call("electrobunReadLaunchEvent"); }
		catch (error) { return statuses.indexOf((error as { status: typeof statuses[number] }).status); }
		held = new TextEncoder().encode(JSON.stringify(event));
	}
	length[0] = held.length;
	if (held.length > capacity) return 7;
	into.set(held);
	held = undefined;
	return 0;
}

const launchWatcher = watchLaunchEvents(electrobunEventEmitter, (wake) => {
	const stop = on("launch", wake);
	if (status("electrobunSetLaunchWakeHandler", { enabled: true }) === "ok") return readLaunchEvent;
	stop();
	return undefined;
});

export const launchAPI = {
	get available(): boolean { return !!launchWatcher.attach(); },
	claim: (options: InstanceOptions): boolean => claimInstance(launchWatcher.attach() && {
		electrobunClaimInstance(request, _length, primary) {
			try {
				primary[0] = call("electrobunClaimInstance", JSON.parse(new TextDecoder().decode(request))) ? 1 : 0;
				return 0;
			} catch (error) {
				return statuses.indexOf((error as { status: typeof statuses[number] }).status);
			}
		},
		electrobunReleaseInstance: () => code("electrobunReleaseInstance"),
	}, options),
	release: (): void => releaseInstance({ electrobunClaimInstance: () => 4, electrobunReleaseInstance: () => code("electrobunReleaseInstance") }),
};

on("reopen", () => {
	call("setDockIconVisible", { visible: true });
	electrobunEventEmitter.emitEvent(electrobunEventEmitter.events.app.reopen({}));
});
call("setAppReopenHandler", { enabled: true });

on("quitRequested", () => void quit());
call("setQuitRequestedHandler", { enabled: true });
