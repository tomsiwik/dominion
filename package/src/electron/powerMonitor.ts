import { desktopRequest, Power } from "../sdks/main/proc/desktopNative.ts";
import type { PowerState } from "../sdks/main/proc/power.ts";
import { complete } from "./base.ts";
import EventEmitter from "./events.ts";
import { unsupported } from "./unsupported.ts";

class PowerMonitor extends EventEmitter {
	/** Undefined until somebody listens: then the system is watched, and this is what it last said. */
	#last: PowerState | null | undefined;
	constructor() {
		super();
		// Every way to listen comes by here: on, once and prependListener.
		super.on("newListener", () => this.#watch());
	}
	#watch(): void {
		if (this.#last !== undefined) return;
		this.#last = Power.getState();
		const stop = Power.onEvent(({ type, state }) => {
			const old = this.#last;
			this.#last = state;
			if (type === "will-sleep") this.emit("suspend");
			if (type === "did-wake") this.emit("resume");
			if (state.externalPower !== null && old?.externalPower !== state.externalPower) this.emit(state.externalPower ? "on-ac" : "on-battery");
			if (state.locked !== null && (old?.locked ?? false) !== state.locked) this.emit(state.locked ? "lock-screen" : "unlock-screen");
		});
		if (!stop) { this.#last = undefined; throw new Error("The system refused power events"); }
	}
	isOnBatteryPower(): boolean {
		const on = Power.getState()?.externalPower;
		return on === null || on === undefined ? unsupported("powerMonitor.isOnBatteryPower", "the system doesn't tell what powers it") : !on;
	}
	getSystemIdleTime(): number { return desktopRequest.systemIdleTime(); }
	getSystemIdleState(threshold: number): "active" | "idle" | "locked" {
		if (!(threshold > 0)) throw new TypeError("Invalid idle threshold, must be greater than 0");
		if (Power.getState()?.locked) return "locked";
		return this.getSystemIdleTime() >= threshold ? "idle" : "active";
	}
	get onBatteryPower(): boolean { return this.isOnBatteryPower(); }
}
export const powerMonitor = complete(new PowerMonitor(), "PowerMonitor", ["suspend", "resume", "on-ac", "on-battery", "lock-screen", "unlock-screen"]);
