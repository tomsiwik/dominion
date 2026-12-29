// Runs inside dominion; window.sh starts it. See window.md.
import { args, exit } from "cottontail:process";
import electrobunEventEmitter from "../src/sdks/main/events/eventEmitter.ts";
import { windowControls, windowRequest as w } from "../src/sdks/main/proc/windowNative.ts";
import { onV } from "./on-v.ts";

const [moved, option] = args;
const started = Date.now();
const seen: string[] = [];
let ok = 0, failed = 0;

function step(name: string, pass: boolean): void {
	pass ? ok++ : failed++;
	console.log(`${pass ? "ok  " : "FAIL"} ${name}`);
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Whether it becomes true within 2 seconds. */
async function soon(test: () => boolean): Promise<boolean> {
	for (let i = 0; i < 40; i++) {
		if (test()) return true;
		await sleep(50);
	}
	return test();
}

const winId = w.createWindow({
	title: "dominion check", frame: { x: 100, y: 100, width: 480, height: 320 }, titleBarStyle: "default", transparent: false, hidden: true,
	styleMask: { Titled: true, Closable: true, Miniaturizable: true, Resizable: true },
});
const p = { winId };
for (const name of ["focus", "resize", "will-close", "close"]) electrobunEventEmitter.on(`${name}-${winId}`, () => seen.push(name));

/** Shows the window and stops the check when it isn't on V within a second. */
async function show(name: string, how: () => void, test: () => boolean): Promise<void> {
	how();
	const place = onV(moved!, () => w.hideWindow(p));
	const pass = await soon(test);
	const title = await place;
	step(name, pass);
	step(`${name}: on workspace V with its title`, title === "dominion check");
	if (title !== undefined) return;
	console.log(`window check: ${ok} ok, ${failed} failed; stopped, with the window hidden: ${!w.isWindowVisible(p)}`);
	exit(1);
}

await sleep(1000); // AeroSpace finds the program meanwhile.
await show("shown without activating", () => w.showWindow({ ...p, activate: false }), () => w.isWindowVisible(p) && !seen.includes("focus"));

w.hideWindow(p);
step("hidden", await soon(() => !w.isWindowVisible(p)));
await show("shown again", () => w.showWindow({ ...p, activate: false }), () => w.isWindowVisible(p));

w.minimizeWindow(p);
step("minimized", await soon(() => w.isWindowMinimized(p)));
await sleep(500);
await show("restored", () => w.restoreWindow(p), () => !w.isWindowMinimized(p));

for (const on of [true, false]) {
	w.setWindowAlwaysOnTop({ ...p, alwaysOnTop: on });
	step(`always on top: ${on}`, await soon(() => w.isWindowAlwaysOnTop(p) === on));
	w.setWindowVisibleOnAllWorkspaces({ ...p, visibleOnAllWorkspaces: on });
	step(`on all workspaces: ${on}`, await soon(() => w.isWindowVisibleOnAllWorkspaces(p) === on));
}

seen.length = 0;
w.setWindowSize({ ...p, width: 520, height: 380 });
step("resize event", await soon(() => seen.includes("resize")));
windowControls.setResizable(winId, false);
windowControls.setResizable(winId, true);
step("resizable off and on", true);

if (option === "--focus") {
	seen.length = 0;
	w.activateWindow(p);
	step("activated, with a focus event", await soon(() => seen.includes("focus")));
	w.maximizeWindow(p);
	step("maximized", await soon(() => w.isWindowMaximized(p)));
	w.unmaximizeWindow(p);
	step("unmaximized", await soon(() => !w.isWindowMaximized(p)));
	w.setWindowFullScreen({ ...p, fullScreen: true });
	step("full screen", await soon(() => w.isWindowFullScreen(p)));
	await sleep(1500);
	w.setWindowFullScreen({ ...p, fullScreen: false });
	step("out of full screen", await soon(() => !w.isWindowFullScreen(p)));
	await sleep(1500);
}

const refuse = (event: any) => { event.response = { allow: false }; };
electrobunEventEmitter.on(`will-close-${winId}`, refuse);
w.requestWindowClose(p);
step("a refused close leaves the window", await soon(() => seen.includes("will-close")) && w.getWindowPointer(p) === winId);
electrobunEventEmitter.off(`will-close-${winId}`, refuse);

await sleep(Math.max(0, 20000 - (Date.now() - started)));
electrobunEventEmitter.on("before-quit", (event) => {
	step("closed, and asked to quit", seen.includes("close"));
	console.log(`window check: ${ok} ok, ${failed} failed`);
	if (failed) { event.response = { allow: false }; exit(1); }
});
w.requestWindowClose(p);
await sleep(3000);
step("the program ended by itself", false);
exit(1);
