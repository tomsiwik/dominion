// ipcMain, and what the pages of the electron module send. From packages/electron/src/main/ipc.ts.
import { complete } from "./base.ts";
import { decode, encode, type Wire } from "./clone.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { WebFrameMain } from "./webFrameMain.ts";

type Handler = (event: any, ...args: any[]) => unknown;

export class IpcMain extends EventEmitter {
	handlers = new Map<string, Handler>();
	constructor() {
		super();
		// A channel named "error" must not throw for want of a listener.
		super.on("error", () => {});
	}
	handle(channel: string, listener: Handler): void {
		if (this.handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
		if (typeof listener !== "function") throw new TypeError(`Expected handler to be a function, but found type '${typeof listener}'`);
		this.handlers.set(channel, listener);
	}
	handleOnce(channel: string, listener: Handler): void {
		this.handle(channel, (e, ...args) => {
			this.removeHandler(channel);
			return listener(e, ...args);
		});
	}
	removeHandler(channel: string): void { this.handlers.delete(channel); }
}
export const ipcMain = complete(new IpcMain(), "IpcMain", [], false, "ipcMain");

const text = (error: any): string => {
	try { return typeof error === "object" && error ? String(error.toString()) : String(error); } catch { return "Error"; }
};

/** A call from a preload script's ipcRenderer. `id` is 0 for a message; else `reply` gets the answer, or the failure as text. */
export function receiveIpc(sender: any, channel: string, id: number, wire: Wire, url: string, reply: (answer: Wire | string) => void): void {
	let args: unknown[];
	try {
		args = decode(wire);
	} catch (error) {
		// The page waits for an answer to a call, whatever it sent.
		if (id) reply(text(error));
		throw error;
	}
	const base = { type: "frame", sender, senderFrame: new WebFrameMain(sender, url), frameId: 1, processId: sender.id };
	if (!id) {
		const e = event({ ...base, ports: [], reply: (to: string, ...rest: unknown[]) => sender.send(to, ...rest) });
		sender.emit("ipc-message", e, channel, ...args);
		sender.ipc.emit(channel, e, ...args);
		ipcMain.emit(channel, e, ...args);
		return;
	}
	const fail = (error: unknown) => {
		console.error(`Error occurred in handler for '${channel}':`, error);
		reply(text(error));
	};
	const target = [sender.ipc as IpcMain, ipcMain].find((ipc) => ipc.handlers.has(channel));
	if (!target) return fail(new Error(`No handler registered for '${channel}'`));
	// The executor turns a synchronous throw into a rejection. A result that can't be cloned fails like one.
	new Promise((resolve) => resolve(target.handlers.get(channel)!(event(base), ...args))).then((value) => reply(encode(value))).catch(fail);
}
