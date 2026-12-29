import { rt } from '../../src/host.ts'
import { app, BrowserWindow, ipcMain } from '../../src/main.ts'
import { checks, eq, soon } from './lib.ts'

const got = new Map<string, unknown>(), ok: string[] = [], asked: string[] = []
app.on('window-all-closed', () => {})
rt.on('post', (d: any) => { if (d?.t === 'test') got.set(d.what, d.got) })
ipcMain.on('ok', (_e: any, text: string) => ok.push(text))
ipcMain.handle('ask', (_e: any, text: string) => { asked.push(text); return `answer to ${text}` })
let w: any
const says = (what: string, want: unknown) => { if (!got.has(what)) throw new Error(`The page did not report "${what}"`); eq(got.get(what), want, what) }
const T = true
app.whenReady().then(() => checks({
  async 'the page runs to its end'() {
    w = new (BrowserWindow as any)({ show: false, webPreferences: { preload: 'preload.js' } })
    await w.loadFile('index.html')
    await soon(() => got.has('done'), `the end, only ${[...got.keys()]}`)
    eq([got.get('page failed'), got.get('failed after pollution')], [undefined, undefined])
  },
  'values are copied into the receiver\'s own realm'() {
    says('own realm', Array(10).fill(T))
    says('values', [7, [1, { a: 2 }], 5, [1, 2], 2, T, T])
    says('arguments are the preload script\'s own', Array(8).fill(T))
    says('a function comes back as itself', [T, 1, 3])
    says('the API cannot be replaced', ['object', 'function'])
  },
  'elements and events pass only from the preload script to the page'() {
    const no = 'An object could not be cloned.'
    says('elements and events', [no, no, T, T])
  },
  'postMessage reaches both sides, each with its own copy'() {
    const O = 'https://dominion.invalid'
    says('page posts', [[0, 0], [['one', T, T, O], ['two', T, T, O]], [['one', T, T, O, 'n,list'], ['two', T, T, O, 'n']]])
    says('preload posts', [[['back', T, T, O]], [['back', T, T, O, 'n']]])
    says('refused by postMessage', ['DataCloneError', 'DataCloneError', 'DataCloneError', 'DataCloneError', 'SyntaxError'])
    says('buffer', [0, 1, 1])
  },
  'forged messages are refused, or are plain data'() {
    says('forged messages', [])
    says('heard after forging', [[['plain', T, T, 'https://dominion.invalid', 'n,origin,source,__proto__']], [null, null, 0, '{"a":[1]}']])
  },
  'errors keep only their message'() {
    says('a throw', ['threw no', T, T, null])
    says('a rejection', ['later', T, T])
    says('odd throws', Array(3).fill([T, T, 'string']))
  },
  'stack overflows leak nothing'() {
    says('stack overflow in the preload script', [T, T])
    says('stack overflow in the page\'s function', [T, T, 'string'])
    says('called with a nearly full stack', [[], 1])
  },
  'throwing getters and proxies leave the bridge working'() { says('a getter that throws', T); says('a proxy', 1) },
  'prototype pollution does not cross'() {
    const clean = ['undefined', 'undefined', 0, '{"a":[1]}'].map(x => x === 'undefined' ? null : x)
    says('__proto__ is a plain property', clean)
    says('clean after pollution', clean)
    says('objects of the preload script seen by the page', 0)
  },
  async 'only the preload script reaches ipcMain'() {
    says('no second bridge', 'object')
    says('forged arguments', ['number', []])
    says('forged promise results', [4, []])
    says('garbage through cross', [T, 'undefined', 1])
    says('invoke', 'answer to question')
    w.webContents.send('news', 'news')
    await soon(() => ok.includes('got news'), 'news in the preload script')
    eq([ok, asked], [['preload', 'got news'], ['question']])
  },
  async 'a reload ends both contexts, and functions kept from before are gone'() {
    got.clear(); ok.length = 0
    w.reload()
    await soon(() => got.has('done'), 'the end after a reload')
    says('invoke', 'answer to question')
    eq(ok, ['preload'])
    w.destroy()
  },
  async 'contextIsolation: false keeps one context, whose page may use IPC'() {
    got.clear(); ok.length = 0
    w = new (BrowserWindow as any)({ show: false, webPreferences: { preload: 'preload.js', contextIsolation: false } })
    await w.loadFile('index.html')
    await soon(() => ok.includes('page'), 'IPC from the page')
    w.destroy()
  },
}))
