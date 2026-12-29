import { readFileSync, writeFileSync } from 'node:fs'
import { compileCss } from '../src/compile.ts'

const at = (p: string) => new URL('../src/' + p, import.meta.url)
export const generate = () => '// Generated from ua.css by scripts/ua.ts\nexport default ' + JSON.stringify(compileCss(readFileSync(at('ua.css'), 'utf8'), 'ua.css')) + '\n'
if (import.meta.main) writeFileSync(at('ua.ts'), generate())
