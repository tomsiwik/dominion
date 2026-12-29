// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { isAbsolute } from "cottontail:path";
import type { Failed } from "./answers.ts";

export const maxPath = 131072;
export type FilePathResult = { status: "ok"; path: string } | Failed;

const encoder = new TextEncoder();
/** The length in UTF-8. */
export const utf8 = (text: string): number => encoder.encode(text).length;
/** No NUL and no half of a surrogate pair. */
export const cleanText = (text: unknown): text is string => typeof text === "string" && !/[\0\uD800-\uDFFF]/u.test(text);

export const validPath = (path: unknown): path is string =>
	cleanText(path) && path.length <= maxPath && isAbsolute(path) && utf8(path) <= maxPath;

/** 1 to 64 absolute paths, up to 1 MiB together. */
export function validPaths(paths: unknown): paths is string[] {
	if (!Array.isArray(paths) || !paths.length || paths.length > 64) return false;
	let total = 0;
	for (const path of paths) {
		if (!validPath(path)) return false;
		total += utf8(path);
		if (total > 1048576) return false;
	}
	return true;
}
