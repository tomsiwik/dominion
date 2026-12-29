// Reads src/electron.d.ts and writes src/api.gen.ts (what is missing) and docs/PARITY.md.
// `node scripts/parity.ts --check` writes nothing and fails if either file is out of date.
import ts from 'typescript'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { status } from '../parity.ts'

const root = new URL('..', import.meta.url).pathname
type Process = 'main' | 'renderer' | 'shared' | 'utility'
type Kind = 'constructor' | 'method' | 'property' | 'event'
export interface Api { id: string; kind: Kind; name: string; static: boolean; type?: string }
export interface Module { name: string; process: Process; emitter: boolean; parent?: string; apis: Api[] }

const file = ts.createSourceFile('electron.d.ts', readFileSync(root + 'src/electron.d.ts', 'utf8'), ts.ScriptTarget.Latest, true)
const namespace = (statements: readonly ts.Statement[], name: string) =>
  ((statements.find(s => ts.isModuleDeclaration(s) && s.name.text === name) as ts.ModuleDeclaration).body as ts.ModuleBlock).statements
const electron = namespace(file.statements, 'Electron')

type Decl = ts.ClassDeclaration | ts.InterfaceDeclaration
const decls = new Map<string, Decl>()
for (const s of electron) {
  // Structures and option bags are types only. Modules and classes link to their own documentation page.
  if ((ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s)) && /Docs: \S+\/docs\/api\/(?!structures\/)/.test(s.getFullText())) decls.set(s.name!.text, s)
}

/** Where each type is available, and the constant that holds it, such as app for App. */
const where = new Map<string, Process>()
const constant = new Map<string, string>()
/** The values each namespace exports. */
export const exported: Record<string, string[]> = {}
for (const [ns, process] of [['Common', 'shared'], ['Main', 'main'], ['Renderer', 'renderer'], ['Utility', 'utility']] as const) {
  exported[ns] = []
  for (const s of namespace(electron, ns)) {
    if (ts.isClassDeclaration(s)) exported[ns].push(s.name!.text)
    if (ts.isVariableStatement(s)) {
      const d = s.declarationList.declarations[0]
      exported[ns].push(d.name.getText())
      constant.set(d.type!.getText().replace('typeof ', ''), d.name.getText())
    } else {
      const name = (s as ts.ClassDeclaration).name?.text
      if (name && decls.has(name) && !where.has(name)) where.set(name, process)
    }
  }
}
/** Classes go by their own name, single objects by the constant's. */
const nameOf = (type: string) => ts.isClassDeclaration(decls.get(type)!) ? type : constant.get(type) ?? type

function read(type: string, name: string, decl: Decl, process: Process): Module {
  const parents = decl.heritageClauses?.flatMap(h => h.types.map(t => t.expression.getText())) ?? []
  const apis = new Map<string, Api>()
  const add = (a: Omit<Api, 'id'>) => {
    // Static members of session, webContents and so on are reached through the constant.
    const owner = a.static ? constant.get(type) ?? name : name
    const id = a.kind === 'constructor' ? `new ${name}` : a.kind === 'event' ? `${name} '${a.name}'` : `${owner}.${a.name}`
    const old = apis.get(id)
    if (old && old.static !== a.static) throw new Error(`${id} is both static and not`)
    apis.set(id, { id, ...a })
  }
  for (const m of decl.members) {
    const isStatic = ts.canHaveModifiers(m) && !!ts.getModifiers(m)?.some(x => x.kind === ts.SyntaxKind.StaticKeyword)
    if (ts.isConstructorDeclaration(m)) add({ kind: 'constructor', name: 'constructor', static: true })
    else if (ts.isMethodDeclaration(m) || ts.isMethodSignature(m)) {
      const method = m.name.getText(), first = m.parameters[0]?.type
      if (/^(on|off|once|addListener|removeListener)$/.test(method)) {
        if (first && ts.isLiteralTypeNode(first)) { add({ kind: 'event', name: (first.literal as ts.StringLiteral).text, static: false }); continue }
        if (first?.getText().includes('symbol')) continue // the generic overload of process
      }
      add({ kind: 'method', name: method, static: isStatic })
    } else if (ts.isPropertyDeclaration(m) || ts.isPropertySignature(m)) {
      const text = m.type!.getText().replace('Electron.', ''), base = text.replace('typeof ', '')
      // A property of another platform, or of a utility process, is undefined, as in Electron.
      const elsewhere = ts.getJSDocTags(m).some(x => x.tagName.text === 'platform' && !String(x.comment).includes('darwin'))
      add({ kind: 'property', name: m.name.getText(), static: isStatic, type: decls.has(base) && !elsewhere && where.get(base) !== 'utility' ? (text === base ? '' : '&') + nameOf(base) : undefined })
    } else throw new Error(`Unknown member ${m.getText()}`)
  }
  return { name, process, emitter: parents.some(p => p.endsWith('EventEmitter')), parent: parents.find(p => decls.has(p)), apis: [...apis.values()] }
}

export const modules: Module[] = [...decls].map(([type, d]) => {
  if (!where.has(type)) throw new Error(`${type} is in no process`)
  return read(type, nameOf(type), d, where.get(type)!)
})
modules.push(read('Process', 'process', namespace(file.statements, 'NodeJS')[0] as ts.InterfaceDeclaration, 'shared'))
modules.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))

