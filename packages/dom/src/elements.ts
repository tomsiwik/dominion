/** Element classes by tag, except form controls, which are in forms.ts. */
import { Document, HTMLElement, SVGElement, SVG_TAGS, TAGS, DocumentFragment, Element, Node, listOf, reflect, reportError, type NodeList } from './dom.ts'
import { DOMPoint, DOMRect } from './geometry.ts'
import { Event, ToggleEvent, dispatch } from './events.ts'
import { bounds, pathOf, pointAt, segments } from './path.ts'

/** Global names to classes, for the runtime to put on window. */
export const classes: Record<string, any> = {}
/** name(tags): text; boolean; number properties that mirror an attribute */
const PLAIN = `Div(div) Span(span) Paragraph(p) Heading(h1 h2 h3 h4 h5 h6) Pre(pre) HR(hr) BR(br) UList(ul) Menu(menu) DList(dl) Head(head) Body(body) Html(html) Title(title)
Quote(blockquote q):cite Mod(ins del):cite,dateTime Time(time):dateTime Data(data):value OList(ol):type;reversed;start LI(li):;;value
Table(table):cellSpacing,cellPadding TableSection(thead tbody tfoot) TableRow(tr) TableCell(td th):headers,scope,abbr;;colSpan,rowSpan TableCol(col colgroup):;;span TableCaption(caption)
Source(source):src,srcset,sizes,type,media Track(track):src,kind,label,srclang;default IFrame(iframe):src,srcdoc,name,allow,loading;allowFullscreen Embed(embed):src,type Object(object):data,type,name Map(map):name Base(base):href,target Param(param) Picture(picture)`
for (const [, name, tags, props = ''] of PLAIN.matchAll(/(\w+)\(([^)]+)\)(?::(\S+))?/g)) {
  const cls = { [name]: class extends HTMLElement {} }[name], [text = '', bool = '', num = ''] = props.split(';').map(s => s.replaceAll(',', ' '))
  reflect(cls.prototype, text, bool, num)
  add('HTML' + name + 'Element', tags, cls)
}
export function add(name: string, tags: string, cls: any) {
  Object.defineProperty(cls, 'name', { value: name, configurable: true })
  classes[name] = cls
  for (const t of tags.split(' ')) if (t) TAGS[t] = cls
}

export class HTMLAnchorElement extends HTMLElement {
  /** The resolved URL, like in a browser. getAttribute('href') is the raw text. */
  get href() {
    const raw = this.getAttribute('href')
    if (raw === null) return ''
    try { return new URL(raw, this.baseURI).href } catch { return raw }
  }
  set href(v: string) { this.setAttribute('href', v) }
  get text() { return this.textContent ?? '' }
  set text(v: string) { this.textContent = v }
  toString() { return this.href }
  _activate() { this.ownerDocument._navigate?.(this.href, this.getAttribute('target')) }
}
for (const k of ['pathname', 'search', 'hash', 'origin', 'host', 'hostname', 'port', 'protocol', 'username', 'password'] as const) Object.defineProperty(HTMLAnchorElement.prototype, k, {
  configurable: true, get(this: any) { try { return (new URL(this.href) as any)[k] } catch { return '' } },
  set(this: any, v) { try { const u: any = new URL(this.href); u[k] = v; this.href = u.href } catch { /* no URL to change */ } },
})
reflect(HTMLAnchorElement.prototype, 'target rel download hreflang type ping referrerPolicy')
add('HTMLAnchorElement', 'a area', HTMLAnchorElement)

export class HTMLTemplateElement extends HTMLElement {
  content: DocumentFragment
  constructor(doc: Document, name: string, ns: string) { super(doc, name, ns); this.content = new DocumentFragment(doc) }
  get innerHTML() { return super.innerHTML }
  set innerHTML(html: string) { this.content._clear(); this.content.appendChild(this.ownerDocument._parse(html, null)) }
  cloneNode(deep = false) { const c = super.cloneNode(deep) as HTMLTemplateElement; if (deep) c.content = this.content.cloneNode(true) as DocumentFragment; return c }
}
add('HTMLTemplateElement', 'template', HTMLTemplateElement)

