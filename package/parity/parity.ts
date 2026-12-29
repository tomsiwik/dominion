// Compares Dominion with Electrobun's core functions and main-process SDK.
//   node package/parity/parity.ts                 writes MANIFEST.md and prints the totals
//   node package/parity/parity.ts --check         also fails while anything is missing
//   node package/parity/parity.ts --from <path>   rereads the names from an Electrobun checkout into electrobun.json
// "Implemented" needs both the code and a test that names it. Whether those tests pass is for `blood test` and the SDK tests to say.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url)), src = join(here, "../src");
type Names = { commit: string; core: string[]; sdk: string[] };

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name === "node_modules" || e.name.startsWith(".") ? []
    : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
}

/** Every value the SDK's index exports, with the public members of classes, namespaces and object literals. */
function sdk(index: string): string[] {
  const program = ts.createProgram([index], { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, types: [] });
  const checker = program.getTypeChecker(), file = program.getSourceFile(index);
  const out = new Set<string>(), root = file && checker.getSymbolAtLocation(file);
  if (!root) return [];
  const own = (s: ts.Symbol) => s.declarations?.some(d => !d.getSourceFile().fileName.includes("/typescript/lib/") && !d.getSourceFile().fileName.includes("node_modules")) ?? false;
  const hidden = (s: ts.Symbol) => s.name.startsWith("_") || s.name.startsWith("#") || s.name === "prototype" || (s.declarations ?? []).some(d =>
    ts.canHaveModifiers(d) && ts.getModifiers(d)?.some(m => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword));
  for (let s of checker.getExportsOfModule(root)) {
    const name = s.name;
    if (name === "default") continue;
    if (s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
    if (!(s.flags & (ts.SymbolFlags.Value | ts.SymbolFlags.ValueModule))) continue;
    out.add(name);
    const members = [...checker.getTypeOfSymbolAtLocation(s, file!).getProperties()];
    if (s.flags & ts.SymbolFlags.Class) members.push(...checker.getDeclaredTypeOfSymbol(s).getProperties());
    for (const m of members) if (own(m) && !hidden(m)) out.add(`${name}.${m.name}`);
  }
  return [...out].sort();
}

/** The exports of the entry points beside the index (`electrobun/main/ui`) that the index does not have, as `ui/signal`. */
function entries(root: string): string[] {
  const known = new Set(sdk(join(root, "index.ts"))), dir = join(root, "entries");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith(".ts")).sort()
    .flatMap(f => sdk(join(dir, f)).filter(n => !known.has(n)).map(n => `${f.slice(0, -3)}/${n}`));
}

const data = join(here, "electrobun.json"), from = process.argv.indexOf("--from");
if (from > 0) {
  const at = process.argv[from + 1], main = readFileSync(join(at, "package/src/core/main.zig"), "utf8");
  const head = readFileSync(join(at, ".git/HEAD"), "utf8").trim();
  const commit = head.startsWith("ref: ") ? readFileSync(join(at, ".git", head.slice(5)), "utf8").trim() : head;
  const core = [...main.matchAll(/^\s*(?:pub )?export fn (\w+)/gm)].map(m => m[1]);
  writeFileSync(data, JSON.stringify({ commit, core: [...new Set(core)].sort(), sdk: [...sdk(join(at, "package/src/sdks/main/index.ts")), ...entries(join(at, "package/src/sdks/main"))] }, null, 1) + "\n");
}
const names: Names = JSON.parse(readFileSync(data, "utf8"));
const na: Record<string, string> = existsSync(join(here, "na.json")) ? JSON.parse(readFileSync(join(here, "na.json"), "utf8")) : {};

const files = walk(src), read = (f: string) => readFileSync(f, "utf8");
const blood = files.filter(f => f.endsWith(".blood"));
const code = blood.filter(f => f.includes("/core/") && !f.endsWith("_tests.blood")).map(read).join("\n");
const bloodTests = blood.filter(f => f.endsWith("_tests.blood")).map(read).join("\n");
const tests = [...files, ...walk(join(here, "../../kitchen"))].filter(f => /\.test\.tsx?$/.test(f)).map(read).join("\n");
const index = join(src, "sdks/main/index.ts"), ours = new Set(existsSync(index) ? [...sdk(index), ...entries(dirname(index))] : []);

type Row = { name: string; state: "implemented" | "untested" | "missing" | "not applicable"; note: string };
const row = (name: string, built: boolean, tested: boolean): Row => na[name]
  ? { name, state: "not applicable", note: na[name] }
  : { name, state: !built ? "missing" : tested ? "implemented" : "untested", note: "" };
const word = (s: string) => new RegExp(`\\b${s.replace(/\$/g, "\\$")}\\b`);
const core = names.core.map(n => row(n, code.includes(`"${n}"`), bloodTests.includes(`"${n}"`)));
const api = names.sdk.map(n => row(n, ours.has(n), word(n.split(/[./]/).pop()!).test(tests)));

const count = (rows: Row[]) => Object.fromEntries(["implemented", "untested", "missing", "not applicable"].map(s => [s, rows.filter(r => r.state === s).length]));
const line = (title: string, rows: Row[]) => {
  const c = count(rows);
  return `${title}: ${rows.length} total, ${c.implemented} implemented, ${c.untested} untested, ${c.missing} missing, ${c["not applicable"]} not applicable`;
};
const table = (rows: Row[]) => "| Name | State | Reason |\n| --- | --- | --- |\n" + rows.map(r => `| \`${r.name}\` | ${r.state} | ${r.note} |`).join("\n");
const totals = [line("Core functions", core), line("SDK exports", api)];
writeFileSync(join(here, "MANIFEST.md"), `# Electrobun parity\n\nGenerated by \`parity.ts\` from Electrobun ${names.commit.slice(0, 7)}. Don't edit.\n\n${totals.join("\n\n")}\n\n## Core functions\n\n${table(core)}\n\n## SDK exports\n\n${table(api)}\n`);
console.log(totals.join("\n"));
const unknown = Object.keys(na).filter(n => !names.core.includes(n) && !names.sdk.includes(n));
if (unknown.length) console.log("na.json names nothing of Electrobun's:", unknown.join(", "));
if (process.argv.includes("--check")) process.exit([...core, ...api].some(r => r.state === "missing" || r.state === "untested") || unknown.length ? 1 : 0);
