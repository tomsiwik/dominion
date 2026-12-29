import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bundle, compare, format, list, pool, print, runCase } from './harness/run.ts'
import { expected } from './expected.ts'

const cases = list(), [ref, got] = await Promise.all([bundle('react-dom'), bundle('dominion')])
const results = await pool(cases, async c => compare(...await Promise.all([runCase(ref, c.file, c.name, 'react-dom'), runCase(got, c.file, c.name, 'dominion')])))
cases.forEach((c, i) => {
  const name = `${c.file}: ${c.name}`, diffs = results[i], known = expected[name]
  test(name, () => {
    if (known) assert.equal(print(diffs), known.print, `the expected difference changed (${known.reason})\n${diffs.map(d => format(d)).join('\n')}`)
    else assert.ok(!diffs.length, '\n' + diffs.map(d => format(d)).join('\n'))
  })
})
test('every expected difference names a case', () => assert.deepEqual(Object.keys(expected).filter(k => !cases.some(c => `${c.file}: ${c.name}` === k)), []))
