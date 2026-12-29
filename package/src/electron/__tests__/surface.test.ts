// The module as an app imports it.
import { expect, test } from "../../sdks/main/__tests__/expect.ts";
import { covered } from "../base.ts";
import * as electron from "../index.ts";
import { IncomingMessage } from "../net.ts";

test("the module has every name of Electron's main module", () => {
	const names = "app autoUpdater BaseWindow BrowserView BrowserWindow clipboard ClipboardItem contentTracing crashReporter desktopCapturer dialog globalShortcut ImageView inAppPurchase ipcMain IpcMainServiceWorker Menu MenuItem MessageChannelMain nativeImage nativeTheme net netLog Notification powerMonitor powerSaveBlocker protocol pushNotifications safeStorage screen session ShareMenu shell systemPreferences TouchBar Tray utilityProcess View webContents WebContentsView webFrameMain WebSocket".split(" ");
	expect(names.filter((name) => (electron as any)[name] === undefined || (electron.default as any)[name] !== (electron as any)[name])).toEqual([]);
	expect(() => new electron.BrowserView()).toThrow("new BrowserView");
	expect(() => electron.netLog.startLogging("/a")).toThrow("netLog.startLogging");
});

test("app.dock takes a menu", () => {
	const menu = electron.Menu.buildFromTemplate([{ label: "New" }]);
	electron.app.dock.setMenu(menu);
	expect(electron.app.dock.getMenu() === menu).toBe(true);
});

const socket = new electron.WebSocket("ws://127.0.0.1:9/");
socket.onerror = () => {};
socket.close();
// What an object sets on itself is not on its class.
for (const [label, sample] of [["MenuItem", new electron.MenuItem({ label: "x" })], ["View", new electron.View()], ["session", electron.session.defaultSession],
	["Menu", new electron.Menu()], ["Notification", new electron.Notification()], ["IncomingMessage", new IncomingMessage(new Response(""), new AbortController().signal)], ["WebSocket", socket], ["MessageChannelMain", new electron.MessageChannelMain()]] as [string, object][]) {
	const { works, throws } = covered[label]!;
	for (const name of throws.filter((name) => Object.hasOwn(sample, name))) {
		works.push(name);
		throws.splice(throws.indexOf(name), 1);
	}
}
for (const [name, { works, throws }] of Object.entries(covered)) console.log(`members ${name} | ${works.join(" ")} | ${throws.join(" ")}`);
