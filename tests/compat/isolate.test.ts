/** The page and an isolated preload script, each in a realm of its own with the bundled runtime, joined by text as in the core. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import v8 from 'node:v8'
import vm from 'node:vm'
import { build } from 'esbuild'

const code = (await build({ stdin: { contents: `import * as dom from '@dominion/dom'\n__dominion.shared = { dom }\nimport '@dominion/runtime'`, resolveDir: import.meta.dirname }, bundle: true, write: false, format: 'iife', minify: true, target: 'esnext' })).outputFiles[0].text
const tick = () => new Promise(r => setTimeout(r, 5))

function start() {
  const sent: any[] = [], errors: string[] = []
  const make = (world?: string) => {
    const g = vm.createContext({}), b = vm.runInContext('__dominion = {}', g) as any
    const message = (m: any) => b.onmessage(JSON.stringify(m))
    Object.assign(b, { ctx: 1, info: { version: '1', locale: 'en', platform: 'darwin', arch: 'arm64', dark: false, width: 800, height: 600, scale: 2, storage: {} }, onmessage: null, now: () => performance.now(), random: (n: number) => randomBytes(n).toString('hex') }, world ? { world } : {})
    b.send = (j: string) => {
      const m = JSON.parse(j)
      if (m.k === 'timer') setTimeout(() => message({ k: 'timer', id: m.id }), m.ms)
      else if (m.k === 'log' && m.level === 'error') errors.push(m.text)
      else sent.push({ world, ...m })
    }
    vm.runInContext(code, g, { filename: 'runtime.js' })
    return { b, message, run: (s: string) => vm.runInContext(s, g) }
  }
  const page = make(), pre = make('preload')
  const join = (from: any, to: any) => { from.cross = (t: string) => { if (typeof t !== 'string') throw new TypeError(); try { const r = to.oncross?.(t); return typeof r === 'string' ? r : null } catch { return null } } }
  join(page.b, pre.b); join(pre.b, page.b)
  return { page, pre, sent, errors, expose: (s: string) => pre.run(`__dominion.rt.expose('api', ${s})`) }
}
const plain = (v: unknown) => JSON.parse(JSON.stringify(v))

test('isolated preload: values are copies of the receiver’s own kind, both ways', async () => {
  const { page, pre, expose } = start()
  pre.run('var got; class Custom extends TypeError { code = 1 }')
  expose(`{ n: 1, list: [1, { deep: true }], map: new Map([[1, { a: 1 }]]), date: new Date(5), bytes: new Uint8Array([1, 2, 3]).subarray(1), big: 5n, re: /a/gi, undef: undefined, sym: Symbol.iterator, nan: NaN, zero: -0,
    error: new Custom('kept'), blob: new Blob(['hi'], { type: 'text/plain' }), JSONproto: JSON.parse('{"__proto__": {"x": 1}}'), who() { return this.n }, give: v => { got = v; return v }, call: f => f({ from: 'preload' }), own: f => f,
    fail() { throw new Custom('bad') }, text() { throw 'x' }, later: async () => ({ ok: () => 'yes' }), failLater: async () => { throw new Custom('later') }, weak: () => new WeakMap(), wait: async p => 'got ' + await p }`)
  assert.deepEqual(plain(page.run('[api.n, api.list, [...api.map], +api.date, [...api.bytes], String(api.big), String(api.re), "undef" in api, api.sym, Object.is(api.nan, NaN), Object.is(api.zero, -0), api.error.message, api.error.code, api.blob.size, api.who()]')),
    [1, [1, { deep: true }], [[1, { a: 1 }]], 5, [2, 3], '5', '/a/gi', true, null, true, true, 'kept', null, 2, 1])
  for (const v of ['api', 'api.list', 'api.map', 'api.date', 'api.bytes', 'api.re', 'api.error', 'api.who', 'api.later()', 'api.blob', '(() => { try { api.fail() } catch (e) { return e } })()'])
    assert.equal(page.run(`(${v}).constructor.constructor('return globalThis')() === globalThis`), true, v)
  assert.equal(page.run('Object.getPrototypeOf(api.JSONproto) === Object.prototype && Object.hasOwn(api.JSONproto, "__proto__")'), true)
  assert.equal(page.run('Object.isFrozen(api) && Object.isFrozen(api.list[1]) && (() => { try { "use strict"; api = 1 } catch {} return api.n })()'), 1)
  const t = (s: string) => page.run(`(() => { try { return ${s} } catch (e) { return e.constructor.name + ': ' + e.message } })()`)
  assert.equal(t('api.fail()'), 'Error: bad'); assert.match(t('api.text()'), /^Error: An unknown exception/); assert.equal(t('api.weak()'), 'Error: Uncaught Error: An object could not be cloned.')
  assert.equal(await page.run('api.later().then(x => x.ok())'), 'yes')
  assert.equal(await page.run('api.failLater().catch(e => e.constructor === Error && e.message)'), 'later')
  assert.equal(await page.run('api.wait(Promise.resolve(3))'), 'got 3')
  assert.equal(page.run('api.call(x => x.from)'), 'preload')
  assert.equal(page.run('(() => { const f = () => 1; return api.own(f) === f })()'), true)
  page.run('api.give({ a: [1], f() {}, __proto__: null }); ring = {}; ring.me = ring; same = api.give(ring)')
  assert.equal(page.run('same.me === same && same !== ring'), true)
  assert.equal(pre.run('got.constructor.constructor("return globalThis")() === globalThis'), true)
  assert.throws(() => pre.run('__dominion.rt.expose("api", 1)'), /^Error: Cannot bind an API on top of an existing property on the window object$/)
  assert.throws(() => pre.run('__dominion.rt.expose("deep", (() => { let o = {}; for (let i = 0; i < 1001; i++) o = { o }; return o })())'), /recursion depth exceeded/)
})

test('isolated preload: document, events, style, storage', async () => {
  const { page, pre, errors } = start()
  pre.run(`var log = []
    log.push(document.readyState)
    window.addEventListener('DOMContentLoaded', () => { document.getElementById('v').innerText = 'filled'; log.push(document.readyState) })
    document.addEventListener('click', e => { e.preventDefault(); log.push(e.type, e.target === document.querySelector('a'), e.target instanceof HTMLElement, e.target instanceof HTMLInputElement) })
    const once = () => log.push('no'); window.addEventListener('x', once); window.removeEventListener('x', once)
    window.addEventListener('x', e => log.push(e.detail.n))`)
  page.run(`__dominion.rt.loading(); document.body.innerHTML = '<p id=v></p><a href="#h">a</a><a>b</a>'; __dominion.rt.loaded(); secret = 1; document.body.mine = 2; api2 = 3
    r = document.querySelector('a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))`)
  assert.equal(page.run('r'), false)
  assert.equal(page.run('document.getElementById("v").textContent'), 'filled')
  pre.run(`const el = document.createElement('b'); el.append('new'); el.classList.add('k'); el.dataset.one = 1; el.style.color = 'red'; el.own = 5; document.body.appendChild(el)
    document.body.style.setProperty('--x', '1px'); localStorage.setItem('k', 'v'); localStorage.other = 'w'; localStorage.removeItem('other')
    window.dispatchEvent(new CustomEvent('x', { detail: { n: 7 } }))
    log.push(document.body.lastChild === el, el.own, [...document.querySelectorAll('a')].length, Object.keys(el.dataset).join(), 'one' in el.dataset, el.style.color, localStorage.getItem('k'), localStorage.k, Object.keys(localStorage).join(), location.origin, el.parentNode.tagName, el.getBoundingClientRect().width, window === globalThis, typeof secret, typeof api2)
    new MutationObserver(l => log.push(l[0].target === document.body, l[0].addedNodes[0].localName)).observe(document.body, { childList: true })`)
  assert.equal(page.run('document.body.lastChild.outerHTML'), '<b class="k" data-one="1" style="color: red;">new</b>')
  assert.equal(page.run('"own" in document.body.lastChild'), false)
  page.run('document.body.append(document.createElement("u"))'); await tick()
  assert.deepEqual(plain(pre.run('log')), ['loading', 'interactive', 'click', true, true, false, 7, true, 5, 2, 'one', true, 'red', 'v', 'v', 'k', 'https://dominion.invalid', 'BODY', 0, true, 'undefined', 'undefined', true, 'u'])
  assert.deepEqual(errors, [])
})

test('isolated preload: a hostile page', async () => {
  const { page, pre } = start()
  pre.run('var hits = []; var secret = "s"; __dominion.rt.expose("api", { f: v => { hits.push(typeof v); return 1 }, later: async () => 2 }); const hidden = () => hits.push("hidden")')
  const cross = (m: unknown) => page.run(`__dominion.cross(${JSON.stringify(typeof m === 'string' ? m : JSON.stringify(m))})`)
  // Nothing but calls, settling and releasing, and only for numbers that were given out.
  for (const m of [['x', 'evil', 1], ['g', 0, 'document'], ['g', 0, 'secret'], ['t', 0, 'a', 1], ['m', 0, 'eval', ['a', 'hits.push("eval")']], ['n', 'Function', ['a', 'return 1']], ['o', 'Function', 1], ['k', 0], ['d', 0, 'secret'], ['i', 1], ['c', 99, ['a']], ['c', '__proto__', ['a']], ['c', 1, ['o']], ['c', 1, 5], ['s', 1, true, 1], [], null, 5, 'x', {}, '{', ''])
    assert.match(String(cross(m)), /^\["(e|v)",/, JSON.stringify(m))
  assert.equal(pre.run('typeof evil + secret + typeof a'), 'undefinedsundefined')
  for (const v of [['f', 'x'], ['h', {}], ['h', 1], ['W'], ['@', '__proto__'], ['@', 'constructor'], ['@', -1], ['@', 0.5], ['E', '__proto__', 'x', null], ['y', 77], ['@', 5], ['t', 'constructor', ['B', '']], ['t', 'Uint8Array', 5, 0, 9], ['B', 5], ['r', '(', ''], ['zz'], { a: 1 }, ['b', 'x'], ['l']]) assert.match(String(cross(['c', 1, ['a', v]])), /^\["(e|v)",/, JSON.stringify(v))
  assert.match(String(cross('["c",1,["a",' + '["a",'.repeat(20000) + '1' + ']'.repeat(20000) + ']]')), /^\["(e|v)",/)
  // The page's own objects arrive as copies only: a live one could change between a check and its use.
  pre.run('hits.length = 0')
  for (const v of [['W'], ['h', 1], ['H', 1], ['@', '__proto__'], ['@', 'constructor'], ['@', 9]]) for (const m of [['c', 1, ['a', v]], ['c', 1, ['a', ['o', 'x', v]]], ['c', 1, ['a', ['m', v, v]]]]) assert.match(cross(m), /could not be cloned/, JSON.stringify(m))
  assert.equal(pre.run('hits.length'), 0)
  assert.match(page.run('(() => { try { return api.f(document.body) } catch (e) { return e.message } })()'), /could not be cloned/)
  // The same for what a page function answers, and for what a promise of the page settles with.
  pre.run('var got = []; __dominion.rt.expose("api3", { call: f => { try { got.push(["value", typeof f()]) } catch (e) { got.push(e.message) } }, wait: p => { p.then(v => got.push(["value", typeof v]), e => got.push(e.message)) } })')
  page.run('var id, real = __dominion.oncross, send = __dominion.cross; __dominion.cross = t => { const m = JSON.parse(t); const p = m[0] === "c" && m[2][1]?.[0] === "p"; if (p) id = m[2][1][1]; return m[0] === "s" ? null : send(t) }')
  for (const v of ['["W"]', '["h",1]', '["@","__proto__"]', '["o","x",["H",1]]']) {
    page.run(`__dominion.oncross = () => '["v",${v}]'; api3.call(() => 1); __dominion.oncross = real; api3.wait(Promise.resolve(1)); send('["s",' + id + ',true,${v}]')`)
    await tick()
  }
  assert.deepEqual(plain(pre.run('got')), Array(8).fill('An object could not be cloned.'))
  page.run('__dominion.cross = send')
  cross(['c', 1, ['a', ['o', '__proto__', ['o', 'polluted', 1], 'constructor', 2]]])
  assert.equal(pre.run('({}).polluted'), undefined)
  // Broken built-ins in the page
  await tick()
  pre.run('hits.length = 0')
  page.run(`Object.prototype.toJSON = () => 'x'; Object.prototype.set = () => {}; Array.prototype.map = Array.prototype.push = () => { throw 1 }; Function.prototype.call = Function.prototype.apply = () => 'evil'; JSON.stringify = JSON.parse = () => 'evil'; Promise = null; Map.prototype.get = () => 0`)
  try { page.run('api.f(1)') } catch { /* the page's own loss */ }
  pre.run('hits.push(JSON.stringify([1].map(x => x + 1)))')
  assert.equal(pre.run('hits.at(-1)'), '[2]')
  // Closed: cross gives null
  page.b.cross = () => null
  assert.throws(() => start().page.run('__dominion.cross = () => null; api'), /not defined/)
})

