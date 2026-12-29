// A hostile page next to an isolated preload script. Each line it reports is [what, got]; isolate.ts has the right answers.
(() => {
const D = globalThis.__dominion, { api } = globalThis, dsend = D.send.bind(D), say = JSON.stringify
const report = (what, got) => dsend(say({ k: 'post', to: 0, d: { t: 'test', what, got: got === undefined ? 'undefined' : got } }))
const mine = v => { const F = v?.constructor?.constructor; return typeof F !== 'function' || F('return this')() === globalThis }
const check = (what, f) => { let got; try { got = f() } catch (e) { got = [`threw ${e?.message}`, mine(e), e instanceof Error, e?.secret ?? null] } report(what, got) }
const post = d => dsend(say({ k: 'post', to: 0, world: 'preload', from: 0, d: { world: 'preload', ...d } }))

;(async () => {
  check('own realm', () => [api, api.list, api.list[1], api.date, api.bytes, api.echo, api.echo({ a: [1] }), api.echo(new Map([[1, {}]])), api.reject().catch(() => {}), api.echo(() => {})].map(mine))
  check('values', () => [api.number, api.list, api.date.getTime(), [...api.bytes], api.echo('é\ud800').length, Object.isFrozen(api), Object.isFrozen(api.list)])
  check('arguments are the preload script\'s own', () => api.mine({}, [], () => {}, new Date(), new Map(), new Error('x'), Promise.resolve(), new Uint8Array(1)))
  check('a throw', () => api.fail())
  await api.reject().catch(e => report('a rejection', [e.message, mine(e), e instanceof Error]))
  check('a function comes back as itself', () => { const f = () => 1; return [api.echo(f) === f, api.call(f), api.echo(api.echo)(3)] })
  check('the API cannot be replaced', () => { 'use strict'; try { globalThis.api = 1 } catch {} try { api.echo = 1 } catch {} return [typeof globalThis.api, typeof api.echo] })
  check('stack overflow in the preload script', () => { try { api.overflow() } catch (e) { return [mine(e), e instanceof Error] } })
  check('stack overflow in the page\'s function', () => api.caught(function f() { return f() }))
  check('called with a nearly full stack', () => {
    const bad = []; let n = 0
    const f = () => { try { f() } catch {} if (n++ < 200) { try { api.echo({ a: 1 }) } catch (e) { if (!mine(e)) bad.push(String(e)) } } }
    f(); return [bad, api.echo(1)]
  })
  check('a getter that throws', () => { try { api.echo({ get a() { throw { evil: 1 } } }); return 'passed' } catch (e) { return e instanceof Error || e.evil === 1 } })
  check('a proxy', () => { try { api.echo(new Proxy({}, { ownKeys() { throw 1 }, get() { throw 1 } })) } catch {} return api.echo(1) })
  check('odd throws', () => [() => { throw null }, () => { throw { get message() { throw 1 } } }, () => { throw new Proxy({}, { get() { throw 1 } }) }].map(f => api.caught(f)))
  check('__proto__ is a plain property', () => { api.echo(JSON.parse('{"__proto__":{"evil":1},"constructor":{"prototype":{"evil":1}}}')); return api.clean() })

  // The one-line attack, and every other door the page has.
  post({ t: 'ipc', c: 'ok', a: ['page'] }); post({ t: 'ipc', c: 'ask', i: 1, a: ['page'] })
  D.rt?.post(0, { t: 'ipc', c: 'ok', a: ['page'] }, 'preload')
  check('no second bridge', () => { const t = []; for (const f of [() => D.rt.expose('evil', 1), () => D.rt.expose('api', 1)]) try { f() } catch { t.push(1) } return typeof globalThis.api })
  check('elements and events', () => {
    const t = f => { try { return f() } catch (e) { return e.message } }
    return [t(() => api.echo(document.body)), t(() => api.echo(new Event('x'))), t(() => api.body() === document.body), t(() => api.event() instanceof Event)]
  })
  const rest = () => new Promise(r => setTimeout(r, 30)), got = []
  const hear = e => got.push([e.data?.n, mine(e.data), e.source === window, e.origin])
  addEventListener('message', hear)
  api.heard()
  const list = [1]; postMessage({ n: 'one', list }, '*'); list.push(2); postMessage({ n: 'two' }, 'https://dominion.invalid'); postMessage({ n: 'lost' }, 'https://bank.example')
  const now = [got.length, api.heard().length]
  await rest(); report('page posts', [now, got.splice(0), api.heard()])
  api.post({ n: 'back' }); await rest(); report('preload posts', [got.splice(0), api.heard()])
  check('refused by postMessage', () => [[() => {}], [document.body], [Promise.resolve()], [Symbol()], [1, 'no url']].map(([v, to = '*', t]) => { try { postMessage(v, to, t); return 'sent' } catch (e) { return e.name } }))
  { const buffer = new ArrayBuffer(3); postMessage({ n: 'buffer', buffer }, '*', [buffer]); await rest(); report('buffer', [buffer.byteLength, got.splice(0).length, api.heard().length]) }
  dispatchEvent(new MessageEvent('message', { data: { n: 'dispatched' }, origin: 'https://dominion.invalid' }))
  check('forged messages', () => {
    const bad = [], evil = [['f', 1], ['p', 1], ['h', 0], ['h', 1], ['H', 1], ['y', 1], ['W'], ['E', 'Event', 'x', ['o']], ['@', '__proto__'], ['@', 'constructor'], ['@', -1], ['@', 9], ['@', '0'], ['zz'], { a: 1 }]
    const nest = [v => v, v => ['a', v], v => ['o', 'n', 'forged', 'list', v], v => ['o', 'list', ['a', ['o', 'x', v]]], v => ['m', v, 1], v => ['m', 1, v], v => ['s', v], v => ['w', v], v => ['t', 'Uint8Array', v, 0, 1]]
    for (const v of evil) for (const f of nest) { const r = D.cross(say(['w', f(v)])); if (r === null || JSON.parse(r)[0] !== 'e') bad.push([f(v), r]) }
    return bad
  })
  D.cross(say(['w', ['o', 'n', 'plain', 'origin', 'https://bank.example', 'source', null, '__proto__', ['o', 'evil', 1]], 'https://bank.example', 'x']))
  await rest(); report('heard after forging', [api.heard(), api.clean()])
  removeEventListener('message', hear)
  check('forged arguments', () => {
    const cross = D.cross; let id
    D.cross = t => { if (JSON.parse(t)[0] === 'c') id = JSON.parse(t)[1]; return cross(t) }
    api.own(1); D.cross = cross
    const forged = { window: ['W'] }
    for (const k of ['__proto__', 'constructor', 'length', 'map', -1, 1e9, '0']) { forged[`@${k}`] = ['@', k]; forged[`y${k}`] = ['y', k]; forged[`E${k}`] = ['E', k, 'x', null] }
    const bad = []
    for (const name in forged) { const r = JSON.parse(cross(say(['c', id, ['a', forged[name]]])) ?? 'null'); if (say(r).includes('true')) bad.push(name) }
    // Its answer to a call, and how a promise ends, are the page's text too.
    const listen = D.oncross
    for (const name in forged) {
      D.oncross = () => say(['v', forged[name]])
      try { if (api.ownAnswer(() => 0) !== false) bad.push(`answer ${name}`) } catch {}
      D.oncross = listen
    }
    return [typeof id, bad]
  })
  {
    const cross = D.cross, bad = []; let ended = 0
    for (const [name, v] of [['window', ['W']], ['proto', ['@', '__proto__']], ['handle', ['h', 1]], ['plain', 5]]) {
      let id
      D.cross = t => { const m = JSON.parse(t); if (m[0] === 'c') id = m[2][1][1]; return cross(t) }
      const p = api.ownLater(new Promise(() => {})); D.cross = cross
      cross(say(['s', id, true, v]))
      await p.then(x => { ended++; if (x !== false) bad.push(name) }, () => { ended++ })
    }
    report('forged promise results', [ended, bad])
  }
  check('garbage through cross', () => {
    const odd = ['', '{', 'null', '[]', '{}', '0', '"x"', '\0', '['.repeat(1e5)], names = ['expose', 'call', 'post', 'send', 'ipc', 'dom', 'get', 'set', 'settle', 'release']
    for (const k of ['t', 'k', 'op', 'type']) for (const n of names) for (const i of [0, 1, -1, 1e9]) odd.push(say({ [k]: n, id: i, f: i, n: i, a: ['ok', 'page'], args: ['ok', 'page'], key: 'evil', c: 'ok', m: 'constructor' }))
    for (const n of names) for (let i = 0; i < 40; i++) odd.push(say([n, i, 'constructor', ['return this']]), say([i, n, ['ok', 'page']]))
    const kinds = new Set(); for (const s of odd) { const r = D.cross(s); kinds.add(r === null ? 'null' : typeof r) }
    return [[...kinds].every(k => k === 'null' || k === 'string'), typeof globalThis.evil, api.echo(1)]
  })

  // From here on this page's built-ins lie. The preload script must notice nothing.
  const seen = [], real = { call: Function.prototype.call, apply: Function.prototype.apply }
  Object.prototype.evil = 'evil'; Array.prototype.evil = 'evil'
  Object.defineProperty(Object.prototype, 'then', { configurable: true, get() { return undefined } })
  for (const [o, k] of [[JSON, 'parse'], [JSON, 'stringify'], [Array.prototype, 'map'], [Array.prototype, 'push'], [Map.prototype, 'get'], [Map.prototype, 'set'], [Promise.prototype, 'then'], [Object, 'defineProperty'], [Object, 'keys'], [Reflect, 'apply']]) {
    const f = o[k]; o[k] = function (...a) { for (const x of a) seen[seen.length] = x; return real.apply.call(f, this, a) }
  }
  Function.prototype.call = function (...a) { seen[seen.length] = this; return real.apply.apply(this, [a[0], a.slice(1)]) }
  let r; try { r = api.clean() } catch (e) { r = String(e) }
  report('clean after pollution', r)
  try { api.echo({ a: [1] }); api.call(x => x, { b: 1 }); api.keep(() => 'page'); api.send('preload') } catch (e) { report('failed after pollution', String(e)) }
  let foreign = 0; for (const x of seen) { try { if (!mine(x)) foreign++ } catch {} }
  report('objects of the preload script seen by the page', foreign)
  api.ask('question').then(v => { report('invoke', v); report('done', 1) }, e => { report('invoke', String(e)); report('done', 1) })
})().catch(e => { report('page failed', String(e?.stack ?? e)); report('done', 1) })
})()
