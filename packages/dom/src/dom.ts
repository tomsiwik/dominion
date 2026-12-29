/**
 * The DOM: linked nodes with attributes, events and shadow trees. No framework in it, and no drawing:
 * writes to nodes on screen are recorded in `document._dirty*`, and render.ts turns them into protocol ops.
 */
import { Clock, animate, getAnimations } from './animate.ts'
import { DOMRect } from './geometry.ts'
import { attributeChanged, customElements, definitionOf, making, react, upgrade, upgradeTree } from './custom.ts'
import { parseInto, serialize } from './html.ts'
import { matches, select } from './select.ts'
import { Range, Selection, TreeWalker } from './range.ts'
import { Event, EventTarget, FocusEvent, PointerEvent, dispatch, eventClasses, reportError } from './events.ts'
import type { Computed } from '@dominion/css/next'

/** Bits in Element._f */
export const STYLE = 1, KIDS = 2, LOWER = 4, DEEP = 8
/** Bits in Element._ev, in the order of EVENTS */
export const CLICK = 1, INPUT = 2, KEY = 4, FOCUS = 8, BLUR = 16
const LISTEN: Record<string, number> = {
  click: CLICK, mousedown: CLICK, mouseup: CLICK, pointerdown: CLICK, pointerup: CLICK, dblclick: CLICK,
  input: INPUT, change: INPUT, keydown: KEY, keyup: KEY, keypress: KEY,
  focus: FOCUS, focusin: FOCUS, blur: BLUR, focusout: BLUR,
}
/** These draw from their descendants' attributes, so a change below them redraws them. */
const OPAQUE = new Set(['svg', 'select', 'textarea'])
export const HTML = 'http://www.w3.org/1999/xhtml', SVG = 'http://www.w3.org/2000/svg', MATH = 'http://www.w3.org/1998/Math/MathML'

/** `new Text('x')` and `new MyElement()` belong to the document made last, which is the only one in an app. */
let latest: Document

/** What querySelectorAll, childNodes and children return. A copy: unlike a browser's it does not follow later changes. */
export class NodeList<T = any> extends Array<T> {
  static get [Symbol.species]() { return Array }
  item(i: number) { return this[i] ?? null }
  namedItem(name: string) { return this.find((el: any) => el.id === name || el.getAttribute('name') === name) ?? null }
}
export const listOf = <T>(items: Iterable<T>): NodeList<T> => { const l = new NodeList<T>(); for (const i of items) l.push(i); return l }

export class Node extends EventTarget {
  static ELEMENT_NODE = 1; static TEXT_NODE = 3; static COMMENT_NODE = 8; static DOCUMENT_NODE = 9; static DOCUMENT_FRAGMENT_NODE = 11
  static DOCUMENT_POSITION_DISCONNECTED = 1; static DOCUMENT_POSITION_PRECEDING = 2; static DOCUMENT_POSITION_FOLLOWING = 4
  static DOCUMENT_POSITION_CONTAINS = 8; static DOCUMENT_POSITION_CONTAINED_BY = 16
  ownerDocument: Document
  _parent: Node | null = null
  _first: Node | null = null; _last: Node | null = null
  _next: Node | null = null; _prev: Node | null = null
  /** It or something in it wants to know when it enters or leaves the document: custom elements, style, script */
  _hot = false
  /** React's fiber and current props */
  _fiber: any = null; _props: any = null
  constructor(doc: Document) { super(); this.ownerDocument = doc }
  // Svelte takes these getters off the prototype.
  get parentNode() { return this._parent }
  get firstChild() { return this._first }
  get lastChild() { return this._last }
  get nextSibling() { return this._next }
  get previousSibling() { return this._prev }
  get nodeType() { return 0 }
  get nodeName() { return '' }
  get nodeValue(): string | null { return null }
  set nodeValue(_v: string | null) {}
  get parentElement(): Element | null { return this._parent instanceof Element ? this._parent : null }
  get childNodes(): NodeList<Node> { const out = new NodeList<Node>(); for (let n = this._first; n; n = n._next) out.push(n); return out }
  get isConnected(): boolean { return this.getRootNode({ composed: true }).nodeType === 9 }
  get baseURI(): string { return this.ownerDocument.defaultView?.location?.href ?? 'https://dominion.invalid/' }
  get textContent(): string | null { let s = ''; for (let n = this._first; n; n = n._next) if (n.nodeType !== 8) s += n.textContent; return s }
  set textContent(v: string | null) {
    const only = this._first
    v = v == null ? '' : String(v)
    if (v !== '' && only && only === this._last && only instanceof Text) { only.data = v; return }
    this._clear()
    if (v !== '') this.appendChild(this.ownerDocument.createTextNode(v))
  }
  _eventParent(): any { return this._parent }
  _changed() {}
  _clear() { while (this._last) this.removeChild(this._last) }
  getRootNode(options?: { composed?: boolean }): Node {
    let n: Node = this
    for (;;) {
      while (n._parent) n = n._parent
      if (!options?.composed || !(n instanceof ShadowRoot)) return n
      n = n.host
    }
  }
  hasChildNodes() { return this._first !== null }
  contains(other: Node | null): boolean { for (let n = other; n; n = n._parent) if (n === this) return true; return false }
  appendChild<T extends Node>(node: T): T { return this.insertBefore(node, null) }
  insertBefore<T extends Node>(node: T, before: Node | null): T {
    if (node.nodeType === 11) { for (let n = node._first; n; n = node._first) this.insertBefore(n, before); return node }
    if (before) { if (before._parent !== this) throw new DOMException('The node before which the new node is to be inserted is not a child of this node.', 'NotFoundError') }
    if (node._first && node.contains(this)) throw new DOMException('The new child element contains the parent.', 'HierarchyRequestError')
    if (before === (node as Node)) before = node._next
    const moved = node._parent, doc = this.ownerDocument
    const was = node._hot && moved !== null && node.isConnected
    if (moved) moved._unlink(node)
    if (node.ownerDocument !== doc) adopt(node, doc)
    const prev = before ? before._prev : this._last
    node._parent = this; node._prev = prev; node._next = before
    if (prev) prev._next = node; else this._first = node
    if (before) before._prev = node; else this._last = node
    if (moved !== this && node instanceof Element && node._c) node._f |= DEEP
    this._changed()
    if (doc._watch) doc._watch({ type: 'childList', target: this, addedNodes: listOf([node]), removedNodes: new NodeList(), previousSibling: prev, nextSibling: before })
    if (node._hot) { heat(this); if (was) disconnected(node); if (this.isConnected) connected(node) }
    return node
  }
  removeChild<T extends Node>(node: T): T {
    if ((node._parent as Node | null) !== this) throw new DOMException('The node to be removed is not a child of this node.', 'NotFoundError')
    const doc = this.ownerDocument, was = node._hot && this.isConnected
    this._unlink(node)
    node._parent = null
    if (doc._active !== null && node.contains(doc._active)) doc._active = null
    if (was) disconnected(node)
    return node
  }
  _unlink(node: Node) {
    const p = node._prev, n = node._next
    if (p) p._next = n; else this._first = n
    if (n) n._prev = p; else this._last = p
    node._prev = node._next = null
    const doc = this.ownerDocument
    if (node instanceof Element ? node._c : node instanceof Text && node._o) doc._removed.push(node as Element | Text)
    this._changed()
    if (doc._watch) doc._watch({ type: 'childList', target: this, addedNodes: new NodeList(), removedNodes: listOf([node]), previousSibling: p, nextSibling: n })
  }
  replaceChild<T extends Node>(node: Node, old: T): T { if (node !== old) { this.insertBefore(node, old); this.removeChild(old) } return old }
  remove() { this._parent?.removeChild(this) }
  before(...nodes: (Node | string)[]) { for (const n of nodes) this._parent?.insertBefore(this._node(n), this) }
  after(...nodes: (Node | string)[]) { let next = this._next; while (next && nodes.includes(next)) next = next._next; for (const n of nodes) this._parent?.insertBefore(this._node(n), next) }
  replaceWith(...nodes: (Node | string)[]) { const p = this._parent; if (!p) return; const next = this._next; this.remove(); for (const n of nodes) p.insertBefore(this._node(n), next) }
  append(...nodes: (Node | string)[]) { for (const n of nodes) this.appendChild(this._node(n)) }
  prepend(...nodes: (Node | string)[]) { const first = this._first; for (const n of nodes) this.insertBefore(this._node(n), first) }
  replaceChildren(...nodes: (Node | string)[]) { this._clear(); this.append(...nodes) }
  _node(n: Node | string): Node { return n instanceof Node ? n : this.ownerDocument.createTextNode(String(n)) }
  normalize() {
    for (let n = this._first; n;) {
      const next: Node | null = n._next
      if (n instanceof Text) {
        if (n._data === '') this.removeChild(n)
        else if (next instanceof Text) { n.data += next._data; this.removeChild(next); continue }
      } else n.normalize()
      n = next
    }
  }
  cloneNode(deep = false): Node {
    const copy = this._copy()
    if (deep) for (let n = this._first; n; n = n._next) link(copy, n.cloneNode(true))
    return copy
  }
  _copy(): Node { throw new DOMException('This node cannot be cloned.', 'NotSupportedError') }
  isSameNode(o: Node | null) { return o === this }
  isEqualNode(o: Node | null) { return !!o && o.nodeType === this.nodeType && serialize(o, true) === serialize(this, true) }
  lookupNamespaceURI() { return HTML }
  compareDocumentPosition(other: Node): number {
    if (other === this) return 0
    const up = (n: Node | null) => { const p: Node[] = []; for (; n; n = n._parent) p.unshift(n); return p }
    const a = up(this), b = up(other)
    if (a[0] !== b[0]) return 1 | 32 | 2
    let i = 0
    while (a[i] && a[i] === b[i]) i++
    if (!a[i]) return 16 | 4
    if (!b[i]) return 8 | 2
    for (let n: Node | null = a[i]; n; n = n._next) if (n === b[i]) return 4
    return 2
  }
}
for (const k of ['ELEMENT_NODE', 'TEXT_NODE', 'COMMENT_NODE', 'DOCUMENT_NODE', 'DOCUMENT_FRAGMENT_NODE', 'DOCUMENT_POSITION_PRECEDING', 'DOCUMENT_POSITION_FOLLOWING', 'DOCUMENT_POSITION_CONTAINS', 'DOCUMENT_POSITION_CONTAINED_BY', 'DOCUMENT_POSITION_DISCONNECTED'] as const)
  Object.defineProperty(Node.prototype, k, { value: Node[k] })

