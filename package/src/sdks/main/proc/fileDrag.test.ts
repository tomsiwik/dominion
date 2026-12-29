// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, turn, type Answer } from "../__tests__/fakeCore.ts";
import { createFileDrag, type FileDropEvent } from "./fileDrag.ts";

const first = "/測試 Ω.txt";
const second = "/🐱.txt";
const token = "17293822569102704647";

function fixture() {
	const input = { start: "ok" as Answer, result: "ok" as Answer, action: 2 };
	const queue: [string, number][] = [];
	const { core, calls } = fakeCore((name, args) => {
		switch (name) {
			case "electrobunSetFileDrop": queue.length = 0; return null;
			case "electrobunReadFileDrop": {
				const next = queue.shift();
				return next ? { path: next[0], x: 12.5, y: -4, action: next[1] } : "would_block";
			}
			case "electrobunDragFilesWithWake": return input.start === "ok" ? { token } : input.start;
			case "electrobunReadDragFiles":
				if (args.token !== token) return "invalid_handle";
				return input.result === "ok" ? { action: input.action } : input.result;
			default: return null;
		}
	});
	const api = createFileDrag(core);
	const steps = () => calls.map(([name, args]) => ({
		electrobunSetFileDrop: args.actions ? `set:${args.actions}` : "detach", electrobunReadFileDrop: "read",
		electrobunDragFilesWithWake: `start:${args.actions}`, electrobunReadDragFiles: "result", electrobunReleaseDragFiles: "release",
	} as Record<string, string>)[name]);
	return { ...api, calls, steps, input, queue, drop: () => api.dropReady(7), complete: () => api.dragReady(token) };
}

test("file drops arrive in order with view coordinates, once for several events", async () => {
	const f = fixture();
	const events: FileDropEvent[] = [];
	expect(f.setFileDrop(7, e => events.push(e), ["copy", "link"])).toBe("ok");
	const long = `/${"測".repeat(500)}/x.txt`;
	f.queue.push([first, 1], [long, 2], [first, 3], [first, 4]);
	f.drop();
	f.drop();
	await turn();
	expect(events).toEqual([
		{ path: first, x: 12.5, y: -4, action: "copy" },
		{ path: long, x: 12.5, y: -4, action: "link" },
	]);
	expect(f.steps()).toEqual(["set:3", ...Array(5).fill("read")]);
});

test("replacing a file drop inside its handler and detaching suppress stale delivery", async () => {
	const f = fixture();
	const paths: string[] = [];
	f.setFileDrop(7, e => {
		paths.push(e.path);
		f.setFileDrop(7, next => paths.push(next.path), ["link"]);
	}, ["copy"]);
	f.queue.push([first, 1], [second, 1]);
	f.drop();
	await turn();
	f.queue.push([first, 1], [second, 2]);
	f.drop();
	await turn();
	f.queue.push([first, 2]);
	f.drop();
	f.setFileDrop(7, null, []);
	await turn();
	expect(paths).toEqual([first, second]);
	expect(f.steps().at(-1)).toBe("detach");
});

test("dragging files out keeps their order and releases once", async () => {
	const f = fixture();
	const result = f.dragFiles(7, [first, second], ["copy", "link"]);
	f.complete();
	f.complete();
	expect(await result).toEqual({ status: "ok", action: "link" });
	expect(f.calls[0]![1].paths).toEqual([first, second]);
	expect(f.steps()).toEqual(["start:3", "result", "release"]);
});

test("invalid drags never reach core", async () => {
	const f = fixture();
	for (const paths of [[], ["relative"], [first + "\0"], [first + "\ud800"], Array(65).fill(first),
		[first + "測".repeat(50000)], Array(10).fill(first + "x".repeat(120000))]) {
		expect(await f.dragFiles(7, paths, ["copy"])).toEqual({ status: "invalid_argument" });
	}
	expect(await f.dragFiles(7, [first], [])).toEqual({ status: "invalid_argument" });
	expect(f.setFileDrop(7, () => {}, ["move" as "copy"])).toBe("invalid_argument");
	expect(f.calls).toEqual([]);
});

test("a refused drag has no token, and cancelled and mismatched ones are released", async () => {
	const f = fixture();
	f.input.start = "denied";
	expect(await f.dragFiles(7, [first], ["copy"])).toEqual({ status: "denied" });
	expect(f.steps()).toEqual(["start:1"]);
	f.input.start = "ok";
	const wrong = f.dragFiles(7, [first], ["copy"]);
	f.complete();
	expect(await wrong).toEqual({ status: "failed" });
	f.input.result = "cancelled";
	const cancelled = f.dragFiles(7, [first], ["copy"]);
	f.complete();
	expect(await cancelled).toEqual({ status: "cancelled" });
	expect(f.steps().filter(s => s === "release")).toHaveLength(2);
});

test("closing the view and stopping abandon drags and detach drops despite late events", async () => {
	for (const shutdown of [true, false]) {
		const f = fixture();
		f.setFileDrop(7, () => {}, ["copy"]);
		const result = f.dragFiles(7, [first], ["copy"]);
		if (shutdown) f.stop();
		else f.close(7);
		f.complete();
		f.drop();
		expect(await result).toEqual({ status: shutdown ? "closed" : "invalid_handle" });
		expect(f.steps()).toEqual(["set:1", "start:1", "detach", "release"]);
	}
});

test("a drag that is not done stays registered", async () => {
	const f = fixture();
	f.input.result = "would_block";
	const pending = f.dragFiles(7, [first], ["link"]);
	f.complete();
	expect(f.steps()).toEqual(["start:2", "result"]);
	f.input.result = "ok";
	f.complete();
	expect(await pending).toEqual({ status: "ok", action: "link" });
	expect(f.steps().at(-1)).toBe("release");
});
