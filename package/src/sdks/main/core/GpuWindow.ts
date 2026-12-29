// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import type { WindowContentLimits } from "../proc/windowDisplay.ts";
import { rollbackWindow, windowControls, windowRequest } from "../proc/windowNative.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { WGPUView } from "./WGPUView.ts";
import { windowLifeStep, type WindowLife } from "./windowLife.ts";
import { BuildConfig } from "./BuildConfig.ts";

export type GpuWindowOptionsType = {
	trafficLightOffset?: {
		x: number;
		y: number;
	};
	activate?: boolean;
	title: string;
	frame: {
		x?: number;
		y?: number;
		width: number;
		height: number;
	};
	styleMask?: {};
	titleBarStyle: "hidden" | "hiddenInset" | "default";
	transparent: boolean;
};

const defaultOptions: GpuWindowOptionsType = {
	title: "Dominion",
	frame: {
		width: 800,
		height: 600,
	},
	titleBarStyle: "default",
	transparent: false,
};

const buildConfig = BuildConfig.getSync();
windowRequest.setExitOnLastWindowClosed({
	enabled: buildConfig.runtime?.exitOnLastWindowClosed ?? true,
});

export const GpuWindowMap: {
	[id: number]: GpuWindow;
} = {};

// Clean up JS wrapper state when a window closes. Native child cleanup is core-owned.
electrobunEventEmitter.on("close", (event: { data: { id: number } }) => {
	const windowId = event.data.id;
	const closed = GpuWindowMap[windowId];
	if (closed) closed.state = windowLifeStep(closed.state, "close");
	delete GpuWindowMap[windowId];

	// Clean up all WGPU views associated with this window
	for (const view of WGPUView.getAll()) {
		if (view.windowId === windowId) {
			view.remove();
		}
	}

});

export class GpuWindow {
	id = 0;
	title: string = "Dominion";
	/** Where the window is in its life. Only windowLifeStep changes it. */
	state: WindowLife = "creating";
	transparent: boolean = false;
	trafficLightOffset: { x: number; y: number } = { x: 0, y: 0 };
	frame: {
		x: number;
		y: number;
		width: number;
		height: number;
	} = {
		x: 0,
		y: 0,
		width: 800,
		height: 600,
	};
	wgpuViewId!: number;

	get ptr(): number | null {
		return windowRequest.getWindowPointer({ winId: this.id });
	}

	constructor(options: Partial<GpuWindowOptionsType> = defaultOptions) {
		this.title = options.title || "New Window";
		const centered = options.frame?.x === undefined || options.frame?.y === undefined;
		this.frame = options.frame
			? {
				x: options.frame.x ?? 0,
				y: options.frame.y ?? 0,
				width: options.frame.width,
				height: options.frame.height,
			}
			: { x: 0, y: 0, width: defaultOptions.frame.width, height: defaultOptions.frame.height };
		this.transparent = options.transparent ?? false;
		this.trafficLightOffset = {
			x: options.trafficLightOffset?.x ?? 0,
			y: options.trafficLightOffset?.y ?? 0,
		};

		this.init(options, centered);
		this.state = windowLifeStep(this.state, "ready");
	}

	init(
		{ styleMask, titleBarStyle, transparent, activate }: Partial<GpuWindowOptionsType>,
		centered: boolean,
	) {
		const windowId = windowRequest.createWindow({
			title: this.title,
			url: "",
			frame: {
				width: this.frame.width,
				height: this.frame.height,
				x: this.frame.x,
				y: this.frame.y,
			},
			styleMask: {
				Borderless: false,
				Titled: true,
				Closable: true,
				Miniaturizable: true,
				Resizable: true,
				UnifiedTitleAndToolbar: false,
				FullScreen: false,
				FullSizeContentView: false,
				UtilityWindow: false,
				DocModalWindow: false,
				NonactivatingPanel: false,
				HUDWindow: false,
				...(styleMask || {}),
				// hiddenInset: transparent titlebar with inset native controls
				...(titleBarStyle === "hiddenInset"
					? {
							Titled: true,
							FullSizeContentView: true,
						}
					: {}),
				// hidden: no titlebar, no native controls (for fully custom chrome)
				...(titleBarStyle === "hidden"
					? {
							Titled: false,
							FullSizeContentView: true,
						}
					: {}),
			},
			titleBarStyle: titleBarStyle || "default",
			transparent: transparent ?? false,
			activate: activate ?? true,
			centered,
			trafficLightOffset: this.trafficLightOffset,
		});

		if (!windowId) {
			this.state = windowLifeStep(this.state, "failed");
			throw "Failed to create window";
		}

		this.id = windowId;
		if (centered) {
			this.frame = windowRequest.getWindowFrame({ winId: this.id });
		}

		GpuWindowMap[this.id] = this;

		try {
			const wgpuView = new WGPUView({
				frame: {
					x: 0,
					y: 0,
					width: this.frame.width,
					height: this.frame.height,
				},
				windowId: this.id,
				autoResize: true,
				startTransparent: false,
				startPassthrough: false,
			});

			// A transparent window needs its full-window view to alpha-composite
			// (startTransparent would hide the layer entirely — tag semantics).
			if (this.transparent) {
				wgpuView.setAlphaBlending(true);
			}

			this.wgpuViewId = wgpuView.id;
		} catch (error) {
			// A window without its view is no GPU window: take it back, as BrowserWindow does.
			this.state = windowLifeStep(this.state, "failed");
			delete GpuWindowMap[this.id];
			rollbackWindow(this.id);
			throw error;
		}
	}

