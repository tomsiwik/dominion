import { GlobalShortcut } from "../sdks/main/proc/desktopNative.ts";
import { accelerator } from "./accelerator.ts";
import { complete } from "./base.ts";
import { host } from "./host.ts";

const held = new Map<string, () => void>();
let suspended = false;

function name(text: string): string | undefined {
	if (!host.isReady()) throw new Error("globalShortcut cannot be used before the app is ready");
	if (typeof text !== "string") throw new TypeError("The accelerator must be a string");
	return accelerator(text);
}

export const globalShortcut = complete({
	/** False when it isn't an accelerator, or when it is taken. */
	register(text: string, f: () => void): boolean {
		const key = name(text);
		if (typeof f !== "function") throw new TypeError("The callback must be a function");
		if (!key || held.has(key) || (!suspended && !GlobalShortcut.register(key, f))) return false;
		held.set(key, f);
		return true;
	},
	registerAll(list: string[], f: () => void): void { for (const a of list) globalShortcut.register(a, f); },
	isRegistered(text: string): boolean { const key = name(text); return !!key && held.has(key); },
	unregister(text: string): void {
		const key = name(text);
		if (!key || !held.has(key)) return;
		if (!suspended && !GlobalShortcut.unregister(key)) throw new Error(`The system kept the shortcut ${text}`);
		held.delete(key);
	},
	unregisterAll(): void {
		name("");
		GlobalShortcut.unregisterAll();
		held.clear();
	},
	setSuspended(on: boolean): void {
		if (on === suspended) return;
		suspended = on;
		if (on) GlobalShortcut.unregisterAll();
		// One that another app took meanwhile is lost.
		else for (const [key, f] of held) if (!GlobalShortcut.register(key, f)) held.delete(key);
	},
	isSuspended: (): boolean => suspended,
}, "GlobalShortcut", []);