/** Appends to a tree nobody has seen yet: no marks, no records, no callbacks. */
export function link(parent: Node, node: Node) {
  const prev = parent._last
  node._parent = parent; node._prev = prev
  if (prev) prev._next = node; else parent._first = node
  parent._last = node
  if (node._hot) heat(parent)
}
function heat(n: Node | null) { for (; n && !n._hot; n = n._parent ?? (n instanceof ShadowRoot ? n.host : null)) n._hot = true }
function connected(n: Node) {
  if (n instanceof Element) {
    if (n._def === null) upgrade(n)
    n._enter()
    if (n._def) react(n, 'connectedCallback')
    if (n._shadow?._hot) connected(n._shadow)
  }
  for (let c = n._first; c;) { const next: Node | null = c._next; if (c._hot && c._parent === n) connected(c); c = next }
}
function disconnected(n: Node) {
  if (n instanceof Element) {
    n._leave()
    if (n._def) react(n, 'disconnectedCallback')
    if (n._shadow?._hot) disconnected(n._shadow)
  }
  for (let c = n._first; c;) { const next: Node | null = c._next; if (c._hot) disconnected(c); c = next }
}
function adopt(n: Node, doc: Document) {
  n.ownerDocument = doc
  for (let c = n._first; c; c = c._next) adopt(c, doc)
}

export class CharacterData extends Node {
  _data: string
  constructor(doc: Document, data: string) { super(doc); this._data = data }
  get data() { return this._data }
  set data(v: string) {
    v = v === null ? '' : String(v)
    const old = this._data
    if (v !== old) {
      this._data = v
      const p = this._parent
      if (p instanceof Element) p._textChanged(this)
      else if (p instanceof ShadowRoot) markText(this)
    }
    if (this.ownerDocument._watch) this.ownerDocument._watch({ type: 'characterData', target: this, oldValue: old })
  }
  get nodeValue() { return this._data }
  set nodeValue(v: string | null) { this.data = v ?? '' }
  get textContent() { return this._data }
  set textContent(v: string | null) { this.data = v ?? '' }
  get length() { return this._data.length }
  substringData(at: number, n: number) { return this._data.slice(at, at + n) }
  appendData(s: string) { this.data += s }
  insertData(at: number, s: string) { this.replaceData(at, 0, s) }
  deleteData(at: number, n: number) { this.replaceData(at, n, '') }
  replaceData(at: number, n: number, s: string) { this.data = this._data.slice(0, at) + s + this._data.slice(at + n) }
  get nextElementSibling() { return nextElement(this) }
  get previousElementSibling() { return previousElement(this) }
}
export class Text extends CharacterData {
  /** The protocol node that shows it, see render.ts */
  _o: any = null
  constructor(data: unknown = '', doc: Document = latest) { super(doc, String(data)) }
  get nodeType() { return 3 }
  get nodeName() { return '#text' }
  get wholeText() { return this._data }
  get assignedSlot() { return slotOf(this) }
  _eventParent() { return slotOf(this) ?? this._parent }
  splitText(at: number) {
    const rest = new Text(this._data.slice(at), this.ownerDocument)
    this.data = this._data.slice(0, at)
    this._parent?.insertBefore(rest, this._next)
    return rest
  }
  _copy() { return new Text(this._data, this.ownerDocument) }
}
export class Comment extends CharacterData {
  constructor(data: unknown = '', doc: Document = latest) { super(doc, String(data)) }
  get nodeType() { return 8 }
  get nodeName() { return '#comment' }
  _copy() { return new Comment(this._data, this.ownerDocument) }
}

