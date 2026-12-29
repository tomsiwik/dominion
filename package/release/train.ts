// Runs inside dominion; build.sh starts it to record what the launcher does often: windows, a table on our own renderer that is made,
// changed, sorted, restyled and scrolled, and text of many kinds. Its window stays hidden. The last line is `trained`.
import { exit } from "cottontail:process";
import { createUI } from "../src/sdks/main/entries/ui.ts";
import { BrowserWindow } from "../src/sdks/main/core/BrowserWindow.ts";
import { WGPUView } from "../src/sdks/main/core/WGPUView.ts";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const window = new BrowserWindow({ title: "dominion training", hidden: true, activate: false, frame: { x: 100, y: 100, width: 900, height: 700 } } as any);
const view = new WGPUView({ windowId: window.id, frame: { x: 0, y: 0, width: 900, height: 700 }, autoResize: true } as any);
const ui = createUI(view, { dark: false, css: `
	body { margin: 0; font: 14px system-ui } .list { height: 600px; overflow: auto }
	.row { display: flex; gap: 8px; padding: 6px 8px; border-bottom: 1px solid #ddd } .row.on { background: #def; font-weight: 600 }
	.id { width: 80px } .grow { flex: 1 } .tag { border-radius: 4px; padding: 0 6px; background: #eee }
	.grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px } p { max-width: 400px; line-height: 1.5 }` });
const doc = ui.document;
const el = (tag: string, cls: string, ...kids: any[]) => {
	const e = doc.createElement(tag);
	if (cls) e.setAttribute("class", cls);
	for (const k of kids) e.appendChild(typeof k === "string" ? doc.createTextNode(k) : k);
	return e;
};
const words = "pretty large orange table plain Quick brown Fox jumps over VAT Yesterday 2026 invoices Müller naïve office".split(" ");
const some = (i: number, n: number) => Array.from({ length: n }, (_, k) => words[(i * 7 + k * 5) % words.length]).join(" ");
const row = (i: number) => el("div", "row", el("div", "id", `${i}`), el("div", "grow", `${some(i, 4)} ${i * 37}`), el("span", "tag", some(i, 1)));
const drawn = () => sleep(0);

for (let round = 0; round < 12; round++) {
	const list = el("div", "list"), rows: any[] = [];
	for (let i = 0; i < 1000; i++) rows.push(list.appendChild(row(round * 1000 + i)));
	ui.body.appendChild(list);
	await drawn();
	for (let i = 0; i < 1000; i += 10) rows[i].firstChild.nextSibling.firstChild.data = `${some(i, 3)} !!!`;
	await drawn();
	for (const i of [3, 400, 7]) { rows[i].setAttribute("class", "row on"); await drawn(); }
	list.insertBefore(rows[998], rows[1]);
	list.removeChild(rows[5]);
	await drawn();
	for (let y = 0; y < 4000; y += 400) { list.scrollTop = y; await drawn(); }
	await ui.pixel(300, 200);
	ui.body.removeChild(list);
}
const page = el("div", "", el("h1", "", "Title"), ...Array.from({ length: 30 }, (_, i) => el("p", "", some(i, 60))), el("div", "grid", ...Array.from({ length: 80 }, (_, i) => el("div", "tag", some(i, 2)))));
ui.body.appendChild(page);
await drawn();
for (const w of [700, 500, 800]) { view.setFrame(0, 0, w, 600); await drawn(); }
console.log("trained");
exit(0);
