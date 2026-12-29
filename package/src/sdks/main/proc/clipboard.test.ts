// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore } from "../__tests__/fakeCore.ts";
import { createClipboard, type ClipboardContent } from "./clipboard.ts";

const path = "/目录/絵 one.txt";
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), c => c.charCodeAt(0));
const text = (value: string) => new TextEncoder().encode(value);

test("the clipboard publishes all representations together and never falls back to a partial write", () => {
	let sent: Uint8Array | undefined;
	const { core, calls } = fakeCore((_name, _args, data) => { sent = data; return Uint8Array.of(1); });
	expect(createClipboard(core).write({ text: "", html: "<p>絵</p>", png, files: [path] })).toBe("unavailable");
	expect(calls).toEqual([["electrobunWriteClipboard", { text: "", html: "<p>絵</p>", files: [path] }]]);
	expect(sent).toBe(png);
});

test("the clipboard rejects invalid or excessive writes without calling core", () => {
	const { core, calls } = fakeCore();
	const api = createClipboard(core);
	for (const content of [
		{}, { html: "<p>" }, { text: "a\0b" }, { text: "\ud800" }, { text: "é".repeat(2 ** 21 + 1) },
		{ text: "", html: null }, { png: new Uint8Array() }, { png: new Uint8Array([137, 80]) }, { files: [] }, { files: ["relative"] },
		{ files: new Array(65).fill(path) }, { files: [path + "é".repeat(65536)] },
		{ text: "valid", rtf: "unknown" },
	]) expect(api.write(content as ClipboardContent)).toBe("invalid_argument");
	expect(calls).toEqual([]);
});

test("the clipboard reads one representation, preserves empty data and rejects corrupt bytes", () => {
	let value = new Uint8Array();
	let status = 0;
	const { core, calls } = fakeCore(() => Uint8Array.of(status, ...value));
	const api = createClipboard(core);
	expect(api.read("text")).toEqual({ status: "ok", value: "" });
	value = text("<p>絵</p>");
	expect(api.read("html")).toEqual({ status: "ok", value: "<p>絵</p>" });
	value = png;
	expect(api.read("png")).toEqual({ status: "ok", value: png });
	value = text(JSON.stringify([path]));
	expect(api.read("files")).toEqual({ status: "ok", value: [path] });
	value = text('["relative"]');
	expect(api.read("files")).toEqual({ status: "failed" });
	value = new Uint8Array([0xff]);
	expect(api.read("text")).toEqual({ status: "failed" });
	expect(api.read("toString" as "text")).toEqual({ status: "invalid_argument" });
	expect(calls.map(([, args]) => args.format)).toEqual([1, 2, 4, 8, 8, 1]);
	status = 2;
	expect(api.read("text")).toEqual({ status: "denied" });
	status = 99;
	expect(api.read("text")).toEqual({ status: "failed" });
});
