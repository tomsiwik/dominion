import { EventEmitter } from "../events/emitter.ts";
import { expect, test } from "vitest";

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

test("prepending a duplicate and a once listener preserves the order during recursive delivery", () => {
	const e = new EventEmitter(), order: string[] = [];
	const f = () => order.push("f");
	e.on("a", f).on("a", () => order.push("g")).prependListener("a", f);
	e.prependOnceListener("a", () => { order.push("once"); e.emit("a"); });
	expect(e.listenerCount("a", f)).toBe(2);
	e.emit("a");
	expect(order).toEqual(["once", "f", "f", "g", "f", "f", "g"]);
});

test("removal reports the original listeners, most recently added first, including symbol events", () => {
	const e = new EventEmitter(), channel = Symbol("channel");
	const first = () => 1, second = () => 2;
	const removed: unknown[] = [];
	e.on("removeListener", (name, listener) => removed.push([name, listener]));
	e.once("ready", first).emit("ready");
	e.once(channel, first).on(channel, second);
	e.removeAllListeners();
	expect(removed).toEqual([["ready", first], [channel, second], [channel, first]]);
	expect(e.eventNames()).toEqual([]);
});

test("the configured listener limit can be read back and invalid limits are refused", () => {
	const e = new EventEmitter();
	expect(e.getMaxListeners()).toBe(10);
	expect(e.setMaxListeners(0)).toBe(e);
	expect(e.getMaxListeners()).toBe(0);
	expect(() => e.setMaxListeners(-1)).toThrow(RangeError);
	expect(() => e.setMaxListeners(NaN)).toThrow(RangeError);
	expect(() => e.off("bad", null as any)).toThrow(TypeError);
});