/** What Document, DocumentFragment and Element share. */
class ParentNode extends Node {
  _children: NodeList<Element> | null = null
  get children(): NodeList<Element> {
    if (this._children) return this._children
    const out = new NodeList<Element>()
    for (let n = this._first; n; n = n._next) if (n instanceof Element) out.push(n)
    return this._children = out
  }
  _changed() { this._children = null }
  get childElementCount() { return this.children.length }
  get firstElementChild(): Element | null { return this.children[0] ?? null }
  get lastElementChild(): Element | null { return this.children.at(-1) ?? null }
  querySelector(s: string): any { return select(this, s, true)[0] ?? null }
  querySelectorAll(s: string): NodeList<any> { return listOf(select(this, s, false)) }
  getElementsByTagName(s: string) { return this.querySelectorAll(s) }
  getElementsByTagNameNS(_ns: string, s: string) { return this.querySelectorAll(s) }
  getElementsByClassName(s: string) { return this.querySelectorAll(s.trim().split(/\s+/).map(c => '.' + c).join('')) }
}
export class DocumentFragment extends ParentNode {
  constructor(doc: Document = latest) { super(doc) }
  get nodeType() { return 11 }
  get nodeName() { return '#document-fragment' }
  _copy(): Node { return new DocumentFragment(this.ownerDocument) }
  getElementById(id: string): Element | null { return byId(this._first, id) }
}
export class ShadowRoot extends DocumentFragment {
  host: Element
  mode: string
  delegatesFocus = false
  _sheets: any[] = []
  constructor(host: Element, mode: string) { super(host.ownerDocument); this.host = host; this.mode = mode }
  _eventParent() { return this.host }
  _changed() { super._changed(); markKids(this.host) }
  get innerHTML() { return serialize(this, false) }
  set innerHTML(html: string) { this._clear(); this.appendChild(this.ownerDocument._parse(html, null)) }
  get activeElement() { const a = this.ownerDocument._active; return a && this.contains(a) ? a : null }
  /** Scoped to this tree by render.ts */
  get adoptedStyleSheets() { return this._sheets }
  set adoptedStyleSheets(list: any[]) { this._sheets = [...list]; this.ownerDocument._sheetsChanged(this) }
  get styleSheets() { return listOf(this.querySelectorAll('style').map((s: any) => s.sheet).filter(Boolean)) }
  elementFromPoint(x: number, y: number) { return this.ownerDocument.elementFromPoint(x, y) }
  getSelection() { return this.ownerDocument.getSelection() }
}
function byId(n: Node | null, id: string): Element | null {
  for (; n; n = n._next) {
    if (n instanceof Element && n._attrs?.get('id') === id) return n
    const hit = n._first && byId(n._first, id)
    if (hit) return hit
  }
  return null
}
const nextElement = (n: Node): Element | null => { let m = n._next; while (m && !(m instanceof Element)) m = m._next; return m as Element | null }
const previousElement = (n: Node): Element | null => { let m = n._prev; while (m && !(m instanceof Element)) m = m._prev; return m as Element | null }
/** The slot of the shadow tree that shows this child of a host. */
function slotOf(n: Node): Element | null {
  const shadow = n._parent instanceof Element ? n._parent._shadow : null
  if (!shadow) return null
  const name = n instanceof Element ? n.getAttribute('slot') ?? '' : ''
  const find = (m: Node | null): Element | null => {
    for (; m; m = m._next) if (m instanceof Element) {
      if (m.localName === 'slot' && (m.getAttribute('name') ?? '') === name) return m
      const hit = find(m._first)
      if (hit) return hit
    }
    return null
  }
  return find(shadow._first)
}
/** The children an element shows: its shadow tree's, a slot's assigned nodes, or its own. */
export function shown(el: Element): Node[] {
  if (el._shadow) return el._shadow.childNodes
  if (el.localName === 'slot') { const list = (el as any).assignedNodes() as Node[]; if (list.length) return list }
  return el.childNodes
}
/** The parent in the tree that is drawn. Styles are inherited from it. */
export function shownParent(n: Node): Element | null {
  const p = n._parent
  if (p instanceof ShadowRoot) return p.host
  return p instanceof Element ? p._shadow ? slotOf(n) : p : null
}

const tokenCache = new Map<string, Set<string>>()
export function tokens(text: string): Set<string> {
  let set = tokenCache.get(text)
  if (!set) {
    if (tokenCache.size > 5000) tokenCache.clear()
    tokenCache.set(text, set = new Set(text.split(/\s+/).filter(Boolean)))
  }
  return set
}
export class ClassList {
  _el: Element
  constructor(el: Element) { this._el = el }
  get length() { return tokens(this._el.className).size }
  get value() { return this._el.className }
  item(i: number) { return [...this][i] ?? null }
  contains(name: string) { return tokens(this._el.className).has(name) }
  add(...names: string[]) { const s = new Set(tokens(this._el.className)); for (const n of names) s.add(n); this._set(s) }
  remove(...names: string[]) { const s = new Set(tokens(this._el.className)); for (const n of names) s.delete(n); this._set(s) }
  toggle(name: string, force?: boolean) { const on = force ?? !this.contains(name); if (on) this.add(name); else this.remove(name); return on }
  replace(a: string, b: string) { if (!this.contains(a)) return false; this.remove(a); this.add(b); return true }
  forEach(fn: (name: string) => void) { for (const n of this) fn(n) }
  [Symbol.iterator]() { return tokens(this._el.className)[Symbol.iterator]() }
  toString() { return this._el.className }
  _set(s: Set<string>) { const v = [...s].join(' '); if (v || this._el.hasAttribute('class')) this._el.className = v }
}

