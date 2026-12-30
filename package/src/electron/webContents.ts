// WebContents on the SDK's BrowserView. Every page runs renderer.ts first; see there for how the two sides talk.
import { makeTempDir, readFile, readTextSync, remove } from "cottontail:fs";
import { isAbsolute, join } from "cottontail:path";
import { arch, platform, version } from "cottontail:process";
import { BrowserView } from "../sdks/main/core/BrowserView.ts";
import { call, on as onCore } from "../sdks/main/proc/core.ts";
import electrobunEventEmitter from "../sdks/main/events/eventEmitter.ts";
import { webviewRequest } from "../sdks/main/proc/webviewNative.ts";
import type { WebviewDownloadEvent } from "../sdks/main/proc/webviewDownloads.ts";
import type { WebviewLifecycleEvent } from "../sdks/main/proc/webviewLifecycle.ts";
import { appPath } from "./place.ts";
import { complete } from "./base.ts";
import { encode, decode, type Wire } from "./clone.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { IpcMain, receiveIpc } from "./ipc.ts";
import { Protocol } from "./protocol.ts";
import { rendererScript } from "./renderer.gen.ts";
import { DownloadItem, Session } from "./session.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";
import { fileAddress, type LoadFileOptions } from "./url.ts";
import { WebFrameMain } from "./webFrameMain.ts";

export interface WebPreferences {
	preload?: string;
	partition?: string;
	session?: Session;
	zoomFactor?: number;
	spellcheck?: boolean;
	/** The preload script in a JavaScript world of its own. On unless it is false. */
	contextIsolation?: boolean;
	[option: string]: unknown;
}

/** Options that change nothing when they say what is so anyway. Any other value of theirs throws. */
const fixed: Record<string, unknown> = {
	nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false,
	webviewTag: false, javascript: true, images: true, plugins: false, experimentalFeatures: false, offscreen: false, devTools: true, safeDialogs: false,
};
const used = new Set(["preload", "partition", "session", "zoomFactor", "spellcheck", "contextIsolation"]);

export function checkPreferences(api: string, preferences: WebPreferences): void {
	for (const [name, value] of Object.entries(preferences)) {
		if (value === undefined || used.has(name)) continue;
		if (Object.hasOwn(fixed, name) && fixed[name] === value) continue;
		unsupported(`${api}: webPreferences.${name}`);
	}
}

const destroyed = () => new TypeError("Object has been destroyed");
const failure = (errno: number, code: string, url: string) => Object.assign(new Error(`${code} (${errno}) loading '${url}'`), { code, errno, url });
const newToken = (): string => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
/** Whether `code` is one expression. Then a page can run it whatever its content security policy says. */
const isExpression = (code: string): boolean => {
	// A line comment at the end would swallow the bracket, so that goes on a line of its own.
	try { new Function(`return (${code}\n)`); return true; } catch { return false; }
};

const all = new Map<number, WebContents>();
let warned = false;
let lastJob = 0;

export type Place = { windowId: number; frame: { x: number; y: number; width: number; height: number }; autoResize: boolean; transparent?: boolean };

/** The promise of a loadURL. */
export type Load = PromiseWithResolvers<void> & { url: string };
/** A script for the page. `send` hands it to the page; the page's answer settles `job`. */
export type Script = { id: string; job: PromiseWithResolvers<any>; send(): void };
/** The document a view shows, with the scripts that belong to it. */
export type Doc =
	/** None yet, or its renderer died. Scripts wait for one. */
	| { at: "none"; waiting: Script[] }
	/** WebKit shows it, and renderer.ts hasn't said that it runs. Scripts wait for that. */
	| { at: "loading"; waiting: Script[] }
	/** renderer.ts runs. `jobs` are the scripts it hasn't answered. */
	| { at: "ready"; jobs: Map<string, Script> };
/** Where a WebContents is with its view and its main frame. One value: nothing else remembers it. */
export type Page =
	/** No view yet. `load` and `zoom` begin when a WebContentsView comes into a window. */
	| { at: "unattached"; load: Load | null; zoom: number | null }
	| { at: "idle"; doc: Doc }
	/** The app sent the view somewhere and WebKit hasn't begun. `to` is the address, true for a step in the history whose address nobody knows before, and null once WebKit asked about it. */
	| { at: "asked"; to: string | true | null; load: Load | null; doc: Doc }
	/** WebKit loads. `navigation` is core's number for this load, and `load` the app's promise when the app began it. */
	| { at: "loading"; navigation: number; load: Load | null; doc: Doc }
	/** The renderer died. A new load brings the page back. */
	| { at: "crashed"; doc: Doc }
	/** The view is gone: its window closed, or `close` was called. */
	| { at: "gone" };
