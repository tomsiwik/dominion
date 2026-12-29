// node net.mjs <host binary>: runs net.page.js as main, as a page and as a worker of a small app against a server on 127.0.0.1.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const seen = [] // every request: what a refused case must not contain
const cors = { 'access-control-allow-origin': 'https://dominion.invalid' }
function serve(q, a) {
  const u = new URL(q.url, 'http://x'), p = u.pathname
  let body = ''
  q.on('data', d => { body += d }).on('end', () => {
    seen.push({ method: q.method, path: p, headers: q.headers, body, port: q.socket.localPort })
    const say = (code, h, text = 'secret') => { a.writeHead(code, h); a.end(text) }
    const other = q.socket.localPort === A ? B : A
    if (p === '/seen') return say(200, { 'access-control-allow-origin': '*' }, JSON.stringify(seen.filter(s => s.path === u.searchParams.get('p'))))
    if (p === '/open') return say(200, { ...cors, 'x-hidden': '1', 'x-shown': '2', 'access-control-expose-headers': 'X-Shown', 'set-cookie': 'a=b' }, 'hello')
    if (p === '/star') return say(200, { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'x-any': '1', 'set-cookie': 'a=b' }, 'hello')
    if (p === '/closed') return say(200, { 'x-hidden': '1' })
    if (p === '/wrong') return say(200, { 'access-control-allow-origin': 'https://example.com' })
    if (p === '/two') return say(200, { 'access-control-allow-origin': ['https://dominion.invalid', '*'] })
    if (p === '/null') return say(200, { 'access-control-allow-origin': 'null' }, 'tainted')
    if (p === '/pre') return q.method === 'OPTIONS' ? say(204, { ...cors, 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'X-Mine, content-type' }, '') : say(200, cors, body)
    if (p === '/prestar') return q.method === 'OPTIONS' ? say(204, { ...cors, 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' }, '') : say(200, cors, 'ok')
    if (p === '/prebad') return q.method === 'OPTIONS' ? say(500, { ...cors, 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' }, '') : say(200, cors)
    if (p === '/preno') return q.method === 'OPTIONS' ? say(204, cors, '') : say(200, cors)
    if (p === '/preredirect') return q.method === 'OPTIONS' ? say(302, { ...cors, location: '/prestar' }, '') : say(200, cors)
    if (p === '/hop') return say(Number(u.searchParams.get('s') ?? 302), { ...cors, location: u.searchParams.get('to') }, '')
    if (p === '/hopclosed') return say(302, { location: '/open' }, '')
    if (p === '/away') return say(302, { ...cors, location: `http://127.0.0.1:${other}${u.searchParams.get('to')}` }, '')
    if (p === '/loop') return say(302, { ...cors, location: '/loop' }, '')
    if (p === '/auth') return say(401, { ...cors, 'www-authenticate': 'Basic realm="x"' }, 'who')
    if (p === '/echo') return say(200, cors, body)
    if (p === '/slow') { a.writeHead(200, { ...cors, 'content-type': 'text/event-stream' }); a.write('data: 1\n\n'); q.socket.on('close', () => seen.push({ path: 'aborted' })); return }
    if (p === '/big') return say(200, cors, Buffer.alloc(20e6, 'x'))
    say(404, cors, 'none')
  })
}
function upgrade(q, s) {
  seen.push({ path: q.url, headers: q.headers })
  if (q.url === '/refuse') return s.end('HTTP/1.1 403 No\r\n\r\n')
  if (q.url === '/wsaway') return s.end(`HTTP/1.1 302 Found\r\nlocation: ws://127.0.0.1:${A}/ws\r\n\r\n`)
  const key = createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  const want = q.headers['sec-websocket-protocol']?.split(', ')
  s.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${key}\r\n${want ? `sec-websocket-protocol: ${want.at(-1)}\r\n` : ''}\r\n`)
  const frame = (op, d) => s.write(Buffer.concat([Buffer.from(d.length < 126 ? [0x80 | op, d.length] : [0x80 | op, 126, d.length >> 8, d.length & 255]), d]))
  let buf = Buffer.alloc(0)
  s.on('error', () => {}).on('data', d => {
    buf = Buffer.concat([buf, d])
    for (;;) {
      if (buf.length < 6) return
      let n = buf[1] & 127, at = 2
      if (n === 126) { n = buf.readUInt16BE(2); at = 4 }
      if (buf.length < at + 4 + n) return
      const op = buf[0] & 15, mask = buf.subarray(at, at + 4), m = Buffer.from(buf.subarray(at + 4, at + 4 + n)).map((b, i) => b ^ mask[i & 3])
      buf = buf.subarray(at + 4 + n)
      if (op === 8) { seen.push({ path: 'closed', code: n ? m.readUInt16BE(0) : 0, reason: m.subarray(2).toString() }); frame(8, m); s.end(); return }
      if (op === 1 && m.toString() === 'bye') { const r = Buffer.from('..later'); r.writeUInt16BE(4001, 0); frame(8, r); continue }
      if (op === 1 || op === 2) frame(op, m)
    }
  })
}
const servers = await Promise.all([0, 0].map(() => new Promise(ok => { const s = createServer(serve).on('upgrade', upgrade); s.listen(0, '127.0.0.1', () => ok(s)) })))
const [A, B] = servers.map(s => s.address().port)

const dir = mkdtempSync(join(tmpdir(), 'dominion-net-')), here = import.meta.dirname
const env = `globalThis.A = ${A}; globalThis.B = ${B};\n`
writeFileSync(join(dir, 'dominion.json'), JSON.stringify({ name: 'net', version: '1.0.0', main: 'main.js', runtime: 'runtime.js', pages: { 'index.html': 'page.js' }, connect: [`http://127.0.0.1:${B}`] }))
writeFileSync(join(dir, 'runtime.js'), env)
copyFileSync(join(here, 'net.page.js'), join(dir, 'page.js'))
copyFileSync(join(here, 'net.page.js'), join(dir, 'main.js'))
let out = ''
const child = spawn(process.argv[2], [dir], { stdio: ['ignore', 'pipe', 'pipe'] })
const stop = setTimeout(() => child.kill(), 50_000)
for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d })
await new Promise(ok => child.on('close', ok))
clearTimeout(stop)
for (const s of servers) { s.closeAllConnections(); s.close() }
rmSync(dir, { recursive: true })
// A page is not told why. The log is, and any other reason means that the system tried to reach the app's own host.
const tried = out.split('\n').filter(l => /^\[ctx \d+\] fetch /.test(l) && /invalid[.:/%]*(8443)?\/x: /i.test(l) && !/: (dominion\.invalid is the app itself, which has no server|The host is invalid)$/.test(l))
for (const l of tried) out += `\nFAIL reached the network: ${l}`
const lines = out.split('\n').filter(l => /RESULT|FAIL/.test(l))
console.log(process.argv[3] === '-v' ? out : lines.join('\n'))
process.exit(lines.filter(l => /RESULT .* 0 failed/.test(l)).length === 3 && !lines.some(l => /FAIL/.test(l)) ? 0 : 1)
