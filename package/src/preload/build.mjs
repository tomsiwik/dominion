// Links the two preload scripts into compiled.ts: node src/preload/build.mjs. Run it after every change in this folder.
// Every module becomes a function in one script, so nothing but what the code puts on `window` can be seen by a page.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));

function link(entry) {
	const modules = new Map();
	const visit = (name) => {
		if (modules.has(name)) return;
		modules.set(name, "");
		const { outputText } = ts.transpileModule(readFileSync(join(here, name), "utf8"), {
			fileName: name,
			compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, removeComments: true },
		});
		modules.set(name, outputText.replace(/^"use strict";\n/, ""));
		for (const [, id] of outputText.matchAll(/require\("\.\/([^"]+)"\)/g)) visit(id);
	};
	visit(entry);
	const parts = [...modules].map(([name, body]) => `"./${name}": (require, exports) => {\n${body}}`);
	return `(() => {"use strict";
const modules = {${parts.join(",\n")}};
const loaded = {};
const require = (name) => {
	if (!loaded[name]) modules[name](require, loaded[name] = {});
	return loaded[name];
};
require("./${entry}");
})();`;
}

writeFileSync(join(here, "compiled.ts"), `// Made by build.mjs from the files next to it. Do not edit.

/** For the app's own pages: RPC, encryption, drag regions, tags and events. */
export const preloadScript = ${JSON.stringify(link("index.ts"))};

/** For sandboxed pages: events only. */
export const preloadScriptSandboxed = ${JSON.stringify(link("index-sandboxed.ts"))};
`);