export type PageEvent =
	| { type: "attach" }
	| { type: "zoom"; factor: number }
	/** loadURL, reload, goBack and goForward. */
	| { type: "ask"; to: string | true; load: Load | null }
	/** WebKit asked whether the app's own address may load. */
	| { type: "decided" }
	/** The address changed within the document. */
	| { type: "moved" }
	| { type: "started"; navigation: number }
	| { type: "committed" }
	/** renderer.ts said that the document is there. */
	| { type: "ready" }
	| { type: "finished"; navigation: number }
	/** Failed or cancelled. `refused` when core turned the address away, which has a number of its own. */
	| { type: "failed"; navigation: number; url: string; refused: boolean }
	| { type: "crashed" }
	| { type: "gone" };

const sameAddress = (a: string, b: string): boolean => URL.canParse(a) && URL.canParse(b) && new URL(a).href === new URL(b).href;
/** Every legal step. Any other pair changes nothing. */
export function pageAfter(page: Page, event: PageEvent): Page {
	if (page.at === "gone") return page;
	if (event.type === "gone") return { at: "gone" };
	if (page.at === "unattached") {
		switch (event.type) {
			// The last one wins: the view will load one address.
			case "ask": return { ...page, load: event.load };
			case "zoom": return { ...page, zoom: event.factor };
			case "attach": return page.load ? { at: "asked", to: page.load.url, load: page.load, doc: { at: "none", waiting: [] } } : { at: "idle", doc: { at: "none", waiting: [] } };
			default: return page;
		}
	}
	const { doc } = page;
	switch (event.type) {
		case "attach": case "zoom": return page;
		case "ask": return { at: "asked", to: event.to, load: event.load, doc };
		case "decided": return page.at === "asked" && page.to !== null ? { ...page, to: null } : page;
		// A step in the history that stayed in the document is done, and no load will say so.
		case "moved": return page.at === "asked" && page.to === true && !page.load ? { at: "idle", doc } : page;
		case "started": return { at: "loading", navigation: event.navigation, load: page.at === "asked" ? page.load : null, doc };
		case "committed": {
			// Scripts that wait for a page wait for this one.
			const next: Doc = { at: "loading", waiting: doc.at === "ready" ? [] : doc.waiting };
			return page.at === "crashed" ? { at: "idle", doc: next } : { ...page, doc: next };
		}
		case "ready": return doc.at === "loading" ? { ...page, doc: { at: "ready", jobs: new Map() } } : page;
		case "finished": {
			// A whole document is ready even when renderer.ts didn't get to say so.
			const next: Doc = doc.at === "loading" ? { at: "ready", jobs: new Map() } : doc;
			if (page.at === "loading" && page.navigation === event.navigation) return { at: "idle", doc: next };
			return next === doc ? page : { ...page, doc: next };
		}
		case "failed":
			// A document that began is as whole as it will get. Without one, the scripts that waited for it are given up.
			if (page.at === "loading" && page.navigation === event.navigation) return { at: "idle", doc: doc.at === "none" ? { at: "none", waiting: [] } : doc.at === "loading" ? { at: "ready", jobs: new Map() } : doc };
			if (page.at === "asked" && event.refused && page.load && sameAddress(page.load.url, event.url)) return { at: "idle", doc };
			return page;
		case "crashed": return page.at === "crashed" ? page : { at: "crashed", doc: { at: "none", waiting: [] } };
	}
}
const loadOf = (page: Page): Load | null => page.at === "unattached" || page.at === "asked" || page.at === "loading" ? page.load : null;
const docOf = (page: Page): Doc | null => page.at === "unattached" || page.at === "gone" ? null : page.doc;
/** Electron's isLoading: from loadURL, or from WebKit's start, until the load ends. */
const busy = (page: Page): boolean => page.at === "loading" || !!loadOf(page);

/** A page can change its address only within this. */
const siteOf = (url: string): string => { const { protocol, host } = new URL(url || "about:blank"); return `${protocol}//${host}`; };

