import type { Transform } from '@dominion/protocol'
import { Computed, contextOf, lenToTok } from './runtime.ts'
import { expand, inherits, LONGHANDS, longhands, known, physical } from './props.ts'
import { matrixString, text, toMatrix, value } from './resolve.ts'
import { transforms } from './style.ts'
import type { Decl, Tok } from './types.ts'
import { add, blend, color, type Context, isColorTok, isDim, isFn, isMath, length, measure, plain, scale, split, substitute, tokenize } from './value.ts'

export interface Frame { offset: number; easing: string; style: Record<string, string> }
export interface Motion {
  kind: 'transition' | 'animation'
  /** The property, or the name of the @keyframes */
  name: string
  frames: Frame[]
  ms: number; delay: number; iterations: number
  direction: string; fill: string; easing: string; paused?: boolean
}

const time = (t: Tok | undefined, cx: Context) => length(t, cx) || 0
const lists = (c: Computed, kind: string, names: string[]) => names.map(n => split(value(c, `${kind}-${n}`)))

/**
 * The transitions that start when an element goes from one computed style to another.
 * On an element's first frame, pass next.start (from @starting-style) as old.
 */
export function transitions(old: Computed | null, next: Computed): Motion[] {
  if (!old || old === next || old.display === 'none' && !next.raw['transition-behavior']) return []
  const [names, durations, easings, delays, behaviors] = lists(next, 'transition', ['property', 'duration', 'timing-function', 'delay', 'behavior'])
  const cx = contextOf(next), out = new Map<string, Motion>()
  names.forEach((n, i) => {
    const at = <T>(l: T[]) => l[i % l.length], ms = time(at(durations)[0], cx), delay = time(at(delays)[0], cx), prop = String(n[0])
    // A later entry for the same property wins, also when it turns the transition off.
    const list = prop === 'all' ? changed(old, next) : prop === 'none' ? [] : prop.startsWith('--') ? [prop] : longhands(known(prop)).map(l => physical(l, next.rtl))
    for (const p of list) {
      out.delete(p)
      if (ms + delay <= 0 || STATIC.test(p)) continue
      const a = read(old, p), b = read(next, p)
      if (!a || !b || a === b) continue
      if (!smooth(a, b) && at(behaviors)[0] !== 'allow-discrete') continue
      out.set(p, { kind: 'transition', name: p, frames: [{ offset: 0, easing: 'linear', style: { [p]: a } }, { offset: 1, easing: 'linear', style: { [p]: b } }],
        ms, delay, iterations: 1, direction: 'normal', fill: 'backwards', easing: text(at(easings)) })
    }
  })
  return [...out.values()]
}
const STATIC = /^(transition|animation)-/

function changed(a: Computed, b: Computed): string[] {
  const keys = new Set([...Object.keys(a.raw), ...Object.keys(b.raw), ...Object.keys(a.inh), ...Object.keys(b.inh)])
  if (a.fg !== b.fg) for (const k of LONGHANDS.keys()) if (/color$/.test(k)) keys.add(k)
  return [...keys]
}
/** A computed value as CSS text. A transform stays a list, so that a full turn still turns. */
function read(c: Computed, p: string): string {
  if (p.startsWith('--')) return c.vars[p] ? text(c.vars[p]) : ''
  if (p === 'color') return text([{ c: c.fg }])
  if (p === 'font-size') return c.fs + 'px'
  if (p === 'line-height') return !c.inh['line-height'] || c.inh['line-height'][0] === 'normal' ? 'normal' : c.lh + 'px'
  return text(value(c, p))
}

