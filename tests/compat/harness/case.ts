/** Bundled with every case. `react-dom` here is the stock package or @dominion/react, depending on the target. */
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

export type Case = (t: T) => Promise<void> | void
export type Cases = Record<string, Case>

const host = (globalThis as any).__compat as {
  log: string[]; snap(name: string): void; tap?(el: any): void
}

export function log(...parts: unknown[]) { host.log.push(parts.map(show).join(' ')) }

export function show(v: unknown): string {
  if (typeof v === 'string') return v
  if (v instanceof Error) return `${v.name}: ${v.message}`
  if (v && typeof v === 'object' && 'nodeType' in v) {
    const n = v as any
    return n.nodeType === 1 ? `<${n.localName}${n.getAttribute('id') ? '#' + n.getAttribute('id') : ''}>` : `node(${n.nodeType})`
  }
  if (typeof v === 'function') return 'function'
  if (v === undefined) return 'undefined'
  try { return JSON.stringify(v) } catch { return String(v) }
}

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
/** Long enough for the scheduler, passive effects and promise chains to run dry. */
export async function settle(ms = 0) {
  if (ms) await sleep(ms)
  for (let i = 0; i < 6; i++) { await sleep(0); await new Promise<void>(r => typeof setImmediate === 'function' ? setImmediate(r) : setTimeout(r)) }
}

/** A promise the case resolves by hand. */
export function deferred<V = void>() {
  let resolve!: (v: V) => void, reject!: (e: unknown) => void
  const promise = new Promise<V>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

const errorHooks = {
  onUncaughtError: (e: unknown) => log('onUncaughtError', e),
  onCaughtError: (e: unknown) => log('onCaughtError', e),
  onRecoverableError: (e: unknown) => log('onRecoverableError', e),
}

export class T {
  container = this.box('root')
  root = this.newRoot(this.container)

  box(id: string): any {
    const el = document.createElement('div')
    el.setAttribute('id', id)
    document.body.appendChild(el)
    return el
  }
  newRoot(container: any, options: object = {}) { return createRoot(container, { ...errorHooks, ...options }) }
  render(node: ReactNode) { this.root.render(node) }

  /** Waits until nothing is pending, then records the tree and the log so far. */
  async step(name: string, ms = 0) { await settle(ms); host.snap(name) }
  /** Records right now, without letting anything else run. */
  snap(name: string) { host.snap(name) }

  /** By id only, so cases don't depend on a selector engine. */
  $(id: string): any {
    const find = (n: any): any => {
      if (n.nodeType === 1 && n.getAttribute('id') === id) return n
      for (const c of [...n.childNodes]) { const hit = find(c); if (hit) return hit }
    }
    const el = find(document.documentElement)
    if (!el) throw new Error(`no element #${id}`)
    return el
  }

  /** Returns what dispatchEvent returned: false when the default was prevented. */
  fire(id: string, type: string, ctor = 'Event', init: object = {}): boolean {
    const C = (window as any)[ctor]
    if (!C) throw new Error(`window.${ctor} is missing`)
    return this.$(id).dispatchEvent(new C(type, { bubbles: true, cancelable: true, ...init }))
  }
  click(id: string, init: object = {}) { return this.fire(id, 'click', 'MouseEvent', init) }
  /** A click that arrives the way the core sends one. On react-dom it is an ordinary click. */
  tap(id: string) { if (host.tap) host.tap(this.$(id)); else this.click(id) }
  key(id: string, key: string, type = 'keydown') { return this.fire(id, type, 'KeyboardEvent', { key }) }
  /** Changes a property as a user would: past React's own tracking of it. */
  setValue(el: any, prop: string, v: unknown) {
    let p = Object.getPrototypeOf(el), set
    while (p && !(set = Object.getOwnPropertyDescriptor(p, prop)?.set)) p = Object.getPrototypeOf(p)
    if (set) set.call(el, v); else el[prop] = v
  }
  type(id: string, text: string) { this.setValue(this.$(id), 'value', text); this.fire(id, 'input', 'Event', { cancelable: false }) }
  select(id: string, ...values: string[]) {
    const walk = (n: any) => { for (const c of [...n.childNodes]) { if (c.localName === 'option') c.selected = values.includes(c.value); else walk(c) } }
    walk(this.$(id))
    this.fire(id, 'input'); this.fire(id, 'change')
  }
}
