import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { Core, tick, type Context } from './harness.ts'

/** Runs a CommonJS file of tests/quick-start, unmodified, as a bundle of it would run. */
async function run(c: Context, file: string) {
  const modules: Record<string, any> = { electron: c.electron.default, 'node:path': (await c.load('node/path.ts')).default }
  const code = readFileSync(new URL(`quick-start/${file}`, import.meta.url), 'utf8')
  vm.runInContext(`(function (require, __dirname) {${code}\n})`, c.global)((n: string) => modules[n], '/apps/demo')
}

for (const platform of ['darwin', 'linux']) {
  test(`the Electron quick start runs on ${platform}`, async () => {
    const core = new Core({ platform }), main = await core.context(0)
    const spans: Record<string, any> = { 'electron-version': {}, 'node-version': {} }
    let preload: Promise<void> | undefined
    core.preload = (w, path) => {
      assert.equal(path, '/apps/demo/preload.js')
      Object.assign(w.global, { window: w.global, document: { getElementById: (id: string) => spans[id] ?? null }, addEventListener: (n: string, f: () => void) => { assert.equal(n, 'DOMContentLoaded'); f() } })
      preload = run(w, 'preload.js')
    }
    await run(main, 'main.js')
    assert.equal(core.calls.length, 0)
    core.event('app:ready')
    await tick(); await tick(); await preload
    assert.deepEqual(core.calls.map(c => c.m), ['window.create', 'window.preventClose', 'window.load'])
    assert.equal(core.sent('window.load')[0].page, 'index.html')
    assert.equal(spans['electron-version'].innerText, '45.8.2')

    core.userClose(1)
    await tick()
    assert.equal(core.exited, platform === 'darwin' ? undefined : 0)
    if (platform !== 'darwin') return
    core.event('app:activate')
    core.event('app:activate')
    await tick()
    assert.deepEqual(core.sent('window.create').map(a => a.id), [1, 2])
  })
}
