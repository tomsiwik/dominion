import type { PortFromMain, PortToMain } from '@dominion/protocol'
import { onMain, rt } from '../host.ts'
import { windows } from './app.ts'
import { main } from './stubs.ts'

/**
 * The table of all MessagePorts that are not inside one page. packages/protocol describes the messages.
 * A port belongs to a script of a window, to main, or to a message that waits. A script names ports by its own table only, and the core says which
 * script a message comes from, so a name that was guessed, forged, or used after a transfer finds nothing.
 */
interface End {
  peer: End | null
  /** The script that has it. null: main, or a message on its way */
  home: Home | null
  name: string
  port: MessagePortMain | null
  waiting: { v: unknown; ports: End[] }[]
  /** Sent to the owner, which has not said yet that it dispatched them. They move along with the port. */
  out: { v: unknown; size: number; ports: { end: End; name: string }[] }[]
  outSize: number
  /** What came since the port has been waiting for start() */
  count: number
  size: number
  started: boolean
  /** The other end is closed. told: the owner knows. */
  ended: boolean
  told: boolean
  finished: boolean
  busy: boolean
}
interface Home { id: number; world?: 'preload'; ends: Map<string, End> }
/** The runtime's codec, which checks what it reads. Pages can write to a port, so clone.ts will not do. */
const codec = rt as unknown as { pack(v: unknown, ports?: unknown[]): unknown; unpack(x: unknown, ports?: unknown[]): unknown }

const MAX_WAITING = 1000, MAX_SIZE = 64e6, MAX_PORTS = 10_000
/** For a script that takes messages and never says that it dispatched them */
const MAX_OUT = 100_000, MAX_OUT_SIZE = 256e6
const homes = new Map<string, Home>()
const key = (id: number, world?: string) => `${id} ${world ?? ''}`
const tell = (h: Home, m: PortFromMain) => (rt.post as (to: number, d: unknown, world?: string) => void)(h.id, m, h.world)
const end = (): End => ({ peer: null, home: null, name: '', port: null, waiting: [], out: [], outSize: 0, count: 0, size: 0, started: false, ended: false, told: false, finished: false, busy: false })
const join = (a: End, b: End) => { a.peer = b; b.peer = a }

/** The table of a script that may have ports: none without a preload script, since such a window has nobody to get one from. */
function homeOf(id: number, world?: 'preload'): Home | undefined {
  const w = windows.get(id)
  if (!w?.hasPreload || !w.isolated && world) return
  const k = key(id, world)
  let h = homes.get(k)
  if (!h) homes.set(k, h = { id, world, ends: new Map() })
  return h
}
function put(e: End, h: Home, name: string = (globalThis as any).__dominion.random(16)): string {
  e.home = h; e.name = name
  h.ends.set(name, e)
  return name
}
/** Takes it from its owner. Whatever the owner still sends with its old name finds nothing. What it did not dispatch waits again, first in line. */
function lift(e: End): End {
  const { home, out } = e
  home?.ends.delete(e.name)
  e.out = []; e.outSize = 0
  // The ports in those messages move too, if the owner still has them. It may have used them before their message was dispatched, and then they are its loss.
  const back = out.map(m => ({ v: m.v, ports: m.ports.map(p => p.end.home === home && p.end.name === p.name ? lift(p.end) : Object.assign(end(), { ended: true })) }))
  e.waiting = [...back, ...e.waiting]
  if (e.port) e.port[END] = null
  e.home = e.port = null
  e.started = e.told = e.finished = false
  return e
}
/** The ports a script names, or null if one is not its own, comes twice, or is an end of the channel `not`. */
function named(h: Home, names: unknown, not?: End): End[] | null {
  if (names === undefined) return []
  if (!Array.isArray(names) || new Set(names).size !== names.length) return null
  const found: End[] = []
  for (const n of names) {
    const e = typeof n === 'string' ? h.ends.get(n) : undefined
    if (!e || not && (e === not || e === not.peer)) return null
    found.push(e)
  }
  return found
}

/** For a message that is refused: its script has given these up, so nobody has them any more. Only its own, whatever it lists. */
function closeNamed(h: Home, names: unknown): void {
  if (Array.isArray(names)) for (const n of names) { const e = typeof n === 'string' ? h.ends.get(n) : undefined; if (e) close(e) }
}

