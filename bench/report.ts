// node report.ts <result.json>  Writes the results table between the markers in docs/BENCHMARKS.md.
// Times, CPU and memory from a provisional run are refused. App size does not depend on load, so it is kept.
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const file = process.argv[2]
if (!file) throw new Error('usage: node report.ts results/<file>.json')
const data = JSON.parse(readFileSync(file, 'utf8'))
const good = data.results.filter((r: any) => !r.discarded)
const doc = join(import.meta.dirname, '../docs/BENCHMARKS.md')

type Get = (r: any) => number | null | undefined
interface Cell { mid: number; text: string }
const show = (n: number) => n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2)
function cell(values: number[]): Cell | null {
  if (!values.length) return null
  const v = values.toSorted((a, b) => a - b), h = v.length >> 1
  const mid = v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2
  return { mid, text: v.length === 1 ? show(mid) : `${show(mid)} (${show(v[0])} to ${show(v.at(-1)!)})` }
}
function pick(side: string, app: string, kind: string, get: Get): Cell | null {
  if (data.provisional) return null
  const all = good.filter((r: any) => r.side === side && r.app === app && r.kind === kind).map(get)
  const found = all.filter((n: unknown) => typeof n === 'number')
  const c = cell(found)
  // Event Timing leaves out clicks under 16 ms, so a median of the rest would be too high: say how many there are.
  if (c && found.length < all.length) c.text += `, ${found.length} of ${all.length} runs`
  return c
}

const lines: string[] = []
/** Lower is better in every row. */
function row(name: string, e: Cell | null, d: Cell | null) {
  const winner = !e || !d ? '' : d.mid < e.mid ? `Dominion, ${(e.mid / d.mid).toFixed(1)}x` : d.mid > e.mid ? `Electron, ${(d.mid / e.mid).toFixed(1)}x` : 'tie'
  lines.push(`| ${name} | ${e?.text ?? ''} | ${d?.text ?? ''} | ${winner} |`)
}
const both = (name: string, app: string, kind: string, get: Get, electron: Get = get) =>
  row(name, pick('electron', app, kind, electron), pick('dominion', app, kind, get))

const MB = 1e6
const apps = ['hello', 'rows', 'start'].filter((a) => data.sizes.some((s: any) => s.app === a))
for (const app of apps) {
  const size = (side: string, key: string) => {
    const n = data.sizes.find((s: any) => s.side === side && s.app === app)?.[key]
    return n ? cell([n / MB]) : null
  }
  row(`${app}: app size, MB`, size('electron', 'bytes'), size('dominion', 'bytes'))
  row(`${app}: app size zipped, MB`, size('electron', 'zipped'), size('dominion', 'zipped'))
}
for (const app of apps) {
  both(`${app}: start to first frame, ms`, app, 'open', (r) => r.firstFrameMs)
  both(`${app}: the same, Electron stopped at its main-thread paint, ms`, app, 'open', (r) => r.firstFrameMs, (r) => r.firstPaintMs)
  both(`${app}: memory, footprint, MB`, app, 'open', (r) => r.memory?.footprint / MB)
  both(`${app}: memory, summed RSS, MB`, app, 'open', (r) => r.memory?.rss / MB)
  both(`${app}: idle CPU, % of one core`, app, 'open', (r) => r.idle?.cpuPercent)
}
if (apps.includes('rows')) {
  both('rows: footprint with 1,000 rows, MB', 'rows', 'rows1k', (r) => r.memory?.footprint / MB)
  both('rows: summed RSS with 1,000 rows, MB', 'rows', 'rows1k', (r) => r.memory?.rss / MB)
  const names: Record<string, string> = {
    create1k: 'create 1,000', replace1k: 'replace 1,000', update10th: 'update every 10th of 1,000', select: 'select', swap: 'swap', remove: 'remove',
    append1k: 'append 1,000 to 1,000', clear1k: 'clear 1,000', create10k: 'create 10,000', clear10k: 'clear 10,000',
  }
  const step = (name: string, key: string): Get => (r) => r.steps?.find((s: any) => s.step === name)?.[key]
  for (const s of data.measuredSteps) both(`rows: ${names[s]}, ms`, 'rows', 'ops', step(s, 'ms'))
  for (const s of data.measuredSteps) both(`rows: ${names[s]}, Electron to presentation (8 ms steps), ms`, 'rows', 'ops', step(s, 'ms'), step(s, 'presentedMs'))
}

const m = data.machine
const table = `Source: \`bench/results/${basename(file)}\`, ${data.startedAt}. ${m.cpu}, ${m.cores} cores, ${m.memoryGB} GB, macOS ${m.macos}, ${m.power}, 1-minute load at most ${data.maxLoad.toFixed(1)}. Electron ${data.versions.electron}. ${data.discarded} runs discarded.
${data.provisional ? `\nThis run is provisional (the load limit is ${data.loadLimit}), so only app size is shown. The other rows are empty until a run on a quiet machine.\n` : ''}${data.provisional ? '' : `\nMedian (min to max) of ${data.runs} runs. Lower is better.\n`}
| Measure | Electron | Dominion | Lower |
| --- | --- | --- | --- |
${lines.join('\n')}`
const text = readFileSync(doc, 'utf8')
const [a, b] = ['<!-- results -->', '<!-- /results -->'].map((mark) => text.indexOf(mark))
if (a < 0 || b < 0) throw new Error('docs/BENCHMARKS.md has no results markers')
writeFileSync(doc, `${text.slice(0, a)}<!-- results -->\n${table}\n${text.slice(b)}`)
console.log(`wrote ${doc}`)
