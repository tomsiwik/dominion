import assert from 'node:assert/strict'
import test from 'node:test'
import { api, start, tick } from './harness.ts'

const own = structuredClone

api(`ipcRenderer.send, ipcMain.on, ipcMain.once, ipcMain.off, ipcMain.addListener, ipcMain.removeListener, ipcMain.removeAllListeners, WebContents.ipc, WebContents 'ipc-message'`, 'renderer to main', async () => {
  const { ipcMain, windows: [a, b], renderer } = await start(2), seen: unknown[] = []
  const on = (tag: string) => (e: any, ...args: unknown[]) => seen.push([tag, e.sender.id, ...own(args)])
  ipcMain.on('x', on('on'))
  ipcMain.once('x', on('once'))
  a.webContents.ipc.on('x', on('own'))
  a.webContents.on('ipc-message', (e: any, channel: string) => seen.push(['message', e.sender.id, channel]))
  renderer(0).electron.ipcRenderer.send('x', 1, { b: [true, null] })
  await tick()
  assert.deepEqual(seen.splice(0), [['message', 1, 'x'], ['own', 1, 1, { b: [true, null] }], ['on', 1, 1, { b: [true, null] }], ['once', 1, 1, { b: [true, null] }]])
  renderer(1).electron.ipcRenderer.send('x')
  await tick()
  assert.deepEqual(seen.splice(0), [['on', 2]])
  const f = on('added')
  ipcMain.removeAllListeners('x')
  ipcMain.addListener('x', f); ipcMain.removeListener('x', f)
  ipcMain.addListener('x', f); ipcMain.off('x', f)
  renderer(1).electron.ipcRenderer.send('x')
  renderer(1).electron.ipcRenderer.send('error', 'a channel like any other')
  await tick()
  assert.deepEqual(seen, [])
  assert.equal(b.webContents.isDestroyed(), false)
})

api(`WebContents.send, ipcRenderer.on, ipcRenderer.once, ipcRenderer.off, ipcRenderer.addListener, ipcRenderer.removeListener, ipcRenderer.removeAllListeners`, 'main to one renderer, and event.reply', async () => {
  const { ipcMain, windows: [a], renderer } = await start(2), seen: unknown[] = []
  const first = renderer(0).electron.ipcRenderer, second = renderer(1).electron.ipcRenderer
  first.on('news', (e: any, ...args: unknown[]) => seen.push(['first', e.sender === first, ...own(args)]))
  first.once('news', () => seen.push('once'))
  second.on('news', () => seen.push('second'))
  a.webContents.send('news', 'hi', 2)
  a.webContents.send('news')
  await tick()
  assert.deepEqual(seen.splice(0), [['first', true, 'hi', 2], 'once', ['first', true]])
  ipcMain.on('ask', (e: any) => e.reply('news', 'reply'))
  first.send('ask')
  await tick()
  assert.deepEqual(seen.splice(0), [['first', true, 'reply']])
  const f = () => seen.push('no')
  first.removeAllListeners('news')
  first.addListener('news', f); first.removeListener('news', f)
  first.on('news', f); first.off('news', f)
  a.webContents.send('news')
  await tick()
  assert.deepEqual(seen, [])
})

