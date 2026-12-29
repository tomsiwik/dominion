// Runs inside dominion, in a hidden window: `dominion --background --compiled package JS package/checks/ui-bench.ts`, with JS made by
// src/launcher/compile.mjs. Times steps on a table of 1,000 rows on our own renderer, in the script and until it is drawn.
import { exit } from "cottontail:process";
import { createUI } from "../src/sdks/main/entries/ui.ts";
import { BrowserWindow } from "../src/sdks/main/core/BrowserWindow.ts";
import { WGPUView } from "../src/sdks/main/core/WGPUView.ts";
const window = new BrowserWindow({ title: "t", hidden: true, activate: false, frame: { x: 100, y: 100, width: 900, height: 700 } } as any);
const view = new WGPUView({ windowId: window.id, frame: { x: 0, y: 0, width: 900, height: 700 }, autoResize: true } as any);
const ui = createUI(view, { dark: false, css: ".row { display: flex; padding: 6px } .id { width: 80px } .on { background: #def }" });
const doc = ui.document;
/** The page is laid out and painted before the first timer runs. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const t = async (name: string, f: (round: number) => void, rounds = 9) => {
	const script: number[] = [], after: number[] = [];
	for (let i = 0; i < rounds; i++) {
		const a = performance.now();
		f(i);
		const b = performance.now();
		await settled();
		script.push(b - a);
		after.push(performance.now() - b);
	}
	const median = (v: number[]) => v.sort((x, y) => x - y)[v.length >> 1]!.toFixed(1);
	console.log(`${name.padEnd(20)} ms: script ${median(script)}, then until painted ${median(after)}`);
};
let list: any, rows: any[] = [];
const create = (first: number) => {
	list?.remove();
	list = doc.createElement("div"); rows = [];
	for (let i = 0; i < 1000; i++) {
		const r = doc.createElement("div");
		r.setAttribute("class", "row");
		for (const [c, x] of [["id", String(first + i)], ["grow", `pretty orange table ${first + i}`]] as const) {
			const d = doc.createElement("div");
			d.setAttribute("class", c);
			d.appendChild(doc.createTextNode(x));
			r.appendChild(d);
		}
		rows.push(list.appendChild(r));
	}
	ui.body.appendChild(list);
};
await t("nothing", () => {});
await t("create 1000 rows", (n) => create(n * 1000), 5);
await t("one text", (n) => { rows[5].firstChild.firstChild.data = `x${n}`; });
await t("one class", (n) => { rows[5].setAttribute("class", n % 2 ? "row" : "row on"); });
await t("100 texts", (n) => { for (let i = 0; i < 1000; i += 10) rows[i].firstChild.firstChild.data = `${n} ${i}`; });
await t("move a row", (n) => { list.insertBefore(rows[998 - n], rows[1]); });
await t("remove a row", (n) => { list.removeChild(rows[20 + n]); });
exit(0);
