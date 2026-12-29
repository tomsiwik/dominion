// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
// What core answers, for the wrappers in this folder. Tests give them a core of their own.
import { CoreError, type Status } from "./core.ts";
import { statuses } from "./coreStatus.ts";

export type Core = Pick<typeof import("./core.ts"), "call" | "status" | "bytes">;
export type Failed = { status: Status };

export function attempt<T>(run: () => T): { status: "ok"; value: T } | Failed {
	try {
		return { status: "ok", value: run() };
	} catch (error) {
		return { status: error instanceof CoreError ? error.status : "failed" };
	}
}

/** The first byte of a bytes answer is its status, and the rest is the value. */
export function attemptBytes(run: () => Uint8Array): { status: "ok"; value: Uint8Array } | Failed {
	const answer = attempt(run);
	if (answer.status !== "ok") return answer;
	const status = statuses[answer.value[0] ?? -1] ?? "failed";
	return status === "ok" ? { status, value: answer.value.slice(1) } : { status };
}
