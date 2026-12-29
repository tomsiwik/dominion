// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, turn } from "../__tests__/fakeCore.ts";
import type { WebviewLifecycleEvent, WebviewLifecycleHandler } from "./webviewLifecycle.ts";
import { createWebviewPolicies, prepareWebviewPolicy, type WebviewMethod } from "./webviewPolicy.ts";

const origin = "https://app.example.org";
const url = origin + "/page";
const policy = { origin, methods: { theme: () => "dark" } };

test("exact origins, known grants, explicit own methods and incompatible legacy options", () => {
	for (const bad of ["https://app.example.org/", "https://user@host", "https://host:443", "https://host:0",
		"http://a", "https://EXAMPLE", "views://host:300", "views://*", "https://a..b", "https://a\0b"]) {
		expect(() => prepareWebviewPolicy({ ...policy, origin: bad }, { url: bad })).toThrow("invalid_argument");
	}
	for (const bad of [{ url: origin + ".evil" }, { url: origin + "@evil.com" }, { url: url + "\0" },
		{ rpc: {} }, { preload: "init()" }, { html: "page" }, { sandbox: false },
		{ hostWebviewId: 3 }, { allowedProtocols: { appData: true } }]) {
		expect(() => prepareWebviewPolicy(policy, { url, ...bad })).toThrow("invalid_argument");
	}
	for (const bad of [{}, { grants: ["location"] }, { grants: ["camera", "camera"] },
		{ methods: Object.create(policy.methods) }, { methods: { "a/b": () => {} } },
		{ methods: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [i, () => {}])) },
		{ methods: { theme: 5 } }, { methods: policy.methods, other: true }]) {
		expect(() => prepareWebviewPolicy({ origin, ...bad } as typeof policy, { url })).toThrow("invalid_argument");
	}
	for (const host of ["views://main", "https://foo:444"]) {
		expect(prepareWebviewPolicy({ origin: host, grants: ["microphone"] }, { url: host + "/page" }).origin).toBe(host);
	}
});

function fixture(handler: WebviewMethod) {
	let observer: WebviewLifecycleHandler | undefined;
	const queue: unknown[] = [];
	const replies: unknown[][] = [];
	const token = Number.MAX_SAFE_INTEGER;
	const request = { origin, method: "theme", params: "light", requestId: token, webviewId: 7, documentEpoch: 1 };
	const { core } = fakeCore((name, args) => {
		if (name === "electrobunConfigureWebviewPolicy") {
			expect(JSON.parse(args.policy)).toEqual({ origin, methods: ["theme"], grants: [] });
			api.wake(args.id);
			return null;
		}
		if (name === "electrobunReadWebviewRequest") return queue.length ? queue.shift() : "would_block";
		replies.push([args.id, args.requestId, args.success, args.result]);
		return null;
	});
	const api = createWebviewPolicies(core, listener => {
		observer = listener;
		return () => { observer = undefined; };
	});
	const methods = { theme: handler };
	api.configure(7, prepareWebviewPolicy({ origin, methods }, { url }));
	methods.theme = () => "overwritten";
	return { ...api, replies, queue, token,
		emit(overrides = {}) {
			queue.push({ ...request, ...overrides });
			api.wake(7);
		},
		event(phase: WebviewLifecycleEvent["phase"]) {
			observer?.({ webviewId: 7, phase, documentEpoch: 300 } as WebviewLifecycleEvent);
		},
	};
}

test("only verified requests dispatch own handlers, with one bounded reply", async () => {
	const calls: unknown[] = [];
	const f = fixture((params, ctx) => {
		calls.push([params, ctx.method, ctx.origin]);
		return { theme: params };
	});
	f.queue.push("broken", null);
	for (const bad of [{ origin: origin + ".evil" }, { method: "toString" }, { webviewId: 9 },
		{ documentEpoch: 0 }, { requestId: 2 ** 53 }]) f.emit(bad);
	f.emit();
	f.emit();
	await turn();
	expect(calls).toEqual([["light", "theme", origin]]);
	expect(f.replies).toEqual([[7, f.token, true, '{"theme":"light"}']]);
});

test("errors and oversized or deep responses reveal no host details", async () => {
	for (const handler of [
		() => { throw Error("private"); }, () => 2n, () => "測".repeat(11000),
		() => Array.from({ length: 65 }).reduce<unknown>(value => [value], true),
	]) {
		const f = fixture(handler);
		f.emit();
		await turn();
		expect(f.replies).toEqual([[7, f.token, false, "null"]]);
	}
});

test("invalidating navigation, removal and shutdown abort outstanding work and suppress replies", async () => {
	for (const phase of ["started", "cancelled", "failed", "renderer-gone", "destroyed", "remove", "stop"] as const) {
		let signal!: AbortSignal;
		let complete!: () => void;
		const f = fixture((_params, ctx) => {
			signal = ctx.signal;
			return new Promise(resolve => { complete = () => resolve(42); });
		});
		f.emit();
		await Promise.resolve();
		f.event("blocked");
		f.event("committed");
		expect(signal.aborted).toBe(false);
		if (phase === "remove") f.remove(7);
		else if (phase === "stop") f.stop();
		else f.event(phase);
		expect(signal.aborted).toBe(true);
		complete();
		await turn();
		expect(f.replies).toEqual([]);
	}
});

test("new policy epoch invalidates older work independently of the observer", async () => {
	const signals: AbortSignal[] = [];
	const f = fixture((_params, ctx) => {
		signals.push(ctx.signal);
		return ctx.documentEpoch;
	});
	f.emit();
	f.emit({ requestId: 2, documentEpoch: 2 });
	f.emit({ requestId: 3, documentEpoch: 1 });
	await turn();
	expect(signals.map(s => s.aborted)).toEqual([true, false]);
	expect(f.replies).toEqual([[7, 2, true, "2"]]);
});
