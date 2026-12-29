// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, turn } from "../__tests__/fakeCore.ts";
import { feedStep, webviewLifecycleObserver, type Feed, type FeedEvent, type WebviewLifecycleEvent, type WebviewLifecycleState } from "./webviewLifecycle.ts";

function fixture(readState: (id: number) => unknown = () => "unavailable") {
	const queue = new Map<number, WebviewLifecycleEvent[]>();
	let wake!: (id: number) => void;
	let attached = 0;
	let detached = 0;
	const { core } = fakeCore((name, { id }) => name === "electrobunReadWebviewLifecycleEvent"
		? queue.get(id)?.shift() ?? "would_block"
		: readState(id));
	const observer = webviewLifecycleObserver(core, callback => {
		wake = callback;
		attached++;
		return () => {
			detached++;
			queue.clear();
		};
	});
	return {
		observer, counts: () => [attached, detached],
		wake: (id: number) => wake(id),
		add(webviewId: number, sequence: number, phase: WebviewLifecycleEvent["phase"]) {
			const events = queue.get(webviewId) ?? [];
			const event = {
				webviewId, sequence, phase, navigationId: phase === "destroyed" ? 0 : 4,
				documentEpoch: 2, url: "views://絵/" + "é".repeat(4000), code: -3, reason: "network",
			};
			events.push(event);
			queue.set(webviewId, events);
			return event;
		},
	};
}

test("nobody subscribes when core has no events", () => {
	const observer = webviewLifecycleObserver(fakeCore().core, () => undefined);
	expect(observer.subscribe(() => {})).toBeNull();
});

const committed: WebviewLifecycleState = {
	webviewId: 7, sequence: 40, navigationId: 0, documentEpoch: 3,
	committedURL: "views://test/絵", loading: false, rendererGone: false,
};

test("snapshots inside a listener recover from a gap without consuming or changing queued events", async () => {
	const f = fixture(id => id === 7 ? { ...committed } : "invalid_handle");
	expect(f.observer.getState(7)).toBeNull();
	const events: WebviewLifecycleEvent[] = [];
	const results: (WebviewLifecycleState | null)[] = [];
	const off = f.observer.subscribe(event => {
		events.push(event);
		results.push(f.observer.getState(event.webviewId));
	})!;
	const first = f.add(7, 1, "started");
	const last = f.add(7, 40, "finished");
	f.wake(7);
	await Promise.resolve();
	expect(events).toEqual([first, last]);
	expect(results).toEqual([committed, committed]);
	expect(Object.isFrozen(results[0])).toBe(true);
	expect(f.observer.getState(7)).toEqual(committed);
	expect(f.observer.getState(8)).toBeNull();
	off();
	expect(f.observer.getState(7)).toBeNull();
});

test("an old Core still delivers events without state, and invalid snapshots never escape", async () => {
	const old = fixture();
	const ids: number[] = [];
	const off = old.observer.subscribe(event => ids.push(event.webviewId))!;
	old.add(8, 1, "started");
	old.wake(8);
	expect(old.observer.getState(8)).toBeNull();
	await Promise.resolve();
	expect(ids).toEqual([8]);
	off();

	let response: unknown = "";
	const f = fixture(() => response);
	f.observer.subscribe(() => {});
	for (response of ["", "{", null, 5]) expect(f.observer.getState(7)).toBeNull();
	for (const changes of [
		{ webviewId: 8 }, { sequence: 0 }, { navigationId: -1 }, { documentEpoch: 1.5 },
		{ loading: true }, { navigationId: 9 }, { rendererGone: true, loading: true, navigationId: 4 },
		{ committedURL: undefined }, { rendererGone: 0 },
	]) {
		response = { ...committed, ...changes };
		expect(f.observer.getState(7)).toBeNull();
	}
	const pending = { ...committed, loading: true, navigationId: 6 };
	response = pending;
	expect(f.observer.getState(7)).toEqual(pending);
	f.observer.stop();
	expect(f.observer.getState(7)).toBeNull();
});

test("drains creation and wakes once per event with sequence gaps and owned payloads", async () => {
	const f = fixture();
	const events: WebviewLifecycleEvent[] = [];
	const off = f.observer.subscribe(event => events.push(event))!;
	const a = f.add(7, 1, "started");
	const b = f.add(7, 9, "failed");
	const c = f.add(12, 1, "renderer-gone");
	const d = f.add(12, 2, "destroyed");
	f.observer.schedule(7);
	f.wake(12);
	f.wake(12);
	expect(events).toEqual([]);
	await Promise.resolve();
	expect(events).toEqual([a, b, c, d]);
	off();
	off();
	expect(f.counts()).toEqual([1, 1]);
});

test("reentrant removal, subscription, shutdown and stale wakes preserve listener ownership", async () => {
	const f = fixture();
	const seen: number[] = [];
	const listener = (e: WebviewLifecycleEvent) => { seen.push(e.sequence); };
	const off = f.observer.subscribe(() => {
		off();
		removeOther();
		f.observer.subscribe(listener);
		f.add(9, 3, "committed");
		f.wake(9);
	})!;
	const removeOther = f.observer.subscribe(listener)!;
	f.add(9, 1, "started");
	f.add(9, 2, "redirected");
	f.wake(9);
	await turn();
	expect(seen).toEqual([3]);
	expect(f.counts()).toEqual([2, 1]);
	f.add(9, 4, "finished");
	f.wake(9);
	f.observer.stop();
	f.wake(9);
	await Promise.resolve();
	expect(seen).toEqual([3]);
	expect(f.counts()).toEqual([2, 2]);
	expect(f.observer.subscribe(listener)).toBeNull();
});

test("a refilling queue yields to other views and continues without another wake", async () => {
	const f = fixture();
	const seen: number[] = [];
	const off = f.observer.subscribe(event => seen.push(event.webviewId))!;
	for (let i = 1; i <= 33; ++i) f.add(1, i, "started");
	f.add(2, 1, "started");
	f.wake(1);
	f.wake(2);
	await Promise.resolve();
	expect(seen).toEqual([...Array(32).fill(1), 2]);
	await turn();
	expect(seen.at(-1)).toBe(1);
	off();
});

test("the observer's feed goes from idle to attached and back, and stopped is the end", () => {
	const detach = () => {};
	const idle: Feed = { is: "idle" };
	const attached = feedStep(idle, { type: "attach", detach });
	expect(attached).toEqual({ is: "attached", detach });
	expect(feedStep(attached, { type: "detach" })).toEqual({ is: "idle" });
	expect(feedStep(attached, { type: "stop" })).toEqual({ is: "stopped" });
	expect(feedStep(idle, { type: "stop" })).toEqual({ is: "stopped" });
	// A second attachment does not replace the first, and there is nothing to detach when idle.
	expect(feedStep(attached, { type: "attach", detach: () => {} })).toBe(attached);
	expect(feedStep(idle, { type: "detach" })).toBe(idle);
	const stopped: Feed = { is: "stopped" };
	for (const event of [{ type: "attach", detach }, { type: "detach" }, { type: "stop" }] as FeedEvent[]) expect(feedStep(stopped, event)).toBe(stopped);
});
