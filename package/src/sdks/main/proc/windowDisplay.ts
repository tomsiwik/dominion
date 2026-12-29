// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { statuses } from "./coreStatus.ts";
import { microtask } from "./microtask.ts";
import type { Display } from "./windowNative.ts";

export type WindowContentLimits = {
	minWidth?: number;
	minHeight?: number;
	maxWidth?: number;
	maxHeight?: number;
};

export class DesktopError extends Error {
	constructor(readonly status: Exclude<typeof statuses[number], "ok">) {
		super(`Desktop operation failed (${status})`);
		this.name = "DesktopError";
	}
}

export function check(code: number | undefined) {
	const status = code === undefined ? "unavailable" : statuses[code];
	if (status !== "ok") throw new DesktopError(status ?? "failed");
}

type Controls = {
	electrobunSetWindowContentLimits(id: number, minW: number, minH: number, maxW: number, maxH: number): number;
	electrobunSetWindowResizable(id: number, enabled: boolean): number;
	electrobunSetWindowParent(child: number, parent: number, modal: boolean): number;
};

export function createWindowControls(resolve: () => Controls | undefined) {
	return {
		setContentLimits(id: number, limits: WindowContentLimits) {
			const { minWidth = 0, minHeight = 0, maxWidth = 0, maxHeight = 0 } = limits;
			check(resolve()?.electrobunSetWindowContentLimits(id, minWidth, minHeight, maxWidth, maxHeight));
		},
		setResizable(id: number, enabled: boolean) {
			check(resolve()?.electrobunSetWindowResizable(id, enabled));
		},
		setParent(id: number, parent: { readonly id: number } | null, modal: boolean) {
			// Never let FFI truncate a bad parent ID into the detach sentinel.
			if (parent !== null && (!Number.isInteger(parent.id) || parent.id <= 0 || parent.id > 0xffffffff)) {
				throw new DesktopError("invalid_handle");
			}
			check(resolve()?.electrobunSetWindowParent(id, parent === null ? 0 : parent.id, modal));
		},
	};
}

type Listener = (displays: readonly Display[]) => void;

/** Where the watch for display changes is. */
export type DisplayWatch =
	/** Nobody listens, and core has no handler. */
	| { at: "idle" }
	/** Core has the handler. `queued` is the task that will tell the listeners of a change, when there is one on its way. */
	| { at: "watching"; listeners: Set<Listener>; queued: (() => void) | null }
	/** Stopped before shutdown. Nobody can listen again. */
	| { at: "closed" };
export type DisplayWatchEvent =
	| { on: "attach" }
	| { on: "detach" }
	| { on: "queue"; task: () => void }
	| { on: "deliver"; task: () => void }
	| { on: "stop" };

/** Every legal step. Any other pair returns the same value: a task of an earlier watch delivers nothing. */
export function displayWatchStep(was: DisplayWatch, event: DisplayWatchEvent): DisplayWatch {
	if (was.at === "closed") return was;
	if (event.on === "stop") return { at: "closed" };
	if (was.at === "idle") return event.on === "attach" ? { at: "watching", listeners: new Set(), queued: null } : was;
	if (event.on === "detach") return { at: "idle" };
	if (event.on === "queue" && was.queued === null) return { at: "watching", listeners: was.listeners, queued: event.task };
	if (event.on === "deliver" && was.queued === event.task) return { at: "watching", listeners: was.listeners, queued: null };
	return was;
}

// Share a single native observer. A wake carries no borrowed payload or
// geometry. Read a new snapshot only on the JS loop while still subscribed.
export function displayObserver(
	setHandler: (wake: (() => void) | null) => number | undefined,
	snapshot: () => Display[],
) {
	let state: DisplayWatch = { at: "idle" };
	const wake = () => {
		// The FFI callback is reused across attachments. A stale JS task
		// must leave any newer attachment's pending task untouched.
		const dispatch = () => {
			const was = state;
			state = displayWatchStep(was, { on: "deliver", task: dispatch });
			if (state === was || was.at !== "watching") return;
			const recipients = [...was.listeners];
			const displays = snapshot();
			for (const listener of recipients) {
				if (was.listeners.has(listener)) listener(displays);
			}
		};
		const was = state;
		state = displayWatchStep(was, { on: "queue", task: dispatch });
		if (state !== was) microtask(dispatch);
	};
	return {
		subscribe(listener: Listener) {
			if (state.at === "closed") throw new DesktopError("closed");
			if (state.at === "idle") {
				check(setHandler(wake));
				state = displayWatchStep(state, { on: "attach" });
			}
			const listeners = (state as Extract<DisplayWatch, { at: "watching" }>).listeners;
			// Distinct subscriptions may use the same function.
			const entry: Listener = displays => listener(displays);
			listeners.add(entry);
			return () => {
				if (!listeners.has(entry)) return;
				if (listeners.size === 1) {
					check(setHandler(null));
					state = displayWatchStep(state, { on: "detach" });
				}
				listeners.delete(entry);
			};
		},
		stop() {
			const was = state;
			state = displayWatchStep(was, { on: "stop" });
			if (was.at !== "watching") return;
			setHandler(null);
			was.listeners.clear();
		},
	};
}
