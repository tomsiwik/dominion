import { BrowserView, BrowserWindow } from "dominion/main";
import type { KitchenRPC } from "../shared/rpc.ts";
import { ok, same, sleep, type Test } from "../main/harness.ts";

const open = (title: string) => new BrowserWindow({ title, html: "<p>Kitchen</p>", url: null, frame: { x: 100, y: 100, width: 400, height: 300 } });

export const windows: Test[] = [
	{
		area: "Windows", name: "moves, resizes and closes", needs: "fake",
		async run() {
			const window = open("One");
			let closed = false;
			window.on("close", () => { closed = true; });
			window.setFrame(120, 130, 500, 320);
			same(window.getSize(), { width: 500, height: 320 });
			window.setAlwaysOnTop(true);
			same(window.isAlwaysOnTop(), true);
			same(BrowserWindow.getById(window.id)?.id, window.id);
			window.close();
			// The system reports the end of a window later.
			for (let i = 0; i < 100 && !closed; i++) await sleep(10);
			ok(closed && !BrowserWindow.getById(window.id));
		},
	},
	{
		area: "Windows", name: "hides and shows", needs: "fake",
		run() {
			const window = open("Two");
			try {
				window.hide();
				same(window.isVisible(), false);
				window.show();
				same(window.isVisible(), true);
			} finally {
				window.close();
			}
		},
	},
	{
		area: "Views", name: "a page answers a request", needs: "person", steps: "A second window opens and closes by itself.",
		async run() {
			const rpc = BrowserView.defineRPC<KitchenRPC>({ handlers: { requests: { list: () => [], run: () => ({ ok: true, text: "" }) }, messages: {} } });
			const window = new BrowserWindow({ title: "RPC", url: "views://main/index.html", frame: { x: 200, y: 200, width: 400, height: 300 }, rpc });
			try {
				await new Promise<void>((resolve) => window.webview.on("dom-ready", () => resolve()));
				same(await rpc.request.add({ a: 2, b: 3 }), 5);
			} finally {
				window.close();
			}
		},
	},
];
