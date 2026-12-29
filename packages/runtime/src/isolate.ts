/**
 * An isolated preload script runs in a context of its own. Only text passes between it and the page, through Bridge.cross,
 * so neither side ever holds an object of the other. This file has both halves. docs/ISOLATION.md has the reasons.
 *
 * A message is a JSON array:
 *   ['c', id, args]     call a function                    both ways
 *   ['s', id, ok, v]    a promise settled                  both ways
 *   ['r', id, n]        n references to id are gone        both ways
 *   ['w', v]            window.postMessage                both ways, v without any of f p h H y W E P
 *   ['x', key, v]       exposeInMainWorld                  preload to page only
 *   ['g' 't' 'm' 'h' 'k' 'd' 'i' 'n' 'o', …]  the DOM      preload to page only
 * and the answer is ['v', value], ['e', message], or ['M'] and ['-'] for the DOM.
 *
 * The page can send any text, and can break its own half. So the preload half answers 'c', 's', 'r' and 'w' only, for ids it gave out
 * or promises it waits for, and takes every value apart itself.
 */
import type { Bridge } from '@dominion/protocol'
import * as dom from '@dominion/dom'
import { Blob } from './blob.ts'
import { clone, uncloneable as noCopy } from './clone.ts'
import type { Runtime } from './core.ts'
import { ORIGIN } from './globals.ts'
import { poster } from './ports.ts'

// Kept from before any other script ran.
const { parse, stringify } = JSON, { defineProperty, freeze, isFrozen, keys, getPrototypeOf, hasOwn, is } = Object, { apply } = Reflect
const tagOf = (v: unknown): string => apply(Object.prototype.toString, v, []).slice(8, -1)
const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null || typeof v === 'function'
const VIEWS = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView']
const views = new Map<string, any>(VIEWS.filter(n => n in globalThis).map(n => [n, (globalThis as any)[n]]))

const UNKNOWN = 'An unknown exception occurred in the isolated context, an error occurred but a valid exception was not thrown.'
const uncloneable = (): never => { throw new Error('An object could not be cloned.') }
/** A plain assignment to __proto__ would change the prototype. */
const put = (o: object, k: string, value: unknown) => defineProperty(o, k, { value, enumerable: true, configurable: true, writable: true })
const messageOf = (e: any): string => { try { if (typeof e?.message === 'string') return e.message } catch { /* a getter that throws */ } return UNKNOWN }

/**
 * dom: a class instance goes as a handle, not as a copy. strict: inside a Map and the like, where Electron takes no functions.
 * live: a function in here is for the DOM to call, so its arguments may be handles.
 */
interface How { dom?: boolean; strict?: boolean; live?: boolean; ports?: unknown[] }
/** The owner of a function that was given to the DOM. It gets a number of its own, even if it was exposed too. */
const LIVE = {}
interface Given { v: any; owner: unknown; n: number }
interface Got { ref: WeakRef<any>; n: number }

class Border {
  bridge: Bridge
  lastId = 0
  /** What the other side holds of ours, by number, and how many references it was sent */
  given = new Map<number, Given>()
  ids = new WeakMap<object, Map<unknown, number>>()
  /** What we hold of the other side's */
  got = new Map<number, Got>()
  origin = new WeakMap<object, number>()
  waiting = new Map<number, { resolve(v: unknown): void; reject(e: unknown): void; live: boolean }>()
  gone = new FinalizationRegistry<{ id: number; got: Got }>(({ id, got }) => { if (this.got.get(id) === got) this.got.delete(id); this.tell(['r', id, got.n]) })
  /** Makes what stands for an object of the other side. */
  handle: ((id: number, free: boolean) => object) | null = null
  /** This side's window. It travels as itself. */
  root: object
  rt: Runtime
  constructor(rt: Runtime, root: object) {
    this.bridge = rt.bridge; this.root = root; this.rt = rt
  }
  /** The ports that came with the message being read */
  ports: unknown[] = []
  meet() {
    this.rt.other = { there: () => this.tell(['r', 0, 0]) !== null, post: data => { this.tell(['w', this.enc(data, { strict: true })]) } }
  }

  tell(m: unknown[]): any { const r = this.bridge.cross?.(stringify(m)); return typeof r === 'string' ? parse(r) : null }
  /** live: the answer may hold handles and the window. Only the DOM's do, a value from the page's script is always a copy. */
  ask(m: unknown[], live = false): any {
    const r = this.tell(m)
    if (r === null) throw new Error('The other script of this window did not answer.')
    if (r[0] === 'e') throw new Error(typeof r[1] === 'string' ? r[1] : UNKNOWN)
    return r[0] === 'v' ? { v: this.dec(r[1], [], live) } : r[0]
  }