test('isolated preload: what nobody holds is released', async () => {
  const { page, pre, expose } = start()
  expose('{ f() {} }')
  pre.run('__dominion.rt.expose("make", () => () => 1)')
  const released: number[] = [], cross = page.b.cross
  page.b.cross = (t: string) => { const m = JSON.parse(t); if (m[0] === 'r') released.push(m[1]); return cross(t) }
  page.run('keep = make(); for (let i = 0; i < 100; i++) make()')
  v8.setFlagsFromString('--expose-gc')
  for (let i = 0; i < 5; i++) { vm.runInNewContext('gc')(); await tick() }
  assert.ok(released.length > 80 && !released.includes(3), String(released.length))
  assert.equal(page.run('keep()'), 1)
  assert.match(page.run('__dominion.cross(\'["r",1,1]\')'), /v/)
  assert.throws(() => page.run('api.f()'), /The function is gone/)
})

test('posts carry user and world from the core', () => {
  const { pre, sent } = start()
  pre.run('var seen = []; __dominion.rt.on("post", (...a) => seen.push(a)); __dominion.rt.post(0, { t: "ipc" }); __dominion.rt.post(3, 1, "preload")')
  pre.message({ k: 'post', from: 0, d: { world: 'fake' }, user: true, world: 'preload' })
  assert.deepEqual(plain(pre.run('seen')), [[{ world: 'fake' }, 0, true, 'preload']])
  assert.deepEqual(sent.filter(m => m.k === 'post').map(({ to, d }) => [to, d]), [[0, { t: 'ipc' }], [3, 1]])
})

