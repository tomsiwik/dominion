import { defineConfig } from "vitest/config";

export default defineConfig({
	test: { include: ["package/src/**/*.unit.test.ts"] },
});
