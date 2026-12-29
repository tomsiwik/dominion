import assert from 'node:assert/strict'
import { api, Core, start, tick } from './harness.ts'

const own = structuredClone

api(`new BrowserWindow, BrowserWindow.id, BrowserWindow.webContents, WebContents.id`, 'the constructor sends window.create', async () => {
  const { core, BrowserWindow } = await start()
  const w = new BrowserWindow({ width: 300, height: 200, minWidth: 100, x: 5, y: 6, show: false, title: 'Hi', backgroundColor: '#fff', fullscreen: true })
  new BrowserWindow()
  await tick()
  assert.deepEqual(core.sent('window.create'), [
    { id: 1, title: 'Hi', width: 300, height: 200, minWidth: 100, x: 5, y: 6, show: false, frame: true, alwaysOnTop: false, backgroundColor: '#FFFFFF' },
    { id: 2, title: 'Demo', width: 800, height: 600, show: true, frame: true, alwaysOnTop: false },
  ])
  assert.deepEqual(core.sent('window.fullscreen'), [{ id: 1, on: true }])
  assert.equal(w.id, 1)
  assert.equal(w.webContents.id, 1)
  const early = await new Core().context(0)
  assert.throws(() => new early.electron.BrowserWindow(), /before app is ready/)
})

api(`BrowserWindow.loadFile, BrowserWindow 'ready-to-show', WebContents 'dom-ready', WebContents 'did-finish-load'`, 'show: false and ready-to-show', async () => {
  const { core, BrowserWindow } = await start(), seen: string[] = []
  const w = new BrowserWindow({ show: false, webPreferences: { preload: '/apps/demo/preload.js' } })
  w.webContents.on('dom-ready', () => seen.push('dom-ready'))
  w.webContents.on('did-finish-load', () => seen.push('did-finish-load'))
  w.once('ready-to-show', () => { seen.push('ready-to-show'); w.show() })
  assert.equal(w.isVisible(), false)
  await w.loadFile('dist/index.html', { query: { a: '1 2' }, hash: 'top' })
  await tick()
  // The load is done, but nothing is drawn yet.
  assert.deepEqual([seen, w.isVisible()], [['dom-ready', 'did-finish-load'], false])
  core.event('window:first-frame', 1)
  await tick()
  assert.deepEqual(seen, ['dom-ready', 'did-finish-load', 'ready-to-show'])
  assert.deepEqual(core.sent('window.load'), [{ id: 1, page: 'index.html', preload: '/apps/demo/preload.js', isolate: true, query: '?a=1+2', hash: '#top' }])
  assert.equal(core.sent('window.show').length, 1)
  assert.equal(w.isVisible(), true)
})

api(`BrowserWindow.loadURL, WebContents 'did-fail-load'`, 'loadURL takes local pages and reports failures', async () => {
  const { core, windows: [w], BrowserWindow } = await start(1), failed: unknown[] = []
  w.webContents.on('did-fail-load', (_e: unknown, ...a: unknown[]) => failed.push(a))
  await w.loadURL('file:///apps/demo/index.html')
  assert.equal(core.sent('window.load').length, 2)
  await assert.rejects(w.loadFile('nope.html'), { message: "ERR_FAILED (-2) loading 'file:///apps/demo/nope.html'", code: 'ERR_FAILED', errno: -2 })
  await assert.rejects(w.loadURL('index.html'), { code: 'ERR_INVALID_URL' })
  assert.deepEqual(own(failed), [[-2, 'ERR_FAILED', 'file:///apps/demo/nope.html', true], [-300, 'ERR_INVALID_URL', 'index.html', true]])
  assert.throws(() => w.loadURL('https://example.com'), { code: 'ERR_DOMINION_NOT_IMPLEMENTED' })
  const gone = new BrowserWindow(), loading = gone.loadFile('index.html')
  gone.destroy()
  await assert.rejects(loading, { code: 'ERR_ABORTED' })
})

