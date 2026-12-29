// Ports between main-process code, sockets, name lookup, and what app, windows and notifications answer about themselves.
import { call as raw } from "dominion:core";
import { existsSync, makeTempDir, remove } from "cottontail:fs";
import { expect, test } from "../../sdks/main/__tests__/expect.ts";
import { app } from "../app.ts";
import { Menu } from "../menu.ts";
import { nativeTheme } from "../nativeTheme.ts";
import { systemPreferences } from "../systemPreferences.ts";
import { holdAfter, MessageChannelMain, MessagePortMain, type Hold } from "../messageChannel.ts";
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

test("a channel's messages wait for start, arrive in order as copies, and the end comes last", async () => {
	const { port1, port2 } = new MessageChannelMain(), seen: any[] = [];
	const sent = { a: [1, undefined, new Date(5)], map: new Map([[1, 2]]) };
	port1.postMessage(sent);
	port1.postMessage("two");
	sent.a.length = 0;
	port2.on("message", (e: any) => seen.push(e.data));
	port2.on("close", () => seen.push("closed"));
	port1.on("close", () => seen.push("own end"));
	await settle();
	expect(seen).toHaveLength(0);
	port1.close();
	port1.close();
	port1.postMessage("late");
	port2.start();
	port2.start();
	await settle();
	expect([seen[0], seen[1].a.length, seen[1].a[2].getTime(), seen[1].map.get(1), seen[2], seen[3], seen.length]).toEqual(["own end", 3, 5, 2, "two", "closed", 4]);
	expect(() => new MessageChannelMain().port1.postMessage(() => {})).toThrow("could not be cloned");
	expect(() => new (MessagePortMain as any)()).toThrow("Illegal constructor");
});

test("a side of a channel goes from one named state to the next, and nowhere else", async () => {
	type H = Hold<string>;
	const moving: H = { at: "moving", last: false }, held: H = { at: "held", port: "p", last: false }, flowing: H = { at: "flowing", port: "p", last: false }, over: H = { at: "over" };
	const all = [moving, held, flowing, over];
	expect(all.map((h) => holdAfter(h, { type: "take", port: "p" }))).toEqual([held, held, flowing, over]);
	expect(all.map((h) => holdAfter(h, { type: "start" }))).toEqual([moving, flowing, flowing, over]);
	expect(all.map((h) => holdAfter(h, { type: "give" }))).toEqual([moving, moving, moving, over]);
	expect(all.map((h) => holdAfter(h, { type: "cut" }))).toEqual([{ ...moving, last: true }, { ...held, last: true }, { ...flowing, last: true }, over]);
	expect(all.map((h) => holdAfter(h, { type: "end" }))).toEqual([moving, over, over, over]);
	// Steps that don't belong give the same value back, and the end of the other side is kept on the way to a new port.
	expect([holdAfter(held, { type: "take", port: "q" }) === held, holdAfter(moving, { type: "start" }) === moving, holdAfter(moving, { type: "end" }) === moving]).toEqual([true, true, true]);
	const cut = holdAfter(flowing, { type: "cut" });
	expect([holdAfter(cut, { type: "cut" }) === cut, holdAfter(holdAfter(cut, { type: "give" }), { type: "take", port: "q" })]).toEqual([true, { at: "held", port: "q", last: true }]);

	// A port whose other side ended can't be sent on, and one that was sent on has to be started again.
	const a = new MessageChannelMain(), b = new MessageChannelMain(), seen: string[] = [];
	b.port1.close();
	await settle();
	expect(() => a.port1.postMessage("take", [b.port2])).toThrow("closed or was transferred");
	const c = new MessageChannelMain();
	c.port2.start();
	c.port2.on("message", () => seen.push("to the old port"));
	a.port2.on("message", ({ ports }: any) => { ports[0].on("message", (e: any) => seen.push(e.data)); ports[0].on("close", () => seen.push("closed")); seen.push("arrived"); setTimeout(() => ports[0].start(), 10); });
	a.port2.start();
	a.port1.postMessage("take", [c.port2]);
	c.port1.postMessage("one");
	c.port1.close();
	await settle(5);
	expect(seen).toEqual(["arrived"]);
	await settle(20);
	expect(seen).toEqual(["arrived", "one", "closed"]);
});

test("a port that is sent to nobody is closed, so that its other side doesn't wait", async () => {
	const outer = new MessageChannelMain(), inner = new MessageChannelMain(), seen: string[] = [];
	inner.port1.on("close", () => seen.push("sent to a closed side"));
	inner.port1.start();
	outer.port2.close();
	await settle();
	outer.port1.postMessage("take", [inner.port2]);
	await settle();
	expect(seen).toEqual(["sent to a closed side"]);
	// The same for a port in a message that nobody took before its side closed.
	const a = new MessageChannelMain(), b = new MessageChannelMain();
	b.port1.on("close", () => seen.push("left in a closed side"));
	b.port1.start();
	a.port1.postMessage("take", [b.port2]);
	a.port2.close();
	await settle();
	expect(seen).toEqual(["sent to a closed side", "left in a closed side"]);
});

test("a port can be sent through another one, with what waited in it", async () => {
	const outer = new MessageChannelMain(), inner = new MessageChannelMain(), seen: any[] = [];
	inner.port1.postMessage("before");
	outer.port2.on("message", ({ data, ports }: any) => {
		seen.push(data, ports.length);
		ports[0].on("message", (e: any) => { seen.push(e.data); ports[0].postMessage("back"); });
		ports[0].start();
	});
	outer.port2.start();
	inner.port1.on("message", (e: any) => seen.push(e.data));
	inner.port1.start();
	outer.port1.postMessage("take", [inner.port2]);
	await settle();
	expect(seen).toEqual(["take", 1, "before", "back"]);
	expect(() => outer.port1.postMessage("x", [inner.port2])).toThrow("can't be transferred");
	expect(() => outer.port1.postMessage("x", [outer.port1])).toThrow("source port");
	expect(() => outer.port1.postMessage("x", [{} as any])).toThrow(TypeError);
});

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
