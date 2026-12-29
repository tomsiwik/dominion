import { formatColor, parseColor, type Rgba } from './color.ts'
import { ImageData, sourceOf } from './image.ts'
import { flushAll, flushLater, gfx } from './native.ts'
import { aligns, baselines, caps, composites, joins, Op } from './ops.ts'
import { multiply, Path2D, PathSink, toMatrix, type Matrix } from './path.ts'

// One stream for all canvases, so that drawing one into another keeps its order.
const stream = new Float64Array(16384)
let used = 0, strings: string[] = [], selected = 0
export function flush2d(): void {
  if (!used) return
  const n = used, s = strings
  used = 0; strings = []; selected = 0
  gfx.draw(stream, n, s)
}
function room(n: number) {
  if (used + n > stream.length) flush2d()
  if (!used) flushLater(flush2d)
}
function put(canvas: number, ops: ArrayLike<number>) {
  if (ops.length + 2 > stream.length) return putLong(canvas, ops)
  room(ops.length + 2)
  if (selected !== canvas) { stream[used++] = Op.Select; stream[used++] = selected = canvas }
  for (let i = 0; i < ops.length; i++) stream[used++] = ops[i]
}
/** More than the stream holds: only a Path2D or a gradient can be. It goes on its own. */
function putLong(canvas: number, ops: ArrayLike<number>) {
  flush2d()
  const all = new Float64Array(ops.length + 2)
  all[0] = Op.Select; all[1] = canvas; all.set(ops, 2)
  gfx.draw(all, all.length, [])
}
const str = (s: string) => strings.push(s) - 1

let lastPaint = 0
/** Unique in the process: the window's id, then a count. */
const paintId = () => (globalThis as any).__dominion.ctx * 2 ** 32 + ++lastPaint
const freedPaints = new FinalizationRegistry<number>(id => { room(2); stream[used++] = Op.FreePaint; stream[used++] = id })

export class CanvasGradient {
  _id = paintId(); _kind: number; _p: number[]; _stops: [number, Rgba][] = []; _sent = false
  constructor(kind: number, p: number[]) { this._kind = kind; this._p = [...p, 0, 0, 0].slice(0, 6); freedPaints.register(this, this._id) }
  addColorStop(offset: number, color: string) {
    if (!(offset >= 0 && offset <= 1)) throw new DOMException(`The provided value (${offset}) is outside the range (0.0, 1.0).`, 'IndexSizeError')
    const c = parseColor(String(color))
    if (!c) throw new DOMException(`The value provided ('${color}') could not be parsed as a color.`, 'SyntaxError')
    let at = this._stops.length
    while (at && this._stops[at - 1][0] > offset) at--
    this._stops.splice(at, 0, [offset, c])
    this._sent = false
  }
  _send(canvas: number) {
    if (this._sent) return
    this._sent = true
    const s = this._stops.length === 1 ? [this._stops[0], this._stops[0]] : this._stops
    put(canvas, [Op.Gradient, this._id, this._kind, ...this._p, s.length, ...s.flatMap(([o, c]) => [o, ...c])])
  }
}
export class CanvasPattern {
  _id = paintId(); _image: number; _repeat: number; _m: Matrix = [1, 0, 0, 1, 0, 0]; _sent = false
  constructor(image: number, repeat: number) { this._image = image; this._repeat = repeat; freedPaints.register(this, this._id) }
  setTransform(m?: DOMMatrix2DInit) { this._m = toMatrix(m); this._sent = false }
  _send(canvas: number) {
    if (this._sent) return
    this._sent = true
    put(canvas, [Op.Pattern, this._id, this._image, this._repeat, ...this._m])
  }
}

const initial = {
  m: [1, 0, 0, 1, 0, 0] as Matrix, fillStyle: '#000000' as string | CanvasGradient | CanvasPattern, strokeStyle: '#000000' as string | CanvasGradient | CanvasPattern,
  globalAlpha: 1, globalCompositeOperation: 'source-over', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, dash: [] as number[], lineDashOffset: 0,
  shadowColor: 'rgba(0, 0, 0, 0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, imageSmoothingEnabled: true, imageSmoothingQuality: 'low', filter: 'none',
  font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', direction: 'ltr', letterSpacing: '0px', wordSpacing: '0px', fontKerning: 'auto',
  fontStretch: 'normal', fontVariantCaps: 'normal', textRendering: 'auto',
}
type State = typeof initial

