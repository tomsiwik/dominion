// Only VITE_ values of the build's environment reach a page: node build.test.mjs FOLDER_WITH_VITE
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = realpathSync(mkdtempSync(join(tmpdir(), "dominion-page-")));
try {
	mkdirSync(join(project, "node_modules"));
	symlinkSync(join(process.argv[2], "vite"), join(project, "node_modules/vite"));
	writeFileSync(join(project, "package.json"), '{"type":"module"}');
	mkdirSync(join(project, "src/main"), { recursive: true });
	mkdirSync(join(project, "src/view"), { recursive: true });
	writeFileSync(join(project, "src/main/index.ts"), "console.log('main');");
	writeFileSync(join(project, "src/view/index.html"), '<script type="module" src="./page.ts"></script>');
	writeFileSync(join(project, "src/view/page.ts"), "const all = import.meta.env; document.title = JSON.stringify(all) + all.VITE_SHOWN + all.HIDDEN_NAME;");
	const out = join(project, "out");
	const job = { project, out, sdk: join(here, ".."), main: "src/main/index.ts", views: { main: { root: "src/view" } }, mode: "stable" };
	execFileSync(process.execPath, [join(here, "build.mjs"), JSON.stringify(job)], {
		cwd: project, stdio: "inherit",
		env: { PATH: process.env.PATH, HOME: project, VITE_SHOWN: "shown-value", HIDDEN_NAME: "hidden-value" },
	});
	const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
	const text = files.map((f) => readFileSync(join(f.parentPath, f.name), "utf8")).join("\n");
	assert.ok(text.includes("shown-value"), "the VITE_ value is missing");
	assert.ok(!text.includes("hidden-value"), "a value without VITE_ is in the output");
	console.log("pages get only VITE_ values: ok");

	const main = () => readdirSync(join(out, "main")).sort();
	assert.deepEqual(main(), ["index.js"]);
	writeFileSync(join(project, "src/main/index.ts"), 'import { BrowserWindow } from "dominion/main"; new BrowserWindow({ url: "views://main/index.html" });');
	execFileSync(process.execPath, [join(here, "build.mjs"), JSON.stringify(job)], { cwd: project, stdio: "inherit" });
	const script = readFileSync(join(out, "main/index.js"), "utf8");
	assert.ok(!script.includes("requestAdapter"), "WebGPU is in the script of an app that doesn't use it");
	assert.ok(main().some((f) => f !== "index.js"), "a page's GPU test needs WebGPU in a file of its own");
	assert.ok(script.includes("electrobun-webview") && !script.includes("Object.defineProperty(exports, \\\"__esModule"), "the preload is not minified");
	for (const f of readdirSync(join(out, "main"), { recursive: true })) if (f.endsWith(".js")) assert.ok(!/(?:from|import)\s*["'`]node:/.test(readFileSync(join(out, "main", f), "utf8")), `${f} imports a module of Node.js`);
	assert.ok(script.length < 120000, `${script.length} bytes for one window`);
	writeFileSync(join(project, "src/main/index.ts"), 'import { webgpu } from "dominion/main"; webgpu.install();');
	execFileSync(process.execPath, [join(here, "build.mjs"), JSON.stringify(job)], { cwd: project, stdio: "inherit" });
	assert.ok(readdirSync(join(out, "main")).some((f) => f.endsWith(".js") && readFileSync(join(out, "main", f), "utf8").includes("requestAdapter")), "WebGPU is missing");
	console.log("an app gets WebGPU only when it uses it: ok");

	writeFileSync(join(project, "src/main/index.ts"), 'import { AsyncLocalStorage } from "node:async_hooks"; import { Buffer } from "node:buffer"; import { PassThrough } from "node:stream"; import { serve } from "dominion/server"; console.log(new AsyncLocalStorage(), Buffer.from("a"), PassThrough, serve, process.platform);');
	execFileSync(process.execPath, [join(here, "build.mjs"), JSON.stringify(job)], { cwd: project, stdio: "inherit" });
	const served = readFileSync(join(out, "main/index.js"), "utf8");
	assert.ok(!/(?:from|import)\s*["'`](?:node:)?(?:async_hooks|buffer|stream)["'`]/.test(served), "a module of Node.js is left in the main script");
	assert.ok(/^globalThis\.process\s*\?\?=/.test(served), "the main script needs `process` before a framework's server reads it");
	console.log("a server's imports of Node.js get the SDK's stand-ins: ok");

	// A view that names a server: the build gives the server its requests before the app's own script runs.
	mkdirSync(join(project, "src/view/built"), { recursive: true });
	writeFileSync(join(project, "src/view/built/server.js"), 'export default { fetch: () => new Response("THE SERVER ANSWERS") };');
	writeFileSync(join(project, "src/main/index.ts"), 'console.log("THE APP STARTS");');
	const withServer = { ...job, views: { ...job.views, main: { ...job.views.main, server: "built/server.js" } } };
	execFileSync(process.execPath, [join(here, "build.mjs"), JSON.stringify(withServer)], { cwd: project, stdio: "inherit" });
	const wired = readdirSync(join(out, "main")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(out, "main", f), "utf8")).join("\n");
	assert.ok(wired.includes("THE SERVER ANSWERS") && wired.includes("registerSchemesAsPrivileged"), "the server is not in the main script");
	const index = readFileSync(join(out, "main/index.js"), "utf8");
	assert.ok(index.indexOf("THE SERVER ANSWERS") < index.indexOf("THE APP STARTS"), "the server must be in place before the app's own script runs");
	console.log("a view's server is wired by the build: ok");

	writeFileSync(join(project, "src/main/index.ts"), 'import { utilityProcess } from "electron"; utilityProcess.fork("/x.js");');
	execFileSync(process.execPath, [join(here, "build.mjs"), JSON.stringify(job)], { cwd: project, stdio: "inherit" });
	assert.ok(main().includes("utilityChild.js"), "the child's script is missing");
	const child = readFileSync(join(out, "main/utilityChild.js"), "utf8");
	assert.ok(child.includes("dominion:message") && !/from\s*"\./.test(child), "the child's script must stand alone");
	console.log("a main process with electron gets the utility process's script: ok");
} finally {
	rmSync(project, { recursive: true, force: true });
}
