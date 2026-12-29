type Listener = ((...args: any[]) => void) & { listener?: Listener }
type Name = string | symbol

/** Node's EventEmitter without captureRejections and errorMonitor. */
export class EventEmitter {
  static defaultMaxListeners = 10
  static EventEmitter = EventEmitter
  static once = once
  declare _events: Map<Name, Listener[]>

  constructor() {
    // Not enumerable, so emitters print and copy without it.
    Object.defineProperty(this, '_events', { value: new Map() })
  }
  #add(name: Name, f: Listener, first: boolean): this {
    if (typeof f !== 'function') {
      throw Object.assign(new TypeError(`The "listener" argument must be of type function. Received ${f === null ? 'null' : typeof f}`), { code: 'ERR_INVALID_ARG_TYPE' })
    }
    if (this._events.has('newListener')) this.emit('newListener', name, f.listener ?? f)
    // Lists are replaced, never changed, so emit can walk one while listeners come and go.
    const list = this._events.get(name) ?? []
    this._events.set(name, first ? [f, ...list] : [...list, f])
    return this
  }
  #once(name: Name, f: Listener): Listener {
    if (typeof f !== 'function') return f
    const wrap: Listener = (...args) => {
      this.removeListener(name, wrap)
      return f.apply(this, args)
    }
    wrap.listener = f
    return wrap
  }
  on(name: Name, f: Listener): this { return this.#add(name, f, false) }
  addListener(name: Name, f: Listener): this { return this.#add(name, f, false) }
  prependListener(name: Name, f: Listener): this { return this.#add(name, f, true) }
  once(name: Name, f: Listener): this { return this.#add(name, this.#once(name, f), false) }
  prependOnceListener(name: Name, f: Listener): this { return this.#add(name, this.#once(name, f), true) }
  removeListener(name: Name, f: Listener): this {
    const list = this._events.get(name) ?? []
    const i = list.findLastIndex(l => l === f || l.listener === f)
    if (i < 0) return this
    if (list.length === 1) this._events.delete(name)
    else this._events.set(name, list.toSpliced(i, 1))
    if (this._events.has('removeListener')) this.emit('removeListener', name, f.listener ?? f)
    return this
  }
  off(name: Name, f: Listener): this { return this.removeListener(name, f) }
  removeAllListeners(name?: Name): this {
    if (name === undefined) this._events.clear()
    else this._events.delete(name)
    return this
  }
  emit(name: Name, ...args: any[]): boolean {
    const list = this._events.get(name)
    if (!list) {
      if (name !== 'error') return false
      throw args[0] instanceof Error ? args[0] : Object.assign(new Error(`Unhandled error. (${String(args[0])})`), { code: 'ERR_UNHANDLED_ERROR', context: args[0] })
    }
    for (const f of list) f.apply(this, args)
    return true
  }
  listenerCount(name: Name): number { return this._events.get(name)?.length ?? 0 }
  listeners(name: Name): Listener[] { return this.rawListeners(name).map(f => f.listener ?? f) }
  rawListeners(name: Name): Listener[] { return [...(this._events.get(name) ?? [])] }
  eventNames(): Name[] { return [...this._events.keys()] }
  /** There is no leak warning, so the limit is only stored. */
  setMaxListeners(n: number): this {
    Object.defineProperty(this, '_max', { value: n, configurable: true })
    return this
  }
  getMaxListeners(): number { return (this as any)._max ?? EventEmitter.defaultMaxListeners }
}

/** Resolves with the arguments of the next `name` event, and rejects on 'error'. */
export function once(emitter: EventEmitter, name: Name): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const done = (...args: any[]) => { emitter.off('error', fail); resolve(args) }
    const fail = (e: unknown) => { emitter.off(name, done); reject(e) }
    emitter.once(name, done)
    if (name !== 'error') emitter.once('error', fail)
  })
}
export default EventEmitter
