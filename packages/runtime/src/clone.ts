import { Event, EventTarget } from '@dominion/dom'
import { Blob } from './blob.ts'
import { DOMException } from './web/base.js'

/** Objects that look plain but stand for something that can't be copied */
export const uncloneable = new WeakSet<object>()

/** structuredClone for plain data, Map, Set, Date, RegExp, Error and buffers, with cycles. */
export function clone<T>(value: T, seen = new Map<any, any>()): T {
  const copy = (v: any): any => {
    if (typeof v === 'function' || typeof v === 'symbol') throw new DOMException(`${String(v)} could not be cloned.`, 'DataCloneError')
    if (typeof v !== 'object' || v === null) return v
    if (seen.has(v)) return seen.get(v)
    const keep = <U>(x: U): U => { seen.set(v, x); return x }
    if (v instanceof Blob) return v // never changes
    if (Array.isArray(v)) { const a: any[] = keep([]); a.length = v.length; for (const k of Object.keys(v)) (a as any)[k] = copy((v as any)[k]); return a }
    if (v instanceof Date) return keep(new Date(v))
    if (v instanceof RegExp) return keep(new RegExp(v))
    if (v instanceof Map) { const m = keep(new Map()); for (const [k, x] of v) m.set(copy(k), copy(x)); return m }
    if (v instanceof Set) { const s = keep(new Set()); for (const x of v) s.add(copy(x)); return s }
    if (v instanceof ArrayBuffer) return keep(v.slice(0))
    if (ArrayBuffer.isView(v)) { const b = copy(v.buffer); return keep(new (globalThis as any)[Object.prototype.toString.call(v).slice(8, -1)](b, v.byteOffset, (v as any).length ?? v.byteLength)) }
    if (v instanceof Error) { const e: any = keep(new ((globalThis as any)[v.name] ?? Error)(v.message)); e.stack = v.stack; return e }
    if (uncloneable.has(v) || typeof v.then === 'function' || typeof v.nodeType === 'number' || v instanceof WeakMap || v instanceof EventTarget || v instanceof Event || v.window === v) throw new DOMException('The object could not be cloned.', 'DataCloneError')
    const o: any = keep({})
    for (const k of Object.keys(v)) if (k === '__proto__') Object.defineProperty(o, k, { value: copy(v[k]), enumerable: true, configurable: true, writable: true }); else o[k] = copy(v[k])
    return o
  }
  return copy(value)
}

/** A copy for postMessage. What `list` names, buffers and ports, moves to the copy, but only once everything could be copied. */
export function move(value: unknown, list: unknown[] = [], from?: object): { data: unknown; ports: unknown[] } {
  const seen = new Map<any, any>(), ports: any[] = []
  for (const t of list as any[]) {
    const port = typeof t?._give === 'function'
    if (t === from || seen.has(t) || !port && !(t instanceof ArrayBuffer) || (t as any).detached || (t as any)._dead) throw new DOMException('A value could not be transferred.', 'DataCloneError')
    seen.set(t, port ? t._next() : t.slice(0))
    if (port) ports.push(seen.get(t))
  }
  const data = clone(value, seen)
  for (const t of list as any[]) if (t instanceof ArrayBuffer) t.transfer(0); else t._give(seen.get(t))
  return { data, ports }
}
