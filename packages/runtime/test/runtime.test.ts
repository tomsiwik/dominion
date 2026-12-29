import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes, createHash } from 'node:crypto'
import { createRuntime } from '../src/core.ts'
import { globals, format } from '../src/globals.ts'
import { installWindow } from '../src/window.ts'
import { clone } from '../src/clone.ts'
import { pack, unpack } from '../src/net.ts'

const tick = () => new Promise(r => setTimeout(r, 0))
function setup(info: object = {}) {
  const sent: any[] = []
  const bridge: any = { ctx: 1, info: { version: '1', locale: 'en', dark: false, width: 1000, height: 700, scale: 2, userData: '', ...info }, onmessage: null, send: (j: string) => { sent.push(JSON.parse(j)) }, random: (n: number) => randomBytes(n).toString('hex') }
  const rt = createRuntime(bridge)
  return { bridge, rt, sent, receive: (m: object) => bridge.onmessage(JSON.stringify(m)) }
}
function setupWindow(info: object = {}) {
  const s = setup(info), window: any = { ...globals(s.rt) }
  installWindow(window, s.rt)
  /** Fires the immediate timer the runtime asked for. */
  const wake = () => { for (const m of s.sent.splice(0)) if (m.k === 'timer') s.receive({ k: 'timer', id: m.id }) }
  return { ...s, window, wake }
}

test('call resolves and rejects with a code', async () => {
  const { rt, sent, receive } = setup()
  const a = rt.call('fs.exists', { path: '/x' }), b = rt.call('nope')
  assert.deepEqual(sent[0], { k: 'call', id: 1, m: 'fs.exists', a: { path: '/x' } })
  receive({ k: 'reply', id: 2, ok: false, e: { code: 'ERR_DOMINION_NOT_IMPLEMENTED', message: 'no' } })
  receive({ k: 'reply', id: 1, ok: true, v: true })
  assert.equal(await a, true)
  await assert.rejects(b, { code: 'ERR_DOMINION_NOT_IMPLEMENTED', message: 'no' })
})

test('posts wait for the first listener, and events reach every listener', () => {
  const { rt, sent, receive } = setup()
  const got: unknown[] = []
  receive({ k: 'post', from: 0, d: { a: 1 } })
  rt.on('post', (d, from) => got.push([d, from]))
  receive({ k: 'post', from: 0, d: 2 })
  const off = rt.on('window:first-frame' as any, (d, w) => got.push([d, w]))
  receive({ k: 'ev', n: 'window:first-frame', w: 1, d: {} })
  off()
  receive({ k: 'ev', n: 'window:first-frame', w: 1, d: {} })
  assert.deepEqual(got, [[{ a: 1 }, 0], [2, 0], [{}, 1]])
  rt.post(0, { hi: 1 })
  assert.deepEqual(sent.at(-1), { k: 'post', to: 0, d: { hi: 1 } })
})

test('timers: order, arguments, clear and intervals', () => {
  const { rt, sent, receive } = setup()
  const got: unknown[] = [], t = rt.timers
  t.setTimeout(x => got.push(x), 0, 'a')
  const dropped = t.setTimeout(() => got.push('no'))
  t.soon(() => { got.push('b'); t.soon(() => got.push('later')) })
  t.clear(dropped)
  assert.equal(sent.length, 1, 'immediate work shares one message')
  receive({ k: 'timer', id: sent[0].id })
  assert.deepEqual(got, ['a', 'b'])
  receive({ k: 'timer', id: sent[1].id })
  assert.equal(got.at(-1), 'later')
  const slow = t.setTimeout(() => got.push('no'), 50)
  t.clear(slow)
  assert.deepEqual(sent.slice(-2), [{ k: 'timer', id: slow, ms: 50 }, { k: 'untimer', id: slow }])
  let n = 0
  const every = t.setInterval(() => { if (++n === 2) t.clear(every) }, 10)
  receive({ k: 'timer', id: every }); receive({ k: 'timer', id: every }); receive({ k: 'timer', id: every })
  assert.equal(n, 2)
})