function drop(e: End): void {
  const { waiting } = lift(e)
  e.waiting = []; e.size = 0; e.peer = null
  for (const m of waiting) m.ports.forEach(close)
}
function close(e: End): void {
  const { peer } = e
  drop(e)
  if (peer) { peer.peer = null; peer.ended = true; pump(peer) }
}
function send(from: End, v: unknown, ports: End[]): void {
  const to = from.peer
  if (!to) return ports.forEach(p => close(lift(p)))
  to.waiting.push({ v, ports: ports.map(lift) })
  if (!to.started) {
    to.size += length(v)
    if (++to.count > MAX_WAITING || to.size > MAX_SIZE) cut(to, 'too many messages were waiting for start()')
  }
  pump(to)
}
const length = (v: unknown) => JSON.stringify(v)?.length ?? 0
/** Ends a channel that got too full, and forgets what waited. */
function cut(e: End, why: string): void {
  console.error(`A MessagePort was closed: ${why}`)
  const { waiting, peer } = e
  e.waiting = []; e.peer = null; e.ended = true
  for (const m of waiting) m.ports.forEach(close)
  if (peer) { peer.peer = null; peer.ended = true; pump(peer) }
}
/** Hands over what waits, and then says that the other end is closed. A port that was not started hears that at once, and keeps what waits. */
function pump(e: End): void {
  const { home, port } = e
  if (home) {
    if (e.started) for (const m of e.waiting.splice(0)) {
      const ports = m.ports.map(p => ({ end: p, name: give(p, home) })), size = length(m.v)
      e.out.push({ v: m.v, size, ports }); e.outSize += size
      tell(home, { k: 'port', t: 'post', p: e.name, v: m.v, ports: ports.map(p => p.name) })
    }
    if (!e.ended && (e.out.length > MAX_OUT || e.outSize > MAX_OUT_SIZE)) cut(e, 'its script did not handle its messages')
    if (!e.ended) return
    if (!e.told) { e.told = true; tell(home, { k: 'port', t: 'close', p: e.name }) }
    if (!e.waiting.length && !e.finished) { e.finished = true; tell(home, { k: 'port', t: 'end', p: e.name }) }
  } else if (port && !e.busy && (e.started && e.waiting.length || e.ended && !e.told)) {
    // One event a task. What is still waiting goes along if a listener transfers the port.
    e.busy = true
    setTimeout(() => {
      e.busy = false
      if (e.port !== port) return pump(e)
      const m = e.started ? e.waiting.shift() : undefined
      try {
        if (m) {
          const ports = m.ports.map(own)
          let data: unknown
          try { data = codec.unpack(m.v, ports) } catch (err) { m.ports.forEach(close); return console.error('A message to a MessagePort was dropped:', err) }
          port.emit('message', { data, ports })
        } else if (e.ended && !e.told) { e.told = true; port.emit('close') }
      } finally { pump(e) }
    }, 0)
  }
}
/** Gives a port to a script, and returns the name it has there. */
function give(e: End, h: Home): string {
  const name = put(e, h)
  // After the message that brings it
  if (e.ended) queueMicrotask(() => { if (e.home === h && e.name === name) pump(e) })
  return name
}
function own(e: End): MessagePortMain { return (e.port = new MessagePortMain(e)) }

const END = Symbol('end')
export class MessagePortMain extends main.klass('MessagePortMain') {
  declare [END]: End | null
  constructor(e?: End) {
    super()
    if (!e) throw new TypeError('Illegal constructor')
    Object.defineProperty(this, END, { value: e, writable: true })
    // A port may come with its other end closed already.
    if (e.ended) queueMicrotask(() => { if (e.port === this) pump(e) })
  }
  postMessage(message: unknown, transfer: MessagePortMain[] = []): void {
    const ends = endsOf(transfer, this), v = codec.pack(message, transfer)
    if (this[END]) send(this[END], v, ends)
  }
  start(): void { const e = this[END]; if (e && !e.started) { e.started = true; e.count = e.size = 0; pump(e) } }
  close(): void { if (this[END]) close(this[END]) }
}
main.fill(MessagePortMain.prototype, 'MessagePortMain')

