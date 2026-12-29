// The DOM of our own renderer, for renderer.ts. build.mjs links it into page.gen.ts.
import { renderers } from "../../../../../packages/dom/src/render.ts";
import { createRuntime } from "../../../../../packages/runtime/src/core.ts";
import { installWindow } from "../../../../../packages/runtime/src/window.ts";

/** A document that sends its ops to `bridge`. What a page has as globals is on its window, and globalThis stays as it is. */
export function openPage(bridge) {
	const window = {};
	for (const k of ["console", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "queueMicrotask", "performance", "URL", "URLSearchParams", "AbortController"]) window[k] = globalThis[k];
	window.__dominion = bridge;
	bridge.rt = createRuntime(bridge);
	installWindow(window, bridge.rt);
	return window;
}

/** The list of drawn documents would keep it forever. */
export function forget(document) {
	const at = renderers.findIndex((r) => r.doc === document);
	if (at >= 0) renderers.splice(at, 1);
}

/** Sends what changed now, not at the end of the microtask. */
export function flush(document) {
	const r = renderers.find((r) => r.doc === document);
	r?.flush();
	r?.send();
}
