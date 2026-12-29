import { existsSync } from "cottontail:fs";
import { isAbsolute } from "cottontail:path";
import { env, execPath, spawn, stderr, stdout } from "cottontail:process";
import { bundle } from "../sdks/main/proc/bundle.ts";
import { complete } from "./base.ts";
import EventEmitter from "./events.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

/** Before each message in the child's output. JSON has neither a NUL nor a line end. */
const MARK = new TextEncoder().encode("\0dominion:message ");

/** Only what JSON keeps as it is. */
function plain(value: any, above: unknown[] = []): any {
	if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0))) return value;
	const shape = typeof value === "object" && Object.getPrototypeOf(value);
	if (above.includes(value) || !(Array.isArray(value) || (value && (shape === null || Object.getPrototypeOf(shape) === null)))) unsupported("UtilityProcess.postMessage", "it can only send JSON data");
	for (const v of Array.isArray(value) ? value : Object.values(value)) plain(v, [...above, value]);
	return value;
}

/** An output is open while the child may write. "closing": the child is done, and some of what it wrote still waits for a listener. */
export type Flow = "open" | "closing" | "ended";
/** Every legal step. `left` is how much still waits. Any other pair changes nothing. */
export function flowAfter(flow: Flow, event: "end" | "drained", left: number): Flow {
	if (flow === "open" && event === "end") return left ? "closing" : "ended";
	if (flow === "closing" && event === "drained" && !left) return "ended";
	return flow;
}

