// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, turn, type Answer } from "../__tests__/fakeCore.ts";
import type { CoreEvent } from "./core.ts";
import { createSystemAppearance, type SystemAppearanceSnapshot } from "./systemAppearance.ts";

function fixture() {
	const state = { available: 15, flags: 0, accent: 0xffbbcc80 };
	const status: Record<"read" | "attach" | "detach", Answer> = { read: "ok", attach: "ok", detach: "ok" };
	const changes: boolean[] = [];
	let fire!: (event: CoreEvent) => void;
	const { core, calls } = fakeCore(() => status.read === "ok" ? state : status.read);
	const api = createSystemAppearance(core, handler => {
		changes.push(!!handler);
		if (handler) fire = handler;
		return handler ? status.attach : status.detach;
	});
	return { state, status, api, changes, calls, emit: (flags = state.flags) => fire({ type: "system-appearance-changed", ...state, flags }) };
}

test("appearance preserves unsigned alpha and distinguishes false and unknown", () => {
	const { api, state, status } = fixture();
	expect(api.get()).toEqual({ colorScheme: "light", accentRGBA: 0xffbbcc80, highContrast: false, reducedMotion: false });
	state.available = 12;
	state.flags = 13;
	expect(api.get()).toEqual({ colorScheme: null, accentRGBA: null, highContrast: true, reducedMotion: true });
	state.available = 3;
	state.accent = 0;
	expect(api.get()).toEqual({ colorScheme: "dark", accentRGBA: 0, highContrast: null, reducedMotion: null });
	status.read = "failed";
	expect(api.get()).toBeNull();
});

test("appearance has one observer, skips removed listeners and detaches on shutdown", async () => {
	const f = fixture();
	const events: SystemAppearanceSnapshot[] = [];
	const listener = (value: SystemAppearanceSnapshot) => { events.push(value); };
	f.status.attach = "unavailable";
	expect(f.api.onChange(listener)).toBeNull();
	f.status.attach = "ok";
	const off = f.api.onChange(listener)!;
	const off2 = f.api.onChange(listener)!;
	expect(f.changes).toEqual([true, true]);
	f.emit();
	off();
	off();
	f.state.flags = 1;
	f.emit();
	expect(events).toEqual([]);
	await turn();
	expect(events.map(e => e.colorScheme)).toEqual(["light", "dark"]);
	expect(events.every(Object.isFrozen)).toBe(true);
	expect(f.calls).toHaveLength(0);
	f.emit();
	f.api.stop();
	f.api.stop();
	off2();
	f.emit();
	await turn();
	expect(events).toHaveLength(2);
	expect(f.changes).toEqual([true, true, false]);
	expect(f.api.get()).toBeNull();
	expect(f.api.onChange(listener)).toBeNull();
});

test("stale appearance events cannot replay older settings after a reattach", async () => {
	const f = fixture();
	const events: SystemAppearanceSnapshot[] = [];
	const listener = (value: SystemAppearanceSnapshot) => { events.push(value); };
	const off = f.api.onChange(listener)!;
	f.emit();
	off();
	f.state.flags = 1;
	const off2 = f.api.onChange(listener)!;
	f.emit(0); // from before the detach
	await turn();
	expect(events).toEqual([]);
	f.state.flags = 9;
	f.emit();
	f.emit();
	await turn();
	expect(events.map(e => e.reducedMotion)).toEqual([true]);
	off2();
	expect(f.changes).toEqual([true, false, true, false]);
});

test("a failed detach drops appearance events and is tried again on shutdown", async () => {
	const f = fixture();
	let calls = 0;
	const off = f.api.onChange(() => calls++)!;
	f.status.detach = "failed";
	off();
	f.emit();
	await turn();
	expect(calls).toBe(0);
	f.status.detach = "ok";
	f.api.stop();
	f.api.stop();
	expect(f.changes).toEqual([true, false, false]);
});
