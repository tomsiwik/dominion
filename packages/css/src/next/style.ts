import type { Align, ClipShape, Extent, Filter, Image, Layer, Len, Line, LineStyle, Radius, Shadow, Stop, Style, Track, Transform } from '@dominion/protocol'
import type { Computed } from './runtime.ts'
import type { Tok } from './types.ts'
import { color, type Context, isDim, isFn, isMath, length, measure, plain, split } from './value.ts'
import { LONGHANDS } from './props.ts'

const SIDES = ['top', 'right', 'bottom', 'left']
const at = (f: (s: string) => string) => SIDES.map(f)
const MARGIN = at(s => 'margin-' + s), PADDING = at(s => 'padding-' + s), BW = at(s => `border-${s}-width`), BS = at(s => `border-${s}-style`), BC = at(s => `border-${s}-color`)
const RADIUS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(c => `border-${c}-radius`)
const EXTENT: Record<string, Extent> = { 'min-content': 'min-content', 'max-content': 'max-content', 'fit-content': 'fit-content', stretch: 'stretch', '-webkit-fill-available': 'stretch', '-moz-available': 'stretch',
  '-webkit-fit-content': 'fit-content', '-moz-fit-content': 'fit-content', '-webkit-max-content': 'max-content', '-webkit-min-content': 'min-content' }
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|-apple-system|blinkmacsystemfont)$/i

/** Rounds to a thousandth, to keep the JSON short. */
const short = (n: number) => Math.round(n * 1e3) / 1e3
const tidy = (v: Len): Len => plain(v) ? short(v) : v.map(x => typeof x === 'number' ? short(x) : typeof x === 'string' ? x : tidy(x as Len)) as Len

