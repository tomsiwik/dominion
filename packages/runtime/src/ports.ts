/**
 * MessageChannel, and ports that main connects to another script (PortToMain in packages/protocol).
 * A message waits in the port that gets it until that port is started, and is delivered as a task.
 */
import type { PortFromMain, PortToMain } from '@dominion/protocol'
import * as events from '@dominion/dom'
import { move } from './clone.ts'
import type { Runtime } from './core.ts'
import { DOMException } from './web/base.js'
import { URL } from './web/url.js'

/** drop: main sent something forged. It only counts, when its turn comes. */
interface Message { data: unknown; ports: any[]; drop?: true }
/**
 * What main calls a port, kept outside the port, so a page doesn't find it there.
 * done: how many messages were dispatched since main was told. Main keeps a copy of the others, and gives those to the port's next owner.
 * told: the close event was dispatched. ended: nothing more will come.
 */
interface Remote { name: string; started: boolean; done: number; waking?: boolean; told?: boolean; ended?: boolean }
const refuse = (): never => { throw new DOMException('A value could not be transferred.', 'DataCloneError') }
const post = (rt: Runtime, m: PortToMain) => rt.post(0, m)

export function ports(rt: Runtime) {
  const { soon } = rt.timers, remotes = new WeakMap<MessagePort, Remote>(), byName = new Map<string, MessagePort>()
  const bind = (port: MessagePort, r: Remote) => { remotes.set(port, r); byName.set(r.name, port); return port }
  const report = (r: Remote) => { if (r.done) { post(rt, { k: 'port', t: 'done', p: r.name, n: r.done }); r.done = 0 } }
  /** Reports once a turn. A port with nothing left to come becomes a local one without a partner. */
  const later = (r: Remote) => {
    if (r.waking) return
    r.waking = true
    soon(() => {
      r.waking = false
      report(r)
      const port = byName.get(r.name)
      if (port && r.ended && r.told && !port._queue.length) { unbind(port, r); post(rt, { k: 'port', t: 'close', p: r.name }) }
    })
  }
  const unbind = (port: MessagePort, r: Remote) => { byName.delete(r.name); remotes.delete(port) }
  /** Main has the messages that wait here, and the ports in them. */
  const forget = (port: MessagePort) => { for (const m of port._queue) for (const p of m.ports) { const r = remotes.get(p); if (r) { unbind(p, r); p._end() } } }

  class MessagePort extends events.EventTarget {
    _other: MessagePort | null = null
    _queue: Message[] = []
    _started = false
    /** Closed, or moved away */
    _dead = false
    _on: ((ev: any) => void) | null = null
    _run = () => {
      const m = this._started ? this._queue.shift() : undefined
      if (!m) return
      const r = remotes.get(this)
      if (r) { r.done++; later(r) } // before the listener, which may transfer this port
      if (m.drop) { for (const p of m.ports) p.close(); return }
      // React's scheduler comes this way for every slice of work, so there is no event for it.
      if (this._on && !this._ls?.message) this._on({ ...m, target: this, type: 'message' })
      else events.dispatch(this, new events.MessageEvent('message', { ...m, isTrusted: true }))
    }
    _closed() { soon(() => { if (!this._dead) events.dispatch(this, new events.Event('close', { isTrusted: true })) }) }
    get onmessage() { return this._on }
    set onmessage(fn) { this._on = typeof fn === 'function' ? fn : null; this.start() }
    postMessage(data: unknown, options?: unknown[] | { transfer?: unknown[] }) {
      const list = Array.isArray(options) ? options : options?.transfer, to = this._other, r = remotes.get(this)
      if (r) { if (list?.includes(this)) refuse(); post(rt, { k: 'port', t: 'post', p: r.name, ...pass(rt, data, list) }); return }
      // The scheduler posts null and reads nothing, so there is nothing to copy.
      const m = list?.length || typeof data === 'object' && data !== null || typeof data === 'function' || typeof data === 'symbol' ? move(data, list, this) : { data, ports: [] }
      // A port sent to itself is lost, and the message with it.
      if (to && !list?.includes(to)) { to._queue.push(m); soon(to._run) } else for (const p of m.ports as any[]) p.close()
    }
    start() {
      if (this._started || this._dead) return
      this._started = true
      for (const _ of this._queue) soon(this._run)
      const r = remotes.get(this)
      if (r && !r.started) { r.started = true; post(rt, { k: 'port', t: 'start', p: r.name }) }
    }
    close() {
      if (this._dead) return
      const r = remotes.get(this)
      if (r) { report(r); forget(this); unbind(this, r); post(rt, { k: 'port', t: 'close', p: r.name }) }
      if (this._other) { this._other._other = null; this._other._closed() }
      this._end()
    }
    _end() { remotes.delete(this); this._queue = []; this._other = null; this._dead = true }
    /** For a move within this script: the port that takes this one's place. `_give` makes the change. */
    _next() { return new MessagePort() }
    _give(to: MessagePort) {
      const r = remotes.get(this)
      if (r) bind(to, r)
      to._queue = this._queue; to._other = this._other
      if (to._other) to._other._other = to
      this._end()
    }
  }
  class MessageChannel {
    port1 = new MessagePort(); port2 = new MessagePort()
    constructor() { this.port1._other = this.port2; this.port2._other = this.port1 }
  }

  /** Takes a port out of this script. Its name for main is all that remains. */
  function leave(port: MessagePort): string {
    const r = remotes.get(port)
    if (r) { report(r); forget(port); unbind(port, r); port._end(); return r.name }
    const a = rt.bridge.random(16), b = rt.bridge.random(16), { _other: stays, _queue: waiting } = port
    post(rt, { k: 'port', t: 'new', a, b })
    port._end()
    for (const m of waiting) post(rt, { k: 'port', t: 'post', p: a, ...pass(rt, m.data, m.ports) })
    if (!stays) post(rt, { k: 'port', t: 'close', p: a })
    else {
      // Its waiting messages go through main too, so that main has all of them if this port leaves as well.
      // Started first: main holds only so many for a port that isn't.
      const own = stays._queue
      stays._queue = []; stays._other = null
      bind(stays, { name: a, started: stays._started, done: 0 })
      if (stays._started) post(rt, { k: 'port', t: 'start', p: a })
      for (const m of own) post(rt, { k: 'port', t: 'post', p: b, ...pass(rt, m.data, m.ports) })
    }
    return b
  }
  if (rt.ctx > 0) {
    const take = (names: string[]) => names.map(name => bind(new MessagePort(), { name, started: false, done: 0 }))
    rt.ports = {
      send(list) {
        for (const p of list as any[]) if (!(p instanceof MessagePort) || p._dead) refuse()
        if (new Set(list).size !== list.length) refuse()
        return (list as MessagePort[]).map(leave)
      },
      take,
    }
    rt.port = m => {
      if (m.t === 'window') { rt.window?.(m); return }
      const port = byName.get(m.p), r = port && remotes.get(port)
      if (!port || !r) return // it has moved, and main moves this too
      if (m.t === 'close') soon(() => { const port = byName.get(r.name); if (port) { r.told = true; later(r); events.dispatch(port, new events.Event('close', { isTrusted: true })) } })
      else if (m.t === 'end') { r.ended = true; later(r) }
      else if (m.t === 'post') {
        const ports = take(m.ports)
        let got: Message
        try { got = { data: rt.unpack!(m.v, ports), ports } } catch { got = { data: null, ports, drop: true } }
        port._queue.push(got)
        soon(port._run)
      }
    }
  }
  return { MessagePort, MessageChannel }
}

