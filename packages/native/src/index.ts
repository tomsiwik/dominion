/**
 * Native macOS code from TypeScript, in the main process. See README.md.
 *
 *   objc.NSWorkspace.sharedWorkspace().openURL(objc.NSURL.URLWithString('https://example.com'))
 */
import type { Bridge } from '@dominion/protocol'

/** A pointer that is not an object. */
export interface Pointer { readonly __pointer: unique symbol }
/** A native object. Its methods are called by their selector, with _ for each : but the last. */
export interface NativeObject { [method: string]: any }
/** Something memory can be read from or written to */
export type Memory = Pointer | NativeObject | ArrayBuffer | ArrayBufferView
export interface Rect { x: number; y: number; width: number; height: number }

/** What native.m installs. */
interface Native {
  load(path: string): void
  symbol(name: string): Pointer | null
  fn(name: string | Pointer, types: string): (...a: any[]) => any
  method(name: string, exact?: boolean): (...a: any[]) => any
  cls(name: string): NativeObject | null
  block(types: string, f: Function, sync?: boolean): NativeObject
  callBlock(block: NativeObject, ...a: any[]): any
  callback(types: string, f: Function, sync?: boolean): Pointer
  free(callback: Pointer): void
  dispose(o: NativeObject): void
  define(name: string, parent: NativeObject, protocols: string[], methods: Record<string, unknown>): NativeObject
  tag(o: NativeObject, n?: number): number
  read(p: Memory, type: string, offset?: number): any
  write(p: Memory, type: string, value: any, offset?: number): void
  bytes(p: Memory, length: number): ArrayBuffer
  address(p: Memory): bigint
  pointer(address: number | bigint): Pointer | null
  is(v: unknown): boolean
  errno(): number
  async(f: Function, ...a: any[]): Promise<[any, number]>
  prototype(p: object): void
  onerror?: (e: unknown) => void
  ondealloc?: (tag: number) => void
}

const bridge = (globalThis as any).__dominion?.native as Native | undefined
/** False in a window, and in a worker: only the main process can call native code. */
export const available = !!bridge
/** Throws outside of the main process, so that a module can be imported anywhere. */
const native: Native = bridge ?? new Proxy({} as Native, {
  get() { throw Object.assign(new Error('Native code can only be called from the main process'), { code: 'ERR_NATIVE_UNAVAILABLE' }) },
})

// Every native object inherits from `methods`. Its own prototype creates a method when it is first used and keeps it there.
const methods: any = Object.create(new Proxy(Object.create(null), {
  get(_, name) {
    // JavaScript probes for these: a promise resolved with an object, JSON.stringify, console.log.
    if (typeof name !== 'string' || /^(then|toJSON|constructor|nodeType|\$\$typeof|asymmetricMatch)$/.test(name)) return
    const value = native.method(name)
    Object.defineProperty(methods, name, { value })
    return value
  },
}))
if (bridge) {
  Object.defineProperties(methods, {
    toString: { value(this: NativeObject) { return this.description() } },
    [Symbol.iterator]: {
      *value(this: NativeObject) {
        const list = this.isKindOfClass(objc.NSArray) ? this : this.allObjects()
        for (let i = 0, n = list.count(); i < n; i++) yield list.objectAtIndex(i)
      },
    },
  })
  bridge.prototype(methods)
  bridge.onerror = e => console.error('Uncaught in a native callback:', e)
  bridge.ondealloc = tag => { states.delete(tag) }
}

/** Objective-C classes by name. Reading an unknown one throws. */
export const objc: Record<string, NativeObject> = new Proxy(Object.create(null), {
  get(classes, name: string) {
    const c = classes[name] ??= native.cls(name)
    if (!c) throw Object.assign(new Error(`There is no class ${name}. Is its framework loaded?`), { code: 'ERR_NATIVE_NO_CLASS' })
    return c
  },
})

/** Loads a system framework, or a library by its path. */
export const framework = (name: string): void => native.load(name.includes('/') ? name : `/System/Library/Frameworks/${name}.framework/${name}`)
/** Whether a class exists on this version of macOS */
export const has = (name: string): boolean => !!native.cls(name)
/** Sends a message by its full selector, for names that contain _ */
export const send = (o: NativeObject, selector: string, ...a: any[]): any => native.method(selector, true).call(o, ...a)

/**
 * A C function, found when it is first called. `types` is the result, then the arguments, as Objective-C type encodings:
 * v nothing, @ object, i int, I unsigned, q long, Q unsigned long, d double, B bool, * string argument, r* string result, ^v pointer,
 * {CGRect={CGPoint=dd}{CGSize=dd}} struct. +@ is an object the caller has to release, . starts variadic arguments.
 * A wrong type can crash the app: check it against the header.
 */
