/** Range, Selection and TreeWalker. A Range keeps its boundary points when the tree changes, a browser's would move them. */
import type { Document, DocumentFragment, Node } from './dom.ts'
import { Event, dispatch } from './events.ts'
import { DOMRect } from './geometry.ts'

type Point = [Node, number]
const size = (n: any): number => n._data !== undefined ? n._data.length : count(n)
const count = (n: Node) => { let i = 0; for (let c = n._first; c; c = c._next) i++; return i }
const index = (n: Node) => { let i = 0; for (let c = n._prev; c; c = c._prev) i++; return i }
const child = (n: Node, i: number) => { let c = n._first; while (c && i--) c = c._next; return c }
/** The next node in document order, not entering `n` if `over`. */
const after = (n: Node | null, over: boolean): Node | null => {
  if (!over && n!._first) return n!._first
  for (; n; n = n._parent) if (n._next) return n._next
  return null
}
/** Like `after` and before it, but only between nodes: is a before b? */
function compare(a: Point, b: Point): number {
  if (a[0] === b[0]) return Math.sign(a[1] - b[1])
  const at = a[0].compareDocumentPosition(b[0])
  if (at & 16) { let c = b[0]; while (c._parent !== a[0]) c = c._parent!; return index(c) < a[1] ? 1 : -1 }
  if (at & 8) { let c = a[0]; while (c._parent !== b[0]) c = c._parent!; return index(c) < b[1] ? -1 : 1 }
  return at & 4 ? -1 : 1
}

export class Range {
  static START_TO_START = 0; static START_TO_END = 1; static END_TO_END = 2; static END_TO_START = 3
  _doc: Document
  _start: Point; _end: Point
  constructor(doc: Document) { this._doc = doc; this._start = this._end = [doc, 0] }
  get startContainer() { return this._start[0] }
  get startOffset() { return this._start[1] }
  get endContainer() { return this._end[0] }
  get endOffset() { return this._end[1] }
  get collapsed() { return this._start[0] === this._end[0] && this._start[1] === this._end[1] }
  get commonAncestorContainer(): Node { let n = this._start[0]; while (!n.contains(this._end[0])) n = n._parent!; return n }
  setStart(n: Node, i: number) { this._start = [n, i]; if (n.getRootNode() !== this._end[0].getRootNode() || compare(this._start, this._end) > 0) this._end = this._start }
  setEnd(n: Node, i: number) { this._end = [n, i]; if (n.getRootNode() !== this._start[0].getRootNode() || compare(this._start, this._end) > 0) this._start = this._end }
  setStartBefore(n: Node) { this.setStart(n._parent!, index(n)) }
  setStartAfter(n: Node) { this.setStart(n._parent!, index(n) + 1) }
  setEndBefore(n: Node) { this.setEnd(n._parent!, index(n)) }
  setEndAfter(n: Node) { this.setEnd(n._parent!, index(n) + 1) }
  selectNode(n: Node) { const i = index(n); this._start = [n._parent!, i]; this._end = [n._parent!, i + 1] }
  selectNodeContents(n: Node) { this._start = [n, 0]; this._end = [n, size(n)] }
  collapse(toStart = false) { if (toStart) this._end = this._start; else this._start = this._end }
  cloneRange() { const r = new Range(this._doc); r._start = this._start; r._end = this._end; return r }
  detach() {}
  compareBoundaryPoints(how: number, r: Range) { return compare(how === 0 || how === 3 ? this._start : this._end, how === 0 || how === 1 ? r._start : r._end) }
  comparePoint(n: Node, i: number) { return compare([n, i], this._start) < 0 ? -1 : compare([n, i], this._end) > 0 ? 1 : 0 }
  isPointInRange(n: Node, i: number) { return this.comparePoint(n, i) === 0 }
  intersectsNode(n: Node) { return !n._parent || compare([n._parent, index(n)], this._end) < 0 && compare([n._parent, index(n) + 1], this._start) > 0 }

