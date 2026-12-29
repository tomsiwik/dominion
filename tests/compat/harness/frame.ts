/** The part of worker.ts that runs inside a Chromium frame. */
import { tree, visible } from './tree.ts'

const { i, file, name } = JSON.parse(decodeURIComponent(location.hash.slice(1)))
const g = globalThis as any, steps: any[] = [], log: string[] = []
const text = (e: any) => e?.message !== undefined ? `${e.name}: ${e.message}` : String(e)
history.replaceState(null, '', '/')
document.querySelectorAll('script').forEach(s => s.remove())
g.reportError = (e: unknown) => log.push('reportError ' + text(e))
addEventListener('unhandledrejection', e => { log.push('unhandledRejection ' + text(e.reason)); e.preventDefault() })
g.__compat = { log, snap(step: string) { steps.push({ name: step, tree: tree(document.documentElement), log: log.splice(0), visible: visible(document.body) }) } }
try {
  const m = await import(`/${file}.mjs`)
  document.body.replaceChildren()
  const t = new m.T()
  try { await m.cases[name](t) } catch (e) { log.push('case threw ' + text(e)) }
  await t.step('end')
  try { t.root.unmount() } catch (e) { log.push('unmount threw ' + text(e)) }
  await t.step('after unmount')
} catch (e) { steps.push({ name: 'load', tree: [], log: ['load failed ' + text(e)], visible: '' }) }
await fetch('/', { method: 'POST', body: JSON.stringify({ i, run: { steps, warnings: [] } }) })
parent.postMessage(i, '*')
