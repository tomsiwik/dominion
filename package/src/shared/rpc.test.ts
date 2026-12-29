// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { describe, expect, it } from "../sdks/main/__tests__/expect.ts";
import { createRPC, requestStep, type RequestEvent, type RequestWait, type RPCSchema } from "./rpc.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type EmptySchema = RPCSchema<{ requests: {}; messages: {} }>;
type DialogRemoteSchema = RPCSchema<{
	requests: {
		openFileDialog: {
			params: { startingFolder: string };
			response: string[];
		};
		quickRequest: {
			params: { value: string };
			response: string;
		};
	};
	messages: {};
}>;

function createControlledRPC(maxRequestTime: number) {
	let receive!: (packet: any) => void;
	const sentPackets: any[] = [];
	const rpc = createRPC<EmptySchema, DialogRemoteSchema>({
		maxRequestTime,
		transport: {
			send: (packet) => {
				sentPackets.push(packet);
			},
			registerHandler: (handler) => {
				receive = handler;
			},
		},
	});

	return { rpc, receive: (packet: any) => receive(packet), sentPackets };
}

describe("createRPC request timeouts", () => {
	it("rejects late responses even when the timeout callback has not run", async () => {
		const { rpc, receive } = createControlledRPC(10);
		const result = rpc.request.quickRequest({ value: "late" }).then(
			value => ({ success: true, value }),
			(error: Error) => ({ success: false, error: error.message }),
		);
		// Simulate a throttled renderer: wall time advances while its timer
		// callback is unable to run, then transport delivery wins the race.
		for (const start = performance.now(); performance.now() - start < 30;);
		receive({ type: "response", id: 1, success: true, payload: "late" });
		expect(await result).toEqual({ success: false, error: "RPC request timed out." });
	});

	it("starts an async transport timeout after the packet is sent", async () => {
		let markSent!: () => void;
		let receive!: (packet: any) => void;
		const sendCompleted = new Promise<void>((resolve) => {
			markSent = resolve;
		});
		const rpc = createRPC({
			maxRequestTime: 20,
			transport: {
				send: () => sendCompleted,
				registerHandler: (handler) => {
					receive = handler;
				},
			},
		});

		const observedResult = (rpc.request as any)("echo", {}).then(
			(value: unknown) => ({ success: true, value }),
			(error: Error) => ({ success: false, error: error.message }),
		);

		await sleep(40);
		markSent();
		receive({ type: "response", id: 1, success: true, payload: "ok" });

		expect(await observedResult).toEqual({ success: true, value: "ok" });
	});

	it("overrides the timeout for one request without weakening the default", async () => {
		const { rpc, receive, sentPackets } = createControlledRPC(20);
		const dialogResult = rpc.request.openFileDialog(
			{ startingFolder: "/tmp" },
			{ maxRequestTime: Infinity },
		);
		const quickResult = rpc.request.quickRequest({ value: "quick" }).then(
			(value) => ({ success: true, value }),
			(error: Error) => ({ success: false, error: error.message }),
		);

		await sleep(50);
		receive({
			type: "response",
			id: 1,
			success: true,
			payload: ["/tmp/selected.txt"],
		});

		expect(await dialogResult).toEqual(["/tmp/selected.txt"]);
		expect(await quickResult).toEqual({
			success: false,
			error: "RPC request timed out.",
		});
		expect(sentPackets[0]).toEqual({
			type: "request",
			id: 1,
			method: "openFileDialog",
			params: { startingFolder: "/tmp" },
		});
	});

	it("supports a finite per-request timeout", async () => {
		const { rpc } = createControlledRPC(1000);
		const result = rpc.request
			.quickRequest(
				{ value: "quick" },
				{ maxRequestTime: 20 },
			)
			.then(
				(value) => ({ success: true, value }),
				(error: Error) => ({ success: false, error: error.message }),
			);

		expect(await result).toEqual({
			success: false,
			error: "RPC request timed out.",
		});
	});
});


describe("RPC message backpressure", () => {
	it("returns the transport handoff promise to message producers", async () => {
		let finish!: () => void;
		const handoff = new Promise<void>(resolve => { finish = resolve; });
		const rpc = createRPC({ transport: { send: () => handoff } });
		const delivery = (rpc.send as any)("terminalOutput", { data: "hello" });
		expect(delivery).toBe(handoff);
		finish();
		await delivery;
	});
});

describe("RPC requests on their way", () => {
	it("ends the requests still waiting when the transport is replaced", async () => {
		const { rpc } = createControlledRPC(Infinity);
		const result = rpc.request.quickRequest({ value: "x" }).then(
			(value) => ({ success: true, value }),
			(error: Error) => ({ success: false, error: error.message }),
		);
		rpc.setTransport({ send() {}, registerHandler() {} });
		expect(await Promise.race([result, sleep(30).then(() => "still waiting")])).toEqual({
			success: false,
			error: "RPC transport was replaced.",
		});
	});

	it("answers a request whose handler threw something that is no Error", async () => {
		let receive!: (packet: any) => Promise<void>;
		const sentPackets: any[] = [];
		createRPC({
			transport: { send: (packet) => void sentPackets.push(packet), registerHandler: (handler) => { receive = handler as any; } },
			requestHandler: { fail() { throw "boom"; }, none() { throw undefined; } } as any,
		});
		await receive({ type: "request", id: 7, method: "fail" }).catch(() => {});
		await receive({ type: "request", id: 8, method: "none" }).catch(() => {});
		expect(sentPackets).toEqual([
			{ type: "response", id: 7, success: false, error: "boom" },
			{ type: "response", id: 8, success: false, error: "undefined" },
		]);
	});

	it("goes from one named state to the next, and nowhere else", () => {
		const states: RequestWait[] = [{ at: "sending" }, { at: "waiting", deadline: 5, timer: undefined }, { at: "settled" }];
		const events: RequestEvent[] = [
			{ on: "sent", deadline: 9, timer: undefined }, { on: "answered" }, { on: "expired" }, { on: "refused" }, { on: "dropped" },
		];
		const show = (wait: RequestWait) => wait.at === "waiting" ? `waiting(${wait.deadline})` : wait.at;
		const legal: string[] = [];
		for (const was of states) for (const event of events) {
			const next = requestStep(was, event);
			if (next !== was) legal.push(`${show(was)} ${event.on} -> ${show(next)}`);
		}
		expect(legal).toEqual([
			"sending sent -> waiting(9)",
			"sending answered -> settled",
			"sending refused -> settled",
			"sending dropped -> settled",
			"waiting(5) answered -> settled",
			"waiting(5) expired -> settled",
			"waiting(5) dropped -> settled",
		]);
	});

	it("settles each request once: an answer after the timeout, or a second answer, changes nothing", async () => {
		const { rpc, receive } = createControlledRPC(10);
		const late = rpc.request.quickRequest({ value: "a" }).then(String, (error: Error) => error.message);
		await sleep(30);
		receive({ type: "response", id: 1, success: true, payload: "late" });
		expect(await late).toBe("RPC request timed out.");
		const twice = rpc.request.quickRequest({ value: "b" }).then(String, (error: Error) => error.message);
		receive({ type: "response", id: 2, success: true, payload: "first" });
		receive({ type: "response", id: 2, success: false, error: "second" });
		expect(await twice).toBe("first");
	});
});
