// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attemptBytes, type Core, type Failed } from "./answers.ts";
import type { Status } from "./core.ts";
import { cleanText, utf8, validPaths } from "./filePaths.ts";

export type ClipboardStatus = "ok" | Status;
type Values = { text: string; html: string; png: Uint8Array; files: string[] };
export type ClipboardFormat = keyof Values;
export type ClipboardContent = {
	text?: string;
	/** Requires a plain text alternative, which may be empty. */
	html?: string;
	png?: Uint8Array;
	files?: readonly string[];
};
export type ClipboardReadResult<F extends ClipboardFormat = ClipboardFormat> = { status: "ok"; value: Values[F] } | Failed;

const mib = 1024 * 1024;
const formats = { text: 1, html: 2, png: 4, files: 8 };
const limits = { text: 4 * mib, html: 4 * mib, png: 32 * mib, files: 6 * mib };
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

const hasPngSignature = (bytes: Uint8Array) => signature.every((byte, i) => bytes[i] === byte);
const validText = (text: unknown) => text === undefined || (cleanText(text) && text.length <= limits.text && utf8(text) <= limits.text);

function decode(format: ClipboardFormat, bytes: Uint8Array): ClipboardReadResult {
	if (bytes.length > limits[format]) return { status: "failed" };
	if (format === "png") return hasPngSignature(bytes) ? { status: "ok", value: bytes } : { status: "failed" };
	try {
		const value = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
		if (format !== "files") return value.includes("\0") ? { status: "failed" } : { status: "ok", value };
		const paths: unknown = JSON.parse(value);
		if (validPaths(paths)) return { status: "ok", value: paths };
	} catch {
		// Corrupt clipboard data should never be included in diagnostics.
	}
	return { status: "failed" };
}

export function createClipboard(core: Core) {
	function write(content: ClipboardContent): ClipboardStatus {
		if (!content || typeof content !== "object" || Object.keys(content).some(key => !Object.hasOwn(formats, key))) {
			return "invalid_argument";
		}
		const { text, html, png, files } = content;
		if (text === undefined && (html !== undefined || (png === undefined && files === undefined))) return "invalid_argument";
		if (png !== undefined && (!(png instanceof Uint8Array) || !hasPngSignature(png) || png.length > limits.png)) return "invalid_argument";
		if (!validText(text) || !validText(html) || (files !== undefined && !validPaths(files))) return "invalid_argument";
		// Core checks the PNG before it writes everything together. Never fall back to several writes.
		return attemptBytes(() => core.bytes("electrobunWriteClipboard", { text, html, files }, png)).status;
	}

	function read<F extends ClipboardFormat>(format: F): ClipboardReadResult<F>;
	function read(format: ClipboardFormat): ClipboardReadResult {
		if (typeof format !== "string" || !Object.hasOwn(formats, format)) return { status: "invalid_argument" };
		const answer = attemptBytes(() => core.bytes("electrobunReadClipboard", { format: formats[format] }));
		return answer.status === "ok" ? decode(format, answer.value) : answer;
	}
	return { read, write };
}
