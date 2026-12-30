// Sockets, name lookup, and what app, windows and notifications answer about themselves.
import { call as raw } from "dominion:core";
import { existsSync, makeTempDir, remove } from "cottontail:fs";
import { expect, test } from "../../sdks/main/__tests__/expect.ts";
import { app } from "../app.ts";
import { Menu } from "../menu.ts";
import { nativeTheme } from "../nativeTheme.ts";
import { systemPreferences } from "../systemPreferences.ts";
import { net } from "../net.ts";
import { Notification } from "../notification.ts";
import { resolver } from "../resolveHost.ts";
import { screen } from "../screen.ts";
import { WebSocket } from "../webSocket.ts";
import { BaseWindow } from "../window.ts";

const no = "isn't supported by Dominion";
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
async function fails(run: Promise<unknown>, text: string): Promise<void> {
	let message = "no error";
	try { await run; } catch (error) { message = String((error as Error)?.message ?? error); }
	expect(message).toContain(text);
}

test("WebSocket is Cottontail's, with ArrayBuffers", () => {
	const socket = new WebSocket("ws://127.0.0.1:9/", { protocols: ["a"] });
	socket.onerror = () => {};
	expect([socket.url, socket.readyState, socket.binaryType, net.WebSocket === WebSocket, WebSocket.OPEN]).toEqual(["ws://127.0.0.1:9/", 0, "arraybuffer", true, 1]);
	socket.binaryType = "blob";
	expect(socket.binaryType).toBe("blob");
	expect(() => { (socket as any).binaryType = "nodebuffer"; }).toThrow(no);
	expect(() => new WebSocket("ws://127.0.0.1:9/", { headers: { a: "b" } } as any)).toThrow(no);
	socket.close();
});

test("resolveHost reads the system's answer and gives odd names to nobody", async () => {
	const own = resolver.ask, asked: string[] = [];
	resolver.ask = async (host) => { asked.push(host); return host === "none.test" ? "" : "name: a.test\nipv6_address: 2001:db8::1\n\nname: a.test\nalias: b.test\nip_address: 192.0.2.1\nip_address: 192.0.2.2\nip_address: 192.0.2.1\n\n"; };
	try {
		const four = [{ address: "192.0.2.1", family: "ipv4" }, { address: "192.0.2.2", family: "ipv4" }], six = { address: "2001:db8::1", family: "ipv6" };
		expect(await net.resolveHost("a.test")).toEqual({ endpoints: [six, ...four] });
		expect(await net.resolveHost("a.test", { queryType: "A" })).toEqual({ endpoints: four });
		expect(await net.resolveHost("a.test", { queryType: "AAAA" })).toEqual({ endpoints: [six] });
		await fails(net.resolveHost("none.test"), "ERR_NAME_NOT_RESOLVED");
		asked.length = 0;
		expect(await net.resolveHost("127.0.0.1")).toEqual({ endpoints: [{ address: "127.0.0.1", family: "ipv4" }] });
		for (const odd of ["-q", "", "a b", "a;b", "http://a.test/"]) await fails(net.resolveHost(odd), odd.includes("//") ? "" : "ERR_NAME_NOT_RESOLVED");
		expect(asked).toEqual([]);
		await fails(net.resolveHost("a.test", { source: "dns" }), no);
	} finally { resolver.ask = own; }
});

test("the app's command line, logs folder and policy", async () => {
	const { commandLine } = app, warn = console.warn, warned: string[] = [];
	console.warn = (text: string) => warned.push(text);
	try {
		commandLine.appendSwitch("level", "1");
		commandLine.appendSwitch("level", "2");
		commandLine.appendSwitch("quiet");
	} finally { console.warn = warn; }
	expect([commandLine.getSwitchValue("level"), commandLine.hasSwitch("quiet"), commandLine.getSwitchValue("quiet"), warned.length]).toEqual(["2", true, "", 3]);
	commandLine.removeSwitch("level");
	expect([commandLine.hasSwitch("level"), commandLine.hasSwitch("quiet")]).toEqual([false, true]);
	const dir: string = await makeTempDir();
	try {
		app.setAppLogsPath(`${dir}/a/b`);
		expect([app.getPath("logs"), existsSync(`${dir}/a/b`)]).toEqual([`${dir}/a/b`, true]);
		expect(() => app.setAppLogsPath("a")).toThrow("absolute");
	} finally { await remove(dir, { recursive: true }); }
	expect(app.runningUnderARM64Translation).toBe(false);
	expect(app.isInApplicationsFolder()).toBe(false);
	app.setActivationPolicy("accessory");
	expect(app.dock.isVisible()).toBe(false);
	app.setActivationPolicy("regular");
	expect(app.dock.isVisible()).toBe(true);
	expect(() => app.setActivationPolicy("prohibited")).toThrow(no);
	expect(() => (app as any).getAppMetrics()).toThrow(no);
});