export const hyphen = (name: string) => name.startsWith('--') ? name : name.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).replace(/^ms-/, '-ms-')
const camel = (name: string) => name.startsWith('--') ? name : name.replace(/^-ms-/, 'ms-').replace(/-([a-z])/g, (_, c) => c.toUpperCase())
const styleHandler: ProxyHandler<any> = {
  get(el: Element, key) {
    const s = el._style
    switch (key) {
      case 'setProperty': return (k: string, v: any, important?: string) => el._setStyle(camel(k), v == null ? '' : v + (important ? ' !important' : ''))
      case 'removeProperty': return (k: string) => { const old = s?.[camel(k)] ?? ''; el._setStyle(camel(k), ''); return old }
      case 'getPropertyValue': return (k: string) => String(s?.[camel(k)] ?? '').replace(/ !important$/, '')
      case 'cssText': return styleText(s)
      case 'length': return s ? Object.keys(s).length : 0
    }
    return typeof key === 'string' ? s?.[key] ?? '' : undefined
  },
  set(el: Element, key, v) {
    if (key === 'cssText') el.setAttribute('style', v)
    else el._setStyle(String(key), v == null ? '' : v)
    return true
  },
  ownKeys: el => Object.keys(el._style ?? {}),
  getOwnPropertyDescriptor: (el, k) => el._style && k in el._style ? { value: el._style[k as string], enumerable: true, configurable: true, writable: true } : undefined,
}
function styleText(s: Record<string, any> | null) { let t = ''; for (const k in s) t += (t && ' ') + hyphen(k) + ': ' + s[k] + ';'; return t }


/** Attributes that never change how something is drawn by a rule in practice, and change often. */
const UNSTYLED = new Set(['value', 'title', 'alt', 'src', 'd', 'placeholder', 'href', 'for', 'name'])
const upper = new Map<string, string>()

export class Element extends ParentNode {
  localName: string
  namespaceURI: string
  _class = ''
  _attrs: Map<string, string> | null = null
  _style: Record<string, any> | null = null
  _styleProxy: any = null
  _list: ClassList | null = null
  _shadow: ShadowRoot | null = null
  /** Custom element definition. undefined: it can never have one. */
  _def: any
  /** Hover, active and focus, as bits that packages/css reads */
  _state = 0
  // Used by render.ts
  _c: Computed | null = null; _o: any = null; _id = 0
  _f = 0
  /** Its running Animations, and the CSS text they lay over its inline style right now. animate.ts */
  _anims: any[] | null = null; _over: Record<string, string> | null = null
  /** Protocol events its React props listen to */
  _ev = 0
  constructor(doc: Document, name: string, ns: string) {
    super(doc)
    this.localName = name; this.namespaceURI = ns
    this._def = undefined
    if (ns === HTML && name.includes('-')) { this._def = null; this._hot = true }
  }
  get nodeType() { return 1 }
  get tagName(): string {
    if (this.namespaceURI !== HTML) return this.localName
    let t = upper.get(this.localName)
    if (!t) upper.set(this.localName, t = this.localName.toUpperCase())
    return t
  }
  get nodeName() { return this.tagName }
  get prefix() { return null }
  _eventParent() { return slotOf(this) ?? this._parent }
  /** Called on elements with _hot when they get into the document and out of it. */
  _enter() {}
  _leave() {}

  get className() { return this._class }
  set className(v: string) { this.setAttribute('class', v) }
  get classList(): ClassList { return this._list ??= new ClassList(this) }
  set classList(v: any) { this.className = String(v) }
  get id() { return this._attrs?.get('id') ?? '' }
  set id(v: string) { this.setAttribute('id', v) }
  get slot() { return this.getAttribute('slot') ?? '' }
  set slot(v: string) { this.setAttribute('slot', v) }
  get assignedSlot() { return slotOf(this) }
  get tabIndex() { const v = this._attrs?.get('tabindex'); return v != null ? Number(v) : FOCUSABLE.test(this.localName) && (this.localName !== 'a' || this.hasAttribute('href')) ? 0 : -1 }
  set tabIndex(v: number) { this.setAttribute('tabindex', String(v)) }
  get dataset(): Record<string, string | undefined> {
    const attr = (k: string) => 'data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
    return new Proxy({}, {
      get: (_, k) => typeof k === 'string' ? this._attrs?.get(attr(k)) : undefined,
      set: (_, k, v) => { this.setAttribute(attr(String(k)), String(v)); return true },
      has: (_, k) => this.hasAttribute(attr(String(k))),
      deleteProperty: (_, k) => { this.removeAttribute(attr(String(k))); return true },
      ownKeys: () => this.getAttributeNames().filter(n => n.startsWith('data-')).map(n => camel(n.slice(5))),
      getOwnPropertyDescriptor: (_, k) => { const value = this._attrs?.get(attr(String(k))); return value === undefined ? undefined : { value, enumerable: true, configurable: true } },
    })
  }

  getAttribute(name: string): string | null {
    if (name === 'style') return this._style ? styleText(this._style) : null
    return this._attrs?.get(this.namespaceURI === HTML ? name.toLowerCase() : name) ?? null
  }
  setAttribute(name: string, value: any) {
    if (this.namespaceURI === HTML) name = name.toLowerCase()
    if (name === '' || /[\s/>=]/.test(name)) throw new DOMException(`'${name}' is not a valid attribute name.`, 'InvalidCharacterError')
    value = String(value)
    const old = this.getAttribute(name)
    if (name === 'style') {
      this._style = null
      for (const part of value.split(/;(?![^(]*\))/)) {
        const at = part.indexOf(':')
        if (at > 0) (this._style ??= {})[camel(part.slice(0, at).trim())] = part.slice(at + 1).trim()
      }
      markStyle(this)
    } else {
      this._attrs ??= new Map()
      this._attrs.set(name, value)
      if (name === 'class') this._class = value
    }
    if (old !== value || this._def || this.ownerDocument._watch) this._attrChanged(name, old, value)
  }
  removeAttribute(name: string) {
    if (this.namespaceURI === HTML) name = name.toLowerCase()
    const old = this.getAttribute(name)
    if (name === 'style') { if (!this._style) return; this._style = null; markStyle(this) }
    else {
      if (!this._attrs?.delete(name)) return
      if (name === 'class') this._class = ''
    }
    this._attrChanged(name, old, null)
  }
  _attrChanged(name: string, old: string | null, value: string | null) {
    if (old !== value) {
      if (name === 'class') markStyle(this)
      else if (UNSTYLED.has(name)) markLower(this)
      else if (name !== 'style') { markStyle(this); markLower(this); if (name === 'cellpadding') this.querySelectorAll('td,th').forEach(markStyle) }
      if (name === 'slot' && this._parent instanceof Element) markSlots(this._parent)
      if (name.charCodeAt(0) === 111 && name.charCodeAt(1) === 110) this._handler(name, value)
    }
    if (this._def) attributeChanged(this, name, old, value)
    if (this.ownerDocument._watch) this.ownerDocument._watch({ type: 'attributes', target: this, attributeName: name, oldValue: old })
  }
  /** onclick="..." in markup */
  _handler(name: string, code: string | null) {
    let fn: Function | null = null
    ;(this as any)[name] = code === null ? null : function (this: any, event: Event) { return (fn ??= new Function('event', code)).call(this, event) }
  }
  hasAttribute(name: string) { return name === 'style' ? !!this._style : !!this._attrs?.has(this.namespaceURI === HTML ? name.toLowerCase() : name) }
  hasAttributes() { return this.getAttributeNames().length > 0 }
  toggleAttribute(name: string, force?: boolean) { const on = force ?? !this.hasAttribute(name); if (!on) this.removeAttribute(name); else if (!this.hasAttribute(name)) this.setAttribute(name, ''); return on }
  getAttributeNames(): string[] { return [...(this._attrs?.keys() ?? []), ...(this._style ? ['style'] : [])] }
  getAttributeNS(_ns: string | null, name: string) { return this.getAttribute(name) ?? this.getAttribute('xlink:' + name) }
  setAttributeNS(_ns: string | null, name: string, v: any) { this.setAttribute(name, v) }
  removeAttributeNS(_ns: string | null, name: string) { this.removeAttribute(this.hasAttribute(name) ? name : 'xlink:' + name) }
  hasAttributeNS(_ns: string | null, name: string) { return this.hasAttribute(name) }
  getAttributeNode(name: string) { return this.hasAttribute(name) ? new Attr(this, name) : null }
  setAttributeNode(a: Attr) { this.setAttribute(a.name, a.value) }
  get attributes() {
    const list: any = this.getAttributeNames().map(name => new Attr(this, name))
    list.getNamedItem = (name: string) => this.getAttributeNode(name)
    list.removeNamedItem = (name: string) => this.removeAttribute(name)
    list.setNamedItem = (a: Attr) => this.setAttribute(a.name, a.value)
    list.item = (i: number) => list[i] ?? null
    return list as Attr[] & { getNamedItem(name: string): Attr | null }
  }

