import { expect, test } from "../__tests__/expect.ts";
import { turn } from "../__tests__/fakeCore.ts";
import type { CoreEvent, Status } from "./core.ts";
import { createSystemObserver, watchStep, type Watch, type WatchEvent } from "./systemObserver.ts";

test("an observer's hold on core goes from one named state to the next, and nowhere else", () => {
	const legal: [Watch, WatchEvent, Watch][] = [
		["fresh", "attach", "attached"], ["detached", "attach", "attached"], ["lingering", "attach", "attached"], ["attached", "attach", "attached"],
		["attached", "detach", "detached"], ["attached", "refuse", "lingering"],
		["fresh", "stop", "closed"], ["attached", "stop", "closed"], ["detached", "stop", "closed"], ["lingering", "stop", "closed"],
	];
	for (const [was, event, now] of legal) expect(watchStep(was, event)).toBe(now);
	for (const was of ["fresh", "attached", "detached", "lingering", "closed"] as Watch[]) {
		for (const event of ["attach", "detach", "refuse", "stop"] as WatchEvent[]) {
			if (!legal.some(([w, e]) => w === was && e === event)) expect(watchStep(was, event)).toBe(was);
		}
	}
});

test("a handler that core would not give back is set again for the next listener, and given back at the end", async () => {
	const answers = { attach: "ok" as "ok" | Status, detach: "ok" as "ok" | Status };
	const set: boolean[] = [];
	let notify!: (event: CoreEvent) => void;
	let again = 0;
	const observer = createSystemObserver<number>(handler => {
		set.push(!!handler);
		if (handler) notify = handler;
		return handler ? answers.attach : answers.detach;
	}, event => event.n as number, () => { again++; });
	const seen: number[] = [];
	const off = observer.subscribe(n => seen.push(n))!;
	expect(again).toBe(0);
	answers.detach = "failed";
	off();
	off();
	expect(set).toEqual([true, false]);
	// Core still has the handler. Nobody listens, so what it sends goes nowhere.
	notify({ type: "x", n: 1 });
	await turn();
	expect(seen).toEqual([]);
	answers.attach = "failed";
	expect(observer.subscribe(() => {})).toBeNull();
	answers.attach = "ok";
	const stop = observer.subscribe(n => seen.push(n))!;
	observer.subscribe(n => seen.push(n * 10));
	expect(set).toEqual([true, false, true, true]);
	expect(again).toBe(1);
	notify({ type: "x", n: 2 });
	await turn();
	expect(seen).toEqual([2, 20]);
	stop();
	expect(set.length).toBe(4);
	expect(observer.closed).toBe(false);
	observer.stop();
	expect(set).toEqual([true, false, true, true, false]);
	expect(observer.closed).toBe(true);
	expect(observer.subscribe(() => {})).toBeNull();
	observer.stop();
	expect(set.length).toBe(5);
});
