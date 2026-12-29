// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// <dominion-webview> Custom Element. <electrobun-webview> is the same tag under its old name.
// Provides OOPIF (out-of-process iframe) functionality

import "./globals.ts";
import { send, request } from "./internalRpc.ts";
import { OverlaySyncController, type Rect } from "./overlaySync.ts";
import { tagStep, type TagEvent, type TagLife } from "./tagLife.ts";
import type { WebviewTagNavigation } from "./webviewTagNavigation.ts";

type WebviewEventType =
	| "will-navigate"
	| "did-navigate"
	| "did-navigate-in-page"
	| "did-commit-navigation"
	| "dom-ready"
	| "new-window-open"
	| "host-message"
	| "download-started"
	| "download-progress"
	| "download-completed"
	| "download-failed"
	| "load-started"
	| "load-committed"
	| "load-finished";

// Registry for webview instances (for event routing from bun)
export const webviewRegistry: Record<number, ElectrobunWebviewTag> = {};

type View = { id: number; sync: OverlaySyncController };
type Life = TagLife<View, WebviewTagNavigation>;

export class ElectrobunWebviewTag extends HTMLElement {
	// Where the tag is, with the view's id and the watcher of its place while it has a view. See tagLife.ts.
	private _life: Life = { at: "detached" };
	maskSelectors: Set<string> = new Set();
	transparent = false;
	passthroughEnabled = false;
	spellCheckEnabled = false;
	hidden = false;
	// Sandbox mode: when true, disables RPC and only allows event emission in the child webview
	sandboxed = false;
	private _eventListeners: Record<string, Array<(event: CustomEvent) => void>> =
		{};

	static get observedAttributes() {
		return ["src", "html", "spellcheck"];
	}

	constructor() {
		super();
	}

	/** The view's id while the tag has one. */
	get webviewId(): number | null {
		return this._life.at === "live" ? this._life.view.id : null;
	}

	/** The only writer of the tag's state. Returns what it was. */
	private step(event: TagEvent<View, WebviewTagNavigation>): Life {
		const was = this._life;
		this._life = tagStep(was, event);
		return was;
	}

	connectedCallback() {
		this.step({ on: "connect" });
		requestAnimationFrame(() => this.initWebview());
	}

	attributeChangedCallback(
		name: string,
		oldValue: string | null,
		newValue: string | null,
	) {
		if (oldValue === newValue) return;
		if (name === "src" && newValue !== null) {
			this.navigate({ kind: "url", value: newValue });
		} else if (name === "html" && newValue !== null) {
			this.navigate({ kind: "html", value: newValue });
		} else if (name === "spellcheck" && this.webviewId !== null) {
			void this.setSpellCheck(
				newValue !== null && newValue.toLowerCase() !== "false",
			);
		}
	}

	disconnectedCallback() {
		const was = this.step({ on: "disconnect" });
		if (was.at !== "live") return;
		send("webviewTagRemove", { id: was.view.id });
		delete webviewRegistry[was.view.id];
		was.view.sync.stop();
	}

	private getInitialNavigationRules(): string[] | null {
		const rawRules = this.getAttribute("navigation-rules");
		if (rawRules === null) {
			return null;
		}

		const trimmed = rawRules.trim();
		if (!trimmed) {
			return [];
		}

		try {
			const parsed = JSON.parse(trimmed);
			if (!Array.isArray(parsed) || !parsed.every((rule) => typeof rule === "string")) {
				throw new Error("navigation-rules must be a JSON string array");
			}
			return parsed;
		} catch (error) {
			console.error("Invalid navigation-rules attribute:", error);
			// An empty list allows all navigation; invalid policy must not do that.
			return ["^*"];
		}
	}

