// The part of bun:test that the SDK's tests use, for dominion-headless:
//     dominion-headless --compiled ROOT OUT ROOT/src/sdks/main/__tests__/all.test.ts
// It has passed only when the last line says "sdk: N passed, 0 failed": a test that quits the program ends it with code 0.
import { exit } from "cottontail:process";
import { call } from "../proc/core.ts";

type Hooks = { before: (() => unknown)[]; after: (() => unknown)[] };
type Test = { name: string; run: () => unknown; hooks: Hooks[]; limit: number };
const tests: Test[] = [];
let scope = "";
/** Of the describe blocks around, and of the file when there is none. */
let hooks: Hooks[] = [];

export function describe(name: string, body: () => void): void {
	const outer = scope;
	const around = hooks;
	scope += `${name}: `;
	hooks = [...hooks, { before: [], after: [] }];
	body();
	scope = outer;
	hooks = around;
}
export function test(name: string, run: () => unknown, limit = 5000): void {
	if (tests.push({ name: scope + name, run, hooks, limit }) === 1) setTimeout(runAll, 0);
}
/** For the tests of the describe block it is in. */
export function beforeEach(run: () => unknown): void { own().before.push(run); }
export function afterEach(run: () => unknown): void { own().after.push(run); }
function own(): Hooks {
	const mine = hooks.at(-1);
	if (!mine) throw new Error("beforeEach and afterEach need a describe block here");
	return mine;
}

/** Replaces a method until mockRestore. Until told otherwise it still does what it did. */
export function spyOn(object: any, name: string) {
	const own = Object.getOwnPropertyDescriptor(object, name), was = object[name];
	const calls: unknown[][] = [];
	let act = was;
	object[name] = function (this: unknown, ...args: unknown[]) { calls.push(args); return act.apply(this, args); };
	const spy = {
		mock: { calls },
		mockImplementation(fn: (...args: any[]) => unknown) { act = fn; return spy; },
		mockReturnValue(value: unknown) { act = () => value; return spy; },
		mockRestore() { if (own) Object.defineProperty(object, name, own); else delete object[name]; },
	};
	return spy;
}
export const it = test;

async function runAll() {
	let failed = 0;
	for (const { name, run, hooks, limit } of tests) {
		// Each test gets a turn of its own, as code in an app does. Warren postpones updates once a turn has used its 8 ms, and
		// tests that follow each other in one turn would share that budget and now and then see an update postponed.
		await new Promise((resolve) => setTimeout(resolve, 0));
		// Closing a test's last window must not quit.
		call("setExitOnLastWindowClosed", { enabled: false });
		try {
			for (const h of hooks) for (const before of h.before) await before();
			try {
				await Promise.race([run(), new Promise((_, reject) => setTimeout(() => reject(new Error(`no end after ${limit} ms`)), limit))]);
			} finally {
				for (const h of [...hooks].reverse()) for (const after of h.after) await after();
			}
			console.log(`ok   ${name}`);
		} catch (error) {
			failed++;
			console.log(`FAIL ${name}\n     ${(error as Error)?.stack ? `${error}\n${(error as Error).stack}` : String(error)}`);
		}
	}
	console.log(`sdk: ${tests.length - failed} passed, ${failed} failed`);
	exit(failed ? 1 : 0);
}

/** Trees with a way back to the parent have no JSON. */
function show(v: unknown): string {
	try { return JSON.stringify(v, (_, x) => typeof x === "bigint" ? `${x}n` : x) ?? String(v); } catch { return String(v); }
}

/** `part` allows extra keys in `a`. A key that is undefined equals a missing one. */
function same(a: any, b: any, part = false): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
	if (a instanceof Error || b instanceof Error) return a.message === b.message;
	const keys = new Set([...Object.keys(b), ...(part && !Array.isArray(a) ? [] : Object.keys(a))]);
	return (!Array.isArray(a) || a.length === b.length) && [...keys].every((k) => same(a[k], b[k], part));
}

function thrown(run: () => unknown): { error?: any } | null {
	try { run(); return null; } catch (error) { return { error }; }
}

export function expect(actual: any, note = "") {
	const make = (wanted: boolean) => {
		const check = (pass: boolean, what: string) => {
			if (pass !== wanted) throw new Error(`${note}${note && ": "}expected ${show(actual)} ${wanted ? "" : "not "}${what}`);
		};
		return {
			toBe: (b: unknown) => check(Object.is(actual, b), `to be ${show(b)}`),
			toEqual: (b: unknown) => check(same(actual, b), `to equal ${show(b)}`),
			toMatchObject: (b: unknown) => check(same(actual, b, true), `to match ${show(b)}`),
			toBeNull: () => check(actual === null, "to be null"),
			toBeUndefined: () => check(actual === undefined, "to be undefined"),
			toHaveLength: (n: number) => check(actual?.length === n, `to have length ${n}, not ${actual?.length}`),
			toContain: (b: unknown) => check(actual.includes(b), `to contain ${show(b)}`),
			toBeGreaterThan: (n: number) => check(actual > n, `to be more than ${n}`),
			toBeGreaterThanOrEqual: (n: number) => check(actual >= n, `to be at least ${n}`),
			toBeLessThan: (n: number) => check(actual < n, `to be less than ${n}`),
			toBeLessThanOrEqual: (n: number) => check(actual <= n, `to be at most ${n}`),
			toHaveBeenCalled: () => check(actual.mock.calls.length > 0, "to have been called"),
			toThrow: (b?: string | RegExp | (new (...args: any[]) => unknown)) => {
				const t = thrown(actual);
				const text = String(t?.error?.message ?? t?.error);
				check(!!t && (b === undefined || (typeof b === "string" ? text.includes(b) : b instanceof RegExp ? b.test(text) : t.error instanceof b)),
					`to throw ${typeof b === "function" ? b.name : b ?? "anything"}, got ${t ? text : "nothing"}`);
			},
		};
	};
	return { ...make(true), not: make(false) };
}