const weights: Record<string, number> = { normal: 400, bold: 700, lighter: 300, bolder: 700 }
const sizes: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 }
const fonts = new Map<string, { native: string; css: string; size: number } | null>()
function parseFont(css: string) {
  let f = fonts.get(css)
  if (f !== undefined) return f
  const m = /^\s*(.*?)\s*(?:^|\s)((?:\d*\.)?\d+(px|pt|em|rem|%|in|cm|mm|pc|q)|(?:xx?-)?small|medium|(?:xx?-)?large)\s*(?:\/\s*[\w.%]+)?\s+(\S.*?)\s*$/i.exec(css)
  f = null
  if (m) {
    const words = m[1].toLowerCase().split(/\s+/).filter(Boolean)
    let italic = '', weight = 400, rest = '', ok = true
    for (const w of words) {
      if (w === 'italic' || w === 'oblique') italic = w
      else if (w in weights || /^[1-9]\d{0,2}$|^1000$/.test(w)) weight = weights[w] ?? +w
      else if (/^(small-caps|(ultra-|extra-|semi-)?(condensed|expanded))$/.test(w)) rest += w + ' '
      else ok = false
    }
    const unit: Record<string, number> = { px: 1, pt: 4 / 3, em: 10, rem: 16, '%': .1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pc: 16, q: 96 / 101.6 }
    const size = m[3] ? parseFloat(m[2]) * unit[m[3].toLowerCase()] : sizes[m[2].toLowerCase()]
    const families = m[4].match(/"[^"]*"|'[^']*'|[^,]+/g)!.map(x => x.trim()).filter(Boolean)
    if (ok) f = {
      size, native: [italic ? 1 : 0, weight, size, families.map(x => x.replace(/^["']|["']$/g, '').replace(/[|,]/g, '')).join(',')].join('|'),
      css: [italic, rest.trim(), weight === 700 ? 'bold' : weight === 400 ? '' : weight, +size.toFixed(4) + 'px', families.map(x => x.replace(/^'(.*)'$/, '"$1"')).join(', ')].filter(Boolean).join(' '),
    }
  }
  if (fonts.size > 1000) fonts.clear()
  fonts.set(css, f)
  return f
}

/** Turns a CSS filter list into what canvas2d.m reads, or null when it is not valid. */
function parseFilter(css: string): string | null {
  if (css === 'none') return ''
  const out: string[] = []
  const rest = css.replace(/([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)\s*/gi, (_, name: string, arg: string) => {
    name = name.toLowerCase(); arg = arg.trim()
    const v = parseFloat(arg), amount = arg === '' ? 1 : arg.endsWith('%') ? v / 100 : v
    if (name === 'blur') out.push(`blur,${v || 0}`)
    else if (name === 'hue-rotate') out.push(`hue-rotate,${arg.endsWith('turn') ? v * 2 * Math.PI : arg.endsWith('grad') ? v * Math.PI / 200 : arg.endsWith('rad') ? v : v * Math.PI / 180 || 0}`)
    else if (name === 'drop-shadow') {
      const color = /(?:^|\s)(#\w+|[a-z]+\([^)]*\)|[a-z]+)/i.exec(arg)?.[1], n = (color ? arg.replace(color, '') : arg).trim().split(/\s+/).map(parseFloat)
      out.push(['drop-shadow', n[0] || 0, n[1] || 0, n[2] || 0, ...(parseColor(color ?? 'black') ?? [0, 0, 0, 1])].join(','))
    } else if (/^(brightness|contrast|saturate)$/.test(name)) out.push(`${name},${amount}`)
    else if (/^(grayscale|sepia|invert|opacity)$/.test(name)) out.push(`${name},${Math.min(1, amount)}`)
    else return '?'
    return ''
  })
  return rest.trim() || out.some(s => s.includes('NaN')) ? null : out.join(';')
}

export class TextMetrics {
  width!: number; actualBoundingBoxLeft!: number; actualBoundingBoxRight!: number; actualBoundingBoxAscent!: number; actualBoundingBoxDescent!: number
  fontBoundingBoxAscent!: number; fontBoundingBoxDescent!: number; emHeightAscent!: number; emHeightDescent!: number
  hangingBaseline!: number; alphabeticBaseline!: number; ideographicBaseline!: number
}
const metricNames = ['width', 'actualBoundingBoxLeft', 'actualBoundingBoxRight', 'actualBoundingBoxAscent', 'actualBoundingBoxDescent', 'fontBoundingBoxAscent',
  'fontBoundingBoxDescent', 'emHeightAscent', 'emHeightDescent', 'hangingBaseline', 'alphabeticBaseline', 'ideographicBaseline'] as const

const white = /[\t\n\f\r\v]/g
const finite = (...n: number[]) => n.every(Number.isFinite)

export class CanvasRenderingContext2D extends PathSink {
  readonly canvas: any
  _id: number; _s: State = { ...initial, m: [...initial.m] }; _stack: State[] = []; _attrs: any
  constructor(canvas: any, id: number, attrs: any = {}) {
    super()
    this.canvas = canvas; this._id = id
    this._attrs = { alpha: attrs?.alpha !== false, colorSpace: 'srgb', desynchronized: false, willReadFrequently: !!attrs?.willReadFrequently }
    gfx.start2d(id, !this._attrs.alpha)
    if (!this._attrs.alpha) this._black()
  }
  /** Without alpha a canvas starts out black. */
  _black() { this._send(Op.FillRect, 0, 0, 1e6, 1e6) }
  put(...n: number[]) { put(this._id, n) }
  _send(...n: number[]) { put(this._id, n) }
  _string(op: number, s: string, ...n: number[]) {
    room(n.length + 4) // before the string gets its number, since a flush starts a new list
    put(this._id, [op, str(s), ...n])
  }
  getContextAttributes() { return { ...this._attrs } }
  isContextLost() { return false }

  save() { this._stack.push({ ...this._s }); this._send(Op.Save) }
  restore() { const s = this._stack.pop(); if (s) { this._s = s; this._send(Op.Restore) } }
  reset() { this._s = { ...initial }; this._stack = []; this._send(Op.Reset); if (!this._attrs.alpha) this._black() }

  _set(m: Matrix) { this._s.m = m; this._send(Op.Transform, ...m) }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) { if (finite(a, b, c, d, e, f)) this._set(multiply(this._s.m, [a, b, c, d, e, f])) }
  setTransform(a?: any, b?: number, c?: number, d?: number, e?: number, f?: number) {
    const m = typeof a === 'number' ? [a, b!, c!, d!, e!, f!] as Matrix : toMatrix(a)
    if (finite(...m)) this._set(m)
  }
  resetTransform() { this._set([1, 0, 0, 1, 0, 0]) }
  translate(x: number, y: number) { this.transform(1, 0, 0, 1, x, y) }
  scale(x: number, y: number) { this.transform(x, 0, 0, y, 0, 0) }
  rotate(r: number) { this.transform(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0) }
  getTransform(): any {
    const [a, b, c, d, e, f] = this._s.m, D = (globalThis as any).DOMMatrix
    return D ? new D([a, b, c, d, e, f]) : { a, b, c, d, e, f, m11: a, m12: b, m21: c, m22: d, m41: e, m42: f, is2D: true, isIdentity: a === 1 && !b && !c && d === 1 && !e && !f }
  }

  _style(key: 'fillStyle' | 'strokeStyle', color: number, paint: number, v: any) {
    if (v instanceof CanvasGradient || v instanceof CanvasPattern) { v._send(this._id); this._s[key] = v; this._send(paint, v._id); return }
    const s = String(v)
    if (s === this._s[key]) return
    const c = parseColor(s)
    if (c) { this._s[key] = formatColor(c); this._send(color, ...c) }
  }
  get fillStyle(): any { return this._s.fillStyle }
  set fillStyle(v: any) { this._style('fillStyle', Op.FillColor, Op.FillPaint, v) }
  get strokeStyle(): any { return this._s.strokeStyle }
  set strokeStyle(v: any) { this._style('strokeStyle', Op.StrokeColor, Op.StrokePaint, v) }
  get globalAlpha() { return this._s.globalAlpha }
  set globalAlpha(v) { v = +v; if (v >= 0 && v <= 1 && v !== this._s.globalAlpha) this._send(Op.Alpha, this._s.globalAlpha = v) }
  _pick(key: 'globalCompositeOperation' | 'lineCap' | 'lineJoin', list: string[], op: number, v: string) {
    const i = list.indexOf(v)
    if (i >= 0 && this._s[key] !== v) { this._s[key] = v; this._send(op, i) }
  }
  get globalCompositeOperation() { return this._s.globalCompositeOperation }
  set globalCompositeOperation(v) { this._pick('globalCompositeOperation', composites, Op.Composite, v) }
  get lineCap() { return this._s.lineCap }
  set lineCap(v) { this._pick('lineCap', caps, Op.Cap, v) }
  get lineJoin() { return this._s.lineJoin }
  set lineJoin(v) { this._pick('lineJoin', joins, Op.Join, v) }
  get lineWidth() { return this._s.lineWidth }
  set lineWidth(v) { v = +v; if (v > 0 && v < Infinity && v !== this._s.lineWidth) this._send(Op.LineWidth, this._s.lineWidth = v) }
  get miterLimit() { return this._s.miterLimit }
  set miterLimit(v) { v = +v; if (v > 0 && v < Infinity) this._send(Op.Miter, this._s.miterLimit = v) }
  setLineDash(v: number[]) {
    v = Array.from(v, Number)
    if (v.some(n => !(n >= 0 && n < Infinity))) return
    if (v.length % 2) v = [...v, ...v]
    this._s.dash = v
    // CoreGraphics takes no pattern of only zeros, which means a solid line.
    const send = v.some(n => n > 0) ? v : []
    this._send(Op.Dash, send.length, ...send)
  }
  getLineDash() { return [...this._s.dash] }
  get lineDashOffset() { return this._s.lineDashOffset }
  set lineDashOffset(v) { v = +v; if (finite(v)) this._send(Op.DashOffset, this._s.lineDashOffset = v) }

  _shadow() { const s = this._s; this._send(Op.Shadow, ...parseColor(s.shadowColor)!, s.shadowBlur, s.shadowOffsetX, s.shadowOffsetY) }
  get shadowColor() { return this._s.shadowColor }
  set shadowColor(v) { const c = parseColor(String(v)); if (c) { this._s.shadowColor = formatColor(c); this._shadow() } }
  get shadowBlur() { return this._s.shadowBlur }
  set shadowBlur(v) { v = +v; if (v >= 0 && v < Infinity) { this._s.shadowBlur = v; this._shadow() } }
  get shadowOffsetX() { return this._s.shadowOffsetX }
  set shadowOffsetX(v) { v = +v; if (finite(v)) { this._s.shadowOffsetX = v; this._shadow() } }
  get shadowOffsetY() { return this._s.shadowOffsetY }
  set shadowOffsetY(v) { v = +v; if (finite(v)) { this._s.shadowOffsetY = v; this._shadow() } }
  _smooth() { const s = this._s; this._send(Op.Smoothing, s.imageSmoothingEnabled ? 1 + ['low', 'medium', 'high'].indexOf(s.imageSmoothingQuality) : 0) }
  get imageSmoothingEnabled() { return this._s.imageSmoothingEnabled }
  set imageSmoothingEnabled(v) { this._s.imageSmoothingEnabled = !!v; this._smooth() }
  get imageSmoothingQuality() { return this._s.imageSmoothingQuality }
  set imageSmoothingQuality(v) { if (['low', 'medium', 'high'].includes(v)) { this._s.imageSmoothingQuality = v; this._smooth() } }
  get filter() { return this._s.filter }
  set filter(v) { v = String(v); const f = parseFilter(v); if (f !== null) { this._s.filter = v; this._string(Op.Filter, f) } }

  get font() { return this._s.font }
  set font(v) { v = String(v); const f = parseFont(v); if (f && f.css !== this._s.font) { this._s.font = f.css; this._string(Op.Font, f.native) } }
  _text() {
    const s = this._s, size = parseFont(s.font)?.size ?? 10
    const px = (v: string) => parseFloat(v) * (/r?em$/.test(v) ? v.endsWith('rem') ? 16 : size : 1) || 0
    this._send(Op.TextStyle, aligns.indexOf(s.textAlign), baselines.indexOf(s.textBaseline), +(s.direction === 'rtl'), px(s.letterSpacing), px(s.wordSpacing), +(s.fontKerning !== 'none'))
  }
  get textAlign() { return this._s.textAlign }
  set textAlign(v) { if (aligns.includes(v)) { this._s.textAlign = v; this._text() } }
  get textBaseline() { return this._s.textBaseline }
  set textBaseline(v) { if (baselines.includes(v)) { this._s.textBaseline = v; this._text() } }
  get direction() { return this._s.direction }
  set direction(v) { if (v === 'inherit') v = 'ltr'; if (v === 'ltr' || v === 'rtl') { this._s.direction = v; this._text() } }
  get letterSpacing() { return this._s.letterSpacing }
  set letterSpacing(v) { if (/^-?[\d.]+(px|r?em)$/.test(v)) { this._s.letterSpacing = v; this._text() } }
  get wordSpacing() { return this._s.wordSpacing }
  set wordSpacing(v) { if (/^-?[\d.]+(px|r?em)$/.test(v)) { this._s.wordSpacing = v; this._text() } }
  get fontKerning() { return this._s.fontKerning }
  set fontKerning(v) { if (['auto', 'normal', 'none'].includes(v)) { this._s.fontKerning = v; this._text() } }
  /** Kept but without effect. */
  get fontStretch() { return this._s.fontStretch }
  set fontStretch(v) { this._s.fontStretch = v }
  get fontVariantCaps() { return this._s.fontVariantCaps }
  set fontVariantCaps(v) { this._s.fontVariantCaps = v }
  get textRendering() { return this._s.textRendering }
  set textRendering(v) { this._s.textRendering = v }

  fillText(text: string, x: number, y: number, max?: number) { if (finite(x, y)) this._string(Op.FillText, String(text).replace(white, ' '), x, y, max === undefined ? -1 : Math.max(0, max)) }
  strokeText(text: string, x: number, y: number, max?: number) { if (finite(x, y)) this._string(Op.StrokeText, String(text).replace(white, ' '), x, y, max === undefined ? -1 : Math.max(0, max)) }
  measureText(text: string): TextMetrics {
    flushAll()
    const v = gfx.measure(this._id, String(text).replace(white, ' ')), m = new TextMetrics()
    metricNames.forEach((name, i) => { m[name] = v[i] })
    return m
  }

  beginPath() { this._send(Op.Begin) }
  /** Runs `then` with the Path2D as the current path, if there is one. */
  _with(path: Path2D | undefined, then: () => void) {
    if (!path) return then()
    this._send(Op.PushPath)
    put(this._id, path._ops)
    then()
    this._send(Op.PopPath)
  }
  fill(a?: Path2D | string, b?: string) { const p = a instanceof Path2D ? a : undefined; this._with(p, () => this._send(Op.Fill, +((p ? b : a) === 'evenodd'))) }
  stroke(p?: Path2D) { this._with(p, () => this._send(Op.Stroke)) }
  clip(a?: Path2D | string, b?: string) { const p = a instanceof Path2D ? a : undefined; this._with(p, () => this._send(Op.Clip, +((p ? b : a) === 'evenodd'))) }
  _hit(p: Path2D | undefined, stroke: boolean, evenodd: boolean, x: number, y: number) {
    let hit = false
    if (finite(x, y)) this._with(p, () => { flushAll(); hit = gfx.hit(this._id, stroke, evenodd, x, y) })
    return hit
  }
  isPointInPath(...a: any[]) { const p = a[0] instanceof Path2D ? a.shift() : undefined; return this._hit(p, false, a[2] === 'evenodd', a[0], a[1]) }
  isPointInStroke(...a: any[]) { const p = a[0] instanceof Path2D ? a.shift() : undefined; return this._hit(p, true, false, a[0], a[1]) }
  drawFocusIfNeeded() {}

  fillRect(x: number, y: number, w: number, h: number) { if (finite(x, y, w, h)) this._send(Op.FillRect, x, y, w, h) }
  strokeRect(x: number, y: number, w: number, h: number) { if (finite(x, y, w, h)) this._send(Op.StrokeRect, x, y, w, h) }
  clearRect(x: number, y: number, w: number, h: number) { if (finite(x, y, w, h)) this._send(Op.ClearRect, x, y, w, h) }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number) { return new CanvasGradient(0, [x0, y0, x1, y1]) }
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
    if (r0 < 0 || r1 < 0) throw new DOMException('The radius provided is negative.', 'IndexSizeError')
    return new CanvasGradient(1, [x0, y0, r0, x1, y1, r1])
  }
  createConicGradient(angle: number, x: number, y: number) { return new CanvasGradient(2, [angle, x, y]) }
  createPattern(image: any, repeat: string | null) {
    const kind = { '': 3, repeat: 3, 'repeat-x': 1, 'repeat-y': 2, 'no-repeat': 0 }[repeat ?? '']
    if (kind === undefined) throw new DOMException(`The provided type ('${repeat}') is not one of 'repeat', 'no-repeat', 'repeat-x', or 'repeat-y'.`, 'SyntaxError')
    const s = sourceOf(image)
    if (!s) return null
    if (image._host?.kind === 'webgl') flushAll()
    const p = new CanvasPattern(s.handle, kind)
    p._send(this._id) // now: the image may change later
    return p
  }

  drawImage(image: any, ...n: number[]) {
    const s = sourceOf(image)
    if (!s || !finite(...n)) return
    let [sx, sy, sw, sh, dx, dy, dw, dh] = n.length === 2 ? [0, 0, s.w, s.h, n[0], n[1], s.w, s.h] : n.length === 4 ? [0, 0, s.w, s.h, ...n] : n
    if (n.length !== 2 && n.length !== 4 && n.length !== 8) throw new TypeError(`Failed to execute 'drawImage': Valid arities are: [3, 5, 9], but ${n.length + 1} arguments provided.`)
    if (!sw || !sh || !dw || !dh) return
    if (sw < 0) { sx += sw; sw = -sw }
    if (sh < 0) { sy += sh; sh = -sh }
    if (dw < 0) { dx += dw; dw = -dw }
    if (dh < 0) { dy += dh; dh = -dh }
    const other = image._host?.kind && image._host.kind !== '2d' // WebGL and WebGPU have streams of their own
    if (other) flushAll()
    this._send(Op.Image, s.handle, sx, sy, sw, sh, dx, dy, dw, dh)
    if (other) flush2d()
  }

  createImageData(a: number | ImageData, b?: number) { return typeof a === 'object' ? new ImageData(a.width, a.height) : new ImageData(Math.abs(a), Math.abs(b!)) }
  getImageData(x: number, y: number, w: number, h: number) {
    if (w < 0) { x += w; w = -w }
    if (h < 0) { y += h; h = -h }
    const d = new ImageData(w, h)
    flushAll()
    gfx.read(this._id, Math.trunc(x), Math.trunc(y), d.width, d.height, d.data)
    return d
  }
  putImageData(d: ImageData, x: number, y: number, dx = 0, dy = 0, dw = d.width, dh = d.height) {
    if (dw < 0) { dx += dw; dw = -dw }
    if (dh < 0) { dy += dh; dh = -dh }
    flushAll()
    gfx.write(this._id, d.data, d.width, d.height, Math.trunc(x), Math.trunc(y), dx, dy, dw, dh)
  }
}
