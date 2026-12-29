/** node run.ts [--self] [--ref] [filter]. Compares @dominion/react with react-dom, or react-dom with itself. --ref prints react-dom's output. */
import { bundle, compare, format, list, pool, print, runCase, type Target } from './harness/run.ts'
import { expected } from './expected.ts'

const args = process.argv.slice(2), self = args.includes('--self'), filter = args.find(a => !a.startsWith('--'))
const other: Target = self ? 'react-dom' : 'dominion'
const cases = list().filter(c => !filter || `${c.file}: ${c.name}`.includes(filter))
const [ref, got] = await Promise.all([bundle('react-dom'), bundle(other)])
let failed = 0, known = 0
const results = await pool(cases, async c => { const [a, b] = await Promise.all([runCase(ref, c.file, c.name, 'react-dom'), runCase(got, c.file, c.name, other)]); return { c, a, b, diffs: compare(a, b) } })
for (const { c, a, diffs } of results) {
  if (args.includes('--ref')) for (const s of a.steps) console.log(`[${s.name}]`, s.visible, '\n  ' + s.log.join('\n  '), '\n' + s.tree.join('\n'))
  if (!diffs.length) continue
  const name = `${c.file}: ${c.name}`
  if (!self && expected[name]?.print === print(diffs)) { known++; continue }
  failed++
  console.log(`\n${name} (${print(diffs)})\n${diffs.slice(0, 4).map(d => format(d)).join('\n')}${diffs.length > 4 ? `\n  … ${diffs.length - 4} more differences` : ''}`)
}
console.log(`\n${results.length - failed - known}/${results.length} cases the same, ${known} differ as expected, ${failed} differ`)
process.exitCode = failed ? 1 : 0
