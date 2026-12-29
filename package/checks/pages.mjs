// Builds every template with a VITE_ value and another value in the environment, and looks for both in the output:
//
//     node package/checks/pages.mjs [TEMPLATE...]
//
// The templates' packages come from tests/templates (`pnpm install`). Every page script gets one more line that asks for both values,
// in a copy. The last line is `pages: N ok, 0 failed`, and it answers 0 only then.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const sdk = join(root, "package/src");
const templates = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(join(root, "templates"));
const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmpdir() };
const asks = "\n;(globalThis as any).pageEnv = [JSON.stringify(import.meta.env), import.meta.env.VITE_SHOWN, (import.meta.env as any).HIDDEN_NAME];\n";

let ok = 0, failed = 0;
for (const name of templates) {
	const project = realpathSync(mkdtempSync(join(tmpdir(), "dominion-pages-")));
	const problems = [];
	try {
		cpSync(join(root, "templates", name), project, { recursive: true });
		symlinkSync(join(root, "tests/templates/node_modules"), join(project, "node_modules"));
		const printed = execFileSync(process.execPath, [join(sdk, "config/load.mjs"), join(project, "dominion.config.ts")], { cwd: project, env, encoding: "utf8" });
		const { build } = JSON.parse(printed.split("\ndominion-config:")[1]);
		for (const file of files(join(project, "src"))) {
			if (/\.tsx?$/.test(file) && !file.endsWith(".d.ts") && !file.endsWith("vite.config.ts") && !file.includes(`${sep}src${sep}main${sep}`)) appendFileSync(file, asks);
		}
		const out = join(project, "out");
		const job = { project, out, sdk, main: build.main, views: build.views, mode: "stable" };
		execFileSync(process.execPath, [join(sdk, "config/build.mjs"), JSON.stringify(job)], {
			cwd: project, stdio: ["ignore", "ignore", "pipe"], env: { ...env, VITE_SHOWN: "shown-value", HIDDEN_NAME: "hidden-value" },
		});
		for (const view of Object.keys(build.views)) {
			if (!files(join(out, "views", view)).some((f) => readFileSync(f, "utf8").includes("shown-value"))) problems.push(`the VITE_ value is missing in the view ${view}`);
		}
		for (const f of files(out)) if (readFileSync(f, "utf8").includes("hidden-value")) problems.push(`${f.slice(out.length + 1)} has the hidden value`);
	} catch (error) {
		problems.push(String(error.stderr || error.stack || error).trim());
	} finally {
		rmSync(project, { recursive: true, force: true });
	}
	problems.length ? failed++ : ok++;
	console.log(`${problems.length ? "FAIL" : "ok  "} ${name}${problems.map((p) => `\n     ${p}`).join("")}`);
}
console.log(`pages: ${ok} ok, ${failed} failed`);
process.exit(failed ? 1 : 0);
