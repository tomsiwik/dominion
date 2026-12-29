// Schemes of the app. WebKit takes them only while a view is made, so a window knows the ones that were registered as privileged
// or handled before it. A page of such a scheme is an ordinary one to WebKit: it has an origin, storage and a secure context.
import { bytes, call } from "../sdks/main/proc/core.ts";
import { complete } from "./base.ts";
import { host } from "./host.ts";
import { unsupported } from "./unsupported.ts";

type Handler = (request: Request) => Response | Promise<Response>;
/** What core tells about a request of a page. It waits until `endWebviewScheme`. */
export interface SchemeRequest { id: number; token: number; url: string; method: string; headers: Record<string, string>; body: string }

/** A page's request: the handler is asked, then its answer goes to the page part by part. It is over when all is sent, when it failed, or when the page left. */
export type Asked = { at: "asked" } | { at: "answering" } | { at: "over"; why: "sent" | "failed" | "left" };
export type AskedEvent = "begin" | "sent" | "fail" | "leave";
/** Every legal step. Any other pair changes nothing. */
export function askedAfter(state: Asked, event: AskedEvent): Asked {
	if (state.at === "over") return state;
	switch (event) {
		case "begin": return state.at === "asked" ? { at: "answering" } : state;
		case "sent": return state.at === "answering" ? { at: "over", why: "sent" } : state;
		case "fail": return { at: "over", why: "failed" };
		case "leave": return { at: "over", why: "left" };
	}
}
/** What tells the requests of a view that haven't ended that their page left. */
const waiting = new Map<number, Set<() => void>>();

const builtIn = new Set(["http", "https", "ws", "wss", "file", "about", "data", "blob", "javascript", "views", "appdata"]);
const privileged = new Set<string>();
const checked = (api: string, scheme: string): string => {
	if (typeof scheme !== "string" || !/^[a-z][a-z0-9+.-]*$/.test(scheme)) throw new TypeError(`${api}: '${scheme}' is not the name of a scheme`);
	if (builtIn.has(scheme)) unsupported(`${api}('${scheme}')`, "WebKit doesn't let an app answer for its own schemes");
	return scheme;
};

export class Protocol {
	#handlers = new Map<string, Handler>();

	registerSchemesAsPrivileged(schemes: { scheme: string; privileges?: Record<string, boolean> }[]): void {
		if (host.isReady()) throw new Error("protocol.registerSchemesAsPrivileged should be called before app is ready");
		for (const { scheme, privileges = {} } of schemes) {
			checked("protocol.registerSchemesAsPrivileged", scheme);
			for (const name of ["bypassCSP", "allowServiceWorkers", "allowExtensions"]) if (privileges[name]) unsupported(`protocol.registerSchemesAsPrivileged: the privilege '${name}'`);
		}
		for (const { scheme } of schemes) privileged.add(scheme);
	}
	handle(scheme: string, handler: Handler): void {
		checked("protocol.handle", scheme);
		if (typeof handler !== "function") throw new TypeError("protocol.handle needs a function");
		if (this.#handlers.has(scheme)) throw new Error(`Failed to register protocol: ${scheme}`);
		this.#handlers.set(scheme, handler);
	}
	unhandle(scheme: string): void {
		if (!this.#handlers.delete(scheme)) throw new Error(`Failed to unhandle protocol: ${scheme}`);
	}
	isProtocolHandled(scheme: string): boolean { return builtIn.has(scheme) || this.#handlers.has(scheme); }

	/** For a view that is about to be made. */
	static schemes(of: Protocol): string[] { return [...new Set([...privileged, ...of.#handlers.keys()])]; }
	/** For net.fetch. Undefined when the app doesn't handle the scheme. */
	static fetch(of: Protocol, request: Request): Promise<Response> | undefined {
		const handler = of.#handlers.get(new URL(request.url).protocol.slice(0, -1));
		return handler && Promise.resolve().then(() => handler(request));
	}
	/** Answers a page, part by part. The handler's request is aborted, and its answer cancelled, when the page leaves first. */
	static async serve(of: Protocol, { id, token, url, method, headers, body }: SchemeRequest): Promise<void> {
		let state: Asked = { at: "asked" };
		const stop = new AbortController();
		let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
		/** True for a step that was taken. */
		const step = (event: AskedEvent): boolean => state !== (state = askedAfter(state, event));
		const over = (): boolean => state.at === "over";
		const leave = (): void => {
			if (!step("leave")) return;
			stop.abort();
			reader?.cancel().catch(() => {});
		};
		const all = waiting.get(id) ?? new Set();
		waiting.set(id, all.add(leave));
		// Core has forgotten the request of a page that left, so only the others are answered.
		const fail = (): void => { if (step("fail")) call("endWebviewScheme", { token, ok: false }); };
		try {
			const data = body ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : undefined;
			const response = await Protocol.fetch(of, new Request(url, { method, headers, body: data, signal: stop.signal }));
			if (over()) return void (response instanceof Response && response.body?.cancel().catch(() => {}));
			if (!response) return fail();
			if (!(response instanceof Response)) throw new TypeError("The handler of protocol.handle must return a Response");
			if (response.status >= 300 && response.status < 400 && response.headers.has("location")) unsupported("A redirect from a handler of protocol.handle");
			// Response.error()
			if (!response.status) return fail();
			if (!call("beginWebviewScheme", { token, status: response.status, headers: [...response.headers] })) { leave(); return void response.body?.cancel(); }
			step("begin");
			reader = response.body?.getReader();
			for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
				if (over()) return;
				// The page has gone, or stopped waiting.
				if (part.value.length && !bytes("writeWebviewScheme", { token }, part.value)[0]) return leave();
			}
			if (step("sent")) call("endWebviewScheme", { token });
		} catch (error) {
			if (over()) return;
			console.error(`The handler for ${url} failed:`, error);
			fail();
		} finally {
			all.delete(leave);
			if (!all.size && waiting.get(id) === all) waiting.delete(id);
		}
	}
	/** The page of this view is gone. */
	static left(id: number): void {
		const all = waiting.get(id);
		waiting.delete(id);
		for (const leave of [...(all ?? [])]) leave();
	}
}
complete(Protocol, "Protocol", [], true, "protocol");

/** The default session's. */
export const protocol = new Protocol();
host.protocolFetch = (request) => Protocol.fetch(protocol, request);