/** Packs a message for main. What `list` names moves along, but only once everything could be packed. */
function pass(rt: Runtime, data: unknown, list: unknown[] = []): { v: unknown; ports: string[] } {
  const buffers = list.filter(t => t instanceof ArrayBuffer), ports = list.filter(t => !(t instanceof ArrayBuffer))
  if (new Set(list).size !== list.length || buffers.some(b => (b as any).detached) || ports.some((p: any) => typeof p?._give !== 'function' || p._dead)) refuse()
  const v = rt.pack!(data, ports), names = rt.ports!.send(ports)
  for (const b of buffers as any[]) b.transfer(0)
  return { v, ports: names }
}

/** window.postMessage, to this window: the only one a script can reach. With an isolated preload script both of its worlds get a copy. */
export function poster(win: any, rt: Runtime, own: string) {
  const deliver = (m: Message) => rt.timers.soon(() => { events.dispatch(win, new events.MessageEvent('message', { ...m, origin: own, source: win, isTrusted: true })) })
  rt.posted = data => deliver({ data, ports: [] })
  /** How many ports went with each message that main has not answered yet */
  const asked: number[] = []
  rt.window = (m: PortFromMain & { t: 'window' }) => {
    // The ports went to the other script, so where they were in the sender's own copy is null.
    const ports: any[] = m.own ? new Array(asked.shift() ?? 0).fill(null) : rt.ports!.take(m.ports)
    if (m.refused) return
    try { deliver({ data: rt.unpack!(m.v, ports), ports: m.own ? [] : ports }) } catch { for (const p of ports) p?.close() }
  }
  return (data: unknown, to: any = '/', list?: unknown[]) => {
    if (typeof to === 'object' && to) { list = to.transfer; to = to.targetOrigin ?? '/' }
    to = String(to)
    const any = to === '*' || to === '/'
    if (!any) try { to = new URL(to).origin } catch { throw new DOMException(`Invalid target origin '${to}' in a call to 'postMessage'.`, 'SyntaxError') }
    const right = any || to === own
    // Ports reach the other script through main. What follows takes the same way until main has answered, to keep the order.
    if ((asked.length || list?.some(t => !(t instanceof ArrayBuffer))) && rt.other?.there()) {
      const { v, ports } = pass(rt, data, list)
      if (right) { asked.push(ports.length); post(rt, { k: 'port', t: 'window', v, ports }) }
      else for (const p of ports) post(rt, { k: 'port', t: 'close', p })
      return
    }
    const m = move(data, list)
    if (!right) return
    rt.other?.post(m.data)
    deliver(m)
  }
}
