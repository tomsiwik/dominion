// node window.mjs <dominion-ui binary> [--hidden] [--png file]: opens one small window without taking the keyboard, clicks and types in it,
// resizes it and closes it. With --hidden it never shows the window. Its input goes straight to the view, so the user's mouse, keyboard and clipboard stay alone. --png draws with Metal.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [host, ...rest] = process.argv.slice(2), hidden = rest.includes('--hidden'), png = rest.includes('--png') ? rest[rest.indexOf('--png') + 1] : undefined
assert.ok(host, 'which binary?')
const dir = mkdtempSync(join(tmpdir(), 'dominion-window-')), at = name => join(dir, name)
try {
  writeFileSync(at('dominion.json'), JSON.stringify({ name: 'Dominion Window Test', version: '1', main: 'main.js', runtime: 'runtime.js', pages: { 'index.html': 'page.js' } }))
  writeFileSync(at('runtime.js'), 'var send = m => __dominion.send(JSON.stringify(m)), last = 0, call = (m, a) => send({ k: "call", id: ++last, m, a })')
  writeFileSync(at('main.js'), `
    __dominion.onmessage = j => {
      const m = JSON.parse(j)
      if (m.k === 'reply' && !m.ok) send({ k: 'log', text: 'FAIL ' + j })
      if (m.k === 'ev') send({ k: 'log', text: 'EV ' + m.n + ' ' + JSON.stringify(m.d) })
      if (m.k === 'post') send({ k: 'log', text: 'UI ' + m.d })
      if (m.n === 'window:first-frame' && !${hidden}) call('window.show', { id: 1, inactive: true })
      if (m.n === 'window:${hidden ? 'first-frame' : 'show'}') call('window.setSize', { id: 1, width: 360, height: 260 })
    }
    call('window.create', { id: 1, title: 'Dominion Window Test', width: 320, height: 240, show: false, backgroundColor: '#204060' })
    call('window.load', { id: 1, page: 'index.html' })`)
  writeFileSync(at('page.js'), `
    __dominion.onmessage = j => {
      const m = JSON.parse(j)
      if (m.k !== 'ui') return
      send({ k: 'post', to: 0, d: m.t + ' ' + m.id + ' ' + (m.v ?? '') })
      if (m.t === 'pointerdown') send({ k: 'ops', o: [['focus', m.id]] }) // the core leaves this to the page: packages/dom does it
    }
    send({ k: 'ops', o: [['c', 1, 'view', { y: { disp: 'flow-root' } }], ['c', 2, 'text', { t: 'Hello' }], ['c', 3, 'input', { y: { disp: 'block', w: 200, h: 30 } }], ['k', 1, [2, 3]], ['r', 1]] })`)
  const steps = [{ wait: 700 }, { click: [20, 30] }, { wait: 100 }, { type: 'hi' }, { wait: 200 }, { dump: at('dump') }, { access: at('access') }]
  if (png) steps.push({ screenshot: png })
  writeFileSync(at('steps.json'), JSON.stringify([...steps, { wait: 200 }, { quit: true }]))

  let out = ''
  const child = spawn(host, [dir], { env: { ...process.env, DOMINION_AUTOMATION: at('steps.json') }, stdio: ['ignore', 'pipe', 'pipe'] })
  const kill = setTimeout(() => child.kill('SIGKILL'), 20_000)
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d })
  const code = await new Promise(ok => child.on('close', (c, signal) => ok(signal ?? c)))
  clearTimeout(kill)
  const dump = (() => { try { return readFileSync(at('dump'), 'utf8') } catch { return '' } })()
  console.log(out + dump)

  assert.equal(code, 0)
  assert.doesNotMatch(out, /FAIL|step \d+ failed|is not valid/)
  for (const e of ['app:ready', 'window:created', 'window:first-frame', ...(hidden ? [] : ['window:show'])]) assert.match(out, new RegExp(`EV ${e} `))
  // A tiling window manager may choose another size, so the page must have the last one there was.
  const sizes = [...out.matchAll(/EV window:resize (\{.*\})/g)].map(m => JSON.parse(m[1]))
  assert.ok(sizes.length, 'no window:resize')
  assert.match(out, /UI pointerdown 3 /)
  assert.match(out, /UI input 3 hi/)
  assert.deepEqual(JSON.parse(dump.match(/^1 (\[.*?\])/)[1]), [0, 0, sizes.at(-1).width, sizes.at(-1).height])
  assert.match(readFileSync(at('access'), 'utf8'), /Hello/)
  console.log('WINDOW OK')
} finally { rmSync(dir, { recursive: true, force: true }) }
