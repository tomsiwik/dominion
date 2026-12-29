// A core for the tests of one wrapper. It records every call.
import type { Core } from "../proc/answers.ts";
import { CoreError, type Status } from "../proc/core.ts";
import { statuses } from "../proc/coreStatus.ts";

export type Answer = "ok" | Status;
export const refuse = (error: Status): never => { throw new CoreError({ error, message: error }); };

/** `answer` returns the value of a call. It throws, or returns the name of a failure, to refuse. */
export function fakeCore(answer: (name: string, args: any, data?: Uint8Array) => unknown = () => null) {
	const calls: [string, any][] = [];
	const run = (name: string, args: object = {}, data?: Uint8Array) => {
		calls.push([name, args]);
		const value = answer(name, args, data);
		return statuses.indexOf(value as Status) > 0 ? refuse(value as Status) : value;
	};
	const core: Core = {
		call: (name, args) => run(name, args) as any,
		status(name, args) {
			try { run(name, args); return "ok"; }
			catch (error) { return (error as CoreError).status; }
		},
		bytes: (name, args, data) => run(name, args, data) as Uint8Array,
	};
	return { core, calls };
}

/** After every microtask that is waiting now. */
export const turn = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));
