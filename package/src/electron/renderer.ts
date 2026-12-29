// What runs first in every page of the electron module: ipcRenderer and the rest for the preload script, and what the main
// process needs from a page. build.mjs links it into renderer.gen.ts; webContents.ts adds the settings and the preload script.
//
// It runs in a world of its own, with the only bridge to the main process that counts. isolate.ts has the page's side.
//
// With contextIsolation: false the page shares its JavaScript world with this script, and can reach the bridge. So every message
// in either direction carries a token that only this script and the main process know. The page can't read it: it is never stored
// on an object the page can reach, and never passes through a function the page can replace.
import { complete } from "./base.ts";
import { exposeInMainWorld } from "./bridge.ts";
import { decode, encode, type Wire } from "./clone.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { isolate, page } from "./isolate.ts";
import { watchConsole, watchContextMenu, type Log } from "./pageEvents.ts";
import { unsupported } from "./unsupported.ts";

export { page };

export interface Settings {
	/** In a world of its own: the name of the event by which the two halves of isolate.ts meet. */
	isolated?: string;
	token: string;
	/** The view's id, for the bridge of sandboxed pages. */
	id: number;
	background: string;
	platform: string;
	arch: string;
	version: string;
	/** The app's preload script, as a CommonJS function. */
	preload?: (require: (name: string) => unknown, module: { exports: object }, exports: object, process: object) => void;
}

