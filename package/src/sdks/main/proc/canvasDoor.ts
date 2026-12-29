// `__dominion.gfx` for the main process, which the classes in ui-core/canvas draw with. In a window ui-core/gfx puts it there itself. Here every call
// goes through core as text and bytes. Import this before anything from ui-core/canvas.
import type { Gfx } from "../../../ui-core/canvas/native.ts";
import { Call } from "../../../ui-core/canvas/gpuops.ts";
import { bytes, on } from "./core.ts";

const waiting = new Map<number, (...result: any[]) => void>();
let lastWait = 0;
const nothing = new Uint8Array(0);

on("canvasDone", ({ id, result }) => {
	const done = waiting.get(id);
	waiting.delete(id);
	done?.(...result);
});

function run(name: string, args: unknown[]): any {
	let data = nothing;
	const waits: number[] = [];
	const list = args.map((a) => {
		if (typeof a === "number" && !Number.isFinite(a)) return { $number: String(a) };
		if (typeof a === "function") {
			waiting.set(++lastWait, a as () => void);
			waits.push(lastWait);
			return { $done: lastWait };
		}
		if (a instanceof ArrayBuffer) data = new Uint8Array(a);
		else if (ArrayBuffer.isView(a)) data = new Uint8Array(a.buffer as ArrayBuffer, a.byteOffset, a.byteLength);
		else return a;
		return { $data: Object.prototype.toString.call(a).slice(8, -1) };
	});
	try {
		const answer = bytes("canvasRun", { name, args: list }, data);
		if (answer[0] === 1) return answer.slice(1).buffer;
		const text = new TextDecoder().decode(answer.subarray(1));
		if (answer[0] === 2) throw new Error(text);
		return JSON.parse(text);
	} catch (error) {
		for (const id of waits) waiting.delete(id);
		throw error;
	}
}

/** Only what WebGPU and images need. Core refuses other names. */
const gfx: Partial<Gfx> = {
	create: (w, h) => run("create", [w, h]),
	resize: (canvas, w, h) => run("resize", [canvas, w, h]),
	free: (canvas) => run("free", [canvas]),
	decode: (data, done) => run("decode", [data, done]),
	gpu(op, ...args) {
		if (op === Call.MAPPED) return run("readMapped", args);
		// The stream's array is larger than what was written to it.
		if (op === Call.SUBMIT) return run("gpu", [op, args[0].subarray(0, args[1]), args[1]]);
		return run("gpu", [op, ...args]);
	},
	unmapped: (buffer, offset, data) => run("writeMapped", [buffer, offset, data]),
};

const host = ((globalThis as any).__dominion ??= {});
host.gfx ??= gfx;
