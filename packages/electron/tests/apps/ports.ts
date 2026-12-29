import { rt } from '../../src/host.ts'
import { app, BrowserWindow, ipcMain, MessageChannelMain } from '../../src/main.ts'
import { checks, eq, soon, wait } from './lib.ts'

const got: [string, any][] = [], heard: string[] = [], names: string[] = []
app.on('window-all-closed', () => {})
rt.on('post', (d: any) => { if (d?.t === 'test') got.push([d.what, d.got]) })
// The test tells the hostile page every name that main gives out, so that it need not guess.
const real = rt.post.bind(rt)
rt.post = ((to: number, d: any, world?: string) => { for (const n of d?.ports ?? []) names.push(n); (real as any)(to, d, world) }) as any
const all = (what: string) => got.filter(g => g[0] === what).map(g => g[1])
const some = (what: string) => soon(() => all(what).length, `"${what}", only ${JSON.stringify(got)}`)
ipcMain.on('steal', () => heard.push('STOLEN')); ipcMain.on('heard', (_e: any, t: string) => heard.push(t))
const open = async () => { const w = new (BrowserWindow as any)({ show: false, webPreferences: { preload: 'preload.js' } }); await w.loadFile('index.html'); return w }
/** A channel with one end in main, which writes down what it hears. */
const channel = (n: string) => { const c = new MessageChannelMain(); c.port1.on('message', (e: any) => heard.push(`${n}: ${JSON.stringify(e.data?.map instanceof Map ? { ...e.data, map: [...e.data.map] } : e.data)}`)); c.port1.on('close', () => heard.push(`${n}: close`)); c.port1.start(); return c }
let a: any, b: any
const kept = channel('kept'), page = channel('page'), other = channel('other')

