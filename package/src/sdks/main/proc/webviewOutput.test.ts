// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { resolve } from "cottontail:path";
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore } from "../__tests__/fakeCore.ts";
import type { Status } from "./core.ts";
import type { SaveAsOptions, SaveAsResult } from "./saveAs.ts";
import { createWebviewOutput } from "./webviewOutput.ts";

const view = { id: 17, windowId: 5, isRemoved: false };
const page = { width: 612, height: 792, marginLeft: 36, marginRight: 36, marginTop: 36, marginBottom: 36 };
const pdf = resolve("my résumé.PDF");
const png = resolve("screen 絵.png");
const token = Number.MAX_SAFE_INTEGER;

function fixture() {
	const state = {
		flags: 31, start: "ok" as "ok" | Status, result: "ok" as "ok" | Status, inline: false, waitForAbort: false, available: true,
		capture: "ok" as "ok" | Status, document: 33, selection: png,
	};
	const calls: string[] = [];
	const starts: unknown[] = [];
	const dialogs: SaveAsOptions[] = [];
	const guarded: number[] = [];
	const { core } = fakeCore((name, args) => {
		if (!state.available) return "unavailable";
		expect(args.id).toBe(view.id);
		if (name === "electrobunWebviewOutputCapabilities") return state.flags;
		if (name === "electrobunGetWebviewOutputDocument") return state.capture === "ok" ? state.document : state.capture;
		if (name.startsWith("electrobunStart")) {
			if (name === "electrobunStartWebviewOutputForDocumentWithWake") {
				guarded.push(args.document);
				if (args.document !== state.document) return "cancelled";
			}
			starts.push({ id: args.id, kind: args.kind, path: args.path, config: args.options ? JSON.parse(args.options) : null });
			if (state.inline) output.wake();
			return state.start === "ok" ? token : state.start;
		}
		expect(args.token).toBe(token);
		if (name === "electrobunReadWebviewOutput") {
			calls.push("read");
			return state.result;
		}
		if (name === "electrobunCancelWebviewOutput") {
			calls.push("cancel");
			if (state.result === "would_block") state.result = "cancelled";
			return null;
		}
		calls.push("release");
		return null;
	});
	const output = createWebviewOutput(core, async options => {
		dialogs.push(options);
		if (state.waitForAbort) return new Promise<SaveAsResult>(resolve => {
			options.signal?.addEventListener("abort", () => resolve({ status: "cancelled" }));
		});
		return { status: "ok", path: state.selection };
	});
	return { output, state, starts, calls, dialogs, guarded, wake: () => output.wake() };
}

test("inline completion and late wakes release once", async () => {
	const f = fixture();
	f.state.inline = true;
	expect(await f.output.run(view, 2, { path: pdf, page })).toEqual({ status: "ok", path: pdf });
	f.wake();
	await Promise.resolve();
	expect(f.calls).toEqual(["read", "release"]);
	expect(f.starts).toEqual([{ id: 17, kind: 2, path: pdf, config: page }]);
	f.state.flags = 33;
	expect(f.output.capabilities(view)).toEqual({
		print: true, printLaunchOnly: true, png: false, pdf: false, printPageSettings: false, pdfPageSettings: false,
	});
	expect(await f.output.run(view, 1, {})).toEqual({ status: "ok" });
	expect(f.starts[1]).toEqual({ id: 17, kind: 1, path: "", config: null });
});

test("Save As binds the owning window and matching extension before viewport capture", async () => {
	const f = fixture();
	expect(await f.output.run(view, 4, { saveAs: { filename: "file.png" } })).toEqual({ status: "ok", path: png });
	expect(f.dialogs[0]).toMatchObject({ windowId: 5, extensions: ["png"], filename: "file.png" });
	expect(f.starts).toEqual([{ id: 17, kind: 4, path: png, config: null }]);
	f.state.waitForAbort = true;
	const task = f.output.run(view, 2, { saveAs: {} });
	f.output.close(view.id);
	expect(await task).toEqual({ status: "invalid_handle" });
	expect(f.dialogs[1]?.signal?.aborted).toBe(true);
	expect(f.starts).toHaveLength(1);
});

