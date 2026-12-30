import { expect, test } from "vitest";
import { MessageChannelMain, MessagePortMain } from "../messageChannel.ts";

function message(port: MessagePortMain) {
	return new Promise<{ data: any; ports: MessagePortMain[] }>((resolve) => port.once("message", resolve));
}
function closed(port: MessagePortMain) {
	return new Promise<void>((resolve) => port.once("close", resolve));
}

test("postMessage takes a snapshot before returning, even for JSON data", async () => {
	const { port1, port2 } = new MessageChannelMain();
	const sent = { names: ["one"] };
	port1.postMessage(sent);
	sent.names.push("two");
	const received = message(port2);
	port2.start();
	const { data } = await received;
	expect(data).toEqual({ names: ["one"] });
	data.names.push("three");
	expect(sent.names).toEqual(["one", "two"]);
});

test("queued messages arrive in order after start, then the receiving port closes", async () => {
	const { port1, port2 } = new MessageChannelMain();
	const seen: unknown[] = [];
	port2.on("message", ({ data }) => seen.push(data));
	const end = closed(port2);
	const ownEnd = closed(port1);
	port1.postMessage({ a: [undefined, new Date(5)], map: new Map([[1, 2]]) });
	port1.postMessage("two");
	port1.close();
	port1.close();
	port1.postMessage("late");
	await ownEnd;
	expect(seen).toEqual([]);
	port2.start();
	port2.start();
	await end;
	expect(seen).toEqual([{ a: [undefined, new Date(5)], map: new Map([[1, 2]]) }, "two"]);
	expect(() => new MessageChannelMain().port1.postMessage(() => {})).toThrow("could not be cloned");
	expect(() => new MessagePortMain()).toThrow(TypeError);
});

test("a transferred port must be started by its new owner and keeps queued messages", async () => {
	const a = new MessageChannelMain(), b = new MessageChannelMain();
	b.port2.start();
	const arrived = message(a.port2);
	a.port2.start();
	a.port1.postMessage("take", [b.port2]);
	b.port1.postMessage("one");
	const end = closed(b.port1);
	b.port1.close();
	const { ports: [port] } = await arrived;
	const seen: string[] = [];
	port.on("message", ({ data }) => seen.push(data));
	await end;
	expect(seen).toEqual([]);
	const done = closed(port);
	port.start();
	await done;
	expect(seen).toEqual(["one"]);
	expect(() => a.port1.postMessage("take", [port])).toThrow("closed or was transferred");
});

test("a port sent to a closed receiver or dropped unread closes its peer", async () => {
	for (const alreadyClosed of [true, false]) {
		const outer = new MessageChannelMain(), inner = new MessageChannelMain();
		const done = closed(inner.port1);
		inner.port1.start();
		if (alreadyClosed) outer.port2.close();
		outer.port1.postMessage("take", [inner.port2]);
		if (!alreadyClosed) outer.port2.close();
		await done;
	}
});

test("a port can be transferred once and can reply to its peer", async () => {
	const outer = new MessageChannelMain(), inner = new MessageChannelMain();
	inner.port1.postMessage("before");
	const arrived = message(outer.port2);
	outer.port2.start();
	outer.port1.postMessage("take", [inner.port2]);
	const { data, ports } = await arrived;
	expect(data).toBe("take");
	expect(ports).toHaveLength(1);
	const received = message(ports[0]);
	ports[0].start();
	expect((await received).data).toBe("before");
	const reply = message(inner.port1);
	inner.port1.start();
	ports[0].postMessage("back");
	expect((await reply).data).toBe("back");
	expect(() => outer.port1.postMessage("x", [inner.port2])).toThrow("can't be transferred");
	expect(() => outer.port1.postMessage("x", [outer.port1])).toThrow("source port");
	expect(() => outer.port1.postMessage("x", [{} as any])).toThrow(TypeError);
});

test("views into Wasm memory survive growth at the sender and still share bytes at the receiver", async () => {
	const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
	const bytes = new Uint8Array(memory.buffer, 5, 3);
	bytes.set([1, 2, 3]);
	const { port1, port2 } = new MessageChannelMain();
	const arrived = message(port2);
	port1.postMessage({ bytes, view: new DataView(memory.buffer, 6, 2) });
	memory.grow(1);
	new Uint8Array(memory.buffer).fill(0);
	port2.start();
	const { data } = await arrived;
	expect([...data.bytes]).toEqual([1, 2, 3]);
	data.view.setUint8(0, 9);
	expect([...data.bytes]).toEqual([1, 9, 3]);
	expect(new Uint8Array(memory.buffer)[6]).toBe(0);
});
