import { Worker } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { build, type Plugin } from 'esbuild'
import type { Step } from './worker.ts'

export type Target = 'react-dom' | 'dominion'
export interface Run { steps: Step[]; warnings: string[]; ops?: number }
export interface Diff { step: string; what: 'tree' | 'log' | 'native text' | 'ops' | 'steps'; want: string[]; got: string[] }

const dir = join(import.meta.dirname, '..')
const TIMEOUT = 15_000
export const files = readdirSync(join(dir, 'cases')).filter(f => f.endsWith('.tsx')).map(f => f.slice(0, -4)).sort()

/** `patch` edits react-dom's source on the way in. sabotage.ts uses it to prove that cases can fail. */
export async function bundle(target: Target, tag: string = target, patch?: (src: string) => string) {
  const outdir = join(dir, 'dist', tag)
  const plugin: Plugin = { name: 'compat', setup(b) {
    if (patch) b.onLoad({ filter: /react-dom-client\.development\.js$/ }, a => ({ contents: patch(readFileSync(a.path, 'utf8')), loader: 'js' }))
    // As in vite-plugin-vessel: the page uses the DOM classes that runtime.js created the document with.
    if (target === 'dominion') {
      b.onResolve({ filter: /^@dominion\/dom$/ }, () => ({ path: 'dom', namespace: 'shared' }))
      b.onLoad({ filter: /.*/, namespace: 'shared' }, () => ({ contents: 'module.exports = __dominion.shared.dom' }))
    }
    b.onResolve({ filter: /^case:/ }, a => ({ path: a.path.slice(5), namespace: 'case' }))
    b.onLoad({ filter: /.*/, namespace: 'case' }, a => ({ resolveDir: dir,
      contents: `export * from './cases/${a.path}.tsx'; export { T } from './harness/case.ts'` }))
  } }
  await build({
    entryPoints: files.map(f => ({ in: `case:${f}`, out: f })), outdir, outExtension: { '.js': '.mjs' },
    bundle: true, format: 'esm', platform: 'browser', target: 'esnext', jsx: 'automatic', logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"development"' }, conditions: ['development', 'browser', 'module'],
    alias: target === 'dominion' ? { 'react-dom/client': '@dominion/react/client', 'react-dom': '@dominion/react' } : {},
    plugins: [plugin],
  })
  if (target === 'dominion') await build({
    stdin: { resolveDir: dir, contents: `import * as dom from '@dominion/dom'\n__dominion.shared = { dom }\nimport '@dominion/runtime'` },
    outfile: join(outdir, 'runtime.js'), bundle: true, format: 'iife', platform: 'browser', target: 'esnext', logLevel: 'error',
  })
  return outdir
}

export function runCase(outdir: string, file: string, name: string, target: Target): Promise<Run> {
  return new Promise(resolve => {
    const w = new Worker(join(import.meta.dirname, 'worker.ts'), { workerData: { bundle: join(outdir, file + '.mjs'), name, target } })
    const done = (r: Run) => { clearTimeout(timer); w.terminate(); resolve(r) }
    const fail = (why: string) => done({ steps: [{ name: 'worker', tree: [], log: [why], visible: '' }], warnings: [] })
    const timer = setTimeout(() => fail(`timed out after ${TIMEOUT} ms`), TIMEOUT)
    w.on('message', done); w.on('error', e => fail('worker error ' + e)); w.on('exit', () => fail('worker exited early'))
  })
}

export async function pool<I, O>(items: I[], f: (i: I) => Promise<O>, size = Math.max(2, availableParallelism() >> 1)): Promise<O[]> {
  const out: O[] = []; let next = 0
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const i = next++; out[i] = await f(items[i]) } }))
  return out
}

/** Read from the source, so listing cases doesn't execute them. */
export const list = () => files.flatMap(file =>
  [...readFileSync(join(dir, 'cases', file + '.tsx'), 'utf8').matchAll(/^  '([^']+)': async t =>/gm)].map(m => ({ file, name: m[1] })))

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

export function compare(ref: Run, got: Run): Diff[] {
  const out: Diff[] = []
  const names = (r: Run) => r.steps.map(s => s.name)
  const crash = got.steps.filter(s => s.name === 'load' || s.name === 'worker').flatMap(s => s.log)
  if (!same(names(ref), names(got)) || crash.length) out.push({ step: '-', what: 'steps', want: names(ref), got: [...names(got), ...crash] })
  ref.steps.forEach((r, i) => {
    const g = got.steps[i]
    if (!g || g.name !== r.name) return
    if (!same(r.tree, g.tree)) out.push({ step: r.name, what: 'tree', want: r.tree, got: g.tree })
    if (!same(r.log, g.log)) out.push({ step: r.name, what: 'log', want: r.log, got: g.log })
    if (g.native !== undefined && g.native !== r.visible) out.push({ step: r.name, what: 'native text', want: [r.visible], got: [g.native] })
    if (g.nativeErrors?.length) out.push({ step: r.name, what: 'ops', want: [], got: g.nativeErrors })
  })
  return out
}

/** Only the lines that differ, after the last line they share. */
export function format(d: Diff, max = 14): string {
  const w = d.want, g = d.got
  let a = 0; while (a < w.length && a < g.length && w[a] === g[a]) a++
  let b = 0; while (b < w.length - a && b < g.length - a && w[w.length - 1 - b] === g[g.length - 1 - b]) b++
  const cut = (l: string[]) => l.length > max ? [...l.slice(0, max), `… ${l.length - max} more`] : l
  return [`  [${d.step}] ${d.what}`, ...(a ? [`      ${w[a - 1]}`] : []),
    ...cut(w.slice(a, w.length - b)).map(l => `    - ${l}`), ...cut(g.slice(a, g.length - b)).map(l => `    + ${l}`)].join('\n')
}

/** Identifies a set of differences, so an accepted one can't hide a new one. */
export const print = (diffs: Diff[]) => createHash('sha256').update(JSON.stringify(diffs)).digest('hex').slice(0, 10)