api(`ipcRenderer.invoke, ipcMain.handle, ipcMain.handleOnce, ipcMain.removeHandler`, 'invoke and its errors', async () => {
  const { core, ipcMain, windows: [a], renderer } = await start(2)
  const invoke = (...args: unknown[]) => renderer(0).electron.ipcRenderer.invoke(...args)
  ipcMain.handle('add', async (e: any, x: number, y: number) => x + y + e.sender.id)
  assert.equal(await invoke('add', 1, 2), 4)
  assert.throws(() => ipcMain.handle('add', () => {}), { message: "Attempted to register a second handler for 'add'" })
  assert.throws(() => ipcMain.handle('bad', 1), { message: "Expected handler to be a function, but found type 'number'" })
  a.webContents.ipc.handle('add', () => 'window first')
  assert.equal(await invoke('add'), 'window first')
  assert.equal(await renderer(1).electron.ipcRenderer.invoke('add', 1, 2), 5)

  ipcMain.handle('fail', () => { throw new TypeError('no good') })
  ipcMain.handle('text', async () => { throw 'plain' })
  ipcMain.handle('fn', () => () => {})
  await assert.rejects(invoke('fail'), { message: "Error invoking remote method 'fail': TypeError: no good" })
  await assert.rejects(invoke('text'), { message: "Error invoking remote method 'text': plain" })
  await assert.rejects(invoke('fn'), { message: "Error invoking remote method 'fn': Error: An object could not be cloned." })
  assert.match(core.logs[0], /Error occurred in handler for 'fail': TypeError: no good/)

  ipcMain.handleOnce('once', () => 1)
  assert.equal(await invoke('once'), 1)
  await assert.rejects(invoke('once'), { message: "Error invoking remote method 'once': Error: No handler registered for 'once'" })
  ipcMain.removeHandler('fail')
  await assert.rejects(invoke('fail'), /No handler registered/)
})

test('values follow the structured clone rules both ways', async () => {
  const { ipcMain, renderer } = await start(1), { run, electron: { ipcRenderer } } = renderer(0)
  let got: any
  ipcMain.handle('echo', (_e: unknown, v: any) => (got = v))
  // Built in the window's realm, checked in this one.
  const make = (code: string) => run(`(${code})`)
  const cases = [
    'undefined', 'null', '-0', 'NaN', '-Infinity', '12345678901234567890n', '"\\ud800 h"', '["h", "u", ["a"], ["@", 0]]', '{ a: undefined, "__proto__x": 1 }',
    'new Date(1e12)', 'new Date(NaN)', '/a+/gi', 'new Map([[{ k: 1 }, new Set([1, "h", undefined])]])', '[1, , 3]', 'new Uint8Array([1, 2, 255])',
    'new Float64Array([1.5, NaN])', 'new DataView(new ArrayBuffer(4), 1, 2)', 'new Uint16Array(new ArrayBuffer(8), 2, 2)', 'new BigInt64Array([-1n])', 'Object(1)',
    'new (class { x = 1; get y() { return 2 } })', '{ toJSON: undefined, n: 1 }', 'Object.create(null)', '[[], {}]',
  ]
  for (const c of cases) {
    const v = make(c), back = await ipcRenderer.invoke('echo', v)
    assert.deepStrictEqual(own(got), own(v), `${c} in main`)
    assert.deepStrictEqual(own(back), own(v), `${c} back in the window`)
  }
  const error = await ipcRenderer.invoke('echo', make('Object.assign(new RangeError("far", { cause: new Error("near") }), { code: 1 })'))
  assert.deepEqual([error instanceof run('RangeError'), error.message, error.cause.message, error.code, typeof error.stack], [true, 'far', 'near', undefined, 'string'])
  const loop = await ipcRenderer.invoke('echo', make('(() => { const s = [1], o = { s, t: s }; o.self = o; return o })()'))
  assert.equal(loop.self, loop)
  assert.equal(loop.s, loop.t)
  const shared = await ipcRenderer.invoke('echo', make('(() => { const b = new ArrayBuffer(4); return [new Uint8Array(b), new Uint16Array(b), b] })()'))
  assert.equal(shared[0].buffer, shared[2])
  assert.equal(shared[1].buffer, shared[2])
  const proto = await ipcRenderer.invoke('echo', make('[JSON.parse(\'{"__proto__": {"x": 1}}\'), undefined]'))
  assert.deepEqual([Object.keys(proto[0]), proto[0].x], [['__proto__'], undefined])
  for (const c of ['() => {}', 'Symbol()', 'Promise.resolve()', 'new WeakMap', '{ a: { f() {} } }', 'new Map([[1, () => {}]])']) {
    for (const f of ['send', 'invoke']) assert.throws(() => ipcRenderer[f]('echo', make(c)), { message: 'An object could not be cloned.' }, `${f} ${c}`)
  }
})