app.whenReady().then(() => checks({
  async 'main gives a port to a preload script, which hands it to its page'() {
    a = await open(); b = await open()
    a.webContents.postMessage('main-world-port', null, [page.port2])
    await some('page has'); eq(all('page has'), [[1, true, false]])
    await soon(() => heard.length, 'the page in main')
    eq(heard.splice(0), ['page: {"hi":"from the page","map":[[1,2]]}'])
    const inner = channel('inner')
    page.port1.postMessage([1, { two: 2 }]); page.port1.postMessage({ port: inner.port2 }, [inner.port2]); inner.port1.postMessage('hello inside')
    await some('inner port')
    eq(all('in data'), [true])
    eq([all('page port'), all('inner port'), heard.splice(0)], [[[[1, { two: 2 }], 0], ['an object with it', 1]], ['hello inside'], ['inner: "through a port in a port"']])
  },
  async 'a preload script makes a channel and keeps one end'() {
    const answers: unknown[] = [], messages: unknown[] = []
    ipcMain.on('from-preload', (e: any, m: unknown) => { messages.push(m); const [p] = e.ports; p.on('message', (x: any) => answers.push(x.data)); p.start(); p.postMessage('ping') })
    real(a.id, { t: 'patterns' })
    await soon(() => answers.length > 1, 'the echo')
    eq([messages, answers], [[{ n: 1 }], ['sent before the transfer', ['echo', 'ping']]])
    eq(all('channel'), [['DataCloneError', 'DataCloneError', 'DataCloneError']])
    await some('order'); eq(all('order'), [[['1', 0], ['2', 1], ['3', 0]]])
  },
  async 'two windows talk without main'() {
    const c = new MessageChannelMain()
    got.length = 0
    a.webContents.postMessage('keep', 0, [c.port1]); b.webContents.postMessage('main-world-port', 0, [c.port2])
    await some('page port')
    eq(all('page port'), [[['preload got', { hi: 'from the page', map: {} }, 0], 0]])
  },
  async 'a page cannot use the ports of its preload script or of another window, even with their names'() {
    b.webContents.postMessage('keep', 0, [other.port2]); a.webContents.postMessage('keep', 0, [kept.port2])
    kept.port1.postMessage(1); other.port1.postMessage(1)
    await soon(() => heard.length === 2, 'both answers')
    heard.length = got.length = 0
    // The page's own port is in the list too, so leave that name out.
    real(a.id, { t: 'attack', names: names.slice(-2) })
    await some('attacked'); await wait(200)
    eq(heard, [])
    kept.port1.postMessage(2); other.port1.postMessage(2); page.port1.postMessage('still yours')
    await soon(() => heard.length === 2 && all('page port').length, 'the ports after the attack')
    eq([[...heard].sort(), all('page port'), all('cross')], [['kept: ["preload got",2,0]', 'other: ["preload got",2,0]'], [['still yours', 0]], []])
  },
  async 'a transferred port is dead for its page'() {
    heard.length = got.length = 0
    real(a.id, { t: 'give' })
    await some('given'); await wait(200)
    eq(heard, [])
  },
  async 'a port that is handed on in the middle of a burst loses and repeats nothing'() {
    const took: unknown[][] = [], last: unknown[] = [], inner = channel('burst')
    ipcMain.on('took', (_e: any, _who: string, list: unknown[]) => took.push(list))
    ipcMain.on('relayed', (e: any) => { const [p] = e.ports; p.on('message', (m: any) => { last.push(m.data); m.ports[0]?.postMessage('used by main') }); p.on('close', () => last.push('close')); p.start() })
    const count = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => i + from)
    // Main, the page, its preload script, main again
    heard.length = got.length = 0
    let c = new MessageChannelMain()
    a.webContents.postMessage('begin relay', 0, [c.port2])
    for (let i = 0; i < 199; i++) c.port1.postMessage(i)
    c.port1.postMessage(199, [inner.port2]); c.port1.close()
    await soon(() => last.includes('close'), `the end, only ${last.length}`)
    eq([all('took'), took, last, all('leak')], [[count(0, 10)], [count(10, 30)], [...count(30, 200), 'close'], []])
    await soon(() => heard.length, 'the port in the last message'); eq(heard, ['burst: "used by main"'])
    // The page reports the messages of its preload script's port as handled, again and again.
    took.length = last.length = got.length = 0
    c = new MessageChannelMain()
    a.webContents.postMessage('relay', 0, [c.port2])
    real(a.id, { t: 'reports', names: names.slice(-1) })
    await some('reporting')
    for (let i = 0; i < 200; i++) c.port1.postMessage(i)
    c.port1.close()
    await soon(() => last.includes('close'), `the second end, only ${last.length}`)
    eq([took, last], [[count(0, 20)], [...count(20, 200), 'close']])
  },
  async 'a started port keeps its 1500 waiting messages when its partner leaves the script'() {
    let got: unknown[] = []
    ipcMain.on('many', (_e: any, ...all: unknown[]) => { got = all })
    ipcMain.on('many port', (e: any) => e.ports[0].postMessage('end'))
    real(a.id, { t: 'many' })
    await soon(() => got.length, 'all of them')
    eq(got, [1501, 0, 1499])
  },
  async 'a reload with messages waiting closes the ports, and the next page gets none of it'() {
    const held = channel('held'), inside = channel('inside')
    heard.length = got.length = 0
    a.webContents.postMessage('hold', 0, [held.port2])
    for (let i = 0; i < 50; i++) held.port1.postMessage(i)
    held.port1.postMessage('with a port', [inside.port2])
    kept.port1.postMessage('waits for the old page')
    const before = names.slice()
    await a.loadFile('index.html')
    await soon(() => heard.filter(h => h.endsWith('close')).length >= 5, 'five closed ports')
    await wait(200)
    // An answer from before the load may still arrive, an error may not.
    eq(heard.filter(h => h.endsWith('close')).sort(), ['held: close', 'inner: close', 'inside: close', 'kept: close', 'page: close'])
    heard.length = got.length = 0
    real(a.id, { t: 'attack', names: before.slice(-6) })
    await some('attacked'); await wait(200)
    eq([heard, all('page port')], [[], []])
  },
  async 'closing a window with messages waiting closes its ports, on both sides'() {
    const held = channel('held'), between = new MessageChannelMain()
    a.webContents.postMessage('keep', 0, [between.port1]); b.webContents.postMessage('hold', 0, [between.port2]); b.webContents.postMessage('hold', 0, [held.port2])
    for (let i = 0; i < 50; i++) held.port1.postMessage(i)
    heard.length = 0
    b.destroy()
    await soon(() => heard.length === 3, `three closed ports, only ${heard}`)
    eq([...heard].sort(), ['held: close', 'other: close', 'preload: close'])
    held.port1.postMessage('nobody')
    a.destroy()
  },
  async 'window.postMessage waiting at a reload or a close is dropped'() {
    const w = await open()
    heard.length = got.length = 0
    real(w.id, { t: 'patterns' })
    await w.loadFile('index.html')
    await wait(200)
    eq(all('order').length <= 1, true)
    real(w.id, { t: 'patterns' }); w.destroy()
    await wait(200)
    eq(all('channel').length <= 1, true)
  },
}))
