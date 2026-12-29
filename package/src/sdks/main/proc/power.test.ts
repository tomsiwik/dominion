// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, turn, type Answer } from "../__tests__/fakeCore.ts";
import type { CoreEvent } from "./core.ts";
import { createPower, type PowerEvent } from "./power.ts";

function fixture() {
	const sample = { available: 63, flags: 2, percent: 0 };
	const status: Record<"read" | "attach" | "acquire" | "release", Answer> = { read: "ok", attach: "ok", acquire: "ok", release: "ok" };
	const watching: boolean[] = [];
	let next = 1729382256910270n;
	let notify!: (event: CoreEvent) => void;
	const { core, calls } = fakeCore((name) => {
		if (name === "electrobunGetPowerState") return status.read === "ok" ? sample : status.read;
		if (name === "electrobunAcquireSleepInhibitor") return status.acquire === "ok" ? { token: `${next++}` } : status.acquire;
		if (name === "electrobunReleaseSleepInhibitor") return status.release;
		return null;
	});
	const api = createPower(core, handler => {
		watching.push(!!handler);
		if (handler) notify = handler;
		return handler ? status.attach : "ok";
	});
	return { api, sample, status, calls, watching, emit: (event: number) => notify({ type: "power-changed", event, ...sample }) };
}

test("an empty battery is distinct from unknown power and lock fields", () => {
	const { api, sample, status } = fixture();
	expect(api.getState()).toEqual({
		externalPower: false, batteryPresent: true, charging: false,
		batteryPercent: 0, locked: false, sleepNotifications: true,
	});
	sample.percent = 101;
	expect(api.getState()).toBeNull();
	sample.available = 17;
	sample.flags = 31;
	expect(api.getState()).toEqual({
		externalPower: true, batteryPresent: null, charging: null,
		batteryPercent: null, locked: true, sleepNotifications: false,
	});
	status.read = "unavailable";
	expect(api.getState()).toBeNull();
});

test("power has one observer, ordered events, and listeners that change during dispatch", async () => {
	const { api, watching, emit, sample, status } = fixture();
	const events: PowerEvent[] = [];
	status.attach = "unavailable";
	expect(api.onEvent(() => {})).toBeNull();
	status.attach = "ok";
	const off = api.onEvent(event => { events.push(event); off2(); })!;
	const off2 = api.onEvent(() => { throw new Error("removed observer"); })!;
	expect(watching).toEqual([true, true]);
	emit(0);
	emit(1);
	sample.flags = 16;
	emit(2);
	emit(7);
	expect(events).toEqual([]);
	await turn();
	expect(events.map(e => [e.type, e.state.locked])).toEqual([
		["state-changed", false], ["will-sleep", false], ["did-wake", true],
	]);
	emit(0);
	off();
	off();
	const late = api.onEvent(event => events.push(event))!;
	await turn();
	expect(events).toHaveLength(3);
	emit(0);
	api.stop();
	late();
	emit(0);
	await turn();
	expect(events).toHaveLength(3);
	expect(watching).toEqual([true, true, false, true, false]);
});

test("sleep inhibitors keep their tokens, are used up by a failure, and end at shutdown", () => {
	const { api, calls, status } = fixture();
	const a = api.acquireSleepInhibitor("display", "絵".repeat(85));
	const b = api.acquireSleepInhibitor("system", "sync");
	if (a.status !== "ok" || b.status !== "ok") throw new Error("acquisition failed");
	status.release = "failed";
	expect(a.release()).toBe("failed");
	expect(a.release()).toBe("invalid_handle");
	api.stop();
	api.stop();
	expect(b.release()).toBe("invalid_handle");
	expect(api.acquireSleepInhibitor("system", "sync")).toEqual({ status: "closed" });
	expect(calls).toEqual([
		["electrobunAcquireSleepInhibitor", { kind: 2, reason: "絵".repeat(85) }],
		["electrobunAcquireSleepInhibitor", { kind: 1, reason: "sync" }],
		["electrobunReleaseSleepInhibitor", { token: "1729382256910270" }],
		["electrobunReleaseAllSleepInhibitors", {}],
	]);
});

test("invalid sleep reasons never reach core, and a refusal leaves nothing to release", () => {
	const { api, calls, status } = fixture();
	for (const reason of ["", "nul\0", "\ud800", "絵".repeat(86)]) {
		expect(api.acquireSleepInhibitor("system", reason)).toEqual({ status: "invalid_argument" });
	}
	expect(calls).toEqual([]);
	status.acquire = "denied";
	expect(api.acquireSleepInhibitor("display", "test")).toEqual({ status: "denied" });
	api.stop();
	expect(calls).toHaveLength(1);
});