api(`BrowserWindow 'close', BrowserWindow 'closed', BrowserWindow.close, BrowserWindow.destroy, BrowserWindow.isDestroyed, WebContents.isDestroyed`, 'closing', async () => {
  const { core, app, windows: [a, b, c] } = await start(3), seen: string[] = []
  app.on('window-all-closed', () => seen.push('all'))
  for (const w of [a, b, c]) w.on('closed', () => seen.push(`closed ${w.id}`))
  let keep = true
  a.on('close', (e: any) => { if (keep) e.preventDefault() })
  // The same rules apply to the close button and to close().
  core.userClose(1)
  a.close()
  await tick()
  assert.deepEqual([seen, a.isDestroyed()], [[], false])
  keep = false
  core.userClose(1)
  await tick()
  assert.deepEqual([seen, a.isDestroyed(), a.webContents.isDestroyed()], [['closed 1'], true, true])
  b.on('close', (e: any) => { seen.push('never'); e.preventDefault() })
  b.destroy()
  c.close()
  await tick()
  assert.deepEqual(seen, ['closed 1', 'closed 2', 'closed 3', 'all'])
  assert.throws(() => a.show(), { name: 'TypeError', message: 'Object has been destroyed' })
  assert.throws(() => a.webContents.send('x'), { message: 'Object has been destroyed' })
})

api(`app 'browser-window-focus', app 'browser-window-blur', BrowserWindow.getAllWindows, BrowserWindow.fromId, BrowserWindow.fromWebContents, BrowserWindow.getFocusedWindow, BrowserWindow.isFocused, BrowserWindow 'focus', BrowserWindow 'blur'`, 'finding windows', async () => {
  const { core, app, BrowserWindow, windows: [a, b] } = await start(2), seen: string[] = []
  assert.deepEqual(own(BrowserWindow.getAllWindows().map((w: any) => w.id)), [1, 2])
  assert.equal(BrowserWindow.fromId(2), b)
  assert.equal(BrowserWindow.fromId(9), null)
  assert.equal(BrowserWindow.fromWebContents(a.webContents), a)
  assert.equal(BrowserWindow.getFocusedWindow(), null)
  for (const n of ['focus', 'blur']) app.on(`browser-window-${n}`, (_e: unknown, w: any) => seen.push(`app ${n} ${w.id}`))
  a.on('focus', () => seen.push('focus'))
  a.on('blur', () => seen.push('blur'))
  core.event('window:focus', 1)
  assert.equal(BrowserWindow.getFocusedWindow(), a)
  assert.equal(a.isFocused(), true)
  core.event('window:blur', 1)
  assert.equal(BrowserWindow.getFocusedWindow(), null)
  assert.deepEqual(seen, ['app focus 1', 'focus', 'app blur 1', 'blur'])
})

api(`BrowserWindow.show, BrowserWindow.hide, BrowserWindow.isVisible, BrowserWindow.focus, BrowserWindow.minimize, BrowserWindow.maximize, BrowserWindow.setFullScreen, BrowserWindow.setTitle, BrowserWindow.getTitle, BrowserWindow.setSize, BrowserWindow.getSize`, 'window commands', async () => {
  const { core, windows: [w] } = await start(1)
  core.calls.length = 0
  w.hide()
  assert.equal(w.isVisible(), false)
  w.show(); w.focus(); w.minimize(); w.maximize(); w.setFullScreen(true); w.setFullScreen(false); w.setTitle('New'); w.setSize(640, 480)
  await tick()
  assert.deepEqual(core.calls.map(c => [c.m, c.a]), [
    ['window.hide', { id: 1 }], ['window.show', { id: 1 }], ['window.focus', { id: 1 }], ['window.minimize', { id: 1 }], ['window.maximize', { id: 1 }],
    ['window.fullscreen', { id: 1, on: true }], ['window.fullscreen', { id: 1, on: false }], ['window.setTitle', { id: 1, title: 'New' }], ['window.setSize', { id: 1, width: 640, height: 480 }],
  ])
  assert.deepEqual([w.isVisible(), w.getTitle(), own(w.getSize())], [true, 'New', [640, 480]])
})

api(`BrowserWindow 'show', BrowserWindow 'hide', BrowserWindow 'resize', BrowserWindow 'move', BrowserWindow.getBounds`, 'window events update the state', async () => {
  const { core, windows: [w] } = await start(1), seen: string[] = []
  for (const n of ['show', 'hide', 'resize', 'move']) w.on(n, () => seen.push(n))
  assert.deepEqual(own(w.getBounds()), { x: 0, y: 0, width: 800, height: 600 })
  core.event('window:hide', 1)
  assert.equal(w.isVisible(), false)
  core.event('window:show', 1)
  core.event('window:resize', 1, { width: 500, height: 400, scale: 2 })
  core.event('window:move', 1, { x: 10, y: 20 })
  assert.deepEqual(own(w.getBounds()), { x: 10, y: 20, width: 500, height: 400 })
  assert.deepEqual(seen, ['hide', 'show', 'resize', 'move'])
})

