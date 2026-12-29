import { Features, transform } from 'lightningcss'
import { parseSheet } from './parse.ts'
import type { CompiledSheet } from './types.ts'

export type { CompiledSheet } from './types.ts'

/**
 * Build time. lightningcss inlines nothing and drops nothing here: it reads the CSS once, so that a syntax error
 * is reported with its place, and the run-time parser does the rest. One parser means one set of rules for both.
 */
export function compileCss(css: string, filename = 'style.css', warn: (message: string) => void = () => {}): CompiledSheet {
  const { warnings } = transform({ filename, code: Buffer.from(css), errorRecovery: true, exclude: Features.Nesting })
  for (const w of warnings) warn(`${filename}:${w.loc.line}:${w.loc.column} ${w.message}`)
  return parseSheet(css)
}