export class HTMLSlotElement extends HTMLElement {
  _told = false
  _was: Node[] = []
  assignedNodes(options?: { flatten?: boolean }): Node[] {
    const host = (this.getRootNode() as any).host as Element | undefined
    const list = host ? host.childNodes.filter(n => (n.nodeType === 1 || n.nodeType === 3) && (n as Element).assignedSlot === this) : []
    if (!options?.flatten) return list
    return (list.length ? list : this.childNodes).flatMap(n => n instanceof HTMLSlotElement ? n.assignedNodes(options) : [n])
  }
  assignedElements(options?: { flatten?: boolean }) { return this.assignedNodes(options).filter(n => n.nodeType === 1) as Element[] }
  /** What it shows may have changed. */
  _assigned() {
    if (this._told) return
    this._told = true
    queueMicrotask(() => {
      const was = this._was, now = this._was = this.assignedNodes()
      this._told = false
      if (now.length !== was.length || now.some((n, i) => n !== was[i])) dispatch(this, new Event('slotchange', { bubbles: true }))
    })
  }
}
reflect(HTMLSlotElement.prototype, 'name')
add('HTMLSlotElement', 'slot', HTMLSlotElement)

export class HTMLDetailsElement extends HTMLElement {
  _attrChanged(name: string, old: string | null, value: string | null) {
    super._attrChanged(name, old, value)
    if (name === 'open' && (old === null) !== (value === null)) queueMicrotask(() => dispatch(this, new ToggleEvent('toggle', { oldState: old === null ? 'closed' : 'open', newState: value === null ? 'closed' : 'open' })))
  }
}
reflect(HTMLDetailsElement.prototype, 'name', 'open')
add('HTMLDetailsElement', 'details', HTMLDetailsElement)
add('HTMLSummaryElement', 'summary', class extends HTMLElement { _activate() { const p = this.parentElement; if (p?.localName === 'details') p.toggleAttribute('open') } })
delete classes.HTMLSummaryElement // not a global in browsers

export class HTMLDialogElement extends HTMLElement {
  returnValue = ''
  /** Shown by showModal: above everything, and Escape closes it */
  _modal = false
  _before: Element | null = null
  show() { this._before = this.ownerDocument._active; this.toggleAttribute('open', true); (this.querySelector('[autofocus]') ?? this.querySelector('button,input,select,textarea,a[href],[tabindex]'))?.focus() }
  showModal() {
    if (this.hasAttribute('open')) throw new DOMException('The dialog is already open.', 'InvalidStateError')
    if (!this.isConnected) throw new DOMException('The element is not in a Document.', 'InvalidStateError')
    this._modal = true
    this.ownerDocument._modals.push(this)
    this.show()
  }
  close(value?: string) {
    if (!this.hasAttribute('open')) return
    if (value !== undefined) this.returnValue = String(value)
    const modals = this.ownerDocument._modals
    if (this._modal) modals.splice(modals.indexOf(this), 1)
    this._modal = false
    this.removeAttribute('open')
    ;(this._before as HTMLElement | null)?.focus()
    queueMicrotask(() => dispatch(this, new Event('close')))
  }
  /** Escape */
  _cancel() { if (dispatch(this, new Event('cancel', { cancelable: true, isTrusted: true }))) this.close() }
  requestClose(value?: string) { if (dispatch(this, new Event('cancel', { cancelable: true }))) this.close(value) }
}
reflect(HTMLDialogElement.prototype, '', 'open')
add('HTMLDialogElement', 'dialog', HTMLDialogElement)

/** Elements that do something when they enter the document. */
class HotElement extends HTMLElement { constructor(doc: Document, name: string, ns: string) { super(doc, name, ns); this._hot = true } }

/** Its rules reach packages/css through document._sheet, which the runtime sets. */
export class HTMLStyleElement extends HotElement {
  sheet: any = null
  _enter() { this._load() }
  _leave() { this._drop() }
  _changed() { super._changed(); this._load() }
  _textChanged() { this._load() }
  _load() { if (!this.isConnected) return; const text = this.textContent ?? ''; if (this.sheet?._text === text) return; this._drop(); this.sheet = this.ownerDocument._sheet?.(this, text) ?? null }
  _drop() { if (this.sheet) this.ownerDocument._sheet?.(this, null); this.sheet = null }
  get disabled() { return !!this.sheet?.disabled }
  set disabled(v: boolean) { if (this.sheet) this.sheet.disabled = v }
}
reflect(HTMLStyleElement.prototype, 'media type')
add('HTMLStyleElement', 'style', HTMLStyleElement)

