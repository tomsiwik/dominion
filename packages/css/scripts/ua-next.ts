import { readFileSync, writeFileSync } from 'node:fs'
import { parseSheet } from '../src/next/parse.ts'

const at = (p: string) => new URL('../src/next/' + p, import.meta.url)
export const generate = () => '// Generated from ua.css by scripts/ua-next.ts\nexport default ' + JSON.stringify(parseSheet(readFileSync(at('ua.css'), 'utf8'))) + '\n'
if (import.meta.main) writeFileSync(at('ua.ts'), generate())
