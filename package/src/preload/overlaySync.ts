// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import "./globals.ts";
import { overlayClipMasks, overlayParent } from "./overlayClip.ts";

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export type MaskRect = Rect;

export type OverlaySyncOptions = {
	onSync: (rect: Rect, masksJson: string) => void;
	getMasks?: () => MaskRect[];
	burstIntervalMs?: number;
	baseIntervalMs?: number;
	burstDurationMs?: number;
};

/** What a controller holds while it runs. */
export type OverlayWatch = {
	resize: ResizeObserver;
	intersection: IntersectionObserver | null;
	mutation: MutationObserver | null;
	/** The element and what lays it out, as they were last observed. */
	ancestors: Element[];
	/** The next poll. */
	loop: ReturnType<typeof setTimeout> | null;
};
/** Whether the controller follows its element. `overlaySyncStep` is the only place it changes. Stopped, it holds nothing. */
export type OverlaySync = { is: "stopped" } | ({ is: "running" } & OverlayWatch);
export type OverlaySyncEvent = { type: "start"; watch: OverlayWatch } | { type: "stop" };

/** Every legal step. Starting twice or stopping twice changes nothing. */
export function overlaySyncStep(was: OverlaySync, event: OverlaySyncEvent): OverlaySync {
	if (event.type === "start") return was.is === "stopped" ? { is: "running", ...event.watch } : was;
	return was.is === "running" ? { is: "stopped" } : was;
}

export class OverlaySyncController {
	private element: HTMLElement;
	private options: Required<OverlaySyncOptions>;
	private lastRect: Rect = { x: 0, y: 0, width: 0, height: 0 };
	private lastMasksJson = "[]";
	private lastDevicePixelRatio?: number;
	private burstUntil = 0;
	private state = { is: "stopped" } as OverlaySync;

	constructor(element: HTMLElement, options: OverlaySyncOptions) {
		this.element = element;
		this.options = {
			onSync: options.onSync,
			getMasks: options.getMasks ?? (() => []),
			burstIntervalMs: options.burstIntervalMs ?? 50,
			baseIntervalMs: options.baseIntervalMs ?? 1000,
			burstDurationMs: options.burstDurationMs ?? 500,
		};
	}

	start() {
		if (this.state.is !== "stopped") return;
		const resize = new ResizeObserver(() => {
			if (this.state.is !== "running") return;
			this.sync();
			this.scheduleNext();
		});
		let intersection: IntersectionObserver | null = null;
		if (typeof IntersectionObserver !== "undefined") {
			intersection = new IntersectionObserver(() => {
				this.activityHandler();
			});
			intersection.observe(this.element);
		}
		let mutation: MutationObserver | null = null;
		if (typeof MutationObserver !== "undefined") {
			mutation = new MutationObserver(() => {
				if (this.state.is !== "running") return;
				this.observeLayoutAncestors();
				this.activityHandler();
			});
		}
		this.state = overlaySyncStep(this.state, { type: "start", watch: { resize, intersection, mutation, ancestors: [], loop: null } });
		this.observeLayoutAncestors();
		window.addEventListener("resize", this.activityHandler);
		// Scroll does not bubble. Capture also observes nested scrolling panels.
		window.addEventListener("scroll", this.activityHandler, true);
		window.addEventListener("transitionrun", this.activityHandler, true);
		window.addEventListener("animationstart", this.activityHandler, true);
		this.scheduleNext();
	}

	stop() {
		const was = this.state;
		this.state = overlaySyncStep(was, { type: "stop" });
		if (was.is !== "running") return;
		was.resize.disconnect();
		was.intersection?.disconnect();
		was.mutation?.disconnect();
		if (was.loop !== null) clearTimeout(was.loop);
		window.removeEventListener("resize", this.activityHandler);
		window.removeEventListener("scroll", this.activityHandler, true);
		window.removeEventListener("transitionrun", this.activityHandler, true);
		window.removeEventListener("animationstart", this.activityHandler, true);
	}

	private activityHandler = (event?: Event) => {
		if (this.state.is !== "running") return;
		// A window resize can change the native coordinate space even when
		// this overlay's CSS box stays put. Unrelated scrolls cannot.
		this.sync(event?.type === "resize" ? "force" : "activity");
		this.scheduleNext();
	};

	forceSync() {
		this.sync("force");
		this.scheduleNext();
	}

	private observeLayoutAncestors() {
		const watch = this.state;
		if (watch.is !== "running") return;
		const ancestors: Element[] = [];
		for (let current: Element | null = this.element; current; current = overlayParent(current)) {
			ancestors.push(current);
		}
		if (ancestors.length === watch.ancestors.length &&
			ancestors.every((ancestor, i) => ancestor === watch.ancestors[i])) return;
		watch.mutation?.disconnect();
		watch.resize.disconnect();
		watch.ancestors = ancestors;
		for (const ancestor of ancestors) {
			watch.resize.observe(ancestor);
			// Watch layout-related ancestor changes and reparenting, without
			// observing all text/subtree mutations in a streaming host page.
			watch.mutation?.observe(ancestor, {
				attributes: true,
				attributeFilter: ["class", "style", "hidden", "slot", "name"],
				childList: true,
			});
		}
	}

	private scheduleNext() {
		const watch = this.state;
		if (watch.is !== "running") return;
		if (watch.loop !== null) clearTimeout(watch.loop);
		const interval = performance.now() < this.burstUntil
			? this.options.burstIntervalMs : this.options.baseIntervalMs;
		watch.loop = setTimeout(() => {
			watch.loop = null;
			this.sync();
			this.scheduleNext();
		}, interval);
	}

	setLastRect(rect: Rect) {
		this.lastRect = rect;
		this.lastDevicePixelRatio = window.devicePixelRatio;
	}

	private sync(reason: "poll" | "activity" | "force" = "poll") {
		const rect = this.element.getBoundingClientRect();
		const newRect: Rect = {
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
		};

		if (newRect.width === 0 && newRect.height === 0) {
			return;
		}
		const masksJson = JSON.stringify(overlayClipMasks(this.element, newRect, this.options.getMasks()));

		const unchanged =
			window.devicePixelRatio === this.lastDevicePixelRatio &&
			newRect.x === this.lastRect.x &&
			newRect.y === this.lastRect.y &&
			newRect.width === this.lastRect.width &&
			newRect.height === this.lastRect.height &&
			masksJson === this.lastMasksJson;
		if (unchanged && reason === "poll") return;
		// CSS transforms may start moving after the first notification.
		// Keep sampling quickly without sending duplicate resize messages.
		this.burstUntil = performance.now() + this.options.burstDurationMs;
		if (unchanged && reason !== "force") return;
		this.setLastRect(newRect);
		this.lastMasksJson = masksJson;

		// DOM CSS pixels are Electrobun DIPs. Native wrappers own the single
		// DIP-to-physical-pixel conversion at the platform boundary.
		this.options.onSync(newRect, masksJson);
	}
}
