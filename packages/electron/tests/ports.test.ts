import assert from 'node:assert/strict'
import test from 'node:test'
import { api, start, tick } from './harness.ts'

const wait = async () => { await tick(); await new Promise(r => setTimeout(r, 25)); await tick() }
/** Two windows whose scripts are played by hand: say() posts to main as the core would deliver it, heard() is what main posted to that script. */
async function open() {
  const s = await start(2), { core, windows: [a, b] } = s
  await tick()
  core.posts.length = 0
  const say = async (w: any, d: object, script: 'preload' | 'page' = 'preload') => { core.send(0, { k: 'post', from: w.id, d, world: script === 'preload' ? script : undefined }); await wait() }
  const heard = (w: any, script: 'preload' | 'page' = 'preload') => { const world = script === 'preload' ? script : undefined,  out = core.posts.filter((p: any) => p.to === w.id && p.world === world).map((p: any) => p.d); core.posts = core.posts.filter((p: any) => p.to !== w.id || p.world !== world); return out }
  const hand = async (w: any, port: any, message: unknown = null): Promise<string> => { w.webContents.postMessage('port', message, [port]); await wait(); return heard(w).at(-1).ports[0] }
  return { ...s, ipcMain: s.ipcMain, MessageChannelMain: s.MessageChannelMain, a, b, say, heard, hand }
}

api(`MessageChannelMain.port1, MessageChannelMain.port2, MessagePortMain.postMessage, MessagePortMain.start, MessagePortMain.close, MessagePortMain 'message', MessagePortMain 'close'`, 'a channel inside main', async () => {
  const { MessageChannelMain } = await open(), { port1, port2 } = new MessageChannelMain(), seen: unknown[] = []
  port2.on('message', (e: any) => seen.push([e.data, e.ports.length])); port2.on('close', () => seen.push('close'))
  port1.postMessage('one'); port1.postMessage({ two: 2 })
  await wait()
  assert.deepEqual(seen, [])
  port2.start(); port1.postMessage('three')
  assert.deepEqual(seen, [])
  const c = new MessageChannelMain()
  port1.postMessage('port', [c.port1]); port1.close()
  await wait()
  assert.deepEqual(structuredClone(seen), [['one', 0], [{ two: 2 }, 0], ['three', 0], ['port', 1], 'close'])
  c.port1.postMessage('gone'); port1.postMessage('closed'); port2.start(); port2.close(); port2.close()
  const d = new MessageChannelMain()
  assert.throws(() => d.port1.postMessage('x', [c.port1]), /already neutered/)
  assert.throws(() => d.port1.postMessage('x', [d.port1]), /contains the source port/)
  assert.throws(() => d.port1.postMessage('x', [c.port2, c.port2]), /duplicate/)
  assert.throws(() => d.port1.postMessage('x', [{}]), /not a valid port/)
  assert.throws(() => d.port1.postMessage(() => {}), /cloned/)
})

api(`WebContents.postMessage, ipcRenderer.postMessage`, 'ports reach the preload script, and come back', async () => {
  const { a, b, say, heard, hand, ipcMain, MessageChannelMain } = await open(), { port1, port2 } = new MessageChannelMain(), seen: any[] = []
  port1.on('message', (e: any) => seen.push(e.data)); port1.start()
  const p = await hand(a, port2, { hello: 1 })
  assert.throws(() => a.webContents.postMessage('x', 1, [port2]), /neutered/)
  port1.postMessage('waits'); await wait()
  assert.deepEqual(heard(a), [])
  await say(a, { k: 'port', t: 'start', p }); await say(a, { k: 'port', t: 'post', p, v: 'back' })
  assert.deepEqual(heard(a), [{ k: 'port', t: 'post', p, v: 'waits', ports: [] }])
  assert.deepEqual(seen, ['back'])
  await say(a, { k: 'port', t: 'done', p, n: 1 })
  const got: any[] = []
  ipcMain.on('here', (e: any, m: unknown) => got.push([m, e.ports]))
  await say(a, { t: 'ipc', c: 'here', a: ['take'], ports: [p] })
  assert.equal(got[0][0], 'take')
  const [mine] = got[0][1]
  mine.on('message', (e: any) => seen.push(`main ${e.data}`)); mine.start()
  port1.postMessage('now to main'); await wait()
  assert.equal(seen.at(-1), 'main now to main')
  await say(a, { k: 'port', t: 'post', p, v: 'after the transfer' }); await say(a, { t: 'ipc', c: 'here', a: ['again'], ports: [p] })
  assert.equal(seen.length, 2); assert.equal(got.length, 1)
  // Two windows talk through main's channel.
  const c = new MessageChannelMain(), x = await hand(a, c.port1), y = await hand(b, c.port2)
  await say(b, { k: 'port', t: 'start', p: y }); await say(a, { k: 'port', t: 'post', p: x, v: 'hi b' })
  assert.deepEqual(heard(b), [{ k: 'port', t: 'post', p: y, v: 'hi b', ports: [] }])
})

