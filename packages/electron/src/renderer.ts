import './node/process.ts'
import { isMain, rt } from './host.ts'
import { rendererStubs } from './api.gen.ts'
import { decode, encode } from './clone.ts'
import { event } from './event.ts'
import EventEmitter from './node/events.ts'
import { stubs } from './stubs.ts'
import type { FromMain, FromWindow } from './wire.ts'
import * as shared from './shared.ts'
export * from './shared.ts'

const missing = stubs(rendererStubs)
/** Of the runtime: turns MessagePorts into the names main knows them by, and back. */
const ports = { send: (list: unknown[]): string[] => (rt as any).ports.send(list), take: (names: string[]): unknown[] => (rt as any).ports.take(names) }
const pending = new Map<number, PromiseWithResolvers<any>>()
// A reloaded window keeps its context id, so ids start anywhere: a late reply must not settle another page's call.
let lastId = Math.floor(Math.random() * 2 ** 40)

class IpcRenderer extends EventEmitter {
  send(channel: string, ...args: unknown[]): void {
    rt.post(0, { t: 'ipc', c: channel, ...encode(args) } satisfies FromWindow)
  }
  postMessage(channel: string, message: unknown, transfer: unknown[] = []): void {
    // The message is copied before the ports leave, so a value that cannot be copied changes nothing.
    const wire = encode([message])
    rt.post(0, { t: 'ipc', c: channel, ...wire, ports: ports.send(transfer) } satisfies FromWindow)
  }
  invoke(channel: string, ...args: unknown[]): Promise<any> {
    const i = ++lastId, wire = encode(args), p = Promise.withResolvers<any>()
    pending.set(i, p)
    rt.post(0, { t: 'ipc', c: channel, i, ...wire } satisfies FromWindow)
    return p.promise.catch(err => { throw new Error(`Error invoking remote method '${channel}': ${err}`) })
  }
}
export const ipcRenderer = missing.fill(new IpcRenderer(), 'ipcRenderer')

if (!isMain) rt.on('post', (d: FromMain, from) => {
  if (d?.t !== 'ipc' || from !== 0) return
  if (d.i === undefined) return void ipcRenderer.emit(d.c!, event({ sender: ipcRenderer, ports: d.ports?.length ? ports.take(d.ports) : [] }), ...decode(d as any))
  const p = pending.get(d.i)
  pending.delete(d.i)
  if (d.err !== undefined) p?.reject(d.err)
  else p?.resolve(decode(d as any))
})

// Without isolation the preload script and the page share one context, so what crosses the bridge is copied, but nothing is isolated.
// Copying follows shell/renderer/api/electron_api_context_bridge.cc.
const originals = new WeakMap<Function, Function>()
const noException = 'An unknown exception occurred in the isolated context, an error occurred but a valid exception was not thrown.'

function pass(v: any, owner: unknown, seen: Map<unknown, unknown>, depth = 0): any {
  if (depth >= 1000) throw new TypeError('Electron contextBridge recursion depth exceeded.  Nested objects deeper than 1000 are not supported.')
  if (v === null || (typeof v !== 'object' && typeof v !== 'function')) return v
  if (seen.has(v)) return seen.get(v)
  const keep = <T>(copy: T): T => { seen.set(v, copy); return copy }
  // A function that crosses back is the original again.
  if (typeof v === 'function') return originals.get(v) ?? keep(wrap(v, owner))
  if (Array.isArray(v)) return keep(Array.from(v, x => pass(x, v, seen, depth + 1)))
  switch (Object.prototype.toString.call(v)) {
    case '[object Promise]':
      return keep(v.then((x: unknown) => pass(x, undefined, new Map()), (x: unknown) => { throw pass(x, undefined, new Map()) }))
    case '[object Error]': return new Error(typeof v.message === 'string' ? v.message : `Uncaught ${v}`)
    case '[object Object]': {
      const copy = keep({})
      for (const k of Object.keys(v)) {
        Object.defineProperty(copy, k, { value: pass(v[k], v, seen, depth + 2), enumerable: true, configurable: true, writable: true })
      }
      return copy
    }
  }
  // Elements are shared. The rest is cloned, or refused.
  if (typeof Element === 'function' && v instanceof Element) return v
  return keep(decode(encode(v)))
}

function wrap(f: Function, owner: unknown): Function {
  const proxy = (...args: unknown[]) => {
    const seen = new Map()
    const passed = args.map(a => pass(a, undefined, seen))
    let result: unknown
    try {
      result = f.apply(owner, passed)
    } catch (e: any) {
      throw new Error(typeof e?.message === 'string' ? e.message : noException)
    }
    try {
      return pass(result, undefined, new Map())
    } catch (e) {
      throw new Error(`Uncaught ${e}`)
    }
  }
  originals.set(proxy, f)
  return proxy
}

function freeze(v: any): void {
  if (v === null || (typeof v !== 'object' && typeof v !== 'function') || ArrayBuffer.isView(v) || Object.isFrozen(v)) return
  Object.freeze(v)
  for (const k of Object.keys(v)) freeze(v[k])
}

export const contextBridge = missing.fill({
  exposeInMainWorld(key: string, api: unknown): void {
    // In a context of its own, the runtime copies the value to the page as text.
    if ((globalThis as any).__dominion.world === 'preload') return (rt as any).expose(key, api)
    if (key in globalThis) throw new Error('Cannot bind an API on top of an existing property on the window object')
    const value = pass(api, undefined, new Map())
    freeze(value)
    Object.defineProperty(globalThis, key, { value, enumerable: true })
  },
}, 'contextBridge')

export const webFrame = missing.object('webFrame')
export const webUtils = missing.object('webUtils')

export default { ...shared, contextBridge, ipcRenderer, webFrame, webUtils }
