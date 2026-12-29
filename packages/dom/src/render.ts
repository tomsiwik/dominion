/**
 * Turns the DOM into protocol ops: one node per element and per text node, with computed CSS. Layout, white space and lines are the core's.
 * It runs once per microtask and only for what changed.
 */
import { createStyler, type CompiledSheet, type Computed, type Styler } from '@dominion/css/next'
import { override, transformList } from '@dominion/css/motion'
import { CSSStyleSheet } from '@dominion/css/cssom'
import { matrix, resolved } from '@dominion/css/resolve'
import type { Kind, Style } from '@dominion/protocol'
import {
  CLICK, DEEP, INPUT, KIDS, LOWER, STYLE, Element, Text, hyphen, listenBits, markStyle, shown, shownParent, type Document, type Layout, type Node,
} from './dom.ts'
import { overlay, type Animation } from './animate.ts'
import { ClipboardEvent, EventTarget, InputEvent, dispatch } from './events.ts'
import { shownText } from './range.ts'
import { HTMLInputElement, HTMLSelectElement, userInput, type HTMLLabelElement } from './forms.ts'
import { Input } from './input.ts'
import { measure, measuring } from './observe.ts'
import { cased, shapesOf, viewBox, foreign } from './shapes.ts'

interface Out { id: number; kind: Kind; props: string; kids: number[]; extra: Map<string, Out> | null }
const NONE: number[] = [], FAST = /^(transform|translate|rotate|scale|opacity|background-color)$/
const FIELD = /^(checkbox|radio|submit|button|reset|image|hidden|range|color|file)$/

