// Copied from packages/electron/src/clone.ts. IPC values, for the main process and for pages.
/**
 * IPC values follow the structured clone algorithm, but travel as JSON. A value that JSON already carries exactly is
 * sent as it is ({a}). Anything else becomes a tagged tree ({x}): objects and other special values are arrays that
 * start with a tag, and ['@', n] refers to the nth object seen so far, so cycles and shared objects survive.
 */
export type Wire = { a: unknown } | { x: unknown }

const str = Object.prototype.toString
const fail = (): never => { throw new Error('An object could not be cloned.') }

/** Whether JSON keeps v exactly: no undefined, NaN, -0, holes, special objects, shared or cyclic references. */
function plain(v: any, seen: Set<object>): boolean {
  switch (typeof v) {
    case 'string': case 'boolean': return true
    case 'number': return Number.isFinite(v) && (v !== 0 || 1 / v > 0)
    case 'object': break
    default: return false
  }
  if (v === null) return true
  if (seen.has(v)) return false
  seen.add(v)
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) if (!plain(v[i], seen)) return false
    return true
  }
  const proto = Object.getPrototypeOf(v)
  // Object.prototype of any realm. A class instance may have toJSON, so it takes the other path.
  if (proto !== null && Object.getPrototypeOf(proto) !== null || Symbol.toStringTag in v) return false
  for (const k in v) if (!plain(v[k], seen)) return false
  return true
}

const errors: Record<string, ErrorConstructor> = { Error, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError }
const views: Record<string, any> = Object.fromEntries(
  ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView']
    .filter(n => n in globalThis).map(n => [n, (globalThis as any)[n]]))

// QuickJS and older WebKits lack Uint8Array.toBase64.
function toBase64(bytes: Uint8Array): string {
  if (typeof (bytes as any).toBase64 === 'function') return (bytes as any).toBase64()
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
function fromBase64(text: string): Uint8Array {
  if (typeof (Uint8Array as any).fromBase64 === 'function') return (Uint8Array as any).fromBase64(text)
  return Uint8Array.from(atob(text), c => c.charCodeAt(0))
}

function enc(v: any, seen: Map<object, number>): unknown {
  switch (typeof v) {
    case 'string': case 'boolean': return v
    case 'number': return Number.isFinite(v) && (v !== 0 || 1 / v > 0) ? v : ['n', Object.is(v, -0) ? '-0' : String(v)]
    case 'undefined': return ['u']
    case 'bigint': return ['b', String(v)]
    case 'object': break
    default: return fail()
  }
  if (v === null) return null
  const n = seen.get(v)
  if (n !== undefined) return ['@', n]
  seen.set(v, seen.size)
  const e = (x: unknown) => enc(x, seen)
  if (Array.isArray(v)) {
    const out: unknown[] = ['a']
    for (let i = 0; i < v.length; i++) out.push(i in v ? e(v[i]) : ['h'])
    return out
  }
  const type = str.call(v).slice(8, -1)
  if (ArrayBuffer.isView(v)) {
    return ['t', type, e(v.buffer), v.byteOffset, (v as any).length ?? v.byteLength]
  }
  switch (type) {
    case 'Date': return ['d', Number.isNaN(+v) ? null : +v]
    case 'RegExp': return ['r', v.source, v.flags]
    case 'Map': { const out: unknown[] = ['m']; for (const [k, x] of [...v]) out.push(e(k), e(x)); return out }
    case 'Set': { const out: unknown[] = ['s']; for (const x of [...v]) out.push(e(x)); return out }
    case 'ArrayBuffer': return ['B', toBase64(new Uint8Array(v))]
    case 'Number': case 'String': case 'Boolean': case 'BigInt': return ['w', e(v.valueOf())]
    case 'Error': case 'DOMException': {
      const out: unknown[] = ['e', Object.hasOwn(errors, v.name) ? v.name : 'Error', String(v.message), typeof v.stack === 'string' ? v.stack : null]
      if (Object.hasOwn(v, 'cause')) out.push(e(v.cause))
      return out
    }
    case 'Promise': case 'WeakMap': case 'WeakSet': case 'WeakRef': case 'Symbol': case 'Generator': case 'SharedArrayBuffer': return fail()
  }
  const out: unknown[] = ['o']
  for (const k of Object.keys(v)) out.push(k, e(v[k]))
  return out
}

function set(o: object, k: string, value: unknown): void {
  // A plain assignment to __proto__ would change the prototype.
  if (k === '__proto__') Object.defineProperty(o, k, { value, enumerable: true, configurable: true, writable: true })
  else (o as any)[k] = value
}

/** Objects are added to `seen` in the order enc met them, before their contents. */
function dec(x: any, seen: unknown[]): any {
  if (!Array.isArray(x)) return x
  const d = (y: unknown) => dec(y, seen)
  const keep = <T>(o: T): T => { seen.push(o); return o }
  switch (x[0]) {
    case 'u': return undefined
    case 'n': return Number(x[1])
    case 'b': return BigInt(x[1])
    // The text may come from a page: only what the tables have themselves counts.
    case '@': if (!Number.isInteger(x[1]) || x[1] < 0 || x[1] >= seen.length) throw new TypeError('Bad reference'); return seen[x[1]]
    case 'a': {
      const out: unknown[] = keep(new Array(x.length - 1))
      for (let i = 1; i < x.length; i++) if (x[i]?.[0] !== 'h' || !Array.isArray(x[i])) out[i - 1] = d(x[i])
      return out
    }
    case 'o': { const out = keep({}); for (let i = 1; i < x.length; i += 2) set(out, x[i], d(x[i + 1])); return out }
    case 'm': { const out = keep(new Map()); for (let i = 1; i < x.length; i += 2) out.set(d(x[i]), d(x[i + 1])); return out }
    case 's': { const out = keep(new Set()); for (let i = 1; i < x.length; i++) out.add(d(x[i])); return out }
    case 'd': return keep(new Date(x[1] ?? NaN))
    case 'r': return keep(new RegExp(x[1], x[2]))
    case 'B': return keep(fromBase64(x[1]).buffer)
    case 'w': return keep(Object(d(x[1])))
    case 't': {
      // The view came before its buffer, so its place is held until the buffer exists.
      if (!Object.hasOwn(views, x[1])) throw new TypeError('Bad type')
      const i = seen.push(null) - 1
      const buffer = d(x[2])
      return (seen[i] = new views[x[1]](buffer, x[3], x[4]))
    }
    case 'e': {
      if (!Object.hasOwn(errors, x[1])) throw new TypeError('Bad type')
      const out: any = keep(new errors[x[1]](x[2]))
      Object.defineProperty(out, 'stack', { value: x[3] ?? undefined, configurable: true, writable: true })
      if (x.length > 4) Object.defineProperty(out, 'cause', { value: d(x[4]), configurable: true, writable: true })
      return out
    }
  }
}

/** A queued message needs an owned copy even when the value is already JSON. */
export function snapshot(v: unknown): Wire {
  return { x: enc(v, new Map()) }
}

export function encode(v: unknown): Wire {
  return plain(v, new Set()) ? { a: v } : snapshot(v)
}
export function decode(w: Wire): any {
  return 'x' in w ? dec(w.x, []) : w.a
}
