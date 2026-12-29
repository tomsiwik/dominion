// Links renderer.ts and what it imports into renderer.gen.ts: node src/electron/build.mjs. Run it after every change to them.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const modules = new Map();
function visit(path) {
	const id = relative(here, path);
	if (modules.has(id)) return id;
	modules.set(id, "");
	let source = readFileSync(path, "utf8");
	// Pages need the lists of their own modules only.
	if (id === "members.gen.ts") source = source.split("\n").filter((line) => !line.startsWith("\t") || /^\t(IpcRenderer|ContextBridge|WebFrame|WebUtils):/.test(line)).join("\n");
	const { outputText } = ts.transpileModule(source, {
		fileName: id,
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, removeComments: true },
	});
	const body = outputText.replace(/^"use strict";\n/, "").replace(/require\("(\.[^"]+)"\)/g, (_, to) => `require(${JSON.stringify(visit(join(dirname(path), to)))})`);
	modules.set(id, body);
	return id;
}
const entry = visit(join(here, "renderer.ts"));
const parts = [...modules].map(([name, body]) => `${JSON.stringify(name)}: (require, exports) => {\n${body}}`);
const script = `(() => {"use strict";
const modules = {${parts.join(",\n")}};
const loaded = {};
const require = (name) => {
	if (!loaded[name]) modules[name](require, loaded[name] = {});
	return loaded[name];
};
return require(${JSON.stringify(entry)});
})()`;
writeFileSync(join(here, "renderer.gen.ts"), `// Made by build.mjs from renderer.ts. Do not edit.

/** An expression: the module renderer.ts, with \`start\` and \`page\`. */
export const rendererScript = ${JSON.stringify(script)};
`);
console.log(`${script.length} characters`);
