import assert from 'node:assert/strict'
import { api, Core, start, tick } from './harness.ts'

api(`app 'ready', app.whenReady, app.isReady`, 'ready comes once from the core', async () => {
  const core = new Core(), { electron: { app } } = await core.context(0), seen: string[] = []
  app.on('ready', () => seen.push('ready'))
  app.whenReady().then(() => seen.push('whenReady'))
  await tick()
  assert.deepEqual([app.isReady(), seen], [false, []])
  core.event('app:ready')
  await tick()
  assert.deepEqual([app.isReady(), seen], [true, ['ready', 'whenReady']])
  await app.whenReady()
})

api(`app.getName, app.name, app.getVersion, app.getAppPath, app.getLocale, app.getPath, app.isPackaged`, 'app information', async () => {
  const { app } = await start()
  assert.deepEqual([app.getName(), app.name, app.getVersion(), app.getAppPath(), app.getLocale(), app.isPackaged], ['Demo', 'Demo', '1.2.3', '/apps/demo', 'en-GB', false])
  assert.equal(app.getPath('home'), '/Users/me')
  assert.equal(app.getPath('appData'), '/Users/me/Library/Application Support')
  assert.equal(app.getPath('userData'), '/Users/me/Library/Application Support/Demo')
  assert.equal(app.getPath('logs'), '/Users/me/Library/Logs/Demo')
  assert.equal(app.getPath('videos'), '/Users/me/Movies')
  assert.throws(() => app.getPath('nope'), { message: "Failed to get 'nope' path" })
  assert.throws(() => app.getPath('constructor'))
  const bundled = await start(0, { exePath: '/Applications/Demo.app/Contents/MacOS/Demo' })
  assert.equal(bundled.app.isPackaged, true)
})

api(`app.dock, Dock.setBadge, Dock.getBadge`, 'dock badge', async () => {
  const { app, core } = await start()
  app.dock.setBadge('3')
  await tick()
  assert.equal(app.dock.getBadge(), '3')
  assert.deepEqual(core.sent('app.setBadge'), [{ text: '3' }])
  assert.equal((await start(0, { platform: 'linux' })).app.dock, undefined)
})

api(`app 'activate'`, 'activate says whether a window is visible', async () => {
  const { app, core, windows } = await start(1), seen: boolean[] = []
  app.on('activate', (_e: unknown, visible: boolean) => seen.push(visible))
  core.event('app:activate')
  windows[0].hide()
  core.event('app:activate')
  assert.deepEqual(seen, [true, false])
})

/** Records the order of quit events. */
function trace(app: any, windows: any[]) {
  const seen: string[] = []
  for (const n of ['before-quit', 'will-quit', 'window-all-closed']) app.on(n, () => seen.push(n))
  app.on('quit', (_e: unknown, code: number) => seen.push(`quit ${code}`))
  windows.forEach((w, i) => { w.on('close', () => seen.push(`close ${i}`)); w.on('closed', () => seen.push(`closed ${i}`)) })
  return seen
}

api(`app.quit, app 'before-quit', app 'will-quit', app 'quit'`, 'quit closes the windows, last first, without window-all-closed', async () => {
  const { app, core, windows } = await start(2), seen = trace(app, windows)
  app.quit()
  await tick()
  assert.deepEqual(seen, ['before-quit', 'close 1', 'closed 1', 'close 0', 'closed 0', 'will-quit', 'quit 0'])
  assert.equal(core.exited, 0)
})

api(`app.quit`, 'each step can cancel quitting, and quitting works afterwards', async () => {
  for (const step of ['before-quit', 'close', 'will-quit']) {
    const { app, core, windows } = await start(1)
    ;(step === 'close' ? windows[0] : app).once(step, (e: any) => e.preventDefault())
    app.quit()
    await tick()
    assert.equal(core.exited, undefined, step)
    app.quit()
    await tick()
    assert.equal(core.exited, 0, step)
  }
})

api(`app 'before-quit'`, 'Cmd+Q takes the same path', async () => {
  const { app, core, windows } = await start(1), seen = trace(app, windows)
  core.event('app:before-quit')
  await tick()
  assert.deepEqual(seen, ['before-quit', 'close 0', 'closed 0', 'will-quit', 'quit 0'])
  assert.equal(core.exited, 0)
})

api(`app.exit`, 'exit skips close, before-quit and will-quit', async () => {
  const { app, core, windows } = await start(1), seen = trace(app, windows)
  app.exit(7)
  await tick()
  assert.deepEqual(seen, ['closed 0', 'quit 7'])
  assert.equal(core.exited, 7)
})

api(`app 'window-all-closed'`, 'closing the last window quits only when nobody listens', async () => {
  const a = await start(1)
  a.core.userClose(1)
  await tick()
  assert.equal(a.core.exited, 0)

  const b = await start(1), seen = trace(b.app, [])
  b.core.userClose(1)
  await tick()
  assert.deepEqual([seen, b.core.exited], [['window-all-closed'], undefined])
})
