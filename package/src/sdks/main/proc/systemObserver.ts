// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import type { CoreEvent, Status } from "./core.ts";
import { microtask } from "./microtask.ts";

/** Sets or removes the one handler of an event in core. */
export type SetHandler = (handler: ((event: CoreEvent) => void) | null) => "ok" | Status;

/** Whether core has this observer's handler. `watchStep` is the only place it changes. */
export type Watch =
	/** Nobody has listened yet. */
	| "fresh"
	/** Core has the handler, and somebody listens. */
	| "attached"
	/** The last listener left, and core gave the handler back. */
	| "detached"
	/** The last listener left, but core kept the handler. What it still sends goes nowhere. */
	| "lingering"
	| "closed";
/** "attach": core took the handler. "detach": core gave it back. "refuse": core kept it. */
export type WatchEvent = "attach" | "detach" | "refuse" | "stop";

/** Every legal step. Any other pair changes nothing: a closed observer stays closed. */
export function watchStep(was: Watch, event: WatchEvent): Watch {
	if (was === "closed") return was;
	if (event === "stop") return "closed";
	if (event === "attach") return "attached";
	return was === "attached" ? (event === "detach" ? "detached" : "lingering") : was;
}

// Share one core event between JS consumers. Never deliver work to a listener
// removed before its turn.
export function createSystemObserver<Value>(
	setHandler: SetHandler,
	decode: (event: CoreEvent) => Value | null,
	onReattach?: () => void,
) {
	type Listener = (value: Value) => void;
	const listeners = new Set<Listener>();
	let watch: Watch = "fresh";

	function changed(event: CoreEvent) {
		if (!listeners.size) return;
		const recipients = [...listeners];
		microtask(() => {
			if (!recipients.some(entry => listeners.has(entry))) return;
			const next = decode(event);
			if (next === null) return;
			for (const entry of recipients) {
				if (listeners.has(entry)) entry(next);
			}
		});
	}

	function subscribe(listener: Listener): (() => void) | null {
		if (watch === "closed") return null;
		if (typeof listener !== "function") throw new TypeError("Expected a system event listener");
		if (watch !== "attached") {
			if (setHandler(changed) !== "ok") return null;
			const was = watch;
			watch = watchStep(was, "attach");
			if (was !== "fresh") onReattach?.();
		}
		const entry: Listener = value => listener(value);
		listeners.add(entry);
		return () => {
			if (listeners.delete(entry) && !listeners.size) detach();
		};
	}

	function detach() {
		// A failed detach leaves the observer installed. Suppress JS dispatch
		// immediately and retry at shutdown.
		if (watch === "attached") watch = watchStep(watch, setHandler(null) === "ok" ? "detach" : "refuse");
	}

	function stop() {
		const held = watch === "attached" || watch === "lingering";
		watch = watchStep(watch, "stop");
		listeners.clear();
		if (held) setHandler(null);
	}

	return { subscribe, stop, get closed() { return watch === "closed"; } };
}
