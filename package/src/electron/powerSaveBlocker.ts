import { Power } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import { host } from "./host.ts";

const kinds: Record<string, "system" | "display"> = { "prevent-app-suspension": "system", "prevent-display-sleep": "display" };
const held = new Map<number, () => string>();
let last = 0;

export const powerSaveBlocker = complete({
	start(type: string): number {
		if (!Object.hasOwn(kinds, type)) throw new TypeError(`Invalid type: ${type}`);
		const got = Power.acquireSleepInhibitor(kinds[type]!, `${host.appName()} is busy`);
		if (got.status !== "ok") throw new Error(`powerSaveBlocker.start failed (${got.status})`);
		held.set(++last, got.release);
		return last;
	},
	stop(id: number): boolean {
		const release = held.get(id);
		return held.delete(id) && release!() === "ok";
	},
	isStarted: (id: number): boolean => held.has(id),
}, "PowerSaveBlocker", []);
