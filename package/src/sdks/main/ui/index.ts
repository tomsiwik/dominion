// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// HTML/CSS/JSX in a WGPU view, without a webview. Electrobun draws it with its own native library and Dawn; here Dominion's own
// renderer does. JSX uses the same warren DOM renderer as the browser, so components are portable between the two.
//
//   import { createUIWindow } from "dominion/main/ui";
//   createUIWindow({ title: "App", width: 800, height: 600, css }, () => <App />);
import { render as domRender } from "../../../browser/ui/dom.ts";
import { GpuWindow } from "../core/GpuWindow.ts";
import { WGPUView } from "../core/WGPUView.ts";
import { BrowserView } from "../core/BrowserView.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { call, on } from "../proc/core.ts";
import { SystemAppearance } from "../proc/desktopNative.ts";
import type { UIHost, UIRect } from "./backend.ts";
import components from "./components.ts";
import { NativeDocument, NativeElement } from "./document.ts";
import { RendererHost, hasRenderer } from "./renderer.ts";

export { NativeDocument as UIDocument, NativeElement as UINode };
export type { NativeEvent as UIEvent } from "./document.ts";
export type { UIBackend, UIRect } from "./backend.ts";

/** Whether this program can draw a UI. */
export function isUIAvailable(): boolean {
	return hasRenderer();
}

/** Anything that can be positioned over an element: a WGPUView, a
 * BrowserView, or your own frame setter. */
export type AnchorTarget =
	| WGPUView
	| BrowserView
	| { setFrame(x: number, y: number, width: number, height: number): void; setHidden?(hidden: boolean): void };

export interface AnchorOptions {
	/** called after the view is moved/resized (or hidden) */
	onFrame?: (rect: UIRect) => void;
}

function placeTarget(target: AnchorTarget, r: UIRect, wasVisible: boolean): void {
	if (target instanceof BrowserView) {
		if (r.visible) {
			target.frame = { x: r.x, y: r.y, width: r.width, height: r.height };
			call("resizeWebview", { id: target.id, ...target.frame, masks: "[]" });
		}
		if (r.visible !== wasVisible) call("webviewSetHidden", { id: target.id, hidden: !r.visible });
		return;
	}
	if (target instanceof WGPUView && target.isRemoved) return;
	if (r.visible) target.setFrame(r.x, r.y, r.width, r.height);
	if (r.visible !== wasVisible) target.setHidden?.(!r.visible);
}

type ViewLike = WGPUView | GpuWindow | { wgpuView: WGPUView };

function viewOf(target: ViewLike): WGPUView | undefined {
	if ("wgpuView" in target && target.wgpuView) return target.wgpuView;
	return target instanceof WGPUView && !target.isRemoved ? target : undefined;
}

export interface UIOptions {
	/** CSS stylesheets to add (strings) */
	css?: string | string[];
	/** follow / force the color scheme for prefers-color-scheme */
	dark?: boolean;
	/** the surface is alpha-composited: with no page background, nothing is painted behind it */
	transparent?: boolean;
	/** add the built-in eb-* component stylesheet */
	components?: boolean;
}

export interface Modifiers {
	shift?: boolean;
	ctrl?: boolean;
	alt?: boolean;
	meta?: boolean;
}

function modBits(m: Modifiers = {}): number {
	return (m.shift ? 1 : 0) | (m.ctrl ? 2 : 0) | (m.alt ? 4 : 0) | (m.meta ? 8 : 0);
}

function sleep(ms: number) {
	return new Promise((r) => setTimeout(r, ms));
}

const systemIsDark = () => SystemAppearance.get()?.colorScheme === "dark";

// A tag has its native view; a registered root may mount in it.
on("uiTagMount", ({ id, name }) => { electrobunEventEmitter.emit("ui-tag-mount", { id, name }); });

let lastId = 0;

export class UI {
	readonly id: number;
	readonly document: NativeDocument;
	private readonly host: UIHost;
	private readonly view: WGPUView;
	/** What only a UI that lives has: the timer that measures its view, and how to stop hearing of its owner's end and of the system's appearance. */
	private state: { at: "live"; poll: ReturnType<typeof setInterval>; unsubscribeOwner?: () => void; unfollow: (() => void) | null } | { at: "destroyed" };
	private readonly mounts = new Set<() => void>();

	constructor(target: ViewLike, options: UIOptions = {}) {
		const view = viewOf(target);
		if (!view) throw new Error("dominion UI: target has no WGPU view");
		this.view = view;
		this.host = new RendererHost(view.id, { dark: options.dark ?? systemIsDark() });
		this.id = ++lastId;
		if (options.transparent) view.setAlphaBlending(true);
		this.document = new NativeDocument(this.id, this.host);
		if (options.components) this.host.addStylesheet(components);
		for (const css of ([] as string[]).concat(options.css ?? [])) this.addStylesheet(css);
		const unfollow = options.dark === undefined ? SystemAppearance.onChange(() => this.host.setDark(systemIsDark())) : null;
		this.state = { at: "live", poll: this.startEventPump(), unfollow };
		// Window and view IDs are independent. A view's on() listens to
		// frame events, so a window close must never be keyed by a view ID.
		if (target instanceof WGPUView) {
			this.state.unsubscribeOwner = target.onBeforeRemove(() => this.destroy());
		} else if (target instanceof GpuWindow) {
			this.state.unsubscribeOwner = target.on("close", () => this.destroy());
		}
	}