export function cfn(name: string, types: string): (...a: any[]) => any {
  let f: Function | undefined
  return (...a) => (f ??= native.fn(name, types))(...a)
}
/** Calls a C function that may block on another thread. Its result and errno. */
export const inBackground = (name: string, types: string, ...a: any[]): Promise<[any, number]> => native.async(native.fn(name, types), ...a)
/** A global constant that holds an object, such as NSPasteboardTypeString */
export function constant(name: string, type = '@'): any {
  const p = native.symbol(name)
  if (!p) throw new Error(`There is no constant ${name}. Is its framework loaded?`)
  return native.read(p, type)
}

/** A block. `types` is its result, then its arguments. It may be called on any thread: `f` runs on the main thread, and only a block that returns something makes the caller wait. */
export const block = (types: string, f: (...a: any[]) => unknown): NativeObject => native.block(types, f)
/** Like block, but the caller always waits for `f`. For arguments that are gone afterwards. */
export const syncBlock = (types: string, f: (...a: any[]) => unknown): NativeObject => native.block(types, f, true)
/** Calls a block that native code passed to a callback. */
export const callBlock = (b: NativeObject, ...a: any[]): any => native.callBlock(b, ...a)
/** A C function pointer. It stays until free(). */
export const callback = (types: string, f: (...a: any[]) => unknown): Pointer => native.callback(types, f)
export const { read, write, bytes, address, pointer, dispose, free, errno } = new Proxy({} as Native, {
  get: (_, name: keyof Native) => (...a: any[]) => (native[name] as Function)(...a),
})
export const isNative = (v: unknown): v is NativeObject => native.is(v)

type Method = (this: any, ...a: any[]) => unknown
/** Methods by selector. One that is in no superclass or protocol needs its types: ['v@', function]. */
export type Methods = Record<string, Method | [types: string, f: Method]>
const states = new Map<number, object>()
let lastState = 0

/** Creates an Objective-C class. `this` in its methods is the native object. */
export function define(name: string, parent: NativeObject, protocols: string[], own: Methods): NativeObject {
  const wrap = (f: Method) => (self: unknown, ...a: unknown[]) => f.apply(self, a)
  return native.define(name, parent, protocols, Object.fromEntries(Object.entries(own).map(([k, m]) => [k, Array.isArray(m) ? [m[0], wrap(m[1])] : wrap(m)])))
}
const shapes = new Map<string, NativeObject>()
/**
 * An object that answers Objective-C messages with functions, for delegates, data sources and action targets.
 * Cocoa keeps most delegates weakly, so store it for as long as it is needed.
 */
export function delegate(own: Methods, protocols: string[] = []): NativeObject {
  // Objects with the same methods share one class, and find their functions by a number.
  const key = JSON.stringify([protocols, Object.entries(own).map(([k, m]) => [k, Array.isArray(m) && m[0]])])
  let shape = shapes.get(key)
  if (!shape) {
    const forward = (k: string) => (self: NativeObject, ...a: unknown[]) => {
      const m = (states.get(native.tag(self)) as Methods | undefined)?.[k]
      return (Array.isArray(m) ? m[1] : m)?.apply(self, a)
    }
    shape = native.define(`DominionDelegate${shapes.size + 1}`, objc.NSObject, protocols, Object.fromEntries(Object.entries(own).map(([k, m]) => [k, Array.isArray(m) ? [m[0], forward(k)] : forward(k)])))
    shapes.set(key, shape)
  }
  const o = shape.alloc().init()
  states.set(native.tag(o, ++lastState), own)
  return o
}
/** Calls f with each notification `name`, until the returned function is called. */
export function observe(name: string, f: (notification: NativeObject) => void, center: NativeObject = objc.NSNotificationCenter.defaultCenter(), object: NativeObject | null = null): () => void {
  const target = delegate({ 'notify:': ['v@', f] })
  center.addObserver_selector_name_object(target, 'notify:', name, object)
  return () => center.removeObserver(target)
}

/** Copies NSArray, NSDictionary, NSData, NSDate and NSURL to JavaScript, all levels deep. Other objects stay as they are. */
export function js(v: any): any {
  if (!isNative(v)) return v
  const is = (c: string) => v.isKindOfClass(objc[c])
  if (is('NSArray') || is('NSSet')) return [...v as Iterable<any>].map(js)
  if (is('NSDictionary')) return Object.fromEntries([...v.allKeys()].map((k: any) => [String(k), js(v.objectForKey(k))]))
  if (is('NSData')) return v.length() ? new Uint8Array(bytes(v.bytes(), v.length())) : new Uint8Array(0)
  if (is('NSDate')) return new Date(v.timeIntervalSince1970() * 1000)
  if (is('NSURL')) return v.absoluteString()
  return v
}
/** A file URL */
export const fileURL = (path: string): NativeObject => objc.NSURL.fileURLWithPath(path)
