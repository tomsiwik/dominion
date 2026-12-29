/** Runs one case on one target, in a thread of its own. */
import { workerData, parentPort } from 'node:worker_threads'
import { runInThisContext } from 'node:vm'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tree, visible } from './tree.ts'
import { FakeCore } from './native.ts'

const { bundle, name, target } = workerData as { bundle: string; name: string; target: string }
const g = globalThis as any
export interface Step { name: string; tree: string[]; log: string[]; visible: string; native?: string; nativeErrors?: string[] }
const steps: Step[] = [], log: string[] = [], warnings: string[] = []
const text = (e: any) => e?.message !== undefined ? `${e.name}: ${e.message}` : String(e)

let core: FakeCore | undefined
if (target === 'dominion') {
  core = new FakeCore()
  g.__dominion = core.bridge
  for (const k of Object.getOwnPropertyNames(g)) if (!k.endsWith('Storage')) void g[k] // Node loads some of its globals late, and those need its URL
  // JavaScriptCore has none of these, so the runtime has to bring its own, as in an app.
  for (const k of ['Event', 'EventTarget', 'CustomEvent', 'MessageEvent', 'MessageChannel', 'MessagePort', 'setImmediate', 'FormData', 'localStorage', 'sessionStorage', 'navigator', 'URL', 'URLSearchParams'])
    delete g[k]
  runInThisContext(readFileSync(join(dirname(bundle), 'runtime.js'), 'utf8'), { filename: 'runtime.js' })
} else {
  (await import('./happy.ts')).install(g)
}
g.reportError = (e: unknown) => log.push('reportError ' + text(e))
process.on('uncaughtException', e => log.push('uncaughtException ' + text(e)))
process.on('unhandledRejection', e => log.push('unhandledRejection ' + text(e)))
for (const k of ['error', 'warn'] as const)
  console[k] = (...a: unknown[]) => { warnings.push(a.map(x => x instanceof Error ? text(x) : String(x)).join(' ').slice(0, 400)) }

/** Clicks where the element's text is drawn. The core only reports clicks on nodes that listen, or whose parents do. */
const tap = (el: any) => { if (!core!.clickText(el.textContent)) log.push(`the core has nothing to click at <${el.localName}>`) }

g.__compat = {
  log, tap: core && tap,
  snap(step: string) {
    const s: Step = { name: step, tree: tree(g.document.documentElement), log: log.splice(0), visible: visible(g.document.body) }
    if (core) { s.native = core.text(); s.nativeErrors = core.check() }
    steps.push(s)
  },
}

try {
  const m = await import(bundle)
  const t = new m.T()
  try { await m.cases[name](t) } catch (e) { log.push('case threw ' + text(e)) }
  await t.step('end')
  try { t.root.unmount() } catch (e) { log.push('unmount threw ' + text(e)) }
  await t.step('after unmount')
} catch (e) {
  steps.push({ name: 'load', tree: [], log: ['load failed ' + ((e as Error)?.stack ?? e)], visible: '' })
}
parentPort!.postMessage({ steps, warnings, ops: core?.ops.length })
setTimeout(() => process.exit(0), 50)
