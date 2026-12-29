// What a hostile page may try against an isolated preload script, on the main process's side. A page can post any text to the
// event bridge, and dispatch any event in its document.
import { expect, test } from "../../sdks/main/__tests__/expect.ts";
import { ipcMain } from "../ipc.ts";
import { session } from "../session.ts";
import { BrowserWindow } from "../window.ts";
import { FakePage, settle, system } from "./page.ts";

const open = async () => {
	const w = new BrowserWindow({ show: false }), page = FakePage.all.get(w.webContents.id)!;
	await page.load("https://evil.test/");
	const forge = (eventName: string, detail: unknown, id = w.webContents.id): unknown =>
		system({ type: "webview.message", id: w.webContents.id, bridge: "event", text: JSON.stringify({ id: "webviewEvent", type: "message", payload: { id, eventName, detail } }) });
	return { w, page, forge };
};

test("a page can't lie about its address", async () => {
	const { w, forge } = await open();
	forge("did-navigate-in-page", "https://bank.test/");
	await settle();
	const now = w.webContents.getURL();
	w.destroy();
	expect(now).toBe("https://evil.test/");
});

test("a page can't get past will-navigate with a false address", async () => {
	const { w, forge } = await open(), asked: string[] = [];
	w.webContents.on("will-navigate", (e: any, url: string) => { asked.push(url); e.preventDefault(); });
	forge("did-navigate-in-page", "https://other.test/x");
	await settle();
	system({ type: "webview.navigate", id: w.webContents.id, token: 77, url: "https://other.test/x#a", main: true });
	await settle();
	w.destroy();
	expect(asked).toEqual(["https://other.test/x#a"]);
});

test("a page can't change the address in a permission request, nor answer the request", async () => {
	const { w, forge } = await open(), asked: any[] = [];
	session.defaultSession.setPermissionRequestHandler((_c: any, _p: string, _done: any, details: any) => asked.push([details.requestingUrl, details.securityOrigin]));
	try {
		forge("did-navigate-in-page", "https://bank.test/");
		for (const text of [{ type: "webviewGrant", id: w.webContents.id, token: 5, origin: "https://evil.test", main: true, names: ["camera"] }, { id: "allowWebview", token: 5, answer: 1 }])
			system({ type: "webview.message", id: w.webContents.id, bridge: "event", text: JSON.stringify(text) });
		await settle();
		expect(asked).toHaveLength(0);
		system({ type: "webview.grant", id: w.webContents.id, token: 5, origin: "https://evil.test", main: true, names: ["camera"] });
		await settle();
	} finally { session.defaultSession.setPermissionRequestHandler(null); w.destroy(); }
	expect(asked).toEqual([["https://evil.test/", "https://evil.test/"]]);
});

test("a page can't send IPC over the bridges it has, nor events of another view", async () => {
	const { w, page, forge } = await open(), { w: other } = await open(), heard: string[] = [];
	ipcMain.on("attack", () => heard.push("ipc"));
	other.webContents.on("did-navigate-in-page", () => heard.push("other"));
	try {
		forge("host-message", JSON.stringify(["guess", "ipc", "attack", 0, { a: [] }]));
		forge("did-navigate-in-page", "https://x.test/", other.webContents.id);
		for (const bridge of ["event", "host", "internal"]) system({ type: "webview.message", id: w.webContents.id, bridge, text: '["guess","ipc","attack",0,{"a":[]}]' });
		page.run("if (window.__dominionElectron || window.ipcRenderer) window.__electrobunEventBridge.postMessage('found')");
		await settle();
	} finally { ipcMain.removeAllListeners("attack"); w.destroy(); other.destroy(); }
	expect(heard).toEqual([]);
});

test("events that a page makes itself are not the user's", async () => {
	const { w, page } = await open(), heard: string[] = [];
	for (const name of ["focus", "blur"]) w.webContents.on(name, () => heard.push(name));
	page.hidden.dispatchEvent(Object.defineProperty(new Event("focus"), "isTrusted", { value: false }));
	await settle();
	w.destroy();
	expect(heard).toEqual([]);
});

test("a title that isn't text stays in the page", async () => {
	const { w, page } = await open(), titles: unknown[] = [];
	w.webContents.on("page-title-updated", (_e: any, title: unknown) => titles.push(title));
	// <img name="title"> takes the place of document.title.
	page.document.title = {};
	page.document.dispatchEvent(new Event("DOMContentLoaded"));
	await page.load("https://evil.test/2", {} as any);
	await settle();
	w.destroy();
	expect(titles.filter((title) => typeof title !== "string")).toEqual([]);
});

test("what a page says while it leaves is not taken for the next one's", async () => {
	const { w, page } = await open(), heard: unknown[] = [], c = w.webContents;
	for (const name of ["page-title-updated", "console-message", "dom-ready"]) c.on(name, () => heard.push(name));
	await page.load("https://good.test/", "Good");
	heard.length = 0;
	page.url = "https://evil.test/";
	page.document.title = "Bank";
	page.document.dispatchEvent(new Event("DOMContentLoaded"));
	page.run("console.log('late')");
	await page.changed();
	expect([heard, c.getTitle()]).toEqual([[], "Good"]);
	page.url = "https://good.test/two";
	page.document.title = "Better";
	await page.changed();
	expect([heard, c.getTitle()]).toEqual([["page-title-updated"], "Better"]);
	w.destroy();
});

test("a page from the web can't open local files, nor stop the app with an odd address", async () => {
	const { w, forge } = await open(), opened: string[] = [];
	w.webContents.on("did-create-window", (_w: any, details: any) => { opened.push(details.url); });
	const count = BrowserWindow.getAllWindows().length;
	for (const url of ["file:///etc/hosts", "views://main/index.html", "javascript:alert(1)", "nobody://x/", "not an address"]) {
		forge("new-window-open", JSON.stringify({ url, isCmdClick: false }));
		system({ type: "webview.popup", id: w.webContents.id, url });
		await settle();
	}
	const more = BrowserWindow.getAllWindows().length - count;
	for (const one of BrowserWindow.getAllWindows()) if (one !== w) one.destroy();
	w.destroy();
	expect([opened, more]).toEqual([[], 0]);
});

test("a page's first messages count, however close they follow its commit", async () => {
	const { w, page } = await open(), heard: string[] = [];
	w.webContents.on("console-message", (_e: unknown, _level: number, text: string) => { heard.push(text); });
	page.url = "https://good.test/";
	// Nothing runs in between.
	system({ type: "webview.load", id: w.webContents.id, phase: "started", url: page.url });
	system({ type: "webview.load", id: w.webContents.id, phase: "committed", url: page.url });
	page.run("console.log('early')");
	await settle();
	w.destroy();
	expect(heard).toEqual(["early"]);
});
