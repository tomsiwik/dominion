// A memo's state is one value. These tests are about a compute that throws: it must not freeze what reads the memo.
import { beforeEach, describe, expect, test } from "../../sdks/main/__tests__/expect.ts";
import { createRoot, live, memo, memoStep, signal, type MemoEvent, type MemoState } from "./reactive.ts";

describe("memo", () => {
	// Each test is an event of its own: let the host begin a new task, as the other Warren tests do.
	beforeEach(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

	test("a memo goes from one named state to the next, and nowhere else", () => {
		const states: MemoState[] = [{ at: "unset" }, { at: "fresh", value: 1 }, { at: "stale", value: 1 }, { at: "failed", value: 1 }];
		const events: MemoEvent[] = [{ on: "invalidate" }, { on: "retry" }, { on: "computed", value: 2 }, { on: "threw" }];
		const show = (state: MemoState) => state.at === "unset" ? "unset" : `${state.at}(${state.value})`;
		const legal: string[] = [];
		for (const was of states) for (const event of events) {
			const next = memoStep(was, event);
			if (next !== was) legal.push(`${show(was)} ${event.on} -> ${show(next)}`);
		}
		expect(legal).toEqual([
			"unset computed -> fresh(2)",
			"unset threw -> failed(undefined)",
			"fresh(1) invalidate -> stale(1)",
			"stale(1) computed -> fresh(2)",
			"stale(1) threw -> failed(1)",
			"failed(1) invalidate -> stale(1)",
			"failed(1) retry -> stale(1)",
		]);
	});

	test("an observed memo whose compute throws tells its readers, and works again when its source does", () => {
		const [n, setN] = signal(0);
		const double = memo(() => { if (n() === 1) throw new Error("odd one"); return n() * 2; });
		const seen: unknown[] = [];
		const [other, setOther] = signal("a");
		const others: string[] = [];
		const dispose = createRoot((dispose) => {
			live(() => { try { seen.push(double()); } catch (error) { seen.push((error as Error).message); } });
			live(() => void others.push(other()));
			return dispose;
		});
		// The writer is not the one to blame, and the readers hear of it.
		setN(1);
		expect(seen).toEqual([0, "odd one"]);
		setN(2);
		expect(seen).toEqual([0, "odd one", 4]);
		setOther("b");
		expect(others).toEqual(["a", "b"]);
		dispose();
	});

	test("a memo that threw at a read is computed again at the next read, and its readers hear of a new source", () => {
		const [n, setN] = signal(1);
		let runs = 0;
		const half = memo(() => { runs++; if (n() % 2) throw new Error("odd"); return n() / 2; });
		expect(() => half()).toThrow("odd");
		expect(() => half()).toThrow("odd");
		expect(runs).toBe(2);
		const seen: unknown[] = [];
		const dispose = createRoot((dispose) => {
			live(() => { try { seen.push(half()); } catch (error) { seen.push((error as Error).message); } });
			return dispose;
		});
		setN(4);
		setN(4);
		setN(8);
		expect(seen).toEqual(["odd", 2, 4]);
		dispose();
	});

	test("a memo keeps its value when a new compute gives an equal one, and its readers are not run again", () => {
		const [n, setN] = signal(1);
		let sign!: () => number;
		let runs = 0;
		const dispose = createRoot((dispose) => {
			sign = memo(() => Math.sign(n()));
			live(() => { sign(); runs++; });
			return dispose;
		});
		setN(5);
		expect(runs).toBe(1);
		setN(-5);
		expect(runs).toBe(2);
		dispose();
		// Read after the end: the last value, and no new compute.
		setN(7);
		expect(sign()).toBe(-1);
	});
});
