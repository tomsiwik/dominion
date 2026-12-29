import { expect, test } from "../sdks/main/__tests__/expect.ts";
import { send } from "./internalRpc.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a bridge that throws once does not stop every later message", async () => {
	const had = (globalThis as any).window;
	const posted: string[][] = [];
	let broken = true;
	(globalThis as any).window = {
		__electrobunInternalBridge: {
			postMessage(batch: string) {
				if (broken) throw new Error("bridge is not ready");
				posted.push(JSON.parse(batch).map((one: string) => JSON.parse(one).id));
			},
		},
	};
	try {
		expect(() => send("first", {})).toThrow("bridge is not ready");
		broken = false;
		await pause(10);
		send("second", {});
		// Sent while the last batch is still on its way: these leave together, after it.
		send("third", {});
		send("fourth", {});
		await pause(20);
		expect(posted).toEqual([["second"], ["third", "fourth"]]);
	} finally {
		(globalThis as any).window = had;
	}
});
