import { expect, test } from "../sdks/main/__tests__/expect.ts";
import { preloadScript, preloadScriptSandboxed } from "./compiled.ts";

/** Runs a preload script in a page that only has what the scripts touch at the start. */
function run(script: string) {
	const tags = new Map<string, new () => any>();
	const window: any = new EventTarget();
	const history = { pushState() {}, replaceState() {} };
	const posted: string[] = [];
	Object.assign(window, {
		__electrobunPlatform: "macos", __electrobunWebviewId: 7, __electrobunWindowId: 3,
		__electrobunSecretKeyBytes: Array(32).fill(7), crypto, history, location: { href: "views://app/" },
		__electrobunEventBridge: { postMessage: (text: string) => void posted.push(text) },
	});
	window.top = window.window = window;
	const element = () => ({ style: {}, setAttribute() {}, appendChild() {} });
	const document: any = Object.assign(new EventTarget(), {
		readyState: "loading", location: window.location, head: null, defaultView: window, documentElement: null,
		createElement: element, createTextNode: element, querySelector: () => null, querySelectorAll: () => [],
	});
	const customElements = { get: (name: string) => tags.get(name), define: (name: string, tag: new () => any) => void tags.set(name, tag) };
	const names = ["window", "document", "history", "customElements", "HTMLElement", "MutationObserver"];
	new Function(...names, script)(window, document, history, customElements, class {}, class { observe() {} disconnect() {} });
	return { window, tags, posted };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

test("the preload of the app's own pages defines the tags under both names and opens sealed messages", async () => {
	const { window, tags } = run(preloadScript);
	expect([...tags.keys()]).toEqual(["dominion-webview", "electrobun-webview", "electrobun-wgpu", "electrobun-ui"]);
	const Tag = tags.get("dominion-webview")!;
	expect(new Tag().webviewId).toBeNull();
	expect(typeof Tag.prototype.loadURL).toBe("function");
	window.__electrobun.receiveMessageFromHost({ early: true });
	expect(window.__electrobunPendingHostMessages).toEqual([{ early: true }]);
	await settle();
	const sealed = await window.__electrobun_encrypt("雪");
	expect(await window.__electrobun_decrypt(sealed.encryptedData, sealed.iv, sealed.tag)).toBe("雪");
	// Core's webview_transport_tests.blood seals the same packet with the same key.
	expect(await window.__electrobun_decrypt("HiIg2/zQ", "AQEBAQEBAQEBAQEB", "B8xoWzDtzBsfcvOH+hP9Ew==")).toBe("héllo");
});

test("the preload of sandboxed pages sends events and has nothing else", async () => {
	const { window, tags, posted } = run(preloadScriptSandboxed);
	expect(tags.size).toBe(0);
	expect(window.__electrobun).toBeUndefined();
	expect(window.__electrobun_decrypt).toBeUndefined();
	window.__electrobunSendToHost({ a: 1 });
	await settle();
	expect(posted.map((text) => JSON.parse(text))).toEqual([
		{ id: "webviewEvent", type: "message", payload: { id: 7, eventName: "host-message", detail: '{"a":1}' } },
	]);
});
