// A page's main frame. WebKit doesn't tell the main process about the frames inside it.
import { complete } from "./base.ts";
import EventEmitter from "./events.ts";

export class WebFrameMain extends EventEmitter {
	#of: any;
	#url: string | undefined;
	/** `url` is where a message came from. The view may show another page by the time somebody looks. */
	constructor(of: any, url?: string) {
		super();
		this.#of = of;
		this.#url = url;
	}
	static owner(frame: WebFrameMain): any { return frame.#of; }
	get url(): string { return this.#url ?? this.#of.getURL(); }
	get origin(): string { const { origin, protocol, host } = new URL(this.url || "about:blank"); return origin === "null" && protocol === "views:" ? `${protocol}//${host}` : origin; }
	get processId(): number { return this.#of.id; }
	get routingId(): number { return 1; }
	get top(): WebFrameMain { return this; }
	get parent(): null { return null; }
	get ipc(): unknown { return this.#of.ipc; }
	get detached(): boolean { return this.isDestroyed(); }
	isDestroyed(): boolean { return this.#of.isDestroyed(); }
	reload(): boolean { this.#of.reload(); return true; }
	send(channel: string, ...args: unknown[]): void { this.#of.send(channel, ...args); }
	postMessage(channel: string, message: unknown, transfer?: unknown[]): void { this.#of.postMessage(channel, message, transfer); }
	executeJavaScript(code: string, userGesture?: boolean): Promise<unknown> { return this.#of.executeJavaScript(code, userGesture); }
}
complete(WebFrameMain, "WebFrameMain", [], true);
