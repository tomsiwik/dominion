import { desktopRequest } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import EventEmitter from "./events.ts";
import { host } from "./host.ts";
import { resolveHost } from "./resolveHost.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";
import { WebSocket } from "./webSocket.ts";

type Init = RequestInit & { bypassCustomProtocolHandlers?: boolean };
type Options = Electron.ClientRequestConstructorOptions;

function send(request: Request, bypass?: boolean): Promise<Response> { return (!bypass && host.protocolFetch(request)) || fetch(request); }

/** The answer to a ClientRequest. */
export class IncomingMessage extends EventEmitter {
	statusCode: number;
	statusMessage: string;
	headers: Record<string, string | string[]> = {};
	rawHeaders: string[] = [];
	#body: ReadableStream<Uint8Array> | null;
	#stop: AbortSignal;
	#started = false;
	constructor(r: Response, stop: AbortSignal) {
		super();
		this.statusCode = r.status;
		this.statusMessage = r.statusText;
		for (const [name, value] of r.headers as any as Iterable<[string, string]>) {
			this.rawHeaders.push(name, value);
			const old = this.headers[name];
			this.headers[name] = name === "set-cookie" ? [...(old ?? []) as string[], value] : old === undefined ? value : `${old}, ${value}`;
		}
		this.#body = r.body;
		this.#stop = stop;
	}
	/** Reading begins with the first listener for the data or its end, as with a stream in Node. */
	on(name: string | symbol, f: (...args: any[]) => void): this {
		super.on(name, f);
		if (!this.#started && (name === "data" || name === "end")) { this.#started = true; void this.#read(); }
		return this;
	}
	async #read(): Promise<void> {
		// Listeners for the other events are added in this turn too.
		await Promise.resolve();
		try {
			const from = this.#body?.getReader();
			for (let c; from && !(c = await from.read()).done;) this.emit("data", c.value);
		} catch (error) { return void this.emit(this.#stop.aborted ? "aborted" : "error", error); }
		this.emit("end");
	}
}
complete(IncomingMessage, "IncomingMessage", ["data", "end", "error", "aborted"], true);

/** A request is written to until end(), then sent, and closed once: by its answer, a failure or abort(). */
export type Sending = "open" | "sent" | "closed";
/** Every legal step. Any other pair changes nothing. */
export function sendingAfter(state: Sending, event: "end" | "abort" | "done"): Sending {
	if (state === "open") return event === "end" ? "sent" : event === "abort" ? "closed" : state;
	if (state === "sent") return event === "end" ? state : "closed";
	return state;
}

export class ClientRequest extends EventEmitter {
	#method: string;
	#url: string;
	#redirect: string;
	#bypass: boolean | undefined;
	#headers = new Map<string, [string, string]>();
	#body: Uint8Array[] = [];
	#state: Sending = "open";
	/** 'close' comes with the step into "closed", so once. */
	#step(event: "end" | "abort" | "done"): void {
		const was = this.#state;
		this.#state = sendingAfter(was, event);
		if (was !== "closed" && this.#state === "closed") this.emit("close");
	}
	get #sent(): boolean { return this.#state !== "open"; }
	#follow = false;
	#stop = new AbortController();
	constructor(input: string | Options) {
		super();
		const o: Options = typeof input === "string" ? { url: input } : input;
		refuseOptions("net.request", o, ["session", "partition", "useSessionCookies", "credentials", "origin", "referrerPolicy", "cache", "priority", "priorityIncremental"]);
		this.#method = (o.method ?? "GET").toUpperCase();
		this.#url = new URL(o.url ?? `${o.protocol ?? "http:"}//${o.hostname ?? o.host ?? "localhost"}${o.port ? `:${o.port}` : ""}${o.path ?? "/"}`).href;
		this.#redirect = o.redirect ?? "follow";
		if (!["follow", "error", "manual"].includes(this.#redirect)) throw new Error("redirect mode should be one of follow, error or manual");
		this.#bypass = o.bypassCustomProtocolHandlers;
		for (const [name, value] of Object.entries(o.headers ?? {})) this.setHeader(name, value as string);
	}
	setHeader(name: string, value: string | string[]): void {
		if (typeof name !== "string") throw new TypeError("`name` should be a string in setHeader(name, value)");
		if (value === undefined || value === null) throw new Error("`value` required in setHeader(\"name\", value)");
		if (this.#sent) throw new Error("Can't set headers after they are sent");
		this.#headers.set(name.toLowerCase(), [name, Array.isArray(value) ? value.join(", ") : String(value)]);
	}
	getHeader(name: string): string | undefined { return this.#headers.get(name.toLowerCase())?.[1]; }
	removeHeader(name: string): void {
		if (this.#sent) throw new Error("Can't remove headers after they are sent");
		this.#headers.delete(name.toLowerCase());
	}
	/** Everything is sent together, at end(). */
	write(chunk: string | Uint8Array, encoding?: string | (() => void), callback?: () => void): boolean {
		if (this.#sent) throw new Error("write after end");
		if (typeof chunk !== "string" && !(chunk instanceof Uint8Array)) throw new TypeError("First argument must be a string or Buffer");
		if (typeof encoding === "string" && !/^utf-?8$/i.test(encoding)) unsupported(`ClientRequest.write: the encoding '${encoding}'`);
		this.#body.push(typeof chunk === "string" ? new TextEncoder().encode(chunk) : new Uint8Array(chunk));
		const done = typeof encoding === "function" ? encoding : callback;
		if (done) setTimeout(done, 0);
		return true;
	}
	end(chunk?: string | Uint8Array | (() => void), encoding?: string | (() => void), callback?: () => void): this {
		if (this.#sent) return this;
		const done = [chunk, encoding, callback].find((f) => typeof f === "function") as (() => void) | undefined;
		if (chunk !== undefined && typeof chunk !== "function") this.write(chunk, typeof encoding === "string" ? encoding : undefined);
		this.#step("end");
		if (done) this.once("finish", done);
		setTimeout(() => void this.#run(), 0);
		return this;
	}
	abort(): void {
		if (this.#stop.signal.aborted) return;
		// After the answer this still stops the reading of its body.
		this.#stop.abort();
		this.emit("abort");
		this.#step("abort");
	}
	/** Only during 'redirect'. */
	followRedirect(): void { this.#follow = true; }

	async #run(): Promise<void> {
		const stop = this.#stop.signal;
		let body: Uint8Array<ArrayBuffer> | undefined;
		if (this.#body.length) {
			body = new Uint8Array(this.#body.reduce((n, b) => n + b.length, 0));
			let at = 0;
			for (const b of this.#body) { body.set(b, at); at += b.length; }
		}
		try {
			this.emit("finish");
			for (let left = 20; ; left--) {
				if (stop.aborted) return;
				const r = await send(new Request(this.#url, { method: this.#method, headers: [...this.#headers.values()], body, redirect: "manual", signal: stop }), this.#bypass);
				if (stop.aborted) return;
				const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
				if (to === null) { this.emit("response", new IncomingMessage(r, stop)); break; }
				await r.body?.cancel();
				if (this.#redirect === "error") throw new Error("Attempted to redirect, but redirect policy was 'error'");
				if (!left) throw new Error("net::ERR_TOO_MANY_REDIRECTS");
				const next = new URL(to, this.#url);
				if (next.protocol !== "http:" && next.protocol !== "https:") throw new Error("net::ERR_UNSAFE_REDIRECT");
				if ((r.status === 303 && this.#method !== "HEAD") || ((r.status === 301 || r.status === 302) && this.#method === "POST")) {
					this.#method = "GET";
					body = undefined;
					for (const h of ["content-type", "content-length"]) this.#headers.delete(h);
				}
				// Secrets for one server aren't for the next.
				if (next.origin !== new URL(this.#url).origin) for (const h of ["authorization", "cookie", "proxy-authorization"]) this.#headers.delete(h);
				this.#url = next.href;
				this.#follow = this.#redirect === "follow";
				const headers: Record<string, string[]> = {};
				for (const [name, value] of r.headers as any as Iterable<[string, string]>) (headers[name] ??= []).push(value);
				this.emit("redirect", r.status, this.#method, next.href, headers);
				if (!this.#follow) throw new Error("Redirect was cancelled");
			}
		} catch (error) {
			if (stop.aborted) return;
			// Without a listener 'error' throws. The request is closed all the same.
			try { this.emit("error", error); } finally { this.#step("done"); }
			return;
		}
		this.#step("done");
	}
}
complete(ClientRequest, "ClientRequest", ["response", "redirect", "finish", "abort", "error", "close"], true);

export const net = complete({
	fetch(input: string | Request, init: Init = {}): Promise<Response> {
		const { bypassCustomProtocolHandlers, ...rest } = init;
		try { return send(new Request(input, rest), bypassCustomProtocolHandlers); } catch (error) { return Promise.reject(error); }
	},
	request: (options: string | Options): ClientRequest => new ClientRequest(options),
	/** Whether the Mac has a network connection. true doesn't prove that the internet answers, as in Electron. */
	isOnline: (): boolean => desktopRequest.networkOnline() ?? unsupported("net.isOnline", "the system can't tell now"),
	get online() { return this.isOnline(); },
	resolveHost: (host: string, options?: Electron.ResolveHostOptions) => resolveHost("net.resolveHost", host, options),
	WebSocket,
}, "Net", []);