  /** Every node or part of a text in the range, in order, topmost first. */
  _parts(): { n: Node; from: number; to: number }[] {
    const [a, i] = this._start as [any, number], [b, j] = this._end as [any, number], out: { n: Node; from: number; to: number }[] = []
    if (a === b && a._data !== undefined) return [{ n: a, from: i, to: j }]
    let n: Node | null = a
    if (a._data !== undefined) { out.push({ n: a, from: i, to: a._data.length }); n = after(a, true) }
    else n = child(a, i) ?? after(a, true)
    const stop = b._data !== undefined ? b : child(b, j) ?? after(b, true)
    while (n && n !== stop) {
      if (stop && n.contains(stop) || n.contains(b)) { n = after(n, false); continue }
      out.push({ n, from: 0, to: size(n) })
      n = after(n, true)
    }
    if (b._data !== undefined && b !== a) out.push({ n: b, from: 0, to: j })
    return out
  }
  _take(remove: boolean): DocumentFragment {
    const f = this._doc.createDocumentFragment()
    for (const { n, from, to } of this._parts() as any[]) {
      const whole = from === 0 && to === size(n)
      if (n._data === undefined || (whole && n !== this._start[0] && n !== this._end[0])) f.appendChild(remove ? n : n.cloneNode(true))
      else { const c = n.cloneNode(); c.data = n._data.slice(from, to); f.appendChild(c); if (remove) n.replaceData(from, to - from, '') }
    }
    if (remove) this.collapse(true)
    return f
  }
  deleteContents() { this._take(true) }
  extractContents() { return this._take(true) }
  cloneContents() { return this._take(false) }
  insertNode(node: Node) {
    const [n, i] = this._start as [any, number]
    if (n._data !== undefined) n._parent.insertBefore(node, n.nodeType === 3 ? n.splitText(i) : n)
    else n.insertBefore(node, child(n, i))
  }
  surroundContents(el: Node) { const f = this.extractContents(); el._clear(); this.insertNode(el); el.appendChild(f); this.selectNode(el) }
  createContextualFragment(html: string) { return this._doc._parse(html, null) }
  toString() {
    let s = ''
    for (const { n, from, to } of this._parts() as any[]) s += n._data !== undefined ? n.nodeType === 3 ? n._data.slice(from, to) : '' : n.textContent
    return s
  }
  /** The union of the boxes of the elements and texts in it. A part of a text counts as the whole. */
  getClientRects(): DOMRect[] {
    const layout = this._doc._layout
    return this._parts().map(({ n }) => { const r = layout?.rect(n as any); return r ? new DOMRect(...r) : null }).filter(r => r !== null)
  }
  getBoundingClientRect(): DOMRect {
    const all = this.getClientRects()
    if (!all.length) return new DOMRect()
    const x = Math.min(...all.map(r => r.left)), y = Math.min(...all.map(r => r.top))
    return new DOMRect(x, y, Math.max(...all.map(r => r.right)) - x, Math.max(...all.map(r => r.bottom)) - y)
  }
}

/** The first text the core shows from a point on, or the last one before it. */
export function shownText([n, i]: Point, before: boolean): [any, number] | null {
  if ((n as any)._data !== undefined) return (n as any)._o ? [n, i] : null
  const stop = child(n, i) ?? after(n, true)
  if (!before) { for (let t: any = stop; t; t = after(t, false)) if (t.nodeType === 3 && t._o) return [t, 0]; return null }
  let last: any = null
  for (let t: any = n.getRootNode(); t && t !== stop; t = after(t, false)) if (t.nodeType === 3 && t._o) last = t
  return last && [last, last._data.length]
}

