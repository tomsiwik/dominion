// node memory.ts [--host path/to/dominion]
// Memory of the example apps when idle, at one window size, so that growth shows. Exits 1 when an app is over its limit.
// Build the examples first: `pnpm build` in each. --host runs them with another build of the core than the one in their .app.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { buildProbe, dist } from './build.ts'

/** MB as `footprint` counts, a little above what they took in December 2026: 45 to 51 and 66 to 73. */
const LIMITS = { helloworld: 60, 'tanstack-start': 87 }
const [WIDTH, HEIGHT] = [1200, 800]

/** A minimum size also holds against a window manager that tiles, which can still make it larger. */
const fixed = `{ const d = __dominion, send = d.send.bind(d); d.send = m => {
  if (typeof m === 'string' && m.includes('"window.create"')) { const o = JSON.parse(m); Object.assign(o.a, { width: ${WIDTH}, height: ${HEIGHT}, minWidth: ${WIDTH}, minHeight: ${HEIGHT} }); m = JSON.stringify(o) }
  return send(m)
} }\n`

const { values: opt } = parseArgs({ options: { host: { type: 'string' } } })
if (!existsSync(join(dist, 'probe'))) buildProbe()
for (const [name, limit] of Object.entries(LIMITS)) {
  const built = join(import.meta.dirname, '../examples', name, 'dist'), copy = join(dist, 'memory', name)
  rmSync(copy, { recursive: true, force: true })
  cpSync(join(built, 'dominion'), copy, { recursive: true })
  writeFileSync(join(copy, 'main.js'), fixed + readFileSync(join(copy, 'main.js'), 'utf8'))
  let host = opt.host
  if (!host) {
    const macos = join(built, readdirSync(built).find((f) => f.endsWith('.app'))!, 'Contents/MacOS')
    host = join(macos, readdirSync(macos)[0])
  }
  const child = spawn(host, [copy], { stdio: 'ignore' })
  await new Promise((done) => setTimeout(done, 8000))
  const { procs, window } = JSON.parse(execFileSync(join(dist, 'probe'), [String(child.pid)], { encoding: 'utf8' }))
  child.kill()
  const mb = procs.reduce((n: number, p: { footprint: number }) => n + p.footprint, 0) / 2 ** 20
  const over = !procs.length || mb > limit
  if (over) process.exitCode = 1
  console.log(`${name}: ${procs.length ? `${mb.toFixed(0)} MB` : 'did not run'}, limit ${limit}, window ${window ? `${window.w}x${window.h}` : 'not on screen'}${over ? '  OVER' : ''}`)
}