const known = new Set(modules.flatMap(m => m.apis.map(a => a.id)))
/** Names listed in api(`...`), which each test calls with what it covers. */
const tested = new Set(globSync(root + 'tests/*.test.ts').flatMap(f =>
  [...readFileSync(f, 'utf8').matchAll(/\bapi\(`([^`]+)`/g)].flatMap(m => m[1].split(',').map(s => s.trim()).filter(Boolean))))
const problems = [
  ...Object.keys(status).filter(k => !known.has(k)).map(k => `parity.ts: ${k} is not an Electron API`),
  ...Object.keys(status).filter(k => !tested.has(k)).map(k => `parity.ts: ${k} has no test`),
  ...[...tested].filter(k => !(k in status)).map(k => `tests: ${k} is not in parity.ts`),
]
if (problems.length) throw new Error(problems.join('\n'))

function table(process: Process): string {
  const out: string[] = []
  for (const m of modules) {
    if (m.process !== process || m.name === 'WebviewTag') continue
    const list = (s: boolean) => m.apis
      .filter(a => a.static === s && (a.kind === 'method' || a.kind === 'property') && !(a.id in status))
      .map(a => a.kind === 'method' ? a.name : `=${a.name}${a.type ? ':' + a.type : ''}`)
    const spec = [m.emitter && '*', m.parent && '<' + m.parent, ...list(false)].filter(Boolean).join(' ')
    if (spec) out.push(`  ${m.name}: '${spec}',`)
    if (list(true).length) out.push(`  '${m.name}#': '${list(true).join(' ')}',`)
  }
  return `export const ${process}Stubs: Table = {\n${out.join('\n')}\n}\n`
}
const gen = `// Written by scripts/parity.ts from electron.d.ts and parity.ts. Do not edit.
import type { Table } from './stubs.ts'

${table('shared')}
${table('main')}
${table('renderer')}`

const count = (list: Api[]) => {
  const full = list.filter(a => status[a.id] === true).length, partial = list.filter(a => typeof status[a.id] === 'string').length
  return { full, partial, missing: list.length - full - partial, total: list.length }
}
const row = (cells: unknown[]) => `| ${cells.join(' | ')} |`
const numbers = (list: Api[]) => Object.values(count(list))
const all = modules.flatMap(m => m.apis)
const kinds: [Kind, string][] = [['constructor', 'Constructors'], ['method', 'Methods'], ['property', 'Properties'], ['event', 'Events']]
const started = modules.filter(m => m.apis.some(a => a.id in status))
const names = (list: Api[]) => list.map(a => '`' + a.id + '`').join(', ')

const md = `# Electron parity

Written by \`packages/electron/scripts/parity.ts\` from the types of Electron ${/Electron (\S+)/.exec(file.text)![1]}. Do not edit. What is implemented is declared in \`packages/electron/parity.ts\`, and the script refuses an entry that no test names.

Every module, class, method and property exists. A missing method or constructor throws an \`Error\` with the code \`ERR_DOMINION_NOT_IMPLEMENTED\` when called. Reading a missing property gives \`undefined\`, or an object of the documented type if it holds one, and setting it throws. A listener for a missing event is accepted and never called.

\`WebviewTag\` is a DOM element and has no runtime object. There is no utility process, so its modules are typed only.

## Totals

| | Implemented | Partial | Missing | Total |
| --- | ---: | ---: | ---: | ---: |
${kinds.map(([k, title]) => row([title, ...numbers(all.filter(a => a.kind === k))])).join('\n')}
${row(['All', ...numbers(all)])}

| Process | Implemented | Partial | Missing | Total |
| --- | ---: | ---: | ---: | ---: |
${(['main', 'renderer', 'shared', 'utility'] as const).map(p => row([p, ...numbers(modules.filter(m => m.process === p).flatMap(m => m.apis))])).join('\n')}

## Modules and classes

| Name | Process | Implemented | Partial | Missing | Total |
| --- | --- | ---: | ---: | ---: | ---: |
${modules.map(m => row(['`' + m.name + '`', m.process, ...numbers(m.apis)])).join('\n')}

## Started modules

${started.map(m => {
  const full = m.apis.filter(a => status[a.id] === true), partial = m.apis.filter(a => typeof status[a.id] === 'string'), missing = m.apis.filter(a => !(a.id in status))
  return [`### ${m.name}`,
    full.length && `Implemented: ${names(full)}`,
    partial.length && `| Partial | What differs |\n| --- | --- |\n${partial.map(a => row(['`' + a.id + '`', status[a.id]])).join('\n')}`,
    missing.length && `Missing: ${names(missing)}`].filter(Boolean).join('\n\n')
}).join('\n\n')}

## Not started

${modules.filter(m => !started.includes(m) && m.apis.length).map(m => `- \`${m.name}\`: ${names(m.apis)}`).join('\n')}
`

if (import.meta.main) {
  const outputs: [string, string][] = [[root + 'src/api.gen.ts', gen], [root + '../../docs/PARITY.md', md]]
  if (process.argv.includes('--check')) {
    const stale = outputs.filter(([f, s]) => readFileSync(f, 'utf8') !== s).map(([f]) => f)
    if (stale.length) { console.error(`Out of date: ${stale.join(', ')}. Run node scripts/parity.ts`); process.exit(1) }
  } else for (const [f, s] of outputs) writeFileSync(f, s)
  console.log(count(all))
}