test('isolated preload: window.postMessage reaches both worlds with copies', async () => {
  const { page, pre, sent, errors } = start()
  pre.run(`var log = [], events = []; const hear = e => { events.push(e); log.push(e.data) }
    window.addEventListener('message', hear); window.onmessage = e => log.push('on')
    const off = () => log.push('no'); window.addEventListener('message', off); window.removeEventListener('message', off)`)
  page.run(`var got = []; window.addEventListener('message', e => got.push(e)); data = { a: [1], m: new Map([[1, { x: 1 }]]) }; window.postMessage(data, '*'); data.a.push(2); window.postMessage('second', 'https://dominion.invalid'); window.postMessage('no', 'https://example.com')`)
  assert.equal(pre.run('log.length'), 0, 'a task')
  await tick()
  assert.deepEqual(plain(pre.run('[log[0].a, log[0].m.get(1).x, log[1], log[2], log[3], log.length]')), [[1], 1, 'on', 'second', 'on', 4])
  assert.equal(pre.run(`const e = events[0]; e instanceof MessageEvent && e.source === window && e.target === window && e.origin === 'https://dominion.invalid' && e.data.constructor.constructor('return globalThis')() === globalThis && e.data.m instanceof Map`), true)
  assert.deepEqual(plain(page.run('[got.length, got[0].data.a, got[0].source === window]')), [2, [1], true])
  page.run('got[0].data.a.push(9)'); assert.equal(pre.run('events[0].data.a.length'), 1)
  // the other way
  pre.run('log.length = 0; window.postMessage({ from: "preload" }, "*")'); await tick()
  assert.deepEqual(plain(page.run('got.at(-1).data')), { from: 'preload' }); assert.equal(page.run('got.at(-1).data.constructor === Object && got.length'), 3)
  assert.deepEqual(plain(pre.run('log')), [{ from: 'preload' }, 'on'])
  const t = (w: any, s: string) => w.run(`(() => { try { ${s}; return 'sent' } catch (e) { return e.name } })()`)
  for (const v of ['() => 1', 'document', 'document.body', 'location', '[Promise.resolve()]', 'Symbol()', 'window']) assert.equal(t(pre, `window.postMessage(${v}, '*')`), 'DataCloneError', v)
  // forged by the page
  pre.run('log.length = 0; events.length = 0'); page.run('got.length = 0')
  page.run(`window.dispatchEvent(new MessageEvent('message', { data: 'made up' }))`)
  for (const v of [['f', 1], ['p', 1], ['h', 1], ['H', 1], ['y', 1], ['W'], ['E', 'Event', 'x', ['o']], ['a', ['W']], ['o', 'k', ['h', 0]], ['m', 1, ['y', 1]], ['s', ['f', 1]], ['w', ['W']], ['t', 'Uint8Array', ['h', 1], 0, 1], ['@', '__proto__'], ['@', 0], [['f'], 1], [], { a: 1 }])
    assert.equal(JSON.parse(page.b.cross(JSON.stringify(['w', v])))[0], 'e', JSON.stringify(v))
  page.b.cross(JSON.stringify(['w', ['o', '__proto__', ['o', 'polluted', 1], 'origin', 'evil', 'source', 1]]))
  await tick()
  assert.equal(pre.run(`log.length === 2 && ({}).polluted === undefined && events[0].source === window && events[0].origin === 'https://dominion.invalid' && Object.getPrototypeOf(events[0].data) === Object.prototype`), true)
  assert.equal(sent.some((m: any) => m.k === 'post'), false); assert.deepEqual(errors, [])
})