	private startEventPump() {
		this.host.onmessages = () => this.document.pump();
		// The view can be resized without a word, by its window or by setFrame.
		return setInterval(() => {
			// Core removes the view of a page's tag without a word. Then the view's own end is run here, and this ends with it.
			if (this.view.ptr === null) {
				this.view.remove();
				this.destroy();
			} else (this.host as RendererHost).measure();
		}, 250);
	}

	addStylesheet(css: string): number {
		return this.host.addStylesheet(css);
	}

	removeStylesheet(handle: number): void {
		this.host.removeStylesheet(handle);
	}

	/** Mount a warren app (JSX) into the native document body. */
	render(app: () => unknown): () => void {
		const unmount = domRender(app as any, this.document.body as unknown as Element);
		const stop = () => {
			if (this.mounts.delete(stop)) unmount();
		};
		this.mounts.add(stop);
		return stop;
	}

	get body(): NativeElement {
		return this.document.body;
	}

	querySelector(selector: string): NativeElement | null {
		// the JS mirror only knows nodes created from JS
		const walk = (n: any): NativeElement | null => {
			for (let c = n.firstChild; c; c = c.nextSibling) {
				if (c.nodeType === 1) {
					if (matchesSimple(c, selector)) return c;
					const r = walk(c);
					if (r) return r;
				}
			}
			return null;
		};
		return walk(this.document.body);
	}

	/**
	 * Keep a native view (WGPUView, BrowserView, or any `setFrame` target)
	 * positioned over `element`'s border box. The core reports the element's
	 * window rect after each frame in which it changed — layout, scrolling,
	 * window resizes — and when it is hidden or removed, in which case the view
	 * is hidden too. Native views draw above the UI and are not clipped by
	 * overflow:hidden ancestors. Returns a function that stops anchoring.
	 */
	anchor(element: NativeElement, target: AnchorTarget, options: AnchorOptions = {}): () => void {
		let visible = true;
		const stop = this.document.watchRect(element, (r) => {
			placeTarget(target, r, visible);
			visible = r.visible;
			options.onFrame?.(r);
		});
		this.anchors.add(stop);
		return () => {
			this.anchors.delete(stop);
			stop();
		};
	}

	private anchors = new Set<() => void>();

	setDark(dark: boolean): void {
		if (this.state.at === "live") {
			this.state.unfollow?.();
			this.state.unfollow = null;
		}
		this.host.setDark(dark);
	}

	// ---- testing / automation -------------------------------------------

	/** Frames presented to the window so far. */
	get frames(): number {
		return this.host.frames;
	}

	/** Resolve after at least one more frame has been presented. */
	async nextFrame(timeoutMs = 2000): Promise<void> {
		this.document.flush();
		const start = this.frames;
		const deadline = Date.now() + timeoutMs;
		this.host.requestFrame();
		while (this.frames <= start && Date.now() < deadline) await sleep(4);
		if (this.frames <= start) throw new Error(`Native UI did not present a frame within ${timeoutMs}ms`);
		this.document.pump();
	}

	/**
	 * Premultiplied RGBA of the page at a point (CSS px). The page is drawn again without the GPU, so this throws where a canvas, a
	 * filter, blending or a 3D transform is, and a running animation shows its end.
	 */
	async pixel(x: number, y: number): Promise<[number, number, number, number]> {
		this.document.flush();
		return this.host.pixel(x, y);
	}

	/** Accessibility tree lines: "role|name|value|flags". */
	accessibilityTree(): string[] {
		this.document.flush();
		return this.host.accessibility();
	}

	/** Synthetic input that goes through the same path as native events. */
	readonly simulate = {
		move: async (x: number, y: number) => {
			await this.nextFrame();
			this.host.mouse(2, x, y, 0);
			await this.nextFrame();
		},
		click: async (target: NativeElement | { x: number; y: number }, mods?: Modifiers) => {
			await this.nextFrame();
			const p = "x" in target ? target : centerOf(target as NativeElement);
			for (const kind of [2, 1, 3] as const) this.host.mouse(kind, p.x, p.y, modBits(mods));
			await this.nextFrame();
		},
		wheel: async (x: number, y: number, dx: number, dy: number) => {
			await this.nextFrame();
			this.host.mouse(4, x, y, 0, dx, dy);
			await this.nextFrame();
		},
		key: async (key: string, mods?: Modifiers) => {
			this.document.flush();
			this.host.key(key, modBits(mods));
			await this.nextFrame();
		},
		type: async (text: string) => {
			this.document.flush();
			this.host.text(text);
			await this.nextFrame();
		},
	};

