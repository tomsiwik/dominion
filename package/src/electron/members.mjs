// Lists what Electron's types have, for base.ts: node src/electron/members.mjs. Writes members.gen.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, "../../../packages/electron/src/electron.d.ts");
const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
const types = {};

function add(node) {
	const name = node.name.text;
	const of = (types[name] ??= { parent: "", methods: new Set(), props: new Set(), statics: new Set(), events: new Set() });
	of.isClass ||= ts.isClassDeclaration(node);
	const parent = node.heritageClauses?.[0]?.types[0]?.expression.getText().split(".").at(-1);
	if (parent && !/EventEmitter/.test(parent)) of.parent = parent;
	for (const m of node.members) {
		const key = m.name?.getText();
		if (!key || ts.isConstructorDeclaration(m)) continue;
		const fixed = ts.canHaveModifiers(m) && ts.getModifiers(m)?.some((x) => x.kind === ts.SyntaxKind.StaticKeyword);
		const event = m.parameters?.[0]?.name.getText() === "event" && m.parameters[0].type;
		if (event && ts.isLiteralTypeNode(event)) of.events.add(event.literal.text);
		else if (fixed) of.statics.add(key);
		else if (ts.isMethodDeclaration(m) || ts.isMethodSignature(m)) of.methods.add(key);
		else of.props.add(key);
	}
}
function visit(node) {
	if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) add(node);
	else ts.forEachChild(node, visit);
}
visit(source);

// Options, events and answers are plain objects. Only what an app can call needs a list.
const kept = Object.entries(types).filter(([, t]) => t.isClass || t.methods.size || t.statics.size || t.events.size).sort(([a], [b]) => a < b ? -1 : 1);
const lines = kept.map(([name, t]) => `\t${name}: ${JSON.stringify([t.parent, ...[t.methods, t.props, t.statics, t.events].map((s) => [...s].join(" "))])},`);
writeFileSync(join(here, "members.gen.ts"), `// Made by members.mjs from Electron's types (packages/electron/src/electron.d.ts, MIT). Do not edit.
/** Type: [parent, methods, properties, static methods, events], names separated by spaces. */
export const members: Record<string, readonly [string, string, string, string, string]> = {
${lines.join("\n")}
};
`);
console.log(`${kept.length} types`);