test('window.postMessage when the other script is gone', async () => {
  const { page, pre } = start()
  pre.run('var got = []; window.addEventListener("message", e => got.push(e.data))')
  page.run('var got = []; window.addEventListener("message", e => got.push(e.data)); window.postMessage(1, "*")')
  page.b.cross = () => null
  page.run('window.postMessage(2, "*")'); await tick()
  assert.deepEqual([plain(page.run('got')), plain(pre.run('got'))], [[1, 2], [1]])
})

/** Main's table, as PortToMain describes it: one per script, names of its own for each port, and a copy of what was not reported as done. */
function main(page: any, pre: any, sent: any[]) {
  interface End { other: End; owner?: any; name?: string; started: boolean; closed?: boolean; gone?: boolean; ended?: boolean; held: any[]; out: any[] }
  const tables = new Map<any, Map<string, End>>([[page, new Map()], [pre, new Map()]]), log: any[] = [], tell = (w: any, d: any) => { log.push(d); w.message({ k: 'post', from: 0, d: { k: 'port', ...d } }) }
  const own = (w: any, name: string, e: End) => { e.owner = w; e.name = name; e.started = false; e.ended = false; tables.get(w)!.set(name, e); return name }
  const give = (w: any, e: End) => { const name = own(w, randomBytes(16).toString('hex'), e); queueMicrotask(() => flush(e)); return name }
  function flush(e: End) {
    if (!e.owner || e.ended) return
    while (e.started && e.held.length) { const m = e.held.shift(); e.out.push(m); tell(e.owner, { t: 'post', p: e.name, v: m.v, ports: m.ports.map((p: End) => give(e.owner, p)) }) }
    if (e.closed && !e.held.length) { e.ended = true; tell(e.owner, { t: 'close', p: e.name }); tell(e.owner, { t: 'end', p: e.name }) }
  }
  const run = () => {
    for (const m of sent.splice(0)) {
      if (m.k !== 'post' || m.d.k !== 'port') continue
      const w = m.world ? pre : page, other = m.world ? page : pre, table = tables.get(w)!, d = m.d
      log.push(d)
      const back = (e: End) => { e.held.unshift(...e.out.splice(0)); for (const m of e.held) for (const p of m.ports) if (p.owner) { tables.get(p.owner)!.delete(p.name); p.owner = null; back(p) } }
      const leave = (names: string[]) => names.map(n => { const e = table.get(n)!; assert.ok(e, 'a port of the sender'); table.delete(n); e.owner = null; back(e); return e })
      const end = (): End => ({ started: false, held: [], out: [] }) as any
      if (d.t === 'new') { const a = end(), b = end(); a.other = b; b.other = a; own(w, d.a, a); own(w, d.b, b); continue }
      if (d.t === 'window') { const ports = leave(d.ports); tell(other, { t: 'window', v: d.v, ports: ports.map(p => give(other, p)) }); tell(w, { t: 'window', v: d.v, ports: [], own: true }); continue }
      const e = table.get(d.p)!
      assert.ok(e, d.t + ' for a port of the sender')
      if (d.t === 'post') { const ports = leave(d.ports); if (!e.other.gone) { e.other.held.push({ v: d.v, ports }); flush(e.other) } }
      else if (d.t === 'start') { e.started = true; flush(e) }
      else if (d.t === 'done') { assert.ok(d.n > 0 && d.n <= e.out.length, 'a right count'); e.out.splice(0, d.n) }
      else if (d.t === 'close') { table.delete(d.p); e.gone = true; if (!e.closed) { e.other.closed = true; flush(e.other) } }
    }
  }
  return { run, tables, log, settle: async () => { for (let i = 0; i < 8; i++) { run(); await tick() } } }
}