export function start({ isolated, token, id, background, platform, arch, version, preload }: Settings): void {
	const w = window as any;
	const { parse, stringify } = JSON;
	const trusted = isolated ? w.webkit.messageHandlers.dominionWorld : w.__electrobunHostBridge;
	const bridge = trusted ?? w.__electrobunEventBridge;
	const post: (text: string) => void = bridge.postMessage.bind(bridge);
	// Joined as text: JSON.stringify on an object would run a toJSON of the page.
	const tell = (rest: string): void => {
		// The address comes last: a message may arrive when the view shows another page already.
		const text = `["${token}",${rest},${stringify(location.href)}]`;
		post(trusted ? text : `{"id":"webviewEvent","type":"message","payload":{"id":${id},"eventName":"host-message","detail":${stringify(text)}}}`);
	};

	const pending = new Map<number, PromiseWithResolvers<any>>();
	// Ids start anywhere: a late answer must not settle a call of the page that a reload brought.
	let lastId = Math.floor(Math.random() * 2 ** 40);
	const name = (channel: unknown): string => {
		if (typeof channel !== "string") throw new TypeError("Missing required channel argument");
		return stringify(channel);
	};
	class IpcRenderer extends EventEmitter {
		send(channel: string, ...args: unknown[]): void {
			tell(`"ipc",${name(channel)},0,${stringify(encode(args))}`);
		}
		postMessage(channel: string, message: unknown, transfer: unknown[] = []): void {
			if (transfer.length) unsupported("ipcRenderer.postMessage with ports");
			this.send(channel, message);
		}
		invoke(channel: string, ...args: unknown[]): Promise<any> {
			const text = `"ipc",${name(channel)},${++lastId},${stringify(encode(args))}`;
			const answer = Promise.withResolvers<any>();
			pending.set(lastId, answer);
			tell(text);
			return answer.promise.catch((error) => { throw new Error(`Error invoking remote method '${channel}': ${error}`); });
		}
	}
	const ipcRenderer = complete(new IpcRenderer(), "IpcRenderer", [], false, "ipcRenderer");

	const styles = new Map<string, Element>();
	const insertCSS = (css: string): string => {
		const key = String(++lastId), style = document.createElement("style");
		style.textContent = String(css);
		(document.head ?? document.documentElement).append(style);
		styles.set(key, style);
		return key;
	};
	const removeInsertedCSS = (key: string): void => { styles.get(key)?.remove(); styles.delete(key); };

	const log = (...log: Log): void => tell(`"console",${stringify(log)}`);
	const other = isolated ? isolate(isolated, (job, ok, text) => tell(`"done",${stringify(job)},${ok},${ok ? text : stringify(text)}`), log) : undefined;
	const contextBridge = complete({ exposeInMainWorld: other?.expose ?? exposeInMainWorld }, "ContextBridge", [], false, "contextBridge");
	const webFrame = complete({ insertCSS, removeInsertedCSS }, "WebFrame", [], false, "webFrame");
	const webUtils = complete({}, "WebUtils", [], false, "webUtils");
	const electron = { ipcRenderer, contextBridge, webFrame, webUtils };
	for (const other of ["crashReporter", "nativeImage"]) Object.defineProperty(electron, other, { get: () => unsupported(`${other} in a preload script`) });

	/** Runs `run` and sends what it returns or resolves to. */
	const answer = (job: string, run: () => unknown): void => {
		Promise.resolve().then(run).then((value) => tell(`"done",${stringify(job)},true,${stringify(encode(value))}`)).catch((error) => {
			let text = "Error";
			try { text = String(error?.message ?? error); } catch {}
			tell(`"done",${stringify(job)},false,${stringify(text)}`);
		});
	};

	Object.defineProperty(window, "__dominionElectron", { value: (key: unknown, kind: string, a: any, b: any): void => {
		if (key !== token) return;
		switch (kind) {
			case "ipc": return void ipcRenderer.emit(a, event({ sender: ipcRenderer, ports: [] }), ...decode(b as Wire));
			case "reply": {
				const call = pending.get(a);
				pending.delete(a);
				if (typeof b === "string") call?.reject(b);
				else call?.resolve(decode(b as Wire));
				return;
			}
			case "run": return answer(a, b);
			// Statements have a value only for eval, which the page's content security policy may forbid.
			case "eval": return answer(a, () => (0, eval)(b));
			case "css": return answer(a, () => insertCSS(b));
			case "uncss": return answer(a, () => removeInsertedCSS(b));
			case "background": return paint(a);
			// The page says that its address changed, but only this script says to what.
			case "where": return tell(`"where"`);
		}
	} });

	const backdrop = document.createElement("style");
	/** Shows behind the page wherever the page itself paints nothing. */
	const paint = (color: string): void => { backdrop.textContent = color ? `:where(html){background-color:${color}}` : ""; };
	paint(background);

	let title = "";
	const watch = (): void => {
		const now = document.title;
		// <img name="title"> takes its place.
		if (typeof now === "string" && now !== title) tell(`"title",${stringify(title = now)}`);
	};
	const began = (): void => {
		document.documentElement?.prepend(backdrop);
		watch();
		if (document.head) new MutationObserver(watch).observe(document.head, { childList: true, subtree: true, characterData: true });
		tell(`"dom-ready"`);
	};
	if (document.documentElement) document.documentElement.prepend(backdrop);
	document.addEventListener("DOMContentLoaded", began, { once: true });
	// The console of this world is only the preload script's, or the page's when they share one.
	watchConsole(log);
	watchContextMenu((params) => tell(`"context-menu",${stringify(params)}`));
	// The page can dispatch events too.
	window.addEventListener("focus", (e) => { if (e.isTrusted && e.target === window) tell(`"focus",true`); });
	window.addEventListener("blur", (e) => { if (e.isTrusted && e.target === window) tell(`"focus",false`); });

	const run = (): void => {
		if (!preload) return;
		const modules: Record<string, object> = {
			electron, "electron/renderer": electron, events: Object.assign(EventEmitter, { EventEmitter, default: EventEmitter }),
			timers: { setTimeout, clearTimeout, setInterval, clearInterval }, url: { URL, URLSearchParams },
		};
		const require = (wanted: string): unknown => {
			const found = modules[String(wanted).replace(/^node:/, "")];
			if (!found) unsupported(`require('${wanted}') in a preload script`, "it has electron, events, timers and url");
			return found;
		};
		// Pages and preload scripts get nothing of the environment.
		const process = Object.freeze({ type: "renderer", platform, arch, sandboxed: true, contextIsolated: !!isolated, isMainFrame: true, env: Object.freeze({}), versions: Object.freeze({ dominion: version }) });
		const module = { exports: {} };
		try {
			preload.call(module.exports, require, module, module.exports, process);
		} catch (error: any) {
			console.error("Unable to load preload script", error);
			tell(`"preload-error",${stringify(String(error?.message ?? error))}`);
		}
	};
	// The page's half must be there for what the preload script exposes.
	if (other) other.meet(run);
	else run();
}