/** The CSS animations of a computed style, in the order of animation-name. */
export function animations(c: Computed, find: (name: string) => [number, Decl[]][] | null): Motion[] {
  if (!c.raw['animation-name'] || c.raw['animation-name'][0] === 'none') return []
  const [names, durations, easings, delays, counts, directions, fills, plays] = lists(c, 'animation', ['name', 'duration', 'timing-function', 'delay', 'iteration-count', 'direction', 'fill-mode', 'play-state'])
  const cx = contextOf(c), out: Motion[] = []
  names.forEach((n, i) => {
    const at = <T>(l: T[]) => l[i % l.length], name = String(n[0]).replace(/^"/, ''), frames = name === 'none' ? null : c.frames && Object.hasOwn(c.frames, name) ? c.frames[name] : find(name)
    if (!frames) return
    const easing = text(at(easings))
    out.push({ kind: 'animation', name, frames: resolveFrames(c, frames, easing), ms: time(at(durations)[0], cx), delay: time(at(delays)[0], cx),
      iterations: at(counts)[0] === 'infinite' ? Infinity : length(at(counts)[0], cx), direction: String(at(directions)[0]), fill: String(at(fills)[0]), easing: 'linear',
      ...(at(plays)[0] === 'paused' ? { paused: true } : {}) })
  })
  return out
}

/** Fills in var() and relative units, and adds the element's own value where the first or last frame leaves a property out. */
function resolveFrames(c: Computed, list: [number, Decl[]][], easing: string): Frame[] {
  const cx = contextOf(c), frames = new Map<number, Frame>(), all = new Set<string>()
  const frame = (offset: number) => { let f = frames.get(offset); if (!f) frames.set(offset, f = { offset, easing, style: {} }); return f }
  for (const [offset, decls] of list) {
    const f = frame(offset), own: Record<string, Tok[]> = {}
    for (const d of decls) if (d[0].startsWith('--')) own[d[0]] = d[1]
    const get = (name: string) => own[name] ?? c.vars[name] ?? null
    const put = (l: string, t: Tok[]) => {
      l = physical(l, c.rtl)
      if (l === 'animation-timing-function') { f.easing = text(t); return }
      if (STATIC.test(l)) return
      const word = t.length === 1 ? t[0] : ''
      if (word === 'initial' || word === 'unset' && !inherits(l)) t = LONGHANDS.get(l)!.initial
      f.style[l] = computed(t, l, cx, c.fg)
      all.add(l)
    }
    for (const d of decls) {
      if (d[0].startsWith('--')) { const v = substitute(d[1], get); if (v) { f.style[d[0]] = text(v); all.add(d[0]) } }
      else if (!d[2]) put(d[0], d[1])
      else { const v = substitute(d[1], get); if (v) expand(d[0], v, put) }
    }
  }
  const first = frame(0), last = frame(1)
  for (const p of all) { first.style[p] ??= read(c, p); last.style[p] ??= read(c, p) }
  return [...frames.values()].sort((a, b) => a.offset - b.offset)
}
function computed(t: Tok[], prop: string, cx: Context, fg: number): string {
  if (prop === 'font-size') { const n = length(t[0], { ...cx, pct: cx.fs }); if (n >= 0) return n + 'px' }
  return text(mapTokens(t, cx, fg))
}
const mapTokens = (toks: Tok[], cx: Context, fg: number): Tok[] => toks.map(t => {
  if (isDim(t) || isMath(t)) { const v = measure(t, cx); return v === null || !isDim(t) && !hasUnit(t) ? typeof v === 'number' ? v : t : isDim(t) && /^(deg|ms|%)$/.test(t[0]) ? t : lenToTok(v) }
  if (typeof t === 'string' && t[0] === '"') return t
  const c = color(t, fg, cx)
  return !Number.isNaN(c) ? { c } : isFn(t) ? { f: t.f, a: mapTokens(t.a, cx, fg) } : t
})
const hasUnit = (t: Tok): boolean => isDim(t) || isFn(t) && t.a.some(hasUnit)

// ---- between two values ----

const SCRATCH: Context = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false }
const parsed = new Map<string, Tok[]>()
function parse(s: string): Tok[] {
  let t = parsed.get(s)
  if (!t) { if (parsed.size > 2000) parsed.clear(); parsed.set(s, t = tokenize(s)) }
  return t
}

