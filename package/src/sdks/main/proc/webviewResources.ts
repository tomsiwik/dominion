// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
// WebKit doesn't say which document started a request, so streams can't be limited to one. Electrobun answers
// "unavailable" there too. The options are checked first, and what delivers the streams is not ported.
import { sandboxedTarget } from "./webviewPolicy.ts";
import { DesktopError } from "./windowDisplay.ts";

export type WebviewResourceRequest = Readonly<{
	/** A decoded relative resource name, never a filesystem path. */
	path: string;
	/** Raw range hint. Core chooses the exact slice after receiving the total. */
	range: string;
	signal: AbortSignal;
}>;
export type WebviewResourceResponse = {
	/** 200 (default) or 400–599 except 416. Core generates 206 and 416. */
	status?: number;
	mime: string;
	/** Full representation length, in bytes. */
	total: number;
	/** Return 1..length bytes from offset. Called serially, at most 64 KiB per read. */
	read(offset: number, length: number, signal: AbortSignal): Uint8Array | Promise<Uint8Array>;
};
export type WebviewResources = {
	/** Exact bundled origin, e.g. views://app. Serves only /__electrobun_resource/. */
	origin: string;
	handle(request: WebviewResourceRequest): WebviewResourceResponse | Promise<WebviewResourceResponse>;
};

// URL has already resolved dot segments and stripped query and fragment.
function reservedResourceRoute(pathname: string) {
	const first = pathname.match(/[^/]+/)?.[0];
	if (!first) return false;
	let part: string;
	try { part = decodeURIComponent(first); } catch { return false; }
	return /^__electrobun_resource[ .]*$/i.test(part);
}

export function prepareResources(resources: WebviewResources,
	options: Parameters<typeof sandboxedTarget>[1] & { viewsRoot?: string | null; policy?: unknown }) {
	if (!resources || typeof resources !== "object" || options.viewsRoot != null || options.policy !== undefined ||
		Object.keys(resources).some(key => key !== "origin" && key !== "handle")) {
		throw new DesktopError("invalid_argument");
	}
	const { origin, handle } = resources;
	const { url, target } = sandboxedTarget(origin, options);
	if (typeof handle !== "function" || target.protocol !== "views:" || target.pathname.length < 2 ||
		url.startsWith(origin + "/__electrobun_resource/") || reservedResourceRoute(target.pathname)) {
		throw new DesktopError("invalid_argument");
	}
	return { origin, url, handle };
}
