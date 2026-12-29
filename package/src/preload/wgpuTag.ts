// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// <electrobun-wgpu> Custom Element
// Provides a layout-driven native WGPU view that is positioned via a DOM element.

import "./globals.ts";
import { send, request } from "./internalRpc.ts";
import { OverlaySyncController, type Rect } from "./overlaySync.ts";
import { tagStep, type TagEvent, type TagLife } from "./tagLife.ts";

type WgpuTagEventType = "ready";

// Registry for WGPU view instances (for event routing if needed)
export const wgpuTagRegistry: Record<number, ElectrobunWgpuTag> = {};

type View = { id: number; sync: OverlaySyncController };
type Life = TagLife<View>;

export class ElectrobunWgpuTag extends HTMLElement {
	// Where the tag is, with the view's id and the watcher of its place while it has a view. See tagLife.ts.
	private _life: Life = { at: "detached" };
	maskSelectors: Set<string> = new Set();
	transparent = false;
	passthroughEnabled = false;
	hidden = false;
	private _eventListeners: Record<string, Array<(event: CustomEvent) => void>> =
		{};

	constructor() {
		super();
	}

	/** The view's id while the tag has one. */
	get wgpuViewId(): number | null {
		return this._life.at === "live" ? this._life.view.id : null;
	}

	/** The only writer of the tag's state. Returns what it was. */
	private step(event: TagEvent<View>): Life {
		const was = this._life;
		this._life = tagStep(was, event);
		return was;
	}

	connectedCallback() {
		this.step({ on: "connect" });
		requestAnimationFrame(() => void this.initWgpuView());
	}

	disconnectedCallback() {
		const was = this.step({ on: "disconnect" });
		if (was.at !== "live") return;
		send("wgpuTagRemove", { id: was.view.id });
		delete wgpuTagRegistry[was.view.id];
		was.view.sync.stop();
	}

	async initWgpuView() {
		// Only a tag in the page that has no view and has not asked for one asks.
		if (this.step({ on: "frame" }).at !== "waiting") return;

		const rect = this.getBoundingClientRect();
		const initialRect = {
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
		};

		const transparent = this.hasAttribute("transparent");
		const passthrough = this.hasAttribute("passthrough");
		const hidden = this.hasAttribute("hidden");
		const masks = this.getAttribute("masks");

		this.transparent = transparent;
		this.passthroughEnabled = passthrough;
		this.hidden = hidden;

		if (masks) {
			masks.split(",").forEach((s) => this.maskSelectors.add(s.trim()));
		}

		if (transparent) this.style.opacity = "0";
		if (passthrough) this.style.pointerEvents = "none";

		try {
			const wgpuViewId = (await request("wgpuTagInit", {
				windowId: window.__electrobunWindowId,
				frame: initialRect,
				transparent,
				passthrough,
			})) as number;

			const sync = this.setupObservers(initialRect);
			if (this.step({ on: "created", view: { id: wgpuViewId, sync } }).at !== "creating") {
				// The tag left the page meanwhile.
				send("wgpuTagRemove", { id: wgpuViewId });
				return;
			}

			if (!this.id) {
				this.id = `electrobun-wgpu-${wgpuViewId}`;
			}
			wgpuTagRegistry[wgpuViewId] = this;

			sync.start();
			// Force immediate sync after initialization
			this.syncDimensions(true);

			// Apply hidden state after creation (no init flag for hidden)
			if (hidden) {
				this.toggleHidden(true);
			}

			// When adding a new WGPU view, force all existing WGPU views to re-sync
			requestAnimationFrame(() => {
				Object.values(wgpuTagRegistry).forEach((view) => {
					if (view !== this && view.wgpuViewId !== null) {
						view.syncDimensions(true);
					}
				});
			});

			this.emit("ready", { id: wgpuViewId });
		} catch (err) {
			this.step({ on: "failed" });
			console.error("Failed to init WGPU view:", err);
		}
	}

