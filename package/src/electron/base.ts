// Electron's whole surface: what Dominion lacks says so when it is used, instead of doing nothing.
import { members } from "./members.gen.ts";
import { unsupported } from "./unsupported.ts";

const list = (names: string): string[] => names ? names.split(" ") : [];

/** What `complete` found, by the name in its errors. __tests__/surface.test.ts prints it. */
export const covered: Record<string, { works: string[]; throws: string[] }> = {};

const stubs = new WeakSet<object>();
/** Whether what `target` has under this name is only a stub, maybe one of the class it extends. */
function isStub(target: object, name: string): boolean {
	for (let at: object | null = target; at; at = Object.getPrototypeOf(at)) {
		const own = Object.getOwnPropertyDescriptor(at, name);
		if (own) return stubs.has(own.get ?? own.value ?? stubs);
	}
	return false;
}

function fill(target: object, label: string, names: string[], method: boolean, works: string[], throws: string[]): void {
	for (const name of names) {
		if (name in target && !isStub(target, name)) {
			works.push(name);
			continue;
		}
		throws.push(name);
		const api = `${label}.${name}`, stub = (): never => unsupported(api);
		stubs.add(stub);
		Object.defineProperty(target, name, method
			? { configurable: true, writable: true, value: stub }
			: { configurable: true, get: stub, set: stub });
	}
}

/**
 * Gives `target` every member that Electron's `type` has and it lacks. Those throw when they are called, read or set.
 * `events` are the ones Dominion sends: listening for another of the type's events throws too.
 * With `isClass`, `target` is the class: its prototype and static members are filled. `label` names it in errors.
 */
export function complete<T extends object>(target: T, type: string, events: readonly string[] = [], isClass = false, label = type): T {
	const [, methods, props, statics, known] = members[type]!;
	const body: any = isClass ? (target as any).prototype : target;
	const { works, throws } = (covered[label] = { works: [] as string[], throws: [] as string[] });
	fill(body, label, list(methods).filter((name) => name !== "constructor"), true, works, throws);
	fill(body, label, list(props), false, works, throws);
	if (isClass) fill(target, label, list(statics), true, works, throws);
	const never = new Set(list(known).filter((name) => !events.includes(name)));
	for (const name of list(known)) (never.has(name) ? throws : works).push(`'${name}'`);
	if (never.size && typeof body.on === "function") {
		// once and addListener go through `on`.
		for (const add of ["on", "prependListener"]) {
			const own = body[add];
			Object.defineProperty(body, add, { configurable: true, writable: true, value(this: unknown, name: string, listener: unknown) {
				if (never.has(name)) unsupported(`${label} event '${name}'`);
				return own.call(this, name, listener);
			} });
		}
	}
	return target;
}