export class HTMLLinkElement extends HotElement {
  sheet: any = null
  get href() { const raw = this.getAttribute('href'); try { return raw === null ? '' : new URL(raw, this.baseURI).href } catch { return raw! } }
  set href(v: string) { this.setAttribute('href', v) }
  get relList() { return (this.getAttribute('rel') ?? '').split(/\s+/) }
  _enter() {
    if (this.getAttribute('rel') !== 'stylesheet') return
    const doc = this.ownerDocument
    doc._read?.(this.href).then(bytes => {
      if (!this.isConnected) return
      this.sheet = doc._sheet?.(this, new TextDecoder().decode(bytes)) ?? null
      dispatch(this, new Event('load'))
    }, () => dispatch(this, new Event('error')))
  }
  _leave() { if (this.sheet) this.ownerDocument._sheet?.(this, null); this.sheet = null }
}
reflect(HTMLLinkElement.prototype, 'rel type media as sizes integrity crossOrigin hreflang', 'disabled')
add('HTMLLinkElement', 'link', HTMLLinkElement)

/** <meta name="color-scheme"> says which scheme the page is in where CSS leaves it open. */
export class HTMLMetaElement extends HotElement {
  _enter() { this.ownerDocument._metaChanged() }
  _leave() { this.ownerDocument._metaChanged() }
  _attrChanged(name: string, old: string | null, value: string | null) { super._attrChanged(name, old, value); if (this.isConnected) this.ownerDocument._metaChanged() }
}
reflect(HTMLMetaElement.prototype, 'name content httpEquiv media')
add('HTMLMetaElement', 'meta', HTMLMetaElement)

/** Runs when script inserts it, not when markup contains it. src has to be a file of the app. */
export class HTMLScriptElement extends HotElement {
  _done = false
  _enter() {
    if (this._done || !/^(|module|text\/javascript|application\/javascript)$/.test(this.getAttribute('type') ?? '')) return
    const doc = this.ownerDocument, src = this.getAttribute('src'), run = (code: string) => { try { (0, eval)(code) } catch (e) { reportError(e) } }
    if (src === null) { if (this.textContent) { this._done = true; run(this.textContent) } return }
    this._done = true
    let url = ''
    try { url = new URL(src, this.baseURI).href } catch { /* fails below */ }
    const own = url.startsWith(new URL('/', this.baseURI).href)
    ;(own && doc._read ? doc._read(url) : Promise.reject(new Error(`Only scripts of the app can be loaded, not ${src}`)))
      .then(bytes => { run(new TextDecoder().decode(bytes)); dispatch(this, new Event('load')) }, e => { console.error(e.message); dispatch(this, new Event('error')) })
  }
  get text() { return this.textContent ?? '' }
  set text(v: string) { this.textContent = v }
  get src() { const raw = this.getAttribute('src'); try { return raw === null ? '' : new URL(raw, this.baseURI).href } catch { return raw! } }
  set src(v: string) { this.setAttribute('src', v) }
}
reflect(HTMLScriptElement.prototype, 'type integrity crossOrigin charset', 'async defer noModule')
add('HTMLScriptElement', 'script', HTMLScriptElement)