  // ---- Values to text ----

  number(v: object, owner: unknown): number {
    let by = this.ids.get(v)
    if (!by) this.ids.set(v, by = new Map())
    let id = by.get(owner)
    if (id === undefined) { by.set(owner, id = ++this.lastId); this.given.set(id, { v, owner, n: 0 }) }
    this.given.get(id)!.n++
    return id
  }
  /** seen: objects of this message by their place, for cycles and shared objects */
  enc(v: any, how: How = {}, seen = new Map<object, number>(), owner?: unknown, depth = 0): unknown {
    if (depth >= 1000) throw new TypeError('Electron contextBridge recursion depth exceeded.  Nested objects deeper than 1000 are not supported.')
    switch (typeof v) {
      case 'string': case 'boolean': return v
      case 'number': return Number.isFinite(v) && !is(v, -0) ? v : ['n', is(v, -0) ? '-0' : String(v)]
      case 'undefined': return ['u']
      case 'symbol': return how.strict ? uncloneable() : ['u']
      case 'bigint': return ['b', String(v)]
    }
    if (v === null) return null
    if (v === this.root) return ['W']
    const port = how.ports ? how.ports.indexOf(v) : -1
    if (port >= 0) return ['P', port]
    const back = this.origin.get(v)
    if (back !== undefined) return ['y', back]
    const at = seen.get(v)
    if (at !== undefined) return ['@', at]
    seen.set(v, seen.size)
    const e = (x: unknown, from?: unknown, h = how) => this.enc(x, h, seen, from, depth + 1)
    if (typeof v === 'function') return how.strict ? uncloneable() : ['f', this.number(v, how.live ? LIVE : owner)]
    if (v instanceof dom.Event && this.handle) return ['E', keys(dom.eventClasses).find(k => dom.eventClasses[k] === v.constructor), v.type, e({ bubbles: v.bubbles, cancelable: v.cancelable, composed: v.composed, detail: (v as any).detail })]
    if (v instanceof dom.EventTarget || v instanceof dom.Event) return ['h', this.number(v, undefined)]
    if (Array.isArray(v)) { const out: unknown[] = ['a']; for (let i = 0; i < v.length; i++) out.push(e(v[i], v)); return out }
    if (v instanceof Blob) return ['l', v.type, (v._bytes as any).toBase64()]
    const type = tagOf(v), strict = { ...how, strict: true }
    if (ArrayBuffer.isView(v)) return ['t', type, e(v.buffer), v.byteOffset, (v as any).length ?? v.byteLength]
    switch (type) {
      case 'Promise': {
        if (how.strict) return uncloneable()
        const id = ++this.lastId, settle = (ok: boolean) => (x: unknown) => {
          let m: unknown
          try { m = this.enc(x) } catch (err) { ok = false; m = ['e', messageOf(err)] }
          this.tell(['s', id, ok, m])
        }
        v.then(settle(true), settle(false))
        return ['p', id]
      }
      case 'Error': case 'DOMException': return ['e', typeof v.message === 'string' ? v.message : `Uncaught ${v}`]
      case 'Date': return ['d', Number.isNaN(+v) ? null : +v]
      case 'RegExp': return ['r', v.source, v.flags]
      case 'Map': { const out: unknown[] = ['m']; for (const [k, x] of [...v]) out.push(e(k, undefined, strict), e(x, undefined, strict)); return out }
      case 'Set': { const out: unknown[] = ['s']; for (const x of [...v]) out.push(e(x, undefined, strict)); return out }
      case 'ArrayBuffer': return ['B', (new Uint8Array(v) as any).toBase64()]
      case 'Number': case 'String': case 'Boolean': case 'BigInt': return ['w', e(v.valueOf())]
      case 'WeakMap': case 'WeakSet': case 'WeakRef': case 'Symbol': case 'Generator': case 'SharedArrayBuffer': return uncloneable()
    }
    if (how.dom) { const p = getPrototypeOf(v); if (p !== null && getPrototypeOf(p) !== null) return ['h', this.number(v, undefined)] }
    const out: unknown[] = ['o']
    for (const k of keys(v)) out.push(k, e(v[k], v))
    return out
  }