/** The value a fraction t of the way from one CSS value to another. Past the halfway point when there is nothing in between. */
export function interpolate(prop: string, from: string, to: string, t: number): string {
  if (t === 0 || from === to) return from
  if (t === 1) return to
  const a = parse(from), b = parse(to)
  if (prop === 'visibility') return from === 'visible' || to === 'visible' ? t > 0 && t < 1 || (t >= 1 ? to : from) === 'visible' ? 'visible' : 'hidden' : t < 0.5 ? from : to
  if (prop === 'display' || prop === 'content-visibility') return from === 'none' ? to : to === 'none' ? from : t < 0.5 ? from : to
  const r = prop === 'transform' ? transformBetween(a, b, t) : prop === 'box-shadow' || prop === 'text-shadow' || prop === 'filter' || prop === 'backdrop-filter' ? layered(prop, a, b, t) : tokens(pad(prop, a), pad(prop, b), t)
  if (!r) return t < 0.5 ? from : to
  if (prop === 'opacity' || /^(border|outline).*width$|^(padding|width|height|min-|max-)|radius$/.test(prop)) return text(r.map(x => typeof x === 'number' ? Math.max(0, prop === 'opacity' ? Math.min(1, x) : x) : isDim(x) ? [x[0], Math.max(0, x[1])] : x))
  if (prop === 'z-index' || prop === 'order') return String(Math.round(r[0] as number))
  return text(r)
}
const smooth = (a: string, b: string) => { const x = parse(a), y = parse(b); return a !== 'auto' && b !== 'auto' && (tokens(pad('', x), pad('', y), 0.5) !== null || SPECIAL.test(a + b)) }
/** Values whose shape may differ and which still blend: transforms, filters, shadows. */
const SPECIAL = /^(none)?(matrix|translate|rotate|scale|skew|perspective|blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia)|rgba?\([^)]*\) -?[\d.]+px|-?[\d.]+px -?[\d.]+px/

/** translate, rotate and scale have parts that may be left out. */
function pad(prop: string, v: Tok[]): Tok[] {
  if (prop === 'translate') return v[0] === 'none' ? [['px', 0], ['px', 0]] : v.length === 1 ? [v[0], ['px', 0]] : v
  if (prop === 'scale') return v[0] === 'none' ? [1, 1] : v.length === 1 ? [v[0], v[0]] : v
  if (prop === 'rotate') return v[0] === 'none' ? [['deg', 0]] : v
  return v
}
const mixNumber = (a: number, b: number, t: number) => a + (b - a) * t

function tokens(a: Tok[], b: Tok[], t: number): Tok[] | null {
  if (a.length !== b.length) return null
  const out: Tok[] = []
  for (let i = 0; i < a.length; i++) { const v = token(a[i], b[i], t); if (v === null) return null; out.push(v) }
  return out
}
function token(a: Tok, b: Tok, t: number): Tok | null {
  if (typeof a === 'number' && typeof b === 'number') return mixNumber(a, b, t)
  if (typeof a === 'string' && a === b) return a
  if (isDim(a) && isDim(b) && a[0] === b[0]) return [a[0], mixNumber(a[1], b[1], t)]
  const x = color(a, 0, SCRATCH), y = color(b, 0, SCRATCH)
  if (!Number.isNaN(x) && !Number.isNaN(y)) return { c: blend(y, x, Math.max(0, Math.min(1, t))) }
  if (isColorTok(a) || isColorTok(b)) return null
  const p = measure(a, SCRATCH), q = measure(b, SCRATCH)
  if (p !== null && q !== null && !(isDim(a) && /^(deg|ms|fr)$/.test(a[0])) && !(isDim(b) && /^(deg|ms|fr)$/.test(b[0]))) {
    if (plain(p) !== plain(q) || !plain(p) || !plain(q)) return lenToTok(add(scale(p, 1 - t), scale(q, t)))
    return ['px', mixNumber(p, q, t)]
  }
  if (isFn(a) && isFn(b) && a.f === b.f) { const v = tokens(a.a, b.a, t); return v && { f: a.f, a: v } }
  return null
}

