// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import type { Display } from "./windowNative.ts";
import { microtask } from "./microtask.ts";
import { createWindowControls, DesktopError, displayObserver, displayWatchStep, type DisplayWatch, type DisplayWatchEvent } from "./windowDisplay.ts";

const rect = { x: -1900, y: -480, width: 20, height: 30 };
const display: Display = {
	id: 1, isPrimary: false, scaleFactor: 1.5,
	bounds: { x: -1920, y: -500, width: 1920, height: 1080 }, workArea: rect,
};

test("content limits default to zero and Core failures stay distinguishable", () => {
	const seen: unknown[][] = [];
	const ops = createWindowControls(() => ({
		electrobunSetWindowContentLimits(...args) { seen.push(args); return 0; },
		electrobunSetWindowResizable(...args) { seen.push(args); return 6; },
		electrobunSetWindowParent(...args) { seen.push(args); return args[2] ? 8 : 0; },
	}));
	ops.setContentLimits(2, { minHeight: 100, maxWidth: 802.5 });
	ops.setParent(2, null, false);
	expect(() => ops.setParent(2, { id: 1 }, true)).toThrow("would_block");
	expect(() => ops.setParent(2, { id: 2 ** 32 }, false)).toThrow("invalid_handle");
	expect(() => ops.setResizable(2, true)).toThrow(DesktopError);
	expect(() => createWindowControls(() => undefined).setResizable(2, false)).toThrow("unavailable");
	expect(seen).toEqual([[2, 0, 100, 802.5, 0], [2, 0, false], [2, 1, true], [2, true]]);
});

test("display changes coalesce, detach on last unsubscribe, and stop before shutdown", async () => {
	let wake!: () => void;
	let reads = 0;
	const attached: boolean[] = [];
	const events = displayObserver(callback => {
		if (callback) wake = callback;
		attached.push(!!callback);
		return 0;
	}, () => { reads++; return [display]; });
	const seen: number[] = [];
	const fn = (displays: readonly Display[]) => seen.push(displays[0]!.id);
	const first = events.subscribe(fn);
	const second = events.subscribe(fn);
	expect(reads).toBe(0);
	wake();
	wake();
	first();
	first();
	await Promise.resolve();
	expect(reads).toBe(1);
	expect(seen).toEqual([1]);
	wake();
	second();
	await Promise.resolve();
	expect(reads).toBe(1);
	events.subscribe(fn);
	wake();
	events.stop();
	wake();
	await Promise.resolve();
	expect(attached).toEqual([true, false, true, false]);
	expect(reads).toBe(1);
	expect(() => events.subscribe(fn)).toThrow("closed");
	expect(() => displayObserver(() => 1, () => []).subscribe(fn)).toThrow("unavailable");
});

test("a queued display change expires when the last listener detaches", async () => {
	let wake!: () => void;
	let reads = 0;
	const events = displayObserver(callback => {
		if (callback) wake = callback;
		return 0;
	}, () => { reads++; return [display]; });
	const seen: string[] = [];
	const first = events.subscribe(() => seen.push("first"));
	const nativeWake = wake;
	wake();
	first();
	const second = events.subscribe(() => seen.push("second"));
	expect(wake).toBe(nativeWake);
	await Promise.resolve();
	expect(reads).toBe(0);
	expect(seen).toEqual([]);

	// Queue fresh work before the stale task runs. An intervening wake
	// should still coalesce with the fresh task.
	wake();
	second();
	events.subscribe(() => seen.push("third"));
	microtask(() => { seen.push("between"); wake(); });
	nativeWake();
	await Promise.resolve();
	await Promise.resolve();
	expect(seen).toEqual(["between", "third"]);
	expect(reads).toBe(1);
});

test("a failed display detach preserves the listener and its pending wake", async () => {
	let wake!: () => void;
	let detachStatus = 8;
	const events = displayObserver(callback => {
		if (!callback) return detachStatus;
		wake = callback;
		return 0;
	}, () => [display]);
	let calls = 0;
	const remove = events.subscribe(() => { calls++; });
	wake();
	expect(remove).toThrow("would_block");
	await Promise.resolve();
	expect(calls).toBe(1);
	detachStatus = 0;
	remove();
	wake();
	await Promise.resolve();
	expect(calls).toBe(1);
});

test("resubscribing during a display snapshot only receives the next change", async () => {
	let wake!: () => void;
	let remove!: () => void;
	let reads = 0;
	const seen: number[] = [];
	const events = displayObserver(callback => {
		if (callback) wake = callback;
		return 0;
	}, () => {
		if (++reads === 1) {
			remove();
			events.subscribe(displays => seen.push(displays[0]!.id));
			wake();
		}
		return [{ ...display, id: reads }];
	});
	remove = events.subscribe(() => seen.push(-1));
	wake();
	await Promise.resolve();
	await Promise.resolve();
	expect(seen).toEqual([2]);
});

test("the watch for display changes goes from one named state to the next, and nowhere else", () => {
	const task = () => {}, other = () => {};
	const listeners = new Set<(displays: readonly Display[]) => void>();
	const states: DisplayWatch[] = [{ at: "idle" }, { at: "watching", listeners, queued: null }, { at: "watching", listeners, queued: task }, { at: "closed" }];
	const events: DisplayWatchEvent[] = [
		{ on: "attach" }, { on: "detach" }, { on: "queue", task: other }, { on: "deliver", task }, { on: "deliver", task: other }, { on: "stop" },
	];
	const name = (run: (() => void) | null) => run === null ? "none" : run === task ? "task" : "other";
	const show = (state: DisplayWatch) => state.at === "watching" ? `watching(${name(state.queued)})` : state.at;
	const legal: string[] = [];
	for (const was of states) for (const event of events) {
		const next = displayWatchStep(was, event);
		if (next !== was) legal.push(`${show(was)} ${event.on}${"task" in event ? ` ${name(event.task)}` : ""} -> ${show(next)}`);
	}
	expect(legal).toEqual([
		"idle attach -> watching(none)",
		"idle stop -> closed",
		"watching(none) detach -> idle",
		"watching(none) queue other -> watching(other)",
		"watching(none) stop -> closed",
		"watching(task) detach -> idle",
		"watching(task) deliver task -> watching(none)",
		"watching(task) stop -> closed",
	]);
});
