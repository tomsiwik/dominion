/** node sabotage.ts. Breaks react-dom in one way at a time and counts the cases that notice.
 *  A case that never fails here tests nothing. */
import { bundle, compare, list, pool, runCase } from './harness/run.ts'

const swap = (from: string | RegExp, to: string) => (src: string) => {
  const out = src.replaceAll(from as string, to)
  if (out === src) throw new Error('nothing to replace: ' + from)
  return out
}
const skip = (fn: string) => swap(new RegExp(`(\\n    function ${fn}\\([^{]*\\) \\{)`, 'g'), '$1 return;')

const breaks: Record<string, (src: string) => string> = {
  'attributes never update': skip('commitUpdate'),
  'attributes are never set': skip('setProp'),
  'text never updates': skip('commitTextUpdate'),
  'text is wrong from the start': src => swap(').createTextNode(', ').createTextNode("?" + ')(swap(/node\.textContent = text;/g, 'node.textContent = "?" + text;')(src)),
  'inserts go to the end': swap('before ? parent.insertBefore(tag, before) : parent.appendChild(tag)', 'parent.appendChild(tag)'),
  'stopPropagation is ignored': swap('event.isPropagationStopped()', 'false'),
  'no event handler runs': skip('executeDispatch'),
  'effects never run': skip('commitHookEffectListMount'),
  'effects are never cleaned up': skip('commitHookEffectListUnmount'),
  'refs are never set': skip('safelyAttachRef'),
  'refs are never cleared': skip('safelyDetachRef'),
  'suspended content stays visible': skip('hideInstance'),
  'controlled values are not restored': skip('restoreStateOfTarget'),
  'errors are not reported': swap(/(var on(?:Uncaught|Caught)Error = root\.on(?:Uncaught|Caught)Error)/g, 'return; $1'),
  'nested elements are lost': swap(/parent(Instance)?\.appendChild\(/g, '(() => {})('),
}

const cases = list(), ref = await bundle('react-dom')
const good = await pool(cases, c => runCase(ref, c.file, c.name, 'react-dom'))
const noticed = cases.map(() => [] as string[])
for (const [name, patch] of Object.entries(breaks)) {
  let dir: string
  try { dir = await bundle('react-dom', 'sabotage', patch) } catch (e) { console.log(`${name}: ${(e as Error).message.split('\n')[1] ?? e}`); process.exitCode = 1; continue }
  const runs = await pool(cases, c => runCase(dir, c.file, c.name, 'react-dom'))
  let n = 0
  runs.forEach((r, i) => { if (compare(good[i], r).length) { noticed[i].push(name); n++ } })
  console.log(`${String(n).padStart(4)} of ${cases.length} cases fail when ${name}`)
}
const blind = cases.filter((_, i) => !noticed[i].length)
console.log(blind.length ? `\nNever failed:\n${blind.map(c => `  ${c.file}: ${c.name}`).join('\n')}` : `\nEvery case failed at least once.`)
if (blind.length) process.exitCode = 1