/** Shadows and filters: the shorter list is filled up with layers that do nothing. */
function layered(prop: string, a: Tok[], b: Tok[], t: number): Tok[] | null {
  const shadow = prop.endsWith('shadow'), list = (v: Tok[]) => v[0] === 'none' ? [] : shadow ? split(v).map(order) : v.map(x => [x])
  const x = list(a), y = list(b), out: Tok[] = []
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? neutral(y[i]), q = y[i] ?? neutral(x[i]), v = tokens(p, q, t)
    if (!v) return null
    if (shadow && i) out.push(',')
    out.push(...v)
  }
  return out
}
/** color, x, y, blur, spread, inset */
function order(layer: Tok[]): Tok[] {
  const n: Tok[] = layer.filter(t => isDim(t) || t === 0), c = layer.find(t => !n.includes(t) && t !== 'inset') ?? 'currentcolor'
  while (n.length < 4) n.push(['px', 0])
  return [c, ...n.map(x => x === 0 ? ['px', 0] as Tok : x), ...(layer.includes('inset') ? ['inset'] : [])]
}
function neutral(layer: Tok[]): Tok[] {
  return layer.map(t => {
    if (!isFn(t)) return isDim(t) ? [t[0], 0] : isColorTok(t) ? { c: 0 } : t === 'inset' ? t : { c: 0 }
    if (!Number.isNaN(color(t, 0, SCRATCH))) return { c: 0 }
    if (t.f === 'drop-shadow') return { f: t.f, a: neutral(t.a) }
    const one = /^(brightness|contrast|saturate|opacity)$/.test(t.f)
    return { f: t.f, a: t.a.map(x => isDim(x) ? [x[0], one && x[0] === '%' ? 100 : 0] as Tok : isFn(x) ? x : one ? 1 : 0) }
  })
}

const ONES = /^(scale|matrix)/
function transformBetween(a: Tok[], b: Tok[], t: number): Tok[] | null {
  const none = (v: Tok[], like: Tok[]): Tok[] => v[0] !== 'none' ? v : like.map(f => isFn(f) ? { f: f.f, a: f.f === 'matrix' ? tokenize('1,0,0,1,0,0') : f.f === 'rotate3d' ? f.a.map(x => isDim(x) ? [x[0], 0] as Tok : x) : f.a.map(x => x === ',' ? x : ONES.test(f.f) ? 1 : isDim(x) ? [x[0], 0] as Tok : 0) } : f)
  const x = none(a, b), y = none(b, a)
  // The same functions blend one by one, so that a full turn next to a matrix still turns.
  if (x.length === y.length && x.every((f, i) => isFn(f) && isFn(y[i]) && f.f === (y[i] as typeof f).f)) {
    const out = x.map((f, i) => text([f]) === text([y[i]]) ? f : isFn(f) && f.f.startsWith('matrix') ? matrices([f], [y[i]], t)?.[0] ?? null : token(f, y[i], t))
    return out.includes(null) ? null : out as Tok[]
  }
  return matrices(x, y, t)
}
function matrices(x: Tok[], y: Tok[], t: number): Tok[] | null {
  // Different functions: go through the matrices. Percentages need a box, so then there is no smooth way.
  if (/%/.test(text(x) + text(y))) return null
  const m = (v: Tok[]) => toMatrix(transforms({ transform: v }, k => measure(k, SCRATCH), (k, p = 1) => length(k, { ...SCRATCH, pct: p })), { width: 0, height: 0 })
  const p = parts2d(m(x)), q = parts2d(m(y))
  if (!p || !q) return null
  if (Math.abs(p[4] - q[4]) > 180) { if (p[4] > q[4]) p[4] -= 360; else q[4] -= 360 }
  const [tx, ty, sx, sy, r, k] = p.map((v, i) => mixNumber(v, q[i], t))
  return tokenize(matrixString(toMatrix([['translate', tx, ty, 0], ['rotate', r, 0, 0, 1], ['skew', k, 0], ['scale', sx, sy, 1]], { width: 0, height: 0 })))
}
/** Translation, scale, rotation and skew of a flat matrix. */
function parts2d(m: number[]): number[] | null {
  if ([2, 3, 6, 7, 8, 9, 11, 14].some(i => Math.abs(m[i]) > 1e-9)) return null
  const [a, b, , , c, d] = m, sx = Math.hypot(a, b), det = a * d - b * c
  if (!sx || !det) return null
  return [m[12], m[13], sx, det / sx, Math.atan2(b, a) * 180 / Math.PI, Math.atan((a * c + b * d) / det) * 180 / Math.PI]
}

// ---- easing ----