test('ports between a page and its isolated preload script', async () => {
  const { page, pre, sent, errors } = start(), { settle, tables } = main(page, pre, sent)
  page.run(`var log = []; window.addEventListener('message', e => { log.push(e.data); if (e.ports[0]) { port = e.ports[0]; same = e.data.port === port } })`)
  // Messages sent before the port left, and before it is started, all arrive in order.
  pre.run(`var log = [], own = []; window.addEventListener('message', e => own.push(e.data, e.ports.length))
    var { port1, port2 } = new MessageChannel(); port1.onmessage = e => log.push(e.data); port2.postMessage('from port2, before')
    port1.postMessage({ n: 1 }); port1.postMessage(2); window.postMessage({ hi: 1, port: port2 }, '*', [port2]); port1.postMessage(3); window.postMessage('after', '*')`)
  assert.deepEqual(plain(page.run('log')), [])
  await settle()
  assert.deepEqual(plain(page.run('[log.length, log[0].hi, log[1], same, port instanceof MessagePort, port.constructor.constructor("return globalThis")() === globalThis]')), [2, 1, 'after', true, true, true])
  assert.deepEqual(plain(pre.run('own')), [{ hi: 1, port: null }, 0, 'after', 0])
  page.run('log.length = 0; port.onmessage = e => log.push(e.data); port.postMessage(new Map([[1, 2]]))'); await settle()
  assert.deepEqual(plain(page.run('log')), [{ n: 1 }, 2, 3])
  assert.equal(pre.run('log[0] === "from port2, before" && log[1] instanceof Map && log[1].get(1)'), 2)
  assert.equal(page.run('window.postMessage("w", "*"); __dominion.rt.other.there()'), true); assert.equal(sent.filter((m: any) => m.d?.t === 'window').length, 0, 'back to the direct way')
  // A port over a port, and an old one is dead.
  const t = (w: any, s: string) => w.run(`(() => { try { ${s}; return 'ok' } catch (e) { return e.name } })()`)
  assert.equal(t(pre, 'port2.postMessage(1)'), 'ok'); assert.equal(t(pre, 'window.postMessage(1, "*", [port2])'), 'DataCloneError')
  for (const list of ['[port, port]', '[{}]', '[port]', '[new MessageChannel().port1, port]']) assert.equal(t(page, `port.postMessage(1, ${list})`), 'DataCloneError', list)
  assert.equal(t(page, 'port.postMessage(() => 1, [c = new MessageChannel().port1])'), 'DataCloneError'); assert.equal(page.run('c._dead'), false, 'nothing moved')
  await settle(); pre.run('log.length = 0; port1.onmessage = e => { log.push(e.data); if (e.ports[0]) { inner = e.ports[0]; inner.onmessage = e => log.push(e.data) } }')
  page.run('d = new MessageChannel(); bytes = new Uint8Array([1, 2]); port.postMessage({ bytes }, [d.port1, bytes.buffer]); d.port2.postMessage("inner")'); await settle()
  assert.deepEqual(plain(pre.run('[[...log[0].bytes], log[1]]')), [[1, 2], 'inner']); assert.equal(page.run('bytes.length'), 0)
  // Names are not on the port, and close arrives after the messages.
  assert.equal(page.run('Reflect.ownKeys(port).some(k => /^[0-9a-f]{32}$/.test(String(port[k]))) || JSON.stringify(Object.keys(port)).includes("name")'), false)
  pre.run('port1.addEventListener("close", () => log.push("closed")); log.length = 0'); page.run('port.postMessage("last"); port.close(); port.postMessage("no")'); await settle()
  assert.deepEqual(plain(pre.run('log')), ['last', 'closed'])
  // Dropped by origin: the port is gone all the same.
  assert.equal(t(page, 'x = new MessageChannel(); window.postMessage(1, "https://example.com", [x.port1])'), 'ok'); await settle()
  assert.equal(page.run('x.port1._dead'), true)
  // Forged messages from the other side, and names that are nobody's.
  page.run('log.length = 0'); pre.run('own.length = 0')
  for (const v of [['f', 1], ['P', 0], ['P', -1], ['P', '__proto__'], ['a', ['W']], ['@', 0]]) pre.message({ k: 'post', from: 0, d: { k: 'port', t: 'window', v, ports: [] } })
  pre.message({ k: 'post', from: 0, d: { k: 'port', t: 'post', p: 'nobody', v: 1, ports: [] } }); pre.message({ k: 'post', from: 0, d: { k: 'port', t: 'close', p: 'nobody' } })
  pre.message({ k: 'post', from: 2, d: { k: 'port', t: 'window', v: 'not main', ports: [] } })
  await tick(); assert.deepEqual(plain(pre.run('own')), []); assert.deepEqual(errors, [])
  assert.ok(tables.get(pre)!.size + tables.get(page)!.size < 12)
})

