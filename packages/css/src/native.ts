import type { Edges, NativeStyle, Rgba } from '@dominion/protocol'
import type { Computed } from './runtime.ts'
import type { Box, Native, Tok } from './types.ts'
import { color, type Context, length, split } from './value.ts'

const SIDES = ['top', 'right', 'bottom', 'left'] as const
const names = (f: (side: string) => string) => SIDES.map(f)
const PADDING = names(x => `padding-${x}`), MARGIN = names(x => `margin-${x}`)
const BORDER_WIDTH = names(x => `border-${x}-width`), BORDER_STYLE = names(x => `border-${x}-style`), BORDER_COLOR = names(x => `border-${x}-color`)
const RADIUS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(x => `border-${x}-radius`)
const ALIGN: Record<string, NativeStyle['align']> = {
  start: 'start', 'flex-start': 'start', 'self-start': 'start', center: 'center', end: 'end', 'flex-end': 'end', 'self-end': 'end',
  stretch: 'stretch', normal: 'stretch', baseline: 'baseline',
}
const JUSTIFY: Record<string, NativeStyle['justify']> = {
  center: 'center', end: 'end', 'flex-end': 'end', right: 'end', 'space-between': 'between', 'space-around': 'around', 'space-evenly': 'evenly',
}
const HUG = new Set<unknown>(['fit-content', 'max-content', 'min-content', '-webkit-fit-content'])
const FILL = new Set<unknown>(['stretch', '-webkit-fill-available'])