test('MessageChannel delivers in a new task, console formats', () => {
  const { window, sent, wake } = setupWindow()
  const got: unknown[] = [], { port1, port2 } = new window.MessageChannel()
  port1.onmessage = (e: any) => got.push(e.data)
  port2.postMessage({ a: [1] })
  assert.deepEqual(got, [])
  wake()
  assert.deepEqual(got, [{ a: [1] }])
  window.console.warn('x %s %d', 'y', 2, { a: [1, 'b'] })
  assert.deepEqual(sent.at(-1), { k: 'log', level: 'warn', text: 'x y 2 {a: [1, "b"]}' })
  const loop: any = {}; loop.loop = loop
  assert.equal(format([loop, null, undefined, new Map([[1, 2]])]), '{loop: [Circular]} null undefined Map {1 => 2}')
})

test('location, history and popstate', () => {
  const { window, wake, sent } = setupWindow({ query: '?a=1', hash: '#top' })
  assert.equal(window.location.href, 'https://dominion.invalid/?a=1#top')
  const seen: unknown[] = []
  window.addEventListener('popstate', (e: any) => seen.push([window.location.pathname, e.state]))
  window.history.pushState({ n: 1 }, '', '/about?x=2')
  assert.deepEqual([window.location.pathname, window.location.search, window.history.length, window.history.state], ['/about', '?x=2', 2, { n: 1 }])
  window.history.back(); wake()
  window.history.forward(); wake()
  assert.deepEqual(seen, [['/', null], ['/about', { n: 1 }]])
  assert.throws(() => window.history.pushState(null, '', 'https://example.com/'), { name: 'SecurityError' })
  window.location.href = 'https://example.com/x'
  assert.deepEqual(sent.at(-1), { k: 'post', to: 0, d: { k: 'dom', t: 'navigate', url: 'https://example.com/x' } })
  assert.equal(window.location.pathname, '/about')
  window.location.href = 'javascript:alert(1)'
  assert.equal(sent.filter(m => m.k === 'post').length, 1)
})

test('localStorage is there at once and is written back', () => {
  const { window, sent, receive } = setupWindow({ storage: { theme: 'dark' } })
  assert.equal(window.localStorage.getItem('theme'), 'dark')
  window.localStorage.setItem('new', 1)
  assert.deepEqual([window.localStorage.new, window.localStorage.length], ['1', 2])
  receive({ k: 'timer', id: sent.find(m => m.k === 'timer').id })
  assert.deepEqual(sent.at(-1), { k: 'call', id: 1, m: 'storage.save', a: { data: { theme: 'dark', new: '1' } } })
})

test('matchMedia follows the theme and the size', () => {
  const { window, receive } = setupWindow()
  const dark = window.matchMedia('(prefers-color-scheme: dark)'), small = window.matchMedia('(max-width: 40rem)'), seen: unknown[] = []
  dark.addEventListener('change', (e: any) => seen.push(['dark', e.matches]))
  small.addEventListener('change', (e: any) => seen.push(['small', e.matches]))
  receive({ k: 'ev', n: 'theme', w: 0, d: { dark: true } })
  let resized = 0
  window.addEventListener('resize', () => resized++)
  receive({ k: 'ev', n: 'window:resize', w: 1, d: { width: 600, height: 500, scale: 1 } })
  assert.deepEqual(seen, [['dark', true], ['small', true]])
  assert.deepEqual([window.innerWidth, window.innerHeight, window.devicePixelRatio, resized], [600, 500, 1, 1])
  assert.equal(window.matchMedia('screen and (min-width: 600px) and (width < 601px), print').matches, true)
  assert.equal(window.matchMedia('not all and (min-width: 600px)').matches, false)
})

