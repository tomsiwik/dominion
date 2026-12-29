// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { describe, expect, test } from "../__tests__/expect.ts";
import { BrowserView } from "./BrowserView.ts";

type TestPacket = {
	type: "message" | "response";
	id: string;
};

type QueuedTestPacket = {
	message: string;
	markSent: () => void;
};

function createQueueOnlyBrowserView(sentIds: string[]) {
	const view = Object.create(BrowserView.prototype) as BrowserView;
	view.life = "live";
	view.hostMessageSendQueue = [];
	view.flushingHostMessageSendQueue = false;
	Object.assign(view, { hostMessageQueuedBytes: 0, hostMessageEnqueued: 0, hostMessageDrained: 0, hostMessagePeakQueuedBytes: 0, hostMessagePeakQueuedCount: 0 });
	Object.defineProperty(view, "ptr", { value: 1 });
	Object.defineProperty(view, "sendQueuedHostMessageBatch", {
		configurable: true,
		value(queuedMessages: QueuedTestPacket[]) {
			for (const queuedMessage of queuedMessages) {
				sentIds.push(JSON.parse(queuedMessage.message).id);
				queuedMessage.markSent();
			}
		},
	});
	return view;
}

describe("BrowserView host delivery backlog", () => {
	test("drains a compilation-sized burst in order", async () => {
		const sentIds: string[] = [];
		const view = createQueueOnlyBrowserView(sentIds);
		const deliveries: Promise<void>[] = [];
		for (let i = 0; i < 10000; i++) {
			deliveries.push(view.queueHostMessageToWebview({ type: "message", id: String(i), payload: "output" }));
		}
		expect(view.getHostMessageQueueStats().queuedMessages).toBe(10000);
		expect(view.getHostMessageQueueStats().queuedBytes > 0).toBe(true);
		await Promise.all(deliveries);
		expect(sentIds).toEqual(Array.from({ length: 10000 }, (_, i) => String(i)));
		expect(view.getHostMessageQueueStats()).toMatchObject({ queuedMessages: 0, queuedBytes: 0, oldestMessageAgeMs: 0, enqueuedMessages: 10000, drainedMessages: 10000 });
	});

	test("bounds batch bytes and makes progress for an oversized packet", async () => {
		const view = createQueueOnlyBrowserView([]);
		const batchSizes: number[] = [];
		Object.defineProperty(view, "sendQueuedHostMessageBatch", { configurable: true, value(batch: QueuedTestPacket[]) {
			batchSizes.push(batch.length);
			for (const entry of batch) entry.markSent();
		} });
		await Promise.all(Array.from({ length: 3 }, () => view.queueHostMessageToWebview({ payload: "x".repeat(600 * 1024) })));
		expect(batchSizes).toEqual([1, 1, 1]);
		expect(view.getHostMessageQueueStats().queuedBytes).toBe(0);
	});

	test("removal releases pending payloads and settles producers", async () => {
		const view = createQueueOnlyBrowserView([]);
		const delivery = view.queueHostMessageToWebview({ type: "message", id: "pending" });
		view.life = "removed";
		await delivery;
		expect(view.getHostMessageQueueStats().queuedMessages).toBe(0);
		expect(view.getHostMessageQueueStats().queuedBytes).toBe(0);
	});
});


async function exerciseHostDelivery(packets: TestPacket[], socket: (attempt: number) => boolean) {
	const view = createQueueOnlyBrowserView([]);
	delete (view as any).sendQueuedHostMessageBatch;
	const received: TestPacket[] = [];
	let attempted = 0;
	let scripts = 0;
	view.sendThroughSocket = (message) => {
		if (!socket(++attempted)) return false;
		received.push(JSON.parse(message));
		return true;
	};
	view.executeJavascript = (js) => {
		scripts++;
		new Function("window", js)({ __electrobun: { receiveMessageFromHost: (msg: TestPacket) => received.push(msg) } });
	};
	await Promise.all(packets.map(packet => view.queueHostMessageToWebview(packet)));
	return { received, attempted, scripts };
}

test("a view without a socket gets every packet as a script, unharmed and in order", async () => {
	const packets = Array.from({ length: 513 }, (_, i) => ({
		type: "message" as const, id: String(i), payload: '雪 🐇\n"quoted"\u2028',
	}));
	const result = await exerciseHostDelivery(packets, () => false);
	expect(result.received).toEqual(packets);
	expect(result.scripts).toBe(513);
});

test("the socket is tried again after a packet had to go as a script", async () => {
	const packets: TestPacket[] = [
		{ type: "message", id: "first" },
		{ type: "message", id: "second" },
	];
	const result = await exerciseHostDelivery(packets, attempt => attempt > 1);
	expect(result.received).toEqual(packets);
	expect(result.attempted).toBe(2);
	expect(result.scripts).toBe(1);
});