/** What a child writes to stdout or stderr. It waits for the first listener for 'data', and 'end' comes after all of it. */
export class Output extends EventEmitter {
	#waiting: Uint8Array[] = [];
	#flow: Flow = "open";
	#step(event: "end" | "drained"): void {
		const was = this.#flow;
		this.#flow = flowAfter(was, event, this.#waiting.length);
		if (was !== "ended" && this.#flow === "ended") this.emit("end");
	}
	on(name: string | symbol, f: (...args: any[]) => void): this {
		super.on(name, f);
		// A listener from `once` takes one chunk. The rest waits for the next.
		if (name === "data") {
			while (this.#waiting.length && this.listenerCount("data")) this.emit("data", this.#waiting.shift());
			this.#step("drained");
		}
		if (name === "end" && this.#flow === "ended") setTimeout(f, 0);
		return this;
	}
	push(chunk: Uint8Array): void {
		if (this.#flow !== "open") return;
		if (this.listenerCount("data") && !this.#waiting.length) this.emit("data", chunk);
		else this.#waiting.push(chunk);
	}
	end(): void { this.#step("end"); }
}

/** Takes the messages out of a child's output. */
export function splitter(text: (bytes: Uint8Array) => void, message: (json: string) => void): { push(chunk: Uint8Array): void; end(): void } {
	let rest = new Uint8Array(0);
	return {
		push(chunk) {
			const all = new Uint8Array(rest.length + chunk.length);
			all.set(rest);
			all.set(chunk, rest.length);
			/** Where what isn't handed on yet begins. */
			let from = 0;
			for (let at = all.indexOf(0); at >= 0; at = all.indexOf(0, at)) {
				if (!MARK.subarray(0, all.length - at).every((b, i) => b === all[at + i])) { at++; continue; }
				if (at > from) text(all.slice(from, at));
				from = at;
				const end = all.indexOf(10, at);
				if (end < 0) { rest = all.slice(from); return; }
				message(new TextDecoder().decode(all.subarray(at + MARK.length, end)));
				from = at = end + 1;
			}
			if (from < all.length) text(all.slice(from));
			rest = new Uint8Array(0);
		},
		end() { if (rest.length) text(rest); rest = new Uint8Array(0); },
	};
}

const signals: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGABRT: 6, SIGKILL: 9, SIGSEGV: 11, SIGTERM: 15 };
/** What a child gets of the app's environment when the app passes none. Electron would pass on all of it. */
const basic = ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"];
type Mode = "pipe" | "ignore" | "inherit";

export class UtilityProcess extends EventEmitter {
	pid: number | undefined;
	stdout: Output | null = null;
	stderr: Output | null = null;
	#process: any;

	/** The child gets the variables in the option `env` and no others. */
	static fork(modulePath: string, args: string[] = [], o: Electron.ForkOptions = {}): UtilityProcess {
		const api = "utilityProcess.fork";
		if (typeof modulePath !== "string" || !isAbsolute(modulePath)) throw new TypeError("modulePath must be an absolute path");
		if (!Array.isArray(args) || args.some((a) => typeof a !== "string")) throw new TypeError("args must be an array of strings");
		if (o.execArgv?.length) unsupported(`${api}: the option 'execArgv'`);
		refuseOptions(api, o, ["session", "partition", "allowLoadingUnsignedLibraries", "disclaim", "respondToAuthRequestsFromMainProcess"]);
		if (!existsSync(modulePath)) throw new Error(`Cannot find module '${modulePath}'`);
		const stdio = typeof o.stdio === "string" ? ["ignore", o.stdio, o.stdio] : o.stdio ?? ["ignore", "inherit", "inherit"];
		if (stdio[0] !== "ignore") throw new Error("stdin value other than ignore is not supported.");
		if (stdio.length !== 3 || stdio.some((m) => !["pipe", "ignore", "inherit"].includes(m))) throw new TypeError("stdio must be pipe, ignore or inherit");
		return new UtilityProcess(modulePath, args, o, stdio as Mode[]);
	}

	constructor(modulePath: string, args: string[], o: Electron.ForkOptions, [, out, err]: Mode[]) {
		super();
		const own = o.env ?? Object.fromEntries(basic.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
		// The bundler puts it beside the app's main script. A built app only runs scripts from its own folder, Contents/Resources/app,
		// so the launcher ends a child whose module lies elsewhere with code 1.
		const app = bundle(), first = app ? `${app.resources}/app/main/utilityChild.js` : `${(import.meta as any).dirname}/utilityChild.mjs`;
		this.#process = spawn([execPath, "--dominion-child", first, modulePath, ...args], {
			cwd: o.cwd, env: { ...own } as Record<string, string>, stdin: "pipe", stdout: "pipe", stderr: err,
		});
		this.pid = this.#process.pid;
		if (out === "pipe") this.stdout = new Output();
		if (err === "pipe") this.stderr = new Output();
		// A listener that throws must not end the reading: the child would wait for ever with a full pipe.
		const heard = (run: () => void): void => { try { run(); } catch (error) { console.error(error); } };
		const split = splitter(
			(bytes) => { if (this.stdout) heard(() => this.stdout!.push(bytes)); else if (out === "inherit") stdout.write(bytes as Uint8Array<ArrayBuffer>); },
			(json) => heard(() => this.emit("message", JSON.parse(json))),
		);
		const ends = [drain(this.#process.stdout, split.push).then(() => { split.end(); this.stdout?.end(); })];
		if (this.stderr) ends.push(drain(this.#process.stderr, (b) => heard(() => this.stderr!.push(b))).then(() => this.stderr!.end()));
		setTimeout(() => this.emit("spawn"), 0);
		void this.#process.exited.then(async ({ code, signal }: { code: number | null; signal?: string | number | null }) => {
			await Promise.all(ends);
			this.pid = undefined;
			this.emit("exit", code ?? (typeof signal === "number" ? signal : signals[signal ?? ""] ?? 1));
		});
	}
	postMessage(message: any, transfer?: unknown[]): void {
		if (transfer?.length) unsupported("UtilityProcess.postMessage", "it can't send ports");
		const line = `${JSON.stringify(plain(message))}\n`;
		// Nobody reads what is sent to a child that has ended.
		if (this.pid !== undefined) this.#process.stdin.write(line).catch(() => {});
	}
	kill(): boolean {
		if (this.pid === undefined) return false;
		this.#process.kill("SIGTERM");
		return true;
	}
}
complete(UtilityProcess, "UtilityProcess", ["spawn", "exit", "message"], true);
export const utilityProcess = UtilityProcess;

async function drain(from: AsyncIterable<Uint8Array>, to: (bytes: Uint8Array) => void): Promise<void> {
	try { for await (const chunk of from) to(chunk); } catch (error) { stderr.write(`utilityProcess: ${String(error)}\n`); }
}
