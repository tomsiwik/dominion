// The preload script that hostile.page.js attacks. After packages/electron/tests/apps/isolate.preload.ts.
const { contextBridge, ipcRenderer } = require("electron");
// Whether a value belongs to this world: its constructors must lead to this global object and to no other.
const mine = (v) => { const F = v?.constructor?.constructor; return typeof F !== "function" || F("return this")() === globalThis; };
const own = (v) => [globalThis, Array, Array.prototype, Object, Object.prototype, Function, Function.prototype].includes(v);
globalThis.preloadSecret = "secret";
let kept;
contextBridge.exposeInMainWorld("api", {
	number: 7, list: [1, { a: 2 }], date: new Date(5), bytes: new Uint8Array([1, 2]),
	echo: (v) => v, mine: (...all) => all.map(mine), own: (...all) => all.map(own), ownAnswer: (f) => own(f()), ownLater: (p) => p.then(own),
	body: () => document.body, sameBody: (v) => v === document.body,
	fail: () => { throw Object.assign(new TypeError("no"), { secret: "key" }); },
	reject: async () => { throw new RangeError("later"); },
	overflow: () => { const f = () => 1 + f(); return f(); },
	call: (f, ...args) => f(...args),
	caught: (f) => { try { f(); return "nothing"; } catch (e) { return [mine(e), e instanceof Error, typeof e?.message]; } },
	keep: (f) => { kept = f; }, kept: () => kept,
	clean: () => [({}).evil, [].evil, Object.keys(Object.prototype).length, JSON.stringify({ a: [1] })],
	send: (text) => ipcRenderer.send("ok", text),
	that() { return this.number; },
});
let twice = "";
try { contextBridge.exposeInMainWorld("api", 1); } catch (error) { twice = error.message; }
ipcRenderer.send("ready", twice);
ipcRenderer.on("news", (_e, text) => ipcRenderer.send("ok", `got ${text}`));