  /** The list itself is not a function's `this`, so a listener keeps its number from call to call. */
  args(list: unknown[], how: How = {}): unknown[] {
    const seen = new Map<object, number>([[list, 0]])
    return ['a', ...list.map(x => this.enc(x, how, seen, undefined, 1))]
  }

  // ---- Text to values. Everything is checked, because the page may have written it. ----

  /** One wrapper per number while somebody holds it. */
  take(id: unknown, make: () => object): object {
    if (typeof id !== 'number') return uncloneable()
    const old = this.got.get(id), alive = old?.ref.deref()
    if (alive) { old!.n++; return alive }
    const v = make(), got: Got = { ref: new WeakRef(v), n: 1 }
    this.got.set(id, got); this.origin.set(v, id); this.gone.register(v, { id, got })
    return v
  }
  /** live null: nothing but copies, so no function, promise, node, window or object of ours either. */
  dec(x: any, seen: unknown[], live: boolean | null = false): any {
    if (!Array.isArray(x)) return isObject(x) ? uncloneable() : x
    if (live === null && 'fphHyWE'.includes(x[0])) return uncloneable()
    const d = (y: unknown) => this.dec(y, seen, live), keep = <T>(o: T): T => { seen.push(o); return o }
    switch (x[0]) {
      case 'u': return undefined
      case 'n': return Number(x[1])
      case 'b': return BigInt(x[1])
      case '@': return Number.isInteger(x[1]) && x[1] >= 0 && x[1] < seen.length ? seen[x[1]] : uncloneable()
      case 'W': return live ? this.root : uncloneable()
      case 'P': return live === null && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < this.ports.length ? this.ports[x[1]] : uncloneable()
      case 'y': { const g = this.given.get(x[1]); return g ? g.v : uncloneable() }
      case 'f': { const id = x[1]; return keep(this.take(id, () => (...args: unknown[]) => this.ask(['c', id, this.args(args)]).v)) }
      case 'h': case 'H': return keep(live && this.handle ? this.take(x[1], () => this.handle!(x[1], x[0] === 'H')) : uncloneable())
      case 'E': { const i = seen.push(null) - 1, C: any = hasOwn(dom.eventClasses, x[1]) ? dom.eventClasses[x[1]] : dom.Event; return (seen[i] = new C(String(x[2]), d(x[3]))) }
      case 'p': return keep(new Promise((resolve, reject) => { this.waiting.set(x[1], { resolve, reject, live: !!live }) }))
      case 'a': { const out: unknown[] = keep([]); for (let i = 1; i < x.length; i++) put(out, String(i - 1), d(x[i])); return out }
      case 'o': { const out = keep({}); for (let i = 1; i < x.length; i += 2) put(out, String(x[i]), d(x[i + 1])); return out }
      case 'm': { const out = keep(new Map()); for (let i = 1; i < x.length; i += 2) out.set(d(x[i]), d(x[i + 1])); return out }
      case 's': { const out = keep(new Set()); for (let i = 1; i < x.length; i++) out.add(d(x[i])); return out }
      case 'd': return keep(new Date(typeof x[1] === 'number' ? x[1] : NaN))
      case 'r': return keep(new RegExp(String(x[1]), String(x[2])))
      case 'e': return keep(new Error(String(x[1])))
      case 'w': return keep(Object(d(x[1])))
      case 'B': return keep((Uint8Array as any).fromBase64(x[1]).buffer)
      case 'l': return keep(new Blob([(Uint8Array as any).fromBase64(x[2])], { type: String(x[1]) }))
      case 't': {
        const i = seen.push(null) - 1, buffer = d(x[2]), View = views.get(x[1]) // the view was numbered before its buffer
        if (!View || !(buffer instanceof ArrayBuffer)) return uncloneable()
        return (seen[i] = new View(buffer, x[3], x[4]))
      }
    }
    return uncloneable()
  }

  // ---- Messages ----

