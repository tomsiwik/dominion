import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import vm from 'node:vm'
import { createBuilder, type Plugin } from 'vite'
import { dominion, vessel } from '../src/index.ts'
import { readHtml } from '../src/html.ts'

async function build(files: Record<string, string>, plugins: Plugin[][] = [dominion()]): Promise<string> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'page-')))
  symlinkSync(join(import.meta.dirname, '../node_modules'), join(root, 'node_modules'))
  for (const [file, text] of Object.entries({ 'package.json': '{"name":"page"}', 'electron/main.ts': '', ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  const builder = await createBuilder({ root, configFile: false, logLevel: 'silent', plugins })
  await builder.buildApp()
  return join(root, 'dist/dominion')
}

/** Runs a page's script with just enough around it to see what it does. */
async function run(out: string): Promise<{ seen: unknown[]; sheets: string[]; html: string; errors: unknown[] }> {
  const seen: unknown[] = [], errors: unknown[] = [], sheets: string[] = []
  const element = () => ({ innerHTML: '', setAttribute() {} })
  const document = { documentElement: element(), head: element(), body: element(), title: '' }
  const context = vm.createContext({
    seen, document, URL, location: { href: 'file:///index.html' }, reportError: (e: unknown) => errors.push(e),
    Worker: class { constructor(url: URL | string) { seen.push('worker ' + new URL(url, 'file:///').pathname) } },
    __dominion: { rt: { ready: Promise.resolve(), loaded: () => seen.push('loaded') }, shared: { dom: { addStyleSheet: (sheet: unknown) => sheets.push(JSON.stringify(sheet)) } } },
  })
  vm.runInContext(readFileSync(join(out, 'index.js'), 'utf8'), context)
  await new Promise(done => setTimeout(done, 50))
  return { seen, sheets, html: document.body.innerHTML, errors }
}

test('inline and linked scripts and styles run in order', async () => {
  const page = await run(await build({
    'index.html': `<!doctype html><html><head><title>T</title><style>.a { color: #010203 }</style><link rel="stylesheet" href="/b.css"></head>
      <body><div id="app"></div><script type="module">import { n } from './n.ts'; seen.push('module ' + n)</script>
      <script type="module">throw new Error('one fails')</script><script type="module" src="./late.ts"></script>
      <script>seen.push('classic')</script><script type="x-shader/x-vertex" id="v">void main() {}</script></body></html>`,
    'b.css': '.b { color: #040506 }',
    'n.ts': 'export const n: number = 1',
    'late.ts': `const { more } = await import('./more.ts'); seen.push(await Promise.resolve(more))`,
    'more.ts': `export const more = 'split'`,
  }))
  assert.deepEqual(page.seen, ['classic', 'module 1', 'split', 'loaded'])
  assert.equal(page.errors.length, 1)
  assert.equal(page.sheets.length, 1)
  assert.ok(page.sheets[0].indexOf('.a') < page.sheets[0].indexOf('.b') || page.sheets[0].indexOf('"a"') < page.sheets[0].indexOf('"b"'))
  assert.match(page.html, /<script type="x-shader\/x-vertex" id="v">void main\(\) \{\}<\/script>/)
})

test("Vite's asset, worker, raw and shader imports", async () => {
  const out = await build({
    'index.html': '<img src="/pic.png"><img src="/kept.svg"><script type="module" src="/main.ts"></script>',
    'pic.png': 'png', 'public/kept.svg': '<svg/>', 'note.txt': 'note',
    'tint.wgsl': 'fn tint() {}',
    'work.ts': 'const n: number = 2; postMessage(n)',
    'box.module.css': '.box { color: #010203 }',
    'main.ts': `import url from './pic.png?url'; import raw from './note.txt?raw'; import tint from './tint.wgsl'
      import W from './work.ts?worker'; import styles from './box.module.css'
      seen.push(url, raw, tint, /box/.test(styles.box), new URL('./pic.png', import.meta.url).pathname)
      new Worker(new URL('./work.ts', import.meta.url), { type: 'module' }); new W()`,
  })
  const { seen, html, errors, sheets } = await run(out)
  assert.deepEqual(errors, [])
  const files = readdirSync(join(out, 'assets')).sort(), pic = files.find(f => f.endsWith('.png'))!, work = files.filter(f => f.endsWith('.js'))
  assert.deepEqual(seen, [`/assets/${pic}`, 'note', 'fn tint() {}', true, `/assets/${pic}`, ...seen.slice(5)])
  assert.match(String(seen[5]), /^worker \/assets\/work-.+\.js$/)
  assert.match(String(seen[6]), /^worker \/assets\/work-.+\.js$/)
  for (const file of work) new Function(readFileSync(join(out, 'assets', file), 'utf8')) // A classic script
  assert.equal(html, `<img src="/assets/${pic}"><img src="/kept.svg">`)
  assert.equal(sheets.length, 1)
})

test('vessel() leaves other frameworks alone', async () => {
  const jsx: Plugin = { name: 'solid', enforce: 'pre', transform: { filter: { id: /\.tsx$/ }, handler: code => code.replace('<b/>', '"compiled elsewhere"') } }
  const files = { 'index.html': '<script type="module" src="/main.tsx"></script>', 'main.tsx': 'const x: unknown = <b/>; seen.push(x)' }
  assert.deepEqual((await run(await build(files, [[jsx], vessel()]))).seen, ['compiled elsewhere', 'loaded'])
  assert.deepEqual((await run(await build({ ...files, 'package.json': '{"dependencies":{"react":"*"}}' }, [[jsx], vessel()]))).seen, ['compiled elsewhere', 'loaded'])
})

test('reads an HTML page', () => {
  const page = readHtml(`<html class="dark"><head><meta charset="utf-8"><title>A &amp; B</title></head><body data-x='1'>
    <!-- no --><noscript>off</noscript><p title="a > b">Hi</p><svg><use href="#i"/></svg><img srcset="/a.png 1x, /b.png 2x" src=''></body></html>`, url => '~' + url)
  assert.deepEqual([page.html, page.body, page.title, page.markup.head], [{ class: 'dark' }, { 'data-x': '1' }, 'A & B', '<meta charset="utf-8">'])
  assert.equal(page.markup.body, `<p title="a > b">Hi</p><svg><use href="#i"/></svg><img srcset="~/a.png 1x, ~/b.png 2x" src="">`)
})

test('escaped scripts mean the same', async () => {
  const source = `const tag = (s: TemplateStringsArray) => [s[0], s.raw[0]]
    seen.push('… “•” 😀', /[…-‧]+/.exec('a…•')![0], /😀{2}/u.test('😀😀'), \`…\${1}•\`, String.raw\`…\\n•\`, tag\`…\\t\`, { 'é…': 1 })`
  const out = await build({ 'index.html': '<p>…</p><script type="module" src="/main.ts"></script>', 'main.ts': source })
  const { seen, html, errors } = await run(out)
  assert.deepEqual(errors, [])
  assert.equal(html, '<p>…</p>')
  assert.equal(JSON.stringify(seen), JSON.stringify(['… “•” 😀', '…', true, '…1•', '…\\n•', ['…\t', '…\\t'], { 'é…': 1 }, 'loaded']))
})

test('strings and templates become ASCII', async () => {
  const out = await build({ 'index.html': '<p>…</p><script type="module">seen.push("“•”", `… ${1}`)</script>' })
  assert.doesNotMatch(readFileSync(join(out, 'index.js'), 'utf8'), /[^\x00-\x7f]/)
  assert.deepEqual((await run(out)).seen, ['“•”', '… 1', 'loaded'])
})

test('preload scripts stand alone, and pages have no IPC', async () => {
  const warnings: string[] = []
  const listen: Plugin = { name: 'listen', configResolved(config) { config.logger.warn = text => { warnings.push(text) } } }
  const files = {
    'index.html': '<script type="module" src="/main.ts"></script>',
    'electron/preload.ts': `import { contextBridge, ipcRenderer } from 'electron'; contextBridge.exposeInMainWorld('api', { go: () => ipcRenderer.invoke('go') })`,
    'main.ts': `import { webFrame } from 'electron'; seen.push(typeof webFrame)`,
  }
  const out = await build(files, [dominion(), [listen]])
  assert.doesNotMatch(readFileSync(join(out, 'preload.js'), 'utf8'), /__dominion\.shared/)
  assert.deepEqual(warnings, [])
  await assert.rejects(build({ ...files, 'main.ts': `import { ipcRenderer } from 'electron'; ipcRenderer.send('x')` }),
    /main\.ts uses ipcRenderer in a page\. .*contextBridge\.exposeInMainWorld\(\).*contextIsolation: false in vessel/)
  await build({ ...files, 'main.ts': `import { ipcRenderer } from 'electron'; ipcRenderer.send('x')` }, [dominion({ contextIsolation: false }), [listen]])
  assert.match(warnings.splice(0).join(), /main\.ts uses ipcRenderer in a page\. That works only in windows with webPreferences\.contextIsolation: false/)
  const css = { 'index.html': '', 'a.css': 'a { color: red }', 'electron/preload.ts': `import '../a.css'` }
  await assert.rejects(build(css), /preload script imports CSS/)
  await build(css, [dominion({ contextIsolation: false })])
})

test('checks a project behind a link too', async () => {
  const real = dirname(dirname(await build({ 'index.html': '<script type="module" src="/main.ts"></script>', 'main.ts': '' })))
  writeFileSync(join(real, 'main.ts'), `import './db.server'`)
  writeFileSync(join(real, 'db.server.ts'), '')
  symlinkSync(real, real + '-link')
  const builder = await createBuilder({ root: real + '-link', configFile: false, logLevel: 'silent', plugins: [dominion()] })
  await assert.rejects(builder.buildApp(), /Server-only dependency reached a page\. main\.ts/)
})