  /** Inside a flush the CSS resolver gets the plain object, elsewhere app code gets one that records writes. */
  get style(): any {
    if (this.ownerDocument._flushing) return this._style ?? undefined
    return this._styleProxy ??= new Proxy(this as any, styleHandler)
  }
  set style(v: any) { this.setAttribute('style', v) }
  _setStyle(key: string, v: any) {
    const watched = this._def || this.ownerDocument._watch, old = watched ? this.getAttribute('style') : null
    if (v === '') { if (!this._style || !(key in this._style)) return; delete this._style[key] }
    else { if (this._style?.[key] === v) return; (this._style ??= {})[key] = v }
    markStyle(this)
    if (watched) this._attrChanged('style', old, this.getAttribute('style'))
  }

  attachShadow(init: { mode?: string; delegatesFocus?: boolean } = {}) {
    if (this._shadow) throw new DOMException('Shadow root cannot be created on a host which already hosts a shadow tree.', 'NotSupportedError')
    const s = this._shadow = new ShadowRoot(this, init.mode ?? 'open')
    s.delegatesFocus = !!init.delegatesFocus
    markKids(this)
    return s
  }
  get shadowRoot() { return this._shadow?.mode === 'open' ? this._shadow : null }

  get nextElementSibling() { return nextElement(this) }
  get previousElementSibling() { return previousElement(this) }
  _changed() { this._children = null; if (this._shadow) markSlots(this); markKids(this) }
  _textChanged(_n: CharacterData) { markText(_n) }
  _listen(_type: string) { markLower(this) }
  _copy(): Node {
    const el = create(this.ownerDocument, this.namespaceURI, this.localName)
    if (this._attrs) { el._attrs = new Map(this._attrs); el._class = this._class; for (const [k, v] of this._attrs) if (k.startsWith('on')) el._handler(k, v) }
    if (this._style) el._style = { ...this._style }
    return el
  }

  get innerHTML() { return serialize(this, false) }
  set innerHTML(html: string) { this._clear(); if (html != null && html !== '') this.appendChild(this.ownerDocument._parse(html, this)) }
  get outerHTML() { return serialize(this, true) }
  set outerHTML(html: string) { const f = this.ownerDocument._parse(html, this.parentElement); this.replaceWith(f) }
  insertAdjacentElement(where: string, el: Node) {
    if (where === 'beforebegin') this.before(el); else if (where === 'afterbegin') this.prepend(el)
    else if (where === 'beforeend') this.append(el); else this.after(el)
    return el
  }
  insertAdjacentHTML(where: string, html: string) { this.insertAdjacentElement(where, this.ownerDocument._parse(html, this)) }
  insertAdjacentText(where: string, text: string) { this.insertAdjacentElement(where, this.ownerDocument.createTextNode(text)) }

  matches(s: string) { return matches(this, s) }
  webkitMatchesSelector(s: string) { return matches(this, s) }
  closest(s: string): any { for (let n: Element | null = this; n; n = n.parentElement) if (matches(n, s)) return n; return null }

