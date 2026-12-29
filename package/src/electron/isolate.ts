// contextBridge between two JavaScript worlds of one page: the preload script's, which the page can't see, and the page's own.
// After packages/runtime/src/isolate.ts. Both halves run before any script of the page.
//
// The worlds share the document, but no JavaScript object. They talk through an element outside of the document that both halves
// know: one dispatches an event with a text, and the other half's answer has come when that returns. Elements cross as elements,
// where each world has its own object for them. It is in a shadow tree, or a page function that the preload script calls would
// find it as window.event.target.
//
//   ["c", id, args]    call a function          both ways
//   ["s", id, ok, v]   a promise settled        both ways
//   ["r", id, n]       n references are gone    both ways
//   ["x", key, v]      exposeInMainWorld        to the page
//   ["j", job, ok, t]  what a job answered      from the page
//   ["l", level, …]    what the page logged     from the page
// The answer is ["v", value] or ["e", message].
//
// A page can break its own half and send any text. So the preload script's half only finds functions it gave out and promises it
// waits for, and builds every value with its own built-ins.
import { decode, encode } from "./clone.ts";
import { watchConsole, type Log } from "./pageEvents.ts";

// Kept from before any script of the page.
const { parse, stringify } = JSON;
const { defineProperty, freeze, isFrozen, keys, getOwnPropertyDescriptor } = Object;
const { apply } = Reflect;
const { isArray } = Array;
const tagOf = (v: unknown): string => apply(Object.prototype.toString, v, []);
const Custom = CustomEvent, Mouse = MouseEvent;
const { dispatchEvent, addEventListener, removeEventListener } = EventTarget.prototype;
const getDetail = getOwnPropertyDescriptor(Custom.prototype, "detail")!.get!, getRelated = getOwnPropertyDescriptor(Mouse.prototype, "relatedTarget")!.get!;
const send = (to: EventTarget, e: Event): void => void apply(dispatchEvent, to, [e]);
const listen = (to: EventTarget, name: string, run: (e: any) => void): void => void apply(addEventListener, to, [name, run]);

const noException = "An unknown exception occurred in the isolated context, an error occurred but a valid exception was not thrown.";
const tooDeep = "Electron contextBridge recursion depth exceeded.  Nested objects deeper than 1000 are not supported.";
const isObject = (v: unknown): v is object => (typeof v === "object" && v !== null) || typeof v === "function";
const messageOf = (e: any): string => {
	try { return typeof e?.message === "string" ? e.message : noException; } catch { return noException; }
};