export class MessageChannelMain extends main.klass('MessageChannelMain') {
  #port1: MessagePortMain
  #port2: MessagePortMain
  constructor() {
    super()
    const a = end(), b = end()
    join(a, b)
    this.#port1 = own(a); this.#port2 = own(b)
  }
  get port1(): MessagePortMain { return this.#port1 }
  get port2(): MessagePortMain { return this.#port2 }
}

/** Checks a transfer list of main as Electron does, before anything moves. */
function endsOf(list: unknown, source?: MessagePortMain): End[] {
  if (!Array.isArray(list)) throw new TypeError('Invalid value for transfer')
  return list.map((p, i) => {
    if (!(p instanceof MessagePortMain)) throw new TypeError(`Port at index ${i} is not a valid port`)
    if (list.indexOf(p) !== i) throw new TypeError(`Port at index ${i} is a duplicate of an earlier port`)
    const e = p[END]
    if (!e) throw new TypeError(`Port at index ${i} is already neutered`)
    if (p === source || source?.[END] && e.peer === source[END]) throw new TypeError(`Port at index ${i} contains the source port`)
    return e
  })
}
/** Moves main's ports to the script of a window that has ipcRenderer. Returns the names it knows them by. */
export function toWindow(id: number, world: 'preload' | undefined, list: unknown): string[] {
  const ends = endsOf(list), h = homeOf(id, world)
  if (!h) { ends.forEach(close); return [] }
  return ends.map(e => give(lift(e), h))
}
/** Takes ports that a window's script sent with an IPC message. null: it named one that is not its own. */
export function fromWindow(id: number, world: 'preload' | undefined, names: unknown): MessagePortMain[] | null {
  if (names === undefined) return []
  const h = homeOf(id, world), ends = h && named(h, names)
  if (h && !ends) closeNamed(h, names)
  return ends ? ends.map(e => own(lift(e))) : null
}
/** A window closed or loads again: its ports are gone, and the other ends hear it. */
export function forget(id: number): void {
  for (const world of [undefined, 'preload']) {
    const h = homes.get(key(id, world))
    homes.delete(key(id, world))
    for (const e of [...h?.ends.values() ?? []]) close(e)
  }
}

onMain('post', ((d: PortToMain, from: number, _user?: true, world?: 'preload') => {
  if (d?.k !== 'port') return
  const h = homeOf(from, world)
  if (!h) return
  if (d.t === 'new') {
    const good = [d.a, d.b].every(n => typeof n === 'string' && n.length >= 16 && n.length <= 64 && !h.ends.has(n)) && d.a !== d.b
    if (!good) return
    if (h.ends.size + 2 > MAX_PORTS) {
      console.error(`Window ${from} has ${h.ends.size} open MessagePorts, so it gets no more`)
      for (const p of [d.a, d.b]) for (const t of ['close', 'end'] as const) tell(h, { k: 'port', t, p })
      return
    }
    const a = end(), b = end()
    join(a, b); put(a, h, d.a); put(b, h, d.b)
    return
  }
  if (d.t === 'window') {
    const w = windows.get(from)!, other = w.isolated ? homeOf(from, world ? undefined : 'preload') : undefined, ends = named(h, d.ports)
    if (!ends) closeNamed(h, d.ports)
    if (!other || !ends) return tell(h, { k: 'port', t: 'window', v: null, ports: [], own: true, refused: true })
    const { v } = d
    tell(other, { k: 'port', t: 'window', v, ports: ends.map(e => give(lift(e), other)) })
    return tell(h, { k: 'port', t: 'window', v, ports: [], own: true })
  }
  const e = typeof d.p === 'string' ? h.ends.get(d.p) : undefined
  if (!e) { if (d.t === 'post') closeNamed(h, d.ports); return }
  if (d.t === 'start') { if (!e.started) { e.started = true; e.count = e.size = 0; pump(e) } }
  else if (d.t === 'done') { if (Number.isInteger(d.n) && d.n > 0) for (const m of e.out.splice(0, d.n)) e.outSize -= m.size }
  else if (d.t === 'close') close(e)
  else if (d.t === 'post') {
    const ends = named(h, d.ports, e)
    if (ends) send(e, d.v, ends); else closeNamed(h, d.ports)
  }
}) as Parameters<typeof onMain>[1])
