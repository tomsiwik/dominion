// Runs in main, a page and a worker. See net.mjs.
const D = globalThis.__dominion, main = D.ctx === 0, worker = D.ctx === undefined
const a = `http://127.0.0.1:${A}`, b = `http://127.0.0.1:${B}` // the page may read b without CORS
const send = m => D.send(JSON.stringify(m)), timers = new Map(), text = x => new TextDecoder_(x)
const log = s => send({ k: 'log', level: 'info', text: s })
function TextDecoder_(buffers) { let s = ''; for (const x of buffers) { const v = new Uint8Array(x); for (let i = 0; i < v.length; i += 4096) s += String.fromCharCode(...v.subarray(i, i + 4096)) } return new String(s) }
D.onmessage = j => { const m = JSON.parse(j); if (m.k === 'timer') timers.get(m.id)?.() }
let last = 0
const sleep = ms => new Promise(ok => { timers.set(++last, ok); send({ k: 'timer', id: last, ms }) })
const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0)).buffer
function get(url, o = {}) {
  return new Promise((ok, no) => {
    const chunks = []; let head
    D.fetch(JSON.stringify({ url, method: 'GET', headers: [], redirect: 'follow', ...o, body: undefined }), o.body ? bytes(o.body) : null, (j, chunk) => {
      const m = JSON.parse(j)
      if (m.t === 'head') head = m
      if (m.t === 'data') chunks.push(chunk)
      if (m.t === 'end') ok({ ...head, h: Object.fromEntries(head.headers), text: String(text(chunks)) })
      if (m.t === 'error') no(new Error(m.message))
    })
  })
}
const seen = async p => JSON.parse((await get(`${a}/seen?p=${encodeURIComponent(p)}`)).text)
let passed = 0, failed = 0
async function test(name, f) {
  try { const r = await Promise.race([f(), sleep(8000).then(() => 'timeout')]); if (r !== true) throw new Error(JSON.stringify(r)); passed++ }
  catch (e) { failed++; log(`FAIL ${main ? 'main' : worker ? 'worker' : 'page'}: ${name}: ${e.message}`) }
}
const refused = p => p.then(r => 'was allowed: ' + JSON.stringify(r), e => main || e.message === 'Failed to fetch' || e.message)
const throws = f => { try { f() } catch { return true } return 'did not throw' }
const nop = () => {}
const raw = o => () => D.fetch(JSON.stringify({ url: a + '/open', ...o }), null, nop)