/** Computed values as the layout engine takes them. */
export function toStyle(c: Computed): Style {
  const { raw, inh } = c, cx = c.cx!, s: Style = {}
  const own = (k: string): Tok | undefined => raw[k]?.[0]
  const len = (t: Tok | undefined): Len | null => { const v = measure(t, cx); return v === null ? null : tidy(v) }
  const num = (t: Tok | undefined, percent = 1): number => length(t, { ...cx, pct: percent })
  const col = (t: Tok | undefined, none = 0) => { const v = color(t, c.fg, cx); return Number.isNaN(v) ? none : v }
  const word = (k: string, normal: string): string | undefined => { const t = own(k); return typeof t === 'string' && t !== normal ? t : undefined }
  const set = <K extends keyof Style>(k: K, v: Style[K] | undefined | null) => { if (v !== undefined && v !== null) s[k] = v }

  if (c.display !== 'inline') s.disp = c.display
  if (c.display === 'none') return s

  // ---- text ----
  s.fg = c.fg
  s.fs = short(c.fs)
  if (inh['font-family']) s.ff = split(inh['font-family']).map(f => f.length === 1 && typeof f[0] === 'string' && GENERIC.test(f[0]) ? '~' + f[0].toLowerCase() : f.map(x => String(x).replace(/^"/, '')).join(' '))
  const weight = inh['font-weight']?.[0]
  if (weight !== undefined && weight !== 400) s.fw = weight as number
  const slant = inh['font-style']?.[0]
  if (slant && slant !== 'normal') s.italic = true
  const width = inh['font-stretch']?.[0]
  if (width) { const n = isDim(width) ? width[1] : STRETCH[width as string]; if (n && n !== 100) s.stretch = n }
  const lh = usedLineHeight(c)
  if (lh !== null) s.lh = lh
  const ls = num(inh['letter-spacing']?.[0]), ws = num(inh['word-spacing']?.[0])
  if (ls) s.ls = short(ls)
  if (ws) s.wordSpace = short(ws)
  const ta = String(inh['text-align']?.[0] ?? 'start').replace('-webkit-', '')
  const side = ta === 'start' ? c.rtl ? 'right' : 'left' : ta === 'end' ? c.rtl ? 'left' : 'right' : ta
  if (side !== 'left') s.ta = side as Style['ta']
  const wsc = inh['white-space-collapse']?.[0]
  if (wsc && wsc !== 'collapse') s.ws = (wsc === 'preserve-spaces' ? 'preserve' : wsc) as Style['ws']
  if (inh['text-wrap-mode']?.[0] === 'nowrap') s.nowrap = true
  if (inh['text-wrap-style']?.[0] === 'balance') s.balance = true
  if (inh['-webkit-font-smoothing']?.[0] === 'antialiased') s.thin = true
  if (c.selBg !== null) s.selBg = c.selBg
  if (c.selFg !== null) s.selFg = c.selFg
  const wb = inh['word-break']?.[0], ow = inh['overflow-wrap']?.[0]
  if (wb === 'break-all' || wb === 'keep-all') s.wb = wb
  if (ow === 'break-word' || ow === 'anywhere') s.ow = ow
  if (wb === 'break-word') s.ow = 'anywhere'
  const indent = len(inh['text-indent']?.[0])
  if (indent) s.indent = indent
  const tab = inh['tab-size']?.[0]
  if (tab !== undefined && tab !== 8) s.tab = num(tab)
  if (c.rtl) s.rtl = true
  if (inh.visibility && inh.visibility[0] !== 'visible') s.hidden = true
  const cursor = inh.cursor?.[inh.cursor.length - 1]
  if (typeof cursor === 'string' && cursor !== 'auto') s.cursor = cursor
  if (inh['pointer-events']?.[0] === 'none') s.inert = true
  if (c.decos.length) s.deco = c.decos.map(d => ({
    line: d.line.split(' ').map(x => ({ underline: 'under', overline: 'over', 'line-through': 'through' } as const)[x]).filter(Boolean) as ('under' | 'over' | 'through')[], color: d.color,
    ...(d.style !== 'solid' ? { style: d.style as 'wavy' } : {}),
    ...(typeof d.thick !== 'string' ? { thick: short(length(d.thick, { ...cx, fs: d.fs, pct: d.fs })) } : {}), ...(typeof d.offset !== 'string' ? { offset: short(length(d.offset, { ...cx, pct: d.fs })) } : {}),
  }))
  const feat: Record<string, number> = {}
  for (const w of [...(inh['font-variant-numeric'] ?? []), ...(inh['font-variant-ligatures'] ?? []), ...(inh['font-variant-caps'] ?? []), ...(inh['font-variant-position'] ?? [])]) for (const [k, v] of FEATURES[w as string] ?? []) feat[k] = v
  if (inh['font-kerning']?.[0] === 'none') feat.kern = 0
  tags(inh['font-feature-settings'], feat, 1)
  if (some(feat)) s.feat = feat
  const axes = tags(inh['font-variation-settings'], {}, 0)
  if (some(axes)) s.axes = axes
  const ts = shadows(inh['text-shadow'], col, num)
  if (ts) s.textShadow = ts
  const caret = inh['caret-color']?.[0], accent = own('accent-color')
  if (caret && caret !== 'auto') s.caret = col(caret)
  if (accent && accent !== 'auto') s.accent = col(accent)
  const fill = inh['-webkit-text-fill-color']?.[0]
  if (fill && fill !== 'currentcolor') s.fg = col(fill, c.fg)

  // ---- tables: mostly inherited, so only where each one is used ----
  if (c.display === 'table' || c.display === 'inline-table') {
    const sp = inh['border-spacing']
    if (sp) { const x = num(sp[0]), y = sp[1] === undefined ? x : num(sp[1]); if (x || y) s.borderSpacing = [short(x), short(y)] }
    if (inh['border-collapse']?.[0] === 'collapse') s.borderCollapse = 'collapse'
    if (own('table-layout') === 'fixed') s.tableLayout = 'fixed'
  }
  if (c.display === 'table-caption' && inh['caption-side']?.[0] === 'bottom') s.captionSide = 'bottom'
  if (c.display === 'table-cell' && inh['empty-cells']?.[0] === 'hide') s.emptyCells = 'hide'

  // ---- box ----
  const pos = word('position', 'static')?.replace('-webkit-', '')
  set('pos', pos as Style['pos'])
  const quad = (names: string[]) => names.map(n => raw[n] ? len(own(n)) : null) as [Len | null, Len | null, Len | null, Len | null]
  if (pos) { const v = quad(SIDES); if (v.some(x => x !== null)) s.inset = v }
  const extent = (k: string): Extent | undefined => {
    const t = own(k)
    if (t === undefined || t === 'auto' || t === 'none') return undefined
    if (typeof t === 'string') return EXTENT[t]
    if (isFn(t) && t.f === 'fit-content') return 'fit-content'
    return len(t) ?? undefined
  }
  set('w', extent('width')); set('h', extent('height'))
  const minW = extent('min-width'), minH = extent('min-height')
  if (minW !== undefined) s.minW = minW
  if (minH !== undefined) s.minH = minH
  set('maxW', extent('max-width')); set('maxH', extent('max-height'))
  if (own('box-sizing') === 'border-box') s.bb = true
  if (raw['aspect-ratio']) {
    const n = raw['aspect-ratio'].filter(t => typeof t !== 'string').map(t => num(t))
    if (n[0] > 0) { s.ratio = short(n[0] / (n[1] ?? 1) * 1e3) / 1e3; if (raw['aspect-ratio'].includes('auto')) s.autoRatio = true }
  }
  const margin = MARGIN.map(n => own(n) === 'auto' ? null : len(own(n)) ?? 0) as Style['margin'] & unknown[]
  if (margin!.some(x => x !== 0)) s.margin = margin
  const pad = PADDING.map(n => len(own(n)) ?? 0) as [Len, Len, Len, Len]
  if (pad.some(x => x !== 0)) s.pad = pad
  const float = word('float', 'none'), clear = word('clear', 'none')
  if (float) s.float = float.replace('inline-start', c.rtl ? 'right' : 'left').replace('inline-end', c.rtl ? 'left' : 'right') as 'left'
  if (clear) s.clear = clear.replace('inline-start', c.rtl ? 'right' : 'left').replace('inline-end', c.rtl ? 'left' : 'right') as 'left'
  const [ox, oy] = overflow(raw)
  if (ox !== 'visible') s.ox = ox as Style['ox']
  if (oy !== 'visible') s.oy = oy as Style['oy']
  // Picks the scroll bar colors, so only where there can be one.
  const scrolls = /auto|scroll/.test(ox + oy), page = c.root || c.tag === 'html'
  if (c.dark && (page || c.tag === 'body' || scrolls)) s.dark = true
  if (page || scrolls) {
    if (own('scrollbar-width') === 'thin') s.scrollbarWidth = 'thin'
    const bar = inh['scrollbar-color']
    if (bar && bar[0] !== 'auto') s.scrollbarColor = [col(bar[0]), col(bar[1])]
  }
  if (raw['z-index'] && own('z-index') !== 'auto') s.z = num(own('z-index'))
  if (own('isolation') === 'isolate' || /paint|layout|strict|content/.test(String(raw.contain ?? '')) || c.container?.vars === c.vars && raw['container-type'] && own('container-type') !== 'normal') s.isolate = true
  const order = num(own('order'))
  if (order) s.order = order

  // ---- flex and grid ----
  if (raw['-webkit-line-clamp'] && own('-webkit-line-clamp') !== 'none') s.clamp = num(own('-webkit-line-clamp'))
  set('dir', word('flex-direction', 'row') as Style['dir'])
  set('wrap', word('flex-wrap', 'nowrap') as Style['wrap'])
  const grow = num(own('flex-grow')), shrink = num(own('flex-shrink'))
  if (grow) s.grow = grow
  if (raw['flex-shrink'] && shrink !== 1) s.shrink = shrink
  if (own('flex-basis') === 'content') s.basis = 'content'
  else { const b = extent('flex-basis'); if (b !== undefined) s.basis = b }
  for (const [k, n] of ALIGNMENT) if (raw[n]) {
    const v = raw[n].filter(t => t !== 'safe' && t !== 'unsafe' && t !== 'first' && t !== 'legacy').join(' ').replace('self-', '') || 'normal'
    if (v !== 'normal' && v !== 'auto') s[k] = v as Align
  }
  const gap = [len(own('row-gap')) ?? 0, len(own('column-gap')) ?? 0] as [Len, Len]
  if (gap[0] !== 0 || gap[1] !== 0) s.gap = gap
  for (const [k, n] of TRACKS) if (raw[n] && own(n) !== 'none' && own(n) !== 'auto') s[k] = tracks(raw[n], t => len(t))
  const flow = raw['grid-auto-flow']
  if (flow) { const v = (flow.includes('column') ? 'column' : 'row') + (flow.includes('dense') ? ' dense' : ''); if (v !== 'row') s.flow = v as Style['flow'] }
  if (raw['grid-template-areas'] && own('grid-template-areas') !== 'none') s.areas = raw['grid-template-areas'].map(r => String(r).slice(1).trim().split(/\s+/).map(a => /^\.+$/.test(a) ? null : a))
  const line = (n: string): Line | null => {
    const t = raw[n]
    if (!t || t[0] === 'auto') return null
    const words = t.map(x => typeof x === 'object' ? num(x) : x)
    if (words.includes('span')) return { span: (words.find(x => typeof x === 'number') as number) ?? 1 }
    return words.length > 1 ? words.join(' ') : words[0]
  }
  const gc = [line('grid-column-start'), line('grid-column-end')] as Style['gridCol'], gr = [line('grid-row-start'), line('grid-row-end')] as Style['gridRow']
  if (gc!.some(x => x !== null)) s.gridCol = gc
  if (gr!.some(x => x !== null)) s.gridRow = gr
  const va = own('vertical-align')
  if (va !== undefined && va !== 'baseline') {
    if (typeof va === 'string') s.va = va as Style['va']
    else { const v = measure(va, cx); if (v !== null) s.va = short(length(va, { ...cx, pct: c.lh || c.fs * 1.2 })) }
  }
  if (own('text-overflow') === 'ellipsis' || own('text-overflow') === '"\u2026') s.ellipsis = true

  // ---- paint ----
  const bg = col(own('background-color'))
  if (bg & 255) s.bg = bg
  const ly = layersOf('background', raw, cx, col)
  if (ly) s.layers = ly
  const bc = raw['background-clip']
  if (bc) { const v = CLIP[bc[bc.length - 1] as string]; if (v) s.bgClip = v }
  const widths = SIDES.map((_, i) => { const st = own(BS[i]); return !st || st === 'none' || st === 'hidden' ? 0 : lineWidth(own(BW[i]), num) }) as [number, number, number, number]
  if (widths.some(Boolean)) {
    s.bw = widths
    const colors = BC.map(n => col(own(n) ?? 'currentcolor', c.fg)) as [number, number, number, number]
    if (!colors.every(x => x === c.fg)) s.bc = colors
    const styles = BS.map((n, i) => widths[i] ? own(n) : 'solid') as [LineStyle, LineStyle, LineStyle, LineStyle]
    if (!styles.every(x => x === 'solid')) s.bs = styles
  }
  // In a table, hidden also removes the neighbor's collapsed border, so it counts without a width.
  if (/table/.test(c.display) && BS.some(n => own(n) === 'hidden')) s.bs = BS.map((n, i) => own(n) === 'hidden' ? 'hidden' : widths[i] ? own(n) : 'solid') as [LineStyle, LineStyle, LineStyle, LineStyle]
  const rad = RADIUS.map(n => radius(raw[n], len)) as [Radius, Radius, Radius, Radius]
  if (rad.some(x => x !== 0)) s.rad = rad
  const os = own('outline-style')
  if (os && os !== 'none') {
    const w = lineWidth(own('outline-width'), num), oc = own('outline-color')
    if (w) s.outline = { w, color: oc === 'auto' || oc === undefined && os === 'auto' ? 0x0075ffff : col(oc ?? 'currentcolor', c.fg), style: os === 'auto' ? 'solid' : os as LineStyle, ...(num(own('outline-offset')) ? { offset: num(own('outline-offset')) } : {}) }
  }
  const sh = shadows(raw['box-shadow'], col, num)
  if (sh) s.shadow = sh
  if (raw.opacity) { const o = Math.max(0, Math.min(1, num(own('opacity')))); if (o < 1) s.opacity = o }
  set('blend', word('mix-blend-mode', 'normal'))
  const f = filters(raw.filter, col, num), b = filters(raw['backdrop-filter'], col, num)
  if (f) s.filter = f
  if (b) s.backdrop = b
  const cp = clipShape(raw['clip-path'], len)
  if (cp) s.clip = cp
  else if (raw.clip && isFn(own('clip')) && pos && /absolute|fixed/.test(pos)) { // clip: rect(0, 0, 0, 0)
    const r = (own('clip') as { a: Tok[] }).a.filter(t => t !== ',').map(t => num(t))
    if (r.length === 4 && r.every(x => !Number.isNaN(x))) s.clip = { polygon: [[r[3], r[0]], [r[1], r[0]], [r[1], r[2]], [r[3], r[2]]] }
  }
  const mask = layersOf('mask', raw, cx, col)
  if (mask) s.mask = mask
  set('fit', word('object-fit', 'fill') as Style['fit'])
  if (raw['object-position']) s.fitPos = place(raw['object-position'], len)
  const tf = transforms(raw, len, num)
  if (tf.length) s.tf = tf
  if (raw['transform-origin']) { const o = raw['transform-origin'], p = place(o.slice(0, 2), len), z = o[2] === undefined ? 0 : num(o[2]); if (JSON.stringify([p, z]) !== '[[[0,50],[0,50]],0]') s.org = [...p, z] }
  if (raw.perspective && own('perspective') !== 'none') s.persp = num(own('perspective'))
  if (raw['perspective-origin']) s.perspOrg = place(raw['perspective-origin'], len)
  if (own('transform-style') === 'preserve-3d') s.preserve3d = true
  if (own('backface-visibility') === 'hidden') s.hideBack = true
  const select = own('user-select')
  if (select === 'none') s.noSelect = true
  if (raw['scroll-snap-type'] && own('scroll-snap-type') !== 'none') s.snap = raw['scroll-snap-type'].join(' ')
  if (raw['scroll-snap-align'] && own('scroll-snap-align') !== 'none') { const a = raw['scroll-snap-align'] as string[]; s.snapAlign = [a[0], a[1] ?? a[0]] }
  const bar = c.pseudo?.['-webkit-scrollbar']
  if (own('scrollbar-width') === 'none' || bar && (bar.display === 'none' || length(bar.raw.width?.[0], cx) === 0)) s.noBar = true
  return s
}

const f = Math.fround
/** In steps of 1/64 px: to the nearest, or towards zero. In 32-bit floats, because Chromium's results depend on them. */
const nearest = (n: number) => Math.sign(n) * Math.floor(f(Math.abs(n)) * 64 + 0.5) / 64
export const cut = (n: number) => Math.trunc(f(n) * 64) / 64
/**
 * The line height that layout uses, null for normal. From ComputedStyle::ComputedLineHeightAsFixed and MinimumValueForLength in
 * Chromium: a number multiplies the font size rounded to the nearest step, and the product is cut. Any other value is rounded to the nearest step.
 * getComputedStyle shows it without rounding.
 */
export function usedLineHeight(c: Computed): number | null {
  const v = c.inh['line-height']?.[0]
  if (v === undefined || v === 'normal') return null
  return typeof v === 'number' ? cut(f(f(nearest(c.fs) * f(v * 100)) / 100)) : nearest(c.lh)
}
const some = (o: object) => { for (const _ in o) return true; return false }
const STRETCH: Record<string, number> = { 'ultra-condensed': 50, 'extra-condensed': 62.5, condensed: 75, 'semi-condensed': 87.5, 'semi-expanded': 112.5, expanded: 125, 'extra-expanded': 150, 'ultra-expanded': 200 }
const FEATURES: Record<string, [string, number][]> = {
  'lining-nums': [['lnum', 1]], 'oldstyle-nums': [['onum', 1]], 'proportional-nums': [['pnum', 1]], 'tabular-nums': [['tnum', 1]], 'diagonal-fractions': [['frac', 1]], 'stacked-fractions': [['afrc', 1]],
  ordinal: [['ordn', 1]], 'slashed-zero': [['zero', 1]], 'small-caps': [['smcp', 1]], 'all-small-caps': [['smcp', 1], ['c2sc', 1]], sub: [['subs', 1]], super: [['sups', 1]],
  'common-ligatures': [['liga', 1], ['clig', 1]], 'no-common-ligatures': [['liga', 0], ['clig', 0]], 'discretionary-ligatures': [['dlig', 1]], 'no-contextual': [['calt', 0]], none: [['liga', 0], ['clig', 0], ['calt', 0]],
}
const ALIGNMENT: ['ai' | 'as' | 'ac' | 'ji' | 'js' | 'jc', string][] = [['ai', 'align-items'], ['as', 'align-self'], ['ac', 'align-content'], ['ji', 'justify-items'], ['js', 'justify-self'], ['jc', 'justify-content']]
const TRACKS: ['cols' | 'rows' | 'autoCols' | 'autoRows', string][] = [['cols', 'grid-template-columns'], ['rows', 'grid-template-rows'], ['autoCols', 'grid-auto-columns'], ['autoRows', 'grid-auto-rows']]
const CLIP: Record<string, 'padding' | 'content' | 'text' | undefined> = { 'padding-box': 'padding', 'content-box': 'content', text: 'text' }

function tags(toks: Tok[] | undefined, out: Record<string, number>, on: number): Record<string, number> {
  if (toks && toks[0] !== 'normal') for (const [name, v] of split(toks)) out[String(name).replace(/^"/, '')] = v === 'off' ? 0 : typeof v === 'number' ? v : on
  return out
}

/** CSS turns visible into auto, and clip into hidden, when the other axis scrolls. */
export function overflow(raw: Record<string, Tok[]>): [string, string] {
  let x = String(raw['overflow-x']?.[0] ?? 'visible').replace('overlay', 'auto'), y = String(raw['overflow-y']?.[0] ?? 'visible').replace('overlay', 'auto')
  const loose = (v: string) => v === 'visible' || v === 'clip', fix = (v: string) => v === 'visible' ? 'auto' : 'hidden'
  if (loose(x) && !loose(y)) x = fix(x)
  else if (loose(y) && !loose(x)) y = fix(y)
  return [x, y]
}

/** Chromium floors border widths to whole device pixels, and keeps at least one. */
export function lineWidth(t: Tok | undefined, num: (t: Tok | undefined) => number): number {
  const v = t === undefined || t === 'medium' ? 3 : t === 'thin' ? 1 : t === 'thick' ? 5 : num(t)
  return v > 0 ? v < 1 ? v < 0.5 ? 0.5 : Math.floor(v * 2) / 2 : Math.floor(v * 2) / 2 : 0
}

function radius(toks: Tok[] | undefined, len: (t: Tok) => Len | null): Radius {
  if (!toks) return 0
  const x = len(toks[0]) ?? 0, y = toks.length > 1 ? len(toks[1]) ?? 0 : x
  return JSON.stringify(x) === JSON.stringify(y) ? x : { x, y }
}

function shadows(toks: Tok[] | undefined, col: (t: Tok | undefined) => number, num: (t: Tok) => number): Shadow[] | undefined {
  if (!toks || toks[0] === 'none') return
  const out: Shadow[] = []
  for (const layer of split(toks)) {
    const n: number[] = []
    let c: Tok = 'currentcolor', inset = false
    for (const t of layer) {
      const v = num(t)
      if (t === 'inset') inset = true
      else if (!Number.isNaN(v)) n.push(short(v))
      else c = t
    }
    const [x = 0, y = 0, blur = 0, spread = 0] = n, rgb = col(c)
    if (!(rgb & 255) || !(x || y || blur || spread)) continue
    out.push({ x, y, ...(blur ? { blur } : {}), ...(spread ? { spread } : {}), color: rgb, ...(inset ? { inset } : {}) })
  }
  return out.length ? out : undefined
}

function filters(toks: Tok[] | undefined, col: (t: Tok | undefined) => number, num: (t: Tok | undefined, p?: number) => number): Filter[] | undefined {
  if (!toks || toks[0] === 'none') return
  const out: Filter[] = []
  for (const t of toks) if (isFn(t) && t.f !== 'url') {
    if (t.f === 'drop-shadow') { const s = shadows(t.a, col, num); if (s) out.push(['drop-shadow', s[0]]) }
    else out.push([t.f as 'blur', t.a.length ? num(t.a[0], 1) : t.f === 'blur' || t.f === 'hue-rotate' ? 0 : 1])
  }
  return out.length ? out : undefined
}

const PLACE: Record<string, number> = { left: 0, top: 0, center: 50, right: 100, bottom: 100 }
/** A position: one to four values. */
function place(toks: Tok[], len: (t: Tok) => Len | null): [Len, Len] {
  let x: Len | null = null, y: Len | null = null
  if (toks.length > 2) {
    for (let i = 0; i < toks.length; i++) {
      const k = toks[i] as string, n = toks[i + 1], off = n !== undefined && !(typeof n === 'string') ? (i++, len(n)) : 0
      const far = k === 'right' || k === 'bottom', v: Len = !far ? k === 'center' ? [0, 50] : off ?? 0 : plain(off ?? 0) ? [-(off as number), 100] : [-(off as number[])[0], 100 - (off as number[])[1]]
      if (k === 'left' || k === 'right' || k === 'center' && x === null) x = v
      else y = v
    }
    return [x ?? [0, 50], y ?? [0, 50]]
  }
  const [a, b = 'center'] = toks, swap = a === 'top' || a === 'bottom' || b === 'left' || b === 'right'
  const v = (t: Tok): Len => typeof t === 'string' ? t === 'center' || PLACE[t] ? [0, PLACE[t]] : 0 : len(t) ?? 0
  const zero = (l: Len): Len => !plain(l) && l[0] === 0 && l[1] === 0 ? 0 : l
  return swap ? [zero(v(b)), zero(v(a))] : [zero(v(a)), zero(v(b))]
}

function layersOf(kind: string, raw: Record<string, Tok[]>, cx: Context, col: (t: Tok | undefined) => number): Layer[] | undefined {
  const images = raw[kind + '-image']
  if (!images || images[0] === 'none' && images.length === 1) return
  const lists: Record<string, Tok[][]> = {}
  for (const p of ['position', 'size', 'repeat', 'origin', 'clip', 'attachment', 'blend-mode']) lists[p] = split(raw[`${kind}-${p}`] ?? LONGHANDS.get(`${kind}-${p}`)?.initial ?? ['auto'])
  const len = (t: Tok): Len | null => { const v = measure(t, cx); return v === null ? null : tidy(v) }
  const out: Layer[] = []
  split(images).forEach((toks, i) => {
    const img = image(toks[0], cx, col)
    if (!img) return
    const get = (p: string) => lists[p][i % lists[p].length], layer: Layer = { img }
    const size = get('size')
    if (size[0] === 'cover' || size[0] === 'contain') layer.size = size[0]
    else if (size[0] !== 'auto' || size[1] !== undefined && size[1] !== 'auto') layer.size = [size[0] === 'auto' ? 'auto' : len(size[0]) ?? 'auto', size[1] === undefined || size[1] === 'auto' ? 'auto' : len(size[1]) ?? 'auto']
    const pos = place(get('position'), len)
    if (pos[0] !== 0 || pos[1] !== 0) layer.pos = pos
    const [r, r2] = get('repeat') as string[]
    const pair = r === 'repeat-x' ? ['repeat', 'no-repeat'] : r === 'repeat-y' ? ['no-repeat', 'repeat'] : [r, r2 ?? r]
    if (pair[0] !== 'repeat' || pair[1] !== 'repeat') layer.repeat = pair as Layer['repeat']
    const origin = get('origin')[0], clip = CLIP[get('clip')[0] as string]
    if (origin === 'border-box' && kind === 'background') layer.origin = 'border'
    else if (origin === 'content-box') layer.origin = 'content'
    if (clip) layer.clip = clip
    if (get('attachment')[0] === 'fixed') layer.fixed = true
    const blend = get('blend-mode')[0]
    if (kind === 'background' && blend !== 'normal' && blend !== 'auto') layer.blend = blend as string
    out.push(layer)
  })
  return out.length ? out : undefined
}

function image(t: Tok, cx: Context, col: (t: Tok | undefined) => number): Image | null {
  if (!isFn(t)) return null
  if (t.f === 'url') return { url: String(t.a[0]).replace(/^"/, '') }
  if (/image-set$/.test(t.f)) { // the sharpest one
    const all = split(t.a), pick = all.reduce((a, b) => (length(b[1], cx) || 1) > (length(a[1], cx) || 1) ? b : a)
    return typeof pick[0] === 'string' ? { url: pick[0].replace(/^"/, '') } : image(pick[0], cx, col)
  }
  const kind = /(linear|radial|conic)-gradient$/.exec(t.f)?.[1]
  if (!kind) return null
  const len = (x: Tok | undefined): Len | null => { const v = measure(x, cx); return v === null ? null : tidy(v) }
  const args = split(t.a), head = args[0], repeat = t.f.includes('repeating') ? { repeat: true } : {}
  const isStop = !Number.isNaN(color(head[0], 0xff, cx)) || head.length === 1 && head[0] !== 'in' && !isDim(head[0]) && !isMath(head[0]) && typeof head[0] !== 'string'
  const how = isStop ? [] : head.slice(), inAt = how.indexOf('in'), space = inAt >= 0 ? { space: how.splice(inAt, 2 + (how[inAt + 3] === 'hue' ? 2 : 0)).slice(1).join(' ') } : {}
  const stops: Stop[] = []
  for (const st of isStop ? args : args.slice(1)) {
    if (!st.length) continue
    const c = color(st[0], 0xff, cx), isCol = !Number.isNaN(c)
    const pos = (isCol ? st.slice(1) : st).map(len)
    if (!isCol) { if (pos[0] !== null) stops.push([null, pos[0]]) }
    else if (!pos.length) stops.push([col(st[0])])
    else for (const p of pos) stops.push(p === null ? [col(st[0])] : [col(st[0]), p])
  }
  if (stops.length < 2) return stops.length ? { linear: 180, stops: [stops[0], stops[0]] } : null
  const atI = how.indexOf('at'), where: [Len, Len] = atI >= 0 ? place(how.splice(atI).slice(1), len) : [[0, 50], [0, 50]]
  if (kind === 'linear') {
    let angle: number | string = 180
    if (how[0] === 'to' || t.f.startsWith('-webkit')) {
      const w = how.filter(x => x !== 'to') as string[]
      if (w.length === 2) angle = 'to ' + (/left|right/.test(w[0]) ? [w[1], w[0]] : w).join(' ')
      else if (typeof w[0] === 'string') { angle = { top: 0, right: 90, bottom: 180, left: 270 }[w[0]] ?? 180; if (t.f.startsWith('-webkit')) angle = (angle + 180) % 360 }
    } else if (how.length) angle = short(length(how[0], cx))
    return { linear: angle, stops, ...repeat, ...space }
  }
  if (kind === 'conic') return { conic: how[0] === 'from' ? short(length(how[1], cx)) : 0, at: where, stops, ...repeat, ...space }
  const sizes = how.filter(x => typeof x !== 'string').map(x => len(x) ?? 0), word = how.find(x => typeof x === 'string' && /^(closest|farthest)-/.test(x)) as 'closest-side' | undefined
  const circle = how.includes('circle') || sizes.length === 1
  return { radial: circle ? 'circle' : 'ellipse', size: sizes.length ? [sizes[0], sizes[1] ?? sizes[0]] : word ?? 'farthest-corner', at: where, stops, ...repeat, ...space }
}

function tracks(toks: Tok[], len: (t: Tok) => Len | null): Track[] {
  const out: Track[] = []
  let names: string[] | null = null
  for (const t of toks) {
    if (t === '[') names = []
    else if (t === ']') { if (names) out.push({ names }); names = null }
    else if (names) names.push(String(t))
    else if (isFn(t) && t.f === 'repeat') {
      const [count, ...rest] = split(t.a), body = tracks(rest.flatMap((x, i) => i ? [',', ...x] : x), len), n = count[0]
      if (n === 'auto-fill' || n === 'auto-fit') out.push({ repeat: n, tracks: body })
      else { const k = measure(n, SCRATCH); for (let i = 0; i < (typeof k === 'number' ? Math.min(k, 1000) : 1); i++) out.push(...body) }
    } else { const x = track(t, len); if (x !== null) out.push(x) }
  }
  return out
}
const SCRATCH: Context = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false }
function track(t: Tok, len: (t: Tok) => Len | null): Track | null {
  if (t === 'auto' || t === 'min-content' || t === 'max-content') return t
  if (isDim(t) && t[0] === 'fr') return { fr: t[1] }
  if (isFn(t) && t.f === 'minmax') { const [a, b] = split(t.a); return { min: track(a[0], len) ?? 'auto', max: track(b[0], len) ?? 'auto' } }
  if (isFn(t) && t.f === 'fit-content') return { fit: len(t.a[0]) ?? 0 }
  return len(t)
}

export function transforms(raw: Record<string, Tok[]>, len: (t: Tok) => Len | null, num: (t: Tok | undefined, p?: number) => number): Transform[] {
  const out: Transform[] = []
  const t = raw.translate
  if (t && t[0] !== 'none') { const v = [len(t[0]) ?? 0, t[1] === undefined ? 0 : len(t[1]) ?? 0, t[2] === undefined ? 0 : num(t[2])] as [Len, Len, number]; if (v.some(x => x !== 0 && JSON.stringify(x) !== '[0,0]')) out.push(['translate', ...v]) }
  const r = raw.rotate
  if (r && r[0] !== 'none') {
    const angle = r.find(isDim), axis = r.filter(x => typeof x === 'number') as number[], w = r.find(x => typeof x === 'string'), a = angle ? angle[1] : r.length === 1 ? num(r[0]) : 0
    const v = w === 'x' ? [1, 0, 0] : w === 'y' ? [0, 1, 0] : axis.length === 3 ? axis : [0, 0, 1]
    if (a) out.push(['rotate', a, v[0], v[1], v[2]])
  }
  const sc = raw.scale
  if (sc && sc[0] !== 'none') { const x = num(sc[0]), y = sc[1] === undefined ? x : num(sc[1]), z = sc[2] === undefined ? 1 : num(sc[2]); if (x !== 1 || y !== 1 || z !== 1) out.push(['scale', x, y, z]) }
  for (const f of raw.transform ?? []) if (isFn(f)) {
    const a = split(f.a).map(x => x[0]), n = a.map(x => num(x)), l = (i: number) => a[i] === undefined ? 0 : len(a[i]) ?? 0
    switch (f.f) {
      case 'translate': out.push(['translate', l(0), l(1), 0]); break
      case 'translatex': out.push(['translate', l(0), 0, 0]); break
      case 'translatey': out.push(['translate', 0, l(0), 0]); break
      case 'translatez': out.push(['translate', 0, 0, n[0]]); break
      case 'translate3d': out.push(['translate', l(0), l(1), n[2]]); break
      case 'rotate': case 'rotatez': out.push(['rotate', n[0], 0, 0, 1]); break
      case 'rotatex': out.push(['rotate', n[0], 1, 0, 0]); break
      case 'rotatey': out.push(['rotate', n[0], 0, 1, 0]); break
      case 'rotate3d': out.push(['rotate', n[3], n[0], n[1], n[2]]); break
      case 'scale': out.push(['scale', n[0], n[1] ?? n[0], 1]); break
      case 'scalex': out.push(['scale', n[0], 1, 1]); break
      case 'scaley': out.push(['scale', 1, n[0], 1]); break
      case 'scalez': out.push(['scale', 1, 1, n[0]]); break
      case 'scale3d': out.push(['scale', n[0], n[1], n[2]]); break
      case 'skew': out.push(['skew', n[0], n[1] ?? 0]); break
      case 'skewx': out.push(['skew', n[0], 0]); break
      case 'skewy': out.push(['skew', 0, n[0]]); break
      case 'matrix': case 'matrix3d': out.push(['matrix', ...n]); break
      case 'perspective': if (a[0] !== 'none') out.push(['perspective', n[0]])
    }
  }
  return out
}

function clipShape(toks: Tok[] | undefined, len: (t: Tok) => Len | null): ClipShape | undefined {
  const t = toks?.find(isFn)
  if (!t) return
  const v = (x: Tok | undefined): Len => x === undefined ? 0 : len(x) ?? 0
  if (t.f === 'inset' || t.f === 'rect' || t.f === 'xywh') {
    const i = t.a.indexOf('round'), a = (i < 0 ? t.a : t.a.slice(0, i)).map(v), r = i < 0 ? [] : split(t.a.slice(i + 1), '/')
    const four = (x: Len[]): [Len, Len, Len, Len] => [x[0], x[1] ?? x[0], x[2] ?? x[0], x[3] ?? x[1] ?? x[0]]
    const sides: [Len, Len, Len, Len] = t.f === 'inset' ? four(a) : t.f === 'xywh' ? [a[1], from100(sum(a[0], a[2])), from100(sum(a[1], a[3])), a[0]] : [a[0], from100(a[1]), from100(a[2]), a[3]]
    if (!r.length) return { inset: sides }
    const h = four(r[0].map(v)), w = r[1] ? four(r[1].map(v)) : h
    return { inset: sides, rad: h.map((x, k) => JSON.stringify(x) === JSON.stringify(w[k]) ? x : { x, y: w[k] }) as [Radius, Radius, Radius, Radius] }
  }
  if (t.f === 'circle' || t.f === 'ellipse') {
    const i = t.a.indexOf('at'), size = (i < 0 ? t.a : t.a.slice(0, i)).map(x => typeof x === 'string' ? x : v(x)), where = i < 0 ? [[0, 50], [0, 50]] as [Len, Len] : place(t.a.slice(i + 1), len)
    return t.f === 'circle' ? { circle: size[0] ?? 'closest-side', at: where } : { ellipse: [size[0] ?? 'closest-side', size[1] ?? 'closest-side'], at: where }
  }
  if (t.f === 'polygon') {
    const parts = split(t.a), odd = parts[0][0] === 'evenodd'
    if (typeof parts[0][0] === 'string') parts.shift()
    return { polygon: parts.map(p => [v(p[0]), v(p[1])]), ...(odd ? { evenodd: true } : {}) }
  }
  if (t.f === 'path') return { path: String(t.a.find(x => typeof x === 'string' && x[0] === '"')).slice(1), ...(t.a[0] === 'evenodd' ? { evenodd: true } : {}) }
}
const parts = (v: Len): [number, number] => plain(v) ? [v, 0] : v as [number, number]
const sum = (a: Len, b: Len): Len => { const [p, q] = parts(a), [r, s] = parts(b); return [p + r, q + s] }
const from100 = (v: Len): Len => { const [p, q] = parts(v); return q === 100 ? -p : [-p, 100 - q] }
