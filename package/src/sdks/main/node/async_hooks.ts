// What server frameworks import from node:async_hooks. The app's build puts this file in its place.
//
// The engine has no hook into promises, so a store can't follow each chain of awaits by itself. Here a store stays until
// what `run` started has settled. That is right as long as one request is answered at a time, which `serve` sees to.
let held = 0;
const late: (() => void)[] = [];
/** `serve` holds the stores of a request until its answer has been read: a streamed body is made after the handler returned. */
export function hold(): void { held++; }
export function release(): void { if (--held === 0) for (const back of late.splice(0)) back(); }

export class AsyncLocalStorage<T = unknown> {
	#store: T | undefined;

	getStore(): T | undefined { return this.#store; }
	run<R>(store: T, fn: (...args: any[]) => R, ...args: any[]): R {
		const before = this.#store;
		this.#store = store;
		let result: R;
		try {
			result = fn(...args);
		} catch (error) {
			this.#store = before;
			throw error;
		}
		if (result && typeof (result as any).then === "function") {
			const back = () => { this.#store = before; };
			const settled = () => { if (held && before === undefined) late.push(back); else back(); };
			(result as any).then(settled, settled);
			return result;
		}
		this.#store = before;
		return result;
	}
	exit<R>(fn: (...args: any[]) => R, ...args: any[]): R {
		const before = this.#store;
		this.#store = undefined;
		try { return fn(...args); } finally { this.#store = before; }
	}
	enterWith(store: T): void { this.#store = store; }
	disable(): void { this.#store = undefined; }
}

export default { AsyncLocalStorage };
