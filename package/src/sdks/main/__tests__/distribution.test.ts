// The updater client's and the sidecar protocol's cases follow Electrobun's tests, MIT. See package/NOTICE.md.
// The tests under "Core" go through dominion:core to the fake system, which has no app bundle.
import { createInsights, Insights, insightsStep, type InsightsEvent, type InsightsState } from "../core/Insights.ts";
import { validInsightsProperties } from "../core/InsightsConfig.ts";
import { Installation } from "../core/Installation.ts";
import { Sidecar, SidecarError } from "../core/Sidecar.ts";
import { encodeSidecarFrame, SidecarFrameDecoder, SidecarRPC, SidecarRPCError, type SidecarFrame } from "../core/SidecarProtocol.ts";
import { clientLifeAfter, createUpdaterClient, quitAskAfter, type QuitAsk, type UpdaterNative, type UpdaterRequest, type UpdaterState } from "../core/UpdaterClient.ts";
import { bundle } from "../proc/bundle.ts";
import { insightsNative } from "../proc/insights.ts";
import { sidecarNative } from "../proc/sidecar.ts";
import { updaterNative } from "../proc/updater.ts";
import { describe, expect, test } from "./expect.ts";

const nothing = { version: "", hash: "", updateAvailable: false, updateReady: false, error: "" };
const later = { ...nothing, version: "2.0.0", hash: "new", updateAvailable: true };

async function failure(work: Promise<unknown>): Promise<string> {
	try { await work; return "no failure"; } catch (error) { return (error as Error).message; }
}

/** A core that finishes each operation at once, except an apply, which first waits for the quit decision. */
function client({ allowQuit = true, fails = "" } = {}) {
	const requests: UpdaterRequest[] = [];
	const quits: number[] = [];
	let cancelled = 0;
	const events: ReturnType<UpdaterNative["getEvents"]>["entries"] = [];
	const state: UpdaterState = {
		schemaVersion: 1, revision: 0, operationId: null, operation: null, operationState: "idle",
		localInfo: { version: "1.0.0", hash: "old", baseUrl: "https://example.invalid", channel: "stable", name: "Example", identifier: "dev.example.app" },
		updateInfo: nothing, approval: null, quitReady: false, channelRoot: "/data", operations: [],
	};
	const finish = (id: string, operation: string, ok = true) => {
		state.operationState = ok ? "completed" : "failed";
		state.updateInfo = ok ? later : { ...nothing, error: fails };
		state.operations.push({ operationId: id, operation, state: state.operationState, error: ok ? null : fails, updateInfo: state.updateInfo });
		events.push({ sequence: events.length + 1, operationId: id, status: ok ? "update-available" : "error", message: operation, timestamp: 1 });
	};
	const native: UpdaterNative = {
		configure: () => true,
		getState: () => state,
		getEvents: (after) => ({ schemaVersion: 1, entries: events.filter((e) => e.sequence > after), nextSequence: events.length, oldestSequence: 1, overflow: false }),
		request(request) {
			requests.push(request);
			const id = "operationId" in request ? request.operationId : String(requests.length);
			state.operationId = id;
			state.operation = request.action;
			if (request.action === "requestApply") {
				state.operationState = "awaitingApproval";
				state.approval = { id: "token", preparedHash: "new" };
			} else if (request.action === "approveApply") {
				state.approval = null;
				state.quitReady = request.approved;
				finish(id, "requestApply");
			} else finish(id, request.action, !fails);
			return { schemaVersion: 1, accepted: true, operationId: id, error: null };
		},
	};
	const made = createUpdaterClient<{ id: number }>({
		native, configuration: () => ({ schemaVersion: 1, resourcesDir: "/r" }), pollIntervalMs: 1,
		requestQuitApproval: () => (allowQuit ? { id: 1 } : null), cancelQuitApproval: () => { cancelled++; }, quitAfterApproval: (_, code) => { quits.push(code); },
	});
	return { ...made, requests, quits, cancelled: () => cancelled };
}

