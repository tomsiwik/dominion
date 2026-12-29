// Builds the main process and the views with the project's own Vite: node build.mjs JSON
// Vite reads the project's env files itself and puts only VITE_* names into the output.
import { cpSync, existsSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire, isBuiltin } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { project, out, sdk, main, views, mode } = JSON.parse(process.argv[2]);
const require = createRequire(join(project, "package.json"));
let vite;
try {
	vite = await import(pathToFileURL(require.resolve("vite")).href);
} catch (error) {
	if (error.code !== "MODULE_NOT_FOUND") throw error;
	console.error("Vite is not installed in this project. Add it to devDependencies and install.");
	process.exit(3);
}
const alias = [
	{ find: /^dominion\/main$/, replacement: join(sdk, "sdks/main/index.ts") },
	{ find: /^dominion\/view$/, replacement: join(sdk, "browser/index.ts") },
];
/** For the main process alone: a framework's server runs in it, and those import a little of Node. React renders to web streams there. */
const stood = /^(node:)?(async_hooks|buffer|stream)$/;
const server = [
	{ find: /^dominion\/server$/, replacement: join(sdk, "sdks/main/entries/server.ts") },
	...["async_hooks", "buffer", "stream"].map((name) => ({ find: new RegExp(`^(node:)?${name}$`), replacement: join(sdk, `sdks/main/node/${name}.ts`) })),
	{ find: /^react-dom\/server$/, replacement: "react-dom/server.edge" },
];
/** Electron's API, for the main process alone. */
const electron = { find: /^(electron|electron\/main|dominion\/electron)$/, replacement: join(sdk, "electron/index.ts") };
const production = mode !== "dev";
/** Loading these does nothing by itself, so an app without WebGPU and canvas goes without them.
 * The same goes for Node's modules, which the bundler's own helper imports without a use. */
const unused = /\/(ui-core\/canvas\/\w+|sdks\/main\/webgpuAdapter)\.ts$/;
const shared = { mode: production ? "production" : "development", logLevel: "warn", envPrefix: "VITE_" };

rmSync(out, { recursive: true, force: true });
// The views come first: the main process may import what a framework built beside its pages, such as its server.
for (const [name, view] of Object.entries(views)) {
	const root = resolve(project, view.root);
	const to = join(out, "views", name);
	if (view.output) {
		// The framework decides about its folders, so its own build runs, and the result is copied.
		const cwd = process.cwd();
		process.chdir(root);
		const builder = await vite.createBuilder({ ...shared, root });
		await builder.buildApp();
		process.chdir(cwd);
		cpSync(resolve(root, view.output), to, { recursive: true });
		if (view.index && view.index !== "index.html") renameSync(join(to, view.index), join(to, "index.html"));
	} else {
		await vite.build({ ...shared, root, envDir: project, base: "./", resolve: { alias }, build: { outDir: to, emptyOutDir: true, minify: production } });
	}
	// A framework that renders on its server writes no page: the main process answers for it.
	if (!view.output && !existsSync(join(to, "index.html"))) throw new Error(`The view "${name}" has no index.html`);
}
// Views with a server: a script before the app's own one gives each server its view's requests.
const servers = Object.entries(views).filter(([, view]) => view.server);
let entry = resolve(project, main), made;
if (servers.length) {
	const wiring = join(sdk, "electron/servedViews.ts");
	made = mkdtempSync(join(tmpdir(), "dominion-main-"));
	// In its own file, so that it has run before a server's script starts to load.
	writeFileSync(join(made, "claim.mjs"), `import { claimViews } from ${JSON.stringify(wiring)};\nclaimViews();\n`);
	writeFileSync(join(made, "servers.mjs"), [`import "./claim.mjs";`, `import { serveViews } from ${JSON.stringify(wiring)};`, ...servers.map(([, view], i) => `import s${i} from ${JSON.stringify(resolve(project, view.root, view.server))};`),
		`serveViews({ ${servers.map(([name], i) => `${JSON.stringify(name)}: s${i}`).join(", ")} });`].join("\n"));
	writeFileSync(join(made, "main.mjs"), `import "./servers.mjs";\nimport ${JSON.stringify(entry)};\n`);
	entry = join(made, "main.mjs");
}
await vite.build({
	...shared,
	root: project,
	configFile: false,
	resolve: { alias: [...alias, ...server, electron] },
	plugins: [{
		name: "dominion:no-node",
		enforce: "pre",
		resolveId(id, from) { if (isBuiltin(id) && !stood.test(id)) this.warn(`${from} imports ${id}, which the app's JavaScript runtime doesn't have`); },
	}, {
		// The launcher runs a utility process only from the app's own folder, so its first script goes in there.
		name: "dominion:preload",
		enforce: "pre",
		// The scripts for pages are strings, which the minifier leaves alone.
		transform(code, id) {
			if (!production || !vite.minifySync || id !== join(realpathSync(sdk), "preload/compiled.ts")) return;
			return { code: code.replace(/^(export const \w+ = )(".*");$/gm, (_, name, text) => `${name}${JSON.stringify(vite.minifySync("preload.js", JSON.parse(text)).code)};`), map: null };
		},
	}, {
		name: "dominion:utility-process",
		load(id) { if (id === join(realpathSync(sdk), "electron/utilityProcess.ts")) this.emitFile({ type: "chunk", id: join(sdk, "electron/utilityChild.mjs"), fileName: "utilityChild.js" }); },
	}],
	ssr: { noExternal: true, target: "node" },
	build: {
		ssr: entry,
		outDir: join(out, "main"),
		minify: production,
		rollupOptions: { external: (id) => id.startsWith("dominion:") || id.startsWith("cottontail:") || isBuiltin(id) && !stood.test(id), output: { entryFileNames: "index.js", format: "es", banner: "globalThis.process ??= { env: {}, emit() {} };" }, treeshake: { moduleSideEffects: (id) => !unused.test(id) && !(isBuiltin(id) && !stood.test(id)) }, checks: { ineffectiveDynamicImport: false } },
	},
});
if (made) rmSync(made, { recursive: true, force: true });