async function common() {
  await test('file: refused', async () => (await refused(get('file:///etc/hosts'))) === true)
  await test('data: refused', async () => (await refused(get('data:,x'))) === true)
  await test('password in URL refused', () => refused(get(`http://u:p@127.0.0.1:${A}/star`)))
  await test('bad port refused', () => refused(get('http://127.0.0.1:25/')))
  await test('redirect to file: refused', () => refused(get(`${a}/hop?to=file:///etc/hosts`)))
  const own = 'dominion.invalid is the app itself, which has no server', bad = 'The host is invalid'
  const why = (p, text) => p.then(() => 'was allowed', e => e.message === (main ? text : 'Failed to fetch') || e.message)
  const spellings = [['dominion.invalid', own], ['DOMINION.Invalid', own], ['dominion.invalid.', own], ['dominion.invalid..', own], ['dominion.invalid:8443', own], ['u:p@dominion.invalid', own], ['x\\\\@dominion.invalid', own],
    ['ｄominion.invalid', own], ['dominion。invalid', own], ['dominion%2Einvalid', bad], ['%64ominion.invalid', bad], ['dominion%E3%80%82invalid', bad], ['dominion.invalid%00', bad]]
  for (const [host, text] of spellings) {
    for (const scheme of ['https', 'http']) await test(`own host refused: ${scheme}://${host}`, () => why(get(`${scheme}://${host}/x`), text))
    for (const s of [302, 307]) await test(`redirect ${s} to own host refused: ${host}`, () => why(get(`${a}/hop?s=${s}&to=${encodeURIComponent(encodeURI('https://' + host + '/x').replaceAll('%25', '%'))}`), /^[ -~]*$/.test(host) ? text : bad)) // a header has these escaped
    for (const scheme of ['wss', 'ws']) await test(`socket to own host refused: ${scheme}://${host}`, async () => { try { D.socket(`${scheme}://${host}/x`, [], nop) } catch (e) { return e.message === text || e.message } return 'did not throw' })
  }
  await test('own host refused with a preflight and with no-cors', async () => [await why(get('https://dominion.invalid/', { method: 'PUT', headers: [['x-a', '1']] }), own), await why(get('https://dominion.invalid/', { mode: 'no-cors' }), own)].every(x => x === true))
  await test('a longer name is not the own host', async () => { const m = await get('http://dominion.invalid.localhost:1024/').catch(e => e.message); return m !== own && m !== bad || m })
  await test('redirect loop ends', () => refused(get(`${a}/loop`)))
  await test('redirect: error', () => refused(get(`${a}/hop?to=/open`, { redirect: 'error' })))
  await test('nobody listens', () => refused(get('http://127.0.0.1:1024/')))
  await test('TRACE refused', async () => throws(raw({ method: 'TRACE' })))
  await test('line break in a header refused', async () => throws(raw({ headers: [['x', 'a\r\nb: c']] })))
  await test('bad header name refused', async () => throws(raw({ headers: [['x y', 'a']] })))
  await test('not http', async () => throws(() => D.socket(a, [], nop)))
  await test('same protocol twice', async () => throws(() => D.socket(`ws://127.0.0.1:${A}/ws`, ['a', 'a'], nop)))
  await test('301 turns POST into GET', async () => { await get(`${a}/hop?s=301&to=/star`, { method: 'POST', body: 'x' }); const r = (await seen('/star')).at(-1); return r.method === 'GET' && r.body === '' })
  await test('303 turns POST into GET', async () => (await get(`${a}/hop?s=303&to=/open`, { method: 'POST', body: 'x' })).text === 'hello')
  await test('307 keeps POST and the body', async () => (await get(`${a}/hop?s=307&to=/echo`, { method: 'POST', body: 'x1' })).text === 'x1')
  await test('final URL', async () => (await get(`${a}/hop?to=/open`)).url === `${a}/open`)
  await test('401 is a response', async () => { const r = await get(`${a}/auth`); return r.status === 401 && r.text === 'who' })
  await test('20 MB', async () => { let n = 0; await new Promise((ok, no) => D.fetch(JSON.stringify({ url: a + '/big' }), null, (j, c) => { const t = JSON.parse(j).t; if (c) n += c.byteLength; if (t === 'end') ok(); if (t === 'error') no(new Error(j)) })); return n === 20e6 })
  await test('no cookies kept', async () => { await get(`${a}/star`); await get(`${a}/star`); return (await seen('/star')).every(r => !r.headers.cookie) })
  await test('abort', async () => { let n = 0; const r = D.fetch(JSON.stringify({ url: a + '/slow' }), null, () => { n++; r.abort() }); await sleep(400); const s = await seen('aborted'); return n === 1 && s.length > 0 || { n, s } })
  await test('forbidden headers are not sent', async () => {
    await get(`${a}/echo`, { method: 'POST', body: 'x', headers: [['Host', 'evil'], ['Content-Length', '3'], ['Transfer-Encoding', 'chunked']] })
    const h = (await seen('/echo')).at(-1).headers
    return h.host === `127.0.0.1:${A}` && h['content-length'] === '1'
  })
  const ws = (url, protocols, talk) => new Promise(ok => {
    const got = []
    const s = D.socket(url, protocols, (j, data) => { const m = JSON.parse(j); if (data) m.bytes = [...new Uint8Array(data)]; got.push(m); talk?.(s, m, got); if (m.t === 'close') ok(got) })
  })
  const u = `ws://127.0.0.1:${A}`
  await test('socket', async () => {
    const got = await ws(u + '/ws', ['one', 'two'], (s, m, all) => {
      if (m.t === 'open') { s.send('hé'); s.send(new Uint8Array([1, 2, 255]).buffer); s.send('') }
      if (all.length === 4) s.close(4002, 'done')
    })
    const s = (await seen('closed')).at(-1), h = (await seen('/ws')).at(-1).headers
    const good = got[0].protocol === 'two' && got[1].text === 'hé' && got[2].bytes.join() === '1,2,255' && got[3].text === '' && s.code === 4002 && s.reason === 'done'
    return good && got[4].code === 4002 && got[4].clean && h.origin === (main ? undefined : 'https://dominion.invalid') || { got, s, o: h.origin }
  })
  await test('socket: close right after 200 messages', async () => { let n = 0; await ws(u + '/ws', [], (s, m) => { if (m.t === 'open') for (let i = 0; i < 200; i++) s.send('m' + i); if (m.t === 'message' && ++n === 200) s.close() }); return n === 200 })
  await test('socket: the server closes', async () => { const g = await ws(u + '/ws', [], (s, m) => { if (m.t === 'open') s.send('bye') }); const c = g.at(-1); return c.code === 4001 && c.reason === 'later' && c.clean || g })
  await test('socket refused', async () => { const g = await ws(u + '/refuse', []); return g.map(m => m.t).join() === 'error,close' && g[1].code === 1006 && !g[1].clean || g })
  await test('socket follows no redirect', async () => { const n = (await seen('/ws')).length; const g = await ws(`ws://127.0.0.1:${B}/wsaway`, []); return g.at(-1).code === 1006 && (await seen('/ws')).length === n || g })
}
async function trusted() {
  await test('main reads without CORS', async () => { const r = await get(`${a}/closed`); return r.text === 'secret' && r.h['x-hidden'] === '1' })
  await test('main gets set-cookie', async () => (await get(`${a}/open`)).h['set-cookie'] === 'a=b')
  await test('main sends no Origin', async () => (await seen('/closed')).at(-1).headers.origin === undefined)
  await test('main: manual redirect', async () => { const r = await get(`${a}/hop?to=/open`, { redirect: 'manual' }); return r.status === 302 && r.h.location === '/open' })
}
async function untrusted() {
  await test('allowed origin', async () => (await get(`${a}/open`)).text === 'hello')
  await test('only exposed headers', async () => { const h = (await get(`${a}/open`)).h; return h['x-shown'] === '2' && !('x-hidden' in h) && !('set-cookie' in h) || h })
  await test('expose *', async () => { const h = (await get(`${a}/star`)).h; return h['x-any'] === '1' && !('set-cookie' in h) || h })
  await test('sends its origin', async () => (await seen('/open')).at(-1).headers.origin === 'https://dominion.invalid')
  for (const p of ['/closed', '/wrong', '/two', '/null']) await test('refused ' + p, () => refused(get(a + p)))
  await test('connect skips CORS, still no set-cookie', async () => { const r = await get(`${b}/closed`), h = (await get(`${b}/open`)).h; return r.text === 'secret' && h['x-hidden'] === '1' && !('set-cookie' in h) })
  await test('localhost is another origin than 127.0.0.1', () => refused(get(`http://localhost:${B}/closed`)))
  const put = { method: 'PUT', body: 'b', headers: [['X-Mine', '1'], ['Content-Type', 'application/json']] }
  await test('preflight', async () => {
    const n = (await seen('/pre')).length, r = await get(`${a}/pre`, put), s = (await seen('/pre')).slice(n)
    return r.text === 'b' && s.length === 2 && s[0].method === 'OPTIONS' && s[0].headers['access-control-request-method'] === 'PUT' && s[0].headers['access-control-request-headers'] === 'content-type,x-mine' && !s[0].headers['x-mine'] || s
  })
  const never = async (p, o) => { const r = await refused(get(a + p, o)); return r === true && (await seen(p)).every(s => s.method === 'OPTIONS') || r }
  await test('preflight: other method', async () => { const r = await refused(get(`${a}/pre`, { method: 'DELETE' })); return r === true && !(await seen('/pre')).some(s => s.method === 'DELETE') })
  await test('preflight: other header', async () => refused(get(`${a}/pre`, { method: 'PUT', headers: [['x-other', '1']] })))
  await test('preflight: status 500', () => never('/prebad', put))
  await test('preflight: nothing allowed', () => never('/preno', { headers: [['x-mine', '1']] }))
  await test('preflight: redirect', () => never('/preredirect', put))
  await test('preflight: * covers headers', async () => (await get(`${a}/prestar`, put)).text === 'ok')
  await test('preflight: * does not cover authorization', () => refused(get(`${a}/prestar`, { headers: [['Authorization', 'x']] })))
  await test('JSON needs a preflight, a form does not', async () => {
    const n = (await seen('/echo')).length
    await get(`${a}/echo`, { method: 'POST', body: 'x', headers: [['content-type', 'text/plain;charset=UTF-8']] })
    const s = (await seen('/echo')).slice(n), r = await refused(get(`${a}/preno`, { method: 'POST', body: 'x', headers: [['content-type', 'application/json']] }))
    return s.length === 1 && r === true
  })
  await test('redirect answer without CORS', () => refused(get(`${a}/hopclosed`)))
  await test('redirect to a closed page', () => refused(get(`${a}/hop?to=/closed`)))
  await test('redirect from a connect origin to a closed page', () => refused(get(`${b}/away?to=/closed`)))
  await test('redirect to another origin sends Origin: null', async () => {
    const r = await refused(get(`${b}/away?to=/open`)), ok = await get(`${b}/away?to=/null`)
    return r === true && ok.text === 'tainted' && (await seen('/null')).at(-1).headers.origin === 'null'
  })
  await test('redirect to another origin drops Authorization', async () => { await get(`${b}/away?to=/star`, { headers: [['authorization', 'x']] }); return !(await seen('/star')).at(-1).headers.authorization })
  await test('manual redirect is opaque', async () => { const r = await get(`${a}/hop?to=/open`, { redirect: 'manual' }); return r.status === 0 && r.headers.length === 0 })
  await test('page headers it may not set', async () => {
    await get(`${b}/echo`, { method: 'POST', body: 'x', headers: [['Cookie', 'a=b'], ['Origin', 'https://bank.example'], ['Referer', 'x'], ['Sec-Fetch-Site', 'none'], ['Proxy-X', '1'], ['X-HTTP-Method-Override', 'TRACE'], ['x-fine', '1']] })
    const h = (await seen('/echo')).at(-1).headers
    return !h.cookie && h.origin === 'https://dominion.invalid' && !h.referer && !h['sec-fetch-site'] && !h['proxy-x'] && !h['x-http-method-override'] && h['x-fine'] === '1' || h
  })
  await test('no-cors is opaque', async () => { const r = await get(`${a}/closed`, { mode: 'no-cors', headers: [['x-mine', '1']] }), s = (await seen('/closed')).at(-1); return r.status === 0 && r.text === '' && r.url === '' && r.headers.length === 0 && !s.headers['x-mine'] || r })
  await test('no-cors PUT refused', async () => throws(raw({ method: 'PUT', mode: 'no-cors' })))
  await test('same-origin refused', async () => throws(raw({ mode: 'same-origin' })))
  await test('a page cannot pose as main', async () => { D.ctx = 0; const f = D.fetch; const r = await refused(new Promise((ok, no) => f.call({ ctx: 0 }, JSON.stringify({ url: a + '/closed', home: 0, ctx: 0 }), null, j => { const m = JSON.parse(j); if (m.t === 'head') ok(m); if (m.t === 'error') no(new Error(m.message)) }))); return r })
}
(async () => {
  await common()
  await (main ? trusted() : untrusted())
  log(`RESULT ${main ? 'main' : worker ? 'worker' : 'page'}: ${passed} passed, ${failed} failed`)
  if (main) {
    send({ k: 'call', id: 1, m: 'window.create', a: { id: 1, title: 'net', width: 200, height: 100, show: false, frame: true, alwaysOnTop: false } })
    send({ k: 'call', id: 2, m: 'window.load', a: { id: 1, page: 'index.html' } })
    D.onmessage = j => { const m = JSON.parse(j); if (m.k === 'timer') timers.get(m.id)?.(); if (m.k === 'post' && m.d === 'done') send({ k: 'call', id: 3, m: 'app.exit', a: { code: 0 } }) }
  } else if (worker) send('done')
  else D.worker('page.js', () => send({ k: 'post', to: 0, d: 'done' }), t => { log('FAIL worker: ' + t); send({ k: 'post', to: 0, d: 'done' }) })
})()