describe("Updater client", () => {
	test("checks once for callers that ask at the same time, and reports the status", async () => {
		const c = client();
		const heard: string[] = [];
		c.updater.onStatusChange((entry) => heard.push(entry.status));
		const [a, b] = await Promise.all([c.updater.checkForUpdate(), c.updater.checkForUpdate()]);
		c.shutdown();
		expect(a).toEqual(later);
		expect(b).toEqual(later);
		expect(c.requests).toEqual([{ schemaVersion: 1, action: "check" }]);
		expect(heard).toEqual(["update-available"]);
		expect(c.updater.getStatusHistory()).toHaveLength(1);
	});
	test("quits only after the app agreed and core is ready", async () => {
		const c = client();
		await c.updater.applyUpdate();
		c.shutdown();
		expect(c.requests[1]).toEqual({ schemaVersion: 1, action: "approveApply", operationId: "1", approvalId: "token", approved: true });
		expect(c.quits).toEqual([0]);
	});
	test("stays open when a before-quit handler says no", async () => {
		const c = client({ allowQuit: false });
		await c.updater.applyUpdate();
		c.shutdown();
		expect(c.requests[1]).toMatchObject({ action: "approveApply", approved: false });
		expect(c.quits).toEqual([]);
	});
	test("the app is asked to quit once for an apply, and answers once", () => {
		const unasked: QuitAsk<object> = { at: "unasked" }, asking: QuitAsk<object> = { at: "asking" }, yes = {};
		const answered: QuitAsk<object> = { at: "answered", held: yes };
		expect(quitAskAfter(unasked, { type: "ask" })).toEqual(asking);
		expect(quitAskAfter(asking, { type: "answer", held: yes })).toEqual(answered);
		expect(quitAskAfter(asking, { type: "answer", held: null })).toEqual({ at: "answered", held: null });
		// What doesn't belong changes nothing.
		for (const state of [asking, answered]) expect(quitAskAfter(state, { type: "ask" })).toBe(state);
		for (const state of [unasked, answered]) expect(quitAskAfter(state, { type: "answer", held: null })).toBe(state);
	});
	test("downloads, and tells about the app itself", async () => {
		const c = client();
		const local = { version: "1.0.0", hash: "old", baseUrl: "https://example.invalid", channel: "stable", name: "Example", identifier: "dev.example.app" };
		await c.updater.downloadUpdate();
		expect(c.requests).toEqual([{ schemaVersion: 1, action: "download" }]);
		expect(await c.updater.getLocalInfo()).toEqual(local);
		expect(await c.updater.getLocallocalInfo()).toEqual(local);
		expect(await c.updater.channelBucketUrl()).toBe("https://example.invalid");
		expect(await c.updater.appDataFolder()).toBe("/data");
		expect(c.updater.getStatusHistory()).toHaveLength(1);
		c.updater.clearStatusHistory();
		expect(c.updater.getStatusHistory()).toHaveLength(0);
		c.shutdown();
	});
	test("the client is configured once, and stopped is the end", () => {
		expect(clientLifeAfter("unconfigured", "configure")).toBe("configured");
		expect(clientLifeAfter("configured", "configure")).toBe("configured");
		expect(clientLifeAfter("unconfigured", "shutdown")).toBe("stopped");
		expect(clientLifeAfter("configured", "shutdown")).toBe("stopped");
		expect(clientLifeAfter("stopped", "configure")).toBe("stopped");
		expect(clientLifeAfter("stopped", "shutdown")).toBe("stopped");
	});
	test("a failed check is in the answer, and nothing runs after shutdown", async () => {
		const c = client({ fails: "bad signature" });
		expect((await c.updater.checkForUpdate()).error).toBe("bad signature");
		c.shutdown();
		expect(await failure(c.updater.checkForUpdate())).toContain("shut down");
		expect(c.requests).toHaveLength(1);
	});
});

