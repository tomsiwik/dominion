// Runs inside dominion; ui.sh starts it. createUI on the macOS renderer, in a window that stays hidden unless a file name is given.
import { makeTempDir, writeFileSync } from "cottontail:fs";
import { args, exit } from "cottontail:process";
import { createUI, live, signal } from "../src/sdks/main/entries/ui.ts";
import { jsx } from "../src/sdks/main/ui/jsx-runtime.ts";
import { BrowserWindow } from "../src/sdks/main/core/BrowserWindow.ts";
import { WGPUView } from "../src/sdks/main/core/WGPUView.ts";
import { onV } from "./on-v.ts";

const [moved] = args;
let ok = 0, failed = 0;
function step(name: string, got: unknown, wanted: unknown): void {
	const pass = JSON.stringify(got) === JSON.stringify(wanted);
	pass ? ok++ : failed++;
	console.log(pass ? `ok   ${name}` : `FAIL ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`);
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const window = new BrowserWindow({ title: "dominion ui check", hidden: true, activate: false, frame: { x: 100, y: 100, width: 400, height: 300 } } as any);
const view = new WGPUView({ windowId: window.id, frame: { x: 0, y: 0, width: 400, height: 300 }, autoResize: true } as any);
const ui = createUI(view, { dark: false, css: "body { margin: 0; background: #123456 } button { display: block; width: 100px; height: 30px } input { display: block; height: 24px } @media (max-width: 300px) { body { background: #654321 } }" });
const [clicks, setClicks] = signal(0), [text, setText] = signal("");
ui.render(() => jsx("div", { children: [
	jsx("button", { onClick: () => setClicks((n: number) => n + 1), children: ["n", live(() => clicks())] }),
	jsx("input", { value: live(() => text()), onInput: (e: any) => setText(e.target.value) }),
	jsx("h1", { children: "Title" }),
] }) as any);
await sleep(20);
step("what a screen reader gets", ui.accessibilityTree(), ["button|n0||", "textbox|||", "heading|Title||"]);
step("the background's pixel", await ui.pixel(300, 200), [0x12, 0x34, 0x56, 255]);
const { x, y, width, height } = ui.querySelector("button")!.getBoundingClientRect();
step("the button's box", [x, y, width, height], [0, 0, 100, 30]);

// simulate waits for frames, which a hidden window doesn't get, so this goes one level below.
const host = (ui as any).host;
const press = async (x: number, y: number) => { for (const kind of [2, 1, 3]) host.mouse(kind, x, y, 0); await sleep(50); };
await press(10, 10);
step("a click", clicks(), 1);
await press(10, 40);
for (const key of ["h", "i"]) { host.key(key, 0); await sleep(50); }
step("typing in AppKit's text field", [ui.querySelector("input")!.value, text()], ["hi", "hi"]);
view.setFrame(0, 0, 200, 300);
await sleep(300);
step("a new size reaches media queries", await ui.pixel(150, 200), [0x65, 0x43, 0x21, 255]);

const img = ui.body.appendChild(ui.document.createElement("img"));
img.setAttribute("style", "position: absolute; left: 100px; top: 200px; width: 40px; height: 40px");
img.setAttribute("src", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAAXNSR0IArs4c6QAAABBJREFUeJxjOJFiBEcMxHEAQnIV4SEbE2sAAAAASUVORK5CYII=");
await sleep(300);
step("a picture from a data: URL", await ui.pixel(120, 220), [200, 100, 50, 255]);

const file = `${await makeTempDir("ui-")}/a b.png`;
writeFileSync(file, Uint8Array.from(atob(img.getAttribute("src")!.split(",")[1]!), (c) => c.charCodeAt(0)));
img.setAttribute("src", "data:,");
await sleep(100);
img.setAttribute("src", file);
await sleep(300);
step("a picture from a file", await ui.pixel(120, 220), [200, 100, 50, 255]);

// A hidden window gets no display refreshes, so this sends them.
ui.body.style.background = "#000000";
await sleep(50);
ui.body.style.transition = "background-color 1s linear";
await sleep(50);
ui.body.style.background = "#ffffff";
const reds: number[] = [];
for (const start = Date.now(); Date.now() < start + 1500;) {
	host.input([[`{"k":"raf","t":${performance.now()}}`, 1e6, 0]]); // 1e6: nothing follows
	await sleep(20);
	reds.push((await ui.pixel(180, 280))[0]!);
}
step("an animated background", reds.some((r) => r > 50 && r < 200) && reds.at(-1) === 255 && reds.every((r, i) => !i || r >= reds[i - 1]!), true);

if (moved) {
	view.setFrame(0, 0, 400, 300);
	window.showInactive();
	const title = await onV(moved, () => window.hide());
	step("on workspace V with its title", title, "dominion ui check");
	if (title === undefined) {
		console.log(`ui check: ${ok} ok, ${failed} failed; stopped, with the window hidden: ${!window.isVisible()}`);
		exit(1);
	}
	const before = ui.frames;
	step("a frame", await ui.nextFrame().then(() => ui.frames > before, (e) => e.message), true);
	await ui.simulate.click(ui.querySelector("button")!);
	await sleep(50);
	step("a simulated click", clicks(), 2);
	await sleep(1000); // to look at it
}
ui.destroy();
window.close();
console.log(`ui check: ${ok} ok, ${failed} failed`);
exit(failed ? 1 : 0);