	async initWebview() {
		// Only a tag in the page that has no view and has not asked for one asks.
		if (this.step({ on: "frame" }).at !== "waiting") return;
		const rect = this.getBoundingClientRect();
		const initialRect = {
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
		};

		const url = this.getAttribute("src");
		const html = this.getAttribute("html");
		const preload = this.getAttribute("preload");
		const partition = this.getAttribute("partition");
		const renderer = (this.getAttribute("renderer") || "native") as
			| "native"
			| "cef";
		const masks = this.getAttribute("masks");
		const navigationRules = this.getInitialNavigationRules();
		// Sandbox attribute: when present, the child webview is sandboxed (no RPC, events only)
		const sandbox = this.hasAttribute("sandbox");
		this.sandboxed = sandbox;
		// Read transparent/passthrough attributes for initial state (avoids flash)
		const transparent = this.hasAttribute("transparent");
		const passthrough = this.hasAttribute("passthrough");
		const spellCheckAttribute = this.getAttribute("spellcheck");
		const spellCheck =
			spellCheckAttribute !== null &&
			spellCheckAttribute.toLowerCase() !== "false";
		this.transparent = transparent;
		this.passthroughEnabled = passthrough;
		this.spellCheckEnabled = spellCheck;
		if (transparent) this.style.opacity = "0";
		if (passthrough) this.style.pointerEvents = "none";

		if (masks) {
			masks.split(",").forEach((s) => this.maskSelectors.add(s.trim()));
		}

		try {
			const webviewInitParams = {
				hostWebviewId: window.__electrobunWebviewId,
				windowId: window.__electrobunWindowId,
				renderer,
				url,
				html,
				preload,
				partition,
				frame: initialRect,
				sandbox,
				transparent,
				passthrough,
				spellCheck,
				...(navigationRules === null ? {} : { navigationRules }),
			};

			const webviewId = (await request(
				"webviewTagInit",
				webviewInitParams,
			)) as number;

			const sync = this.setupObservers(initialRect);
			const was = this.step({ on: "created", view: { id: webviewId, sync } });
			if (was.at !== "creating") {
				// The tag left the page meanwhile: nothing would ever remove this view.
				send("webviewTagRemove", { id: webviewId });
				return;
			}
			this.id = `electrobun-webview-${webviewId}`;
			webviewRegistry[webviewId] = this;
			if (was.pending) this.navigate(was.pending);

			sync.start();
			// Force immediate sync after initialization
			this.syncDimensions(true);

			// When adding a new webview, force all existing webviews to re-sync their positions
			// This handles layout changes caused by the new webview
			// Use requestAnimationFrame to ensure DOM layout is complete
			requestAnimationFrame(() => {
				Object.values(webviewRegistry).forEach((webview) => {
					if (webview !== this && webview.webviewId !== null) {
						webview.syncDimensions(true);
					}
				});
			});
		} catch (err) {
			this.step({ on: "failed" });
			console.error("Failed to init webview:", err);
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
				if (this.webviewId === null) return;
				send("webviewTagResize", {
					id: this.webviewId,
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

	// Navigation methods
	private navigate(navigation: WebviewTagNavigation) {
		if (this.webviewId === null) {
			// Kept only while the view is made. Before that the request reads the attribute itself.
			this.step({ on: "navigate", navigation });
			return;
		}

		if (navigation.kind === "url") {
			send("webviewTagUpdateSrc", {
				id: this.webviewId,
				url: navigation.value,
			});
		} else {
			send("webviewTagUpdateHtml", {
				id: this.webviewId,
				html: navigation.value,
			});
		}
	}

	loadURL(url: string) {
		if (this.getAttribute("src") === url) {
			this.navigate({ kind: "url", value: url });
		} else {
			this.setAttribute("src", url);
		}
	}

	loadHTML(html: string) {
		if (this._life.at === "creating" || this._life.at === "live") {
			this.navigate({ kind: "html", value: html });
			return;
		}
		// No view and none on its way: the next request reads the attribute.
		this.setAttribute("html", html);
	}

	reload() {
		if (this.webviewId !== null)
			send("webviewTagReload", { id: this.webviewId });
	}

	goBack() {
		if (this.webviewId !== null)
			send("webviewTagGoBack", { id: this.webviewId });
	}

	goForward() {
		if (this.webviewId !== null)
			send("webviewTagGoForward", { id: this.webviewId });
	}

	async canGoBack(): Promise<boolean> {
		if (this.webviewId === null) return false;
		return (await request("webviewTagCanGoBack", {
			id: this.webviewId,
		})) as boolean;
	}

	async canGoForward(): Promise<boolean> {
		if (this.webviewId === null) return false;
		return (await request("webviewTagCanGoForward", {
			id: this.webviewId,
		})) as boolean;
	}

	/** Returns false when system spell checking is unsupported by the renderer. */
	async setSpellCheck(enabled: boolean): Promise<boolean> {
		this.spellCheckEnabled = enabled;
		if (this.webviewId === null) return false;
		return (await request("webviewTagSetSpellCheck", {
			id: this.webviewId,
			enabled,
		})) as boolean;
	}

	// Visibility methods
	toggleTransparent(value?: boolean) {
		if (this.webviewId === null) return;
		this.transparent = value !== undefined ? value : !this.transparent;
		this.style.opacity = this.transparent ? "0" : "";
		send("webviewTagSetTransparent", {
			id: this.webviewId,
			transparent: this.transparent,
		});
	}

	togglePassthrough(value?: boolean) {
		if (this.webviewId === null) return;
		this.passthroughEnabled =
			value !== undefined ? value : !this.passthroughEnabled;
		this.style.pointerEvents = this.passthroughEnabled ? "none" : "";
		send("webviewTagSetPassthrough", {
			id: this.webviewId,
			enablePassthrough: this.passthroughEnabled,
		});
	}

	toggleHidden(value?: boolean) {
		if (this.webviewId === null) return;
		this.hidden = value !== undefined ? value : !this.hidden;
		send("webviewTagSetHidden", { id: this.webviewId, hidden: this.hidden });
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

	// Navigation rules
	setNavigationRules(rules: string[]) {
		if (this.webviewId !== null) {
			send("webviewTagSetNavigationRules", { id: this.webviewId, rules });
		}
	}

	// Find in page
	findInPage(
		searchText: string,
		options?: { forward?: boolean; matchCase?: boolean },
	) {
		if (this.webviewId === null) return;
		const forward = options?.forward !== false;
		const matchCase = options?.matchCase || false;
		send("webviewTagFindInPage", {
			id: this.webviewId,
			searchText,
			forward,
			matchCase,
		});
	}

	stopFindInPage() {
		if (this.webviewId !== null)
			send("webviewTagStopFind", { id: this.webviewId });
	}

	// DevTools
	openDevTools() {
		if (this.webviewId !== null)
			send("webviewTagOpenDevTools", { id: this.webviewId });
	}

	closeDevTools() {
		if (this.webviewId !== null)
			send("webviewTagCloseDevTools", { id: this.webviewId });
	}

	toggleDevTools() {
		if (this.webviewId !== null)
			send("webviewTagToggleDevTools", { id: this.webviewId });
	}

	// JavaScript execution
	executeJavascript(js: string) {
		if (this.webviewId === null) return;
		send("webviewTagExecuteJavascript", { id: this.webviewId, js });
	}

	// Event handling
	on(event: WebviewEventType, listener: (event: CustomEvent) => void) {
		if (!this._eventListeners[event]) this._eventListeners[event] = [];
		this._eventListeners[event].push(listener);
	}

	off(event: WebviewEventType, listener: (event: CustomEvent) => void) {
		if (!this._eventListeners[event]) return;
		const idx = this._eventListeners[event].indexOf(listener);
		if (idx !== -1) this._eventListeners[event].splice(idx, 1);
	}

	emit(event: WebviewEventType, detail: unknown) {
		const listeners = this._eventListeners[event];
		if (listeners) {
			const customEvent = new CustomEvent(event, { detail });
			listeners.forEach((fn) => fn(customEvent));
		}
	}

	// Property getters/setters
	get src(): string | null {
		return this.getAttribute("src");
	}
	set src(value: string | null) {
		if (value) {
			this.setAttribute("src", value);
		} else {
			this.removeAttribute("src");
		}
	}

	get html(): string | null {
		return this.getAttribute("html");
	}
	set html(value: string | null) {
		if (value) {
			this.setAttribute("html", value);
		} else {
			this.removeAttribute("html");
		}
	}

	get preload(): string | null {
		return this.getAttribute("preload");
	}
	set preload(value: string | null) {
		if (value) this.setAttribute("preload", value);
		else this.removeAttribute("preload");
	}

	get renderer(): "native" | "cef" {
		return (this.getAttribute("renderer") as "native" | "cef") || "native";
	}
	set renderer(value: "native" | "cef") {
		this.setAttribute("renderer", value);
	}

	// Sandbox is read-only after creation (set via attribute before adding to DOM)
	get sandbox(): boolean {
		return this.sandboxed;
	}
}

export function initWebviewTag() {
	// Register the custom element if not already registered
	for (const name of ["dominion-webview", "electrobun-webview"]) {
		// Every name needs a class of its own.
		if (!customElements.get(name)) customElements.define(name, class extends ElectrobunWebviewTag {});
	}

	// Add default styles for the tags
	// These can be easily overridden in the host document
	const injectStyles = () => {
		const style = document.createElement("style");
		style.textContent = `
dominion-webview, electrobun-webview {
	display: block;
	width: 800px;
	height: 300px;
	background: #fff;
	background-repeat: no-repeat !important;
	overflow: hidden;
}
`;
		// Insert at the beginning of <head> so app styles take precedence
		if (document.head?.firstChild) {
			document.head.insertBefore(style, document.head.firstChild);
		} else if (document.head) {
			document.head.appendChild(style);
		}
	};

	// document.head may not exist at document start, defer if needed
	if (document.head) {
		injectStyles();
	} else {
		document.addEventListener("DOMContentLoaded", injectStyles);
	}
}