export function native(c: Computed, box: Box, shared: Context): Native {
  const raw = c.raw, first = (k: string): Tok | undefined => raw[k]?.[0]
  const cx: Context = { ...shared, fs: c.fs, rem: c.rem, pct: NaN, usedViewport: false }
  const s: NativeStyle = {}
  const out: Native = { display: c.display, s, run: { fg: c.fg, fs: round(c.fs), fw: c.fw }, box }
  const span = Math.min(columnSpan(raw, box.cols), box.cols ?? 1)
  if (span > 1) s.span = span
  // For a grid child the box holds the width of one column.
  const pw = box.parentWidth === null ? null : box.parentWidth * span + (box.gap ?? 0) * (span - 1), ph = box.parentHeight
  /** A length against the given percentage base. NaN when unset, a keyword, or a percentage of an unknown size. */
  const len = (k: string, pct: number | null) => { cx.pct = pct ?? NaN; return length(first(k), cx) }
  const paint = (t: Tok | undefined, of = c) => { const v = color(t, of.fg, cx); return Number.isNaN(v) ? 0 : v }
  const edges = (f: (side: number) => number): Edges => [0, 1, 2, 3].map(i => round(f(i) || 0)) as Edges

  // Text
  if (c.mono) { s.mono = true; out.run.mono = true }
  if (c.serif) s.serif = true
  if (c.ls) s.ls = round(c.ls)
  if (c.underline) out.run.underline = true
  s.fg = c.fg; s.fs = round(c.fs); s.fw = c.fw
  if (c.lh) s.lh = round(c.lhPoints ? c.lh : c.lh * c.fs)
  if (c.ta === 'center') s.ta = 'center'
  else if (c.ta === 'right' || c.ta === 'end') s.ta = 'right'
  if (c.transform !== 'none' && c.transform) out.transform = c.transform as Native['transform']
  if (c.ws !== 'normal' && c.ws) out.ws = c.ws as Native['ws']
  if (c.display === 'list-item' && c.list !== 'none') out.list = c.list

  // Paint
  const bg = paint(first('background-color'))
  if (bg & 255) { s.bg = bg; out.run.bg = bg }
  const grad = gradient(raw['background-image'], t => paint(t), cx)
  if (grad) s.grad = grad
  const shadow = largestShadow(raw['box-shadow'], t => color(t, c.fg, cx), cx)
  if (shadow) s.shadow = shadow
  const bw = edges(x => {
    const style = first(BORDER_STYLE[x]), w = first(BORDER_WIDTH[x])
    return !style || style === 'none' || style === 'hidden' ? 0 : w === undefined || w === 'medium' ? 3 : w === 'thin' ? 1 : w === 'thick' ? 5 : len(BORDER_WIDTH[x], null)
  })
  const borderColor = (of: Computed, x: number) => paint(of.raw[BORDER_COLOR[x]]?.[0] ?? 'currentcolor', of)
  if (bw.some(Boolean)) {
    const colors = SIDES.map((_, i) => borderColor(c, i)) as [Rgba, Rgba, Rgba, Rgba]
    const visible = colors[bw.findIndex(Boolean)]
    if (!colors.every((x, i) => !bw[i] || x === visible)) out.sides = { w: bw, color: colors }
    else {
      s.border = visible
      if (bw.every(w => w === bw[0])) s.borderW = bw[0]
      else s.borderSides = bw
    }
  }
  if (c.hover) {
    const h = c.hover, hbg = paint(h.raw['background-color']?.[0], h)
    if (hbg !== bg) s.hoverBg = hbg
    if (h.fg !== c.fg) s.hoverFg = h.fg
    if (s.border !== undefined) { const b = borderColor(h, bw.findIndex(Boolean)); if (b !== s.border) s.hoverBorder = b }
  }
  const opacity = c.hidden ? 0 : length(first('opacity'), { ...cx, pct: 1 })
  if (opacity < 1) s.opacity = Math.max(0, opacity)
  if (c.cursor === 'pointer') s.cursor = 'pointer'
  if (c.inert) out.inert = true
  const order = len('order', null), z = len('z-index', null)
  if (order) out.order = order
  if (z) out.z = z
  if (c.display === 'none' || c.display === 'inline' || c.display === 'contents') return out

  // Layout of the children
  const flex = c.display === 'flex' || c.display === 'inline-flex', grid = c.display === 'grid' || c.display === 'inline-grid'
  const row = flex && !String(first('flex-direction') ?? 'row').startsWith('column')
  s.dir = grid ? 'grid' : row ? 'row' : 'col'
  const pad = edges(x => len(PADDING[x], pw)).map((p, i) => p + (out.sides ? bw[i] : 0)) as Edges
  if (pad.some(Boolean)) s.pad = pad
  if (flex || grid) {
    const rg = len('row-gap', null) || 0, cg = len('column-gap', null) || 0
    const wrap = flex && /^wrap/.test(String(first('flex-wrap')))
    if (wrap) s.wrap = true
    const [main, cross] = row || grid ? [cg, rg] : [rg, cg]
    if (main) s.gap = round(main)
    if (cross && (wrap || grid)) s.crossGap = round(cross)
    const align = ALIGN[String(first('align-items'))]
    if (align && align !== 'stretch') s.align = align
    const justify = JUSTIFY[String(first('justify-content'))]
    if (justify) s.justify = justify
  }
  // CSS scrolls or clips both axes when either one does. On html and body that is up to the window.
  if (c.tag !== 'html' && c.tag !== 'body') {
    const ox = first('overflow-x') ?? 'visible', oy = first('overflow-y') ?? 'visible'
    if (/auto|scroll/.test(String(oy)) || (oy === 'visible' && /auto|scroll|hidden/.test(String(ox)))) s.scroll = true
    else if (oy !== 'visible' || ox !== 'visible') s.clip = true
  }
  const clip = first('clip-path')
  if (typeof clip === 'object' && 'f' in clip && clip.f === 'inset' && Array.isArray(clip.a[0]) && clip.a[0][0] === '%' && clip.a[0][1] >= 50) out.srOnly = true

  // Position in the parent
  const position = first('position')
  const abs = position === 'absolute' || position === 'fixed'
  if (abs) {
    s.abs = SIDES.map((x, i) => {
      const n = len(x, i % 2 ? pw : typeof ph === 'number' ? ph : null)
      return Number.isNaN(n) ? null : round(n)
    }) as NativeStyle['abs']
    if (position === 'fixed') out.fixed = true
  }
  const margin = MARGIN.map(x => first(x) === 'auto' ? null : round(len(x, pw) || 0)) as NonNullable<NativeStyle['margin']>
  const inRow = box.parentDisplay === 'row', inCol = box.parentDisplay === 'col'
  const self = abs ? undefined : ALIGN[String(first('align-self'))]
  if (self && self !== 'baseline' && box.parentDisplay !== 'block') s.alignSelf = self
  if (margin.some(m => m !== 0)) s.margin = margin

  // Size
  const extra = first('box-sizing') === 'border-box' ? 0 : 1
  const line = out.sides ? [0, 0, 0, 0] : bw // `sides` are in the padding already
  const padX = pad[1] + pad[3] + line[1] + line[3], padY = pad[0] + pad[2] + line[0] + line[2]
  const grow = inRow || inCol ? len('flex-grow', null) || 0 : 0
  if (grow && !abs) s.grow = grow
  const basis = first('flex-basis')
  const size = (k: 'width' | 'height', full: number | 'fill' | null, main: boolean): number | 'fill' | 'hug' | undefined => {
    let t = first(k)
    if (main && !abs && basis !== undefined && basis !== 'auto' && basis !== 'content') {
      const zero = length(basis, { ...cx, pct: 1 }) === 0
      if (zero && grow) return 'fill' // flex: 1
      if (!zero) t = basis
    }
    if (HUG.has(t)) return 'hug'
    if (FILL.has(t)) return 'fill'
    const percent = Array.isArray(t) && t[0] === '%'
    if (percent && (t as [string, number])[1] === 100 && full !== null && !(k === 'width' && inRow)) return 'fill'
    if (percent && typeof full !== 'number') return k === 'width' && (t as [string, number])[1] === 100 ? 'fill' : undefined
    // Part of an expression such as min(40rem, 100% - 2rem): the window's width is the best guess left.
    cx.pct = typeof full === 'number' ? full : k === 'width' ? cx.vw : NaN
    const n = length(t, cx)
    return Number.isNaN(n) ? undefined : round(Math.max(0, n + extra * (k === 'width' ? padX : padY)))
  }
  const auto = margin[1] === null || margin[3] === null
  const inline = c.display.startsWith('inline')
  s.w = size('width', pw, inRow)
  const stretched = inCol && (self ? self === 'stretch' : !!box.stretch) && !auto
  if (s.w === undefined && !abs) {
    if (inline) s.w = 'hug'
    else if (box.parentDisplay === 'block' || box.parentDisplay === 'grid') s.w = 'fill'
    else if (inCol && self && self !== 'stretch') s.w = 'hug'
  }
  s.h = size('height', ph, inCol)
  if (s.w === undefined) delete s.w
  if (s.h === undefined) delete s.h
  const limit = (key: 'minW' | 'maxW' | 'minH' | 'maxH', k: string, full: number | null, inner: number) => {
    const n = len(k, full) + extra * inner
    if (n >= 0 && n < Infinity) s[key] = round(n)
  }
  limit('minW', 'min-width', pw, padX)
  limit('maxW', 'max-width', pw, padX)
  limit('minH', 'min-height', typeof ph === 'number' ? ph : null, padY)
  limit('maxH', 'max-height', typeof ph === 'number' ? ph : null, padY)

  // Last, because rounded-full needs a finite number
  const radius = Math.max(...RADIUS.map(x => {
    const t = first(x)
    return Array.isArray(t) && t[0] === '%' ? t[1] >= 50 ? 9999 : t[1] / 100 * (typeof s.w === 'number' ? s.w : 0) : len(x, null) || 0
  }))
  if (radius) s.radius = round(Math.min(radius, 9999))

  // What the children see
  const outerW = typeof s.w === 'number' ? s.w
    : pw !== null && (s.w === 'fill' && !inRow || stretched && s.w === undefined) ? pw - (margin[1] ?? 0) - (margin[3] ?? 0) : null
  let inner = outerW === null ? null : Math.max(0, Math.max(s.minW ?? 0, Math.min(outerW, s.maxW ?? Infinity)) - padX)
  const innerH = typeof s.h === 'number' ? Math.max(0, s.h - padY) : s.h === 'fill' ? typeof ph === 'number' && !inCol ? Math.max(0, ph - padY) : 'fill'
    : inRow && (self ? self === 'stretch' : box.stretch) ? 'fill' : null
  const own: [number | null, number | null] = [outerW === null ? null : inner! + padX, typeof s.h === 'number' ? s.h : null]
  const shift = translation(c.raw, own, cx), hoverShift = c.hover ? translation(c.hover.raw, own, cx) : shift
  if (shift[0] || shift[1]) s.shift = shift
  if (hoverShift[0] !== shift[0] || hoverShift[1] !== shift[1]) s.hoverShift = hoverShift
  if (grid) {
    s.cols = columns(raw['grid-template-columns'], inner, s.gap ?? 0, cx)
    const fr = s.cols.reduce((n, x) => n + Math.max(0, -x), 0), fixed = s.cols.reduce((n, x) => n + Math.max(0, x), 0)
    const even = fr === 0 ? s.cols[0] : inner === null ? null : (inner - fixed - (s.gap ?? 0) * (s.cols.length - 1)) / fr
    inner = even !== null && s.cols.every(x => x === s.cols![0]) ? round(even) : null
  }
  out.box = { parentWidth: inner, parentHeight: innerH, parentDisplay: grid ? 'grid' : flex ? row ? 'row' : 'col' : 'block' }
  if (flex && !s.align) out.box.stretch = true
  if (grid) { out.box.cols = s.cols!.length; out.box.gap = s.gap ?? 0 }
  if (cx.usedViewport) shared.usedViewport = true
  return out
}