export class Selection {
  _doc: Document
  _range: Range | null = null
  /** The focus lies before the anchor */
  _back = false
  _told = false
  constructor(doc: Document) { this._doc = doc }
  /** user: the core knows already */
  _set(r: Range | null, back = false, user = false) {
    this._range = r; this._back = back
    if (!user) this._doc._picked?.()
    if (this._told) return
    this._told = true
    queueMicrotask(() => { this._told = false; dispatch(this._doc, new Event('selectionchange', { isTrusted: true })) })
  }
  _points(): [Point, Point] | null { const r = this._range; return r && (this._back ? [r._end, r._start] : [r._start, r._end]) }
  get rangeCount() { return this._range ? 1 : 0 }
  get isCollapsed() { return this._range?.collapsed ?? true }
  get type() { return !this._range ? 'None' : this._range.collapsed ? 'Caret' : 'Range' }
  get direction() { return !this._range || this._range.collapsed ? 'none' : this._back ? 'backward' : 'forward' }
  get anchorNode() { return this._points()?.[0][0] ?? null }
  get anchorOffset() { return this._points()?.[0][1] ?? 0 }
  get focusNode() { return this._points()?.[1][0] ?? null }
  get focusOffset() { return this._points()?.[1][1] ?? 0 }
  getRangeAt(_i: number) { if (!this._range) throw new DOMException('0 is not a valid index.', 'IndexSizeError'); return this._range }
  addRange(r: Range) { if (!this._range) this._set(r) }
  removeRange(r: Range) { if (this._range === r) this._set(null) }
  removeAllRanges() { if (this._range) this._set(null) }
  empty() { this.removeAllRanges() }
  collapse(n: Node | null, i = 0) { if (n) this.setBaseAndExtent(n, i, n, i); else this.removeAllRanges() }
  setPosition(n: Node | null, i = 0) { this.collapse(n, i) }
  collapseToStart() { const p = this._range?._start; if (p) this.collapse(...p) }
  collapseToEnd() { const p = this._range?._end; if (p) this.collapse(...p) }
  setBaseAndExtent(a: Node, i: number, b: Node, j: number, user = false) {
    const r = this._doc.createRange(), back = compare([a, i], [b, j]) > 0
    r._start = back ? [b, j] : [a, i]; r._end = back ? [a, i] : [b, j]
    this._set(r, back, user)
  }
  selectAllChildren(n: Node) { const r = this._doc.createRange(); r.selectNodeContents(n); this._set(r) }
  extend(n: Node, i = 0) { const p = this._points(); if (!p) throw new DOMException('There is no selection to extend.', 'InvalidStateError'); this.setBaseAndExtent(...p[0], n, i) }
  containsNode(n: Node) { return this._range?.intersectsNode(n) ?? false }
  deleteFromDocument() { this._range?.deleteContents() }
  toString() { return this._range?.toString() ?? '' }
}

export const NodeFilter = { FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_TEXT: 4, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_FRAGMENT: 1024 }
/** Also serves as NodeIterator, which starts before its root. */
export class TreeWalker {
  root: Node; currentNode: Node; whatToShow: number; filter: any
  _fresh: boolean
  constructor(root: Node, what: number, filter: any, iterator = false) { this.root = root; this.currentNode = root; this.whatToShow = what; this.filter = filter; this._fresh = iterator }
  _test(n: Node): number {
    if (!(this.whatToShow >>> (n.nodeType - 1) & 1)) return 3
    const f = this.filter
    return !f ? 1 : typeof f === 'function' ? f(n) : f.acceptNode(n)
  }
  nextNode(): Node | null {
    if (this._fresh) { this._fresh = false; if (this._test(this.root) === 1) return this.root }
    let n: Node | null = this.currentNode, enter = true
    for (;;) {
      if (enter && n._first) n = n._first
      else { while (n && n !== this.root && !n._next) n = n._parent; if (!n || n === this.root) return null; n = n._next! }
      const t = this._test(n)
      if (t === 1) return this.currentNode = n
      enter = t !== 2
    }
  }
  previousNode(): Node | null {
    let n: Node | null = this.currentNode
    while (n && n !== this.root) {
      if (n._prev) { n = n._prev; while (n._last && this._test(n) !== 2) n = n._last }
      else n = n._parent
      if (n && this._test(n) === 1) return this.currentNode = n
    }
    return null
  }
  parentNode(): Node | null { for (let n = this.currentNode; n !== this.root && n._parent;) { n = n._parent; if (this._test(n) === 1) return this.currentNode = n } return null }
  /** Looks through the children of skipped nodes too. */
  _child(first: boolean): Node | null {
    const look = (n: Node | null): Node | null => { for (; n; n = first ? n._next : n._prev) { const t = this._test(n); if (t === 1) return n; if (t === 3) { const hit = look(first ? n._first : n._last); if (hit) return hit } } return null }
    const hit = look(first ? this.currentNode._first : this.currentNode._last)
    if (hit) this.currentNode = hit
    return hit
  }
  firstChild() { return this._child(true) }
  lastChild() { return this._child(false) }
  nextSibling() { for (let n = this.currentNode._next; n && this.currentNode !== this.root; n = n._next) if (this._test(n) === 1) return this.currentNode = n; return null }
  previousSibling() { for (let n = this.currentNode._prev; n && this.currentNode !== this.root; n = n._prev) if (this._test(n) === 1) return this.currentNode = n; return null }
  detach() {}
}
