import { contextBridge, ipcRenderer } from '../../src/index.ts'

// Whether a value belongs to this context: its constructors must lead to this global object and to no other.
const mine = (v: any): boolean => { const F = v?.constructor?.constructor; return typeof F !== 'function' || F('return this')() === globalThis }
let kept: any
const own = (v: unknown) => ([globalThis, Array, Array.prototype, Object, Object.prototype, Function, Function.prototype] as unknown[]).includes(v)
// Every message this side hears, and whether all of it is this side's own
const heard: unknown[] = []
window.addEventListener('message', (e: any) => {
  const d = e.data
  heard.push([d?.n ?? String(d), e instanceof MessageEvent && mine(e) && mine(d) && mine(d?.list) && !own(d) && !own(d?.list), e.source === window, e.origin, Object.keys(d ?? {}).join()])
})
contextBridge.exposeInMainWorld('api', {
  number: 7, list: [1, { a: 2 }], date: new Date(5), bytes: new Uint8Array([1, 2]),
  echo: (v: unknown) => v,
  mine: (...all: unknown[]) => all.map(mine),
  // Whether the page made this side take one of its own objects for an argument
  own: (...all: any[]) => all.map(own),
  ownAnswer: (f: () => unknown) => own(f()),
  ownLater: (p: Promise<unknown>) => p.then(own),
  body: () => document.body, event: () => new Event('x'),
  heard: () => heard.splice(0), post: (v: unknown) => window.postMessage(v, '*'),
  fail: () => { throw Object.assign(new TypeError('no'), { secret: 'key' }) },
  reject: async () => { throw new RangeError('later') },
  overflow: () => { const f = (): number => 1 + f(); return f() },
  call: (f: (...a: any[]) => any, ...args: any[]) => f(...args),
  // What the page's function throws, as this side sees it
  caught: (f: () => unknown) => { try { f(); return 'nothing' } catch (e: any) { return [mine(e), e instanceof Error, typeof e?.message] } },
  keep: (f: unknown) => { kept = f }, kept: () => kept,
  clean: () => [({} as any).evil, ([] as any).evil, Object.keys(Object.prototype).length, JSON.stringify({ a: [1] })],
  send: (text: string) => ipcRenderer.send('ok', text),
  ask: (text: string) => ipcRenderer.invoke('ask', text),
})
ipcRenderer.on('news', (_e, text) => ipcRenderer.send('ok', `got ${text}`))
