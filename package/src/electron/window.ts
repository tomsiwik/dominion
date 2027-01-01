// BaseWindow, BrowserWindow, View and WebContentsView, on the SDK's windows and views.
// Electron's 'close' can be prevented and comes before; the SDK calls that one 'will-close', and its 'close' is Electron's 'closed'.
import { call } from "../sdks/main/proc/core.ts";
import electrobunEventEmitter from "../sdks/main/events/eventEmitter.ts";
import { windowControls, windowRequest, type WindowStyle } from "../sdks/main/proc/windowNative.ts";
import * as Dock from "../sdks/main/core/Dock.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { host } from "./host.ts";
import type { LoadFileOptions } from "./url.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";
import { WebContents, checkPreferences, type WebPreferences } from "./webContents.ts";

type Rect = { x: number; y: number; width: number; height: number };
const destroyed = () => new TypeError("Object has been destroyed");
const round = ({ x, y, width, height }: Rect): Rect => ({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });

export class View extends EventEmitter {
	#bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
	#visible = true;
	#parent?: View;
	children: View[] = [];
	/** Set on the content view of a window. */
	window?: BaseWindow;

	/** The window this view is in now. */
	protected get place(): BaseWindow | undefined { return this.window ?? this.#parent?.place; }
	protected get origin(): { x: number; y: number } {
		if (!this.#parent) return { x: 0, y: 0 };
		const { x, y } = this.#parent.origin;
		return { x: x + this.#bounds.x, y: y + this.#bounds.y };
	}
	protected get shown(): boolean { return this.#visible && (this.#parent ? this.#parent.shown : !!this.window); }
	/** Throws when the view, or one below it, can't be in this window. Asked before the tree changes. */
	protected fits(place: BaseWindow | undefined): void { for (const child of this.children) child.fits(place); }
	/** Brings what the system shows in line. Views with a page have their own. */
	protected sync(): void { for (const child of this.children) child.sync(); }

	addChildView(view: View, index = this.children.length): void {
		if (!(view instanceof View)) throw new TypeError("addChildView needs a View");
		if (view === this || view.window) throw new Error("The view can't be a child of this one");
		if (index !== this.children.length && !this.children.includes(view)) unsupported("View.addChildView with an index", "a new view goes on top");
		view.fits(this.place);
		view.#parent?.removeChildView(view);
		view.#parent = this;
		this.children = [...this.children, view];
		view.sync();
	}
	removeChildView(view: View): void {
		if (!this.children.includes(view)) return;
		this.children = this.children.filter((child) => child !== view);
		view.sync();
		view.#parent = undefined;
		view.sync();
	}
	getBounds(): Rect { return { ...this.#bounds }; }
	setBounds(bounds: Rect, options?: { animate?: unknown }): void {
		if (options?.animate) unsupported("View.setBounds with animate");
		this.#bounds = round({ ...this.#bounds, ...bounds });
		this.sync();
		this.emit("bounds-changed");
	}
	getVisible(): boolean { return this.#visible; }
	setVisible(visible: boolean): void { this.#visible = !!visible; this.sync(); }
}
complete(View, "View", ["bounds-changed"], true);

/** Where the page of a WebContentsView has its view. It is made in the first window the WebContentsView comes into, and stays there. */
export type Seat = { at: "nowhere" } | { at: "placed"; window: object; hidden: boolean };
export type SeatEvent = { type: "place"; window: object } | { type: "hide"; hidden: boolean };
/** Every legal step. Any other pair changes nothing. */
export function seatAfter(seat: Seat, event: SeatEvent): Seat {
	if (event.type === "place") return seat.at === "nowhere" ? { at: "placed", window: event.window, hidden: false } : seat;
	return seat.at === "placed" && seat.hidden !== event.hidden ? { ...seat, hidden: event.hidden } : seat;
}

export class WebContentsView extends View {
	#webContents: WebContents;
	get webContents(): WebContents { return this.#webContents; }
	#seat: Seat = { at: "nowhere" };
	constructor(options: { webPreferences?: WebPreferences; webContents?: WebContents } = {}) {
		super();
		if (options.webContents) unsupported("new WebContentsView: the option 'webContents'");
		this.#webContents = new WebContents(options.webPreferences ?? {}, "", "new WebContentsView");
	}
	protected override fits(place: BaseWindow | undefined): void {
		super.fits(place);
		if (place && this.#seat.at === "placed" && place !== this.#seat.window && !this.webContents.isDestroyed()) unsupported("Moving a WebContentsView to another window");
	}
	protected override sync(): void {
		super.sync();
		const place = this.place, { webContents } = this;
		if (webContents.isDestroyed()) return;
		this.fits(place);
		if (place && this.#seat.at === "nowhere") {
			const { width, height } = this.getBounds();
			try {
				webContents.attach({ windowId: place.id, frame: { ...this.origin, width: width || 1, height: height || 1 }, autoResize: false });
			} catch (error) {
				// Half a view can't be made whole by trying again.
				WebContents.gone(webContents);
				throw error;
			}
			this.#seat = seatAfter(this.#seat, { type: "place", window: place });
			BaseWindow.seat(place, webContents);
		}
		const seat = this.#seat;
		if (seat.at === "nowhere") return;
		const { id } = webContents;
		const { width, height } = this.getBounds();
		// A view without a size shows nothing. Core takes no empty frame.
		const hidden = !place || !this.shown || !width || !height;
		if (!hidden) call("resizeWebview", { id, ...this.origin, width, height });
		if (hidden === seat.hidden) return;
		call("webviewSetHidden", { id, hidden });
		this.#seat = seatAfter(seat, { type: "hide", hidden });
	}
}
complete(WebContentsView, "WebContentsView", [], true);

export interface WindowOptions {
	width?: number; height?: number; x?: number; y?: number; useContentSize?: boolean; center?: boolean;
	minWidth?: number; minHeight?: number; maxWidth?: number; maxHeight?: number;
	movable?: boolean; hasShadow?: boolean; opacity?: number;
	resizable?: boolean; minimizable?: boolean; closable?: boolean; alwaysOnTop?: boolean; fullscreen?: boolean;
	title?: string; show?: boolean; frame?: boolean; parent?: BaseWindow | null; modal?: boolean; transparent?: boolean;
	backgroundColor?: string; titleBarStyle?: "default" | "hidden" | "hiddenInset"; trafficLightPosition?: { x: number; y: number };
	webPreferences?: WebPreferences;
	[option: string]: unknown;
}
const used = new Set([
	"width", "height", "x", "y", "useContentSize", "center", "minWidth", "minHeight", "maxWidth", "maxHeight", "resizable", "minimizable", "closable", "alwaysOnTop",
	"movable", "hasShadow", "opacity", "fullscreen", "title", "show", "frame", "parent", "modal", "transparent", "backgroundColor", "titleBarStyle", "trafficLightPosition", "webPreferences",
	// Electron ignores these on macOS too.
	"icon", "autoHideMenuBar", "darkTheme", "thickFrame", "backgroundMaterial",
]);
/** What is so anyway. Any other value throws. */
const fixed: Record<string, unknown> = {
	maximizable: true, focusable: true, fullscreenable: true, kiosk: false, simpleFullscreen: false, skipTaskbar: false,
	roundedCorners: true, acceptFirstMouse: false, disableAutoHideCursor: false, enableLargerThanScreen: false, paintWhenInitiallyHidden: true, hiddenInMissionControl: false, zoomToPageWidth: false,
};
function checkOptions(api: string, options: WindowOptions): void {
	for (const [name, value] of Object.entries(options)) {
		if (value === undefined || used.has(name) || (Object.hasOwn(fixed, name) && fixed[name] === value)) continue;
		unsupported(`${api}: the option '${name}'`);
	}
	if (options.titleBarStyle && !["default", "hidden", "hiddenInset"].includes(options.titleBarStyle)) unsupported(`${api}: titleBarStyle '${options.titleBarStyle}'`);
	if (options.modal && !options.parent) throw new Error("A modal window needs a parent");
}
const color = (value: string): string => {
	if (typeof value !== "string" || !/^[#a-z0-9(),.%\s/-]*$/i.test(value)) throw new TypeError("The color must be a CSS color");
	// Electron writes the alpha first, CSS last.
	return value.replace(/^#([0-9a-f]{2})([0-9a-f]{6})$/i, "#$2$1").replace(/^#([0-9a-f])([0-9a-f]{3})$/i, "#$2$1");
};

/** A window is open, with or without the keyboard, until it is gone. */
export type Life = { at: "open"; focused: boolean } | { at: "gone" };
export type LifeEvent = "focus" | "blur" | "gone";
/** Every legal step. Any other pair changes nothing. */
export function lifeAfter(life: Life, event: LifeEvent): Life {
	if (life.at === "gone") return life;
	if (event === "gone") return { at: "gone" };
	const focused = event === "focus";
	return life.focused === focused ? life : { at: "open", focused };
}

/** Every open window by id. */
export const windows = new Map<number, BaseWindow>();
/** app.ts listens here. */
export const windowEvents = new EventEmitter();

export class BaseWindow extends EventEmitter {
	#id: number;
	get id(): number { return this.#id; }
	#content = new View();
	get contentView(): View { return this.#content; }
	set contentView(view: View) { this.setContentView(view); }
	#title: string;
	#life: Life = { at: "open", focused: false };
	get #gone(): boolean { return this.#life.at === "gone"; }
	/** The pages whose views were made in this window. A WebContentsView that was taken out of it since still has its view here. */
	#pages = new Set<WebContents>();
	#limits: [number, number, number, number] = [0, 0, 0, 0];
	#background: string;
	#modal: boolean;
	#parent: BaseWindow | null = null;
	#buttons: { x: number; y: number } | null = null;

	constructor(options: WindowOptions = {}, api = "BaseWindow") {
		super();
		if (!host.isReady()) throw new Error(`Cannot create ${api} before app is ready`);
		checkOptions(`new ${api}`, options);
		const { width = 800, height = 600, x, y, show = true, resizable = true, closable = true, minimizable = true, transparent = false, title = host.appName() } = options;
		const background = color(options.backgroundColor ?? "");
		// Without a frame there is no title bar, as with "hidden", which keeps the buttons in Electron: those are placed below.
		const bare = options.frame === false, inset = !bare && (options.titleBarStyle === "hidden" || options.titleBarStyle === "hiddenInset");
		const styleMask: WindowStyle = {
			Titled: !bare, Closable: closable, Miniaturizable: minimizable, Resizable: resizable, Borderless: false, UnifiedTitleAndToolbar: false, FullScreen: false,
			FullSizeContentView: bare || inset, UtilityWindow: false, DocModalWindow: false, NonactivatingPanel: false, HUDWindow: false,
		};
		const centered = options.center === true || x === undefined || y === undefined;
		const id = windowRequest.createWindow({
			title, frame: { x: x ?? 0, y: y ?? 0, width, height }, styleMask, titleBarStyle: bare ? "hidden" : inset ? "hiddenInset" : "default",
			transparent, hidden: true, activate: false, centered,
		});
		this.#id = id;
		this.#title = title;
		this.#background = background;
		this.#modal = !!options.modal;
		this.contentView.window = this;
		windows.set(id, this);
		try {
			// Core counts only the content, Electron the whole window.
			if (!options.useContentSize && !bare && !inset) windowRequest.setWindowSize({ winId: id, width, height });
			if (centered) windowRequest.centerWindow({ winId: id });
			const { minWidth = 0, minHeight = 0, maxWidth = 0, maxHeight = 0 } = options;
			if (minWidth || minHeight) this.setMinimumSize(minWidth, minHeight);
			if (maxWidth || maxHeight) this.setMaximumSize(maxWidth, maxHeight);
			if (options.trafficLightPosition) this.setWindowButtonPosition(options.trafficLightPosition);
			if (options.parent) this.setParentWindow(options.parent);
			if (options.movable !== undefined) this.setMovable(options.movable);
			if (options.hasShadow !== undefined) this.setHasShadow(options.hasShadow);
			if (options.opacity !== undefined) this.setOpacity(options.opacity);
			if (options.alwaysOnTop) this.setAlwaysOnTop(true);
			this.#listen();
		} catch (error) {
			// Nobody has the window yet, so nobody could close it. For the app it never was: no 'closed'.
			BaseWindow.#end(this);
			windowRequest.closeWindow({ winId: id });
			throw error;
		}
		// A subclass has more to set up before anybody sees the window.
		if (show && new.target === BaseWindow) this.show();
	}

	#state = { minimized: false, maximized: false, fullScreen: false };
	/** Core has no event for these, so they are compared after every call and event that can change them. */
	#changed(): void {
		if (this.#gone) return;
		const was = this.#state, now = this.#state = { minimized: this.isMinimized(), maximized: this.isMaximized(), fullScreen: this.isFullScreen() };
		if (was.minimized !== now.minimized) this.emit(now.minimized ? "minimize" : "restore", event());
		if (was.maximized !== now.maximized) this.emit(now.maximized ? "maximize" : "unmaximize", event());
		if (was.fullScreen !== now.fullScreen) this.emit(now.fullScreen ? "enter-full-screen" : "leave-full-screen", event());
	}
	#listen(): void {
		const on = (name: string, run: (data: any, e: any) => void) => electrobunEventEmitter.on(`${name}-${this.id}`, (e: any) => run(e.data, e));
		on("will-close", (_data, e) => {
			const sent = event();
			// A listener that throws leaves the window open, like one that prevents.
			let stays = true;
			try {
				this.emit("close", sent);
				stays = sent.defaultPrevented;
			} finally {
				if (stays) e.response = { allow: false };
				// A window that was destroyed in its listener doesn't stay, whatever the listener said.
				if (stays && !this.#gone) windowEvents.emit("kept");
			}
		});
		on("close", () => BaseWindow.gone(this));
		on("focus", () => { this.#life = lifeAfter(this.#life, "focus"); this.emit("focus", event()); windowEvents.emit("focus", this); this.#changed(); });
		on("blur", () => { this.#life = lifeAfter(this.#life, "blur"); this.emit("blur", event()); windowEvents.emit("blur", this); this.#changed(); });
		on("move", () => { this.emit("move", event()); this.emit("moved", event()); });
		on("resize", () => { this.emit("resize", event()); this.#changed(); });
	}
	/** The one way out of `windows`. */
	static #end(w: BaseWindow): void {
		w.#life = lifeAfter(w.#life, "gone");
		windows.delete(w.id);
		for (const name of ["will-close", "close", "focus", "blur", "move", "resize"]) electrobunEventEmitter.removeAllListeners(`${name}-${w.id}`);
	}
	/** A page whose view is made in this window ends with it. */
	static seat(w: BaseWindow, contents: WebContents): void { w.#pages.add(contents); }
	static gone(w: BaseWindow): void {
		if (w.#gone) return;
		BaseWindow.#end(w);
		for (const contents of w.#pages) WebContents.gone(contents);
		w.emit("closed");
		windowEvents.emit("closed");
	}

	static getAllWindows(): BaseWindow[] { return [...windows.values()]; }
	static getFocusedWindow(): BaseWindow | null { return [...windows.values()].find((w) => w.#life.at === "open" && w.#life.focused) ?? null; }
	static fromId(id: number): BaseWindow | null { return windows.get(id) ?? null; }

	/** For the SDK's calls. Throws once the window is gone. */
	get #win(): { winId: number } {
		if (this.#gone) throw destroyed();
		return { winId: this.id };
	}
	getContentView(): View { return this.#content; }
	setContentView(view: View): void {
		void this.#win;
		if (!(view instanceof View)) throw new TypeError("The content view must be a View");
		if (view === this.#content) return;
		if (this.#content.children.length || view instanceof WebContentsView) unsupported("BaseWindow.setContentView", "add the view to contentView instead");
		this.#content.window = undefined;
		this.#content = view;
		view.window = this;
		view.setBounds(view.getBounds());
	}
	isDestroyed(): boolean { return this.#gone; }
	close(): void { windowRequest.requestWindowClose(this.#win); }
	destroy(): void {
		if (this.#gone) return;
		BaseWindow.gone(this);
		windowRequest.closeWindow({ winId: this.id });
	}
	#appear(activate: boolean): void {
		const hidden = !windowRequest.isWindowVisible(this.#win);
		windowRequest.showWindow({ ...this.#win, activate });
		if (hidden) this.emit("show", event());
	}
	show(): void { this.#appear(true); }
	showInactive(): void { this.#appear(false); }
	hide(): void {
		const shown = this.isVisible();
		windowRequest.hideWindow(this.#win);
		if (shown) this.emit("hide", event());
	}
	isVisible(): boolean { return windowRequest.isWindowVisible(this.#win); }
	focus(): void { windowRequest.activateWindow(this.#win); }
	isFocused(): boolean { void this.#win; return this.#life.at === "open" && this.#life.focused; }
	minimize(): void { windowRequest.minimizeWindow(this.#win); this.#changed(); }
	isMinimized(): boolean { return windowRequest.isWindowMinimized(this.#win); }
	restore(): void {
		if (this.isMinimized()) { windowRequest.restoreWindow(this.#win); this.#changed(); }
		else if (this.isMaximized()) this.unmaximize();
	}
	maximize(): void { windowRequest.maximizeWindow(this.#win); this.#changed(); }
	unmaximize(): void { windowRequest.unmaximizeWindow(this.#win); this.#changed(); }
	isMaximized(): boolean { return windowRequest.isWindowMaximized(this.#win); }
	setFullScreen(on: boolean): void {
		if (on === this.isFullScreen()) return;
		windowRequest.setWindowFullScreen({ ...this.#win, fullScreen: !!on });
		this.#changed();
	}
	isFullScreen(): boolean { return windowRequest.isWindowFullScreen(this.#win); }
	isNormal(): boolean { return !this.isMaximized() && !this.isMinimized() && !this.isFullScreen(); }
	setAlwaysOnTop(on: boolean, level?: string, relative?: number): void {
		if ((level && level !== "floating") || relative) unsupported(`BaseWindow.setAlwaysOnTop with the level '${level}'`);
		const was = this.isAlwaysOnTop();
		windowRequest.setWindowAlwaysOnTop({ ...this.#win, alwaysOnTop: !!on });
		if (was !== !!on) this.emit("always-on-top-changed", event(), !!on);
	}
	isAlwaysOnTop(): boolean { return windowRequest.isWindowAlwaysOnTop(this.#win); }
	setVisibleOnAllWorkspaces(on: boolean, options: object = {}): void {
		refuseOptions("BaseWindow.setVisibleOnAllWorkspaces", options, ["visibleOnFullScreen", "skipTransformProcessType"]);
		windowRequest.setWindowVisibleOnAllWorkspaces({ ...this.#win, visibleOnAllWorkspaces: !!on });
	}
	isVisibleOnAllWorkspaces(): boolean { return windowRequest.isWindowVisibleOnAllWorkspaces(this.#win); }

	getBounds(): Rect { return round(windowRequest.getWindowFrame(this.#win)); }
	setBounds(bounds: Partial<Rect>, animate = false): void {
		if (animate) unsupported("BaseWindow.setBounds with animate");
		windowRequest.setWindowFrame({ ...this.#win, ...round({ ...this.getBounds(), ...bounds }) });
	}
	getSize(): [number, number] { const { width, height } = this.getBounds(); return [width, height]; }
	setSize(width: number, height: number, animate = false): void {
		if (animate) unsupported("BaseWindow.setSize with animate");
		windowRequest.setWindowSize({ ...this.#win, width: Math.round(width), height: Math.round(height) });
	}
	getPosition(): [number, number] { const { x, y } = this.getBounds(); return [x, y]; }
	setPosition(x: number, y: number, animate = false): void {
		if (animate) unsupported("BaseWindow.setPosition with animate");
		windowRequest.setWindowPosition({ ...this.#win, x: Math.round(x), y: Math.round(y) });
	}
	getContentSize(): [number, number] { const { width, height } = windowRequest.getWindowContentSize(this.#win); return [Math.round(width), Math.round(height)]; }
	setContentSize(width: number, height: number, animate = false): void {
		const [w, h] = this.getSize(), [cw, ch] = this.getContentSize();
		this.setSize(width + w - cw, height + h - ch, animate);
	}
	/** The title bar is above the content; the sides have no border. */
	getContentBounds(): Rect {
		const { x, y, height: outer } = this.getBounds(), [width, height] = this.getContentSize();
		return { x, y: y + outer - height, width, height };
	}
	setContentBounds(bounds: Rect, animate = false): void {
		const now = this.getBounds(), inner = this.getContentBounds();
		this.setBounds({ x: bounds.x, y: bounds.y - (inner.y - now.y), width: bounds.width + now.width - inner.width, height: bounds.height + now.height - inner.height }, animate);
	}
	center(): void { windowRequest.centerWindow(this.#win); }
	#limit(): void {
		const [minWidth, minHeight, maxWidth, maxHeight] = this.#limits, [w, h] = this.getSize(), [cw, ch] = this.getContentSize();
		// Core limits the content, Electron the whole window.
		const inner = (v: number, more: number) => v ? Math.max(1, v - more) : 0;
		windowControls.setContentLimits(this.id, { minWidth: inner(minWidth, w - cw), minHeight: inner(minHeight, h - ch), maxWidth: inner(maxWidth, w - cw), maxHeight: inner(maxHeight, h - ch) });
	}
	setMinimumSize(width: number, height: number): void { void this.#win; this.#limits.splice(0, 2, width, height); this.#limit(); }
	getMinimumSize(): number[] { return this.#limits.slice(0, 2); }
	setMaximumSize(width: number, height: number): void { void this.#win; this.#limits.splice(2, 2, width, height); this.#limit(); }
	getMaximumSize(): number[] { return this.#limits.slice(2); }

	setTitle(title: string): void { windowRequest.setTitle({ ...this.#win, title: this.#title = String(title) }); }
	getTitle(): string { void this.#win; return this.#title; }
	get title(): string { return this.getTitle(); }
	set title(title: string) { this.setTitle(title); }
	setResizable(on: boolean): void { windowControls.setResizable(this.#win.winId, !!on); }
	isResizable(): boolean { return call("isWindowResizable", { id: this.#win.winId }); }
	get resizable(): boolean { return this.isResizable(); }
	set resizable(on: boolean) { this.setResizable(on); }
	get fullScreen(): boolean { return this.isFullScreen(); }
	set fullScreen(on: boolean) { this.setFullScreen(on); }
	get visibleOnAllWorkspaces(): boolean { return this.isVisibleOnAllWorkspaces(); }
	set visibleOnAllWorkspaces(on: boolean) { this.setVisibleOnAllWorkspaces(on); }
	isMinimizable(): boolean { return call("isWindowMinimizable", { id: this.#win.winId }); }
	isClosable(): boolean { return call("isWindowClosable", { id: this.#win.winId }); }
	isModal(): boolean { void this.#win; return this.#modal; }
	get closable(): boolean { return this.isClosable(); }
	set closable(on: boolean) { this.setClosable(on); }
	get minimizable(): boolean { return this.isMinimizable(); }
	set minimizable(on: boolean) { this.setMinimizable(on); }
	isMovable(): boolean { return call("isWindowMovable", { id: this.#win.winId }); }
	isFocusable(): boolean { void this.#win; return true; }
	isEnabled(): boolean { void this.#win; return true; }
	hasShadow(): boolean { return call("hasWindowShadow", { id: this.#win.winId }); }
	getOpacity(): number { return call("getWindowOpacity", { id: this.#win.winId }); }
	setOpacity(opacity: number): void {
		if (!Number.isFinite(opacity)) throw new TypeError("Opacity must be a finite number");
		call("setWindowOpacity", { id: this.#win.winId, opacity });
	}
	isKiosk(): boolean { void this.#win; return false; }
	isSimpleFullScreen(): boolean { void this.#win; return false; }
	isDocumentEdited(): boolean { return call("isWindowDocumentEdited", { id: this.#win.winId }); }
	isContentProtected(): boolean { void this.#win; return false; }
	getRepresentedFilename(): string { return call("getWindowRepresentedFilename", { id: this.#win.winId }); }
	setRepresentedFilename(path: string): void {
		if (typeof path !== "string" || path.includes("\0")) throw new TypeError("Expected a file path");
		call("setWindowRepresentedFilename", { id: this.#win.winId, path });
	}
	get representedFilename(): string { return this.getRepresentedFilename(); }
	set representedFilename(path: string) { this.setRepresentedFilename(path); }
	isTabletMode(): boolean { return false; }
	/** macOS only zooms a window that can be resized. */
	isMaximizable(): boolean { return this.isResizable(); }
	isFullScreenable(): boolean { void this.#win; return true; }
	#same(api: string, on: boolean, now: boolean): void { if (!!on !== now) unsupported(`BaseWindow.${api}(${!!on})`); }
	setMovable(on: boolean): void { call("setWindowMovable", { id: this.#win.winId, enabled: !!on }); }
	setMinimizable(on: boolean): void { call("setWindowMinimizable", { id: this.#win.winId, enabled: !!on }); }
	setMaximizable(on: boolean): void { this.#same("setMaximizable", on, this.isMaximizable()); }
	setClosable(on: boolean): void { call("setWindowClosable", { id: this.#win.winId, enabled: !!on }); }
	setFullScreenable(on: boolean): void { this.#same("setFullScreenable", on, true); }
	setFocusable(on: boolean): void { this.#same("setFocusable", on, true); }
	setHasShadow(on: boolean): void { call("setWindowShadow", { id: this.#win.winId, enabled: !!on }); }
	setKiosk(on: boolean): void { this.#same("setKiosk", on, this.isKiosk()); }
	setSimpleFullScreen(on: boolean): void { this.#same("setSimpleFullScreen", on, this.isSimpleFullScreen()); }
	setDocumentEdited(on: boolean): void { call("setWindowDocumentEdited", { id: this.#win.winId, enabled: !!on }); }
	setContentProtection(on: boolean): void { this.#same("setContentProtection", on, this.isContentProtected()); }
	get movable(): boolean { return this.isMovable(); }
	set movable(on: boolean) { this.setMovable(on); }
	get maximizable(): boolean { return this.isMaximizable(); }
	set maximizable(on: boolean) { this.setMaximizable(on); }
	get fullScreenable(): boolean { return this.isFullScreenable(); }
	set fullScreenable(on: boolean) { this.setFullScreenable(on); }
	get focusable(): boolean { return this.isFocusable(); }
	set focusable(on: boolean) { this.setFocusable(on); }
	get shadow(): boolean { return this.hasShadow(); }
	set shadow(on: boolean) { this.setHasShadow(on); }
	get kiosk(): boolean { return this.isKiosk(); }
	set kiosk(on: boolean) { this.setKiosk(on); }
	get simpleFullScreen(): boolean { return this.isSimpleFullScreen(); }
	set simpleFullScreen(on: boolean) { this.setSimpleFullScreen(on); }
	get documentEdited(): boolean { return this.isDocumentEdited(); }
	set documentEdited(on: boolean) { this.setDocumentEdited(on); }
	/** Core doesn't tell the bounds from before a window was zoomed, minimized or full screen. */
	getNormalBounds(): Rect { return this.isNormal() ? this.getBounds() : unsupported("BaseWindow.getNormalBounds", "it isn't known while the window is maximized, minimized or full screen"); }
	/** Brings a visible window in front without the keyboard. */
	moveTop(): void { if (this.isVisible()) windowRequest.showWindow({ ...this.#win, activate: false }); }
	/** In the Dock, where the app has one bar for all windows. */
	setProgressBar(progress: number, options: { mode?: string } = {}): void {
		void this.#win;
		if (typeof progress !== "number" || Number.isNaN(progress)) throw new TypeError("progress must be a number");
		if (progress > 1) unsupported("BaseWindow.setProgressBar above 1", "the Dock has no bar without an amount");
		if (options.mode !== undefined && options.mode !== "normal" && options.mode !== "none") unsupported(`BaseWindow.setProgressBar with the mode '${options.mode}'`);
		if (!Dock.setProgress(progress < 0 || options.mode === "none" ? null : progress)) throw new Error("The Dock refused the progress");
	}
	setBackgroundColor(value: string): void { void this.#win; this.#background = color(value); this.painted(this.#background); }
	getBackgroundColor(): string { void this.#win; return this.#background || "#FFFFFF"; }
	protected painted(_color: string): void { unsupported("BaseWindow.setBackgroundColor", "only a BrowserWindow has a page to color"); }
	setWindowButtonPosition(at: { x: number; y: number } | null): void {
		if (!at) unsupported("BaseWindow.setWindowButtonPosition(null)");
		windowRequest.setWindowButtonPosition({ ...this.#win, x: at!.x, y: at!.y });
		this.#buttons = { x: at!.x, y: at!.y };
	}
	getWindowButtonPosition(): { x: number; y: number } | null { void this.#win; return this.#buttons; }
	setParentWindow(parent: BaseWindow | null): void {
		if (parent && !(parent instanceof BaseWindow)) throw new TypeError("The parent must be a window");
		windowControls.setParent(this.#win.winId, parent && { id: parent.#win.winId }, this.#modal);
		this.#parent = parent;
	}
	getParentWindow(): BaseWindow | null { void this.#win; return this.#parent && !this.#parent.#gone ? this.#parent : null; }
	getChildWindows(): BaseWindow[] { void this.#win; return [...windows.values()].filter((w) => w.#parent === this); }
}
const sent = [
	"always-on-top-changed", "blur", "close", "closed", "enter-full-screen", "focus", "hide", "leave-full-screen", "maximize", "minimize", "move", "moved", "resize", "restore", "show", "unmaximize",
];
complete(BaseWindow, "BaseWindow", sent, true);

export class BrowserWindow extends BaseWindow {
	#webContents!: WebContents;
	get webContents(): WebContents { return this.#webContents; }
	constructor(options: WindowOptions = {}) {
		// Before there is a window to take back.
		checkPreferences("new BrowserWindow", options.webPreferences ?? {});
		super(options, "BrowserWindow");
		let contents: WebContents;
		try {
			this.#webContents = contents = new WebContents(options.webPreferences ?? {}, this.background, "new BrowserWindow");
			BaseWindow.seat(this, contents);
			const [width, height] = this.getContentSize();
			contents.attach({ windowId: this.id, frame: { x: 0, y: 0, width: width || 1, height: height || 1 }, autoResize: true, transparent: options.transparent });
		} catch (error) {
			this.destroy();
			throw error;
		}
		contents.on("-title" as any, (title: string, page: { defaultPrevented: boolean }) => {
			const e = event();
			this.emit("page-title-updated", e, title, true);
			if (!e.defaultPrevented && !page.defaultPrevented && !this.isDestroyed()) this.setTitle(title);
		});
		contents.once("dom-ready", () => this.emit("ready-to-show", event()));
		windowEvents.emit("created", this);
		if (options.fullscreen) this.setFullScreen(true);
		if (options.show !== false) this.show();
	}
	private get background(): string { const now = this.getBackgroundColor(); return now === "#FFFFFF" ? "" : now; }
	protected override painted(color: string): void { WebContents.paint(this.webContents, color); }

	static override getAllWindows(): BrowserWindow[] { return BaseWindow.getAllWindows().filter((w) => w instanceof BrowserWindow) as BrowserWindow[]; }
	static override getFocusedWindow(): BrowserWindow | null { const w = BaseWindow.getFocusedWindow(); return w instanceof BrowserWindow ? w : null; }
	static override fromId(id: number): BrowserWindow | null { const w = windows.get(id); return w instanceof BrowserWindow ? w : null; }
	static fromWebContents(contents: WebContents): BrowserWindow | null { return BrowserWindow.getAllWindows().find((w) => w.webContents === contents) ?? null; }

	loadURL(url: string, options?: object): Promise<void> { return this.webContents.loadURL(url, options); }
	loadFile(path: string, options?: LoadFileOptions): Promise<void> { return this.webContents.loadFile(path, options); }
	reload(): void { this.webContents.reload(); }
	focusOnWebView(): void { this.webContents.focus(); }
	capturePage(rect?: Rect): Promise<any> { return this.webContents.capturePage(rect); }
}
complete(BrowserWindow, "BrowserWindow", [...sent, "page-title-updated", "ready-to-show"], true);

WebContents.open = (opener, url, options) => {
	const window = new BrowserWindow((options as WindowOptions) ?? {});
	opener.emit("did-create-window", window, { url, frameName: "", options: options ?? {}, disposition: "foreground-tab", referrer: { url: "", policy: "default" } });
	window.loadURL(url);
};

host.focusedWindow = () => BrowserWindow.getFocusedWindow() ?? undefined;
host.windowOf = (value) => value instanceof BaseWindow && !value.isDestroyed() ? value.id : undefined;