	/** The watcher of the tag's place, not started yet. */
	setupObservers(initialRect: Rect): OverlaySyncController {
		const getMasks = () => {
			const rect = this.getBoundingClientRect();
			const masks: Rect[] = [];
			this.maskSelectors.forEach((selector) => {
				try {
					document.querySelectorAll(selector).forEach((el) => {
						const mr = el.getBoundingClientRect();
						masks.push({
							x: mr.x - rect.x,
							y: mr.y - rect.y,
							width: mr.width,
							height: mr.height,
						});
					});
				} catch (_e) {
					// Invalid selector, ignore
				}
			});
			return masks;
		};

		const sync = new OverlaySyncController(this, {
			onSync: (rect, masksJson) => {
				if (this.wgpuViewId === null) return;
				send("wgpuTagResize", {
					id: this.wgpuViewId,
					frame: rect,
					masks: masksJson,
				});
			},
			getMasks,
		});
		sync.setLastRect(initialRect);
		return sync;
	}

	syncDimensions(force = false) {
		if (this._life.at !== "live") return;
		if (force) {
			this._life.view.sync.forceSync();
		}
	}

	// Visibility methods
	toggleTransparent(value?: boolean) {
		if (this.wgpuViewId === null) return;
		this.transparent = value !== undefined ? value : !this.transparent;
		this.style.opacity = this.transparent ? "0" : "";
		send("wgpuTagSetTransparent", {
			id: this.wgpuViewId,
			transparent: this.transparent,
		});
	}

	togglePassthrough(value?: boolean) {
		if (this.wgpuViewId === null) return;
		this.passthroughEnabled =
			value !== undefined ? value : !this.passthroughEnabled;
		this.style.pointerEvents = this.passthroughEnabled ? "none" : "";
		send("wgpuTagSetPassthrough", {
			id: this.wgpuViewId,
			passthrough: this.passthroughEnabled,
		});
	}

	toggleHidden(value?: boolean) {
		if (this.wgpuViewId === null) return;
		this.hidden = value !== undefined ? value : !this.hidden;
		send("wgpuTagSetHidden", { id: this.wgpuViewId, hidden: this.hidden });
	}

	// Debug helper (native test renderer)
	runTest() {
		if (this.wgpuViewId === null) return;
		send("wgpuTagRunTest", { id: this.wgpuViewId });
	}

	// Mask management
	addMaskSelector(selector: string) {
		this.maskSelectors.add(selector);
		this.syncDimensions(true);
	}

	removeMaskSelector(selector: string) {
		this.maskSelectors.delete(selector);
		this.syncDimensions(true);
	}

	// Event handling
	on(event: WgpuTagEventType, listener: (event: CustomEvent) => void) {
		if (!this._eventListeners[event]) this._eventListeners[event] = [];
		this._eventListeners[event].push(listener);

		if (event === "ready" && this._life.at === "live") {
			const readyEvent = new CustomEvent(event, {
				detail: { id: this._life.view.id },
			});
			queueMicrotask(() => {
				if (this._eventListeners[event]?.includes(listener)) {
					listener(readyEvent);
				}
			});
		}
	}

	off(event: WgpuTagEventType, listener: (event: CustomEvent) => void) {
		if (!this._eventListeners[event]) return;
		const idx = this._eventListeners[event].indexOf(listener);
		if (idx !== -1) this._eventListeners[event].splice(idx, 1);
	}

	emit(event: WgpuTagEventType, detail: unknown) {
		const listeners = this._eventListeners[event];
		if (listeners) {
			const customEvent = new CustomEvent(event, { detail });
			listeners.forEach((fn) => fn(customEvent));
		}
	}
}

export function initWgpuTag() {
	if (!customElements.get("electrobun-wgpu")) {
		customElements.define("electrobun-wgpu", ElectrobunWgpuTag);
	}

	const injectStyles = () => {
		const style = document.createElement("style");
		style.textContent = `
electrobun-wgpu {
	display: block;
	width: 800px;
	height: 300px;
	background: #000;
	overflow: hidden;
}
`;
		if (document.head?.firstChild) {
			document.head.insertBefore(style, document.head.firstChild);
		} else if (document.head) {
			document.head.appendChild(style);
		}
	};

	if (document.head) {
		injectStyles();
	} else {
		document.addEventListener("DOMContentLoaded", injectStyles);
	}
}
