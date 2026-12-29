/** MutationObserver, ResizeObserver and IntersectionObserver. */
import type { Document, Element, Node } from './dom.ts'
import { DOMRect } from './geometry.ts'
import { reportError } from './events.ts'

const guard = (fn: () => void) => { try { fn() } catch (e) { reportError(e) } }

const mutations = new Set<MutationObserver>()
export class MutationObserver {
  _fn: (records: any[], self: MutationObserver) => void
  _targets = new Map<Node, any>()
  _records: any[] = []
  constructor(fn: any) { this._fn = fn }
  observe(target: Node, o: any = {}) {
    if (o.attributes === undefined && (o.attributeOldValue || o.attributeFilter)) o = { ...o, attributes: true }
    if (o.characterData === undefined && o.characterDataOldValue) o = { ...o, characterData: true }
    if (!o.childList && !o.attributes && !o.characterData) throw new TypeError("The options object must set at least one of 'attributes', 'characterData', or 'childList' to true.")
    this._targets.set(target, o)
    mutations.add(this)
    target.ownerDocument._watch = record
  }
  disconnect() {
    const docs = [...this._targets.keys()].map(n => n.ownerDocument)
    this._targets.clear(); this._records = []
    mutations.delete(this)
    if (!mutations.size) for (const d of docs) d._watch = null
  }
  takeRecords() { const r = this._records; this._records = []; return r }
}
let told = false
function record(r: any) {
  for (const o of mutations) {
    let hit: any
    for (let n: Node | null = r.target; n && !hit?.old; n = n._parent) {
      const want = o._targets.get(n)
      if (!want || (n !== r.target && !want.subtree) || !want[r.type] || (r.type === 'attributes' && want.attributeFilter && !want.attributeFilter.includes(r.attributeName))) continue
      hit = { old: r.type === 'attributes' ? want.attributeOldValue : r.type === 'characterData' ? want.characterDataOldValue : false }
    }
    if (hit) o._records.push({ addedNodes: [], removedNodes: [], previousSibling: null, nextSibling: null, attributeName: null, attributeNamespace: null, ...r, oldValue: hit.old ? r.oldValue : null })
  }
  if (told) return
  told = true
  queueMicrotask(() => {
    told = false
    for (const o of [...mutations]) if (o._records.length) { const list = o.takeRecords(); guard(() => o._fn(list, o)) }
  })
}

/** Sizes and positions are compared once per frame, and only while something is observed. render.ts calls this after layout. */
const sizes = new Set<ResizeObserver>(), crossings = new Set<IntersectionObserver>()
export const measuring = () => sizes.size + crossings.size > 0
export function measure() { for (const o of [...sizes]) o._check(); for (const o of [...crossings]) o._check() }
const later = (el: Element, fn: () => void) => { const doc = el.ownerDocument; doc._frame ? doc._frame() : setTimeout(fn, 0) }

export class ResizeObserver {
  _fn: (list: any[], self: ResizeObserver) => void
  _seen = new Map<Element, string>()
  constructor(fn: any) { this._fn = fn }
  observe(el: Element) { this._seen.set(el, ''); sizes.add(this); later(el, () => this._check()) }
  unobserve(el: Element) { this._seen.delete(el); if (!this._seen.size) sizes.delete(this) }
  disconnect() { this._seen.clear(); sizes.delete(this) }
  _check() {
    const list: any[] = []
    for (const [el, was] of this._seen) {
      const [w, h, inner] = el._content()
      const now = w + 'x' + h
      if (now === was) continue
      this._seen.set(el, now)
      const size = [{ inlineSize: w, blockSize: h }], box = [{ inlineSize: inner.width, blockSize: inner.height }], scale = el.ownerDocument.defaultView?.devicePixelRatio ?? 1
      list.push({ target: el, contentRect: new DOMRect(0, 0, w, h), contentBoxSize: size, borderBoxSize: box, devicePixelContentBoxSize: [{ inlineSize: Math.round(w * scale), blockSize: Math.round(h * scale) }] })
    }
    if (list.length) guard(() => this._fn(list, this))
  }
}

export class IntersectionObserver {
  root: Element | Document | null; rootMargin: string; thresholds: number[]
  _fn: (list: any[], self: IntersectionObserver) => void
  _margin: [number, string][]
  _seen = new Map<Element, number>()
  _records: any[] = []
  constructor(fn: any, o: any = {}) {
    this._fn = fn
    this.root = o.root ?? null; this.rootMargin = o.rootMargin || '0px'
    this.thresholds = [o.threshold ?? 0].flat().sort((a, b) => a - b)
    const m = this.rootMargin.trim().split(/\s+/).map(s => [parseFloat(s) || 0, s.endsWith('%') ? '%' : 'px'] as [number, string])
    this._margin = [m[0], m[1] ?? m[0], m[2] ?? m[0], m[3] ?? m[1] ?? m[0]]
  }
  observe(el: Element) { if (this._seen.has(el)) return; this._seen.set(el, -2); crossings.add(this); later(el, () => this._check()) }
  unobserve(el: Element) { this._seen.delete(el); if (!this._seen.size) crossings.delete(this) }
  disconnect() { this._seen.clear(); crossings.delete(this) }
  takeRecords() { return [] }
  _check() {
    const list: any[] = []
    let root: DOMRect | null = null
    for (const [el, was] of this._seen) {
      const doc = el.ownerDocument, view = doc.defaultView
      if (!root) {
        const r = this.root?.nodeType === 1 ? (this.root as Element).getBoundingClientRect() : new DOMRect(0, 0, view?.innerWidth ?? 0, view?.innerHeight ?? 0)
        const m = this._margin.map(([n, unit], i) => unit === '%' ? n / 100 * (i % 2 ? r.width : r.height) : n)
        root = new DOMRect(r.x - m[3], r.y - m[0], r.width + m[1] + m[3], r.height + m[0] + m[2])
      }
      const r = el.getBoundingClientRect(), shown = el.isConnected && doc._layout?.rect(el) !== null
      let x1 = Math.max(r.left, root.left), y1 = Math.max(r.top, root.top), x2 = Math.min(r.right, root.right), y2 = Math.min(r.bottom, root.bottom)
      // Scrolling parents clip what they contain.
      if (doc._layout) for (let p = el.parentElement; p && p !== this.root && p !== doc.documentElement; p = p.parentElement) if (doc._layout.clips(p)) {
        const b = p.getBoundingClientRect()
        x1 = Math.max(x1, b.left); y1 = Math.max(y1, b.top); x2 = Math.min(x2, b.right); y2 = Math.min(y2, b.bottom)
      }
      const hit = shown && x2 >= x1 && y2 >= y1, area = r.width * r.height
      const both = hit ? new DOMRect(x1, y1, x2 - x1, y2 - y1) : new DOMRect()
      const ratio = !hit ? 0 : area ? both.width * both.height / area : 1
      const step = hit ? this.thresholds.filter(t => ratio >= t).length : -1
      if (step === was) continue
      this._seen.set(el, step)
      list.push({ target: el, isIntersecting: hit && step > 0 || hit && this.thresholds[0] === 0, intersectionRatio: ratio, boundingClientRect: r, intersectionRect: both, rootBounds: root, time: view?.performance?.now() ?? 0 })
    }
    if (list.length) guard(() => this._fn(list, this))
  }
}