	/** The only way from "live" to "destroyed", and nothing leads back. */
	destroy(): void {
		const was = this.state;
		if (was.at === "destroyed") return;
		this.state = { at: "destroyed" };
		was.unsubscribeOwner?.();
		was.unfollow?.();
		// App cleanup can throw. A failed unmount must not strand a timer,
		// native UI or any of the other mounts on the same view.
		for (const stop of this.mounts) {
			try {
				stop();
			} catch (error) {
				console.error("dominion UI: unmount failed", error);
			}
		}
		for (const stop of this.anchors) stop();
		this.anchors.clear();
		clearInterval(was.poll);
		this.document.dispose();
		this.host.close();
	}
}

function centerOf(el: NativeElement): { x: number; y: number } {
	const r = el.getBoundingClientRect();
	return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Minimal selector support for the JS mirror: tag, #id, .class, [attr=value]. */
function matchesSimple(el: NativeElement, sel: string): boolean {
	const m = /^([a-z0-9-]*)(#[\w-]+)?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="?([^"\]]*)"?)?\])?$/i.exec(sel.trim());
	if (!m) return false;
	const [, tag, id, classes, attr, value] = m;
	if (tag && el.localName !== tag.toLowerCase()) return false;
	if (id && el.getAttribute("id") !== id.slice(1)) return false;
	if (classes) for (const c of classes.split(".").filter(Boolean)) if (!el.classList.contains(c)) return false;
	if (attr) {
		const v = el.getAttribute(attr);
		if (v === null) return false;
		if (value !== undefined && v !== value) return false;
	}
	return true;
}

/** Mount a UI into a GpuWindow or WGPUView you created yourself. */
export function createUI(target: ViewLike, options?: UIOptions): UI {
	return new UI(target, options);
}

export type UIApp = () => unknown;

export interface UIWindowOptions extends UIOptions {
	title?: string;
	width?: number;
	height?: number;
	x?: number;
	y?: number;
	/** `hiddenInset` keeps native window controls over a full-size content view */
	titleBarStyle?: "hidden" | "hiddenInset" | "default";
	/** alpha-composited window: only what the page paints is visible */
	transparent?: boolean;
	alwaysOnTop?: boolean;
	/** page background; defaults to the light/dark canvas colour (none when transparent) */
	background?: string;
}

export interface UIWindow {
	window: GpuWindow;
	ui: UI;
	/** unmount the app and close the window */
	dispose(): void;
}

function backgroundCss(background: string | undefined, transparent: boolean): string {
	if (background) return `html { background: ${background} }`;
	if (transparent) return "html, body { background: transparent }";
	return "html { background: #fff } @media (prefers-color-scheme: dark) { html { background: #18181b } }";
}

/** Open a window and render `app` into it. */
export function createUIWindow(options: UIWindowOptions = {}, app?: UIApp): UIWindow {
	const transparent = options.transparent ?? false;
	const window = new GpuWindow({
		title: options.title ?? "Dominion",
		frame: {
			...(options.x === undefined ? {} : { x: options.x }),
			...(options.y === undefined ? {} : { y: options.y }),
			width: options.width ?? 800,
			height: options.height ?? 600,
		},
		titleBarStyle: options.titleBarStyle ?? "default",
		transparent,
	});
	if (options.alwaysOnTop) window.setAlwaysOnTop(true);
	const css = [backgroundCss(options.background, transparent)].concat(options.css ?? []);
	const ui = new UI(window, { ...options, css, transparent });
	if (app) ui.render(app);
	return {
		window,
		ui,
		dispose() {
			ui.destroy();
			window.close();
		},
	};
}

export interface UIView {
	view: WGPUView;
	ui: UI;
	dispose(): void;
}

/** Render `app` into an existing WGPUView (e.g. an <electrobun-ui> tag's view). */
export function createUIView(view: WGPUView, options: UIOptions & { background?: string } = {}, app?: UIApp): UIView {
	const css = [backgroundCss(options.background, !options.background)].concat(options.css ?? []);
	const ui = new UI(view, { ...options, css, transparent: !options.background });
	if (app) ui.render(app);
	return {
		view,
		ui,
		dispose() {
			ui.destroy();
		},
	};
}

export interface UIRootRegistration {
	/** stop accepting new mounts and dispose all live ones */
	dispose(): void;
}

/**
 * Mount `app` into every <electrobun-ui name="..."> tag with this name, in
 * any webview. Each tag instance gets its own tree; views the page removes
 * are disposed.
 */
export function registerUIRoot(
	name: string,
	options: UIOptions & { background?: string },
	app: UIApp,
): UIRootRegistration {
	const live = new Map<UIView, () => void>();
	const onMount = (params: { id: number; name: string }) => {
		if ((params?.name ?? "") !== name) return;
		// Core made the view for the page's tag, so no WGPUView object knows it yet.
		const view = WGPUView.adoptExisting(params.id);
		if (!view || view.isRemoved) return;
		const mounted = createUIView(view, options, app);
		live.set(mounted, view.onBeforeRemove(() => live.delete(mounted)));
	};
	electrobunEventEmitter.on("ui-tag-mount", onMount);
	return {
		dispose() {
			electrobunEventEmitter.off("ui-tag-mount", onMount);
			for (const [mounted, unsubscribe] of live) {
				unsubscribe();
				mounted.dispose();
			}
			live.clear();
		},
	};
}
