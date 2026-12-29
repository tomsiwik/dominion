import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { exported, modules, type Module } from '../scripts/parity.ts'
import { status } from '../parity.ts'
import { start } from './harness.ts'

const missing = { code: 'ERR_DOMINION_NOT_IMPLEMENTED' }

test('the stub table and docs/PARITY.md are up to date', () => {
  execFileSync(process.execPath, [new URL('../scripts/parity.ts', import.meta.url).pathname, '--check'], { stdio: 'pipe' })
})

test('every member exists. What is not implemented throws when called, never when read', async () => {
  const s = await start(1), window = s.renderer(0)
  const { main } = await s.main.load('main/stubs.ts')
  let stubs = 0, real = 0
  const check = (m: Module, target: any, isStatic: boolean) => {
    for (const a of m.apis) {
      if (a.static !== isStatic || a.kind === 'event' || a.kind === 'constructor') continue
      assert.ok(a.name in target, `${a.id} exists`)
      // A getter that is implemented needs an instance, and has a test of its own.
      const value = a.id in status && a.kind === 'property' ? undefined : target[a.name]
      if (a.id in status) {
        real++
        if (a.kind === 'method') assert.doesNotMatch(String(value), /notImplemented\(api\)/, `${a.id} is not a stub`)
        continue
      }
      stubs++
      if (a.kind === 'method') assert.throws(() => value.call(target), { ...missing, message: `${a.id} is not implemented in Dominion` }, a.id)
      else assert.throws(() => { target[a.name] = 1 }, missing, a.id)
    }
  }
  const instances: Record<string, any> = { Menu: new s.Menu(), MenuItem: new s.MenuItem({ label: 'x' }), WebContents: s.windows[0].webContents, BrowserWindow: s.windows[0], Dock: s.app.dock, CommandLine: s.app.commandLine, Notification: new s.Notification(), MessagePortMain: new s.MessageChannelMain().port1, process: s.main.global.process }
  for (const m of modules) {
    if (m.process === 'utility' || m.name === 'WebviewTag') continue
    const e = m.process === 'renderer' ? window.electron : s.main.electron
    const singleton = e[m.name] && typeof e[m.name] === 'object' ? e[m.name] : undefined
    const Class = e[m.name] ?? e[m.name[0].toLowerCase() + m.name.slice(1)] ?? main.klass(m.name)
    check(m, singleton ?? instances[m.name] ?? Class.prototype, false)
    if (!singleton && m.name !== 'process') {
      check(m, Class, true)
      if (m.apis.some(a => a.kind === 'constructor') && !(`new ${m.name}` in status)) assert.throws(() => new Class(), missing, `new ${m.name}`)
    }
  }
  assert.ok(stubs + real > 1100 && real > 300, `${stubs} stubs, ${real} implemented`)
})

test('each process has the exports of Electron, and only its own', async () => {
  const s = await start(1), window = s.renderer(0)
  const { Main, Common, Renderer } = exported
  for (const n of [...Main, ...Common]) assert.ok(s.main.electron[n] && s.main.electron.default[n], `${n} in main`)
  for (const n of [...Renderer, ...Common]) assert.ok(window.electron[n] && window.electron.default[n], `${n} in a window`)
  for (const n of Renderer) assert.equal(s.main.electron[n], undefined, n)
  for (const n of Main) assert.equal(window.electron[n], undefined, n)
})

test('missing APIs that have no asynchronous answer', async () => {
  const s = await start(1)
  assert.throws(() => s.renderer(0).electron.ipcRenderer.sendSync('x'), { ...missing, message: 'ipcRenderer.sendSync is not implemented in Dominion' })
  assert.throws(() => s.safeStorage.encryptString('x'), missing)
  s.powerMonitor.on('suspend', () => {})
})
