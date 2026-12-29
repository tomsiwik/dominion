/**
 * A window without the core, for tests and benches: the real runtime on a fake Bridge that applies ops to a tree.
 *
 *   const app = createApp()
 *   createRoot(app.window.document.body).render(<App />)
 *   await app.settle()
 *   app.text(); app.click(app.find('Save')); app.ops
 */
import type { Info, Kind, Op, Props, Style, ToCore } from '@dominion/protocol'
import { createRuntime } from '../../runtime/src/core.ts'
import { installWindow } from '../../runtime/src/window.ts'

export interface TestNode { id: number; kind: Kind; props: Props; kids: number[]; /** Its computed CSS, looked up by number */ style: Style }
export interface Options { info?: Partial<Info>; /** Also set window, document and the rest on globalThis, for libraries that use them */ globals?: boolean; /** Answers Bridge.sync */ onSync?(request: any, nodes: Map<number, TestNode>): unknown; /** Answers commands. The default is null. */ onCall?(method: string, args: any): unknown }

export function createApp(options: Options = {}) {
  const nodes = new Map<number, TestNode>()
  const batches: Op[][] = [], calls: { m: string; a: any }[] = [], sent: ToCore[] = []
  let root = 0
  const info: any = { name: 'Test', version: '1.0.0', platform: 'darwin', arch: 'arm64', appPath: '/', exePath: '/', home: '/', temp: '/tmp', userData: '', argv: [], env: {}, locale: 'en-US', dark: false, width: 1100, height: 800, scale: 2, ...options.info }
  const get = (id: number) => { const n = nodes.get(id); if (!n) throw new Error(`op for unknown node ${id}`); return n }
  const styles = new Map<number, Style>()
  const style = (p: Props): Style => {
    if (p.yi === undefined) return p.y ?? {}
    if (p.y) styles.set(p.yi, p.y)
    const s = styles.get(p.yi)
    if (!s) throw new Error(`style ${p.yi} was never sent`)
    return s
  }
  const apply = (o: Op) => {
    if (o[0] === 'pick') return
    if (o[0] === 'c') { if (nodes.has(o[1])) throw new Error(`node ${o[1]} exists`); nodes.set(o[1], { id: o[1], kind: o[2], props: o[3], kids: [], style: style(o[3]) }) }
    else if (o[0] === 'p') { const n = get(o[1]); n.props = o[2]; n.style = style(o[2]) }
    else if (o[0] === 'k') { o[2].forEach(get); get(o[1]).kids = o[2] }
    else if (o[0] === 'd') { get(o[1]); nodes.delete(o[1]) }
    else if (o[0] === 'r') { get(o[1]); root = o[1] }
    else if (o[0] !== 'focus' && !shapes(o[1])) get(o[1])
  }
  const shapes = (id: number) => [...nodes.values()].some(n => n.props.shapes?.some(s => s.id === id))
  const bridge: any = {
    ctx: 1, info, onmessage: null,
    sync: options.onSync && ((json: string) => { const m = JSON.parse(json); if (m.ops.length) batches.push(m.ops); m.ops.forEach(apply); return JSON.stringify(options.onSync!(m, nodes) ?? null) }),
    send(json: string) {
      const m = JSON.parse(json) as ToCore
      sent.push(m)
      if (m.k === 'ops') { batches.push(m.o); m.o.forEach(apply) }
      else if (m.k === 'timer') { const t = setTimeout(() => { pending.delete(m.id); receive({ k: 'timer', id: m.id }) }, m.ms); pending.set(m.id, t) }
      else if (m.k === 'raf') setTimeout(() => receive({ k: 'raf', t: performance.now() }), 5)
      else if (m.k === 'untimer') { clearTimeout(pending.get(m.id)); pending.delete(m.id) }
      else if (m.k === 'call') {
        calls.push({ m: m.m, a: m.a })
        let v: unknown = null, e: any
        try { v = options.onCall?.(m.m, m.a) ?? null } catch (x) { e = x }
        queueMicrotask(() => receive(e ? { k: 'reply', id: m.id, ok: false, e: { code: e.code ?? 'ERR', message: e.message } } : { k: 'reply', id: m.id, ok: true, v }))
      } else if (m.k === 'log' && (m.level === 'warn' || m.level === 'error')) console[m.level](m.text)
    },
  }
  const pending = new Map<number, any>()
  const receive = (m: unknown) => bridge.onmessage?.(JSON.stringify(m))
  const window: any = {}
  for (const k of ['console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'URL', 'URLSearchParams', 'Event', 'CustomEvent', 'AbortController']) window[k] = (globalThis as any)[k]
  const rt = bridge.rt = createRuntime(bridge)
  window.__dominion = bridge
  installWindow(window, rt)
  if (options.globals) for (const k of Object.getOwnPropertyNames(window)) if (!(k in globalThis) || /^(window|self|navigator|location|localStorage|sessionStorage|name|origin|Storage)$/.test(k))
    Object.defineProperty(globalThis, k, { value: window[k], configurable: true, writable: true })
  // window is globalThis in the app, so its listeners have to be reachable there too.
  if (options.globals) for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) (globalThis as any)[k] = window[k]

  /** Inline nodes run on, everything else starts a line. White space collapses. */
  const flat = (n: TestNode): string => n.kind === 'text' ? n.props.t ?? '' : n.kind === 'input' || n.kind === 'textarea' ? n.props.value ?? '' : n.kids.map(k => { const c = get(k), t = flat(c); return c.kind === 'text' || (c.style.disp ?? 'inline').startsWith('inline') ? t : `\n${t}\n` }).join('')
  const textOf = (n: TestNode) => flat(n).replace(/[ \t]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim()
  const walk = (fn: (n: TestNode, parents: TestNode[]) => void) => {
    const visit = (id: number, parents: TestNode[]) => { const n = get(id); fn(n, parents); for (const k of n.kids) visit(k, [...parents, n]) }
    if (root) visit(root, [])
  }
  const app = {
    window, document: window.document, rt, nodes, batches, calls, sent, receive,
    get root() { return get(root) },
    get ops() { return batches.flat() },
    /** Lets timers, microtasks and React's scheduler run. */
    settle: async (ms = 5) => { for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, ms)) },
    /** Forgets the ops so far. Returns them. */
    clear: () => batches.splice(0).flat(),
    /** All text on screen, a line per text node. */
    text: () => root ? textOf(get(root)) : '',
    walk,
    all: (test: (n: TestNode) => unknown) => { const out: TestNode[] = []; walk(n => { if (test(n)) out.push(n) }); return out },
    /** The innermost node whose text or label is or contains this. */
    find(text: string): TestNode {
      let hit: TestNode | undefined, exact = false
      walk(n => { const t = n.props.label ?? textOf(n); if (t === text) { hit = n; exact = true } else if (!exact && t.includes(text)) hit = n })
      if (!hit) throw new Error(`No node shows ${JSON.stringify(text)}. On screen:\n${app.text()}`)
      return hit
    },
    /** A press where this node is drawn, as the core reports it. False if nothing there reacts to clicks. */
    click(n: TestNode) {
      let target: TestNode | undefined, heard = false
      walk((m, parents) => { if (m.id === n.id) { const path = [...parents, m]; heard = path.some(x => x.id !== root && x.props.ev?.includes('click')); target = path.reverse().find(x => x.kind !== 'text') } })
      const at = { x: 1, y: 1, button: 0, mods: 0, clicks: 1 }
      if (target) { const id = target.id; for (const t of ['pointerdown', 'pointerup', 'click']) receive({ k: 'ui', id, t, ...at, buttons: t === 'pointerdown' ? 1 : 0 }) }
      return heard
    },
    ui: (n: TestNode, t: string, v?: string, more: object = {}) => receive({ k: 'ui', id: n.id, t, v, ...more }),
    /** Nodes in the tree equal nodes the core knows, so nothing leaks. */
    leaks() { const live = new Set<number>(); walk(n => live.add(n.id)); return [...nodes.keys()].filter(id => !live.has(id)) },
  }
  return app
}
