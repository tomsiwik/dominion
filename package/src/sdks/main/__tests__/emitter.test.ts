import { EventEmitter } from "../events/emitter.ts";
import { expect, test } from "./expect.ts";

test("listeners run in order, once runs once, and changes count from the next event", () => {
	const e = new EventEmitter();
	const seen: unknown[] = [];
	const twice = (v: unknown) => seen.push(v);
	e.on("a", twice).on("a", twice).prependListener("a", () => seen.push("first"));
	e.once("a", () => { seen.push("once"); e.on("a", () => seen.push("late")); });
	expect(e.listenerCount("a")).toBe(4);
	expect(e.emit("a", 1)).toBe(true);
	expect(seen).toEqual(["first", 1, 1, "once"]);
	seen.length = 0;
	e.off("a", twice);
	e.emit("a", 2);
	expect(seen).toEqual(["first", 2, "late"]);
	const only = () => {};
	e.once("b", only);
	expect(e.listeners("b")).toEqual([only]);
	expect(e.rawListeners("b")[0]).not.toBe(only);
	e.off("b", only);
	expect(e.emit("b")).toBe(false);
	expect(e.eventNames()).toEqual(["a"]);
	e.removeAllListeners();
	expect(e.listenerCount("a")).toBe(0);
	expect(() => e.emit("error", new Error("boom"))).toThrow("boom");
	expect(() => e.on("a", undefined as any)).toThrow(TypeError);
	const added: unknown[] = [];
	e.on("newListener", (name: string, fn: unknown) => added.push(name, fn));
	e.once("c", only);
	expect(added[0]).toBe("c");
	expect(added[1]).toBe(only);
});

test("prependListener goes through an `on` that a subclass overrides, and still puts the listener first", () => {
	const hooked: unknown[] = [];
	class Watched extends EventEmitter {
		on(name: string | symbol, f: (...args: any[]) => void): this { hooked.push(name); return super.on(name, f); }
	}
	const e = new Watched();
	const seen: string[] = [];
	const added: unknown[] = [];
	e.on("newListener", (name: string) => added.push(name));
	e.on("a", () => seen.push("second"));
	e.prependListener("a", () => seen.push("first"));
	expect(hooked).toEqual(["newListener", "a", "a"]);
	// Told once, not twice.
	expect(added).toEqual(["a", "a"]);
	e.emit("a");
	expect(seen).toEqual(["first", "second"]);
	expect(e.listenerCount("a")).toBe(2);
	// A subclass that refuses a listener refuses it this way too.
	class Closed extends EventEmitter { on(): this { return this; } }
	const closed = new Closed();
	closed.prependListener("a", () => seen.push("never"));
	expect(closed.listenerCount("a")).toBe(0);
	// The same function twice: only the new registration moves.
	const plain = new EventEmitter();
	const order: string[] = [];
	const f = () => order.push("f");
	plain.on("a", f).on("a", () => order.push("g")).prependListener("a", f);
	plain.emit("a");
	expect(order).toEqual(["f", "f", "g"]);
});