  /** What both sides answer. undefined: not one of these. */
  common(m: any[]): unknown[] | undefined {
    switch (m[0]) {
      case 'c': {
        const g = this.given.get(m[1])
        if (typeof g?.v !== 'function') return ['e', 'The function is gone.']
        const args = this.dec(m[2], [], g.owner === LIVE)
        if (!Array.isArray(args)) return ['e', 'Bad arguments.']
        let result: unknown
        try { result = apply(g.v, g.owner === LIVE ? undefined : g.owner, args) } catch (e) { return ['e', messageOf(e)] }
        try { return ['v', this.enc(result)] } catch (e) { return ['e', `Uncaught ${e}`] }
      }
      case 's': {
        const w = this.waiting.get(m[1])
        this.waiting.delete(m[1])
        if (w) try { const v = this.dec(m[3], [], w.live); if (m[2] === true) w.resolve(v); else w.reject(v) } catch (e) { w.reject(e) }
        return ['v', null]
      }
      case 'w': this.rt.posted?.(this.dec(m[1], [], null)); return ['v', null]
      case 'r': {
        const g = this.given.get(m[1])
        if (g && Number.isInteger(m[2]) && m[2] > 0 && (g.n -= m[2]) <= 0) { this.given.delete(m[1]); this.ids.get(g.v)?.delete(g.owner) }
        return ['v', null]
      }
    }
  }
  listen(answer: (m: any[]) => unknown[] | undefined) {
    this.meet()
    this.bridge.oncross = text => {
      try { const m = parse(text); return stringify(answer(m) ?? ['e', 'Unknown message.']) } catch (e) {
        try { return stringify(['e', messageOf(e)]) } catch { return '["e","The call failed."]' }
      }
    }
  }
}

/** The text form by itself, for messages that go through main. */
export function codec(rt: Runtime) {
  const b = new Border(rt, {})
  return {
    pack: (value: unknown, ports: unknown[] = []) => b.enc(clone(value, new Map(ports.map(p => [p, p]))), { strict: true, ports }),
    unpack(x: unknown, ports: unknown[] = []) { b.ports = ports; try { return b.dec(x, [], null) } finally { b.ports = [] } },
  }
}

// ---- The page's half ----

/** Objects whose keys are data: every key can be read, set, listed and deleted. */
const FREE = /^(style|dataset|localStorage|sessionStorage)$/

export function installPage(win: any, rt: Runtime) {
  const border = new Border(rt, win)
  let started = false
  const { loading } = rt
  rt.loading = () => { started = true; loading?.() }
  const target = (id: unknown): any => { if (id === 0) return win; const g = border.given.get(id as number); if (!g) throw new Error('The object is gone.'); return g.v }
  /** A script's own properties stay on its side, and so do the DOM's internals. */
  const seen = (o: any, k: string) => k[0] !== '_' && k !== 'constructor' && k in o
  const result = (v: any, k: string, root: boolean) => {
    if (isObject(v) && typeof v !== 'function' && border.origin.get(v) === undefined) {
      if (FREE.test(k)) return ['v', ['H', border.number(v, undefined)]]
      if (root) return ['v', ['h', border.number(v, undefined)]] // location and navigator are plain objects, but alive
    }
    return ['v', border.enc(v, { dom: true })]
  }
  // Requests of the preload script may name this window. Its functions get copies all the same.
  border.listen(m => {
    if (!started) rt.loading!() // the preload script runs before the page's, and sees a document that is loading
    const [op, a, k] = m
    switch (op) {
      case 'x': {
        if (k === undefined || a in win) return ['e', 'Cannot bind an API on top of an existing property on the window object']
        const value = border.dec(k, [])
        deepFreeze(value)
        defineProperty(win, a, { value, enumerable: true })
        return ['v', null]
      }
      case 'g': {
        const o = target(a)
        if (!m[3] && !seen(o, k)) return ['v', ['u']]
        const v = o[k]
        return typeof v === 'function' && border.origin.get(v) === undefined ? ['M'] : result(v, k, a === 0 || k === 'location')
      }
      case 't': { const o = target(a); if (!m[4] && !seen(o, k)) return ['-']; o[k] = border.dec(m[3], [], true); return ['v', null] }
      case 'm': { const o = target(a); return result(apply(o[k], o, border.dec(m[3], [], true)), '', false) }
      case 'h': return ['v', k in target(a)]
      case 'k': return ['v', ['a', ...keys(target(a))]]
      case 'd': return ['v', delete target(a)[k]]
      case 'i': return ['v', border.enc([...target(a)], { dom: true })]
      case 'n': return ['v', ['h', border.number(new win[a](...border.dec(k, [], true)), undefined)]]
      case 'o': { const C = win[a]; return ['v', typeof C === 'function' && target(k) instanceof C] }
    }
    return border.common(m)
  })
}
function deepFreeze(v: any): void {
  if (!isObject(v) || ArrayBuffer.isView(v) || v instanceof dom.EventTarget || isFrozen(v)) return
  freeze(v)
  for (const k of keys(v)) deepFreeze((v as any)[k])
}

// ---- The preload script's half ----

