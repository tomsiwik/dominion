import { readFileSync, readdirSync } from 'node:fs'
import { compile } from '@tailwindcss/node'
import { find, LIGHT, parse, styleAll } from '../scripts/bench-dom.ts'
import { compileCss, type CompiledSheet } from '../src/compile.ts'
import { createStyler, type Env } from '../src/runtime.ts'

export * from '../scripts/bench-dom.ts'

/** Compiles CSS, styles markup and returns a lookup by class or tag. */
export function style(css: string, html: string, change: Partial<Env> = {}) {
  const all = styleAll(createStyler([compileCss(css)], Object.assign({}, LIGHT, change)), parse(html))
  return (name: string, nth = 0) => find(all, name, nth)
}

const EXAMPLE = new URL('../../../examples/tanstack-start/src/', import.meta.url)
export async function exampleCss(): Promise<string> {
  const tw = await compile(readFileSync(new URL('styles.css', EXAMPLE), 'utf8'), { base: EXAMPLE.pathname, onDependency() {} })
  const files = readdirSync(EXAMPLE, { recursive: true }).map(String).filter(f => f.endsWith('.tsx'))
  return tw.build([...new Set(files.flatMap(f => readFileSync(new URL(f, EXAMPLE), 'utf8').split(/[\s"'`]+/)))])
}
export async function tailwind(classes: string): Promise<CompiledSheet> {
  const tw = await compile('@import "tailwindcss";', { base: new URL('..', import.meta.url).pathname, onDependency() {} })
  return compileCss(tw.build(classes.split(/\s+/)))
}
