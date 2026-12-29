// What a window's wrapper says of its life, and that a handler which throws cannot keep a window open or its wrappers alive.
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { BrowserWindow, BrowserWindowMap } from "../core/BrowserWindow.ts";
import { GpuWindow, GpuWindowMap } from "../core/GpuWindow.ts";
import { WGPUView } from "../core/WGPUView.ts";
import { windowLifeStep, type WindowLife, type WindowLifeEvent } from "../core/windowLife.ts";
import { windowRequest } from "../proc/windowNative.ts";
import { expect, spyOn, test } from "./expect.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const options = { title: "t", hidden: true, frame: { x: 0, y: 0, width: 200, height: 100 } };
/** Runs with console.error collected instead of printed. */
async function quiet(run: () => unknown): Promise<unknown[]> {
	const error = console.error, said: unknown[] = [];
	console.error = (...args: unknown[]) => void said.push(args[0]);
	try { await run(); } finally { console.error = error; }
	return said;
}

test("a window goes from one named state to the next, and nowhere else", () => {
	const states: WindowLife[] = ["creating", "created", "closed"], events: WindowLifeEvent[] = ["ready", "failed", "close"];
	const legal: string[] = [];
	for (const was of states) for (const event of events) {
		const next = windowLifeStep(was, event);
		if (next !== was) legal.push(`${was} ${event} -> ${next}`);
	}
	expect(legal).toEqual(["creating ready -> created", "creating failed -> closed", "created close -> closed"]);
});

test("a window says it is created once made and closed once core closed it", async () => {
	const browser = new BrowserWindow(options), gpu = new GpuWindow(options);
	expect([browser.state, gpu.state]).toEqual(["created", "created"]);
	browser.close();
	gpu.close();
	await settle();
	expect([browser.state, gpu.state]).toEqual(["closed", "closed"]);
});

test("a close handler of the window's own that throws does not keep its wrappers", async () => {
	const window = new BrowserWindow(options), id = window.id;
	let general = 0;
	const count = (event: any) => { if (event.data.id === id) general++; };
	const bad = () => { throw new Error("bad close handler"); };
	electrobunEventEmitter.on(`close-${id}`, bad);
	electrobunEventEmitter.on("close", count);
	const said = await quiet(async () => { window.close(); await settle(); });
	electrobunEventEmitter.off(`close-${id}`, bad);
	electrobunEventEmitter.off("close", count);
	expect([BrowserWindowMap[id], window.state, general]).toEqual([undefined, "closed", 1]);
	expect(said.map((error: any) => error.message)).toEqual(["bad close handler"]);
});

test("a will-close handler that throws has not refused: the window closes", async () => {
	const window = new BrowserWindow(options), id = window.id;
	const bad = () => { throw new Error("bad will-close handler"); };
	electrobunEventEmitter.on(`will-close-${id}`, bad);
	const said = await quiet(async () => { window.requestClose(); await settle(); });
	electrobunEventEmitter.off(`will-close-${id}`, bad);
	expect([windowRequest.getWindowPointer({ winId: id }), window.state]).toEqual([null, "closed"]);
	expect(said.map((error: any) => error.message)).toEqual(["bad will-close handler"]);
});

test("a GPU window whose view can't be made is rolled back", async () => {
	const real = windowRequest.createWindow;
	let id = 0;
	const made = spyOn(windowRequest, "createWindow").mockImplementation((...args: any[]) => (id = real.apply(windowRequest, args as any)));
	const init = spyOn(WGPUView.prototype, "init").mockImplementation(() => { throw new Error("no view"); });
	let closed = 0;
	const count = () => void closed++;
	electrobunEventEmitter.on("close", count);
	try {
		expect(() => new GpuWindow(options)).toThrow("no view");
	} finally {
		init.mockRestore();
		made.mockRestore();
	}
	await settle();
	electrobunEventEmitter.off("close", count);
	expect(id).toBeGreaterThan(0);
	// Nobody hears of a window that never was.
	expect([GpuWindowMap[id], windowRequest.getWindowPointer({ winId: id }), closed]).toEqual([undefined, null, 0]);
});
