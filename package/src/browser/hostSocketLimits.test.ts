// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { expect, test as add } from "../sdks/main/__tests__/expect.ts";
import { HOST_SOCKET_BACKPRESSURE_LIMIT, HOST_SOCKET_PAYLOAD_LIMIT } from "./hostSocketLimits.ts";
import { hostLinkStep, type HostLink, type HostLinkEvent } from "./hostLink.ts";

const previousWindow = globalThis.window;
const previousWebSocket = globalThis.WebSocket;
const fallback: string[] = [];
class TestSocket {
	static CONNECTING = 0;
	static OPEN = 1;
	static CLOSED = 3;
	static instances: TestSocket[] = [];
	readyState = TestSocket.OPEN;
	bufferedAmount = 0;
	sent: string[] = [];
	listeners = new Map<string, ((event: unknown) => void)[]>();
	constructor(public url: string, public protocol: string) { TestSocket.instances.push(this); }
	addEventListener(name: string, listener: (event: unknown) => void) {
		this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
	}
	emit(name: string) { for (const listener of this.listeners.get(name) ?? []) listener({}); }
	send(value: string) { this.sent.push(value); }
	close() { this.readyState = TestSocket.CLOSED; this.emit("close"); }
}

globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
globalThis.window = {
	__electrobunWebviewId: 2,
	__electrobunHostSocketPort: 54321,
	__electrobun: {},
} as unknown as Window & typeof globalThis;
const { Electroview } = await import("./index.ts");

const testWindow = globalThis.window;
globalThis.window = previousWindow;
globalThis.WebSocket = previousWebSocket;

/** Only these tests see the window and the socket. */
const test = (name: string, run: () => unknown) => add(name, async () => {
	globalThis.window = testWindow;
	globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
	TestSocket.instances.length = 0;
	fallback.length = 0;
	window.__electrobunHostSocketPort = 54321;
	window.__electrobunPendingHostMessages = [];
	window.__electrobunHostSocketToken = "a".repeat(64);
	window.__electrobunPlaintextHostSocket = true;
	window.__electrobunHostBridge = { postMessage(message) { fallback.push(message); } };
	try { await run(); }
	finally { globalThis.window = previousWindow; globalThis.WebSocket = previousWebSocket; }
});

function view() {
	const result = new Electroview({ rpc: { setTransport() {} } as any });
	TestSocket.instances.at(-1)?.emit("open");
	return result;
}

test("socket credentials use the subprotocol, never the URL; missing credentials use native IPC", async () => {
	view();
	const socket = TestSocket.instances[0]!;
	expect(socket.protocol).toBe(`electrobun-rpc.${window.__electrobunHostSocketToken}`);
	expect(socket.url).not.toContain(window.__electrobunHostSocketToken!);
	delete window.__electrobunHostSocketToken;
	await view().sendMessageToHost("legacy core");
	expect(TestSocket.instances).toHaveLength(1);
	expect(fallback).toEqual(["legacy core"]);
});

test("native-only RPC drains startup messages and sends through IPC without constructing a socket", async () => {
	window.__electrobunHostSocketPort = 0;
	const received: unknown[] = [];
	window.__electrobunPendingHostMessages = [{ type: "message", payload: "before init" }];
	const client = new Electroview({ rpc: {
		setTransport(transport: any) { transport.registerHandler((message: unknown) => received.push(message)); },
	} as any });
	expect(received).toEqual([{ type: "message", payload: "before init" }]);
	expect(window.__electrobunPendingHostMessages).toEqual([]);
	const payloads = ["first", "\u4e16\u754c\ud83d\udc07".repeat(256 * 1024), "last"];
	await Promise.all(payloads.map(payload => client.sendMessageToHost(payload)));
	expect(fallback).toEqual(payloads);
	expect(TestSocket.instances).toHaveLength(0);
	expect(client.hostLink).toBe("none");
	expect(client.hostSocketSendQueue).toEqual([]);
	window.__electrobun!.receiveMessageFromHost?.({ type: "response", id: 1, payload: { error: "intentional" } });
	expect(received).toHaveLength(2);
});

test("messages exceeding the wire or buffered-byte budget fall back exactly once", async () => {
	const client = view();
	const socket = TestSocket.instances[0]!;
	socket.bufferedAmount = HOST_SOCKET_BACKPRESSURE_LIMIT;
	await client.sendMessageToHost("backpressured");
	expect(fallback).toEqual(["backpressured"]);
	expect(socket.sent).toEqual([]);
	socket.bufferedAmount = 0;
	const oversized = "x".repeat(HOST_SOCKET_PAYLOAD_LIMIT + 1);
	await client.sendMessageToHost(oversized);
	expect(fallback).toEqual(["backpressured", oversized]);
	await client.sendMessageToHost("normal");
	expect(socket.sent).toEqual(["normal"]);
});

