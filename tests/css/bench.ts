// node bench.ts file.css: size and speed of the run-time parser and the styler
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { parseSheet } from '../../packages/css/src/next/parse.ts'
import { createStyler } from '../../packages/css/src/next/runtime.ts'
import { CSSStyleSheet } from '../../packages/css/src/next/cssom.ts'
import { El, h, LIGHT } from '../../packages/css/scripts/bench-dom.ts'

const at = (p: string) => new URL('../../packages/css/src/next/' + p, import.meta.url).pathname
for (const [name, code] of [['styler', `export * from '${at('runtime.ts')}'`], ['+ parser', `export * from '${at('runtime.ts')}';export * from '${at('parse.ts')}'`], ['+ CSSOM, motion', `export * from '${at('runtime.ts')}';export * from '${at('cssom.ts')}';export * from '${at('motion.ts')}'`]]) {
  const r: any = await build({ logLevel: 'silent', configFile: false, plugins: [{ name: 'entry', resolveId: (id: string) => id === 'entry' ? '\0entry' : null, load: (id: string) => id === '\0entry' ? code : null }],
    build: { write: false, minify: true, target: 'esnext', lib: { entry: 'entry', formats: ['es'], fileName: 'x' }, rollupOptions: { input: 'entry', output: { minify: true } } } })
  const out = Buffer.from((Array.isArray(r) ? r[0] : r).output[0].code)
  console.log(`${name.padEnd(44)} ${out.length} bytes, ${gzipSync(out).length} gzipped`)
}
const css = readFileSync(process.argv[2], 'utf8')
const time = (name: string, make: () => () => unknown) => {
  const t: number[] = []
  for (let i = 0; i < 30; i++) { const f = make(), a = performance.now(); f(); t.push(performance.now() - a) }
  t.sort((a, b) => a - b)
  console.log(`${name.padEnd(44)} median ${t[15].toFixed(2)} ms, slowest ${t[29].toFixed(2)}`)
}
time(`parse ${css.length} bytes`, () => () => parseSheet(css))
time('insertRule, 1,000 times, one compile', () => () => { const s = new CSSStyleSheet(); for (let i = 0; i < 1000; i++) s.insertRule(`.c${i}{color:red;padding:${i}px}`, i); s._sheet() })
const sheet = parseSheet(css), CELLS = ['flex items-center gap-4 px-4 py-2', 'w-1/2 text-sm font-semibold no-underline', 'rounded-full border px-3']
const rows = (cls: (i: number) => string, style = false) => h('main', '', ...Array.from({ length: 1000 }, (_, i) => { const r = h('div', cls(i), h('a', CELLS[1]), h('span', CELLS[2])); if (style) r.style = { width: i }; return r }))
const walk = (s: ReturnType<typeof createStyler>, el: El, parent: any = null) => { const c = s.compute(el as any, parent); s.style(c); for (const k of el.children) walk(s, k, c) }
const same = rows(() => CELLS[0]), styled = rows(() => CELLS[0], true)
time('1,000 rows of 3, empty cache', () => { const s = createStyler([sheet], LIGHT); return () => walk(s, same) })
time('the same rows again', () => { const s = createStyler([sheet], LIGHT); walk(s, same); return () => walk(s, same) })
time('1,000 rows with a unique inline width', () => { const s = createStyler([sheet], LIGHT); return () => walk(s, styled) })