  focus(_opts?: unknown) {
    const doc = this.ownerDocument, old = doc._active
    if (old === this || (this as any).disabled || !this.isConnected) return
    if (this.tabIndex < 0 && !this.hasAttribute('tabindex')) { if (this._shadow?.delegatesFocus) this._shadow.querySelector('a[href],button,input,select,textarea,[tabindex]')?.focus(); return }
    old?.blur(this)
    doc._active = this
    doc._focusChanged?.(this)
    dispatch(this, new FocusEvent('focus', { composed: true, relatedTarget: old, isTrusted: true }))
    dispatch(this, new FocusEvent('focusin', { bubbles: true, composed: true, relatedTarget: old, isTrusted: true }))
  }
  blur(to?: Element) {
    const doc = this.ownerDocument
    if (doc._active !== this) return
    doc._active = null
    if (!to) doc._focusChanged?.(null)
    this._commitChange()
    dispatch(this, new FocusEvent('blur', { composed: true, relatedTarget: to ?? null, isTrusted: true }))
    dispatch(this, new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: to ?? null, isTrusted: true }))
  }
  /** Text fields fire change here when they lose focus. */
  _commitChange() {}
  click() { if (!(this as any).disabled) this.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, detail: 1 })) }
  /** Default actions of a click run here, so `el.click()`, a dispatched event and real input act the same. */
  dispatchEvent(ev: any): boolean {
    if (ev.type !== 'click') return dispatch(this, ev)
    if ((this as any).disabled) return true
    const target = this.closest('a[href],area[href],button,input,label,summary,select')
    if (!target) return dispatch(this, ev)
    const undo = target._toggle?.() ?? null
    const ok = dispatch(this, ev)
    if (!ok) undo?.()
    else target._activate(ev, undo !== null)
    return ok
  }
  _activate(_ev: any, _toggled: boolean) {}

  // ---- Geometry. render.ts answers through document._layout. ----

  /** Without a layout, html and body report the window and everything else an empty box. */
  getBoundingClientRect(): DOMRect {
    const r = this.ownerDocument._layout?.rect(this)
    if (r) return new DOMRect(...r)
    const w: any = this.localName === 'html' || this.localName === 'body' ? this.ownerDocument.defaultView : null
    return new DOMRect(0, 0, w?.innerWidth ?? 0, w?.innerHeight ?? 0)
  }
  getClientRects() { const r = this.getBoundingClientRect(); return listOf(r.width || r.height ? [r] : []) }
  /** Left, top, scroll width, scroll height, client width, client height */
  _scroll(): number[] {
    const s = this.ownerDocument._layout?.scroll(this)
    if (s) return s
    const { width, height } = this.getBoundingClientRect()
    return [0, 0, width, height, width, height]
  }
  /** For ResizeObserver: content width and height, and the border box */
  _content(): [number, number, DOMRect] {
    const r = this.getBoundingClientRect(), c = this.ownerDocument._layout?.content?.(this)
    return [c?.[0] ?? r.width, c?.[1] ?? r.height, r]
  }
  get clientWidth() { return Math.round(this._scroll()[4]) }
  get clientHeight() { return Math.round(this._scroll()[5]) }
  get scrollWidth() { return Math.round(this._scroll()[2]) }
  get scrollHeight() { return Math.round(this._scroll()[3]) }
  get clientTop() { return 0 }
  get clientLeft() { return 0 }
  get scrollTop() { return this._scroll()[1] }
  set scrollTop(v: number) { this.scrollTo({ top: v }) }
  get scrollLeft() { return this._scroll()[0] }
  set scrollLeft(v: number) { this.scrollTo({ left: v }) }
  scrollTo(x?: any, y?: number) {
    const to = typeof x === 'object' && x ? x : { left: x, top: y }
    const layout = this.ownerDocument._layout
    if (layout) { const s = this._scroll(); layout.scrollTo(this, Number(to.left ?? s[0]), Number(to.top ?? s[1])) }
  }
  scroll(x?: any, y?: number) { this.scrollTo(x, y) }
  scrollBy(x?: any, y?: number) {
    const by = typeof x === 'object' && x ? x : { left: x, top: y }, s = this._scroll()
    this.scrollTo({ left: s[0] + (by.left ?? 0), top: s[1] + (by.top ?? 0) })
  }
  scrollIntoView(how?: any) {
    const at = how === false ? 'end' : how?.block ?? 'start'
    for (let p = this.parentElement; p; p = p.parentElement) {
      const s = p._scroll()
      if (s[3] <= s[5] && s[2] <= s[4]) continue
      const r = this.getBoundingClientRect(), b = p === this.ownerDocument.documentElement ? new DOMRect(0, 0, s[4], s[5]) : p.getBoundingClientRect()
      const above = r.top - b.top, below = r.bottom - b.bottom
      const by = at === 'start' ? above : at === 'end' ? below : at === 'center' ? (above + below) / 2 : above < 0 ? above : below > 0 ? below : 0
      if (by) p.scrollBy(0, by)
    }
  }
  setPointerCapture(id: number) { this.ownerDocument._capture = { el: this, id } }
  releasePointerCapture(_id: number) { if (this.hasPointerCapture(_id)) this.ownerDocument._capture = null }
  hasPointerCapture(_id: number) { return this.ownerDocument._capture?.el === this }
  animate(frames: any, options?: any) { return animate(this, frames, options) }
  getAnimations(o?: { subtree?: boolean }) { return getAnimations(this, !!o?.subtree) }
  requestFullscreen() { return Promise.reject(new TypeError('Fullscreen is not available.')) }
  checkVisibility() { return this.isConnected && (!this._c || this._c.display !== 'none') }
}
export class Attr {
  ownerElement: Element
  name: string
  constructor(el: Element, name: string) { this.ownerElement = el; this.name = name }
  get localName() { return this.name.replace(/^.*:/, '') }
  get nodeName() { return this.name }
  get namespaceURI() { return null }
  get value(): string { return this.ownerElement.getAttribute(this.name) ?? '' }
  set value(v: string) { this.ownerElement.setAttribute(this.name, v) }
  get nodeValue() { return this.value }
}
const FOCUSABLE = /^(a|button|input|select|textarea|summary)$/

/** Defines properties that mirror an attribute. */
export function reflect(proto: any, text = '', bool = '', num = '') {
  const def = (name: string, get: (el: Element, attr: string) => unknown, set: (el: Element, attr: string, v: any) => void) => {
    const attr = name === 'htmlFor' ? 'for' : name.toLowerCase()
    Object.defineProperty(proto, name, { configurable: true, enumerable: true, get(this: Element) { return get(this, attr) }, set(this: Element, v) { set(this, attr, v) } })
  }
  const names = (s: string) => s.split(' ').filter(Boolean)
  for (const n of names(text)) def(n, (el, a) => el.getAttribute(a) ?? '', (el, a, v) => el.setAttribute(a, v))
  for (const n of names(bool)) def(n, (el, a) => el._attrs?.has(a) ?? false, (el, a, v) => { el.toggleAttribute(a, !!v) })
  for (const n of names(num)) def(n, (el, a) => parseInt(el.getAttribute(a) ?? '') || 0, (el, a, v) => el.setAttribute(a, String(Math.trunc(Number(v)) || 0)))
}