describe("Sidecar protocol", () => {
	test("frames survive any chunk size", () => {
		const frames: SidecarFrame[] = [
			{ kind: 4, id: 1 },
			{ kind: 0, id: 0, data: Uint8Array.from({ length: 40000 }, (_, i) => i % 256) },
			{ kind: 0, id: 0, data: new Uint8Array(0) },
			{ kind: 1, id: 9, method: "🐇", params: { quoted: '"[\\"' } },
		];
		for (const size of [1, 7, 8191]) {
			const seen: SidecarFrame[] = [];
			const decoder = new SidecarFrameDecoder();
			for (const frame of frames) {
				const wire = encodeSidecarFrame(frame);
				for (let i = 0; i < wire.length; i += size) decoder.push(wire.slice(i, i + size), (f) => seen.push(f));
			}
			decoder.finish();
			expect(seen).toEqual(frames);
		}
	});
	test("refuses truncated and invalid frames", () => {
		const decoder = new SidecarFrameDecoder();
		decoder.push(encodeSidecarFrame({ kind: 2, id: 42, result: true }).subarray(0, 14), () => {});
		expect(() => decoder.finish()).toThrow();
		for (const frame of [
			{ kind: 1, id: 1, method: "a\0b", params: {} },
			{ kind: 2, id: 0, result: true },
			{ kind: 2, id: 3, result: NaN },
			{ kind: 0, id: 0, data: new Uint8Array(1024 * 1024 + 1) },
		] satisfies SidecarFrame[]) expect(() => encodeSidecarFrame(frame)).toThrow();
	});
	test("a request survives full pipes and short writes", async () => {
		let answers: Uint8Array | null = null;
		let turns = 0;
		const decoder = new SidecarFrameDecoder();
		const rpc = new SidecarRPC<{ double: { params: number; result: number } }>({
			write(bytes) {
				if (turns++ % 2 === 0) return null;
				const n = Math.min(5, bytes.length);
				decoder.push(bytes.slice(0, n), (f) => { if (f.kind === 1) answers = encodeSidecarFrame({ kind: 2, id: f.id, result: (f.params as number) * 2 }); });
				return n;
			},
			read(output, into) {
				if (output === "stderr" || !answers) return null;
				const part = answers.subarray(0, 3);
				answers = answers.length > 3 ? answers.subarray(3) : null;
				into.set(part);
				return part.length;
			},
		});
		expect(await rpc.request("double", 21)).toBe(42);
		rpc.close();
	});
	test("a helper's error arrives as SidecarRPCError with its code", async () => {
		let answer: Uint8Array | null = null;
		const decoder = new SidecarFrameDecoder();
		const rpc = new SidecarRPC<{ open: { params: string; result: null } }>({
			write(bytes) {
				decoder.push(bytes.slice(), (f) => { answer = encodeSidecarFrame({ kind: 3, id: f.id, code: "not_found", message: "no such file" } as SidecarFrame); });
				return bytes.length;
			},
			read(output, into) {
				if (output === "stderr" || !answer) return null;
				const all = answer;
				answer = null;
				into.set(all);
				return all.length;
			},
		});
		const errors: unknown[] = [];
		try { await rpc.request("open", "x"); } catch (error) { errors.push(error); }
		rpc.close();
		try { await rpc.request("open", "x"); } catch (error) { errors.push(error); }
		expect(errors.every((e) => e instanceof SidecarRPCError)).toBe(true);
		expect(errors.map((e) => (e as SidecarRPCError).code)).toEqual(["not_found", "closed"]);
		expect((errors[0] as Error).message).toBe("no such file");
	});
});

