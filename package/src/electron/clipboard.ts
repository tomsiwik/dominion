import { clipboardAvailableFormats, clipboardClear, clipboardRead, clipboardReadText, clipboardWrite, clipboardWriteText } from "../sdks/main/core/Utils.ts";
import type { ClipboardContent } from "../sdks/main/proc/clipboard.ts";
import { complete } from "./base.ts";
import { unsupported } from "./unsupported.ts";

const formats: Record<string, { core: string; name: "text" | "html" | "png" | "files" }> = {
	"text/plain": { core: "text", name: "text" }, "text/html": { core: "html", name: "html" },
	"image/png": { core: "image", name: "png" }, "text/uri-list": { core: "files", name: "files" },
};
const format = (api: string, mime: string) => (Object.hasOwn(formats, mime) ? formats[mime]! : unsupported(api, `the type '${mime}' can't be used`));
const urlOf = (path: string) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;

export class ClipboardItem {
	#items: Record<string, any>;
	constructor(items: Record<string, any>) {
		if (!items || !Object.keys(items).length) throw new TypeError("ClipboardItem needs at least one type");
		this.#items = { ...items };
	}
	get types(): string[] { return Object.keys(this.#items); }
	async getType(type: string): Promise<Blob> {
		if (!Object.hasOwn(this.#items, type)) throw Object.assign(new Error(`The type '${type}' was not found`), { name: "NotFoundError" });
		const v = await this.#items[type];
		return v instanceof Blob ? v : new Blob([v], { type });
	}
}

function pathOf(line: string): string {
	const url = new URL(line);
	if (url.protocol !== "file:") unsupported("clipboard.write", "text/uri-list can only hold file: addresses");
	return decodeURIComponent(url.pathname);
}

export const clipboard = complete({
	clear(): void { clipboardClear(); },
	async has(mime: string): Promise<boolean> { return clipboardAvailableFormats().includes(format("clipboard.has", mime).core); },
	async readText(): Promise<string> { return clipboardReadText() ?? ""; },
	async writeText(text: string): Promise<void> {
		if (typeof text !== "string") throw new TypeError("text must be a string");
		clipboardWriteText(text);
	},
	/** Text, HTML, PNG and files. Core doesn't tell of other types that another app may have put there. */
	async read(): Promise<ClipboardItem[]> {
		const out: Record<string, Blob> = {};
		for (const [type, { name }] of Object.entries(formats)) {
			const got = clipboardRead(name);
			if (got.status === "unavailable") continue;
			if (got.status !== "ok") throw new Error(`clipboard.read failed (${got.status})`);
			out[type] = new Blob([(name === "files" ? (got.value as string[]).map(urlOf).join("\r\n") : got.value) as string | Uint8Array<ArrayBuffer>], { type });
		}
		return Object.keys(out).length ? [new ClipboardItem(out)] : [];
	},
	async write(list: ClipboardItem[]): Promise<void> {
		if (!Array.isArray(list) || !list.every((i) => i instanceof ClipboardItem)) throw new TypeError("write takes an array of ClipboardItem");
		if (list.length > 1) unsupported("clipboard.write", "it can write one ClipboardItem");
		if (!list.length) return;
		const content: ClipboardContent = {};
		for (const type of list[0]!.types) {
			const { name } = format("clipboard.write", type), blob = await list[0]!.getType(type);
			if (name === "png") content.png = new Uint8Array(await blob.arrayBuffer());
			// Lines with # are comments.
			else if (name === "files") content.files = (await blob.text()).split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map(pathOf);
			else content[name] = await blob.text();
		}
		// Core wants a plain text next to HTML.
		if (content.html !== undefined) content.text ??= "";
		const status = clipboardWrite(content);
		if (status !== "ok") throw new Error(`clipboard.write failed (${status})`);
	},
}, "Clipboard", []);
