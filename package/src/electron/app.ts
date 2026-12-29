// app, with Electron's order of quitting: before-quit, every window's close, will-quit, quit.
import { mkdirSync, statSync } from "cottontail:fs";
import { isAbsolute, join } from "cottontail:path";
import { arch, argv, execPath } from "cottontail:process";
import electrobunEventEmitter from "../sdks/main/events/eventEmitter.ts";
import * as Dock from "../sdks/main/core/Dock.ts";
import * as Utils from "../sdks/main/core/Utils.ts";
import { bundle } from "../sdks/main/proc/bundle.ts";
import { desktopRequest, onAppActive } from "../sdks/main/proc/desktopNative.ts";
import { launchAPI, windowRequest } from "../sdks/main/proc/windowNative.ts";
import { quit as quitProgram, relaunch } from "../sdks/main/proc/quit.ts";
import { complete } from "./base.ts";
import { sessionEvents } from "./session.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { host } from "./host.ts";
import { Menu, setDockMenu } from "./menu.ts";
import { appManifest, appPath } from "./place.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";
import { filePath } from "./url.ts";
import { BaseWindow, windowEvents, windows } from "./window.ts";

/** How the program ends. Tests replace it. False when it stays: another before-quit handler of the SDK said no. */
export const ending: { quit(code: number): boolean | void; relaunch(args: string[]): boolean | void } = {
	quit: (code) => quitProgram(code),
	relaunch: (args) => {
		const answer = relaunch(args);
		if (answer === "ok") return true;
		console.error(`The app can't start again: ${answer}`);
		return quitProgram(0);
	},
};

/** The start of the app: its two events, with `ready` between them. A listener that throws doesn't keep the app from being ready. */
export function launch(emit: (name: string, ...args: unknown[]) => void, ready: () => void): void {
	try {
		emit("will-finish-launching");
	} finally {
		// Before the listeners of 'ready', which make windows.
		ready();
		emit("ready", event(), {});
	}
}

/** Applies a downloaded update as the last step. The app ends by itself when that didn't end it. */
export type Install = () => Promise<unknown>;
/** How far the app is on Electron's way out. Nothing else remembers it. */
export type AppQuit =
	| { at: "running" }
	/** 'before-quit' passed, and the windows in `asked` were told to close. `install` goes with the quit, and is dropped with it. */
	| { at: "closing"; asked: ReadonlySet<object>; install: Install | null }
	/** app.exit: the windows go without being asked. */
	| { at: "exiting"; code: number }
	/** 'quit' is sent and the program was told to end. */
	| { at: "ended"; code: number; install: Install | null };
export type AppQuitEvent =
	/** 'before-quit' passed. `windows` are the open ones. */
	| { type: "quit"; windows: readonly object[]; install: Install | null }
	/** A window stays open, or 'will-quit' was prevented. */
	| { type: "kept" }
	| { type: "exit"; code: number }
	/** No window is left, and nobody prevented 'will-quit'. */
	| { type: "end" }
	/** The program refused to end. */
	| { type: "stayed" };

/** Every legal step. Any other pair changes nothing. */
export function appQuitAfter(state: AppQuit, event: AppQuitEvent): AppQuit {
	switch (event.type) {
		case "quit":
			if (state.at === "running") return { at: "closing", asked: new Set(event.windows), install: event.install };
			// A second quit while windows close: for the windows made since, and for an update to install.
			if (state.at === "closing") return { at: "closing", asked: new Set([...state.asked, ...event.windows]), install: event.install ?? state.install };
			return state;
		case "kept":
			return state.at === "closing" ? { at: "running" } : state;
		case "exit":
			return state.at === "ended" ? state : { at: "exiting", code: event.code };
		case "end":
			if (state.at === "closing") return { at: "ended", code: 0, install: state.install };
			if (state.at === "exiting") return { at: "ended", code: state.code, install: null };
			return state;
		case "stayed":
			return state.at === "ended" ? { at: "running" } : state;
	}
}

