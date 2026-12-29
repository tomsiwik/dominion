/** The connection to the core: messages, calls and timers. */
import type { Bridge, CoreEvent, Ctx, Info, PortFromMain, ToCore, ToJs } from '@dominion/protocol'

export interface Runtime {
  ctx: Ctx
  info: Info
  call(method: string, args?: Record<string, unknown>): Promise<any>
  /** world: main sends to a window's isolated preload script. */
  post(to: Ctx, data: unknown, world?: 'preload'): void
  on(name: CoreEvent, fn: (data: any, w: Ctx) => void): () => void
  /** user: a click or key press came shortly before. world: an isolated preload script sent it. Both are the core's word, not the sender's. */
  on(name: 'post', fn: (data: any, from: Ctx, user?: true, world?: 'preload') => void): () => void
  /** Returning true cancels the core's default action. */
  on(name: 'ui', fn: (id: number, type: string, value: string | undefined, message: any) => boolean | void): () => void
  on(name: 'select', fn: (a?: [number, number], b?: [number, number]) => void): () => void
  on(name: 'raf', fn: (t: number) => void): () => void
  send(message: ToCore): void
  /** For a message that is JSON already */
  sendJson(json: string): void
  ready: Promise<void>
  timers: Timers
  bridge: Bridge
  /** In an isolated preload script: defines a frozen copy on the page's window. contextBridge calls it. */
  expose?: (key: string, value: unknown) => void
  /** The other script of this window, when the preload script is isolated. window.postMessage reaches both. isolate.ts sets it. */
  other?: { there(): boolean; post(data: unknown): void }
  /** Takes a message that the other script posted. */
  posted?: (data: unknown) => void
  /** A value as checked text, by the rules of structured clone. Ports of `ports` may be in it. Set by globals.ts */
  pack?: (value: unknown, ports?: unknown[]) => unknown
  /** The way back. Throws at anything that pack would not have written. */
  unpack?: (x: unknown, ports?: unknown[]) => any
  /** Ports that leave this script through main, and come to it. */
  ports?: { send(list: unknown[]): string[]; take(names: string[]): any[] }
  /** Takes what main says about ports. */
  port?: (m: PortFromMain) => void
  /** Takes a window.postMessage that went through main. */
  window?: (m: PortFromMain & { t: 'window' }) => void
  /** What relative URLs are relative to. A page sets it. */
  base?: () => string
  /** The bytes at a URL. Set by globals.ts */
  read?: (url: string) => Promise<ArrayBuffer>
  /** For page builds: before the first script, and after the last one. In between document.readyState is 'loading'. */
  loading?: () => void
  loaded?: () => void
}
export interface Timers {
  setTimeout(fn: (...a: any[]) => void, ms?: number, ...args: any[]): number
  setInterval(fn: (...a: any[]) => void, ms?: number, ...args: any[]): number
  clear(id: number | undefined): void
  /** Runs fn in a new task as soon as possible. */
  soon(fn: () => void): void
}

export function createRuntime(bridge: Bridge): Runtime {
  const listeners = new Map<string, Set<(...a: any[]) => void>>()
  const calls = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
  const timers = new Map<number, () => void>()
  let early: [unknown, Ctx, true | undefined, 'preload' | undefined][] = []
  let lastCall = 0, lastTimer = 0

  const send = (m: ToCore) => bridge.send(JSON.stringify(m))
  const guard = (fn: () => void) => { try { fn() } catch (e) { report(e) } }
  const emit = (name: string, ...a: unknown[]) => { for (const fn of [...listeners.get(name) ?? []]) guard(() => fn(...a)) }

  // All immediate work shares one wake-up, so React's scheduler and setTimeout(0) cost one message per turn, not one each.
  let queue: { id: number; fn: () => void }[] = [], waking = 0
  const wake = () => { if (!waking) { waking = ++lastTimer; send({ k: 'timer', id: waking, ms: 0 }) } }
  const enqueue = (id: number, fn: () => void) => { queue.push({ id, fn }); wake() }
  function drain() {
    waking = 0
    const now = queue
    queue = []
    for (const t of now) if (t.fn) guard(t.fn)
  }

  bridge.onmessage = json => {
    const m = JSON.parse(json) as ToJs
    switch (m.k) {
      case 'timer': {
        if (m.id === waking) return drain()
        const fn = timers.get(m.id)
        timers.delete(m.id)
        if (fn) guard(fn)
        return
      }
      case 'reply': {
        const c = calls.get(m.id)
        calls.delete(m.id)
        if (!c) return
        if (m.ok) c.resolve(m.v)
        else c.reject(Object.assign(new Error(m.e.message), { code: m.e.code }))
        return
      }
      case 'post':
        if (m.from === 0 && rt.port && (m.d as any)?.k === 'port') return guard(() => rt.port!(m.d as PortFromMain))
        if (listeners.get('post')?.size) emit('post', m.d, m.from, m.user, m.world)
        else early.push([m.d, m.from, m.user, m.world])
        return
      case 'ev': return emit(m.n, m.d, m.w)
      case 'ui': { let stop = false; for (const fn of listeners.get('ui') ?? []) guard(() => { if ((fn as any)(m.id, m.t, m.v, m)) stop = true }); return stop }
      case 'select': return emit('select', m.a, m.b)
      case 'raf' as any: return emit('raf', (m as any).t, 0)
    }
  }

  const delay = (ms: unknown) => { const n = Math.trunc(Number(ms)); return n > 0 && n <= 0x7fffffff ? n : 0 }
  const rt: Runtime = {
    ctx: bridge.ctx, info: bridge.info, bridge,
    send, sendJson: json => bridge.send(json),
    ready: Promise.resolve(),
    call: (m, a = {}) => new Promise((resolve, reject) => {
      const id = ++lastCall
      calls.set(id, { resolve, reject })
      send({ k: 'call', id, m, a })
    }),
    post: (to, d, world) => send({ k: 'post', to, d: d === undefined ? null : d, ...world && { world } }),
    on(name: string, fn: (...a: any[]) => void) {
      const set = listeners.get(name) ?? listeners.set(name, new Set()).get(name)!
      set.add(fn)
      if (name === 'post' && early.length) { const held = early; early = []; for (const a of held) guard(() => fn(...a)) }
      return () => { set.delete(fn) }
    },
    timers: {
      setTimeout(fn, ms, ...args) {
        const id = ++lastTimer, wait = delay(ms), run = args.length ? () => fn(...args) : fn as () => void
        if (wait === 0) enqueue(id, run)
        else { timers.set(id, run); send({ k: 'timer', id, ms: wait }) }
        return id
      },
      setInterval(fn, ms, ...args) {
        const id = ++lastTimer, wait = Math.max(1, delay(ms))
        const again = () => { timers.set(id, tick); send({ k: 'timer', id, ms: wait }) }
        const tick = () => { again(); fn(...args) }
        again()
        return id
      },
      clear(id) {
        if (id == null) return
        if (timers.delete(id)) send({ k: 'untimer', id })
        else { const t = queue.find(t => t.id === id); if (t) t.fn = null as any }
      },
      soon: fn => enqueue(0, fn),
    },
  }
  return rt
}

export function report(e: unknown) {
  const g = globalThis as any
  if (typeof g.reportError === 'function') g.reportError(e); else g.console.error(e)
}
