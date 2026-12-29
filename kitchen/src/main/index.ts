import { BrowserView, BrowserWindow, Utils } from "dominion/main";
import { argv } from "cottontail:process";
import type { KitchenRPC } from "../shared/rpc.ts";
import { tests } from "../tests/index.ts";
import { runHeadless, runTest } from "./harness.ts";

if (argv.includes("--headless")) {
	const fake = argv.includes("--fake");
	// Closing the last window quits the app, so on the fake system one stays open until all tests have run.
	if (fake) new BrowserWindow({ title: "Kitchen", html: "", url: null, hidden: true, frame: { x: 0, y: 0, width: 100, height: 100 } });
	const failed = await runHeadless(tests, fake);
	Utils.quit(failed === 0 ? 0 : 1);
} else {
	const manual = tests.filter((t) => t.needs === "person").map((test, i) => ({ id: String(i), test }));
	const rpc = BrowserView.defineRPC<KitchenRPC>({
		// A person takes longer than a program.
		maxRequestTime: 120_000,
		handlers: {
			requests: {
				list: () => manual.map(({ id, test }) => ({ id, area: test.area, name: test.name, steps: test.steps ?? "" })),
				run: async ({ id }) => {
					const found = manual.find((m) => m.id === id);
					if (!found) return { ok: false, text: "There is no such test" };
					const problem = await runTest(found.test, 110_000);
					return { ok: problem === null, text: problem ?? "Passed" };
				},
			},
			messages: {},
		},
	});
	new BrowserWindow({ title: "Kitchen", url: "views://main/index.html", frame: { x: 120, y: 120, width: 760, height: 720 }, rpc });
}