test('web globals agree with Node', async () => {
  const g: any = globals(setup().rt)
  for (const s of ['', 'a', 'žluťoučký', '👩‍🚀 €', '\ud800x']) {
    assert.deepEqual([...new g.TextEncoder().encode(s)], [...new TextEncoder().encode(s)])
    assert.equal(new g.TextDecoder().decode(new TextEncoder().encode(s)), new TextDecoder().decode(new TextEncoder().encode(s)))
  }
  for (const bytes of [[0xff, 65], [0xe2, 0x82], [0xf0, 0x9f, 0x92, 65], [0xc0, 0x80], [0xed, 0xa0, 0x80]]) assert.equal(new g.TextDecoder().decode(new Uint8Array(bytes)), new TextDecoder().decode(new Uint8Array(bytes)))
  for (const s of ['', 'a', 'ab', 'abc', '\x00\xff']) { assert.equal(g.btoa(s), btoa(s)); assert.equal(g.atob(btoa(s)), s) }
  for (const [a, b] of [['/x/../y?a=1#b', 'http://localhost/z'], ['mailto:a@b.c'], ['data:text/plain,hi'], ['?q=ž', 'https://a.b/c'], ['HTTPS://EXAMPLE.com:443/']]) assert.equal(new g.URL(a, b).href, new URL(a, b).href)
  assert.match(g.crypto.randomUUID(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const c = new g.AbortController(); let aborted = 0
  c.signal.addEventListener('abort', () => aborted++); c.abort(); c.abort()
  assert.deepEqual([aborted, c.signal.reason.name], [1, 'AbortError'])
  assert.equal(await new g.Response('{"a":1}').text(), '{"a":1}')
  for (const size of [0, 3, 55, 56, 111, 112, 200]) for (const [name, node] of [['SHA-1', 'sha1'], ['SHA-256', 'sha256'], ['SHA-384', 'sha384'], ['SHA-512', 'sha512']]) {
    const data = randomBytes(size)
    assert.equal(Buffer.from(await g.crypto.subtle.digest(name, data)).toString('hex'), createHash(node).update(data).digest('hex'), `${name} of ${size} bytes`)
  }
  assert.ok(g.crypto.getRandomValues(new Uint32Array(4)).some((n: number) => n > 0))
  const v: any = { d: new Date(1), m: new Map([[1, new Set([2])]]), u: new Uint8Array([1, 2]) }; v.self = v
  assert.deepEqual(clone(v), structuredClone(v))
  assert.throws(() => clone(() => {}), { name: 'DataCloneError' })
  await tick()
})

test('fetch: files of the app, streamed answers, errors and abort', async () => {
  const s = setup(), calls: any[] = []
  s.bridge.asset = (p: string) => p === 'data/a b.json' ? new TextEncoder().encode('{"a":1}').buffer : null
  s.bridge.fetch = (json: string, body: any, on: any) => { const c = { ...JSON.parse(json), body, on, aborted: false }; calls.push(c); return { abort() { c.aborted = true } } }
  const g: any = globals(s.rt)
  s.rt.base = () => 'https://dominion.invalid/page'
  const own = await g.fetch('/data/a%20b.json')
  assert.deepEqual([own.status, own.headers.get('content-type'), await own.json()], [200, 'application/json', { a: 1 }])
  assert.equal((await g.fetch('/nope.png')).status, 404)
  assert.equal(await (await g.fetch('data:text/plain;base64,aGk=')).text(), 'hi')
  const url = g.URL.createObjectURL(new g.Blob(['x', new Uint8Array([121])]))
  assert.equal(await (await g.fetch(url)).text(), 'xy')

  // The app's own origin is its files, and never the network.
  assert.equal((await (await g.fetch('https://dominion.invalid:443/data/a%20b.json')).json()).a, 1)
  for (const init of [{}, { method: 'POST', body: 'x' }, { method: 'HEAD' }]) assert.equal((await g.fetch('HTTPS://DOMINION.INVALID/api', init)).status, 404)
  const x = new g.XMLHttpRequest(); x.open('GET', '/api'); x.send(); await tick(); await tick()
  assert.deepEqual([x.status, calls.length], [404, 0])

  const sent = g.fetch('https://a.b/c', { method: 'post', body: 'q', headers: { x: '1' } })
  await tick()
  const c = calls[0]
  assert.deepEqual([c.method, c.headers, Buffer.from(c.body).toString(), c.mode], ['POST', [['content-type', 'text/plain;charset=UTF-8'], ['x', '1']], 'q', 'cors'])
  c.on('{"t":"head","status":201,"statusText":"","url":"https://a.b/d","headers":[["y","2"]]}')
  const res = await sent
  c.on('{"t":"data"}', new Uint8Array([104]).buffer); c.on('{"t":"data"}', new Uint8Array([105]).buffer); c.on('{"t":"end"}')
  assert.deepEqual([res.status, res.redirected, res.type, res.headers.get('y'), await res.text()], [201, true, 'cors', '2', 'hi'])

  const failed = g.fetch('https://a.b/'); await tick(); calls[1].on('{"t":"error","message":"Failed to fetch"}')
  await assert.rejects(failed, { name: 'TypeError', message: 'Failed to fetch' })
  const stop = new g.AbortController(), stopped = g.fetch('https://a.b/', { signal: stop.signal }); await tick(); stop.abort()
  await assert.rejects(stopped, { name: 'AbortError' })
  assert.equal(calls[2].aborted, true)
  const opaque = g.fetch('https://a.b/', { mode: 'no-cors' }); await tick(); calls[3].on('{"t":"head","status":0,"url":"","headers":[]}'); calls[3].on('{"t":"end"}')
  assert.deepEqual([(await opaque).type, (await opaque).status, (await opaque).ok], ['opaque', 0, false])
})

test('FormData as multipart, there and back', async () => {
  const g: any = globals(setup().rt), form = new g.FormData()
  form.append('a', '1 é'); form.append('f', new g.File(['x\r\ny'], 'n.txt', { type: 'text/plain' }))
  const back = await new g.Response(form).formData()
  assert.deepEqual([back.get('a'), back.get('f').name, back.get('f').type, await back.get('f').text()], ['1 é', 'n.txt', 'text/plain', 'x\r\ny'])
})

test('messages to a worker survive JSON', () => {
  const v = { a: undefined, b: [1n, NaN, -0], m: new Map([[1, new Set(['x'])]]), d: new Date(5), u: new Float32Array([1.5]), $: 'odd' }
  assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(v)))), v)
})