test('only the owner can use a port: not another window, not the page beside it, not the owner before', async () => {
  const { a, b, say, heard, hand, ipcMain, MessageChannelMain } = await open(), { port1, port2 } = new MessageChannelMain(), seen: any[] = []
  port1.on('message', (e: any) => seen.push(e.data)); port1.on('close', () => seen.push('close')); port1.start()
  ipcMain.on('steal', () => seen.push('stolen'))
  const p = await hand(a, port2)
  for (const [w, world] of [[b, 'preload'], [b, 'page'], [a, 'page']] as const) {
    for (const d of [{ t: 'post', v: 'x' }, { t: 'close' }, { t: 'start' }]) await say(w, { k: 'port', p, from: a.id, world: 'preload', ...d }, world)
    await say(w, { k: 'port', t: 'window', v: 1, ports: [p] }, world)
    assert.deepEqual(heard(w, world), [{ k: 'port', t: 'window', v: null, ports: [], own: true, refused: true }])
  }
  await say(b, { t: 'ipc', c: 'steal', a: [], ports: [p] })
  for (const q of [undefined, null, 1, '', '__proto__', 'constructor', [p], { p }, p.slice(1), p.toUpperCase() + ' ']) { await say(a, { k: 'port', t: 'post', p: q, v: 'odd' }); await say(a, { k: 'port', t: 'close', p: q }) }
  for (const ports of ['x', {}, [null], ['nothing']]) await say(a, { t: 'ipc', c: 'steal', a: [], ports })
  // A refused message closes the ports its script gave up for it.
  for (const list of [(q: string) => [q, q], (q: string) => [q, 'nothing'], (q: string) => [q, null]]) {
    const x = new MessageChannelMain(), q = await hand(a, x.port2); x.port1.on('close', () => seen.push('refused, so closed'))
    await say(a, { t: 'ipc', c: 'steal', a: [], ports: list(q) })
    assert.deepEqual(seen.splice(0), ['refused, so closed'])
  }
  assert.deepEqual(seen, [])
  // The preload script hands it to its page: a new name for the page, nothing for the old one.
  await say(a, { k: 'port', t: 'window', v: 'take it', ports: [p] })
  const [to] = heard(a, 'page')
  assert.deepEqual(heard(a), [{ k: 'port', t: 'window', v: 'take it', ports: [], own: true }])
  assert.equal(to.v, 'take it'); assert.notEqual(to.ports[0], p)
  await say(a, { k: 'port', t: 'post', p, v: 'old name' }); await say(a, { k: 'port', t: 'post', p: to.ports[0], v: 'new name, wrong script' }); await say(a, { k: 'port', t: 'post', p, v: 'old name' }, 'page')
  assert.deepEqual(seen, [])
  await say(a, { k: 'port', t: 'post', p: to.ports[0], v: 'the page' }, 'page')
  assert.deepEqual(seen, ['the page'])
  await say(a, { k: 'port', t: 'post', p: to.ports[0], v: { forged: 1 } }, 'page')
  assert.deepEqual(seen, ['the page'])
})

test('a load or a closed window ends its ports, waiting messages included', async () => {
  const { a, b, say, heard, hand, MessageChannelMain } = await open(), c = new MessageChannelMain(), d = new MessageChannelMain(), e = new MessageChannelMain(), seen: any[] = []
  for (const [n, x] of [['c', c], ['d', d], ['e', e]] as const) { x.port1.on('message', (m: any) => seen.push(`${n} ${m.data}`)); x.port1.on('close', () => seen.push(`${n} closed`)); x.port1.start() }
  const p = await hand(a, c.port2), q = await hand(b, d.port2)
  c.port1.postMessage('waits, with a port', [e.port2])
  await say(a, { k: 'port', t: 'post', p, v: 'last words' }); void a.reload(); await wait()
  assert.deepEqual(seen.splice(0).sort(), ['c closed', 'c last words', 'e closed'])
  await say(a, { k: 'port', t: 'post', p, v: 'from the old page' })
  assert.deepEqual([seen, heard(a).filter((m: any) => m.k === 'port')], [[], []])
  b.destroy(); await wait()
  assert.deepEqual(seen, ['d closed'])
  assert.ok(q)
  // A window hears it too, and still gets what waited.
  const f = new MessageChannelMain(), r = await hand(a, f.port2)
  f.port1.postMessage(1); f.port1.close(); await wait()
  assert.deepEqual(heard(a), [{ k: 'port', t: 'close', p: r }])
  await say(a, { k: 'port', t: 'start', p: r })
  assert.deepEqual(heard(a), [{ k: 'port', t: 'post', p: r, v: 1, ports: [] }, { k: 'port', t: 'end', p: r }])
})

