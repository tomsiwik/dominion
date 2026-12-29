// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, type Answer } from "../__tests__/fakeCore.ts";
import { createSaveDialogs } from "./saveAs.ts";

const path = "/測試 Ω.txt";
const names: Record<string, string> = {
	electrobunSaveAsWithWake: "start", electrobunReadSaveAs: "read", electrobunCancelSaveAs: "cancel", electrobunReleaseSaveAs: "release",
};
function fixture(start: Answer = "ok") {
	let result: Answer = "would_block";
	let chosen = path;
	const { core, calls } = fakeCore((name, args) => {
		if (name === "electrobunSaveAsWithWake") return start === "ok" ? { token: `1729382256910270464${args.window}` } : start;
		if (args.token !== `1729382256910270464${args.window}`) return "invalid_handle";
		if (name === "electrobunReadSaveAs") return result === "ok" ? { path: chosen } : result;
		if (name === "electrobunCancelSaveAs" && result === "would_block") result = "cancelled";
		return null;
	});
	const dialogs = createSaveDialogs(core);
	return {
		...dialogs, calls,
		steps: () => calls.map(([name]) => names[name]),
		complete(status: Answer, value = path, window = 1) {
			result = status;
			chosen = value;
			dialogs.ready(`1729382256910270464${window}`);
		},
	};
}

test("save as sends its options and reads long UTF-8 paths", async () => {
	const f = fixture();
	const result = f.saveAs({ windowId: 1, filename: "Ω.txt", folder: "/私", extensions: ["a", "tar.gz"] });
	const long = `/${"測".repeat(500)}/Ω.txt`;
	f.complete("ok", long);
	expect(await result).toEqual({ status: "ok", path: long });
	expect(f.calls[0]![1]).toEqual({ window: 1, folder: "/私", filename: "Ω.txt", extensions: "a,tar.gz" });
	expect(f.steps()).toEqual(["start", "read", "release"]);
});

test("save as never opens a dialog for invalid input or an aborted signal", async () => {
	const f = fixture();
	for (const opts of [{ windowId: 0 }, { windowId: 2 ** 32 }, { filename: "../x" },
		{ folder: path + "\0x" }, { filename: "測".repeat(86) }, { filename: "\uD800" },
		{ extensions: [""] }, { extensions: ["txt,md"] }, { extensions: ["a..b"] }]) {
		expect(await f.saveAs({ windowId: 1, ...opts })).toEqual({ status: "invalid_argument" });
	}
	const controller = new AbortController();
	controller.abort();
	expect(await f.saveAs({ windowId: 1, signal: controller.signal })).toEqual({ status: "cancelled" });
	expect(f.calls).toEqual([]);
});

test("a save as that did not start has nothing to release", async () => {
	const f = fixture("would_block");
	expect(await f.saveAs({ windowId: 1 })).toEqual({ status: "would_block" });
	expect(f.steps()).toEqual(["start"]);
});

test("aborting a save as consumes the winning outcome and ignores later events", async () => {
	for (const done of [true, false]) {
		const f = fixture();
		const controller = new AbortController();
		const result = f.saveAs({ windowId: 1, signal: controller.signal });
		// The user has chosen, but the event is still waiting.
		if (done) f.complete("ok", path, 9);
		controller.abort();
		f.complete("cancelled");
		expect(await result).toEqual(done ? { status: "ok", path } : { status: "cancelled" });
		expect(f.steps()).toEqual(["start", "cancel", "read", "release"]);
	}
});

test("closing the window and stopping settle a save as without events", async () => {
	const f = fixture();
	const controller = new AbortController();
	const first = f.saveAs({ windowId: 1, signal: controller.signal });
	const second = f.saveAs({ windowId: 2 });
	f.close(1);
	controller.abort();
	expect(await first).toEqual({ status: "invalid_handle" });
	expect(f.steps().slice(2)).toEqual(["cancel", "release"]);
	f.stop();
	expect(await second).toEqual({ status: "closed" });
	expect(f.steps().slice(2)).toEqual(["cancel", "release", "cancel", "release"]);
});

test("a dismissed, failed or malformed save as never exposes a destination", async () => {
	for (const [code, value, status] of [
		["cancelled", path, "cancelled"], ["denied", path, "denied"],
		["ok", "relative", "failed"], ["ok", path + "\0", "failed"], ["ok", "/" + "a".repeat(131072), "failed"],
	] as const) {
		const f = fixture();
		const result = f.saveAs({ windowId: 1 });
		f.complete(code, value);
		expect(await result).toEqual({ status });
		expect(f.steps()).toEqual(["start", "read", "release"]);
	}
});

test("a save as that is not done stays registered", async () => {
	const f = fixture();
	const pending = f.saveAs({ windowId: 1 });
	f.complete("would_block");
	expect(f.steps()).toEqual(["start", "read"]);
	f.complete("ok");
	expect(await pending).toEqual({ status: "ok", path });
	expect(f.steps()).toEqual(["start", "read", "read", "release"]);
});
