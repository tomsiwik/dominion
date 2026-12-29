// Links page.js and what it imports from packages/ into page.gen.ts: node src/sdks/main/ui/build.mjs PACKAGES. Run it after every change to
// packages/dom, packages/css or packages/runtime. The app has no package folders, so the SDK carries the DOM along.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const packages = resolve(process.argv[2] ?? join(here, "../../../../../packages"));
const modules = new Map();
function find(from, name) {
	if (name.startsWith("../../../../../packages/")) return join(packages, name.slice(24));
	if (name.startsWith(".")) return join(dirname(from), name);
	const [, folder, sub] = /^@dominion\/([^/]+)(\/.*)?$/.exec(name) ?? [];
	if (!folder) throw new Error(`${from} imports ${name}`);
	const { exports: list, main } = JSON.parse(readFileSync(join(packages, folder, "package.json"), "utf8"));
	const to = typeof list === "string" ? list : list?.[sub ? `.${sub}` : "."] ?? main;
	return join(packages, folder, typeof to === "string" ? to : to.default);
}
function visit(path) {
	const id = path.startsWith(packages) ? relative(packages, path) : relative(here, path);
	if (modules.has(id)) return id;
	modules.set(id, "");
	if (!existsSync(path)) throw new Error(`no ${path}`);
	const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
		fileName: id,
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, removeComments: true, allowJs: true },
	});
	const body = outputText.replace(/^"use strict";\n/, "").replace(/require\("([^"]+)"\)/g, (_, to) => `require(${JSON.stringify(visit(find(path, to)))})`);
	modules.set(id, body);
	return id;
}
const entry = visit(join(here, "page.js"));
const parts = [...modules].map(([name, body]) => `${JSON.stringify(name)}: (require, exports) => {\n${body}}`);
writeFileSync(join(here, "page.gen.ts"), `// Made by build.mjs from page.js and packages/{dom,css,runtime}. Do not edit.
// @ts-nocheck
const modules: any = {${parts.join(",\n")}};
const loaded: any = {};
const require = (name: string) => {
	if (!loaded[name]) modules[name](require, loaded[name] = {});
	return loaded[name];
};
let entry: any;
/** page.js, which starts when it is first needed. */
export const page = (): any => entry ??= require(${JSON.stringify(entry)});
`);
console.log(`${modules.size} modules`);