export class HTMLImageElement extends HTMLElement {
  naturalWidth = 0; naturalHeight = 0; complete = true
  /** Decoded pixels for canvas, made by packages/canvas */
  __bitmap: any = null
  _waiting: { resolve(): void; reject(e: any): void }[] = []
  _turn = 0
  get src() { const raw = this.getAttribute('src'); try { return raw === null ? '' : new URL(raw, this.baseURI).href } catch { return raw! } }
  set src(v: string) { this.setAttribute('src', v) }
  get currentSrc() { return this.src }
  get width() { return parseInt(this.getAttribute('width') ?? '') || this.clientWidth || this.naturalWidth }
  set width(v: number) { this.setAttribute('width', String(v)) }
  get height() { return parseInt(this.getAttribute('height') ?? '') || this.clientHeight || this.naturalHeight }
  set height(v: number) { this.setAttribute('height', String(v)) }
  _attrChanged(name: string, old: string | null, value: string | null) { super._attrChanged(name, old, value); if (name === 'src') this._load() }
  /** Reads the bytes to know the size. The core loads the file again to draw it. */
  _load() {
    const turn = ++this._turn, doc = this.ownerDocument, src = this.src
    this.naturalWidth = this.naturalHeight = 0; this.__bitmap = null; this.complete = !src
    if (!src || !doc._read) return
    const end = (ok: boolean, e?: unknown) => {
      if (turn !== this._turn) return
      this.complete = true
      for (const w of this._waiting.splice(0)) ok ? w.resolve() : w.reject(new DOMException('The source image cannot be decoded.', 'EncodingError'))
      dispatch(this, new Event(ok ? 'load' : 'error', { isTrusted: true }))
    }
    doc._read(src).then(async bytes => {
      const size = imageSize(bytes), decode = doc.defaultView?.__dominion?.decodeImage
      if (decode) { const b = await decode(bytes); if (turn !== this._turn) return; this.__bitmap = b; this.naturalWidth = b.width; this.naturalHeight = b.height }
      else if (!size) throw new Error('unknown image format')
      else if (turn === this._turn) [this.naturalWidth, this.naturalHeight] = size
      end(true)
    }).catch(e => end(false, e))
  }
  decode(): Promise<void> { return this.complete ? this.naturalWidth ? Promise.resolve() : Promise.reject(new DOMException('The source image cannot be decoded.', 'EncodingError')) : new Promise((resolve, reject) => this._waiting.push({ resolve, reject })) }
}
reflect(HTMLImageElement.prototype, 'alt srcset sizes loading decoding crossOrigin referrerPolicy useMap fetchPriority')
add('HTMLImageElement', 'img', HTMLImageElement)
/** Width and height from the head of a PNG, GIF, JPEG, WebP or SVG file. */
export function imageSize(buffer: ArrayBuffer): [number, number] | null {
  const v = new DataView(buffer), n = v.byteLength
  if (n < 12) return null
  if (v.getUint32(0) === 0x89504e47 && n >= 24) return [v.getUint32(16), v.getUint32(20)]
  if (v.getUint32(0) >>> 8 === 0x474946) return [v.getUint16(6, true), v.getUint16(8, true)]
  if (v.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < n;) {
      const mark = v.getUint16(i)
      if (mark >= 0xffc0 && mark <= 0xffcf && mark !== 0xffc4 && mark !== 0xffc8 && mark !== 0xffcc) return [v.getUint16(i + 7), v.getUint16(i + 5)]
      i += 2 + v.getUint16(i + 2)
    }
    return null
  }
  if (v.getUint32(8) === 0x57454250 && n >= 30) {
    const kind = v.getUint32(12)
    if (kind === 0x56503858) return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)]
    if (kind === 0x5650384c) { const b = v.getUint32(21, true); return [1 + (b & 0x3fff), 1 + (b >>> 14 & 0x3fff)] }
    return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff]
  }
  const svg = /<svg\b[^>]*>/.exec(new TextDecoder().decode(buffer.slice(0, 4096)))?.[0]
  if (!svg) return null
  const num = (k: string) => parseFloat(new RegExp(`\\s${k}=["']([\\d.]+)(?:px)?["']`).exec(svg)?.[1] ?? ''), box = /viewBox=["']([^"']+)/.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number)
  const w = num('width') || box?.[2] || 300
  return [w, num('height') || (box ? w * box[3] / box[2] : 150)]
}

/** packages/canvas does the drawing. Without it getContext returns null. */
export class HTMLCanvasElement extends HTMLElement {
  _host: any = null
  _made() { return this._host ??= this.ownerDocument.defaultView?.__dominion?.canvas?.(this) ?? null }
  get width() { return this._host?.width ?? parse(this.getAttribute('width'), 300) }
  set width(v: number) { this.setAttribute('width', String(v)) }
  get height() { return this._host?.height ?? parse(this.getAttribute('height'), 150) }
  set height(v: number) { this.setAttribute('height', String(v)) }
  setAttribute(name: string, v: any) {
    super.setAttribute(name, v)
    // Setting the same size again clears the canvas, too.
    if (this._host && (name === 'width' || name === 'height')) this._host[name] = parse(String(v), name === 'width' ? 300 : 150)
  }
  getContext(type: string, attrs?: any) {
    const had = this._host, host = this._made()
    if (!had && host) this._attrChanged('', null, '')
    return host?.getContext(type, attrs) ?? null
  }
  toDataURL(type?: string, q?: number) { return this._made()?.toDataURL(type, q) ?? 'data:,' }
  toBlob(fn: (b: any) => void, type?: string, q?: number) { const h = this._made(); if (h) h.toBlob(fn, type, q); else setTimeout(() => fn(null), 0) }
  transferControlToOffscreen() { return this._made()?.transferControlToOffscreen() }
}
const parse = (s: string | null, or: number) => { const n = parseInt(s ?? ''); return n >= 0 ? n : or }
add('HTMLCanvasElement', 'canvas', HTMLCanvasElement)