test("a window answers what is known about it, and refuses to pretend a change", async () => {
	await app.whenReady();
	const w = new BaseWindow({ show: false, x: 1, y: 2, width: 300, height: 200 }), bare = new BaseWindow({ show: false, frame: false, resizable: false });
	try {
		expect([w.maximizable, w.fullScreenable, w.movable, w.focusable, w.shadow, w.kiosk, w.simpleFullScreen, w.documentEdited]).toEqual([true, true, true, true, true, false, false, false]);
		w.setMovable(true);
		w.closable = true;
		w.setKiosk(false);
		for (const run of [() => w.setMovable(false), () => { w.minimizable = false; }, () => w.setHasShadow(false), () => w.setContentProtection(true), () => w.setKiosk(true), () => bare.hasShadow(), () => bare.isMovable()]) expect(run).toThrow(no);
		expect(bare.isMaximizable()).toBe(false);
		expect(w.getNormalBounds()).toEqual({ x: 1, y: 2, width: 300, height: 200 });
		w.moveTop();
		expect(w.isVisible()).toBe(false);
		w.showInactive();
		w.moveTop();
		w.maximize();
		expect(() => w.getNormalBounds()).toThrow(no);
		w.setProgressBar(0.5);
		w.setProgressBar(-1);
		for (const run of [() => w.setProgressBar(2), () => w.setProgressBar(0.5, { mode: "error" })]) expect(run).toThrow(no);
		expect(() => w.setProgressBar("1" as any)).toThrow(TypeError);
	} finally { w.destroy(); bare.destroy(); }
	expect(() => w.isMaximizable()).toThrow("destroyed");
	expect(() => w.setProgressBar(0.5)).toThrow("destroyed");
});

test("notifications and displays answer with what they have", async () => {
	const n = new Notification({ title: "a", body: "b", subtitle: "c", silent: true, id: "me" }) as any;
	expect([n.title, n.body, n.subtitle, n.silent, n.id, n.hasReply, n.urgency, n.timeoutType]).toEqual(["a", "b", "c", true, "me", false, "normal", "default"]);
	n.title = "z";
	n.hasReply = false;
	expect(n.title).toBe("z");
	expect(() => { n.hasReply = true; }).toThrow(no);
	expect(() => n.sound).toThrow(no);
	n.show();
	Notification.remove(["me", "earlier"]);
	expect(() => Notification.remove(1 as any)).toThrow(TypeError);
	expect(() => (Notification as any).removeAll()).toThrow(no);
	expect([screen.dipToScreenPoint({ x: 1, y: 2 }), screen.screenToDipRect(null, { x: 1, y: 2, width: 3, height: 4 })]).toEqual([{ x: 1, y: 2 }, { x: 1, y: 2, width: 3, height: 4 }]);
});

test("the app's languages, activity and network come from the system", async () => {
	expect([app.getLocale(), app.getSystemLocale(), app.getLocaleCountryCode(), app.getPreferredSystemLanguages()]).toEqual(["en-US", "en-US", "US", ["en-US"]]);
	expect([app.isActive(), app.isHidden(), net.isOnline(), net.online]).toEqual([true, false, true, true]);
	app.hide();
	expect(app.isHidden()).toBe(true);
	app.show();
	expect(app.isHidden()).toBe(false);
	app.focus();
	app.focus({ steal: true });
	expect(app.isActive()).toBe(true);
	const seen: string[] = [];
	app.on("did-resign-active", () => seen.push("resigned"));
	app.on("did-become-active", () => seen.push("active"));
	raw("fake.event", { type: "app-active", active: false });
	await settle();
	raw("fake.event", { type: "app-active", active: true });
	await settle();
	expect(seen).toEqual(["resigned", "active"]);
	try {
		raw("fake.set", { online: false, reducedTransparency: true, locale: { languages: ["nl-NL", "en"], locale: "zh-Hant_TW@calendar=roc" } });
		expect([net.isOnline(), nativeTheme.prefersReducedTransparency, app.getLocale(), app.getSystemLocale(), app.getLocaleCountryCode()]).toEqual([false, true, "nl-NL", "zh-Hant-TW", ""]);
	} finally { raw("fake.set", { online: true, reducedTransparency: false, locale: { languages: ["en-US"], locale: "en_US", country: "US" } }); }
	expect([nativeTheme.prefersReducedTransparency, nativeTheme.shouldDifferentiateWithoutColor, nativeTheme.shouldUseInvertedColorScheme, systemPreferences.accessibilityDisplayShouldReduceTransparency]).toEqual([false, false, false, false]);
});

test("a menu opens at the mouse with an item under it, and can't be closed by code", async () => {
	const menu = Menu.buildFromTemplate([{ label: "a" }, { label: "b" }]);
	const window = new BaseWindow({ show: false });
	try { menu.popup({ window: window as any, positioningItem: 1 }); await settle(); } finally { window.destroy(); }
	expect(() => menu.closePopup()).toThrow("no JavaScript runs while a menu is open");
});
