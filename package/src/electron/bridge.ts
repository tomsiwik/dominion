// contextBridge's copying, from packages/electron/src/renderer.ts, after Electron's shell/renderer/api/electron_api_context_bridge.cc.
// For contextIsolation: false, where the preload script and the page share one JavaScript world: what crosses is copied and
// frozen, but nothing is isolated. isolate.ts has the default.
import { decode, encode } from "./clone.ts";

const originals = new WeakMap<Function, Function>();
const noException = "An unknown exception occurred in the isolated context, an error occurred but a valid exception was not thrown.";

function pass(v: any, owner: unknown, seen: Map<unknown, unknown>, depth = 0): any {
	if (depth >= 1000) throw new TypeError("Electron contextBridge recursion depth exceeded.  Nested objects deeper than 1000 are not supported.");
	if (v === null || (typeof v !== "object" && typeof v !== "function")) return v;
	if (seen.has(v)) return seen.get(v);
	const keep = <T>(copy: T): T => { seen.set(v, copy); return copy; };
	// A function that crosses back is the original again.
	if (typeof v === "function") return originals.get(v) ?? keep(wrap(v, owner));
	if (Array.isArray(v)) return keep(Array.from(v, (x) => pass(x, v, seen, depth + 1)));
	switch (Object.prototype.toString.call(v)) {
		case "[object Promise]":
			return keep(v.then((x: unknown) => pass(x, undefined, new Map()), (x: unknown) => { throw pass(x, undefined, new Map()); }));
		case "[object Error]": return new Error(typeof v.message === "string" ? v.message : `Uncaught ${v}`);
		case "[object Object]": {
			const copy = keep({});
			for (const k of Object.keys(v)) {
				Object.defineProperty(copy, k, { value: pass(v[k], v, seen, depth + 2), enumerable: true, configurable: true, writable: true });
			}
			return copy;
		}
	}
	// Elements are shared. The rest is cloned, or refused.
	if (typeof Element === "function" && v instanceof Element) return v;
	return keep(decode(encode(v)));
}

function wrap(f: Function, owner: unknown): Function {
	const proxy = (...args: unknown[]) => {
		const seen = new Map();
		const passed = args.map((a) => pass(a, undefined, seen));
		let result: unknown;
		try {
			result = f.apply(owner, passed);
		} catch (e: any) {
			throw new Error(typeof e?.message === "string" ? e.message : noException);
		}
		try {
			return pass(result, undefined, new Map());
		} catch (e) {
			throw new Error(`Uncaught ${e}`);
		}
	};
	originals.set(proxy, f);
	return proxy;
}

function freeze(v: any): void {
	if (v === null || (typeof v !== "object" && typeof v !== "function") || ArrayBuffer.isView(v) || Object.isFrozen(v)) return;
	Object.freeze(v);
	for (const k of Object.keys(v)) freeze(v[k]);
}

export function exposeInMainWorld(key: string, api: unknown): void {
	if (key in globalThis) throw new Error("Cannot bind an API on top of an existing property on the window object");
	const value = pass(api, undefined, new Map());
	freeze(value);
	Object.defineProperty(globalThis, key, { value, enumerable: true });
}
