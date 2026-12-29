// What an app imports, on the real core with the fake system.
import Dominion, * as sdk from "../index.ts";
import { app, BrowserWindow, Carrots, defineElectrobunRPC, InstanceError, PATHS } from "../index.ts";
import ElectrobunEvent from "../events/event.ts";
import { expect, test } from "./expect.ts";

test("the default export holds the named ones", () => {
	const named = sdk as Record<string, unknown>;
	for (const [name, value] of Object.entries(Dominion)) {
		expect(value === undefined, name).toBe(false);
		if (name !== "events") expect(named[name] === value, name).toBe(true);
	}
	expect(PATHS.RESOURCES_FOLDER.endsWith("/Resources")).toBe(true);
	expect(PATHS.VIEWS_FOLDER).toBe(`${PATHS.RESOURCES_FOLDER}/app/views`);
});

test("app events reach their listener until it is removed", () => {
	const seen: string[] = [];
	const off = app.on("open-url", ({ url }) => { seen.push(url); });
	const send = (url: string) => Dominion.events.emit("open-url", new ElectrobunEvent("open-url", { url }));
	send("a:1");
	off();
	send("a:2");
	expect(seen).toEqual(["a:1"]);
	expect(app.isPackaged).toBe(false);
	expect(app.launchEventsAvailable).toBe(true);
});

test("an event remembers its response until it is cleared", () => {
	const event = new ElectrobunEvent<object, { allow: boolean }>("before-quit", {});
	expect(event.responseWasSet).toBe(false);
	event.response = { allow: false };
	expect(event.responseWasSet).toBe(true);
	expect(event.response).toEqual({ allow: false });
	event.clearResponse();
	expect(event.responseWasSet).toBe(false);
	expect(event.response).toBeUndefined();
});

test("an instance needs a valid identifier", () => {
	expect(() => app.claimInstance({ identifier: "", channel: "" })).toThrow(InstanceError);
	app.releaseInstance();
});

test("a window shows on every workspace and checks spelling", () => {
	const window = new BrowserWindow({ title: "t", hidden: true, spellCheck: true, frame: { x: 0, y: 0, width: 200, height: 100 } });
	expect(window.spellCheck).toBe(true);
	expect(window.isVisibleOnAllWorkspaces()).toBe(false);
	window.setVisibleOnAllWorkspaces(true);
	expect(window.isVisibleOnAllWorkspaces()).toBe(true);
	window.close();
});

test("there are no carrots", async () => {
	const calls = { invoke: () => Carrots.invoke("a", "b"), list: () => Carrots.list(), start: () => Carrots.start("a"), stop: () => Carrots.stop("a") };
	for (const [name, run] of Object.entries(calls)) {
		const text = await run().then(() => "", (error) => String(error));
		expect(text).toContain(`Carrots.${name}() is only available`);
	}
	expect(() => Carrots.emit("a", "b")).toThrow("Carrots.emit() is only available");
	expect(app.isCarrotMode).toBe(false);
});

test("what only a carrot has is empty in an app", async () => {
	expect([app.manifest, app.authToken]).toEqual([null, null]);
	expect([app.currentDir, app.statePath, app.logsPath, app.channel]).toEqual(["", "", "", ""]);
	expect(await app.fetchAuthToken()).toBeNull();
	expect(await app.getWebBridgePort()).toBeNull();
	expect(await app.getWindowFrame()).toBeNull();
	expect(await app.getMachineInfo()).toEqual({ machineId: "", hostname: "", platform: "" });
	await app.setAuthToken("t");
	await app.setDeviceToken("t");
	await app.updateCarrots();
	app.openManager();
	app.openBunnyWindow();
	expect(app.authToken).toBeNull();
});

test("an app defines its page's RPC", async () => {
	const rpc = defineElectrobunRPC<{ bun: { requests: { add: { params: { a: number; b: number }; response: number } }; messages: {} }; webview: { requests: {}; messages: {} } }>("bun", {
		handlers: { requests: { add: ({ a, b }) => a + b }, messages: {} },
	});
	let receive: (message: any) => void = () => {};
	const sent: any[] = [];
	rpc.setTransport({ send: (message: any) => { sent.push(message); }, registerHandler: (handler: any) => { receive = handler; } });
	receive({ type: "request", id: 4, method: "add", params: { a: 2, b: 3 } });
	await new Promise((resolve) => setTimeout(resolve, 5));
	expect(sent).toMatchObject([{ type: "response", id: 4, success: true, payload: 5 }]);
});
