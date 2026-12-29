// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { createSecrets } from "./secrets.ts";

test("invalid secret keys and lengths never reach core", () => {
	let calls = 0;
	const secrets = createSecrets({ bytes: () => { calls++; return Uint8Array.of(0); } });
	for (const key of ["", "a\0b", "\uD800", "z".repeat(257), "紀".repeat(86)]) {
		expect(secrets.get(key)).toEqual({ status: "invalid_argument" });
		expect(secrets.set(key, Uint8Array.of(0))).toBe("invalid_argument");
		expect(secrets.delete(key)).toBe("invalid_argument");
	}
	for (const data of [new Uint8Array(0), new Uint8Array(2049), [1], null, "text"]) {
		expect(secrets.set("a", data as Uint8Array)).toBe("invalid_argument");
	}
	expect(calls).toBe(0);
});

test("one secret goes in and out unchanged, and every copy of it is wiped", () => {
	const scratch: Uint8Array[] = [];
	const calls: unknown[] = [];
	const key = "🦋".repeat(64);
	const input = Uint8Array.of(37, 0, 255);
	const secrets = createSecrets({ bytes(name, args, data) {
		calls.push([name, args, data ? [...data] : null]);
		if (data) scratch.push(data);
		const answer = (args as { op: number }).op === 1 ? Uint8Array.of(0, ...input) : Uint8Array.of(0);
		scratch.push(answer);
		return answer;
	} });
	expect(secrets.get(key)).toEqual({ status: "ok", value: input });
	expect(secrets.set(key, input)).toBe("ok");
	expect([...input]).toEqual([37, 0, 255]);
	expect(secrets.delete(key)).toBe("ok");
	expect(calls).toEqual([
		["electrobunSecret", { op: 1, key }, null], ["electrobunSecret", { op: 2, key }, [37, 0, 255]], ["electrobunSecret", { op: 3, key }, null],
	]);
	expect(scratch).toHaveLength(4);
	expect(scratch.every(buffer => buffer.every(byte => byte === 0))).toBe(true);
});

test("malformed secret answers are failures", () => {
	for (const count of [0, 1, 2048, 2049]) {
		const secrets = createSecrets({ bytes: () => new Uint8Array(count + 1) });
		const read = secrets.get("a");
		if (count === 1 || count === 2048) expect(read.status === "ok" && read.value.length).toBe(count);
		else expect(read).toEqual({ status: "failed" });
		expect(secrets.delete("a")).toBe(count ? "failed" : "ok");
		expect(secrets.set("a", new Uint8Array(2048))).toBe(count ? "failed" : "ok");
	}
});

test("secret failures are a status only, and exceptions never leak their message", () => {
	for (const [code, status] of [
		[1, "unavailable"], [2, "denied"], [3, "cancelled"], [4, "failed"], [5, "invalid_argument"],
		[6, "failed"], [8, "would_block"], [10, "not_found"], [11, "locked"], [99, "failed"], [-1, "failed"],
	] as const) {
		const secrets = createSecrets({ bytes() {
			if (code === -1) throw new Error("details");
			return Uint8Array.of(code, 71);
		} });
		expect(secrets.get("a")).toEqual({ status });
		expect(secrets.delete("a")).toBe(status);
		expect(secrets.set("a", Uint8Array.of(0))).toBe(code === 10 ? "failed" : status);
	}
});

test("add tells a new value from one that was there", () => {
	const answers = [0, 12, 2, 10], ops: number[] = [];
	const secrets = createSecrets({ bytes: (_name: string, args: any) => { ops.push(args.op); return Uint8Array.of(answers.shift()!); } } as any);
	const add = () => secrets.add("k", Uint8Array.of(1));
	expect([add(), add(), add(), add()]).toEqual(["ok", "exists", "denied", "failed"]);
	expect(secrets.add("k", new Uint8Array())).toBe("invalid_argument");
	expect(ops).toEqual([4, 4, 4, 4]);
});