/** One half. `isolated` is the preload script's. `other` answers what only one of the halves takes. */
class Half {
	#node?: Element;
	#out: string;
	#in: string;
	#answer: string | null = null;
	#other: (message: any[], take: (v: unknown) => unknown) => unknown;
	#nextId = 0;
	/** Functions this side gave out, with the object they were found on. */
	#given = new Map<number, { f: Function; owner: unknown; count: number }>();
	#ids = new WeakMap<Function, number>();
	/** Functions of the other side. */
	#theirs = new Map<number, { ref: WeakRef<Function>; count: number }>();
	#homes = new WeakMap<Function, number>();
	#waiting = new Map<number, PromiseWithResolvers<unknown>>();
	#elements: Element[] = [];
	#gone = new FinalizationRegistry<number>((id) => {
		const known = this.#theirs.get(id);
		if (!known || known.ref.deref()) return;
		this.#theirs.delete(id);
		this.#cross(["r", id, known.count]);
	});

	constructor(isolated: boolean, other: (message: any[], take: (v: unknown) => unknown) => unknown) {
		[this.#out, this.#in] = isolated ? ["p", "i"] : ["i", "p"];
		this.#other = other;
	}
	join(node: Element): void {
		this.#node = node;
		listen(node, `${this.#in}e`, (e) => { this.#elements.push(apply(getRelated, e, [])); });
		listen(node, `${this.#out}a`, (e) => { this.#answer = apply(getDetail, e, []); });
		listen(node, this.#in, (e) => {
			let answer: string;
			const elements = this.#elements;
			this.#elements = [];
			try { answer = this.#handle(apply(getDetail, e, []), elements); } catch (error) { answer = stringify(["e", messageOf(error)]); }
			send(node, new Custom(`${this.#in}a`, { detail: answer }));
		});
	}

	/** Sends a message whose values are encoded already, and gives back the other side's value. */
	#cross(message: unknown[], elements: Element[] = []): unknown {
		const node = this.#node;
		if (!node) throw new Error("The page is not ready");
		const text = stringify(message);
		for (const element of elements) send(node, new Mouse(`${this.#out}e`, { relatedTarget: element }));
		this.#answer = null;
		send(node, new Custom(this.#out, { detail: text }));
		const answer = this.#answer, passed = this.#elements;
		this.#answer = null;
		this.#elements = [];
		// Nothing comes back when the stack is full.
		if (typeof answer !== "string") throw new Error(noException);
		const [kind, v] = parse(answer);
		if (kind !== "v") throw new Error(typeof v === "string" ? v : noException);
		return this.#take(v, passed);
	}
	/** The last part is a value of this world, the others are JSON. */
	send(kind: string, ...parts: unknown[]): unknown {
		const elements: Element[] = [];
		const value = this.#give(parts.pop(), elements);
		return this.#cross([kind, ...parts, value], elements);
	}

	#handle(text: unknown, elements: Element[]): string {
		if (typeof text !== "string") throw new TypeError("Bad message");
		const message = parse(text);
		if (!isArray(message)) throw new TypeError("Bad message");
		const [kind, id] = message;
		let result: unknown;
		switch (kind) {
			case "c": {
				const known = this.#given.get(id), args = this.#take(message[2], elements);
				if (!known || !isArray(args)) throw new TypeError("The function is gone");
				result = apply(known.f, known.owner, args);
				break;
			}
			case "s": {
				const waiting = this.#waiting.get(id);
				if (!waiting) break;
				const value = this.#take(message[3], elements);
				this.#waiting.delete(id);
				if (message[2] === true) waiting.resolve(value);
				else waiting.reject(value);
				break;
			}
			case "r": {
				const known = this.#given.get(id);
				if (!known || typeof message[2] !== "number" || (known.count -= message[2]) > 0) break;
				this.#given.delete(id);
				this.#ids.delete(known.f);
				break;
			}
			default: result = this.#other(message, (v) => this.#take(v, elements));
		}
		// Elements of the answer go ahead of it.
		const passed: Element[] = [];
		const answer = stringify(["v", this.#give(result, passed)]);
		for (const element of passed) send(this.#node!, new Mouse(`${this.#out}e`, { relatedTarget: element }));
		return answer;
	}

	/** A value as JSON. What JSON lacks is an array with a letter in front. */
	#give(value: unknown, elements: Element[]): unknown {
		const seen = new Map<object, number>();
		const give = (v: any, owner: unknown, depth: number): unknown => {
			if (depth >= 1000) throw new TypeError(tooDeep);
			if (v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v) && !Object.is(v, -0))) return v;
			// A symbol is dropped, as in Electron.
			if (v === undefined || typeof v === "symbol") return ["u"];
			if (!isObject(v)) return ["w", encode(v)];
			const before = seen.get(v);
			if (before !== undefined) return ["@", before];
			seen.set(v, seen.size);
			if (typeof v === "function") return this.#giveFunction(v, owner);
			if (isArray(v)) {
				const out: unknown[] = ["a"];
				for (let i = 0; i < v.length; i++) out.push(give(v[i], v, depth + 1));
				return out;
			}
			// An event would carry the host instead.
			if (v instanceof Element && v.getRootNode() instanceof ShadowRoot) throw new TypeError("An element inside a shadow tree can't cross the contextBridge");
			if (v instanceof Element) return ["E", elements.push(v) - 1];
			switch (tagOf(v)) {
				case "[object Promise]": return this.#givePromise(v as Promise<unknown>);
				case "[object Error]": return ["e", typeof (v as Error).message === "string" ? (v as Error).message : `Uncaught ${v}`];
				case "[object Object]": {
					const out: unknown[] = ["o"];
					for (const k of keys(v)) out.push(k, give((v as any)[k], v, depth + 2));
					return out;
				}
			}
			return ["w", encode(v)];
		};
		return give(value, undefined, 0);
	}
	#giveFunction(f: Function, owner: unknown): unknown[] {
		const home = this.#homes.get(f);
		if (home !== undefined) return ["h", home];
		let id = this.#ids.get(f);
		if (id === undefined) this.#ids.set(f, id = ++this.#nextId);
		const known = this.#given.get(id);
		if (known) known.count++;
		else this.#given.set(id, { f, owner, count: 1 });
		return ["f", id];
	}
	#givePromise(promise: Promise<unknown>): unknown[] {
		const id = ++this.#nextId;
		const settle = (ok: boolean) => (v: unknown): void => {
			try { this.send("s", id, ok, v); } catch (error) { this.send("s", id, false, new Error(messageOf(error))); }
		};
		promise.then(settle(true), settle(false));
		return ["p", id];
	}

	#take(value: unknown, elements: Element[]): unknown {
		const seen: unknown[] = [];
		const take = (v: any): unknown => {
			if (!isArray(v)) {
				if (isObject(v)) throw new TypeError("Bad value");
				return v;
			}
			const kind = v[0], a: any = v[1];
			const keep = <T>(made: T): T => { seen.push(made); return made; };
			switch (kind) {
				case "u": return undefined;
				case "@": {
					if (!Number.isInteger(a) || a < 0 || a >= seen.length) break;
					return seen[a];
				}
				case "a": {
					const out: unknown[] = keep([]);
					for (let i = 1; i < v.length; i++) out.push(take(v[i]));
					return out;
				}
				case "o": {
					const out = keep({});
					for (let i = 1; i + 1 < v.length; i += 2) defineProperty(out, String(v[i]), { value: take(v[i + 1]), enumerable: true, configurable: true, writable: true });
					return out;
				}
				case "e": return keep(new Error(typeof a === "string" ? a : noException));
				case "E": {
					const element = Number.isInteger(a) && a >= 0 && a < elements.length ? elements[a] : undefined;
					if (!(element instanceof Element)) break;
					return keep(element);
				}
				case "h": {
					const known = this.#given.get(a);
					if (!known) break;
					return keep(known.f);
				}
				case "f": if (!Number.isInteger(a)) break; return keep(this.#takeFunction(a));
				case "p": {
					if (!Number.isInteger(a) || this.#waiting.has(a)) break;
					const waiting = Promise.withResolvers<unknown>();
					this.#waiting.set(a, waiting);
					return keep(waiting.promise);
				}
				case "w": {
					const made = decode(a);
					if (isObject(made)) seen.push(made);
					return made;
				}
			}
			throw new TypeError("Bad value");
		};
		return take(value);
	}
	#takeFunction(id: number): Function {
		const known = this.#theirs.get(id), there = known?.ref.deref();
		if (there) {
			known!.count++;
			return there;
		}
		const made = (...args: unknown[]): unknown => this.send("c", id, args);
		this.#theirs.set(id, { ref: new WeakRef(made), count: (known?.count ?? 0) + 1 });
		this.#homes.set(made, id);
		this.#gone.register(made, id);
		return made;
	}
}

function freezeAll(v: any): void {
	if (!isObject(v) || ArrayBuffer.isView(v) || isFrozen(v) || v instanceof Element) return;
	freeze(v);
	for (const k of keys(v)) freezeAll((v as any)[k]);
}

/**
 * The preload script's half. `name` is the event by which the halves meet. WebKit runs the start scripts of two worlds in any
 * order, so whichever is second finds the other. `meet` runs `ready` then, still before every script of the page.
 */
export function isolate(name: string, job: (id: string, ok: boolean, text: string) => void, log: (...log: Log) => void): { expose(key: string, api: unknown): void; meet(ready: () => void): void } {
	let met = (): void => {};
	const half = new Half(true, ([kind, id, ok, text, source]) => {
		if (kind === "?") return met();
		if (kind === "l") return log(Number(id) || 0, String(ok), Number(text) || 0, String(source));
		if (kind !== "j" || typeof id !== "string" || typeof text !== "string") throw new TypeError("Bad message");
		// Made into JSON again, since it becomes a part of the message to the main process.
		job(id, ok === true, ok === true ? stringify(parse(text)) : text);
	});
	// An SVG document makes other elements by default, which can't have a shadow tree.
	const host = document.createElementNS("http://www.w3.org/1999/xhtml", "span"), node = document.createElement("i");
	host.attachShadow({ mode: "open" }).append(node);
	half.join(node);
	const show = (): void => send(document, new Mouse(name, { relatedTarget: host }));
	return {
		expose(key, api) {
			if (typeof key !== "string") throw new TypeError("contextBridge.exposeInMainWorld needs a name");
			half.send("x", key, api);
		},
		meet(ready) {
			met = () => {
				met = () => {};
				apply(removeEventListener, document, [`${name}?`, show]);
				ready();
			};
			listen(document, `${name}?`, show);
			show();
		},
	};
}

/** The page's half. `token` lets the main process run code here; the page can't read it, and could only fool itself with it. */
export function page(name: string, token: string): void {
	const half = new Half(false, (message, take) => {
		const [kind, key, v] = message;
		if (kind !== "x" || typeof key !== "string") throw new TypeError("Bad message");
		if (key in globalThis) throw new Error("Cannot bind an API on top of an existing property on the window object");
		const api = take(v);
		freezeAll(api);
		defineProperty(globalThis, key, { value: api, enumerable: true });
	});
	const meet = (e: Event): void => {
		apply(removeEventListener, document, [name, meet]);
		half.join((apply(getRelated, e, []) as Element).shadowRoot!.firstChild as Element);
		half.send("?", undefined);
	};
	listen(document, name, meet);
	send(document, new Custom(`${name}?`));
	watchConsole((...log) => void half.send("l", ...log));
	const evaluate = globalThis.eval, resolve = Promise.resolve.bind(Promise);
	defineProperty(globalThis, "__dominionPage", { value: (key: unknown, id: string, run: string | (() => unknown)): void => {
		if (key !== token) return;
		const done = (ok: boolean, text: string): void => void half.send("j", id, ok, text);
		// Statements have a value only for eval, which the page's content security policy may forbid.
		resolve().then(typeof run === "string" ? () => evaluate(run) : run)
			.then((v) => done(true, stringify(encode(v)))).catch((error) => {
				let text = "Error";
				try { text = String(error?.message ?? error); } catch {}
				done(false, text);
			});
	} });
}