	get wgpuView() {
		return WGPUView.getById(this.wgpuViewId) as WGPUView;
	}

	static getById(id: number) {
		return GpuWindowMap[id];
	}

	setTitle(title: string) {
		this.title = title;
		return windowRequest.setTitle({ winId: this.id, title });
	}

	close() {
		// Native view removal detaches mounted UI renderers; the runtime's close
		// event later disposes JS wrappers and their WebGPU contexts.
		return windowRequest.closeWindow({ winId: this.id });
	}

	requestClose() {
		return windowRequest.requestWindowClose({ winId: this.id });
	}

	activate() {
		return windowRequest.activateWindow({ winId: this.id });
	}

	focus() {
		console.log(
			"[dominion] GpuWindow.focus() is deprecated. Use window.activate() instead.",
		);
		return this.activate();
	}

	private visible = true;

	show() {
		this.visible = true;
		return windowRequest.showWindow({ winId: this.id, activate: true });
	}

	showInactive() {
		this.visible = true;
		return windowRequest.showWindow({ winId: this.id, activate: false });
	}

	hide() {
		this.visible = false;
		return windowRequest.hideWindow({ winId: this.id });
	}

	isVisible(): boolean {
		return this.visible;
	}

	minimize() {
		return windowRequest.minimizeWindow({ winId: this.id });
	}

	unminimize() {
		return windowRequest.restoreWindow({ winId: this.id });
	}

	isMinimized(): boolean {
		return windowRequest.isWindowMinimized({ winId: this.id });
	}

	maximize() {
		return windowRequest.maximizeWindow({ winId: this.id });
	}

	unmaximize() {
		return windowRequest.unmaximizeWindow({ winId: this.id });
	}

	isMaximized(): boolean {
		return windowRequest.isWindowMaximized({ winId: this.id });
	}

	setFullScreen(fullScreen: boolean) {
		return windowRequest.setWindowFullScreen({ winId: this.id, fullScreen });
	}

	isFullScreen(): boolean {
		return windowRequest.isWindowFullScreen({ winId: this.id });
	}

	setAlwaysOnTop(alwaysOnTop: boolean) {
		return windowRequest.setWindowAlwaysOnTop({ winId: this.id, alwaysOnTop });
	}

	isAlwaysOnTop(): boolean {
		return windowRequest.isWindowAlwaysOnTop({ winId: this.id });
	}

	setPosition(x: number, y: number) {
		this.frame.x = x;
		this.frame.y = y;
		return windowRequest.setWindowPosition({ winId: this.id, x, y });
	}

	setWindowButtonPosition(x: number, y: number) {
		return windowRequest.setWindowButtonPosition({ winId: this.id, x, y });
	}

	center() {
		windowRequest.centerWindow({ winId: this.id });
		this.frame = windowRequest.getWindowFrame({ winId: this.id });
	}

	getWindowButtonPosition(): { x: number; y: number } {
		return windowRequest.getWindowButtonPosition({ winId: this.id });
	}

	/** Replace all limits in logical units. Omitted or zero dimensions clear that limit. */
	setContentLimits(limits: WindowContentLimits = {}) {
		windowControls.setContentLimits(this.id, limits);
	}

	setResizable(enabled: boolean) {
		windowControls.setResizable(this.id, enabled);
	}

	/** Attach to a browser or GPU window, or pass null to detach. */
	setParent(parent: { readonly id: number } | null, modal = false) {
		windowControls.setParent(this.id, parent, modal);
	}

	setSize(width: number, height: number) {
		this.frame.width = width;
		this.frame.height = height;
		return windowRequest.setWindowSize({ winId: this.id, width, height });
	}

	setFrame(x: number, y: number, width: number, height: number) {
		this.frame = { x, y, width, height };
		return windowRequest.setWindowFrame({ winId: this.id, x, y, width, height });
	}

	getFrame(): { x: number; y: number; width: number; height: number } {
		const frame = windowRequest.getWindowFrame({ winId: this.id });
		this.frame = frame;
		return frame;
	}

	/** Content area in window-local logical units, or null if unavailable. */
	getContentBounds(): { x: number; y: number; width: number; height: number } | null {
		const { width, height } = windowRequest.getWindowContentSize({ winId: this.id });
		return width > 0 && height > 0 ? { x: 0, y: 0, width, height } : null;
	}

	getPosition(): { x: number; y: number } {
		const frame = this.getFrame();
		return { x: frame.x, y: frame.y };
	}

	getSize(): { width: number; height: number } {
		const frame = this.getFrame();
		return { width: frame.width, height: frame.height };
	}

	on(name: string, handler: (event: unknown) => void) {
		const specificName = `${name}-${this.id}`;
		electrobunEventEmitter.on(specificName, handler);
		return () => this.off(name, handler);
	}

	off(name: string, handler: (event: unknown) => void) {
		const specificName = `${name}-${this.id}`;
		electrobunEventEmitter.off(specificName, handler);
	}
}
