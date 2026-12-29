// A browser window takes its GPU views along, also in an app that never imports GpuWindow.
import { WGPUView } from "../core/WGPUView.ts";
import { BrowserWindow, BrowserWindowMap } from "../core/BrowserWindow.ts";
import { expect, test } from "./expect.ts";

test("closing a browser window removes its GPU views", async () => {
	const window = new BrowserWindow({ title: "t", hidden: true, frame: { x: 0, y: 0, width: 200, height: 100 } });
	const view = new WGPUView({ windowId: window.id, frame: { x: 0, y: 0, width: 50, height: 50 }, autoResize: false });
	let removed = 0;
	view.onBeforeRemove(() => { removed++; });
	expect(WGPUView.getById(view.id) === view).toBe(true);
	window.close();
	await new Promise((resolve) => setTimeout(resolve, 5));
	expect(removed).toBe(1);
	expect(WGPUView.getById(view.id)).toBeUndefined();
	expect(BrowserWindowMap[window.id]).toBeUndefined();
});