/** Hundredths of a point keep the JSON short. */
const round = (n: number) => Math.round(n * 100) / 100

/** How many columns `span 2`, `1 / 3` or `1 / -1` cover. */
function columnSpan(raw: Record<string, Tok[]>, cols: number | undefined): number {
  if (!cols) return 1
  const start = raw['grid-column-start'] ?? [], end = raw['grid-column-end'] ?? []
  for (const t of [start, end]) if (t.includes('span')) return Math.max(1, t.find(x => typeof x === 'number') as number ?? 1)
  const at = (t: Tok[]) => typeof t[0] !== 'number' ? NaN : t[0] < 0 ? cols + 2 + t[0] : t[0]
  return Math.abs(at(end) - at(start)) || 1
}

/** The sum of `translate` and the translate functions in `transform`. Percentages need a known size, else they count as 0. */
function translation(raw: Record<string, Tok[]>, size: [number | null, number | null], cx: Context): [number, number] {
  let x = 0, y = 0
  const add = (tx: Tok | undefined, ty: Tok | undefined) => {
    cx.pct = size[0] ?? NaN
    x += length(tx, cx) || 0
    cx.pct = size[1] ?? NaN
    y += length(ty, cx) || 0
  }
  if (raw.translate) add(raw.translate[0], raw.translate[1])
  for (const t of raw.transform ?? []) if (typeof t === 'object' && 'f' in t) {
    if (t.f === 'translate' || t.f === 'translate3d') add(split(t.a)[0][0], split(t.a)[1]?.[0])
    else if (t.f === 'translatex') add(t.a[0], undefined)
    else if (t.f === 'translatey') add(undefined, t.a[0])
  }
  return [round(x), round(y)]
}