api(`BrowserWindow.reload, WebContents.reload, WebContents.reloadIgnoringCache`, 'reload loads the same page again', async () => {
  const { core, BrowserWindow } = await start(), w = new BrowserWindow()
  w.reload()
  await w.loadFile('index.html', { hash: 'a' })
  w.reload(); await tick()
  w.webContents.reload(); await tick()
  w.webContents.reloadIgnoringCache(); await tick()
  assert.deepEqual(core.sent('window.load').map((a: any) => [a.id, a.page, a.hash]), Array(4).fill([1, 'index.html', '#a']))
})

api(`BrowserWindow.showInactive, BrowserWindow.setBackgroundColor, BrowserWindow.getBackgroundColor`, 'showing without focus, and the background', async () => {
  const { core, BrowserWindow } = await start(), w = new BrowserWindow({ show: false, backgroundColor: '#112233' })
  assert.equal(w.getBackgroundColor(), '#112233')
  w.showInactive(); w.setBackgroundColor('#ABCDEF')
  await tick()
  assert.deepEqual([core.sent('window.show'), core.sent('window.setBackground')], [[{ id: 1, inactive: true }], [{ id: 1, color: '#ABCDEF' }]])
  assert.deepEqual([w.isVisible(), w.getBackgroundColor()], [true, '#ABCDEF'])
  assert.throws(() => w.setBackgroundColor(1), /must be a string/)
  // Electron's documented forms. Its hex forms with alpha start with the alpha.
  const forms = { '#abc': '#AABBCC', '#8abc': '#AABBCC', '#112233': '#112233', '#80112233': '#112233', 'rgb(1, 2, 3)': '#010203', 'rgba(1, 2, 3, 0.5)': '#010203', 'hsl(200, 20%, 50%)': '#668899', 'hsla(-160, 20%, 50%, 0.5)': '#668899', blueviolet: '#8A2BE2' }
  for (const [form, hex] of Object.entries(forms)) {
    w.setBackgroundColor(form); await tick()
    assert.deepEqual([w.getBackgroundColor(), core.sent('window.setBackground').at(-1).color], [hex, hex], form)
    const made = new BrowserWindow({ show: false, backgroundColor: form }); await tick()
    assert.deepEqual([made.getBackgroundColor(), core.sent('window.create').at(-1).backgroundColor], [hex, hex], form)
    made.destroy()
  }
  assert.deepEqual(core.logs, [])
  for (const bad of ['nope', '', '#12345', 'rgb(1, 2)', 'red blue', 'constructor']) {
    w.setBackgroundColor(bad); await tick()
    assert.equal(core.sent('window.setBackground').at(-1).color, '#FFFFFF', bad)
    assert.deepEqual(core.logs.splice(0), [`"${bad}" is not a color, so the window's background is white`])
  }
  w.destroy()
  assert.throws(() => w.showInactive(), /destroyed/)
})

api(`WebContents.setZoomFactor, WebContents.setZoomLevel, WebContents.getZoomFactor, WebContents.getZoomLevel, WebContents.zoomFactor, WebContents.zoomLevel`, 'zoom', async () => {
  const { core, BrowserWindow } = await start(), w = new BrowserWindow({ width: 800, height: 600, webPreferences: { zoomFactor: 2 } }), c = w.webContents
  const sent = async () => { await tick(); return core.sent('window.setZoom').splice(0).map((a: any) => a.factor).at(-1) }
  assert.deepEqual([await sent(), c.getZoomFactor()], [2, 2])
  core.event('window:resize', 1, { width: 300, height: 200 }); await tick()
  assert.deepEqual([...w.getSize()], [600, 400])
  c.setZoomLevel(1); assert.deepEqual([await sent(), c.zoomFactor, c.zoomLevel], [1.2, 1.2, 1])
  c.zoomLevel = 0; assert.deepEqual([await sent(), c.getZoomFactor(), c.getZoomLevel()], [1, 1, 0])
  c.zoomFactor = 100; assert.deepEqual([await sent(), c.getZoomFactor()], [5, 5])
  c.setZoomLevel(-50); assert.equal(await sent(), 0.25); assert.ok(Math.abs(c.getZoomLevel() + 7.6) < 0.01)
  for (const f of [0, -1, NaN, '2']) assert.throws(() => c.setZoomFactor(f), /greater than 0/)
  assert.throws(() => c.setZoomLevel('1'), /must be a number/)
  assert.equal(await sent(), 0.25)
  w.destroy()
  assert.throws(() => c.setZoomFactor(1), /destroyed/)
})
