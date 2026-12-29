/** queueMicrotask, also where the runtime has none. */
export function microtask(run: () => void): void {
	if (typeof globalThis.queueMicrotask === "function") globalThis.queueMicrotask(run);
	else void Promise.resolve().then(run);
}
