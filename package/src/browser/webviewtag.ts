// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import "./global.ts";

type WebviewEventTypes =
	| "will-navigate"
	| "did-navigate"
	| "did-navigate-in-page"
	| "did-commit-navigation"
	| "dom-ready"
	| "host-message"
	| "new-window-open"
	| "download-started"
	| "download-progress"
	| "download-completed"
	| "download-failed"
	| "load-started"
	| "load-committed"
	| "load-finished";

/**
 * Interface representing a <dominion-webview> custom element.
 * Use this to properly type webview elements obtained via querySelector.
 *
 * @example
 * const webview = document.querySelector('dominion-webview') as WebviewTagElement;
 * webview.loadURL('https://example.com');
 * webview.toggleHidden(false);
 */
interface WebviewTagElement extends HTMLElement {
	// Properties
	webviewId: number | null;
	maskSelectors: Set<string>;
	transparent: boolean;
	passthroughEnabled: boolean;
	spellCheckEnabled: boolean;
	hidden: boolean;
	readonly sandbox: boolean;

	// Attribute-backed properties (getters/setters)
	src: string | null;
	html: string | null;
	preload: string | null;
	renderer: "cef" | "native";

	// Mask management
	addMaskSelector(selector: string): void;
	removeMaskSelector(selector: string): void;

	// Navigation
	canGoBack(): Promise<boolean>;
	canGoForward(): Promise<boolean>;
	goBack(): void;
	goForward(): void;
	reload(): void;
	loadURL(url: string): void;
	loadHTML(html: string): void;
	setSpellCheck(enabled: boolean): Promise<boolean>;

	// Visibility and interaction
	toggleTransparent(transparent?: boolean): void;
	togglePassthrough(enablePassthrough?: boolean): void;
	toggleHidden(hidden?: boolean): void;

	// Events - listener receives a CustomEvent with detail property
	on(event: WebviewEventTypes, listener: (event: CustomEvent) => void): void;
	off(event: WebviewEventTypes, listener: (event: CustomEvent) => void): void;
	emit(event: WebviewEventTypes, detail: unknown): void;

	// Dimension sync
	syncDimensions(force?: boolean): void;

	// Navigation rules
	setNavigationRules(rules: string[]): void;

	// Find in page
	findInPage(
		searchText: string,
		options?: { forward?: boolean; matchCase?: boolean },
	): void;
	stopFindInPage(): void;

	// Developer tools
	openDevTools(): void;
	closeDevTools(): void;
	toggleDevTools(): void;

	// JavaScript execution
	executeJavascript(js: string): void;
}

// Augment global types so querySelector('dominion-webview') returns WebviewTagElement
declare global {
	interface HTMLElementTagNameMap {
		"dominion-webview": WebviewTagElement;
		/** The old name. */
		"electrobun-webview": WebviewTagElement;
	}
}

export { type WebviewTagElement, type WebviewEventTypes };