export interface HTMLElement { title: string; lang: string; dir: string; hidden: boolean; inert: boolean; autofocus: boolean }
export class HTMLElement extends Element {
  /** Without arguments it is a custom element's constructor: for an element being upgraded, or for `new MyElement()`. */
  constructor(doc?: Document, name?: string, ns?: string) {
    if (doc !== undefined) { super(doc, name!, ns!); return }
    const def = definitionOf(new.target)
    if (!def) throw new TypeError('Illegal constructor')
    super(latest, def.tag, HTML)
    if (making.el) { const el = making.el; making.el = null; return el as this }
    this._def = def; this._hot = true
  }
  get draggable() { return this.getAttribute('draggable') === 'true' }
  set draggable(v: boolean) { this.setAttribute('draggable', String(v)) }
  get spellcheck() { return this.getAttribute('spellcheck') !== 'false' }
  set spellcheck(v: boolean) { this.setAttribute('spellcheck', String(v)) }
  get translate() { return this.getAttribute('translate') !== 'no' }
  get contentEditable() { return this.getAttribute('contenteditable') ?? 'inherit' }
  set contentEditable(v: string) { this.setAttribute('contenteditable', v) }
  get isContentEditable() { return false }
  get innerText() { return this.textContent ?? '' }
  set innerText(v: string) { this.textContent = v }
  get outerText() { return this.innerText }
  get offsetWidth() { return Math.round(this._box()[2]) }
  get offsetHeight() { return Math.round(this._box()[3]) }
  get offsetLeft() { return Math.round(this._box()[0]) }
  get offsetTop() { return Math.round(this._box()[1]) }
  /** Left, top, width, height within offsetParent */
  _box(): number[] {
    const b = this.ownerDocument._layout?.box?.(this)
    if (b) return b
    const r = this.getBoundingClientRect(), p = this.offsetParent?.getBoundingClientRect()
    return [r.x - (p?.x ?? 0), r.y - (p?.y ?? 0), r.width, r.height]
  }
  get offsetParent(): Element | null {
    if (this.localName === 'body' || this.localName === 'html' || !this.isConnected) return null
    const layout = this.ownerDocument._layout
    let p = shownParent(this)
    while (p && p.localName !== 'body' && !layout?.positioned(p)) p = shownParent(p)
    return p
  }
  attachInternals() { return { setFormValue() {}, setValidity() {}, states: new Set(), shadowRoot: this._shadow, form: this.closest('form') } }
}
reflect(HTMLElement.prototype, 'title lang dir accessKey nonce inputMode enterKeyHint autocapitalize role', 'hidden inert autofocus')
export class SVGElement extends Element {
  get ownerSVGElement(): Element | null { return this._parent instanceof Element ? this._parent.closest('svg') : null }
  get viewportElement() { return this.ownerSVGElement }
}
for (const [cls, names] of [[Element, 'ariaLabel ariaHidden ariaExpanded ariaSelected ariaChecked ariaDisabled ariaCurrent ariaPressed ariaLive']] as const) for (const n of names.split(' ')) {
  const attr = 'aria-' + n.slice(4).toLowerCase()
  Object.defineProperty(cls.prototype, n, { configurable: true, get(this: Element) { return this.getAttribute(attr) }, set(this: Element, v) { if (v == null) this.removeAttribute(attr); else this.setAttribute(attr, v) } })
}

/** Classes by tag. elements.ts and forms.ts add theirs. */
export const TAGS: Record<string, new (doc: Document, name: string, ns: string) => Element> = {}
export const SVG_TAGS: typeof TAGS = {}
function create(doc: Document, ns: string, name: string): Element {
  if (ns === HTML) return new (TAGS[name] ?? HTMLElement)(doc, name, HTML)
  return new (ns === SVG ? SVG_TAGS[name] ?? SVGElement : Element)(doc, name, ns)
}

/** Answers questions about layout. Set by render.ts. */
export interface Layout {
  rect(el: Element): [number, number, number, number] | null
  box?(el: Element): [number, number, number, number] | null
  scroll(el: Element): number[] | null
  scrollTo(el: Element, left: number, top: number): void
  /** Content width and height, without padding */
  content?(el: Element): [number, number] | null
  hit?(x: number, y: number): Element | null
  clips(el: Element): boolean
  positioned(el: Element): boolean
}

