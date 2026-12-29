// Every proc/*.ts file reaches the system through this one, and only this one imports `dominion:core`.
import * as door from "dominion:core";

export type Status =
	| "unavailable" | "denied" | "cancelled" | "failed" | "invalid_argument"
	| "invalid_handle" | "buffer_too_small" | "would_block" | "closed";

export type Failure = { error: Status; message: string };
export type CoreEvent = { type: string; [key: string]: any };

export class CoreError extends Error {
	status: Status;
	constructor(failure: Failure) {
		super(failure.message);
		this.name = "CoreError";
		this.status = failure.error;
	}
}

export function isFailure(answer: unknown): answer is Failure {
	return typeof answer === "object" && answer !== null && typeof (answer as Failure).error === "string" && typeof (answer as Failure).message === "string";
}

/** Calls a core function. Throws CoreError when core answers with a failure. */
export function call<T = any>(name: string, args: object = {}): T {
	const answer = door.call(name, args);
	if (isFailure(answer)) throw new CoreError(answer);
	return answer as T;
}

/** Calls a core function for its status: "ok", or the name of the failure. */
export function status(name: string, args: object = {}): "ok" | Status {
	const answer = door.call(name, args);
	return isFailure(answer) ? answer.error : "ok";
}

/** Calls a core function whose answer is raw bytes. Throws CoreError when it has none. */
export function bytes(name: string, args: object = {}, data?: Uint8Array): Uint8Array {
	const answer = door.bytes(name, args, data);
	if (answer.length === 0) {
		const message = lastError();
		if (message) throw new CoreError({ error: "failed", message });
	}
	return answer;
}

export function lastError(): string {
	return door.call("electrobun_core_last_error", {});
}

const handlers = new Map<string, Set<(event: CoreEvent) => void>>();

/** Handles system events of one type, in the order they happened. Returns a function that stops. */
export function on(type: string, handler: (event: CoreEvent) => void): () => void {
	let set = handlers.get(type);
	if (!set) handlers.set(type, (set = new Set()));
	set.add(handler);
	return () => void set.delete(handler);
}

door.onEvent((event) => {
	for (const handler of [...(handlers.get(event.type) ?? [])]) {
		try {
			handler(event);
		} catch (error) {
			// One bad handler must not stop the others, or the events after it.
			console.error(error);
		}
	}
});
