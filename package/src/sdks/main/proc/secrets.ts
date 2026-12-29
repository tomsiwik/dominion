// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import type { Core } from "./answers.ts";
import { cleanText, utf8 } from "./filePaths.ts";

/** Status for the desktop secret service. No native error text is exposed. */
export type SecretStatus = "ok" | "unavailable" | "denied" | "cancelled" | "failed" |
	"invalid_argument" | "would_block" | "not_found" | "locked";

export type SecretResult =
	| { status: "ok"; value: Uint8Array }
	| { status: Exclude<SecretStatus, "ok"> };

const GET = 1, SET = 2, DELETE = 3, ADD = 4;
const MAX_KEY = 256, MAX_VALUE = 2048;

// This service extends the common status space. Do not interpret unknown
// results (including errors from unrelated services) as success.
function failure(op: number, code: number | undefined): Exclude<SecretStatus, "ok"> {
	switch (code) {
		case 1: return "unavailable";
		case 2: return "denied";
		case 3: return "cancelled";
		case 5: return "invalid_argument";
		case 8: return "would_block";
		case 10: return op === SET || op === ADD ? "failed" : "not_found";
		case 11: return "locked";
		default: return "failed";
	}
}

export function createSecrets(core: Pick<Core, "bytes">) {
	function run(op: typeof GET, key: string): SecretResult;
	function run(op: typeof SET, key: string, input: Uint8Array): SecretStatus;
	function run(op: typeof DELETE, key: string): SecretStatus;
	function run(op: typeof ADD, key: string, input: Uint8Array): SecretStatus | "exists";
	function run(op: number, key: string, input?: Uint8Array): SecretResult | SecretStatus | "exists" {
		const writes = op === SET || op === ADD;
		const error = (status: Exclude<SecretStatus, "ok">) => op === GET ? { status } : status;
		let data: Uint8Array | undefined;
		let answer: Uint8Array | undefined;
		try {
			if (!cleanText(key) || !key.length || key.length > MAX_KEY || utf8(key) > MAX_KEY) return error("invalid_argument");
			if (writes && (!(input instanceof Uint8Array) ||
				!input.length || input.length > MAX_VALUE)) return error("invalid_argument");
			// Never retain references to the caller's memory.
			if (writes) data = new Uint8Array(input!);
			answer = core.bytes("electrobunSecret", { op, key }, data);
			if (op === ADD && answer[0] === 12) return "exists";
			if (answer[0] !== 0) return error(failure(op, answer[0]));
			const count = answer.length - 1;
			if (op !== GET) return count === 0 ? "ok" : "failed";
			if (!count || count > MAX_VALUE) return error("failed");
			return { status: "ok", value: answer.slice(1) };
		} catch {
			return error("failed");
		} finally {
			data?.fill(0);
			answer?.fill(0);
		}
	}

	return Object.freeze({
		/**
		 * Read a binary value synchronously.
		 * The returned bytes are caller-owned. Wipe them with value.fill(0) after use.
		 */
		get: (key: string): SecretResult => run(GET, key),
		/**
		 * Store 1–2048 bytes under a 1–256 byte UTF-8 key.
		 * The caller retains ownership and should wipe the input after use.
		 */
		set: (key: string, value: Uint8Array): SecretStatus => run(SET, key, value),
		/** Not in Electrobun: like set, but a value that is already there stays, and the answer is "exists". */
		add: (key: string, value: Uint8Array): SecretStatus | "exists" => run(ADD, key, value),
		/** Delete a value in this packaged app and channel. */
		delete: (key: string): SecretStatus => run(DELETE, key),
	});
}