const folders = ["home", "appData", "desktop", "documents", "downloads", "music", "pictures", "videos", "temp"] as const;
/** The app's own copy. Dominion has no Chromium that would obey its switches, so a change only shows in hasSwitch and getSwitchValue. */
const line = [...argv];
const isSwitch = (arg: string, name: string): boolean => arg === `--${name}` || arg.startsWith(`--${name}=`);
const added = (what: string): void => console.warn(`app.commandLine: ${what} was added for hasSwitch and getSwitchValue only. Dominion has no Chromium to pass it to.`);
const command = complete({
	hasSwitch: (name: string): boolean => line.some((arg) => isSwitch(arg, name)),
	/** The last one counts, as in Chromium. */
	getSwitchValue: (name: string): string => line.findLast((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? "",
	appendSwitch(name: string, value?: string): void {
		if (typeof name !== "string" || !name) throw new TypeError("The switch must have a name");
		line.push(value === undefined ? `--${name}` : `--${name}=${value}`);
		added(`the switch '${name}'`);
	},
	removeSwitch(name: string): void { for (let i = line.length; i--;) if (isSwitch(line[i]!, name)) line.splice(i, 1); },
}, "CommandLine", [], false, "app.commandLine");

let badge = "";
let dockMenu: unknown = null;
const dock = complete({
	setBadge(text: string): void { if (Dock.setBadge(badge = String(text))) return; badge = ""; },
	getBadge: (): string => badge,
	hide: (): void => desktopRequest.setDockIconVisible({ visible: false }),
	show: async (): Promise<void> => desktopRequest.setDockIconVisible({ visible: true }),
	isVisible: (): boolean => desktopRequest.isDockIconVisible(),
	setMenu(menu: any): void { setDockMenu(menu); dockMenu = menu; },
	getMenu: (): unknown => dockMenu,
}, "Dock", [], false, "app.dock");

class App extends EventEmitter {
	readonly commandLine = command;
	readonly dock = dock;
	#ready = Promise.withResolvers<void>();
	#isReady = false;
	#quit: AppQuit = { at: "running" };
	#step(event: AppQuitEvent): AppQuit { return (this.#quit = appQuitAfter(this.#quit, event)); }
	#again?: string[];
	#paths: Record<string, string> = {};
	#name?: string;
	#locked = false;

	constructor() {
		super();
		// Core keeps files, addresses and second instances until somebody listens.
		super.on("newListener", (name) => this.#watch(String(name)));
		// Electron decides itself when the last window ends the app.
		windowRequest.setExitOnLastWindowClosed({ enabled: false });
		electrobunEventEmitter.on("reopen", () => this.emit("activate", event(), [...windows.values()].some((w) => w.isVisible())));
		// Cmd-Q, the Dock menu and a logout arrive here.
		electrobunEventEmitter.on("before-quit", (e: any) => {
			// The last step asks too: then the app has had its say.
			if (this.#quit.at === "ended") return;
			e.response = { allow: false };
			this.quit();
		});
		sessionEvents.on("created", (session: object) => this.emit("session-created", session));
		windowEvents.on("focus", (w: BaseWindow) => this.emit("browser-window-focus", event(), w));
		windowEvents.on("blur", (w: BaseWindow) => this.emit("browser-window-blur", event(), w));
		windowEvents.on("created", (w: any) => {
			const contents = w.webContents;
			this.emit("web-contents-created", event(), contents);
			contents.on("render-process-gone", (_e: unknown, details: object) => this.emit("render-process-gone", event(), contents, details));
			this.emit("browser-window-created", event(), w);
		});
		// A 'close' listener that keeps a window open also cancels the quit.
		windowEvents.on("kept", () => void this.#step({ type: "kept" }));
		windowEvents.on("closed", () => {
			if (windows.size) return;
			const { at } = this.#quit;
			if (at === "exiting") this.#end();
			else if (at === "closing") this.#willQuit();
			else if (at === "running" && !this.emit("window-all-closed")) this.quit();
		});
		setTimeout(() => launch((name, ...args) => this.emit(name, ...args), () => {
			this.#isReady = true;
			this.#ready.resolve();
		}), 0);
	}

	#watched = new Set<string>();
	#watch(name: string): void {
		if (this.#watched.has(name)) return;
		if (name === "open-file" || name === "open-url") {
			const kind = name === "open-file" ? "file" : "url";
			// Both arrive as 'launch', so an app that hears one of them shouldn't lose the other.
			electrobunEventEmitter.on(name === "open-url" ? "open-url" : "launch", (e: any) => {
				if (name === "open-url") return void this.emit("open-url", event(), e.data.url);
				if (e.data.kind === kind) this.emit("open-file", event(), filePath(e.data.url));
			});
		} else if (name === "second-instance") {
			electrobunEventEmitter.on("second-instance", (e: any) => this.emit("second-instance", event(), e.data.argv, e.data.cwd, null));
		} else if (name === "did-become-active" || name === "did-resign-active") {
			onAppActive((active) => { if (active === (name === "did-become-active")) this.emit(name, event()); });
		} else return;
		this.#watched.add(name);
	}

	isReady(): boolean { return this.#isReady; }
	whenReady(): Promise<void> { return this.#ready.promise; }
	get isPackaged(): boolean { return !!bundle(); }
	getName(): string { return this.#name ??= bundle()?.version.name ?? appManifest().productName ?? appManifest().name ?? "Dominion"; }
	setName(name: string): void { this.#name = String(name); }
	get name(): string { return this.getName(); }
	set name(name: string) { this.setName(name); }
	getVersion(): string { return bundle()?.version.version ?? appManifest().version ?? "0.0.0"; }
	getAppPath(): string { return appPath(); }

	getPath(name: string): string {
		const own = this.#paths[name];
		if (own !== undefined) return own;
		if ((folders as readonly string[]).includes(name)) return Utils.paths[name as typeof folders[number]];
		switch (name) {
			case "userData": case "sessionData": return bundle() ? Utils.paths.userData : join(this.getPath("appData"), this.getName());
			case "logs": return join(Utils.paths.logs, this.getName());
			case "exe": case "module": return execPath;
			case "assets": return appPath();
			case "crashDumps": case "recent": unsupported(`app.getPath('${name}')`);
		}
		throw new Error(`Failed to get '${name}' path`);
	}
	/** WebKit and core keep their data where they always do; this changes what getPath answers. */
	setPath(name: string, path: string): void {
		if (typeof path !== "string" || !isAbsolute(path)) throw new Error("Path must be absolute");
		if (name === "userData" || name === "sessionData") unsupported(`app.setPath('${name}')`, "WebKit keeps the data of pages in one place");
		this.getPath(name);
		if (!statSync(path).isDirectory()) throw new Error(`Failed to set path '${name}'`);
		this.#paths[name] = path;
	}

	/** The user's first language. Dominion has no translations of its own to choose from. */
	getLocale(): string { return desktopRequest.systemLocale().languages[0] ?? this.getSystemLocale(); }
	/** The user's region settings, like en-US. */
	getSystemLocale(): string { return desktopRequest.systemLocale().locale.replace(/@.*/, "").replaceAll("_", "-"); }
	/** Empty when the user's settings name no country. */
	getLocaleCountryCode(): string { return desktopRequest.systemLocale().country ?? ""; }
	getPreferredSystemLanguages(): string[] { return desktopRequest.systemLocale().languages; }
	focus({ steal = false }: { steal?: boolean } = {}): void { desktopRequest.activateApp({ steal }); }
	hide(): void { desktopRequest.hideApp(); }
	/** Shows windows that hide() hid, without the keyboard. */
	show(): void { desktopRequest.showApp(); }
	isActive(): boolean { return desktopRequest.appState().active; }
	isHidden(): boolean { return desktopRequest.appState().hidden; }

	/** Makes the folder for logs, and uses it for getPath("logs"). */
	setAppLogsPath(path = this.getPath("logs")): void {
		if (typeof path !== "string" || !isAbsolute(path)) throw new Error("Path must be absolute");
		mkdirSync(path, { recursive: true });
		this.setPath("logs", path);
	}
	/** The program is made for Apple silicon, and Rosetta only runs programs made for Intel. */
	get runningUnderARM64Translation(): boolean { return arch === "arm64" ? false : unsupported("app.runningUnderARM64Translation"); }
	isInApplicationsFolder(): boolean { return ["/Applications/", join(this.getPath("home"), "Applications/")].some((folder) => execPath.startsWith(folder)); }
	setActivationPolicy(policy: string): void {
		if (policy === "prohibited") unsupported("app.setActivationPolicy('prohibited')");
		if (policy !== "regular" && policy !== "accessory") throw new TypeError(`Invalid activation policy: ${policy}`);
		desktopRequest.setDockIconVisible({ visible: policy === "regular" });
	}

	quit(): void { this.#begin(null); }
	/** autoUpdater.quitAndInstall: the same way out, with the update as its last step. */
	static quitAndInstall(app: App, install: Install): void { app.#begin(install); }
	#begin(install: Install | null): void {
		const was = this.#quit;
		if (was.at === "running") {
			const e = event();
			this.emit("before-quit", e);
			if (e.defaultPrevented) return;
		}
		const open = [...windows.values()].reverse().filter((w) => !w.isDestroyed());
		if (this.#step({ type: "quit", windows: open, install }).at !== "closing") return;
		if (!windows.size) return was.at === "running" ? this.#willQuit() : undefined;
		// While windows close, only the ones made since are asked.
		for (const w of open) if (!(was.at === "closing" && was.asked.has(w)) && !w.isDestroyed()) w.close();
	}
	exit(code = 0): void {
		if (this.#step({ type: "exit", code }).at !== "exiting") return;
		if (!windows.size) return this.#end();
		for (const w of [...windows.values()]) w.destroy();
	}
	/** Starts the app again once it has quit. */
	relaunch(options: { args?: string[]; execPath?: string } = {}): void {
		refuseOptions("app.relaunch", options, ["execPath"]);
		this.#again = options.args ?? [...argv.slice(1)];
	}
	#willQuit(): void {
		if (this.#quit.at !== "closing") return;
		const e = event();
		this.emit("will-quit", e);
		if (e.defaultPrevented) this.#step({ type: "kept" });
		else this.#end();
	}
	#end(): void {
		if (this.#quit.at === "ended") return;
		const now = this.#step({ type: "end" });
		if (now.at !== "ended") return;
		const { code, install } = now;
		try {
			this.emit("quit", event(), code);
		} finally {
			if (install) void install().catch((error) => console.error(error)).then(() => this.#stop(code));
			else this.#stop(code);
		}
	}
	#stop(code: number): void {
		if ((this.#again ? ending.relaunch(this.#again) : ending.quit(code)) === false) this.#step({ type: "stayed" });
	}

	requestSingleInstanceLock(additionalData?: object): boolean {
		if (additionalData !== undefined) unsupported("app.requestSingleInstanceLock with additionalData");
		const app = bundle()?.version;
		return (this.#locked ||= launchAPI.claim({ identifier: app?.identifier ?? `electron.${this.getName()}`, channel: app?.channel ?? "dev" }));
	}
	hasSingleInstanceLock(): boolean { return this.#locked; }
	releaseSingleInstanceLock(): void {
		if (!this.#locked) return;
		launchAPI.release();
		this.#locked = false;
	}

	getLoginItemSettings(options: object = {}): object {
		refuseOptions("app.getLoginItemSettings", options, Object.keys(options));
		const { status, state } = Utils.getLoginItem();
		if (status !== "ok") throw new Error(`The login item can't be read: ${status}`);
		const names = { enabled: "enabled", disabled: "not-registered", requires_approval: "requires-approval", not_found: "not-found" };
		return { openAtLogin: state === "enabled", status: names[state!] };
	}
	setLoginItemSettings(settings: { openAtLogin?: boolean }): void {
		refuseOptions("app.setLoginItemSettings", settings, Object.keys(settings).filter((name) => name !== "openAtLogin"));
		if (settings.openAtLogin === undefined) return;
		const { status, state } = Utils.setLoginItem(settings.openAtLogin);
		if (status !== "ok") throw new Error(`The login item can't be changed: ${state === "requires_approval" ? "the user must allow it in System Settings" : status}`);
	}
	get applicationMenu(): Menu | null { return Menu.getApplicationMenu(); }
	set applicationMenu(menu: Menu | null) { Menu.setApplicationMenu(menu); }
	getBadgeCount(): number { return Number(badge) || 0; }
	setBadgeCount(count?: number): boolean {
		if (count === undefined) unsupported("app.setBadgeCount without a number");
		dock.setBadge(count ? String(count) : "");
		return true;
	}
	get badgeCount(): number { return this.getBadgeCount(); }
	set badgeCount(count: number) { this.setBadgeCount(count); }
}

export const app = complete(new App(), "App", [
	"activate", "before-quit", "browser-window-blur", "browser-window-created", "browser-window-focus", "open-file", "open-url", "quit", "ready", "render-process-gone", "second-instance", "session-created",
	"did-become-active", "did-resign-active", "web-contents-created", "will-finish-launching", "will-quit", "window-all-closed",
], false, "app");

host.appName = () => app.getName();
host.isReady = () => app.isReady();
host.quit = () => app.quit();
host.quitAndInstall = (install) => App.quitAndInstall(app, install);