test('plain data is sent as it is', async () => {
  const { core, renderer } = await start(1)
  renderer(0).electron.ipcRenderer.send('x', { a: [1, 'two', null, { b: false }] })
  renderer(0).electron.ipcRenderer.send('x', undefined)
  await tick()
  assert.deepEqual(core.posts.map(p => p.d), [{ t: 'ipc', c: 'x', a: [{ a: [1, 'two', null, { b: false }] }] }, { t: 'ipc', c: 'x', x: ['a', ['u']] }])
})

test('a late reply does not settle a call of the page loaded after it', async () => {
  const { ipcMain, windows: [w], renderer } = await start(1)
  let release = (_: string) => {}
  ipcMain.handleOnce('slow', () => new Promise(r => { release = r }))
  renderer(0).electron.ipcRenderer.invoke('slow')
  await tick()
  await w.loadFile('index.html')
  ipcMain.handle('fast', () => new Promise(r => setTimeout(r, 20, 'fast')))
  const fast = renderer(0).electron.ipcRenderer.invoke('fast')
  await tick()
  release('slow')
  assert.equal(await fast, 'fast')
})

test('a window without a preload script cannot use IPC, whatever its messages say', async () => {
  const { core, ipcMain, BrowserWindow } = await start(1), w = new BrowserWindow(), seen: unknown[] = []
  await w.loadFile('index.html')
  ipcMain.on('x', () => seen.push('on')); ipcMain.handle('y', () => seen.push('handle')); w.webContents.on('ipc-message', () => seen.push('ipc-message'))
  const page = core.contexts.get(w.id)!
  page.electron.ipcRenderer.send('x')
  await assert.rejects(page.electron.ipcRenderer.invoke('y'), { message: "Error invoking remote method 'y': Error: Only a preload script can use IPC" })
  page.run(`__dominion.send(JSON.stringify({ k: 'post', to: 0, from: 1, preload: 'preload.js', d: { t: 'ipc', c: 'x', a: [], from: 1, hasPreload: true } }))`)
  await tick()
  assert.deepEqual(seen, [])
  assert.equal(w.hasPreload, false)
})

test('with isolation only the preload script can use IPC, and answers go to it', async () => {
  const { core, ipcMain, BrowserWindow } = await start(1), seen: unknown[] = []
  core.world = () => undefined
  const open = async (o: object) => { const w = new BrowserWindow({ webPreferences: { preload: 'preload.js', ...o } }); await w.loadFile('index.html'); return w }
  const w = await open({}), shared = await open({ contextIsolation: false })
  assert.deepEqual(core.sent('window.load').slice(1).map((a: any) => a.isolate), [true, undefined])
  ipcMain.on('x', (e: any, a: unknown) => seen.push([e.sender.id, a])); ipcMain.handle('y', () => 'answer')
  const send = (id: number, extra: object) => core.contexts.get(id)!.run(`__dominion.send(JSON.stringify({ k: 'post', to: 0, world: 'preload', ...${JSON.stringify(extra)} }))`)
  send(w.id, { d: { t: 'ipc', c: 'x', a: ['page'], world: 'preload' } })
  send(shared.id, { d: { t: 'ipc', c: 'x', a: ['shared'] } })
  await tick()
  assert.deepEqual(structuredClone(seen.splice(0)), [[shared.id, 'shared']])
  core.world = from => from === w.id ? 'preload' : undefined
  core.posts.length = 0
  send(w.id, { d: { t: 'ipc', c: 'x', a: ['preload'] } }); send(w.id, { d: { t: 'ipc', c: 'y', i: 5, a: [] } })
  w.webContents.send('news'); shared.webContents.send('news')
  await tick()
  assert.deepEqual(structuredClone(seen), [[w.id, 'preload']])
  assert.deepEqual(core.posts.filter((p: any) => p.to).map((p: any) => [p.to, p.world, p.d.c ?? p.d.a]), [[w.id, 'preload', 'news'], [shared.id, undefined, 'news'], [w.id, 'preload', 'answer']])
})
