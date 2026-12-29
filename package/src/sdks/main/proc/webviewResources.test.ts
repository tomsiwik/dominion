// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { prepareResources } from "./webviewResources.ts";

const origin = "views://app";
const url = origin + "/index.html";
const resources = { origin, handle: () => ({ mime: "text/plain", total: 0, read: () => new Uint8Array(0) }) };

test("resources require one sandboxed bundled document and never accept remote URLs or generic privileges", () => {
	expect(prepareResources(resources, { url }).origin).toBe(origin);
	for (const bad of [
		{ url: "views://app.evil/page" }, { url: origin + "/__electrobun_resource/asset" }, { url: origin + "/__ELECTROBUN_resource%20/x" },
		{ url: "file:///page" }, { sandbox: false }, { rpc: {} }, { html: "test" }, { policy: {} },
		{ preload: "script" }, { hostWebviewId: 5 }, { viewsRoot: "custom" }, { allowedProtocols: { appData: true } },
	]) expect(() => prepareResources(resources, { url, ...bad })).toThrow("invalid_argument");
	for (const host of ["https://app.invalid", "views://APP", "views://app:10", "views://a.b/"]) {
		expect(() => prepareResources({ ...resources, origin: host }, { url: host + "/page" })).toThrow("invalid_argument");
	}
});