/** An easing function as code. Unknown text is linear. */
export function easing(css: string): (t: number) => number {
  const word = ({ ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] } as Record<string, number[]>)[css]
  if (word) return bezier(word)
  if (css === 'step-start') return t => t > 0 ? 1 : 0
  if (css === 'step-end') return t => t >= 1 ? 1 : 0
  const f = parse(css)[0]
  if (!isFn(f)) return t => t
  const args = split(f.a)
  if (f.f === 'cubic-bezier') return bezier(args.map(a => length(a[0], SCRATCH)))
  if (f.f === 'steps') {
    const n = args[0][0] as number, how = args[1]?.[0] ?? 'end', start = how === 'start' || how === 'jump-start' || how === 'jump-both', jumps = how === 'jump-none' ? n - 1 : how === 'jump-both' ? n + 1 : n
    return t => Math.max(0, Math.min(1, (Math.floor(Math.min(t, 1) * n + 1e-9) + (start ? 1 : 0)) / jumps))
  }
  if (f.f === 'linear') {
    const pts: [number, number][] = []
    for (const a of args) { const v = a.find(x => typeof x === 'number') as number, at = a.filter(isDim).map(x => x[1] / 100); if (at.length) for (const p of at) pts.push([p, v]); else pts.push([NaN, v]) }
    if (pts.length < 2) return t => t
    if (Number.isNaN(pts[0][0])) pts[0][0] = 0
    if (Number.isNaN(pts.at(-1)![0])) pts.at(-1)![0] = 1
    for (let i = 1, last = 0; i < pts.length; i++) if (!Number.isNaN(pts[i][0])) { for (let k = last + 1; k < i; k++) pts[k][0] = mixNumber(pts[last][0], pts[i][0], (k - last) / (i - last)); last = i }
    return t => {
      let i = pts.findIndex(p => p[0] > t)
      if (i < 0) i = pts.length - 1
      if (i === 0) i = 1
      const [a, b] = [pts[i - 1], pts[i]]
      return b[0] === a[0] ? b[1] : mixNumber(a[1], b[1], (t - a[0]) / (b[0] - a[0]))
    }
  }
  return t => t
}
function bezier([x1, y1, x2, y2]: number[]): (t: number) => number {
  const at = (a: number, b: number, s: number) => ((1 + 3 * a - 3 * b) * s + 3 * b - 6 * a) * s * s + 3 * a * s
  return x => {
    if (x <= 0) return x1 ? x * y1 / x1 : 0
    if (x >= 1) return 1
    let lo = 0, hi = 1
    for (let i = 0; i < 30; i++) { const s = (lo + hi) / 2; if (at(x1, x2, s) < x) lo = s; else hi = s }
    return at(y1, y2, (lo + hi) / 2)
  }
}

// ---- applying a frame ----

/** The computed style with some properties replaced, for one frame. Not cached. Pass it to styler.style() or resolved(). */
export function override(c: Computed, style: Record<string, string>): Computed {
  const cx = contextOf(c), raw = { ...c.raw }, inh = Object.assign(Object.create(null), c.inh)
  const next = Object.assign(new Computed(), c, { raw, inh, kids: null, styled: null, out: null, id: 0 })
  for (const k in style) {
    const toks = parse(style[k])
    if (k.startsWith('--')) { next.vars = Object.assign(Object.create(null), next.vars, { [k]: toks }); continue }
    expand(k, toks, (l, t) => {
      l = physical(l, c.rtl)
      if (l === 'color') { const v = color(t[0], c.fg, cx); if (!Number.isNaN(v)) next.fg = v }
      if (l === 'font-size') next.fs = length(t[0], cx) || c.fs
      if (l === 'line-height') next.lh = t[0] === 'normal' ? 0 : length(t[0], { ...cx, pct: next.fs }) * (typeof t[0] === 'number' ? next.fs : 1)
      if (l === 'display') next.display = t[0] as Computed['display']
      ;(inherits(l) ? inh : raw)[l] = t
    })
  }
  return next
}

/** translate, rotate, scale and transform as the protocol's list, for a frame that changes nothing else. */
export function transformList(c: Computed, style: Record<string, string>): Transform[] {
  const cx = contextOf(c), raw = { ...c.raw }
  for (const k of ['transform', 'translate', 'rotate', 'scale']) if (k in style) raw[k] = parse(style[k])
  return transforms(raw, t => measure(t, cx), (t, p = 1) => length(t, { ...cx, pct: p }))
}
