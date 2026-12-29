import { fromFileURL, resolve, toFileURL } from "cottontail:path";

export interface LoadFileOptions { query?: Record<string, string>; search?: string; hash?: string }

/** The address of a file below the app's folder. */
export function fileAddress(root: string, path: string, options: LoadFileOptions = {}): string {
	if (typeof path !== "string") throw new TypeError("Must pass filePath as a string");
	const url = new URL(String(toFileURL(resolve(root, path))));
	url.search = options.search ?? new URLSearchParams(options.query).toString();
	url.hash = options.hash ?? "";
	return url.href;
}
export const filePath = (url: string): string => fromFileURL(url);