test("encrypted envelope overhead counts toward the wire limit", async () => {
	window.__electrobunPlaintextHostSocket = false;
	window.__electrobun_encrypt = async () => ({ encryptedData: "x".repeat(HOST_SOCKET_PAYLOAD_LIMIT), iv: "iv", tag: "tag" });
	await view().sendMessageToHost("small plaintext");
	expect(TestSocket.instances[0]!.sent).toEqual([]);
	expect(fallback).toEqual(["small plaintext"]);
});

test("closing during encryption preserves the original message through native IPC", async () => {
	window.__electrobunPlaintextHostSocket = false;
	let finish!: (value: Awaited<ReturnType<Window["__electrobun_encrypt"]>>) => void;
	window.__electrobun_encrypt = () => new Promise(resolve => { finish = resolve; });
	const client = view();
	const delivered = client.sendMessageToHost("pending encryption");
	TestSocket.instances[0]!.close();
	finish({ encryptedData: "encrypted", iv: "iv", tag: "tag" });
	await delivered;
	expect(TestSocket.instances[0]!.sent).toEqual([]);
	expect(fallback).toEqual(["pending encryption"]);
});

test("messages keep their order when the socket closes while one is being encrypted", async () => {
	window.__electrobunPlaintextHostSocket = false;
	let finish!: (value: Awaited<ReturnType<Window["__electrobun_encrypt"]>>) => void;
	window.__electrobun_encrypt = () => new Promise(resolve => { finish = resolve; });
	const client = view();
	const delivered = [client.sendMessageToHost("first"), client.sendMessageToHost("second"), client.sendMessageToHost("third")];
	TestSocket.instances[0]!.close();
	const late = client.sendMessageToHost("after the close");
	finish({ encryptedData: "encrypted", iv: "iv", tag: "tag" });
	await Promise.all([...delivered, late]);
	expect(TestSocket.instances[0]!.sent).toEqual([]);
	expect(fallback).toEqual(["first", "second", "third", "after the close"]);
});

test("after a socket error nothing waits behind: every message goes through native IPC in order", async () => {
	window.__electrobunPlaintextHostSocket = false;
	let finish!: (value: Awaited<ReturnType<Window["__electrobun_encrypt"]>>) => void;
	window.__electrobun_encrypt = () => new Promise(resolve => { finish = resolve; });
	const client = view();
	const first = client.sendMessageToHost("first"), second = client.sendMessageToHost("second");
	TestSocket.instances[0]!.emit("error");
	const third = client.sendMessageToHost("third");
	finish({ encryptedData: "encrypted", iv: "iv", tag: "tag" });
	await Promise.race([Promise.all([first, second, third]), new Promise(resolve => setTimeout(resolve, 50))]);
	expect(fallback).toEqual(["first", "second", "third"]);
});

test("messages sent while the socket opens wait for it, then leave in order", async () => {
	const client = new Electroview({ rpc: { setTransport() {} } as any });
	const socket = TestSocket.instances[0]!;
	socket.readyState = TestSocket.CONNECTING;
	const sent = [client.sendMessageToHost("one"), client.sendMessageToHost("two")];
	await new Promise(resolve => setTimeout(resolve, 5));
	expect([socket.sent, fallback]).toEqual([[], []]);
	socket.readyState = TestSocket.OPEN;
	socket.emit("open");
	await Promise.all(sent);
	expect([socket.sent, fallback]).toEqual([["one", "two"], []]);
});

add("the socket to the host goes from one named state to the next, and nowhere else", () => {
	const states: HostLink[] = ["none", "connecting", "open", "faulted", "closed"];
	const events: HostLinkEvent[] = ["connect", "open", "message", "error", "close"];
	const legal: string[] = [];
	for (const was of states) for (const event of events) {
		const next = hostLinkStep(was, event);
		if (next !== was) legal.push(`${was} ${event} -> ${next}`);
	}
	expect(legal).toEqual([
		"none connect -> connecting",
		"connecting open -> open",
		"connecting message -> open",
		"connecting error -> faulted",
		"connecting close -> closed",
		"open error -> faulted",
		"open close -> closed",
		"faulted open -> open",
		"faulted message -> open",
		"faulted close -> closed",
		"closed connect -> connecting",
	]);
});
