/**
 * "safe": leaves no trace, so it runs on a real Mac without asking.
 * "mac": leaves no trace either, but needs macOS itself or the app's own bundle, which the fake system doesn't have.
 * "fake": changes something the user would notice, so it only runs on the fake system.
 * "person": needs somebody to click or look.
 */
export type Needs = "safe" | "mac" | "fake" | "person";
export type Test = { area: string; name: string; needs: Needs; steps?: string; run(): unknown };

export function ok(value: unknown): asserts value {
	if (!value) throw new Error(`expected something, got ${String(value)}`);
}
/** For plain JSON values, compared as text. */
export function same(actual: unknown, expected: unknown): void {
	const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
	if (a !== b) throw new Error(`expected ${b}, got ${a}`);
}
export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const LIMIT_MS = 10_000;

export async function runTest(test: Test, limit = LIMIT_MS): Promise<string | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`took longer than ${limit} ms`)), limit); });
		await Promise.race([Promise.resolve().then(() => test.run()), late]);
		return null;
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	} finally {
		clearTimeout(timer);
	}
}

/** Runs the tests in order, prints a line for each, and returns how many failed. */
export async function runHeadless(tests: Test[], fake: boolean): Promise<number> {
	const chosen = tests.filter((t) => t.needs === "safe" || t.needs === (fake ? "fake" : "mac"));
	let failed = 0;
	for (const test of chosen) {
		const problem = await runTest(test);
		if (problem !== null) failed++;
		console.log(`${problem === null ? "pass" : "FAIL"} ${test.area}: ${test.name}${problem === null ? "" : `: ${problem}`}`);
	}
	console.log(`${chosen.length - failed} of ${chosen.length} passed, ${tests.length - chosen.length} not run`);
	// A run without tests proves nothing.
	return chosen.length === 0 ? 1 : failed;
}
