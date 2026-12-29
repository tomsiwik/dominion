import { app as application, BuildConfig, createRPC, PATHS, Utils, type RPCSchema } from "dominion/main";
import { ok, same, type Test } from "../main/harness.ts";

type Side = RPCSchema<{ requests: { double: { params: { n: number }; response: number } }; messages: {} }>;

export const app: Test[] = [
	{
		area: "App", name: "paths and build settings", needs: "safe",
		run() {
			ok(PATHS.VIEWS_FOLDER.startsWith(PATHS.RESOURCES_FOLDER));
			ok(Utils.paths.userData.length > 0);
			same(typeof BuildConfig.getSync().isPackaged, "boolean");
		},
	},
	{
		area: "App", name: "one instance at a time", needs: "fake",
		run() {
			same(application.claimInstance({ identifier: "dev.dominion.kitchen", channel: "dev" }), true);
			application.releaseInstance();
		},
	},
	{
		area: "App", name: "a login item is added and removed", needs: "fake",
		run() {
			same(application.setLoginItem(true).status, "ok");
			same(application.setLoginItem(false).status, "ok");
		},
	},
	{
		area: "App", name: "before-quit can say no", needs: "fake",
		run() {
			const approval = Utils.requestQuitApproval();
			ok(approval);
			// Only one decision can be open.
			same(Utils.requestQuitApproval(), null);
			Utils.cancelQuitApproval(approval);
		},
	},
	{
		area: "RPC", name: "a request gets its answer", needs: "safe",
		async run() {
			let toB = (_: any) => {};
			let toA = (_: any) => {};
			const a = createRPC<Side, Side>({ transport: { send: (m) => toB(m), registerHandler: (h) => { toA = h; } }, requestHandler: { double: ({ n }) => n * 2 } });
			const b = createRPC<Side, Side>({ transport: { send: (m) => toA(m), registerHandler: (h) => { toB = h; } }, requestHandler: { double: ({ n }) => n * 2 } });
			same(await a.request.double({ n: 21 }), 42);
			same(await b.request.double({ n: 4 }), 8);
		},
	},
];
