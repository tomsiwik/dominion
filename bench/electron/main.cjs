// Electron side of the benchmark: one window, plus instrumentation that starts after the page has loaded.
const { app, BrowserWindow, net, protocol, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const steps = JSON.parse(process.env.BENCH_STEPS || '[]')
const trace = (name, data) => process.stdout.write(`trace ${JSON.stringify({ name, ...data })}\n`)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// Runs in the page. Resolves with the first contentful paint, which Chromium stamps when the frame is presented.
function firstPaint() {
  return new Promise((done) => {
    new PerformanceObserver((list, observer) => {
      const e = list.getEntriesByName('first-contentful-paint')[0]
      if (!e) return
      observer.disconnect()
      done({
        at: performance.timeOrigin + e.startTime, startTime: e.startTime,
        paintTime: e.paintTime ?? null, presentationTime: e.presentationTime ?? null,
        visible: document.visibilityState === 'visible',
      })
    }).observe({ type: 'paint', buffered: true })
  })
}

// Runs in the page. Times clicks as js-framework-benchmark does: requestAnimationFrame, then a MessageChannel post.
function install() {
  const channel = new MessageChannel()
  let run
  channel.port1.onmessage = () => { run.end = performance.now(); run.done?.() }
  addEventListener('click', (e) => {
    run.event = e.timeStamp
    run.handler = performance.now()
    requestAnimationFrame(() => channel.port2.postMessage(0))
  }, true)
  const entries = []
  new PerformanceObserver((list) => entries.push(...list.getEntries())).observe({ type: 'event', durationThreshold: 16 })
  window.__bench = {
    arm(selector) {
      run = { event: 0, handler: 0, end: 0 }
      const r = document.querySelector(selector)?.getBoundingClientRect()
      return r && { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }
    },
    async result() {
      if (!run.end) await new Promise((done) => { run.done = done })
      await new Promise((done) => setTimeout(done, 120))
      // Event Timing: input to presentation, rounded to 8 ms by Chromium. Absent below 16 ms.
      const e = entries.find((x) => x.name === 'click' && Math.abs(x.startTime - run.event) < 1)
      return {
        ms: run.end - run.event, fromHandlerMs: run.end - run.handler, presentedMs: e ? e.duration : null,
        rows: document.querySelectorAll('.row').length, visible: document.visibilityState === 'visible',
      }
    },
  }
}

// TanStack Start's build uses absolute URLs and real routes, so it is served from its own scheme. The others use loadFile.
const isStart = fs.existsSync(path.join(__dirname, '_shell.html'))
if (isStart) protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }])
function serveStart() {
  protocol.handle('app', (request) => {
    const file = path.join(__dirname, path.normalize(new URL(request.url).pathname))
    return net.fetch(pathToFileURL(path.extname(file) ? file : path.join(__dirname, 'index.html')).href)
  })
  // The stock CSS imports Google Fonts. Blocked, so the network is not part of the measurement.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_d, done) => done({ cancel: true }))
}

app.whenReady().then(async () => {
  if (isStart) serveStart()
  const win = new BrowserWindow({ width: 1000, height: 800, x: 200, y: 120, show: false, alwaysOnTop: true, frame: false })
  win.showInactive()
  const page = win.webContents
  page.on('render-process-gone', (_e, d) => trace('error', { message: `renderer gone: ${d.reason}` }))
  await (isStart ? win.loadURL('app://bench/') : win.loadFile(path.join(__dirname, 'index.html')))
  trace('first-frame', await page.executeJavaScript(`(${firstPaint})()`))
  if (!steps.length) return
  await page.executeJavaScript(`(${install})()`)
  await sleep(500)
  for (const { click, name } of steps) {
    const at = await page.executeJavaScript(`__bench.arm(${JSON.stringify(click)})`)
    if (!at) return trace('error', { message: `no element ${click}` })
    page.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...at })
    page.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...at })
    trace('step', { step: name ?? null, click, ...(await page.executeJavaScript('__bench.result()')) })
    await sleep(100)
  }
  trace('steps-done', {})
}).catch((e) => trace('error', { message: String(e) }))
app.on('window-all-closed', () => app.quit())
