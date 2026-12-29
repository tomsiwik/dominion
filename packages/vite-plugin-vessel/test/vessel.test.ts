import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBuilder } from 'vite'
import { vessel, type VesselOptions } from '../src/index.ts'
import { readHtml } from '../src/html.ts'
import { compile, isServerOnly } from '../src/vessel.ts'

function fixture(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vessel-')))
  cpSync(join(import.meta.dirname, '../fixture'), root, { recursive: true })
  symlinkSync(join(import.meta.dirname, '../node_modules'), join(root, 'node_modules'))
  return root
}
async function build(root: string, options: VesselOptions = {}): Promise<string> {
  const builder = await createBuilder({ root, configFile: false, logLevel: 'silent', plugins: [vessel(options)] })
  await builder.buildApp()
  return join(root, 'dist/dominion')
}

test('builds one classic script for each page, and no server code', async () => {
  const out = await build(fixture(), { pages: ['index.html', 'settings.html'] })
  assert.deepEqual(readdirSync(out).sort(), ['dominion.json', 'index.js', 'main.js', 'runtime.js', 'settings.js'])
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'dominion.json'), 'utf8')), {
    name: 'fixture', version: '1.2.3', main: 'main.js', runtime: 'runtime.js',
    pages: { 'index.html': 'index.js', 'settings.html': 'settings.js' },
  })
  for (const file of ['index.js', 'main.js', 'runtime.js', 'settings.js']) {
    const code = readFileSync(join(out, file), 'utf8')
    new Function(code) // A classic script: import, export or import.meta would not parse.
    assert.doesNotMatch(code, /\bimport\s*\(|hunter2/)
  }
  const page = readFileSync(join(out, 'index.js'), 'utf8')
  assert.match(page, /loaded later/)
  assert.match(page, /_box_/)
  assert.match(page, /__dominion\.shared\.dom/) // One copy of the DOM classes, or instanceof fails.
})

test('a server-only import outside load() fails the build and names both files', async () => {
  const root = fixture()
  writeFileSync(join(root, 'index.html'), '<script type="module" src="/src/leak.ts"></script>')
  await assert.rejects(build(root), /Server-only dependency reached a page. src\/leak\.ts → \.\/db\.server/)
})

test('a Node module without a replacement fails the build', async () => {
  const root = fixture()
  writeFileSync(join(root, 'electron/main.ts'), "import { spawn } from 'node:child_process'; spawn('ls')")
  await assert.rejects(build(root), /Dominion has no Node, so node:child_process is not available/)
})

test("compiles with Vessel's settings", async () => {
  const { code } = await compile('export default function A(p: { n?: number }) { return <b>{p.n}</b> }', 'src/a.tsx', false, false)
  assert.match(code, /from "react\/jsx-runtime"/)
  const refreshed = await compile('export function A() { return <b /> }', 'src/a.tsx', false, true)
  assert.match(refreshed.code, /__blessRefresh\?\.register\(A/)
  assert.ok(isServerOnly('src/db.server.ts') && !isServerOnly('src/db.ts'))
})

test('reads the markup of an HTML page', () => {
  const page = readHtml(`<!doctype html><html class="dark"><head><meta charset="utf-8"><title>A &amp; B</title>
    <link rel="stylesheet" href="/a.css"></head><body data-x='1'><div id="root"><br><p>Hi</p></div><p>Bye</p>
    <script type="module" src="./m.tsx"></script></body></html>`)
  assert.deepEqual(page, {
    title: 'A & B', html: { class: 'dark' }, body: { 'data-x': '1' },
    markup: { head: '<meta charset="utf-8">', body: '<div id="root"><br><p>Hi</p></div><p>Bye</p>' },
    styles: [{ src: '/a.css' }], scripts: [], modules: [{ src: './m.tsx' }],
  })
})