test("rejects malformed or unsupported output before opening a dialog or submitting", async () => {
	const f = fixture();
	for (const path of ["relative.pdf", png, pdf + "\0.pdf"]) {
		expect((await f.output.run(view, 2, { path })).status).toBe("invalid_argument");
	}
	for (const width of [0, NaN, Infinity, 72, 14401]) {
		expect((await f.output.run(view, 2, { saveAs: {}, page: { ...page, width } })).status).toBe("invalid_argument");
	}
	expect((await f.output.run(view, 4, { path: png, page })).status).toBe("invalid_argument");
	f.state.flags = 3;
	expect((await f.output.run(view, 4, { saveAs: {} })).status).toBe("unavailable");
	expect((await f.output.run(view, 2, { saveAs: {}, page })).status).toBe("unavailable");
	f.state.available = false;
	expect(f.output.capabilities(view)).toBeNull();
	expect((await f.output.run(view, 1, {})).status).toBe("unavailable");
	expect(f.dialogs).toEqual([]);
	expect(f.starts).toEqual([]);
});

test("handles spurious wakes, busy views and abort racing completed output", async () => {
	const f = fixture();
	f.state.result = "would_block";
	const controller = new AbortController();
	const task = f.output.run(view, 2, { path: pdf, signal: controller.signal });
	expect((await f.output.run(view, 1, {})).status).toBe("would_block");
	f.wake();
	f.wake();
	await Promise.resolve();
	expect(f.calls).toEqual(["read", "read"]);
	f.state.result = "ok";
	controller.abort();
	expect(await task).toEqual({ status: "ok", path: pdf });
	expect(f.calls.slice(2)).toEqual(["cancel", "read", "release"]);
	expect((await f.output.run(view, 1, { signal: controller.signal })).status).toBe("cancelled");
});

test("wakes resolve native failures and shutdown cancels outstanding work", async () => {
	const f = fixture();
	f.state.result = "would_block";
	const task = f.output.run(view, 4, { path: png });
	f.state.result = "denied";
	f.wake();
	expect(await task).toEqual({ status: "denied" });
	f.state.result = "would_block";
	const pending = f.output.run(view, 1, {});
	f.output.stop();
	f.wake();
	expect(await pending).toEqual({ status: "closed" });
	expect(f.calls).toEqual(["read", "read", "release", "read", "cancel", "read", "release"]);
	expect(await f.output.run(view, 1, {})).toEqual({ status: "closed" });
});

test("start failures never cancel or release an unowned token", async () => {
	const f = fixture();
	f.state.start = "denied";
	expect(await f.output.run(view, 2, { path: pdf })).toEqual({ status: "denied" });
	f.wake();
	await Promise.resolve();
	expect(f.calls).toEqual([]);
	f.state.start = "ok";
	f.state.result = "would_block";
	const controller = new AbortController();
	const task = f.output.run(view, 4, { path: png, signal: controller.signal });
	controller.abort();
	expect(await task).toEqual({ status: "cancelled" });
	expect(f.calls).toEqual(["read", "cancel", "read", "release"]);
});

test("a same-URL reload while choosing a PDF or PNG never exports the replacement document", async () => {
	for (const kind of [2, 4] as const) {
		const f = fixture();
		const current = { ...view, url: "views://app/statement" };
		const original = f.state.document;
		f.state.selection = kind === 2 ? pdf : png;
		const task = f.output.run(current, kind, { saveAs: {} });
		expect(f.dialogs).toHaveLength(1);
		// Same view and URL, different committed document.
		f.state.document++;
		expect(await task).toEqual({ status: "cancelled" });
		expect(f.guarded).toEqual([original]);
		expect(f.starts).toEqual([]);
		expect(f.calls).toEqual([]);
		expect(await f.output.run(current, kind, { saveAs: {} })).toEqual({ status: "ok", path: f.state.selection });
		expect(f.guarded).toEqual([original, original + 1]);
		expect(f.starts).toHaveLength(1);
		expect(f.calls).toEqual(["read", "release"]);
	}
});

test("Save As fails closed before the dialog if document identity is unavailable or unstable", async () => {
	const f = fixture();
	f.state.capture = "unavailable";
	expect(await f.output.run(view, 2, { saveAs: {} })).toEqual({ status: "unavailable" });
	f.state.capture = "would_block";
	expect(await f.output.run(view, 4, { saveAs: {} })).toEqual({ status: "would_block" });
	f.state.capture = "ok";
	f.state.document = 0;
	expect(await f.output.run(view, 4, { saveAs: {} })).toEqual({ status: "failed" });
	expect(f.dialogs).toEqual([]);
	expect(f.starts).toEqual([]);
	f.state.capture = "unavailable";
	expect(await f.output.run(view, 2, { path: pdf })).toEqual({ status: "ok", path: pdf });
	expect(await f.output.run(view, 1, {})).toEqual({ status: "ok" });
});