/** There is no media playback yet. */
export class HTMLMediaElement extends HTMLElement {
  _muted: boolean | null = null
  volume = 1; currentTime = 0; playbackRate = 1; paused = true; ended = false; readyState = 0; networkState = 0; duration = NaN; seeking = false; error = null; srcObject = null; buffered = { length: 0 }
  get muted() { return this._muted ?? this.hasAttribute('muted') }
  set muted(v: boolean) { this._muted = !!v }
  play() { return Promise.reject(new DOMException('Dominion has no media playback yet.', 'NotSupportedError')) }
  pause() {}
  load() {}
  canPlayType() { return '' }
}
reflect(HTMLMediaElement.prototype, 'src preload crossOrigin poster', 'autoplay loop controls playsInline')
Object.defineProperty(HTMLMediaElement.prototype, 'defaultMuted', { get(this: any) { return this.hasAttribute('muted') }, set(this: any, v) { this.toggleAttribute('muted', !!v) } })
classes.HTMLMediaElement = HTMLMediaElement
add('HTMLVideoElement', 'video', class extends HTMLMediaElement { videoWidth = 0; videoHeight = 0 })
add('HTMLAudioElement', 'audio', class extends HTMLMediaElement {})

// ---- SVG ----

export class SVGGraphicsElement extends SVGElement {
  /** In the element's own coordinates. For a group, of everything in it. */
  getBBox(): DOMRect {
    const boxes: number[][] = []
    const walk = (el: Element) => { const d = pathOf(el); if (d) { const b = bounds(d); if (b) boxes.push(b) } for (const c of el.children) if (!/^(defs|clipPath|mask|symbol)$/.test(c.localName)) walk(c) }
    walk(this)
    if (!boxes.length) return new DOMRect()
    const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]))
    return new DOMRect(x, y, Math.max(...boxes.map(b => b[2])) - x, Math.max(...boxes.map(b => b[3])) - y)
  }
  /** From the svg's coordinates to the window's. Transforms on groups in between are left out. */
  getScreenCTM() {
    const svg = this.localName === 'svg' ? this as Element : this.ownerSVGElement
    if (!svg) return null
    const r = svg.getBoundingClientRect(), v = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
    const [x, y, w, h] = v.length === 4 ? v : [0, 0, r.width, r.height], s = Math.min(r.width / w, r.height / h) || 1
    return matrix(s, 0, 0, s, r.x + (r.width - w * s) / 2 - x * s, r.y + (r.height - h * s) / 2 - y * s)
  }
  getCTM() { return this.getScreenCTM() }
}
const matrix = (a: number, b: number, c: number, d: number, e: number, f: number): any => ({ a, b, c, d, e, f, inverse() { const k = a * d - b * c; return matrix(d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k) } })
export class SVGGeometryElement extends SVGGraphicsElement {
  _lines() { return segments(pathOf(this) ?? '') }
  getTotalLength() { return this._lines().length }
  getPointAtLength(at: number) { return new DOMPoint(...pointAt(this._lines(), at)) }
}
const svg = (name: string, tags: string, Base: any) => { const cls = class extends Base {}; Object.defineProperty(cls, 'name', { value: name }); classes[name] = cls; for (const t of tags.split(' ')) SVG_TAGS[t] = cls as any }
classes.SVGGraphicsElement = SVGGraphicsElement; classes.SVGGeometryElement = SVGGeometryElement
svg('SVGSVGElement', 'svg', class extends SVGGraphicsElement { createSVGPoint() { return new DOMPoint() } createSVGRect() { return new DOMRect() } })
svg('SVGGElement', 'g', SVGGraphicsElement)
for (const n of ['Path', 'Circle', 'Ellipse', 'Rect', 'Line', 'Polygon', 'Polyline']) svg(`SVG${n}Element`, n.toLowerCase(), SVGGeometryElement)
svg('SVGTextElement', 'text', SVGGraphicsElement); svg('SVGTSpanElement', 'tspan', SVGGraphicsElement); svg('SVGUseElement', 'use', SVGGraphicsElement); svg('SVGImageElement', 'image', SVGGraphicsElement); svg('SVGForeignObjectElement', 'foreignObject', SVGGraphicsElement)
svg('SVGDefsElement', 'defs', SVGGraphicsElement); svg('SVGLinearGradientElement', 'linearGradient', SVGElement); svg('SVGRadialGradientElement', 'radialGradient', SVGElement); svg('SVGStopElement', 'stop', SVGElement); svg('SVGClipPathElement', 'clipPath', SVGElement); svg('SVGMaskElement', 'mask', SVGElement)
export type { NodeList }
export { listOf }