function columns(toks: Tok[] | undefined, width: number | null, gap: number, cx: Context): number[] {
  const track = (t: Tok): number => {
    if (Array.isArray(t) && t[0] === 'fr') return -t[1]
    if (typeof t === 'object' && 'f' in t && t.f === 'minmax') return track(split(t.a)[1]?.[0])
    cx.pct = width ?? NaN
    return length(t, cx) || -1 // auto and content sizes become 1fr
  }
  const out: number[] = []
  for (const t of toks ?? []) {
    if (typeof t === 'object' && 'f' in t && t.f === 'repeat') {
      const [[count], tracks] = split(t.a)
      let n = count as number
      if (typeof count === 'string') { // auto-fill, auto-fit
        const low = tracks[0]
        cx.pct = width ?? NaN
        const min = length(typeof low === 'object' && 'f' in low && low.f === 'minmax' ? split(low.a)[0][0] : low, cx)
        n = Math.max(1, Math.floor(((width ?? 0) + gap) / (min + gap)) || 1)
      }
      for (let i = 0; i < n; i++) out.push(...tracks.map(track))
    } else if (t !== 'none') out.push(track(t))
  }
  return out.length ? out : [-1]
}

const DIRECTION: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270 }

/** The first linear gradient with a visible color, reduced to its first and last color. */
function gradient(toks: Tok[] | undefined, paint: (t: Tok) => Rgba, cx: Context): NativeStyle['grad'] {
  for (const t of toks ?? []) {
    if (typeof t !== 'object' || !('f' in t) || !/^(repeating-)?linear-gradient$/.test(t.f)) continue
    const args = split(t.a), head = args[0]
    const to = head[0] === 'to' ? head.filter(x => (x as string) in DIRECTION) as string[] : null
    const angled = Array.isArray(head[0])
    let angle = angled ? length(head[0], cx) : 180
    if (to?.length === 1) angle = DIRECTION[to[0]]
    else if (to) angle = to.includes('top') ? to.includes('left') ? 315 : 45 : to.includes('left') ? 225 : 135
    const stops = args.slice(angled || to || head[0] === 'in' ? 1 : 0).filter(x => x.length)
    if (stops.length < 2) continue
    const a = paint(stops[0][0]), b = paint(stops[stops.length - 1][0])
    if ((a | b) & 255) return [round(angle), a, b]
  }
}

/** The outer shadow with the most blur. */
function largestShadow(toks: Tok[] | undefined, paint: (t: Tok) => number, cx: Context): NativeStyle['shadow'] {
  let best: NativeStyle['shadow']
  for (const layer of toks ? split(toks) : []) {
    if (layer.includes('inset')) continue
    const sizes = layer.map(t => length(t, cx)).filter(n => !Number.isNaN(n))
    const c = layer.map(paint).find(n => !Number.isNaN(n)) ?? paint('currentcolor')
    const [, y = 0, blur = 0] = sizes
    if ((c & 255) && (y || blur) && (!best || blur > best[1])) best = [round(y), round(blur), c]
  }
  return best
}