describe("Core", () => {
	const status = (work: () => unknown) => {
		try { work(); return "ok"; } catch (error) { return error instanceof SidecarError ? error.status : String(error); }
	};
	test("outside a bundle, everything that needs one is off", () => {
		expect(bundle()).toBeNull();
		expect(status(() => Sidecar.start("reader"))).toBe("unavailable");
		expect(Installation.getId()).toBeNull();
		expect(Insights.track("opened")).toBe(false);
		expect(Insights.getInstallationId()).toBeNull();
		expect(updaterNative.configure({ schemaVersion: 1, resourcesDir: "/none" })).toBe(false);
		expect(updaterNative.request({ schemaVersion: 1, action: "check" })).toMatchObject({ accepted: false, error: "UpdaterNotConfigured" });
	});
	test("a sidecar that isn't there answers invalid_handle, or no bytes", () => {
		for (const work of [() => sidecarNative.closeInput(9), () => sidecarNative.ready(9, 1), () => sidecarNative.wait(9, 0), () => sidecarNative.release(9)]) {
			let found = "";
			try { work(); } catch (error) { found = (error as { status: string }).status; }
			expect(found).toBe("invalid_handle");
		}
	});
	test("the installation id is made once", () => {
		expect(Installation.configure({ storagePath: "relative" })).toBe(false);
		expect(Installation.configure({ storagePath: "/data", appId: "app" })).toBe(true);
		const id = Installation.getId();
		expect(id).toHaveLength(32);
		expect(Installation.getId()).toBe(id);
	});
	test("Insights.reset forgets the user in core, and does nothing while Insights is off", () => {
		const names: string[] = [];
		const note = (name: string) => () => { names.push(name); return true; };
		const native = { configure: note("configure"), track: note("track"), identify: note("identify"), reset: note("reset"), setEnabled: note("setEnabled"), flush: note("flush"), getInstallationId: () => null } as unknown as typeof insightsNative;
		const version = { identifier: "dev.example.app", channel: "stable", version: "1.0.0", hash: "h", name: "Example" };
		const off = createInsights(native, () => ({ resources: "/r", dataFolder: "/d", version }), () => "/d/insights");
		off.Insights.reset();
		expect(names).toEqual([]);
		const on = createInsights(native, () => ({ resources: "/r", dataFolder: "/d", version: { ...version, insights: { appId: "a", apiUrl: "https://example.invalid", enabled: true } } }), () => "/d/insights");
		on.Insights.identify("user");
		on.Insights.reset();
		expect(names).toEqual(["configure", "flush", "identify", "reset"]);
	});
	test("Insights starts one delivery clock, however often it is turned off and on", () => {
		let accept = true;
		const native = { configure: () => accept, flush() {}, getInstallationId: () => "id" } as unknown as typeof insightsNative;
		const version = { identifier: "dev.example.app", channel: "stable", version: "1.0.0", hash: "h", name: "Example" };
		const config = { appId: "a", apiUrl: "https://example.invalid", enabled: true };
		const real = globalThis.setInterval, clocks: unknown[] = [];
		globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => { const clock = real(...args); clocks.push(clock); return clock; }) as typeof setInterval;
		try {
			const { Insights } = createInsights(native, () => ({ resources: "/r", dataFolder: "/d", version }), () => "/d/insights");
			// Nothing in dominion.config: off, and asked once.
			expect(Insights.getInstallationId()).toBeNull();
			expect(Insights.configure(config)).toBe(true);
			accept = false;
			expect(Insights.configure(config)).toBe(false);
			expect(Insights.getInstallationId()).toBeNull();
			accept = true;
			expect(Insights.configure(config)).toBe(true);
			expect(Insights.getInstallationId()).toBe("id");
			expect(clocks).toHaveLength(1);
		} finally {
			globalThis.setInterval = real;
			for (const clock of clocks) clearInterval(clock as ReturnType<typeof setInterval>);
		}
	});
	test("Insights goes from one named state to the next, and nowhere else", () => {
		const clock = 7 as unknown as ReturnType<typeof setInterval>, other = 8 as unknown as ReturnType<typeof setInterval>;
		const states: InsightsState[] = [{ at: "untried" }, { at: "off", delivery: null }, { at: "off", delivery: clock }, { at: "on", delivery: clock }];
		const events: InsightsEvent[] = [{ on: "unable" }, { on: "refused" }, { on: "accepted", delivery: other }];
		const show = (state: InsightsState) => state.at === "untried" ? "untried" : `${state.at}(${state.delivery})`;
		const legal: string[] = [];
		for (const was of states) for (const event of events) {
			const next = insightsStep(was, event);
			if (next !== was) legal.push(`${show(was)} ${event.on} -> ${show(next)}`);
		}
		expect(legal).toEqual([
			"untried unable -> off(null)",
			"untried refused -> off(null)",
			"untried accepted -> on(8)",
			"off(null) accepted -> on(8)",
			"off(7) accepted -> on(7)",
			"on(7) refused -> off(7)",
		]);
	});
	test("Insights needs the app's own server and takes only flat properties", () => {
		const settings = { appId: "app", storagePath: "/data", version: "1.0.0", buildHash: "h", channel: "stable", enabled: true };
		expect(insightsNative.configure(settings)).toBe(false);
		expect(insightsNative.track("opened", {})).toBe(false);
		expect(insightsNative.configure({ ...settings, apiUrl: "https://example.invalid/in" })).toBe(true);
		expect(insightsNative.track("opened", { count: 1 })).toBe(true);
		expect(insightsNative.track("opened", { deep: {} })).toBe(false);
		insightsNative.setEnabled(false);
		expect(insightsNative.track("opened", {})).toBe(false);
		expect(validInsightsProperties({ deep: {} })).toBe(false);
	});
});
