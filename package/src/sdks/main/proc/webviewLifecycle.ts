// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attempt, type Core } from "./answers.ts";
import { microtask } from "./microtask.ts";

/** Native main-document transitions only. Sequence gaps indicate lost observations. */
export type WebviewLifecycleEvent = Readonly<{
	webviewId: number;
	sequence: number;
	navigationId: number;
	documentEpoch: number;
	phase: "started" | "redirected" | "committed" | "finished" | "failed" |
		"blocked" | "renderer-gone" | "cancelled" | "destroyed";
	url: string;
	code: number;
	reason: string;
}>;

export type WebviewLifecycleHandler = (event: WebviewLifecycleEvent) => void;

/** Latest native main-document observation. A provisional URL never replaces the last commit. */
export type WebviewLifecycleState = Readonly<{
	webviewId: number;
	sequence: number;
	navigationId: number;
	documentEpoch: number;
	loading: boolean;
	rendererGone: boolean;
	committedURL: string;
}>;

/** Whether core reports wakes to this observer. `feedStep` is the only place it changes. */
export type Feed =
	/** Nobody listens: core is not asked for wakes. */
	| { is: "idle" }
	/** `detach` stops the wakes. */
	| { is: "attached"; detach: () => void }
	| { is: "stopped" };
export type FeedEvent = { type: "attach"; detach: () => void } | { type: "detach" } | { type: "stop" };

/** Every legal step. Any other pair changes nothing: a stopped observer stays stopped. */
export function feedStep(was: Feed, event: FeedEvent): Feed {
	if (was.is === "stopped") return was;
	if (event.type === "stop") return { is: "stopped" };
	if (event.type === "attach") return was.is === "idle" ? { is: "attached", detach: event.detach } : was;
	return was.is === "attached" ? { is: "idle" } : was;
}

// Never use the webview message bridge or event emitter for this stream.
// They can carry page-provided data. A native wake only identifies a queue.
/** `attach` makes core report wakes to the function it gets, and answers how to stop them. */
export function webviewLifecycleObserver(core: Core, attach: (wake: (id: number) => void) => (() => void) | undefined) {
	const listeners = new Set<WebviewLifecycleHandler>();
	const pending = new Set<number>();
	let feed = { is: "idle" } as Feed;

	function getState(id: number): WebviewLifecycleState | null {
		if (feed.is !== "attached" || !Number.isInteger(id) || id <= 0 || id > 0xffffffff) return null;
		const read = attempt(() => core.call<WebviewLifecycleState>("electrobunGetWebviewLifecycleState", { id }));
		if (read.status !== "ok") return null;
		const { value } = read;
		if (value?.webviewId !== id ||
			!Number.isSafeInteger(value.sequence) || value.sequence <= 0 ||
			!Number.isSafeInteger(value.documentEpoch) || value.documentEpoch < 0 ||
			!Number.isSafeInteger(value.navigationId) || value.navigationId < 0 ||
			value.loading !== (value.navigationId !== 0) ||
			typeof value.rendererGone !== "boolean" || (value.rendererGone && value.loading) ||
			typeof value.committedURL !== "string") return null;
		return Object.freeze(value);
	}

	function schedule(id: number) {
		if (!listeners.size || pending.has(id)) return;
		pending.add(id);
		microtask(() => {
			if (!pending.delete(id) || feed.is !== "attached") return;
			drain(feed, id);
		});
	}

	/** `active` is the attachment the wake came for. After a detach, even with a new attachment, it is no longer `feed`. */
	function drain(active: Feed, id: number) {
		for (let i = 0; i < 32 && feed === active; i++) {
			const next = attempt(() => core.call<WebviewLifecycleEvent>("electrobunReadWebviewLifecycleEvent", { id }));
			if (next.status !== "ok") return; // empty, destroyed or shutting down
			const event = Object.freeze(next.value);
			if (event.webviewId !== id) continue;
			for (const listener of [...listeners]) {
				if (listeners.has(listener)) listener(event);
			}
		}
		// One full per-view queue per turn. A continuously navigating view
		// must not starve other views while the native producer refills it.
		if (feed === active) setTimeout(() => {
			if (feed === active) schedule(id);
		}, 0);
	}

	function leave(event: "detach" | "stop") {
		const previous = feed;
		feed = feedStep(previous, { type: event });
		pending.clear();
		if (previous.is === "attached") previous.detach();
	}

	return {
		schedule,
		getState,
		subscribe(handler: WebviewLifecycleHandler) {
			if (feed.is === "stopped") return null;
			if (typeof handler !== "function") throw new TypeError("Expected a lifecycle handler");
			// A synchronous wake during attachment must see this registration.
			const listener: WebviewLifecycleHandler = event => handler(event);
			listeners.add(listener);
			if (feed.is === "idle") {
				try {
					const detach = attach(schedule);
					if (detach) feed = feedStep(feed, { type: "attach", detach });
				} finally {
					if (feed.is !== "attached") listeners.delete(listener);
				}
				if (feed.is !== "attached") return null;
			}
			return () => {
				if (listeners.delete(listener) && !listeners.size) leave("detach");
			};
		},
		stop() {
			listeners.clear();
			leave("stop");
		},
	};
}