test('messages that were not dispatched move with a started port, in order and once', async () => {
  const { a, b, say, heard, hand, ipcMain, MessageChannelMain } = await open(), c = new MessageChannelMain(), seen: any[] = []
  const p = await hand(a, c.port2), inner = new MessageChannelMain(), moved = new MessageChannelMain()
  inner.port1.on('message', (e: any) => seen.push(e.data)); inner.port1.start(); moved.port1.on('close', () => seen.push('moved closed'))
  await say(a, { k: 'port', t: 'start', p })
  for (let i = 0; i < 1500; i++) c.port1.postMessage(i)
  c.port1.postMessage('ports', [inner.port2, moved.port2]); await wait()
  const got = heard(a), [x, y] = got.at(-1).ports
  assert.equal(got.length, 1501)
  // Bad reports count for nothing, and neither do another script's.
  for (const n of [-1, 0, 1.5, '3', null]) await say(a, { k: 'port', t: 'done', p, n })
  await say(b, { k: 'port', t: 'done', p, n: 5 }); await say(a, { k: 'port', t: 'done', p, n: 5 }, 'page')
  await say(a, { k: 'port', t: 'done', p, n: 2 })
  // It uses one of the ports that came with a message it never dispatched.
  await say(a, { k: 'port', t: 'post', p: x, v: 'too early' }); await say(a, { k: 'port', t: 'close', p: y })
  assert.deepEqual(seen.splice(0), ['too early', 'moved closed'])
  // To the page, and from there to main.
  await say(a, { k: 'port', t: 'window', v: 0, ports: [p] }); await say(a, { k: 'port', t: 'done', p, n: 1000 })
  c.port1.postMessage('later')
  const [q] = heard(a, 'page')[0].ports
  await say(a, { k: 'port', t: 'start', p: q }, 'page')
  const all = heard(a, 'page'), again = all.filter((m: any) => m.p === q)
  assert.deepEqual(again.slice(0, 1498).map((m: any) => m.v), Array.from({ length: 1498 }, (_, i) => i + 2))
  assert.deepEqual(again.slice(1498).map((m: any) => m.v), ['ports', 'later'])
  assert.deepEqual(all.filter((m: any) => m.p !== q).map((m: any) => [m.t, m.p === again[1498].ports[1]]), [['close', true], ['end', true]])
  assert.equal(again[1498].ports.length, 2); assert.ok(!again[1498].ports.includes(x))
  await say(a, { k: 'port', t: 'post', p: x, v: 'old name' })
  assert.deepEqual(seen, [])
  await say(a, { k: 'port', t: 'post', p: again[1498].ports[0], v: 'new owner' }, 'page')
  assert.deepEqual(seen.splice(0), ['new owner'])
  await say(a, { k: 'port', t: 'done', p: q, n: 1499 }, 'page')
  // The other end closes. What was not dispatched still arrives, and close after it.
  c.port1.close()
  await say(a, { k: 'port', t: 'window', v: 0, ports: [q] }, 'page')
  const last: unknown[] = [], back = heard(a).find((m: any) => m.t === 'window' && !m.own).ports[0]
  ipcMain.on('here', (e: any) => { const m: any = e.ports[0]; m.on('message', (d: any) => last.push(d.data)); m.on('close', () => last.push('close')); m.start() })
  await say(a, { t: 'ipc', c: 'here', a: [], ports: [back] })
  assert.deepEqual(last, ['later', 'close'])
})

test('limits', async () => {
  const { a, say, heard, hand, core, MessageChannelMain } = await open(), c = new MessageChannelMain(), seen: any[] = []
  c.port1.on('close', () => seen.push('closed'))
  const p = await hand(a, c.port2)
  for (let i = 0; i < 1000; i++) c.port1.postMessage(i)
  await wait(); assert.deepEqual([seen, heard(a)], [[], []])
  c.port1.postMessage('too many'); await wait()
  assert.deepEqual([seen, heard(a)], [['closed'], [{ k: 'port', t: 'close', p }, { k: 'port', t: 'end', p }]])
  const d = new MessageChannelMain(); const r = await hand(a, d.port2); d.port1.on('close', () => seen.push('d closed'))
  d.port1.postMessage('x'.repeat(65e6)); await wait()
  assert.equal(seen.at(-1), 'd closed')
  heard(a)
  for (const x of [p, r]) await say(a, { k: 'port', t: 'close', p: x }) // the script releases them
  for (let i = 0; i < 5001; i++) core.send(0, { k: 'post', from: a.id, world: 'preload', d: { k: 'port', t: 'new', a: `a${i}`.padEnd(16), b: `b${i}`.padEnd(16) } })
  await wait()
  assert.deepEqual(heard(a).map((m: any) => m.t), ['close', 'end', 'close', 'end'])
})