export class WebContents extends EventEmitter {
	#id?: number;
	#session: Session;
	get id(): number { return this.#id ?? unsupported("webContents.id before its WebContentsView is in a window"); }
	get session(): Session { return this.#session; }
	/** The SDK's view. Undefined until a WebContentsView is in a window. */
	view: BrowserView<any> | undefined;
	windowOpenHandler: ((details: any) => any) | null = null;
	/** Made by window.ts: opens what a page asked for, when the handler allows it. */
	static open: (opener: WebContents, url: string, options: object | undefined) => void = () => unsupported("window.open");
	#preferences: WebPreferences;
	#token = newToken();
	#isolated: boolean;
	/** For the page's half of isolate.ts, which only runs what executeJavaScript sends it. */
	#pageToken = newToken();
	#meeting = newToken();
	/** The app's schemes that WebKit knows in this view. */
	#schemes: string[] | undefined;
	#background: string;
	#ipc?: IpcMain;
	#frame?: WebFrameMain;
	#url = "";
	/** What WebKit last said it shows. */
	#site = "";
	#title = "";
	#focused = false;
	#page: Page = { at: "unattached", load: null, zoom: null };
	/**
	 * The only place the page's state changes. What the step leaves behind is settled here: a load that is over, with `error` unless
	 * it finished, and scripts whose document went. True when the page stopped loading.
	 */
	#step(event: PageEvent, error?: Error): boolean {
		const was = this.#page, now = this.#page = pageAfter(was, event);
		const load = loadOf(was);
		if (load && load !== loadOf(now)) {
			if (event.type === "finished") load.resolve();
			else load.reject(error ?? failure(-3, "ERR_ABORTED", load.url));
		}
		const old = docOf(was), doc = docOf(now);
		if (old && old !== doc) {
			const why = (): Error => event.type === "gone" ? destroyed() : new Error(event.type === "crashed" ? "The renderer process is gone" : event.type === "failed" ? "The page didn't load" : "The page went away before the script was done");
			if (old.at === "ready") for (const script of old.jobs.values()) script.job.reject(why());
			else if (doc?.at === "ready") for (const script of old.waiting) WebContents.#run(doc, script);
			// The next document keeps the list when the scripts go on waiting for it.
			else if (!doc || doc.waiting !== old.waiting) for (const script of old.waiting) script.job.reject(why());
		}
		return busy(was) && !busy(now);
	}
	static #run(doc: Doc & { at: "ready" }, script: Script): void {
		doc.jobs.set(script.id, script);
		try { script.send(); } catch (error) { doc.jobs.delete(script.id); script.job.reject(error); }
	}
	#downloads = new Map<number, DownloadItem>();
	#level = 0;

	constructor(preferences: WebPreferences = {}, background = "", api = "WebContents") {
		super();
		checkPreferences(api, preferences);
		const { session, partition, preload } = preferences;
		if (session !== undefined && !(session instanceof Session)) throw new TypeError("webPreferences.session must be a Session");
		if (preload !== undefined && !isAbsolute(preload)) throw new Error("webPreferences.preload must be an absolute path");
		if (preload && preferences.contextIsolation === false && !warned) {
			warned = true;
			console.warn("contextIsolation is off: the preload script shares the page's JavaScript world. Only load pages you trust in a window with a preload script.");
		}
		this.#preferences = preferences;
		this.#isolated = preferences.contextIsolation !== false;
		this.#background = background;
		this.#session = session ?? (partition ? Session.fromPartition(partition) : Session.defaultSession);
	}

