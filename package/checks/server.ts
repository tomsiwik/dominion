// The main script that server.sh puts in place of the tanstack-start template's. It has no wiring of its own, like the
// template's: dominion.config names the server. It prints what the server rendered, what the page shows, and what a server
// function answered after a click on a link.
import { app, BrowserWindow, nativeTheme, net } from "electron";

await app.whenReady();
const first = await net.fetch("app://main/about"), html = await first.text();
console.log("server-rendered", first.status, html.length, (html.match(/Answered by[^.]*/) ?? ["no marker"])[0]);
console.log("another view", (await net.fetch("app://other/")).status);

const window = new BrowserWindow({ title: "t", width: 900, height: 700, show: false, titleBarStyle: "hiddenInset", backgroundColor: nativeTheme.shouldUseDarkColors ? "#28282a" : "#ececec" });
const page = (code: string) => window.webContents.executeJavaScript(code);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
window.webContents.once("did-finish-load", async () => {
	try {
		await wait(500);
		console.log("page", JSON.stringify(await page("[location.href, document.querySelector('h1')?.textContent, !!document.querySelector('a[href=\"/about\"]')]")));
		console.log("look", JSON.stringify(await page("[getComputedStyle(document.body).backgroundColor, document.querySelector('main img')?.naturalWidth > 0, getComputedStyle(document.querySelector('header')).height]")));
		// A client-side navigation: the loader's server function is called from the page.
		await page("document.querySelector('a[href=\"/about\"]').click()");
		await wait(2500);
		console.log("after click", JSON.stringify(await page("[location.pathname, document.querySelector('#where')?.textContent]")));
	} catch (error) { console.log("error", String(error)); }
	app.exit(0);
});
window.loadURL("app://main/");
setTimeout(() => { console.log("timeout"); app.exit(1); }, 15000);
