// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { normalizeNavigationRules } from "./navigationRules.ts";

test("initial tag arrays and public serialized policies preserve the native last-match dialect", () => {
	const rules = ["^*", "https://example.com/*", "https://accounts.example.com/*"];
	expect(normalizeNavigationRules(rules)).toBe(JSON.stringify(rules));
	expect(normalizeNavigationRules(JSON.stringify(rules))).toBe(JSON.stringify(rules));
	expect(normalizeNavigationRules([])).toBe("[]");
	expect(normalizeNavigationRules("[]")).toBe("[]");
});

test("omitted policies retain unrestricted compatibility", () => {
	for (const absent of [null, undefined, ""]) expect(normalizeNavigationRules(absent)).toBeNull();
});

test("invalid initial policies throw instead of becoming unrestricted", () => {
	for (const invalid of ["{", "null", "false", "{}", '"^*"', '["^*",null]', '[42]']) {
		expect(() => normalizeNavigationRules(invalid)).toThrow();
	}
});