	/** Makes the page's view in a window. Nothing before this has a page to act on. */
	attach({ windowId, frame, autoResize, transparent = false }: Place): void {
		let made: WebContents | undefined;
		this.#schemes = Protocol.schemes(this.session.protocol);
		call("setNextWebviewSchemes", { schemes: this.#schemes });
		const view = new BrowserView<any>({
			windowId, frame, autoResize, preload: this.#isolated ? `${rendererScript}.page("${this.#meeting}", "${this.#pageToken}");` : this.#script("window.__electrobunWebviewId"),
			partition: this.session.partition, startTransparent: transparent,
			// Only a preload script in the page's own world needs the page's bridge to the main process.
			sandbox: this.#isolated || !this.#preferences.preload, allowedProtocols: { views: true, appData: false }, spellCheck: this.#preferences.spellcheck ?? true,
			rpc: { setTransport: (transport: any) => transport.registerHandler?.((message: unknown) => { if (made) made.#receive(message); }) },
			onDownload: (e) => { if (made) made.#download(e); },
		});
		made = this;
		this.view = view;
		this.#id = view.id;
		all.set(view.id, this);
		const was = this.#page;
		this.#step({ type: "attach" });
		if (this.#isolated) {
			if (!webviewRequest.isolateWebview({ id: view.id, script: this.#script(String(view.id)) })) throw new Error("The preload script could not be isolated");
		} else electrobunEventEmitter.on(`host-message-${view.id}`, (e: any) => this.#receive(e.data.detail));
		call("holdWebviewDecisions", { id: view.id });
		electrobunEventEmitter.on(`did-navigate-in-page-${view.id}`, () => {
			// Any page can send this, with any address. So it is only a reason to ask.
			if (!this.isDestroyed()) this.#tell(`"where"`);
		});
		electrobunEventEmitter.on(`new-window-open-${view.id}`, (e: any) => this.#open(e.data.detail));
		// What was asked for before there was a view. A zoom that was set since wins over the preference.
		if (was.at === "unattached" && was.zoom) view.setPageZoom(was.zoom);
		else if (this.#preferences.zoomFactor) this.setZoomFactor(this.#preferences.zoomFactor);
		if (was.at === "unattached" && was.load) view.loadURL(was.load.url);
	}

	/** The view's preload: renderer.ts with this page's settings, and the app's script as a function of its own. */
	#script(id: string): string {
		const { preload } = this.#preferences;
		let source = "";
		if (preload) {
			try {
				source = readTextSync(preload);
				if (/\.mjs$/.test(preload)) throw new Error("A preload script can't be an ES module");
				new Function("require", "module", "exports", "process", source);
			} catch (error) {
				source = "";
				console.error(`Unable to load preload script: ${preload}`, error);
				setTimeout(() => this.emit("preload-error", event(), preload, error), 0);
			}
		}
		const settings = `${this.#isolated ? `isolated: "${this.#meeting}", ` : ""}token: "${this.#token}", id: ${id}, background: ${JSON.stringify(this.#background)}, platform: "${platform}", arch: "${arch}", version: ${JSON.stringify(version)}`;
		return `${rendererScript}.start({ ${settings}${source && `, preload: function (require, module, exports, process) {\n${source}\n}`} });`;
	}

	#live(): BrowserView<any> {
		if (this.isDestroyed()) throw destroyed();
		return this.view ?? unsupported("Using webContents before its WebContentsView is in a window");
	}
	/** Everything after the token must be JavaScript already. */
	#tell(rest: string): void {
		const view = this.#live(), js = `window.__dominionElectron?.("${this.#token}",${rest})`;
		if (this.#isolated) webviewRequest.evaluateInIsolatedWorld({ id: view.id, js });
		else view.executeJavascript(js);
	}
	/** What a script sent from a world that no page can reach. */
	static heard(id: number, text: string): void {
		const c = all.get(id);
		if (c && c.#isolated) c.#receive(JSON.parse(text));
	}

	#receive(message: unknown): void {
		// The page can post too. Only renderer.ts knows the token.
		if (this.#page.at === "gone" || !Array.isArray(message) || message[0] !== this.#token) return;
		const [, kind, a, b, c] = message, from: unknown = message[message.length - 1];
		if (typeof from !== "string") return;
		// Late news of the page before, or a false address from a page that shares its world with the preload script.
		if (!["ipc", "done", "preload-error"].includes(kind) && siteOf(from) !== siteOf(this.#site)) return;
		switch (kind) {
			case "ipc":
				// The page may have changed by the time a handler is done. Its ids don't match those of the next.
				return receiveIpc(this, a, b, c, from, (answer) => { if (!this.isDestroyed()) this.#tell(`"reply",${b},${JSON.stringify(answer)}`); });
			case "done": {
				const doc = docOf(this.#page), job = doc?.at === "ready" ? doc.jobs.get(a)?.job : undefined;
				if (doc?.at === "ready") doc.jobs.delete(a);
				if (!b) return void job?.reject(new Error(c));
				try { job?.resolve(decode(c)); } catch (error) { job?.reject(error); }
				return;
			}
			case "where":
				if (from === this.#url) return;
				this.#url = from;
				this.#step({ type: "moved" });
				return void this.emit("did-navigate-in-page", event(), from, true, this.id, 1);
			case "title": {
				this.#title = a;
				const e = event();
				this.emit("page-title-updated", e, a, true);
				this.emit("-title", a, e);
				return;
			}
			case "console": {
				const [level, message, lineNumber, sourceId] = a;
				const e = event({ message, level: ["debug", "info", "warning", "error"][level], lineNumber, sourceId, frame: this.mainFrame });
				return void this.emit("console-message", e, level, message, lineNumber, sourceId);
			}
			case "context-menu": return void this.emit("context-menu", event(), { ...a, frame: this.mainFrame, referrerPolicy: { url: "", policy: "default" } });
			case "dom-ready":
				this.#step({ type: "ready" });
				return void this.emit("dom-ready", event());
			case "focus":
				if (this.#focused === a) return;
				this.#focused = a;
				return void this.emit(a ? "focus" : "blur");
			case "preload-error": return void this.emit("preload-error", event(), this.#preferences.preload, new Error(a));
		}
	}

	/** Whether a page may load. Only one that the page itself goes to is up to the app. */
	static mayGo(c: WebContents, url: string): boolean {
		const page = c.#page;
		if (page.at === "gone") return false;
		// A page that goes elsewhere in the same moment is not the app.
		if (page.at === "asked" && (page.to === true || (page.to && new URL(page.to).href === new URL(url).href))) {
			c.#step({ type: "decided" });
			return true;
		}
		// To another place in the same page.
		if (url.includes("#") && url.split("#")[0] === c.#url.split("#")[0]) return true;
		const e = event({ url, isSameDocument: false, isMainFrame: true, frame: c.mainFrame, initiator: null });
		c.emit("will-navigate", e, url, false, true, c.id, 1);
		return !e.defaultPrevented;
	}

	#loads(url: string): boolean {
		return /^(https?|file|views|data|about|blob):/i.test(url) || (this.#schemes ?? Protocol.schemes(this.session.protocol)).includes(new URL(url).protocol.slice(0, -1));
	}

	#open(detail: any): void {
		const url = detail?.url;
		if (typeof url !== "string" || !URL.canParse(url) || !this.#loads(url)) return;
		// The page can say this without WebKit, which keeps pages of the web from local files. The app's own files are as private.
		const { protocol } = new URL(url);
		if ((protocol === "file:" || protocol === "views:") && new URL(this.#site || "about:blank").protocol !== protocol) return;
		const answer = this.windowOpenHandler ? this.windowOpenHandler({ url, frameName: "", features: "", disposition: detail.isCmdClick ? "background-tab" : "foreground-tab", referrer: { url: "", policy: "default" } }) : { action: "allow" };
		if (answer?.action === "allow") WebContents.open(this, url, answer.overrideBrowserWindowOptions);
	}

	#download(e: WebviewDownloadEvent): void {
		if (e.phase === "requested") {
			const item = new DownloadItem(this.view, e), sent = event();
			this.#downloads.set(e.downloadId, item);
			this.session.emit("will-download", sent, item, this);
			DownloadItem.begin(item, sent.defaultPrevented);
			return;
		}
		const item = this.#downloads.get(e.downloadId);
		if (!item) return;
		if (e.phase === "completed" || e.phase === "cancelled" || e.phase === "failed") this.#downloads.delete(e.downloadId);
		DownloadItem.update(item, e);
	}

	static lifecycle(e: WebviewLifecycleEvent): void {
		const c = all.get(e.webviewId);
		if (!c || c.#page.at === "gone") return;
		const details = () => event({ url: e.url, isSameDocument: false, isMainFrame: true, frame: c.mainFrame });
		// The state changes before the listeners run, so that they can start another load.
		switch (e.phase) {
			case "started":
				c.#step({ type: "started", navigation: e.navigationId });
				c.emit("did-start-loading");
				return void c.emit("did-start-navigation", details(), e.url, false, true, c.id, 1);
			case "redirected": return void c.emit("did-redirect-navigation", details(), e.url, false, true, c.id, 1);
			case "committed":
				c.#url = c.#site = e.url;
				c.#step({ type: "committed" });
				// The page that had the keyboard is gone. The next one says for itself whether it has it.
				if (c.#focused) { c.#focused = false; c.emit("blur"); }
				return void c.emit("did-navigate", event(), e.url, e.code || -1, "");
			case "finished": {
				const stopped = c.#step({ type: "finished", navigation: e.navigationId });
				c.emit("did-frame-finish-load", event(), true, c.id, 1);
				c.emit("did-finish-load", event());
				if (stopped) c.emit("did-stop-loading");
				return;
			}
			case "failed": case "blocked": case "cancelled": {
				const [errno, code] = e.phase === "failed" ? [e.code || -2, e.reason || "ERR_FAILED"] : e.phase === "blocked" ? [-20, "ERR_BLOCKED_BY_CLIENT"] : [-3, "ERR_ABORTED"];
				// Only the load with this number ends. News of the one before must not end the one the app has begun since.
				const stopped = c.#step({ type: "failed", navigation: e.navigationId, url: e.url, refused: e.phase === "blocked" }, failure(errno, code, e.url));
				c.emit("did-fail-load", event(), errno, code, e.url, true, c.id, 1);
				if (stopped) c.emit("did-stop-loading");
				return;
			}
			case "renderer-gone": {
				const stopped = c.#step({ type: "crashed" }, failure(-1000, "ERR_FAILED", e.url));
				c.emit("render-process-gone", event(), { reason: "crashed", exitCode: e.code });
				if (stopped) c.emit("did-stop-loading");
			}
		}
	}

	/** The view is gone: its window closed, or `close` was called. */
	static gone(c: WebContents): void {
		if (c.#page.at === "gone") return;
		c.#step({ type: "gone" });
		c.#focused = false;
		for (const item of c.#downloads.values()) DownloadItem.gone(item);
		c.#downloads.clear();
		const { view } = c;
		if (view) {
			all.delete(view.id);
			Protocol.left(view.id);
			for (const name of ["host-message", "did-navigate-in-page", "new-window-open"]) electrobunEventEmitter.removeAllListeners(`${name}-${view.id}`);
			view.remove();
		}
		c.emit("destroyed");
	}

	static getAllWebContents(): WebContents[] { return [...all.values()]; }
	static getFocusedWebContents(): WebContents | null { return [...all.values()].find((c) => c.#focused) ?? null; }
	static fromId(id: number): WebContents | undefined { return all.get(id); }
	static fromFrame(frame: WebFrameMain): WebContents | undefined { return [...all.values()].find((c) => c === WebFrameMain.owner(frame)); }

	/** Made on first use, since most apps only use ipcMain. */
	get ipc(): IpcMain { return (this.#ipc ??= complete(new IpcMain(), "IpcMain")); }
	get mainFrame(): WebFrameMain { return (this.#frame ??= new WebFrameMain(this)); }
	setWindowOpenHandler(handler: ((details: any) => any) | null): void { this.windowOpenHandler = handler; }
	isDestroyed(): boolean { return this.#page.at === "gone" || !!this.view?.isRemoved; }
	close(): void { WebContents.gone(this); }
	getType(): string { return "window"; }
	getURL(): string { if (this.isDestroyed()) throw destroyed(); return this.#url; }
	getTitle(): string { if (this.isDestroyed()) throw destroyed(); return this.#title; }
	isLoading(): boolean { if (this.isDestroyed()) throw destroyed(); return busy(this.#page); }
	isLoadingMainFrame(): boolean { return this.isLoading(); }
	isCrashed(): boolean { return this.#page.at === "crashed"; }
	isFocused(): boolean { return this.#focused; }

	loadURL(url: string, options: object = {}): Promise<void> {
		if (this.isDestroyed()) throw destroyed();
		refuseOptions("webContents.loadURL", options, ["httpReferrer", "userAgent", "extraHeaders", "postData", "baseURLForDataURL"]);
		if (!URL.canParse(url)) {
			const error = failure(-300, "ERR_INVALID_URL", url), failed = Promise.reject(error);
			// As in Electron, a load nobody awaits causes no unhandled rejection.
			failed.catch(() => {});
			this.emit("did-fail-load", event(), -300, "ERR_INVALID_URL", url, true);
			return failed;
		}
		if (!this.#loads(url)) unsupported(`webContents.loadURL with ${new URL(url).protocol}`, "handle the scheme with protocol.handle, or register it as privileged, before the window is made");
		const load = Object.assign(Promise.withResolvers<void>(), { url });
		load.promise.catch(() => {});
		// The last load wins: the step ends the one before.
		this.#step({ type: "ask", to: url, load });
		// Without a view, it begins when there is one.
		this.view?.loadURL(url);
		return load.promise;
	}
	loadFile(path: string, options?: LoadFileOptions): Promise<void> { return this.loadURL(fileAddress(appPath(), path, options)); }
	reload(): void { const view = this.#live(); this.#step({ type: "ask", to: this.#url || true, load: null }); view.reload(); }
	reloadIgnoringCache(): void {
		const { id } = this.#live();
		this.#step({ type: "ask", to: this.#url || true, load: null });
		call("webviewReloadFromOrigin", { id });
	}
	focus(): void { this.#live().focus(); }

	canGoBack(): boolean { return this.#live().canGoBack(); }
	canGoForward(): boolean { return this.#live().canGoForward(); }
	goBack(): void { if (this.canGoBack()) { this.#step({ type: "ask", to: true, load: null }); this.#live().goBack(); } }
	goForward(): void { if (this.canGoForward()) { this.#step({ type: "ask", to: true, load: null }); this.#live().goForward(); } }
	canGoToOffset(offset: number): boolean {
		return Number.isSafeInteger(offset) && call("webviewCanGoToOffset", { id: this.#live().id, offset });
	}
	goToOffset(offset: number): void {
		if (Number.isSafeInteger(offset) && call("webviewGoToOffset", { id: this.#live().id, offset }))
			this.#step({ type: "ask", to: true, load: null });
	}
	goToIndex(index: number): void {
		if (Number.isSafeInteger(index) && call("webviewGoToIndex", { id: this.#live().id, index }))
			this.#step({ type: "ask", to: true, load: null });
	}
	#history?: object;
	get navigationHistory(): object {
		return (this.#history ??= complete({
			canGoBack: () => this.canGoBack(),
			canGoForward: () => this.canGoForward(),
			goBack: () => this.goBack(),
			goForward: () => this.goForward(),
			canGoToOffset: (offset: number) => this.canGoToOffset(offset),
			goToOffset: (offset: number) => this.goToOffset(offset),
			goToIndex: (index: number) => this.goToIndex(index),
			getActiveIndex: () => call("webviewHistoryIndex", { id: this.#live().id }),
			length: () => call("webviewHistoryLength", { id: this.#live().id }),
			getEntryAtIndex: (index: number) => Number.isSafeInteger(index) ? call("webviewHistoryEntry", { id: this.#live().id, index }) : null,
			getAllEntries: () => call("webviewHistoryEntries", { id: this.#live().id }),
		}, "NavigationHistory", [], false, "navigationHistory"));
	}

	send(channel: string, ...args: unknown[]): void {
		if (typeof channel !== "string") throw new TypeError("Missing required channel argument");
		const wire = JSON.stringify(encode(args));
		// As in Electron, only a preload script has an ipcRenderer to hear it.
		if (this.#live() && this.#preferences.preload) this.#tell(`"ipc",${JSON.stringify(channel)},${wire}`);
	}
	postMessage(channel: string, message: unknown, transfer: unknown[] = []): void {
		if (transfer.length) unsupported("webContents.postMessage with ports");
		this.send(channel, message);
	}

	#ask(kind: string, value: string): Promise<any> {
		const id = `${++lastJob}:${newToken()}`, job = Promise.withResolvers<any>();
		this.#live();
		const send = (): void => {
			// The app's code runs among the page's own scripts.
			if (this.#isolated && (kind === "run" || kind === "eval")) this.#live().executeJavascript(`window.__dominionPage?.("${this.#pageToken}","${id}",${value})`);
			else this.#tell(`"${kind}","${id}",${value}`);
		};
		// Only renderer.ts can answer. Before it runs in a document, the script would be lost, so it waits.
		const doc = docOf(this.#page)!;
		if (doc.at === "ready") WebContents.#run(doc, { id, job, send });
		else doc.waiting.push({ id, job, send });
		return job.promise;
	}
	/** Statements need a page whose content security policy allows eval. One expression runs in every page. */
	async executeJavaScript(code: string, _userGesture?: boolean): Promise<any> {
		if (typeof code !== "string") throw new TypeError("The code must be a string");
		return isExpression(code) ? this.#ask("run", `()=>(${code}\n)`) : this.#ask("eval", JSON.stringify(code));
	}
	async insertCSS(css: string, options: { cssOrigin?: string } = {}): Promise<string> {
		if (options.cssOrigin === "user") unsupported("webContents.insertCSS: cssOrigin 'user'");
		return this.#ask("css", JSON.stringify(css));
	}
	async removeInsertedCSS(key: string): Promise<void> { await this.#ask("uncss", JSON.stringify(key)); }
	#command(name: string): void { this.executeJavaScript(`void document.execCommand(${JSON.stringify(name)})`).catch(() => {}); }
	undo(): void { this.#command("undo"); }
	redo(): void { this.#command("redo"); }
	cut(): void { this.#command("cut"); }
	stop(): void { call("webviewStopLoading", { id: this.#live().id }); }
	#searches = 0;
	/** WebKit marks what it finds. It doesn't count, so there is no 'found-in-page'. */
	findInPage(text: string, options: { forward?: boolean; findNext?: boolean; matchCase?: boolean } = {}): number {
		if (!text) throw new TypeError("Must provide a non-empty search content");
		this.#live().findInPage(text, { forward: options.forward, matchCase: options.matchCase });
		return ++this.#searches;
	}
	stopFindInPage(action: string): void {
		if (action !== "clearSelection") unsupported(`webContents.stopFindInPage('${action}')`);
		this.#live().stopFindInPage();
	}
	copy(): void { this.#command("copy"); }
	delete(): void { this.#command("delete"); }
	selectAll(): void { this.#command("selectAll"); }
	unselect(): void { this.executeJavaScript("getSelection()?.removeAllRanges()").catch(() => {}); }
	async insertText(text: string): Promise<void> { await this.executeJavaScript(`void document.execCommand("insertText", false, ${JSON.stringify(String(text))})`); }
	scrollToTop(): void { this.executeJavaScript("scrollTo(0, 0)").catch(() => {}); }
	scrollToBottom(): void { this.executeJavaScript("scrollTo(0, document.documentElement.scrollHeight)").catch(() => {}); }
	/** Called by a window whose color changes. */
	static paint(c: WebContents, color: string): void {
		c.#background = color;
		if (c.view) c.#tell(`"background",${JSON.stringify(color)}`);
	}

	getZoomFactor(): number { return this.#live().getPageZoom(); }
	setZoomFactor(factor: number): void {
		if (typeof factor !== "number" || !(factor > 0)) throw new Error("'zoomFactor' must be a double greater than 0.0");
		this.#level = factor === 1 ? 0 : Math.log(factor) / Math.log(1.2);
		if (this.isDestroyed()) throw destroyed();
		// Without a view, it is set when there is one.
		if (this.view) this.view.setPageZoom(factor);
		else this.#step({ type: "zoom", factor });
	}
	getZoomLevel(): number { if (this.isDestroyed()) throw destroyed(); return this.#level; }
	setZoomLevel(level: number): void {
		if (typeof level !== "number" || Number.isNaN(level)) throw new TypeError("level must be a number");
		this.setZoomFactor(1.2 ** level);
		this.#level = level;
	}
	get zoomFactor(): number { return this.getZoomFactor(); }
	set zoomFactor(factor: number) { this.setZoomFactor(factor); }
	get zoomLevel(): number { return this.getZoomLevel(); }
	set zoomLevel(level: number) { this.setZoomLevel(level); }

	openDevTools(): void { this.#live().openDevTools(); }
	closeDevTools(): void { this.#live().closeDevTools(); }
	isDevToolsOpened(): boolean { return call("webviewDevToolsOpened", { id: this.#live().id }); }
	toggleDevTools(): void { this.#live().toggleDevTools(); }

	/** Writes to a new file in a folder of its own, reads it, and removes both. */
	async #output(name: string, run: (path: string) => Promise<{ status: string }>): Promise<Uint8Array> {
		const folder = await makeTempDir("dominion-output-");
		try {
			const path = join(folder, name), { status } = await run(path);
			if (status !== "ok") throw new Error(`The page could not be saved: ${status}`);
			return await readFile(path);
		} finally {
			await remove(folder, { recursive: true });
		}
	}
	/** The PDF's bytes. WebKit chooses the page size, so every option throws. */
	async printToPDF(options: object = {}): Promise<Uint8Array> {
		refuseOptions("webContents.printToPDF", options, Object.keys(options));
		const view = this.#live();
		return this.#output("page.pdf", (path) => view.exportPDF({ path }));
	}
	/** The visible part as a NativeImage. */
	async capturePage(rect?: object): Promise<any> {
		if (rect) unsupported("webContents.capturePage with a rectangle");
		const view = this.#live(), { nativeImage } = await import("./nativeImage.ts");
		return nativeImage.createFromBuffer(await this.#output("page.png", (path) => view.capturePNG({ path })) as any);
	}
	print(options: { silent?: boolean; [option: string]: unknown } = {}, callback?: (success: boolean, reason: string) => void): void {
		refuseOptions("webContents.print", options, Object.keys(options).filter((name) => name !== "silent" || options.silent));
		this.#live().print().then(({ status }: { status: string }) => callback?.(status === "ok", status === "ok" ? "" : status));
	}
}
complete(WebContents, "WebContents", [
	"blur", "console-message", "context-menu", "destroyed", "did-create-window", "did-fail-load", "did-finish-load", "did-frame-finish-load", "did-navigate", "did-navigate-in-page",
	"did-redirect-navigation", "did-start-loading", "did-start-navigation", "did-stop-loading", "dom-ready", "focus", "ipc-message", "page-title-updated",
	"preload-error", "render-process-gone", "will-navigate",
], true);

BrowserView.onLifecycle(WebContents.lifecycle);
onCore("webviewScheme", (e: any) => {
	const c = all.get(e.id);
	if (c) Protocol.serve(c.session.protocol, e);
	else call("endWebviewScheme", { token: e.token, ok: false });
});
onCore("webviewNavigate", ({ id, token, url }: any) => {
	const c = all.get(id);
	let ok = false;
	// A listener that throws can't have meant to let the page go.
	try { ok = !!c && WebContents.mayGo(c, url); } finally { call("answerWebviewDecision", { token, answer: ok ? 1 : 0 }); }
});
onCore("webviewGrant", async ({ id, token, ...asked }: any) => {
	const c = all.get(id);
	let answer = 0;
	try { if (c) answer = await Session.ask(c.session, c, asked, c.getURL()); } finally { call("answerWebviewDecision", { token, answer }); }
});
onCore("webviewWorld", ({ id, text }: any) => WebContents.heard(id, text));

/** The module of that name. Only a window or a WebContentsView makes one. */
export const webContents = {
	getAllWebContents: WebContents.getAllWebContents, getFocusedWebContents: WebContents.getFocusedWebContents, fromId: WebContents.fromId, fromFrame: WebContents.fromFrame,
	fromDevToolsTargetId: () => unsupported("webContents.fromDevToolsTargetId"),
};
