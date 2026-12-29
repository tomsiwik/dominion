// node scripts/bench.ts, or run the bundled runBench in JavaScriptCore.
import { createStyler } from '../src/runtime.ts'
import type { CompiledSheet } from '../src/types.ts'
import { h, LIGHT, styleAll } from './bench-dom.ts'

const CELLS = ['flex items-center gap-4 px-4 py-2', 'w-1/2 text-sm font-semibold text-sea-ink no-underline', 'rounded-full border border-line bg-chip-bg px-3']

export function runBench(sheet: CompiledSheet, now: () => number, log: (s: string) => void) {
  const time = (name: string, setup: () => () => unknown) => {
    const runs: number[] = []
    for (let i = 0; i < 30; i++) {
      const f = setup(), t = now()
      f()
      runs.push(now() - t)
    }
    const first = runs[0]
    runs.sort((a, b) => a - b)
    log(`${name.padEnd(52)} first ${first.toFixed(2)} ms, median ${runs[15].toFixed(2)} ms`)
  }
  const rows = (row: (i: number) => string) => h('main', 'page-wrap', ...Array.from({ length: 1000 }, (_, i) =>
    h('div', row(i), h('a', CELLS[1]), h('span', CELLS[2]))))
  const styled = rows(() => CELLS[0])
  styled.children.forEach((r, i) => { r.style = { width: i } })
  const same = rows(() => CELLS[0]), unique = rows(i => `${CELLS[0]} row-${i}`)
  time('create the styler', () => () => createStyler([sheet], LIGHT))
  time('1,000 rows, 3 elements each, empty cache', () => { const s = createStyler([sheet], LIGHT); return () => styleAll(s, same) })
  time('the same rows again', () => { const s = createStyler([sheet], LIGHT); styleAll(s, same); return () => styleAll(s, same) })
  time('1,000 rows with a unique inline style, empty cache', () => { const s = createStyler([sheet], LIGHT); return () => styleAll(s, styled) })
  time('1,000 rows with a unique class each, empty cache', () => { const s = createStyler([sheet], LIGHT); return () => styleAll(s, unique) })
}

if (import.meta.main) {
  const { exampleCss } = await import('../test/dom.ts')
  const { compileCss } = await import('../src/compile.ts')
  const css = await exampleCss(), t = performance.now(), sheet = compileCss(css)
  console.log(`compile ${(performance.now() - t).toFixed(1)} ms, ${css.length} bytes of CSS to ${JSON.stringify(sheet).length} bytes of JSON, ${sheet.rules.length} rules`)
  runBench(sheet, () => performance.now(), console.log)
}