test('window.postMessage: a copy, as a task, for the right origin', () => {
  const { window, wake } = setupWindow(), got: any[] = [], data = { a: [1], self: null as any }
  data.self = data
  window.addEventListener('message', (e: any) => got.push(e))
  window.onmessage = (e: any) => got.push(e.data === got[0].data)
  window.postMessage(data, '*'); data.a.push(2)
  assert.equal(got.length, 0)
  wake()
  const [e, same] = got.splice(0)
  assert.deepEqual([e.data.a, e.data.self === e.data, e.origin, e.source === window, e.target === window, e.isTrusted, e.ports, same], [[1], true, 'https://dominion.invalid', true, true, true, [], true])
  window.onmessage = null
  for (const to of ['https://dominion.invalid', 'https://dominion.invalid/any/path', '/', undefined, { targetOrigin: 'https://dominion.invalid' }, {}]) window.postMessage(1, to)
  for (const to of ['https://example.com', 'http://dominion.invalid', { targetOrigin: 'https://dominion.invalid:8443' }]) window.postMessage(2, to)
  wake()
  assert.deepEqual(got.splice(0).map(e => e.data), [1, 1, 1, 1, 1, 1])
  const name = (fn: () => void) => { try { fn() } catch (e: any) { return e.name } }
  assert.equal(name(() => window.postMessage(1, 'nowhere')), 'SyntaxError')
  for (const v of [() => 1, Symbol('x'), { f() {} }, Promise.resolve(), window.document, window, new window.MessageChannel().port1, new window.Event('x')]) assert.equal(name(() => window.postMessage(v, '*')), 'DataCloneError')
})

test('ports: messages wait for start, keep their order, and ports and buffers transfer', () => {
  const { window, wake } = setupWindow(), { port1, port2 } = new window.MessageChannel(), got: any[] = []
  port1.postMessage(1); port1.postMessage({ n: 2 })
  wake(); assert.deepEqual(got, [])
  port1.postMessage(3)
  port2.onmessage = (e: any) => got.push(e.data)
  wake(); wake(); assert.deepEqual(got.splice(0), [1, { n: 2 }, 3])
  const c = new window.MessageChannel(), bytes = new Uint8Array([1, 2]), name = (fn: () => void) => { try { fn() } catch (e: any) { return e.name } }
  assert.equal(name(() => window.postMessage(() => 1, '*', [bytes.buffer, c.port2])), 'DataCloneError')
  assert.equal(bytes.length, 2, 'nothing moved, because the copy failed')
  c.port1.postMessage('early')
  window.onmessage = (e: any) => { assert.equal(e.data.port, e.ports[0]); e.ports[0].onmessage = (m: any) => got.push(m.data, [...e.data.bytes]) }
  window.postMessage({ port: c.port2, bytes }, '*', [bytes.buffer, c.port2])
  assert.equal(bytes.length, 0)
  c.port1.postMessage('late')
  wake(); wake(); assert.deepEqual(got.splice(0), ['early', [1, 2], 'late', [1, 2]])
  c.port2.postMessage('from the old one')
  c.port1.onmessage = () => got.push('no'); wake(); assert.deepEqual(got, [])
  assert.equal(name(() => c.port1.postMessage(1, [c.port1])), 'DataCloneError')
  c.port1.close(); c.port1.postMessage(1); wake(); assert.deepEqual(got, [])
})
