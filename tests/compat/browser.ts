/** node browser.ts [filter]. Checks the reference: react-dom on happy-dom against react-dom in a headless Chromium.
 *  Set CHROME to a chrome-headless-shell binary, or let it pick the newest one Playwright has cached. */
import { createServer } from 'node:http'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { bundle, compare, format, list, pool, runCase, type Run } from './harness/run.ts'

function chrome(): string {
  if (process.env.CHROME) return process.env.CHROME
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  const found = existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse()
    .flatMap(d => readdirSync(join(cache, d)).map(s => join(cache, d, s, 'chrome-headless-shell'))).find(p => existsSync(p)) : undefined
  if (!found) throw new Error('no headless Chromium found; set CHROME')
  return found
}

const filter = process.argv[2], cases = list().filter(c => !filter || `${c.file}: ${c.name}`.includes(filter))
const out = await bundle('react-dom')
const frame = (await build({ entryPoints: [join(import.meta.dirname, 'harness/frame.ts')], bundle: true, format: 'esm', write: false, target: 'esnext' })).outputFiles[0].text

/** Frames share one page, eight at a time. Cases about focus run one by one, because only one frame has it. */
const page = `<!doctype html><script type="module">
  const cases = ${JSON.stringify(cases)}, all = cases.map((c, i) => i)
  const one = async i => {
    const f = document.createElement('iframe')
    f.src = '/frame#' + encodeURIComponent(JSON.stringify({ i, ...cases[i] }))
    const done = new Promise(r => { addEventListener('message', function h(e) { if (e.data === i) { removeEventListener('message', h); r() } }); setTimeout(r, 8000) })
    document.body.append(f); f.focus(); await done; f.remove()
  }
  const focus = i => /focus|DOM methods|portal event/i.test(cases[i].name), rest = all.filter(i => !focus(i))
  await Promise.all(Array.from({ length: 8 }, async () => { while (rest.length) await one(rest.shift()) }))
  for (const i of all.filter(focus)) await one(i)
</script><body></body>`

const chromeRuns = await new Promise<Map<string, Run>>((resolve, reject) => {
  const results = new Map<string, Run>(), dir = mkdtempSync(join(tmpdir(), 'compat-chrome-'))
  let child: ChildProcess
  const timer = setTimeout(finish, 90_000)
  function finish() {
    clearTimeout(timer)
    child.on('exit', () => { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); resolve(results) })
    child.kill(); server.closeAllConnections(); server.close()
  }
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname
    const send = (type: string, body: string | Buffer) => { res.setHeader('content-type', type); res.end(body) }
    if (req.method === 'POST') {
      let body = ''
      req.on('data', d => { body += d }).on('end', () => {
        res.end()
        const { i, run } = JSON.parse(body)
        results.set(`${cases[i].file}: ${cases[i].name}`, run)
        if (results.size === cases.length) finish()
      })
    } else if (path === '/') send('text/html', page)
    else if (path === '/frame') send('text/html', '<!doctype html><script type="module" src="/frame.js"></script>')
    else if (path === '/frame.js') send('text/javascript', frame)
    else if (path.endsWith('.mjs')) send('text/javascript', readFileSync(join(out, path.slice(1))))
    else { res.statusCode = 404; res.end() }
  }).listen(0, '127.0.0.1', () => {
    child = spawn(chrome(), ['--no-first-run', `--user-data-dir=${dir}`, '--remote-debugging-port=0', `http://127.0.0.1:${(server.address() as { port: number }).port}/`], { stdio: 'ignore' })
    child.on('error', reject)
  })
})

let differ = 0
const local = await pool(cases, c => runCase(out, c.file, c.name, 'react-dom'))
cases.forEach((c, i) => {
  const name = `${c.file}: ${c.name}`, run = chromeRuns.get(name), diffs = run ? compare(run, local[i]) : null
  if (diffs && !diffs.length) return
  differ++
  console.log(`\n${name}\n${diffs ? diffs.slice(0, 3).map(d => format(d)).join('\n') : '  no result from Chromium'}`)
})
console.log(`\n${cases.length - differ}/${cases.length} cases: happy-dom gives what Chromium gives ("-" is Chromium)`)
