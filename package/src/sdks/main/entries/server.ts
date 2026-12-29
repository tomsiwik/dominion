// Runs a web framework's server inside the main process: server rendering and server functions without a port.
//
// An app names the server in dominion.config (`build.views.NAME.server`) and opens app://NAME/. The build does the rest.
// By hand, for another scheme or another server:
//
//     import { protocol } from "electron";
//     import { serve } from "dominion/server";
//     protocol.handle("mine", serve(server));
//
// This is what Electron apps do with protocol.handle and Electrobun apps with Bun.serve. Here the page's requests reach the
// handler through the app's own scheme, so nothing listens on localhost.
import { readFileSync, statSync } from "cottontail:fs";
import { join, normalize } from "cottontail:path";
import { VIEWS_FOLDER } from "../core/Paths.ts";
import { hold, release } from "../node/async_hooks.ts";

/** What a framework's server build exports: TanStack Start, Hono, and anything else that answers a Request. */
export type FetchServer = { fetch(request: Request): Response | Promise<Response> } | ((request: Request) => Response | Promise<Response>);

export interface ServeOptions {
	/** The view whose files are the client's: `build.views` in dominion.config. Default: "main". */
	view?: string;
	/** A folder to take the client's files from instead. */
	files?: string;
	/** The address the server sees in place of the app's scheme and host. Default: "http://localhost". */
	origin?: string;
}

const types: Record<string, string> = {
	html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
	json: "application/json", map: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
	webp: "image/webp", avif: "image/avif", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
	wasm: "application/wasm", txt: "text/plain; charset=utf-8", xml: "application/xml", webmanifest: "application/manifest+json",
	mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", pdf: "application/pdf",
};

/** A file of the client's build, or nothing. Folders, and paths that leave the folder, are nothing. */
function file(folder: string, pathname: string): Response | undefined {
	let path: string;
	try { path = decodeURIComponent(pathname); } catch { return undefined; }
	if (path.endsWith("/") || path.includes("\0") || path.split("/").includes("..")) return undefined;
	const full = normalize(join(folder, path));
	if (!full.startsWith(folder + "/")) return undefined;
	try {
		if (!statSync(full).isFile()) return undefined;
		const type = types[full.slice(full.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";
		return new Response(readFileSync(full), { headers: { "content-type": type } });
	} catch {
		return undefined;
	}
}

/**
 * A handler for protocol.handle. A request for a file of the client's build gets the file. Every other request goes to the
 * server, one after another: the next one starts when the answer before it has been read to its end.
 */
export function serve(server: FetchServer, options: ServeOptions = {}): (request: Request) => Promise<Response> {
	const answer = typeof server === "function" ? server : (request: Request) => server.fetch(request);
	const folder = normalize(options.files ?? join(VIEWS_FOLDER, options.view ?? "main"));
	// An address like app://start/ has no origin ("null"), and servers build their links and redirects from one.
	const origin = options.origin ?? "http://localhost";
	let last: Promise<unknown> = Promise.resolve();

	return (request) => {
		const { pathname, search, protocol, host } = new URL(request.url);
		if (request.method === "GET" || request.method === "HEAD") {
			const found = file(folder, pathname);
			if (found) return Promise.resolve(found);
		}
		const turn = last.then(async () => {
			hold();
			try {
				const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
				// Servers refuse a request to a server function that names another origin than their own. A request from the app's
				// own pages names the app's scheme, so that is translated like the address. Another origin stays what it is.
				const own = `${protocol}//${host}`, headers = new Headers(request.headers);
				if (headers.get("origin") === own) headers.set("origin", origin);
				const referer = headers.get("referer");
				if (referer && (referer === own || referer.startsWith(`${own}/`))) headers.set("referer", origin + referer.slice(own.length));
				const response = await answer(new Request(origin + pathname + search, { method: request.method, headers, body, signal: request.signal }));
				// A streamed answer is still being made after the handler returned, so it is read here before the next request starts.
				return new Response(response.body ? await response.arrayBuffer() : null, { status: response.status, statusText: response.statusText, headers: response.headers });
			} finally {
				release();
			}
		});
		last = turn.catch(() => {});
		return turn;
	};
}
