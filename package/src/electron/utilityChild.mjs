// The first script of a program that utilityProcess.fork starts. It gives the app's module `process.parentPort` and runs it.
// It is JavaScript, because a child is started without the app's compiled files.
import { args, cwd, env, execPath, exit, pid, stdin, stdout } from "cottontail:process";

const [module, ...rest] = args;
const listeners = [];
const waiting = [];

/** Only what JSON keeps as it is. See plain() in utilityProcess.ts. */
function plain(value, above = []) {
	if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0))) return value;
	const shape = typeof value === "object" && Object.getPrototypeOf(value);
	if (above.includes(value) || !(Array.isArray(value) || (value && (shape === null || Object.getPrototypeOf(shape) === null)))) {
		throw Object.assign(new Error("parentPort.postMessage isn't supported by Dominion: it can only send JSON data"), { code: "ERR_DOMINION_NOT_IMPLEMENTED" });
	}
	for (const v of Array.isArray(value) ? value : Object.values(value)) plain(v, [...above, value]);
	return value;
}
function give() {
	while (listeners.length && waiting.length) {
		const data = waiting.shift();
		for (const f of [...listeners]) f({ data, ports: [] });
	}
}
const parentPort = {
	on(name, f) {
		if (name !== "message") throw new Error(`parentPort has no event '${name}'`);
		listeners.push(f);
		setTimeout(give, 0);
		return this;
	},
	once(name, f) {
		const first = (e) => { this.off(name, first); f(e); };
		return this.on(name, first);
	},
	off(_name, f) {
		const i = listeners.indexOf(f);
		if (i >= 0) listeners.splice(i, 1);
		return this;
	},
	postMessage(message, transfer) {
		if (transfer?.length) throw Object.assign(new Error("parentPort.postMessage isn't supported by Dominion: it can't send ports"), { code: "ERR_DOMINION_NOT_IMPLEMENTED" });
		stdout.write(`\0dominion:message ${JSON.stringify(plain(message))}\n`);
	},
};
parentPort.addListener = parentPort.on;
parentPort.removeListener = parentPort.off;

globalThis.process = Object.assign(globalThis.process ?? { env, execPath, pid, exit, cwd }, { argv: [execPath, module, ...rest], parentPort });

(async () => {
	for await (const line of stdin.lines()) {
		waiting.push(JSON.parse(line));
		give();
	}
	// The app has ended.
	exit(0);
})();
await import(module);