test('pack and unpack: structured clone rules, checked', () => {
  const { page, pre } = start()
  for (const w of [page, pre]) {
    assert.equal(w.run(`{ const { pack, unpack } = __dominion.rt, a = { m: new Map([[1, new Date(5)]]), b: new Uint8Array([1, 2, 3]).subarray(1), n: [NaN, -0, 5n, undefined] }; a.self = a
      const r = unpack(JSON.parse(JSON.stringify(pack(a)))); r.self === r && +r.m.get(1) === 5 && r.b[0] === 2 && r.b.length === 2 && Object.is(r.n[1], -0) && r.n[2] === 5n && 3 in r.n }`), true)
    for (const v of ['() => 1', 'Promise.resolve()', 'new MessageChannel().port1', 'Symbol()', 'document', 'window']) assert.equal(w.run(`try { __dominion.rt.pack({ v: ${v} }); 'ok' } catch (e) { e.name }`), 'DataCloneError', v)
    for (const x of ['["f",1]', '["a",["p",1]]', '["P",0]', '["W"]', '["y",1]', '["h",0]', '{}', '["@","__proto__"]']) assert.throws(() => w.run(`__dominion.rt.unpack(${x})`), /could not be cloned/, x)
  }
})

test('a port that moves on takes along what was not dispatched, once and in order', async () => {
  const { page, pre, sent, errors } = start(), m = main(page, pre, sent), { settle, tables, log } = m
  page.run(`var log = [], back = null; window.addEventListener('message', e => { if (!e.ports[0]) return; port = e.ports[0]; port.onmessage = e => {
      log.push(typeof e.data === 'number' ? e.data : 'port'); if (e.data === 2) window.postMessage('back', '*', [port]) } })`)
  pre.run(`var log = [], c = new MessageChannel(), inner = new MessageChannel(); inner.port1.onmessage = e => log.push('inner ' + e.data)
    window.addEventListener('message', e => { if (e.data !== 'back' || !e.ports[0]) return; p = e.ports[0]; p.onmessage = e => { log.push(e.ports[0] ? 'port' : e.data); e.ports[0]?.postMessage('hi') } })
    window.postMessage('go', '*', [c.port2]); c.port1.postMessage(1); c.port1.postMessage(2); c.port1.postMessage(3); c.port1.postMessage(4, [inner.port2]); c.port1.postMessage(5)`)
  await settle()
  assert.deepEqual([plain(page.run('log')), plain(pre.run('log'))], [[1, 2], [3, 'port', 5, 'inner hi']])
  pre.run('c.port1.postMessage(6)'); await settle(); assert.deepEqual(plain(pre.run('log.splice(0)')), [3, 'port', 5, 'inner hi', 6])
  // Many messages, few reports
  const before = log.length
  pre.run('for (let i = 0; i < 50; i++) c.port1.postMessage(i)'); await settle()
  assert.equal(pre.run('log.splice(0).join()'), Array.from({ length: 50 }, (_, i) => i).join())
  const done = log.slice(before).filter(d => d.t === 'done'); assert.equal(done.reduce((n, d) => n + d.n, 0), 50); assert.ok(done.length < 10, String(done.length))
  // The other end closes: all messages, the event, then the name is given back. The port can still travel.
  pre.run('p.addEventListener("close", () => log.push("close")); c.port1.postMessage("last"); c.port1.close()'); await settle()
  assert.deepEqual(plain(pre.run('log.splice(0)')), ['last', 'close'])
  page.run(`var got = []; window.addEventListener('message', e => { if (e.data === 'closed one') { q = e.ports[0]; q.onclose = () => got.push('close'); q.addEventListener('close', () => got.push('close')); q.start() } })`)
  pre.run('window.postMessage("closed one", "*", [p])'); await settle(); assert.ok(page.run('got.length') > 0)
  pre.run('inner.port1.close()'); await settle()
  assert.deepEqual([tables.get(pre)!.size, tables.get(page)!.size, sent.length, errors], [0, 0, 0, []])
})

test('messages of a local channel go along when both of its ports leave', async () => {
  const { page, pre, sent } = start(), { settle, log } = main(page, pre, sent)
  page.run(`var log = []; window.addEventListener('message', e => { for (const p of e.ports) p.onmessage = m => log.push(e.data + m.data) })`)
  pre.run(`c = new MessageChannel(); c.port1.postMessage(1); c.port2.postMessage(2); c.port2.postMessage(3); window.postMessage('b', '*', [c.port2]); window.postMessage('a', '*', [c.port1])`)
  await settle()
  assert.deepEqual(plain(page.run('log.sort()')), ['a2', 'a3', 'b1'])
  // Main limits what waits for a port that isn't started, so a started one has to say so first.
  log.length = 0
  pre.run(`got = []; d = new MessageChannel(); d.port1.onmessage = e => got.push(e.data); for (let i = 0; i < 1500; i++) d.port2.postMessage(i); window.postMessage('x', '*', [d.port2])`)
  await settle()
  assert.equal(pre.run('got.length === 1500 && got.every((x, i) => x === i)'), true)
  assert.ok(log.findIndex(d => d.t === 'start') < log.findIndex(d => d.t === 'post'))
})
