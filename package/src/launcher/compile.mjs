// Compiles TypeScript for development and tests: node compile.mjs ROOT OUT. ROOT/a/b.ts becomes OUT/a/b.ts.js.
// Types are removed and nothing is checked. Imports keep their .ts names, which the launcher maps.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";

const [root, out] = process.argv.slice(2);
let count = 0;
for (const name of readdirSync(root, { recursive: true })) {
	if (!name.endsWith(".ts") || name.endsWith(".d.ts") || name.includes("node_modules")) continue;
	const target = join(out, `${name}.js`);
	mkdirSync(dirname(target), { recursive: true });
	const { outputText, diagnostics } = ts.transpileModule(readFileSync(join(root, name), "utf8"), {
		fileName: name,
		reportDiagnostics: true,
		compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
	});
	for (const d of diagnostics) {
		console.error(`${name}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
		process.exitCode = 1;
	}
	writeFileSync(target, outputText);
	count++;
}
console.log(`compiled ${count} files`);
