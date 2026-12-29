// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attempt, type Core, type Failed } from "./answers.ts";
import type { Status } from "./core.ts";
import { cleanText, utf8 } from "./filePaths.ts";
import { createSystemObserver, type SetHandler } from "./systemObserver.ts";

/** Unknown system state is null. sleepNotifications describes platform support. */
export type PowerState = Readonly<{
	externalPower: boolean | null;
	batteryPresent: boolean | null;
	charging: boolean | null;
	batteryPercent: number | null;
	locked: boolean | null;
	sleepNotifications: boolean;
}>;
export type PowerEvent = Readonly<{
	type: "state-changed" | "will-sleep" | "did-wake";
	state: PowerState;
}>;
export type SleepInhibitorKind = "system" | "display";
export type SleepInhibitorResult = { status: "ok"; release(): "ok" | Status } | Failed;

type Sample = { available: number; flags: number; percent: number };

function snapshot({ available, flags, percent }: Sample): PowerState | null {
	if ((available & 8) && percent > 100) return null;
	return Object.freeze({
		externalPower: available & 1 ? !!(flags & 1) : null,
		batteryPresent: available & 2 ? !!(flags & 2) : null,
		charging: available & 4 ? !!(flags & 4) : null,
		batteryPercent: available & 8 ? percent : null,
		locked: available & 16 ? !!(flags & 16) : null,
		sleepNotifications: !!(available & 32),
	});
}

const events = ["state-changed", "will-sleep", "did-wake"] as const;

export function createPower(core: Core, setHandler: SetHandler) {
	const observer = createSystemObserver(setHandler, ({ event, available, flags, percent }): PowerEvent | null => {
		const type = events[event];
		const state = snapshot({ available, flags, percent });
		return type && state ? Object.freeze({ type, state }) : null;
	});
	let acquired = false;

	function getState(): PowerState | null {
		if (observer.closed) return null;
		const sample = attempt(() => core.call<Sample>("electrobunGetPowerState"));
		return sample.status === "ok" && sample.value.available ? snapshot(sample.value) : null;
	}

	function acquireSleepInhibitor(kind: SleepInhibitorKind, reason: string): SleepInhibitorResult {
		if (observer.closed) return { status: "closed" };
		if ((kind !== "system" && kind !== "display") || !cleanText(reason) ||
			!reason.length || reason.length > 255 || utf8(reason) > 255) return { status: "invalid_argument" };
		const answer = attempt(() => core.call<{ token: string }>("electrobunAcquireSleepInhibitor", { kind: kind === "system" ? 1 : 2, reason }));
		if (answer.status !== "ok") return answer;
		const { token } = answer.value;
		acquired = true;
		let released = false;
		return {
			status: "ok",
			release() {
				if (released || observer.closed) return "invalid_handle";
				// Even a failed native release consumes the handle.
				released = true;
				return core.status("electrobunReleaseSleepInhibitor", { token });
			},
		};
	}

	function stop() {
		observer.stop();
		if (acquired) core.status("electrobunReleaseAllSleepInhibitors");
		acquired = false;
	}

	return { getState, onEvent: observer.subscribe, acquireSleepInhibitor, stop };
}