export class Document extends ParentNode {
  defaultView: any = null
  _active: Element | null = null
  _capture: { el: Element; id: number } | null = null
  _flushing = false
  // Work for the next flush, see render.ts
  _dirtyStyle: Element[] = []; _dirtyKids: Element[] = []; _dirtyLower: Element[] = []; _dirtyText: Text[] = []
  _removed: (Element | Text)[] = []
  _titleChanged = false
  _rootChanged = false
  /** Set by render.ts. Called on every write that needs a flush. */
  _wake: (() => void) | null = null
  _layout: Layout | null = null
  _focusChanged: ((el: Element | null) => void) | null = null
  _sheetsChanged: (root: Document | ShadowRoot) => void = () => {}
  _metaChanged = () => {}
  /** Set by a framework that has to commit between two events of one user action. React does. */
  _settle: (() => void) | null = null
  /** Set by the runtime: follows a link. */
  _navigate: ((href: string, target: string | null) => void) | null = null
  /** Set while a MutationObserver is watching something. */
  _watch: ((record: any) => void) | null = null
  _sheets: any[] = []
  /** Dialogs opened with showModal, the last on top */
  _modals: Element[] = []
  /** Set by render.ts: runs observers after the next layout. */
  _frame: (() => void) | null = null
  _selected: ((el: any) => void) | null = null
  /** A script changed the selection of the page's text. */
  _picked: (() => void) | null = null
  /** Set by the runtime: a style element's CSS, null when it goes. Returns its CSSStyleSheet. */
  _sheet: ((el: Element, text: string | null) => any) | null = null
  /** Set by the runtime: the bytes at a URL. */
  _read: ((url: string) => Promise<ArrayBuffer>) | null = null
  /** Set by render.ts: an element's computed value of a property, and a call when what animates on it changed */
  _value: ((el: Element, prop: string) => string) | null = null
  _computed: ((el: Element, pseudo?: string | null) => any) | null = null
  /** Set by render.ts: hands an element's animations to the compositor, or takes them back */
  _compose: ((el: Element) => void) | null = null
  _moved: ((el: Element) => void) | null = null
  _ticker: Clock | null = null
  get _clock() { return this._ticker ??= new Clock(this) }
  _timeline: any = null
  get timeline() { const c = this._clock; return this._timeline ??= { get currentTime() { return c.live.size ? c.now : c.time() } } }
  getAnimations() { return getAnimations(this, true) }
  _selection: Selection
  readyState = 'complete'; visibilityState = 'visible'; hidden = false
  cookie = ''; referrer = ''; compatMode = 'CSS1Compat'; characterSet = 'UTF-8'; contentType = 'text/html'; designMode = 'off'; dir = ''
  currentScript = null; fullscreenElement = null; pointerLockElement = null; doctype = null
  implementation = { createHTMLDocument: () => { const keep = latest, doc = createDocument(); latest = keep; return doc }, hasFeature: () => true }
  constructor() { super(null as any); this.ownerDocument = this; this._selection = new Selection(this) }
  get nodeType() { return 9 }
  get nodeName() { return '#document' }
  _eventParent() { return this.defaultView }
  _changed() { super._changed(); this._rootChanged = true; this._wake?.() }
  _listen(_t: string) { const h = this.documentElement; if (h) markLower(h) }
  get documentElement(): Element { return this.children[0] ?? null as any }
  _section(name: string): Element { for (let n = this.documentElement?._first ?? null; n; n = n._next) if (n instanceof Element && n.localName === name) return n; return null as any }
  get head() { return this._section('head') }
  get body() { return this._section('body') }
  set body(el: Element) { const old = this.body; if (old) old.replaceWith(el); else this.documentElement.append(el) }
  get scrollingElement() { return this.documentElement }
  get activeElement(): Element {
    let a: Element | null = this._active
    for (let r = a?.getRootNode(); r instanceof ShadowRoot; r = a!.getRootNode()) a = r.host
    return a ?? this.body
  }
  get URL() { return this.baseURI }
  get documentURI() { return this.baseURI }
  get location() { return this.defaultView?.location }
  set location(v: any) { this.defaultView.location = v }
  get domain() { return this.location?.hostname ?? '' }
  get scripts() { return this.querySelectorAll('script') }
  get forms() { return this.querySelectorAll('form') }
  get images() { return this.querySelectorAll('img') }
  get links() { return this.querySelectorAll('a[href]') }
  get title() { return (this.querySelector('title')?.textContent ?? '').replace(/\s+/g, ' ').trim() }
  set title(v: string) {
    let el = this.querySelector('title')
    if (!el) this.head?.appendChild(el = this.createElement('title'))
    if (el) el.textContent = v
  }
  get textContent() { return null }
  set textContent(_v: string | null) {}
  get adoptedStyleSheets() { return this._sheets }
  set adoptedStyleSheets(list: any[]) { this._sheets = [...list]; this._sheetsChanged(this) }
  get styleSheets() { return listOf(this.querySelectorAll('style,link').map((s: any) => s.sheet).filter(Boolean)) }
  get fonts() { return { ready: Promise.resolve(), status: 'loaded', add() {}, delete() {}, check: () => true, load: () => Promise.resolve([]), addEventListener() {}, removeEventListener() {} } }
  hasFocus() { return true }
  createElement(name: string, options?: { is?: string }): any {
    name = String(name).toLowerCase()
    if (!/^[a-z][^\s/>]*$/.test(name)) throw new DOMException(`The tag name provided ('${name}') is not a valid name.`, 'InvalidCharacterError')
    const el = create(this, HTML, name)
    if (options?.is) { el.setAttribute('is', options.is); el._def = null; el._hot = true }
    if (el._def === null) upgrade(el)
    return el
  }
  createElementNS(ns: string | null, name: string): any { return ns === HTML || ns === null ? this.createElement(name) : create(this, ns, name) }
  createTextNode(data: any) { return new Text(data, this) }
  createComment(data: any) { return new Comment(data, this) }
  createDocumentFragment() { return new DocumentFragment(this) }
  createEvent(kind: string): any { return new (eventClasses[kind.replace(/s$/, '')] ?? Event)('') }
  createRange() { return new Range(this) }
  createTreeWalker(root: Node, what = 0xffffffff, filter: any = null) { return new TreeWalker(root, what, filter) }
  createNodeIterator(root: Node, what = 0xffffffff, filter: any = null) { return new TreeWalker(root, what, filter, true) }
  getSelection() { return this._selection }
  importNode<T extends Node>(n: T, deep = false): T { const copy = n.cloneNode(deep); adopt(copy, this); upgradeTree(copy); return copy as T }
  adoptNode<T extends Node>(n: T): T { n.remove(); adopt(n, this); return n }
  _parse(html: string, context: Element | null) { const f = new DocumentFragment(this); parseInto(f, String(html), context); return f }
  /** An element that is not upgraded, for the parser. */
  _plain(name: string): Element { return create(this, HTML, name) }
  getElementById(id: string): any { return byId(this._first, String(id)) }
  getElementsByName(name: string) { return this.querySelectorAll(`[name=${JSON.stringify(name)}]`) }
  _copy(): Node { return this.implementation.createHTMLDocument() }
  elementFromPoint(x: number, y: number): Element | null { return this._layout?.hit?.(x, y) ?? null }
  elementsFromPoint(x: number, y: number) { const out: Element[] = []; for (let e = this.elementFromPoint(x, y); e; e = e.parentElement) out.push(e); return out }
  execCommand() { return false }
  write(html: string) { this.body.insertAdjacentHTML('beforeend', html) }
}
/** `'onclick' in el` is how Preact tells a DOM event from its own. */
for (const n of ('click dblclick auxclick contextmenu mousedown mouseup mousemove mouseover mouseout mouseenter mouseleave wheel pointerdown pointerup pointermove pointerover pointerout pointerenter pointerleave pointercancel ' +
  'gotpointercapture lostpointercapture touchstart touchend touchmove touchcancel keydown keyup keypress input beforeinput change submit reset invalid select focus blur scroll scrollend load error abort toggle beforetoggle close cancel ' +
  'drag dragstart dragend dragenter dragleave dragover drop copy cut paste animationstart animationend animationiteration animationcancel transitionrun transitionstart transitionend transitioncancel ' +
  'play pause playing ended timeupdate volumechange loadeddata loadedmetadata canplay canplaythrough durationchange progress seeked seeking stalled suspend waiting resize').split(' '))
  for (const c of [HTMLElement, SVGElement, Document]) Object.defineProperty(c.prototype, 'on' + n, { value: null, writable: true, configurable: true, enumerable: true })

/** An element is live once render.ts has styled it. Nodes that are still being built cost nothing. */
export function markStyle(el: Element) {
  if (!el._c) { markOwner(el); return }
  if (el._f & STYLE) return
  el._f |= STYLE
  const doc = el.ownerDocument
  doc._dirtyStyle.push(el); doc._wake?.()
}
export function markKids(el: Element) {
  if (!el._c) { markOwner(el); return }
  if (el._f & KIDS) return
  el._f |= KIDS
  const doc = el.ownerDocument
  doc._dirtyKids.push(el); doc._wake?.()
}
export function markLower(el: Element) {
  if (!el._c) { markOwner(el); return }
  if (el._f & LOWER) return
  el._f |= LOWER
  const doc = el.ownerDocument
  doc._dirtyLower.push(el); doc._wake?.()
}
function markText(n: Node) {
  const p = n._parent
  if (p instanceof Element) markLower(p)
  else if (p instanceof ShadowRoot) markLower(p.host)
}
/** The children of a shadow host, or their slot names, changed. */
function markSlots(host: Element) {
  const shadow = host._shadow
  if (!shadow) return
  for (const slot of shadow.querySelectorAll('slot')) { markKids(slot); slot._assigned() }
}
/** For a node inside an svg or select, which render.ts does not style one by one, and for the title. */
function markOwner(el: Element) {
  if (el.localName === 'title') { const doc = el.ownerDocument; doc._titleChanged = true; doc._wake?.(); return }
  let p: Element | null = el._parent as Element | null
  while (p instanceof Element && !p._c) p = p._parent as Element | null
  if (p instanceof Element && OPAQUE.has(p.localName)) markLower(p)
}

/** A document with html, head and body. */
export function createDocument(): Document {
  const doc = latest = new Document()
  const html = doc.createElement('html')
  html.append(doc.createElement('head'), doc.createElement('body'))
  doc.appendChild(html)
  return doc
}
export const createRegistry = (doc: Document) => customElements(() => doc.documentElement)
export function isElement(n: any): n is Element { return n instanceof Element }
export { LISTEN as listenBits, reportError }
