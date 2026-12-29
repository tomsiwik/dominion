// node run.ts [--quick] [--no-build] [--runs N] [--apps hello,rows,start] [--sides electron,dominion]
// Interleaves both sides, writes bench/results/<time>.json. report.ts turns a result into docs/BENCHMARKS.md.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, totalmem } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { buildDominion, buildElectron, buildProbe, dist, exe, type App, type Side } from './build.ts'
import { dominionTrace, type Trace } from './dominion/trace.ts'
import { sizes } from './size.ts'
import { CREATE, MEASURED, STEPS, type Step } from './steps.ts'

const { values: opt } = parseArgs({ options: {
  quick: { type: 'boolean', default: false }, 'no-build': { type: 'boolean', default: false },
  runs: { type: 'string' }, apps: { type: 'string' }, sides: { type: 'string' },
} })
const runs = Number(opt.runs ?? (opt.quick ? 1 : 10))
/** Chromium's GPU process gives back about 170 MB in the first seconds, so memory read early would be unfair to Electron. */
const settleMs = opt.quick ? 5000 : 10_000
const idleMs = opt.quick ? 2000 : 5000
/** Above this 1-minute load average a run is provisional: other work competes for the 6 fast cores. */
const MAX_LOAD = 4

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()

interface Proc { pid: number; name: string; startedAt: number; footprint: number; rss: number; cpuMs: number; wakeups: number }
interface Probe { procs: Proc[]; window: { x: number; y: number; w: number; h: number } | null; covered: boolean; locked: boolean; asleep: boolean; displayHz: number; frontmost: boolean }
const probe = (pid: number): Probe => JSON.parse(sh(join(dist, 'probe'), [String(pid)]))

/** Why a run cannot count, or null. A covered or hidden window may be throttled. */
function unfit(p: Probe): string | null {
  if (p.locked || p.asleep) return 'display locked or asleep'
  if (!p.window) return 'window not on screen'
  if (p.window.w !== 1000 || p.window.h !== 800) return `window is ${p.window.w}x${p.window.h}, not 1000x800`
  if (p.covered) return 'window covered'
  return null
}

class Launch {
  readonly child: ChildProcess
  private readonly seen: Trace[] = []
  private readonly waiting: (() => void)[] = []
  private text = ''
  private exited = false

