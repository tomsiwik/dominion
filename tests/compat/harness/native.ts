/** A stand-in for the core: applies ops as crates/dominion-view would, and complains when they make no sense. */
const { setTimeout, clearTimeout, setImmediate } = globalThis
import type { Bridge, Op, Props, Kind, ToCore, UiEvent } from '@dominion/protocol'

interface Node { id: number; kind: Kind; props: Props; kids: number[] }

export class FakeCore {
  nodes = new Map<number, Node>()
  used = new Set<number>()
  root = 0
  ops: Op[] = []
  errors: string[] = []
  timers = new Map<number, NodeJS.Timeout>()
  bridge: Pick<Bridge, 'ctx' | 'onmessage' | 'info' | 'send'> = {
    ctx: 1, onmessage: null,
    info: { name: 'compat', version: '0', platform: 'darwin', arch: 'arm64', appPath: '/', exePath: '/', home: '/', temp: '/', userData: '/',
      argv: [], env: {}, locale: 'en-US', dark: false, width: 1024, height: 768, scale: 2 },
    send: json => {
      const m = JSON.parse(json) as ToCore
      if (m.k === 'ops') for (const op of m.o) this.apply(op)
      else if (m.k === 'timer') this.timers.set(m.id, setTimeout(() => this.bridge.onmessage?.(JSON.stringify({ k: 'timer', id: m.id })), m.ms))
      else if (m.k === 'raf') setImmediate(() => this.bridge.onmessage?.(JSON.stringify({ k: 'raf', t: performance.now() })))
      else if (m.k === 'untimer') clearTimeout(this.timers.get(m.id))
      else if (m.k === 'call') this.answer(m.id, m.m)
    },
  }

  /** The core answers later, never inside send. There is no file to read here, everything else succeeds. */
  answer(id: number, name: string) {
    const reply = name === 'fs.readText' ? { ok: false, e: { code: 'ENOENT', message: 'no such file' } } : { ok: true, v: null }
    setImmediate(() => this.bridge.onmessage?.(JSON.stringify({ k: 'reply', id, ...reply })))
  }

  apply(op: Op) {
    this.ops.push(op)
    if (op[0] === 'pick') return
    const bad = (why: string) => { this.errors.push(`${why}: ${JSON.stringify(op).slice(0, 120)}`) }
    const id = op[1]
    if (op[0] === 'c') {
      if (this.used.has(id)) bad('id used twice')
      this.used.add(id)
      this.nodes.set(id, { id, kind: op[2], props: op[3], kids: [] })
      return
    }
    if (op[0] === 'focus') return
    const n = this.nodes.get(id)
    if (!n) return bad('unknown node')
    if (op[0] === 'p') n.props = op[2]
    if (op[0] === 'k') {
      for (const c of op[2]) if (!this.nodes.has(c)) bad('unknown child ' + c)
      n.kids = op[2]
    }
    if (op[0] === 'r') this.root = id
    if (op[0] === 'd') this.nodes.delete(id)
  }

  /** Checked after each step: everything on screen exists and has one parent. */
  check(): string[] {
    const seen = new Set<number>(), out = this.errors.splice(0)
    const walk = (id: number, from: number) => {
      const n = this.nodes.get(id)
      if (!n) { out.push(`node ${from} shows deleted node ${id}`); return }
      if (seen.has(id)) { out.push(`node ${id} is shown twice`); return }
      seen.add(id)
      n.kids.forEach(c => walk(c, id))
    }
    if (this.root) walk(this.root, 0)
    return out
  }

  /** All text on screen, in order, without spaces. */
  text(id = this.root): string {
    const n = this.nodes.get(id)
    if (!n) return ''
    const own = n.kind === 'input' ? `[${n.props.value ?? ''}]` : n.kind === 'image' ? n.props.label ?? '' : n.props.aria?.checked ? n.props.aria.checked !== 'true' ? '' : n.props.role === 'radio' ? '●' : '✓' : n.props.role === 'slider' ? `[${n.props.aria?.valuenow}]` : n.kind === 'textarea' ? `[${n.props.value ?? ''}]` : n.props.t ?? (n.props.shapes ?? []).map(s => s.text?.t ?? '').join('')
    return (own + n.kids.map(c => this.text(c)).join('')).replace(/\s+/g, '')
  }
  /** Finds the smallest node showing this text and clicks it, or the nearest parent that listens. */
  clickText(text: string): boolean {
    const want = text.replace(/\s+/g, ''), path: number[] = []
    for (let id: number | undefined = this.root; id !== undefined; id = this.nodes.get(id)?.kids.find(c => this.text(c).includes(want))) path.push(id)
    const hit = path.reverse().find(id => this.nodes.get(id)!.props.ev?.includes('click'))
    if (hit !== undefined) for (const t of ['pointerdown', 'pointerup', 'click'] as const) this.ui(hit, t, undefined, { x: 1, y: 1, button: 0, buttons: t === 'pointerdown' ? 1 : 0, mods: 0, clicks: 1 })
    return hit !== undefined
  }
  ui(id: number, t: UiEvent, v?: string, more: object = {}) { this.bridge.onmessage?.(JSON.stringify({ k: 'ui', id, t, v, ...more })) }
}
