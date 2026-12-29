/** JS time from a React update to its ops, for 1,000 rows. Started by bench/main.ts. */
import * as React from 'react'
import type { Runtime } from '../../runtime/src/core.ts'
import { createRoot, reconciler } from '../src/client.ts'
import { renderers } from '@dominion/dom'

const h = React.createElement
interface Row { id: number; label: string }
let next = 1
const rows = (n: number): Row[] => Array.from({ length: n }, () => ({ id: next, label: `row number ${next++}` }))
const Item = React.memo(({ row, on, pick }: { row: Row; on: boolean; pick(id: number): void }) =>
  h('div', { className: on ? 'row on' : 'row' }, h('span', { className: 'id' }, row.id), h('a', { onClick: () => pick(row.id) }, row.label), h('button', null, 'x')))
let set!: (f: (s: State) => State) => void
interface State { rows: Row[]; on: number }
function App() {
  const [s, change] = React.useState<State>({ rows: [], on: 0 })
  set = change
  const pick = React.useCallback((id: number) => change(s => ({ ...s, on: id })), [])
  return h('div', null, s.rows.map(row => h(Item, { key: row.id, row, on: row.id === s.on, pick })))
}

export function run(window: any, rt: Runtime, now: () => number, log: (s: string) => void, sent: { bytes: number; ops: number }) {
  const root = createRoot(window.document.body)
  reconciler.flushSyncFromReconciler(() => root.render(h(App)))
  const doc = window.document
  const step = (change: (s: State) => State) => {
    sent.bytes = sent.ops = 0
    const t0 = now()
    reconciler.flushSyncFromReconciler(() => set(change))
    const t1 = now()
    flush(doc)
    const t2 = now()
    return { react: t1 - t0, ops: t2 - t1, total: t2 - t0, bytes: sent.bytes, count: sent.ops }
  }
  const tests: Record<string, [(s: State) => State, ((s: State) => State)?]> = {
    'create 1,000': [s => ({ ...s, rows: rows(1000) }), s => ({ ...s, rows: [] })],
    'append 1,000': [s => ({ ...s, rows: s.rows.concat(rows(1000)) }), s => ({ ...s, rows: rows(1000) })],
    'update every 10th': [s => ({ ...s, rows: s.rows.map((r, i) => i % 10 ? r : { ...r, label: r.label + ' !' }) }), s => ({ ...s, rows: rows(1000) })],
    'select one': [s => ({ ...s, on: s.rows[500].id }), s => ({ ...s, on: 0, rows: s.rows.length === 1000 ? s.rows : rows(1000) })],
    'swap two': [s => { const r = s.rows.slice(); [r[1], r[998]] = [r[998], r[1]]; return { ...s, rows: r } }, s => ({ ...s, rows: s.rows.length === 1000 ? s.rows : rows(1000) })],
    'remove one': [s => ({ ...s, rows: s.rows.filter((_, i) => i !== 500) }), s => ({ ...s, rows: rows(1000) })],
    'clear': [s => ({ ...s, rows: [] }), s => ({ ...s, rows: rows(1000) })],
  }
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]
  log('step                 react ms   ops ms    total    first    ops      KB')
  for (const name in tests) {
    const [change, before] = tests[name], all: ReturnType<typeof step>[] = []
    for (let i = 0; i < 25; i++) { if (before) step(before); all.push(step(change)) }
    const f = (n: number) => n.toFixed(2).padStart(9), last = all[all.length - 1]
    const first = all[0].total
    log(name.padEnd(20) + f(mid(all.slice(5).map(x => x.react))) + f(mid(all.slice(5).map(x => x.ops))) + f(mid(all.slice(5).map(x => x.total))) + f(first) + String(last.count).padStart(7) + (last.bytes / 1024).toFixed(1).padStart(8))
  }
}
/** The microtask the renderer scheduled does the same. Running it here keeps it inside the measurement. */
function flush(doc: any) { for (const r of renderers) if (r.doc === doc) { r.flush(); (r as any).send?.() } }