  constructor(side: Side, app: App, steps: Step[]) {
    const userData = join(dist, 'user-data', side, app) // kept between runs, so caches are warm as for a user
    mkdirSync(userData, { recursive: true })
    const env: Record<string, string> = { ...process.env as Record<string, string>, BENCH_STEPS: JSON.stringify(steps) }
    if (side === 'dominion') Object.assign(env, dominionEnv(steps))
    const read = side === 'dominion' ? dominionTrace(steps) : (line: string) => [JSON.parse(line)]
    this.child = spawn(exe(side, app), side === 'electron' ? [`--user-data-dir=${userData}`] : [], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    const feed = (chunk: Buffer) => {
      this.text += chunk
      const lines = this.text.split('\n')
      this.text = lines.pop()!
      for (const line of lines) if (line.startsWith('trace ')) this.seen.push(...read(line.slice(6)))
      this.wake()
    }
    this.child.stdout!.on('data', feed)
    this.child.stderr!.on('data', side === 'dominion' ? feed : () => {})
    this.child.on('error', () => { this.exited = true; this.wake() })
    this.child.on('exit', () => { this.exited = true; this.wake() })
  }
  private wake() { this.waiting.splice(0).forEach((f) => f()) }

  async until(name: string, ms: number): Promise<Trace> {
    const end = Date.now() + ms
    for (;;) {
      const error = this.seen.find((t) => t.name === 'error')
      if (error) throw new Error(String(error.message))
      const hit = this.seen.find((t) => t.name === name)
      if (hit) return hit
      if (this.exited) throw new Error(`exited before "${name}"`)
      if (Date.now() > end) throw new Error(`no "${name}" within ${ms} ms`)
      await new Promise<void>((done) => { this.waiting.push(done); setTimeout(done, 200) })
    }
  }
  all(name: string) { return this.seen.filter((t) => t.name === name) }
  async stop() {
    if (this.exited) return
    this.child.kill('SIGTERM')
    for (let i = 0; i < 20 && !this.exited; i++) await sleep(50)
    if (!this.exited) this.child.kill('SIGKILL')
    await sleep(100)
  }
}

/** Steps for DOMINION_AUTOMATION, see crates/dominion/automation.blood. The waits leave each step's frame time to finish. */
function dominionEnv(steps: Step[]): Record<string, string> {
  const file = join(dist, 'automation.json')
  const click = (to: Step['native']) => typeof to === 'string' ? { clickText: to } : { click: to }
  writeFileSync(file, JSON.stringify(steps.flatMap((s, i) => [{ wait: i ? 350 : 1500 }, click(s.native)])))
  return { DOMINION_TRACE: '1', ...(steps.length ? { DOMINION_AUTOMATION: file } : {}) }
}

const memory = (p: Probe) => ({
  footprint: p.procs.reduce((n, x) => n + x.footprint, 0),
  rss: p.procs.reduce((n, x) => n + x.rss, 0),
  processes: p.procs.map(({ name, footprint, rss }) => ({ name, footprint, rss })),
})
const cpu = (p: Probe) => p.procs.reduce((n, x) => n + x.cpuMs, 0)
const wakeups = (p: Probe) => p.procs.reduce((n, x) => n + x.wakeups, 0)

export type Kind = 'open' | 'ops' | 'rows1k'
interface Result { side: Side; app: App; kind: Kind; load: number; discarded: string | null; firstFrameMs?: number; [key: string]: unknown }
async function measure(side: Side, app: App, kind: Kind, long: boolean): Promise<Result> {
  const load = loadavg()[0]
  const steps = kind === 'open' ? [] : kind === 'rows1k' ? CREATE : STEPS
  const launch = new Launch(side, app, steps)
  const base = { side, app, kind, load }
  try {
    const first = await launch.until('first-frame', 20_000)
    const start = probe(launch.child.pid!)
    let bad = unfit(start) ?? (first.visible === false ? 'page hidden' : null)
    const out: Result = { ...base, discarded: null, window: start.window, first,
      // Both clocks start when the kernel created the main process.
      firstFrameMs: (first.sinceStart as number) ?? (first.at as number) - start.procs[0].startedAt,
      // Electron only: when its main thread had painted the frame, before the GPU process drew and presented it.
      firstPaintMs: first.paintTime ? (first.at as number) - (first.startTime as number) + (first.paintTime as number) - start.procs[0].startedAt : null,
      displayHz: start.displayHz, tookFocus: start.frontmost }
    if (kind === 'ops') {
      await launch.until('steps-done', 90_000)
      const done = launch.all('step')
      if (done.some((s) => s.visible === false)) bad ??= 'page hidden'
      out.steps = done.filter((s) => s.step)
      out.memoryAfter = memory(probe(launch.child.pid!))
    } else if (long) {
      if (kind === 'rows1k') await launch.until('steps-done', 20_000)
      await sleep(settleMs)
      const a = probe(launch.child.pid!), t = performance.now()
      out.memory = memory(a)
      await sleep(idleMs)
      const b = probe(launch.child.pid!), s = (performance.now() - t) / 1000
      out.idle = { cpuPercent: (cpu(b) - cpu(a)) / s / 10, wakeupsPerS: (wakeups(b) - wakeups(a)) / s }
    }
    bad ??= unfit(probe(launch.child.pid!))
    return { ...out, discarded: bad }
  } catch (e) {
    return { ...base, discarded: `failed: ${(e as Error).message}` }
  } finally {
    await launch.stop()
  }
}

const apps = (opt.apps?.split(',') ?? (opt.quick ? ['hello', 'rows'] : ['hello', 'rows', 'start'])) as App[]
let sides = (opt.sides?.split(',') ?? ['electron', 'dominion']) as Side[]
if (!opt['no-build']) {
  buildProbe()
  for (const app of apps) {
    if (sides.includes('electron')) await buildElectron(app)
    if (sides.includes('dominion')) try { buildDominion(app) } catch (e) { console.log(`dominion/${app} did not build: ${(e as Error).message}`) }
  }
}
const missing = sides.flatMap((s) => apps.filter((a) => !existsSync(exe(s, a))).map((a) => `${s}/${a}`))
if (missing.length) console.log('not built, skipped:', missing.join(', '))

const jobs = apps.flatMap((app): [App, Kind][] => app === 'rows' ? [[app, 'open'], [app, 'rows1k'], [app, 'ops']] : [[app, 'open']])
const startedAt = new Date()
const machine = {
  cpu: sh('sysctl', ['-n', 'machdep.cpu.brand_string']), cores: cpus().length, memoryGB: totalmem() / 2 ** 30,
  macos: `${sh('sw_vers', ['-productVersion'])} (${sh('sw_vers', ['-buildVersion'])})`, node: process.version,
  power: sh('pmset', ['-g', 'batt']).split('\n')[0].replace(/.*'(.*)'.*/, '$1'),
  lowPowerMode: /lowpowermode\s+1/.test(sh('pmset', ['-g'])), loadBefore: loadavg(),
}
const results: Result[] = []
for (const [app, kind] of jobs) {
  const failed = new Set<Side>()
  const ready = sides.filter((s) => !missing.includes(`${s}/${app}`))
  if (opt.quick && kind === 'rows1k') continue
  // Run 0 fills caches and does not count. The side that goes first alternates.
  for (let i = opt.quick && kind === 'ops' ? 1 : 0; i <= runs; i++) {
    for (const side of i % 2 ? [...ready].reverse() : ready) {
      if (failed.has(side)) continue
      // The warm-up skips the memory and idle part. A quick run does it once, for hello.
      const long = i > 0 && (!opt.quick || app === 'hello')
      let r = await measure(side, app, kind, long)
      if (r.discarded && i > 0) { results.push(r); r = await measure(side, app, kind, long) } // one retry
      if (i > 0) results.push(r)
      if (i > 0 && r.discarded?.startsWith('failed')) failed.add(side) // broken, not unlucky
      console.log(`${app} ${kind} ${i}/${runs} ${side}`, r.discarded ?? `first frame ${r.firstFrameMs?.toFixed(0)} ms, load ${r.load.toFixed(1)}`)
    }
  }
}
const good = results.filter((r) => !r.discarded)
const loads = results.map((r) => r.load)
const provisional = opt.quick || runs < 10 || machine.power !== 'AC Power' || machine.lowPowerMode || Math.max(...loads) > MAX_LOAD
const file = join(import.meta.dirname, 'results', `${startedAt.toISOString().replace(/[:.]/g, '-')}${provisional ? '-provisional' : ''}.json`)
mkdirSync(join(import.meta.dirname, 'results'), { recursive: true })
writeFileSync(file, JSON.stringify({
  startedAt, provisional, maxLoad: Math.max(...loads), loadLimit: MAX_LOAD, runs, quick: opt.quick, measuredSteps: MEASURED,
  machine: { ...machine, loadAfter: loadavg() }, versions: { electron: '45.8.2', react: '19.3.1' },
  sizes: sizes(sides, apps, !opt.quick), discarded: results.length - good.length, results,
}, null, 1))
console.log(`${good.length} runs, ${results.length - good.length} discarded, max load ${Math.max(...loads).toFixed(1)}${provisional ? ', PROVISIONAL' : ''}\n${file}`)