const ROLES: Record<string, string> = { button: 'button', summary: 'button', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', select: 'combobox', progress: 'progressbar' }
const INPUT_ROLES: Record<string, string> = { checkbox: 'checkbox', radio: 'radio', range: 'slider', submit: 'button', button: 'button', reset: 'button' }
/** The role an element has without a role attribute, where the node's kind doesn't say it. */
const roleOf = (el: Element) => el.localName === 'a' ? el.hasAttribute('href') ? 'link' : undefined : el instanceof HTMLInputElement ? INPUT_ROLES[el.type] : ROLES[el.localName]

const sheets: CompiledSheet[] = []
export const renderers: Renderer[] = []
/** Adds CSS compiled by @dominion/css/next/compile. Later sheets win, as in a page. */
export function addStyleSheet(sheet: CompiledSheet) {
  sheets.push(sheet)
  for (const r of renderers) { r.styler.addSheet(sheet); r.restyleAll() }
}
/** Starts drawing a document. Without a runtime on its window the DOM still works, and nothing is sent. */
export function attach(doc: Document) {
  const rt = doc.defaultView?.__dominion?.rt
  if (!rt || doc._wake) return
  renderers.push(new Renderer(doc, rt))
  EventTarget._wheelWanted = () => { for (const r of renderers) r.wake() }
}

export class Renderer {
  doc: Document; rt: any; styler: Styler; user: Input
  nodes = new Map<number, Element>()
  ops: string[] = []
  gone: number[] = []
  nextId = 1
  scheduled = false; all = true
  html: Element | null = null
  view: Out
  title: string | null = null
  /** Numbers for styles, and which of them the core has */
  numbers = new WeakMap<Style, number>(); nextStyle = 1
  fonts = new Map<string, [number, number]>()
  labelOf = new WeakMap<Element, HTMLLabelElement>()
  derived = new WeakMap<Style, Map<string, Style>>()
  /** Elements in the top layer, for the root's children */
  top: Element[] = []
  /** Answers about layout, until the next change */
  rects = new Map<number, number[] | null>(); scrolls = new Map<number, number[]>(); boxes = new Map<number, number[]>()
  asked = false
  quiet = false

  constructor(doc: Document, rt: any) {
    this.doc = doc; this.rt = rt; this.user = new Input(doc)
    const { width, height, dark } = rt.info
    this.styler = createStyler(sheets.slice(), { width, height, dark, hover: true } as any)
    this.view = this.put(null, 'view', '{}')
    this.ops.push(`["r",${this.view.id}]`)
    doc._wake = () => this.wake()
    doc._focusChanged = el => { this.user.focus(el); if (!this.quiet) { this.flush(); this.ops.push(`["focus",${el?._o?.id ?? 0}]`); this.wake() } }
    doc._selected = el => { if (el._o) { this.ops.push(`["sel",${el._o.id},${el.selectionStart},${el.selectionEnd}]`); this.wake() } }
    doc._value = (el, prop) => { this.flush(); return el._c ? resolved(el._c!, prop, this.used(el)) : '' }
    doc._moved = el => this.moved(el)
    doc._compose = el => this.compose(el)
    doc._layout = this.layout()
    doc._sheet = (el, text) => this.sheet(el, text)
    doc._sheetsChanged = (root: any) => { if (root === doc || root.host._c) { this.adopt(root); this.changed(root) } }
    doc._metaChanged = () => { this.metas = true; this.wake() }
    doc._computed = (el, pe) => this.computed(el, pe)
    const env = (e: object) => { if (this.styler.setEnv(e)) this.all = true; this.forget(); this.wake(); this.observe() }
    rt.on('window:resize', (d: any) => env({ width: d.width, height: d.height }))
    rt.on('theme', (d: any) => env({ dark: d.dark }))
    rt.on('select', (a?: [number, number], b?: [number, number]) => this.select(a, b))
    doc._picked = () => this.pick()
    rt.on('ui', (id: number, t: string, v: string | undefined, m: any) => this.input(id, t, v, m))
    this.wake()
  }
  /** A style or link element's sheet. Sheets of a tree come in its order, the document's after those of the build. */
  sheets = new Map<Element, { sheet: CSSStyleSheet; root: any; stop(): void }>()
  sheet(el: Element, text: string | null) {
    const was = this.sheets.get(el)
    if (was) { was.stop(); this.sheets.delete(el); this.styler.setSheet(el, null, 0, this.scope(was.root)); this.changed(was.root) }
    if (text === null) return null
    const sheet = new CSSStyleSheet({ media: el.getAttribute('media') ?? '' }), root = el.getRootNode()
    sheet.replaceSync(text); sheet.ownerNode = el; (sheet as any)._text = text
    this.sheets.set(el, { sheet, root, stop: sheet._listen(() => this.order(root)) })
    this.order(root)
    return sheet
  }
  scope(root: any) { return root === this.doc ? undefined : root }
  /** A tree's sheets changed: styles its elements again. */
  changed(root: any) { if (root === this.doc) this.restyleAll(); else if (root.host._c) { root.host._f |= DEEP; markStyle(root.host) } }
  order(root: any) {
    let i = 1
    for (const el of root.querySelectorAll('style,link') as Element[]) { const s = this.sheets.get(el); if (s) this.styler.setSheet(el, s.sheet._sheet(), i++, this.scope(root)) }
    this.changed(root)
  }
  /** adoptedStyleSheets by tree. A shadow tree's are taken when its host is drawn, and given back when it goes. */
  adopted = new Map<any, { sheet: any; stop(): void }[]>()
  adopt(root: any) {
    this.unadopt(root)
    const list = root._sheets.map((sheet: any, i: number) => { const set = () => this.styler.setSheet(sheet, sheet._sheet(), 1e6 + i, this.scope(root)); set(); return { sheet, stop: sheet._listen(() => { set(); this.changed(root) }) } })
    if (list.length) this.adopted.set(root, list)
  }
  unadopt(root: any) {
    for (const a of this.adopted.get(root) ?? []) { a.stop(); this.styler.setSheet(a.sheet, null, 0, this.scope(root)) }
    this.adopted.delete(root)
  }
  /** getComputedStyle. Values are read when they are asked for. */
  computed(el: Element, pe?: string | null) {
    const get = (name: string) => {
      this.flush()
      let c = el._c
      if (c && pe) c = this.styler.pseudo(c, pe.replace(/^::?/, ''))
      if (!c) return ''
      if (el._anims && !pe) c = override(c, overlay(el))
      const box = !pe && c.display !== 'none' && /^(width|height|padding|transform|perspective|top|right|bottom|left|inset|margin)/.test(name) ? this.used(el) : undefined
      return resolved(c, name, box)
    }
    return new Proxy({ getPropertyValue: get, getPropertyPriority: () => '', length: 0 } as any, { get: (o, k) => typeof k !== 'string' || k in o ? o[k] : k === 'cssText' ? '' : get(k === 'cssFloat' ? 'float' : hyphen(k)) })
  }
  /** A meta element came, went or changed. */
  metas = true
  restyleAll() { this.all = true; this.wake() }
  wake() { if (!this.scheduled) { this.scheduled = true; queueMicrotask(() => { if (this.scheduled) this.flush(); this.send() }) } }
  send() { if (this.ops.length) { this.rt.sendJson(`{"k":"ops","o":[${this.ops.join(',')}]}`); this.ops = []; this.observe() } }
  forget() { this.rects.clear(); this.scrolls.clear(); this.boxes.clear() }
  /** Observers look after the next layout. */
  observe() {
    if (this.asked || !measuring()) return
    this.asked = true
    this.doc.defaultView.requestAnimationFrame(() => { this.asked = false; measure() })
  }

  // ---- Flush ----

  /** Brings the ops up to date. They wait in `ops` until send, or go along with a question about layout. */
  flush() {
    const doc = this.doc
    if (doc._flushing) return
    this.scheduled = false
    const had = this.ops.length
    doc._flushing = true
    try {
      for (const n of doc._removed) if (!n.isConnected) this.release(n)
      doc._removed = []
      const html = doc.documentElement
      if (this.metas) {
        this.metas = false
        if (this.styler.setSchemes((doc.querySelectorAll('meta[content]') as any).filter((m: any) => /^color-scheme$/i.test(m.name)).map((m: any) => m.content))) this.all = true
      }
      if (doc._rootChanged || html !== this.html) { doc._rootChanged = false; doc._titleChanged = true; this.html = html }
      const { _dirtyStyle: style, _dirtyKids: kids } = doc
      doc._dirtyStyle = []; doc._dirtyKids = []
      if (html) {
        if (this.all || !html._c) { this.all = false; this.restyle(html, null, true) }
        for (const el of style) if (el._f & STYLE) { el._f &= ~STYLE; this.again(el, false) }
        for (const el of kids) if (el._f & KIDS) {
          el._f &= ~KIDS
          if (el.localName === 'head') doc._titleChanged = true
          if (!el._c) continue
          this.mark(el)
          this.again(el, true)
          each(el, c => { if (c.nodeType === 1 && (!(c as Element)._c || (c as Element)._f & DEEP)) this.restyle(c as Element, el, false) })
        }
      }
      const lower = doc._dirtyLower
      for (let i = 0; i < lower.length; i++) {
        const el = lower[i]
        if (!(el._f & LOWER)) continue
        el._f &= ~LOWER
        if (el.localName === 'title') doc._titleChanged = true
        if (el.localName === 'option') { const s = el.closest('select'); if (s?._o) this.lower(s); continue }
        if (!el._c) continue
        const svg = this.svgOf(el)
        if (svg && svg !== el) this.mark(svg)
        else if (el._o || el === html) this.lower(el)
      }
      doc._dirtyLower = []
      this.root()
    } finally { doc._flushing = false }
    if (this.gone.length) { for (const id of this.gone) this.ops.push(`["d",${id}]`); this.gone = [] }
    if (this.ops.length !== had) this.forget()
  }
  /** After el or its children changed: it, and whatever :has() or sibling rules reach. */
  again(el: Element, children: boolean) {
    for (const e of this.styler.invalidate(el as any, children) as unknown as Element[]) {
      const p = shownParent(e)
      if (e.isConnected && (!p || p._c)) this.restyle(e, p, false)
    }
  }
  restyle(el: Element, parent: Element | null, deep: boolean) {
    const old = el._c
    if (el._f & DEEP) { el._f &= ~DEEP; deep = true }
    if (!old && el._shadow?._sheets.length) this.adopt(el._shadow)
    const c = this.styler.compute(el as any, parent?._c ?? null)
    if (c === old && !deep) return
    el._c = c
    if (c !== old) {
      if (old || c.start || c.raw['animation-name']) this.doc._clock.style(el, old, c, n => this.styler.keyframes(n))
      this.mark(el)
      if (old && /flex|grid/.test(old.display) !== /flex|grid/.test(c.display)) each(el, k => { if (k.nodeType === 1) this.mark(k as Element) })
      if (parent && (!old || (old.display === 'none') !== (c.display === 'none') || el.localName === 'br')) this.mark(parent)
    }
    if (c.display === 'none') { if (old && old.display !== 'none') each(el, k => this.drop(k)); return }
    each(el, k => { if (k.nodeType === 1) this.restyle(k as Element, el, false) })
  }
  mark(el: Element) { if (!(el._f & LOWER)) { el._f |= LOWER; this.doc._dirtyLower.push(el) } }
  svgOf(el: Element): Element | null {
    let top: Element | null = null
    for (let e: Element | null = el; e && e.namespaceURI.endsWith('svg'); e = shownParent(e)) { if (e.localName === 'foreignObject') break; if (e.localName === 'svg') top = e }
    return top
  }

  /** The window: html and what is in the top layer. It scrolls, and takes html's or body's background and overflow, as CSS says. */
  root() {
    const { doc, html } = this
    if (!html?._c) return
    if (!html._o) this.lower(html)
    const own = (el: Element | null) => el?._c ? el._over?.['background-color'] === undefined ? this.styler.style(el._c!) : { ...this.styler.style(el._c!), bg: this.ground(el) } : null
    const h = own(html)!, b = own(doc.body), from = h.bg || h.layers ? h : b, over = h.ox || h.oy ? h : b
    const style: Style = { disp: 'block', w: [0, 100], h: [0, 100], ox: over?.ox ?? 'auto', oy: over?.oy ?? 'auto', bg: from?.bg, layers: from?.layers, dark: h.dark, noBar: h.noBar, scrollbarWidth: h.scrollbarWidth, scrollbarColor: h.scrollbarColor }
    const ev = ['click', 'pointerdown', 'pointerup', 'pointermove', 'contextmenu', 'keydown', 'keyup', 'scroll']
    if (EventTarget._wheel) ev.push('wheel')
    this.view = this.put(this.view, 'view', `{${this.style(style, true)},"ev":${JSON.stringify(ev)}}`)
    this.nodes.set(this.view.id, html)
    const kids = [html._o.id]
    for (const el of this.top) if (el._o) { const back = this.extra(el, 'backdrop'); if (back) kids.push(back); kids.push(el._o.id) }
    this.kids(this.view, kids)
    if (doc._titleChanged) {
      doc._titleChanged = false
      const title = doc.title
      if (title && title !== this.title) { this.title = title; this.rt.call('window.setTitle', { id: this.rt.ctx, title }).catch((e: Error) => console.warn(e.message)) }
    }
  }

  // ---- Protocol nodes ----

  unsent = new Map<number, Style>()
  /** The first op that uses a style's number brings the style. */
  first(props: string) {
    if (!this.unsent.size || !props.startsWith('{"yi":')) return props
    const n = parseInt(props.slice(6)), s = this.unsent.get(n)
    if (!s) return props
    this.unsent.delete(n)
    return `{"yi":${n},"y":${JSON.stringify(s)}${props.slice(6 + String(n).length)}`
  }
  put(o: Out | null, kind: Kind, props: string): Out {
    if (o && o.kind === kind) { if (o.props !== props) { o.props = props; this.ops.push(`["p",${o.id},${this.first(props)}]`) } return o }
    if (o) { this.gone.push(o.id); this.nodes.delete(o.id) }
    const id = this.nextId++
    this.ops.push(`["c",${id},"${kind}",${this.first(props)}]`)
    return { id, kind, props, kids: NONE, extra: o?.extra ?? null }
  }
  kids(o: Out, ids: number[]) {
    if (o.kids.length === ids.length && o.kids.every((id, i) => id === ids[i])) return
    o.kids = ids
    this.ops.push(`["k",${o.id},[${ids}]]`)
  }
  /** A style as props. `once`: it changes too often to keep, so it goes without a number. */
  style(s: Style, once = false): string {
    if (once) return `"y":${JSON.stringify(s)}`
    const n = this.numbers.get(s)
    if (n !== undefined) return `"yi":${n}`
    this.numbers.set(s, this.nextStyle)
    this.unsent.set(this.nextStyle, s)
    return `"yi":${this.nextStyle++}`
  }
  /** A variant of a computed style, kept with it. */
  with(s: Style, name: string, more: Style): Style {
    let m = this.derived.get(s)
    if (!m) this.derived.set(s, m = new Map())
    let v = m.get(name)
    if (!v) m.set(name, v = { ...s, ...more })
    return v
  }
  drop(n: Node) {
    this.dropOne(n)
    if (n.nodeType === 1) each(n as Element, k => this.drop(k))
  }
  dropOne(n: Node) {
    const o: Out | null = (n as any)._o ?? null
    if (o) {
      this.gone.push(o.id); this.nodes.delete(o.id)
      for (const e of o.extra?.values() ?? []) this.dropExtra(e)
      ;(n as any)._o = null
      const at = this.top.indexOf(n as Element)
      if (at >= 0) this.top.splice(at, 1)
    }
  }
  dropExtra(e: Out) { this.gone.push(e.id); this.nodes.delete(e.id); for (const k of e.extra?.values() ?? []) this.dropExtra(k) }
  /** Forgets everything about a removed subtree, in one walk. */
  release(n: Node) {
    this.dropOne(n)
    if (n.nodeType !== 1) return
    const el = n as Element
    if (el._anims) this.doc._ticker?.gone(el)
    el._c = null; el._f = 0
    if (el._id) { this.nodes.delete(el._id); el._id = 0 }
    for (let k = el._first; k; k = k._next) this.release(k)
    if (el._shadow) this.unadopt(el._shadow)
    for (let k = el._shadow?._first ?? null; k; k = k._next) this.release(k)
  }
  /** A node without an element: pseudo-elements, markers, a button's or select's own text. */
  anon(host: Out, key: string, kind: Kind, props: string, kids: number[] = NONE, el: Element | null = null): Out {
    host.extra ??= new Map()
    const o = this.put(host.extra.get(key) ?? null, kind, props)
    host.extra.set(key, o)
    this.kids(o, kids)
    if (el) this.nodes.set(o.id, el)
    return o
  }
  /** A range input as browsers draw it: track, filled part, thumb. */
  slider(o: Out, el: HTMLInputElement, s: Style): number[] {
    const at = el._fraction, blue = el.disabled ? 0xd1d1d1ff : s.accent ?? 0x0075ffff
    const part = (key: string, w: Style['w'], h: number, x: any, y: number, r: number, bg: number) =>
      this.anon(o, key, 'view', `{"y":${JSON.stringify({ disp: 'block', pos: 'absolute', inset: [[-y, 50], null, null, x], w, h, rad: [r, r, r, r], bg })}}`, NONE, el).id
    return [part('track', [0, 100], 6, 0, 3, 3, 0xd8d8d8ff), part('fill', [8 - 16 * at, 100 * at], 6, 0, 3, 3, blue), part('thumb', 16, 16, [-16 * at, 100 * at], 8, 8, blue)]
  }
  /** ::before, ::after, ::marker and ::backdrop. */
  extra(el: Element, name: string): number | null {
    const c = this.styler.pseudo(el._c!, name), o: Out = el._o
    if (!c || c.display === 'none' || name !== 'backdrop' && !c.content) return null
    const ids: number[] = [], box = this.anon(o, name, 'view', `{${this.style(this.with(this.styler.style(c), 'made', { noSelect: true }))}}`, o.extra?.get(name)?.kids ?? NONE, el)
    c.content?.forEach((part, i) => {
      if (typeof part === 'string') ids.push(this.anon(box, 't' + i, 'text', `{"t":${JSON.stringify(cased(part, c.inh['text-transform']?.[0]))}}`).id)
      else if ('url' in part) { const src = this.file(part.url); if (src) ids.push(this.anon(box, 't' + i, 'image', `{${this.style({}, false)},"src":${JSON.stringify(src)}}`).id) }
    })
    this.kids(box, ids)
    return box.id
  }
  file(url: string): string | null {
    try { url = new URL(url, this.doc.baseURI).href } catch { return null }
    if (url.startsWith('data:')) return url
    if (/^blob:/.test(url) || new URL(url).origin !== new URL(this.doc.baseURI).origin) return /^https?:/.test(url) ? url : null
    return this.rt.info.appPath + decodeURIComponent(new URL(url).pathname)
  }

  // ---- Lowering ----

  /** The nodes for a list of children. */
  children(parent: Element): number[] {
    const ids: number[] = []
    each(parent, n => {
      if (n instanceof Text) { const id = this.text(n, parent._c!); if (id) ids.push(id); return }
      const el = n as Element
      if (n.nodeType !== 1 || !el._c || el._c!.display === 'none') { if (n.nodeType === 1 && el._o) this.drop(el); return }
      if (!el._o || el._f & LOWER) { el._f &= ~LOWER; this.lower(el) }
      const top = (el as any)._modal || el.hasAttribute('popover')
      if (top) { if (!this.top.includes(el)) this.top.push(el) } else ids.push(el._o.id)
    })
    return ids
  }
  text(n: any, c: Computed): number {
    if (!n._data) { if (n._o) this.drop(n); return 0 }
    return (n._o = this.put(n._o ?? null, 'text', `{"t":${JSON.stringify(cased(n._data, c.inh['text-transform']?.[0]))}}`)).id
  }

  lower(el: Element) {
    const c = el._c!
    if (c.display === 'none') { this.drop(el); return }
    const old: Out | null = el._o, name = el.localName, base = this.styler.style(c)
    let kind: Kind = 'view', s = base, once = false, more = '', own: ((o: Out) => number[]) | null = null
    if (el === this.html || el === this.doc.body) {
      const h = this.html!, taken = el === h || !(this.styler.style(h._c!).bg || this.styler.style(h._c!).layers), flows = el === h || !(this.styler.style(h._c!).ox || this.styler.style(h._c!).oy)
      s = this.with(base, 'root' + taken + flows, { ...taken && { bg: undefined, layers: undefined }, ...flows && { ox: undefined, oy: undefined } })
    }
    if (el._over && !Object.keys(el._over).every(k => FAST.test(k))) { s = this.styler.style(override(c, el._over)); once = true }

    if (name === 'br') { s = this.with(s, 'br', { ws: 'preserve-breaks' }); own = o => [this.anon(o, 'br', 'text', '{"t":"\\n"}').id] }
    else if (name === 'textarea' || el instanceof HTMLInputElement && !FIELD.test(el.type)) { kind = name === 'textarea' ? 'textarea' : 'input'; more = this.field(el as HTMLInputElement); own = () => NONE }
    else if (el instanceof HTMLInputElement) {
      if (el._checkable && c.raw.appearance?.[0] !== 'none') { kind = 'svg'; more = check(el, s); own = () => NONE }
      else if (el.type === 'range' && c.raw.appearance?.[0] !== 'none') { if (!s.pos) s = this.with(s, 'range', { pos: 'relative' }); own = o => this.slider(o, el, s) }
      else { const t = /^(submit|button|reset)$/.test(el.type) ? el.getAttribute('value') ?? (el.type === 'reset' ? 'Reset' : el.type === 'submit' ? 'Submit' : '') : ''; own = o => t ? [this.anon(o, 't', 'text', `{"t":${JSON.stringify(cased(t, c.inh['text-transform']?.[0]))}}`).id] : NONE }
    } else if (el instanceof HTMLSelectElement) {
      const t = (el.selectedOptions[0]?.text ?? '') + (c.raw.appearance?.[0] === 'none' ? '' : ' ▾')
      own = o => [this.anon(o, 't', 'text', `{"t":${JSON.stringify(cased(t, c.inh['text-transform']?.[0]))}}`).id]
    } else if (name === 'img') { const src = (el as any).src && this.file((el as any).src); kind = 'image'; if (src) more = `,"src":${JSON.stringify(src)}`; own = () => NONE }
    else if (name === 'canvas') { kind = 'canvas'; const e = el as any; more = `,"natural":[${e.width},${e.height}]${e._host ? `,"canvas":${e._host.id}` : ''}`; own = () => NONE }
    else if (name === 'svg') {
      kind = 'svg'
      const box = viewBox(el), inside = foreign(el), aspect = el.getAttribute('preserveAspectRatio')
      more = `,"shapes":${JSON.stringify(shapesOf(el, (e, d) => this.shape(e, d)))}${box ? `,"box":[${box}]` : ''}${aspect ? `,"aspect":${JSON.stringify(aspect)}` : ''}`
      const w = parseFloat(el.getAttribute('width') ?? ''), h = parseFloat(el.getAttribute('height') ?? '')
      more += `,"natural":[${w > 0 ? w : box && h > 0 ? h * box[2] / box[3] : 300},${h > 0 ? h : box && w > 0 ? w * box[3] / box[2] : 150}]`
      own = () => inside.map(f => {
        const num = (k: string) => parseFloat(f.getAttribute(k) ?? '') || 0
        f._o = this.put(f._o, 'view', `{${this.style({ ...this.styler.style(f._c!), disp: 'block', pos: 'absolute', inset: [num('y'), null, null, num('x')], w: num('width'), h: num('height') }, true)}}`)
        this.nodes.set(f._o.id, f)
        this.kids(f._o, this.children(f))
        return f._o.id
      })
    }

    if (name === 'button' || el instanceof HTMLInputElement && kind === 'view' || name === 'select') {
      // Browsers don't stretch these over a block's width, only over a cell of flex and grid.
      const fit = /^(block|flex|grid|flow-root)$/.test(c.display) && (s.w ?? 'auto') === 'auto' && s.pos !== 'absolute' && s.pos !== 'fixed' && !stretches(shownParent(el))
      s = this.with(s, 'label' + fit, { noSelect: true, ...fit && { w: 'fit-content' } })
    }
    let props = `{${this.style(s, once)}${more}`
    if (name === 'td' || name === 'th' || name === 'col' || name === 'colgroup') for (const k of name[0] === 't' ? ['colSpan', 'rowSpan'] : ['span']) { const n = parseInt(el.getAttribute(k) ?? ''); if (n > 1 || n === 0 && k === 'rowSpan') props += `,"${k}":${n}` }
    const ev = this.events(el, kind)
    if (ev.length) props += `,"ev":${JSON.stringify(ev)}`
    if (el.hasAttribute('tabindex') || el.tabIndex >= 0) props += `,"tabIndex":${(el as any).disabled ? -1 : el.tabIndex}`
    props += this.access(el)
    const o: Out = el._o = this.put(old, kind, props + '}')
    this.nodes.set(o.id, el)
    if (name === 'label') this.labels(el as HTMLLabelElement)
    if (old && o !== old) { const p = shownParent(el); if (p) this.mark(p) }
    if (own) { this.kids(o, own(o)); }
    else {
      const ids = this.children(el)
      const marker = c.display === 'list-item' ? this.marker(el, c, o) : null, before = this.extra(el, 'before'), after = this.extra(el, 'after')
      if (before) ids.unshift(before)
      if (marker) ids.unshift(marker)
      if (after) ids.push(after)
      this.kids(o, ids)
      if (o.extra) for (const [k, e] of o.extra) if (k !== 'backdrop' && !ids.includes(e.id)) { this.dropExtra(e); o.extra.delete(k) }
    }
    if (el._anims) this.doc._clock.show(el)
    if (el._over && !once) this.fast(el)
  }
  events(el: Element, kind: Kind): string[] {
    if ((el as any).disabled) return []
    let b = el._ev
    if (el._ls) for (const t in el._ls) if (el._ls[t].length) b |= listenBits[t] ?? 0
    if (/^(button|label|summary|select)$/.test(el.localName) || el.localName === 'a' && el.hasAttribute('href') || kind === 'svg' && el.localName === 'input') b |= CLICK
    const ev: string[] = []
    if (b & CLICK) ev.push('click')
    if (kind === 'input' || kind === 'textarea' || b & INPUT && el.localName === 'input') ev.push('input')
    if (el.tabIndex >= 0 || el.hasAttribute('tabindex')) ev.push('focus', 'blur')
    const s = this.styler.style(el._c!)
    if (s.ox || s.oy) ev.push('scroll')
    if (kind === 'image') ev.push('load', 'error')
    return ev
  }
  /** A control says its label's text. The label may come after it, or change. */
  labels(label: HTMLLabelElement) {
    const el = label.control
    if (!el) return
    this.labelOf.set(el, label)
    if (el._o) this.lower(el)
  }
  access(el: Element): string {
    let out = ''
    const label = el.getAttribute('aria-label') ?? (el.localName === 'img' ? el.getAttribute('alt') : this.label(el)), role = el.getAttribute('role') ?? roleOf(el)
    if (label) out += `,"label":${JSON.stringify(label)}`
    if (role) out += `,"role":${JSON.stringify(role)}`
    const aria: Record<string, string> = {}
    let some = false
    const value = role === 'heading' ? ['level', el.localName[1]] : role === 'combobox' && el instanceof HTMLSelectElement ? ['valuetext', el.selectedOptions[0]?.text ?? '']
      : role === 'slider' && el instanceof HTMLInputElement || role === 'progressbar' && el.localName === 'progress' && el.hasAttribute('value') ? ['valuenow', String((el as any).value)] : null
    if (value && /^(h[1-6]|select|input|progress)$/.test(el.localName)) { aria[value[0]] = value[1]; some = true }
    for (const k of el.getAttributeNames()) if (k.startsWith('aria-') && k !== 'aria-label') { aria[k.slice(5)] = el.getAttribute(k)!; some = true }
    if (el instanceof HTMLInputElement && el._checkable) { aria.checked = String(el.checked); some = true }
    return some ? out + `,"aria":${JSON.stringify(aria)}` : out
  }
  label(el: Element): string | null {
    const l = this.labelOf.get(el)
    return l?.isConnected && l.control === el ? l.textContent!.replace(/\s+/g, ' ').trim() : null
  }
  field(el: HTMLInputElement): string {
    let j = `,"value":${JSON.stringify(el.value)}`
    const hint = el.getAttribute('placeholder'), max = parseInt(el.getAttribute('maxlength') ?? '')
    if (hint) { j += `,"placeholder":${JSON.stringify(hint)}`; const p = this.styler.pseudo(el._c!, 'placeholder'); if (p) j += `,"placeholderFg":${p.fg}` }
    if (el.disabled) j += ',"disabled":true'
    if (el.readOnly) j += ',"readOnly":true'
    if (max >= 0) j += `,"maxLength":${max}`
    if (el.localName === 'textarea') { const { cols, rows } = el as any; if (cols !== 20) j += `,"cols":${cols}`; if (rows !== 2) j += `,"rows":${rows}` }
    else if (/^(text|search|url|tel|email|password)$/.test(el.type) && (el as any).size !== 20) j += `,"cols":${(el as any).size}`
    if (el.type === 'password') j += ',"password":true'
    return j
  }
  /** A font's ascent and descent in whole points, asked once. */
  font({ ff, fs = 16, fw }: Style): [number, number] {
    const key = `${ff}/${fs}/${fw}`
    let v = this.fonts.get(key)
    if (!v) {
      const sync = this.rt.bridge.sync, r = sync?.(JSON.stringify({ q: 'text', ops: [], text: 'x', style: { ff, fs, fw } })), [, up, down] = (typeof r === 'string' ? JSON.parse(r) : r) ?? [0, fs * .905, fs * .212]
      this.fonts.set(key, v = [Math.ceil(up), Math.round(down)])
    }
    return v
  }
  marker(el: Element, c: Computed, o: Out): number | null {
    const type = String(c.inh['list-style-type']?.[0] ?? 'disc'), p = this.styler.pseudo(c, 'marker')
    if (type === 'none' && !p?.content) return null
    let t = { disc: '•', circle: '◦', square: '▪', 'disclosure-open': '▾', 'disclosure-closed': '▸' }[type] ?? ''
    if (!t) {
      let i = Number(el.getAttribute('value') ?? NaN)
      if (Number.isNaN(i)) { i = Number(el.parentElement?.getAttribute('start') ?? 1); for (let e = el.previousElementSibling; e; e = e.previousElementSibling) if (e.localName === 'li') i++ }
      t = type[0] === '"' ? type.slice(1) : ordinal(i, type) + '. '
    } else t += ' '
    const given = p?.content?.filter(x => typeof x === 'string').join('')
    const inside = c.inh['list-style-position']?.[0] === 'inside', s = this.styler.style(p ?? c), text: Style = { noSelect: true, fg: s.fg, ff: s.ff, fs: s.fs, fw: s.fw, lh: s.lh, ws: 'preserve', nowrap: true }
    const drawn = !inside && !given && /^(disc|circle|square)$/.test(type)
    if (drawn) text.fg = 0
    const box = this.anon(o, 'marker', 'view', `{${this.style(this.with(s, inside ? 'in' : drawn ? 'dot' : 'out', { ...Object.fromEntries(Object.keys(s).map(k => [k, undefined])), ...text, ...inside ? {} : { disp: 'block', pos: 'absolute', tf: [['translate', [0, -100], 0, 0]] } } as Style))}}`, o.extra?.get('marker')?.kids ?? NONE, el)
    const ids = [this.anon(box, 't', 'text', `{"t":${JSON.stringify(given || t)}}`).id]
    if (drawn) {
      // The size and place Chromium gives these three; a circle's line is centered on the edge. The glyph stays for the line's height and for screen readers.
      const [up, down] = this.font(s), big = Math.floor(up * 2 / 3), ring = type === 'circle' ? .5 : 0, w = Math.floor((big + 1) / 2) + 2 * ring, fg = s.fg ?? 255
      const look = ring ? { bw: [1, 1, 1, 1], bs: ['solid', 'solid', 'solid', 'solid'], bc: [fg, fg, fg, fg], bb: true } : { bg: fg }
      ids.push(this.anon(box, 'dot', 'view', `{"y":${JSON.stringify({ disp: 'block', pos: 'absolute', inset: [[Math.floor((up - big) * 1.5) - Math.ceil((up + down) / 2) - ring, 50], big + 7 - w + ring, null, null], w, h: w, ...look, ...type === 'square' ? {} : { rad: [w / 2, w / 2, w / 2, w / 2] } })}}`).id)
    } else { const e = box.extra?.get('dot'); if (e) { this.dropExtra(e); box.extra!.delete('dot') } }
    this.kids(box, ids)
    return box.id
  }
  /** What shapes.ts needs of an svg descendant. */
  shape(el: Element, d: { x: number; y: number; width: number; height: number } | null) {
    let c = el._c
    if (!c) return null
    if (el._over) c = override(c, el._over)
    if (!el._id) { el._id = this.nextId++; this.nodes.set(el._id, el) }
    const get = (p: string) => resolved(c!, p, d ?? undefined)
    return { id: el._id, get, fg: c.fg, none: c.display === 'none', origin: !!c.raw['transform-origin'], matrix: c.raw.transform || c.raw.translate || c.raw.rotate || c.raw.scale ? matrix(c, d ?? { width: 0, height: 0 }) : null }
  }

  // ---- Animation ----

  /** What animates on an element changed. The compositor's properties go by themselves, the rest is a new style. */
  moved(el: Element) {
    const svg = this.svgOf(el)
    if (!el._c) return
    if (svg && svg !== el) { this.mark(svg); this.wake(); return }
    const fast = el._o && (!el._over || Object.keys(el._over).every(k => FAST.test(k)))
    if (!fast || (el as any)._slow) { (el as any)._slow = !!el._over && !fast; this.mark(el); this.wake(); return }
    this.fast(el)
    this.forget(); this.wake()
  }
  /**
   * Gives the compositor the animations it can run alone: transform and opacity, at normal speed, with nothing else on the same
   * property. An animation that was touched since is stopped and given again from where it is.
   */
  running = new WeakMap<Element, Animation[]>()
  compose(el: Element) {
    const list = (el._anims ?? []) as Animation[], id: number = el._o?.id ?? 0, had = this.running.get(el), now: Animation[] = []
    if (!had && !list.length) return
    const parts = list.map(a => new Set(a._live ? a.effect!._frames.flatMap(f => Object.keys(f.style)).map(k => /^(transform|translate|rotate|scale)$/.test(k) ? 'transform' : k) : []))
    list.forEach((a, i) => {
      const alone = id > 0 && !parts.some((p, k) => k !== i && [...parts[i]].some(x => p.has(x))), name = `${a._order}.${a._turn}`
      if (alone && a._native?.id === id && a._native.name === name && a._live) { now.push(a); return }
      const spec = alone && a.playState === 'running' ? this.program(el, a) : null
      if (a._native) this.halt(a)
      if (!spec) return
      a._native = { id, name }
      now.push(a)
      this.ops.push(`["a",${id},"${name}",${JSON.stringify(spec)}]`); this.wake()
    })
    for (const a of had ?? []) if (a._native && !now.includes(a)) this.halt(a)
    if (now.length) this.running.set(el, now); else this.running.delete(el)
  }
  halt(a: Animation) {
    const n = a._native!
    a._native = null
    if (this.nodes.has(n.id)) { this.ops.push(`["x",${n.id},"${n.name}"]`); this.wake() }
  }
  /** An animation as the protocol has it, or null when only JavaScript can run it. */
  program(el: Element, a: Animation) {
    const e = a.effect!, t = e._timing, c = el._c!
    if (a._rate !== 1 || t.iterationStart || t.endDelay || !e._duration || a.timeline !== this.doc.timeline || e.composite !== 'replace') return null
    const props = [...new Set(e._frames.flatMap(f => Object.keys(f.style)))]
    if (!props.length || !props.every(p => /^(transform|translate|rotate|scale|opacity)$/.test(p))) return null
    const list = e._frames.map(f => ({ at: f.at, easing: f.easing, style: f.style })), base = () => Object.fromEntries(props.map(p => [p, resolved(c, p, this.used(el)) || 'none']))
    if (list[0].at > 0) list.unshift({ at: 0, easing: 'linear', style: base() })
    if (list.at(-1)!.at < 1) list.push({ at: 1, easing: 'linear', style: base() })
    // An easing over the whole effect is a frame's easing only when there is one step.
    const whole = t.easing !== 'linear'
    if (whole && (list.length > 2 || list[0].easing !== 'linear')) return null
    const moves = props.some(p => p !== 'opacity'), frames = []
    for (const f of list) {
      const ease = curve(whole ? t.easing : f.easing), o = f.style.opacity
      if (!ease || !props.every(p => p in f.style) || e._frames.some(f => !/^(auto|replace)$/.test(f.composite))) return null
      frames.push({ offset: f.at, ease, ...(moves ? { tf: transformList(c, f.style) } : {}), ...(o !== undefined ? { opacity: parseFloat(o) / (o.endsWith('%') ? 100 : 1) } : {}) })
    }
    // `none` stands for the other frames' functions at rest. Lists that still differ blend as matrices, which loses turns.
    const like = frames.find(f => f.tf?.length)?.tf
    if (like) for (const f of frames) {
      if (!f.tf!.length) f.tf = like.map((x: any) => x[0] === 'translate' ? ['translate', 0, 0, 0] : x[0] === 'scale' ? ['scale', 1, 1, 1] : x[0] === 'rotate' ? ['rotate', 0, x[2], x[3], x[4]] : x[0] === 'skew' ? ['skew', 0, 0] : x) as any
      if (f.tf!.length !== like.length || f.tf!.some((x: any, i) => x[0] !== like[i][0] || /^(matrix|perspective)$/.test(x[0]) || x[0] === 'rotate' && x.slice(2).join() !== like[i].slice(2).join())) return null
    }
    return { frames, ms: e._duration, delay: t.delay - a.currentTime!, iterations: t.iterations === Infinity ? 'infinite' : t.iterations, direction: t.direction, fill: t.fill === 'auto' ? 'none' : t.fill }
  }
  /** Its background colour, animated or not. */
  ground(el: Element): number {
    const c = el._c!, over = el._over?.['background-color']
    return this.styler.style(over === undefined ? c : override(c, { 'background-color': over })).bg ?? 0
  }
  fast(el: Element) {
    const c = el._c!, over = el._over ?? {}, s = this.styler.style(c), h = this.html!, up = el === h ? null : this.styler.style(h._c!)
    // The window paints html's background, or else body's: see root().
    const bg = el === h || el === this.doc.body && !up!.bg && !up!.layers ? 0 : this.ground(el)
    this.ops.push(`["f",${el._o.id},${JSON.stringify({ tf: transformList(c, over), opacity: over.opacity === undefined ? s.opacity ?? 1 : Number(over.opacity), bg })}]`)
  }

  // ---- Layout ----

  ask(q: string, more: object): any {
    this.flush()
    const sync = this.rt.bridge.sync
    if (!sync) return null
    const ops = this.ops
    this.ops = []
    const r = sync(`{"q":"${q}","ops":[${ops.join(',')}],${JSON.stringify(more).slice(1)}`)
    if (ops.length) this.observe()
    return typeof r === 'string' ? JSON.parse(r) : r
  }
  read(cache: Map<number, any>, q: string, id: number) {
    this.flush()
    if (!cache.has(id)) cache.set(id, (q === 'scroll' ? this.ask(q, { id }) : this.ask(q, { ids: [id] })?.[0]) ?? null)
    return cache.get(id)
  }
  id(el: Element): number { this.flush(); return el === this.html ? this.view.id : el._o?.id ?? el._id }
  layout(): Layout {
    const rect = (el: Element) => { this.flush(); const id = el._o?.id ?? el._id; return id ? this.read(this.rects, 'rects', id) : null }
    return {
      rect,
      box: el => {
        const own = (e: Element) => { this.flush(); return e._o ? this.read(this.boxes, 'boxes', e._o.id) ?? rect(e) : null }, a = own(el)
        if (!a) return [0, 0, 0, 0]
        const p = (el as any).offsetParent as Element | null, b = p ? own(p) : null, bw = p?._c ? this.styler.style(p._c).bw as any : null, s = p ? this.layout().scroll(p) : null
        return [a[0] - (b?.[0] ?? 0) - (bw?.[3] ?? 0) + (s?.[0] ?? 0), a[1] - (b?.[1] ?? 0) - (bw?.[0] ?? 0) + (s?.[1] ?? 0), a[2], a[3]]
      },
      scroll: el => { const id = this.id(el); return id ? this.read(this.scrolls, 'scroll', id) : null },
      scrollTo: (el, left, top) => { const id = this.id(el); if (id) { this.ops.push(`["s",${id},${left},${top}]`); this.forget(); this.wake() } },
      content: el => {
        const r = rect(el), c = el._c
        if (!r || !c) return null
        const px = (p: string) => parseFloat(resolved(c, p, { width: r[2], height: r[3] } as any)) || 0
        return [Math.max(0, r[2] - px('padding-left') - px('padding-right') - px('border-left-width') - px('border-right-width')), Math.max(0, r[3] - px('padding-top') - px('padding-bottom') - px('border-top-width') - px('border-bottom-width'))]
      },
      hit: (x, y) => { const id = this.ask('hit', { x, y }); return id ? this.nodes.get(id) ?? this.html : null },
      clips: el => { this.flush(); if (!el._c) return false; const s = this.styler.style(el._c!); return !!(s.ox || s.oy) },
      positioned: el => { this.flush(); if (!el._c) return false; const s = this.styler.style(el._c!); return !!(s.pos || s.tf) },
    }
  }
  /** An element's size before transforms, or undefined when nothing lays it out. */
  used(el: Element): any { this.flush(); const r = el._o && this.read(this.boxes, 'boxes', el._o.id) || this.doc._layout!.rect(el); return r ? { width: r[2], height: r[3] } : undefined }

  // ---- Input ----

  /** The user selected text. Offsets count in the text as it was sent, which text-transform can make longer. */
  select(a?: [number, number], b?: [number, number]) {
    const sel = this.doc._selection, found = new Map<number, any>()
    if (!a || !b) { if (sel._range) sel._set(null, false, true); return }
    const look = (el: Element) => each(el, n => { if (n instanceof Text) { if (n._o && (n._o.id === a[0] || n._o.id === b[0])) found.set(n._o.id, n) } else if (n.nodeType === 1 && found.size < 2) look(n as Element) })
    if (this.html) look(this.html)
    const point = ([id, at]: [number, number]): [any, number] | null => {
      const n = found.get(id), how = n && shownParent(n)?._c?.inh['text-transform']?.[0]
      if (!n) return null
      let i = Math.min(at, n._data.length)
      if (how) for (i = 0; i < n._data.length && cased(n._data.slice(0, i), how).length < at;) i++
      return [n, i]
    }
    const p = point(a), q = point(b)
    if (p && q) sel.setBaseAndExtent(...p, ...q, true)
  }
  /** A script selected text. */
  pick() {
    this.flush()
    const sel = this.doc._selection, p = sel._points(), at = (x: [any, number] | null) => x && [x[0]._o.id, cased(x[0]._data.slice(0, x[1]), shownParent(x[0])?._c?.inh['text-transform']?.[0]).length]
    const a = p && at(shownText(p[0], sel._back)), b = p && at(shownText(p[1], !sel._back))
    this.ops.push(a && b ? `["pick",${a},${b}]` : '["pick"]')
    this.wake()
  }
  /** copy, cut and paste. true: the page did it its own way, so the core does nothing. pasted: what the user pastes, readable only while the handlers run. */
  clipboard(el: Element, t: 'copy' | 'cut' | 'paste', pasted?: string): boolean {
    const from = this.doc._selection.anchorNode, at = el !== this.html ? el : from instanceof Element ? from : (from?._parent as Element | null) ?? this.doc.body ?? el
    const held = new Map<string, string>(), name = (t: string) => /^text$/i.test(t) ? 'text/plain' : t.toLowerCase(), paste = t === 'paste'
    if (pasted) held.set('text/plain', pasted)
    const clipboardData = {
      get types() { return [...held.keys()] }, items: [], files: [], getData: (t: string) => held.get(name(t)) ?? '',
      setData: (t: string, v: string) => { if (!paste) held.set(name(t), String(v)) },
      clearData: (t?: string) => { if (paste) return; if (t) held.delete(name(t)); else held.clear() },
    }
    const stop = !dispatch(at, new ClipboardEvent(t, { bubbles: true, cancelable: true, composed: true, isTrusted: true, clipboardData }))
    const text = held.get('text/plain')
    held.clear()
    if (stop && !paste && text !== undefined) this.rt.call('clipboard.writeText', { text }).catch((e: Error) => console.warn(e.message))
    return stop
  }

  /** The text of the last beforeinput, for the input event that follows it. */
  adding: string | null = null
  input(id: number, t: string, v: string | undefined, m: any): boolean {
    const el = this.nodes.get(id)
    if (!el) return false
    let stop = false
    if (t === 'scroll') { this.scrolls.delete(id); this.rects.clear(); this.boxes.clear(); this.observe() }
    if (t === 'input' && el instanceof HTMLInputElement) {
      const had = this.field(el)
      userInput(el, v ?? '', () => { if (el._o) el._o.props = el._o.props.replace(had, () => this.field(el)) }, m.how, m.how ? this.adding : null)
      this.adding = null
      if (m.start !== undefined) { el.selectionStart = m.start; el.selectionEnd = m.end }
    } else if (t === 'focus' || t === 'blur') { this.quiet = true; try { if (t === 'focus') el.focus(); else el.blur() } finally { this.quiet = false } }
    else if (t === 'copy' || t === 'cut' || t === 'paste') stop = this.clipboard(el, t, v)
    else if (t === 'beforeinput') {
      this.adding = v || null
      stop = !dispatch(el, new InputEvent(t, { bubbles: true, cancelable: true, composed: true, isTrusted: true, inputType: m.how, data: this.adding }))
    }
    else stop = this.user.handle(el, t, v, m)
    this.doc._settle?.()
    return stop
  }
}

/** Is it a flex or grid container for its children? */
function stretches(el: Element | null): boolean { while (el?._c?.display === 'contents') el = shownParent(el); return /flex|grid/.test(el?._c?.display ?? '') }
/** Calls fn for each child that is drawn, without making a list for the usual element. */
function each(el: Element, fn: (n: Node) => void) {
  if (el._shadow || el.localName === 'slot') { for (const n of shown(el)) fn(n); return }
  for (let n = el._first; n;) { const next: Node | null = n._next; fn(n); n = next }
}
const CURVES: Record<string, number[]> = { ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] }
/** linear or a cubic-bezier's numbers. null: the compositor has no such easing. */
function curve(css: string): 'linear' | number[] | null {
  if (css === 'linear' || css in CURVES) return CURVES[css] ?? 'linear'
  const n = /^cubic-bezier\(([^()]*)\)$/.exec(css)?.[1].split(',').map(Number)
  return n?.length === 4 && n.every(Number.isFinite) ? n : null
}
const ALPHA = 'abcdefghijklmnopqrstuvwxyz', ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
function ordinal(i: number, type: string): string {
  let s = ''
  if (i > 0 && /(alpha|latin)$/.test(type)) for (let n = i; n > 0; n = Math.floor((n - 1) / 26)) s = ALPHA[(n - 1) % 26] + s
  else if (i > 0 && /roman$/.test(type)) { for (const [n, r] of ROMAN) while (i >= n) { s += r; i -= n } }
  else return type === 'decimal-leading-zero' && i >= 0 && i < 10 ? '0' + i : String(i)
  return type.startsWith('upper') ? s.toUpperCase() : s
}
/** A checkbox or radio button as browsers on macOS draw them, in a 13 by 13 box. */
function check(el: HTMLInputElement, s: Style): string {
  const on = el.checked, blue = el.disabled ? 0xd1d1d1ff : s.accent ?? 0x0075ffff, line = el.disabled ? 0xd1d1d1ff : 0x767676ff
  const round = el.type === 'radio', edge = round ? 'M13 6.5A6.5 6.5 0 1 1 0 6.5A6.5 6.5 0 1 1 13 6.5Z' : 'M2 0H11A2 2 0 0 1 13 2V11A2 2 0 0 1 11 13H2A2 2 0 0 1 0 11V2A2 2 0 0 1 2 0Z'
  const inner = round ? 'M12 6.5A5.5 5.5 0 1 1 1 6.5A5.5 5.5 0 1 1 12 6.5Z' : 'M2.5 1H10.5A1.5 1.5 0 0 1 12 2.5V10.5A1.5 1.5 0 0 1 10.5 12H2.5A1.5 1.5 0 0 1 1 10.5V2.5A1.5 1.5 0 0 1 2.5 1Z'
  const mixed = !round && el.indeterminate
  const shapes: object[] = round || !(on || mixed) ? [{ d: edge, fill: on ? blue : line }, { d: inner, fill: 0xffffffff }] : [{ d: edge, fill: blue }]
  if (round && on) shapes.push({ d: 'M10 6.5A3.5 3.5 0 1 1 3 6.5A3.5 3.5 0 1 1 10 6.5Z', fill: blue })
  else if (mixed) shapes.push({ d: 'M3 5.5H10V7.5H3Z', fill: 0xffffffff })
  else if (on) shapes.push({ d: 'M2.8 6.8L5.3 9.3L10.2 3.7', stroke: 0xffffffff, strokeW: 1.8 })
  return `,"shapes":${JSON.stringify(shapes)},"box":[0,0,13,13],"natural":[13,13]`
}