const VALUES = 'document location history navigator localStorage sessionStorage screen innerWidth innerHeight devicePixelRatio scrollX scrollY pageXOffset pageYOffset'.split(' ')
const METHODS = 'addEventListener removeEventListener dispatchEvent getComputedStyle matchMedia getSelection requestAnimationFrame cancelAnimationFrame scrollTo scrollBy open close focus blur'.split(' ')
const CLASSES = 'Node Element HTMLElement SVGElement Document DocumentFragment ShadowRoot Text NodeList HTMLInputElement HTMLTextAreaElement HTMLSelectElement HTMLButtonElement HTMLFormElement HTMLAnchorElement HTMLImageElement HTMLCanvasElement MutationObserver ResizeObserver IntersectionObserver DOMParser Range Image'.split(' ')

export function installPreload(g: any, rt: Runtime) {
  const border = new Border(rt, g)
  /** Proxies with properties of the preload script's own, which must not get lost with them */
  const kept = new Set<object>()

  border.handle = (id, free) => {
    const own: Record<string, any> = {}, methods = new Map<string, Function>()
    const proxy: any = new Proxy(own, {
      get(_, k) {
        if (hasOwn(own, k)) return (own as any)[k]
        if (k === Symbol.iterator) return () => border.ask(['i', id], true).v[Symbol.iterator]()
        if (typeof k !== 'string') return undefined
        const known = methods.get(k)
        if (known) return known
        const r = border.ask(['g', id, k, free], true)
        if (r !== 'M') return r.v
        const call = (...list: unknown[]) => border.ask(['m', id, k, border.args(list, { live: true })], true).v
        methods.set(k, call)
        return call
      },
      set(_, k, v) {
        if (typeof k === 'string' && !hasOwn(own, k) && border.ask(['t', id, k, border.enc(v, { live: true }), free]) !== '-') return true
        ;(own as any)[k] = v
        kept.add(proxy)
        return true
      },
      has: (_, k) => hasOwn(own, k) || typeof k === 'string' && border.ask(['h', id, k]).v,
      deleteProperty: (_, k) => { if (hasOwn(own, k)) delete (own as any)[k]; else if (free && typeof k === 'string') border.ask(['d', id, k]); return true },
      ownKeys: () => free ? [...new Set([...border.ask(['k', id]).v, ...Reflect.ownKeys(own)])] : Reflect.ownKeys(own),
      getOwnPropertyDescriptor(_, k) {
        if (hasOwn(own, k)) return Reflect.getOwnPropertyDescriptor(own, k)
        if (!free || typeof k !== 'string' || !border.ask(['h', id, k]).v) return undefined
        return { value: border.ask(['g', id, k, free], true).v, enumerable: true, configurable: true, writable: true }
      },
    })
    noCopy.add(proxy)
    return proxy
  }

  const define = (k: string, d: PropertyDescriptor) => defineProperty(g, k, { configurable: true, enumerable: false, ...d })
  for (const k of ['window', 'self', 'top', 'parent']) define(k, { value: g, writable: true })
  for (const k of VALUES) define(k, { get: () => border.ask(['g', 0, k], true).v, set: v => { if (k === 'location') border.ask(['t', 0, k, border.enc(v)]); else define(k, { value: v, writable: true }) } })
  for (const k of METHODS) define(k, { value: (...list: unknown[]) => border.ask(['m', 0, k, border.args(list, { live: true })], true).v, writable: true })
  for (const k of CLASSES) define(k, { value: new Proxy(function () {}, {
    construct: (_, list) => border.ask(['n', k, border.args(list, { live: true })], true).v,
    get: (f, p) => p === Symbol.hasInstance ? (v: any) => { const id = isObject(v) ? border.origin.get(v) : undefined; return id !== undefined && typeof v !== 'function' && border.ask(['o', k, id]).v } : (f as any)[p],
  }), writable: true })

  // Messages stay in this world: a listener on the page's window would get objects that the page can still change.
  define('postMessage', { value: poster(g, rt, ORIGIN), writable: true })
  define('onmessage', { value: null, writable: true })
  for (const k of ['addEventListener', 'removeEventListener'] as const) {
    const page = g[k], own = dom.EventTarget.prototype[k]
    define(k, { value: (type: unknown, ...rest: any[]) => String(type) === 'message' ? apply(own, g, ['message', ...rest]) : page(type, ...rest), writable: true })
  }

  rt.expose = (key, value) => { border.ask(['x', key, border.enc(value)]) }
  // Nothing else is taken from the page.
  border.listen(m => border.common(m))
}
