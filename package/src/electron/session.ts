// Sessions: cookies, storage, the proxy and downloads.
import { Session as Partition, type Cookie, type CookieFilter, type StorageType } from "../sdks/main/proc/session.ts";
import { basename, isAbsolute } from "cottontail:path";
import type { WebviewDownloadEvent } from "../sdks/main/proc/webviewDownloads.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { Protocol, protocol } from "./protocol.ts";
import { resolveHost } from "./resolveHost.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

const sameSites: Record<string, Cookie["sameSite"]> = { unspecified: undefined, no_restriction: "no_restriction", lax: "lax", strict: "strict" };
const parts = (url: unknown): URL => {
	if (typeof url !== "string" || !URL.canParse(url)) throw new Error("Failed to parse URL");
	return new URL(url);
};

class Cookies extends EventEmitter {
	#of: ReturnType<typeof Partition.fromPartition>["cookies"];
	constructor(of: ReturnType<typeof Partition.fromPartition>["cookies"]) {
		super();
		this.#of = of;
	}
	async get(filter: CookieFilter & { httpOnly?: boolean } = {}): Promise<object[]> {
		const { httpOnly, ...rest } = filter;
		return this.#of.get(rest).filter((c) => httpOnly === undefined || !!c.httpOnly === httpOnly).map((c) => ({
			...c, sameSite: c.sameSite ?? "unspecified", session: c.expirationDate === undefined, hostOnly: !c.domain?.startsWith("."),
		}));
	}
	async set(details: { url: string; name?: string; value?: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; expirationDate?: number; sameSite?: string }): Promise<void> {
		const url = parts(details.url);
		if (details.sameSite !== undefined && !Object.hasOwn(sameSites, details.sameSite)) throw new Error("Failed to convert 'sameSite'");
		const { name = "", value = "", path = "/", secure = false, httpOnly = false, expirationDate } = details;
		const sameSite = sameSites[details.sameSite ?? "unspecified"];
		const cookie: Cookie = { name, value, path, secure, httpOnly, domain: details.domain ?? url.hostname };
		if (sameSite) cookie.sameSite = sameSite;
		if (expirationDate !== undefined) cookie.expirationDate = expirationDate;
		if (!this.#of.set(cookie)) throw new Error("Failed to set cookie");
	}
	async remove(url: string, name: string): Promise<void> { this.#of.remove(parts(url).href, name); }
}
complete(Cookies, "Cookies", [], true);

const storages: Record<string, StorageType> = { cookies: "cookies", indexdb: "indexedDB", localstorage: "localStorage", websql: "webSQL", cachestorage: "cache" };

/** "asking" while 'will-download' runs; "refused" when a listener cancelled it there. The last three are the end. */
export type Download = "asking" | "refused" | "progressing" | "completed" | "cancelled" | "interrupted";
export type DownloadEvent = "cancel" | "begin" | "completed" | "cancelled" | "failed";
/** Every legal step. Any other pair changes nothing. */
export function downloadAfter(state: Download, event: DownloadEvent): Download {
	if (state === "completed" || state === "cancelled" || state === "interrupted") return state;
	switch (event) {
		// A download under way ends when core says that it has.
		case "cancel": return state === "asking" ? "refused" : state;
		case "begin": return state === "asking" ? "progressing" : state;
		case "failed": return "interrupted";
		default: return event;
	}
}
const over = (state: Download): boolean => state === "completed" || state === "cancelled" || state === "interrupted";

export class DownloadItem extends EventEmitter {
	#view: any;
	#last: WebviewDownloadEvent;
	#path = "";
	#state: Download = "asking";
	/** 'done' comes with the step into one of the ends, so once. */
	#step(what: DownloadEvent): void {
		const was = this.#state;
		this.#state = downloadAfter(was, what);
		if (!over(was) && over(this.#state)) this.emit("done", event(), this.#state);
	}
	#start = Date.now() / 1000;
	constructor(view: any, first: WebviewDownloadEvent) {
		super();
		this.#view = view;
		this.#last = first;
	}
	getURL(): string { return this.#last.url; }
	getFilename(): string { return this.#last.filename; }
	getReceivedBytes(): number { return this.#last.receivedBytes; }
	/** 0 when the server didn't say, as in Electron. */
	getTotalBytes(): number { return Math.max(0, this.#last.totalBytes); }
	getState(): string { return this.#state === "asking" ? "progressing" : this.#state === "refused" ? "cancelled" : this.#state; }
	getStartTime(): number { return this.#start; }
	getSavePath(): string { return this.#path; }
	get savePath(): string { return this.#path; }
	set savePath(path: string) { this.setSavePath(path); }
	/** Only while 'will-download' runs. The file must not exist yet. */
	setSavePath(path: string): void {
		if (typeof path !== "string" || !isAbsolute(path)) throw new TypeError("The path must be absolute");
		// Later the file is where it is: getSavePath must not say otherwise.
		if (this.#state === "asking") this.#path = path;
	}
	cancel(): void {
		const was = this.#state;
		this.#step("cancel");
		// While 'will-download' runs it is only noted: `begin` tells core, once.
		if (was === "progressing") this.#view.cancelDownload(this.#last.downloadId);
	}
	/** Called by webContents.ts with every later event. */
	static update(item: DownloadItem, e: WebviewDownloadEvent): void {
		item.#last = e;
		if (e.phase === "completed" || e.phase === "cancelled" || e.phase === "failed") item.#step(e.phase);
		else if (e.phase === "progress") item.emit("updated", event(), item.getState());
	}
	/** The page's view goes, and nothing more will be heard of a download that isn't over. */
	static gone(item: DownloadItem): void {
		if (over(item.#state)) return;
		try { item.#view.cancelDownload(item.#last.downloadId); } catch {}
		item.#step("cancelled");
	}
	/** After 'will-download': saves where the listener said, or asks the user. */
	static begin(item: DownloadItem, prevented: boolean): void {
		const { downloadId, filename } = item.#last;
		const refused = prevented || item.#state === "refused";
		item.#step("begin");
		if (refused) return void item.#view.cancelDownload(downloadId);
		if (item.#path) {
			const answer = item.#view.acceptDownload(downloadId, item.#path);
			if (answer !== "ok") {
				console.error(`The download can't be saved as ${item.#path}: ${answer}`);
				item.cancel();
			}
			return;
		}
		item.#view.saveDownloadAs(downloadId, { filename: basename(filename) || "download" });
	}
}
complete(DownloadItem, "DownloadItem", ["done", "updated"], true);

/** `http://host:port`, or Electron's `http=host:port;https=...` when all lead to one place. */
function proxyAddress(rules: string): string {
	const all = new Set(rules.split(";").map((rule) => rule.trim()).filter(Boolean).map((rule) => rule.replace(/^\w+=/, "")));
	const [one] = all;
	if (all.size !== 1 || one!.includes(",")) unsupported("session.setProxy with more than one proxy");
	return /^\w+:\/\//.test(one!) ? one! : `http://${one}`;
}

/** app.ts tells the app about new ones. */
export const sessionEvents = new EventEmitter();

type PermissionHandler = (contents: any, permission: string, callback: (granted: boolean) => void, details: object) => void;

export class Session extends EventEmitter {
	readonly partition: string;
	readonly cookies: Cookies;
	readonly protocol: Protocol;
	constructor(partition: string) {
		super();
		this.partition = partition;
		this.protocol = partition === "persist:default" ? protocol : new Protocol();
		this.cookies = new Cookies(Partition.fromPartition(partition).cookies);
	}
	#asks: PermissionHandler | null = null;
	/** Asked before a page gets the camera or microphone, which is all that WebKit asks an app about. Without one WebKit asks the user. */
	setPermissionRequestHandler(handler: PermissionHandler | null): void {
		if (handler !== null && typeof handler !== "function") throw new TypeError("The handler must be a function or null");
		this.#asks = handler;
	}
	/** 0 refuses, 1 grants, 2 leaves it to WebKit's question to the user. */
	static async ask(s: Session, contents: object, { origin, main, names }: { origin: string; main: boolean; names: string[] }, url: string): Promise<0 | 1 | 2> {
		const handler = s.#asks;
		// The app's own pages may.
		if (!handler) return origin.startsWith("views://") ? 1 : 2;
		return new Promise((resolve) => {
			try {
				handler(contents, "media", (granted) => resolve(granted === true ? 1 : 0), {
					isMainFrame: main, requestingUrl: main ? url : `${origin}/`, securityOrigin: `${origin}/`, mediaTypes: names.map((name) => name === "camera" ? "video" : "audio"),
				});
			} catch (error) {
				resolve(0);
				throw error;
			}
		});
	}
	resolveHost(host: string, options?: object): Promise<{ endpoints: { address: string; family: "ipv4" | "ipv6" }[] }> { return resolveHost("session.resolveHost", host, options); }
	isPersistent(): boolean { return this.partition.startsWith("persist:"); }
	async clearStorageData(options: { origin?: string; storages?: string[]; quotas?: string[] } = {}): Promise<void> {
		refuseOptions("session.clearStorageData", options, ["origin", "quotas"]);
		const types = options.storages?.map((name) => storages[name] ?? unsupported(`session.clearStorageData: the storage '${name}'`)) ?? "all";
		Partition.fromPartition(this.partition).clearStorageData(types);
	}
	async clearCache(): Promise<void> { Partition.fromPartition(this.partition).clearStorageData(["cache"]); }
	/** WebKit takes one proxy, before the first page of the session loads. */
	async setProxy(config: { mode?: string; proxyRules?: string; proxyBypassRules?: string; pacScript?: string }): Promise<void> {
		refuseOptions("session.setProxy", config, ["proxyBypassRules", "pacScript"]);
		if (config.mode && config.mode !== "fixed_servers") unsupported(`session.setProxy: the mode '${config.mode}'`);
		if (!config.proxyRules) unsupported("session.setProxy without proxyRules");
		const answer = Partition.configureNetwork(this.partition, { proxy: proxyAddress(config.proxyRules!) });
		if (answer !== "ok") throw new Error(`Setting the proxy failed: ${answer}`);
	}
	static fromPartition(partition: string, options?: { cache?: boolean }): Session {
		if (typeof partition !== "string") throw new TypeError("The partition must be a string");
		if (options?.cache === false) unsupported("session.fromPartition: the option 'cache'");
		if (!partition) return Session.defaultSession;
		let found = sessions.get(partition);
		if (!found) {
			sessions.set(partition, found = new Session(partition));
			sessionEvents.emit("created", found);
		}
		return found;
	}
	static get defaultSession(): Session { return Session.fromPartition("persist:default"); }
}
const sessions = new Map<string, Session>();
complete(Session, "Session", ["will-download"], true, "session");

export const session = Session;
