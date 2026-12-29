import { resourcesDir } from "./bundle.ts";
import { bytes, call } from "./core.ts";

export type SidecarExit = { kind: "exited" | "signal" | "unknown"; code: number };

/** The first byte of a transfer: 0 done, 1 try later, 2 closed. */
const PENDING = 1;
const CLOSED = 2;

export const sidecarNative = {
	start: (name: string, options: object): number => call("electrobunSidecarStart", { ...options, name, resourcesDir: resourcesDir() }).id,
	/** The data, null when there is none yet, or "closed" at the end. */
	read(id: number, output: 1 | 2, max: number): Uint8Array | null | "closed" {
		const answer = bytes("electrobunSidecarRead", { id, output, max });
		if (answer[0] === PENDING) return null;
		return answer[0] === CLOSED ? "closed" : answer.subarray(1);
	},
	/** How many bytes were taken, or null when the pipe is full. */
	write(id: number, data: Uint8Array): number | null | "closed" {
		const answer = bytes("electrobunSidecarWrite", { id }, data);
		if (answer[0] === PENDING) return null;
		return answer[0] === CLOSED ? "closed" : new DataView(answer.buffer, answer.byteOffset).getUint32(1, true);
	},
	/** Whether the stream (0 input, 1 stdout, 2 stderr) can move data or has closed. Throws would_block when it can't yet. */
	ready: (id: number, stream: 0 | 1 | 2, timeoutMs = 0) => void call("electrobunSidecarReady", { id, stream, timeoutMs }),
	closeInput: (id: number) => void call("electrobunSidecarCloseInput", { id }),
	wait: (id: number, timeoutMs: number) => call<SidecarExit>("electrobunSidecarWait", { id, timeoutMs }),
	cancel: (id: number) => void call("electrobunSidecarCancel", { id }),
	release: (id: number) => void call("electrobunSidecarRelease", { id }),
};
