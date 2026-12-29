import type { Len, Transform } from '@dominion/protocol'
import { type Computed, compute_ } from './runtime.ts'
import { inherits, known, LONGHANDS, SHORTHANDS } from './props.ts'
import { lineWidth, overflow, transforms } from './style.ts'
import type { Rect, Tok } from './types.ts'
import { channels, color, type Context, isDim, isFn, isColorTok, length, measure, plain, resolve, split } from './value.ts'

/** Numbers as Chromium prints them: six significant digits. */
export const number = (n: number): string => Number.isNaN(n) ? 'NaN' : String(+(Math.abs(n) >= 1e6 ? n.toFixed(0) : n.toPrecision(6))).replace(/^-0$/, '0').replace(/e([+-])(\d)$/, 'e$10$2')

export function colorText(c: number): string {
  const [r, g, b, a] = channels(c)
  if (a === 1) return `rgb(${r}, ${g}, ${b})`
  const two = Math.round(a * 100) / 100
  return `rgba(${r}, ${g}, ${b}, ${Math.round(two * 255) === (c & 255) ? two : Math.round(a * 1000) / 1000})`
}

const TIGHT = /^(,|\)|\])$/
/** Tokens as CSS text. */
export function text(toks: Tok[]): string {
  let out = ''
  toks.forEach((t, i) => { out += (i && !TIGHT.test(t as string) && toks[i - 1] !== '[' ? ' ' : '') + one(t) })
  return out
}
/** Function names are kept in lower case. Browsers print these with a capital. */
const CAMEL: Record<string, string> = Object.fromEntries('translateX translateY translateZ scaleX scaleY scaleZ rotateX rotateY rotateZ skewX skewY'.split(' ').map(n => [n.toLowerCase(), n]))
function one(t: Tok): string {
  if (typeof t === 'number') return number(t)
  if (typeof t === 'string') return t[0] === '"' ? `"${t.slice(1).replace(/["\\]/g, '\\$&')}"` : t
  if (isDim(t)) return t[0] === 'ms' ? number(t[1] / 1000) + 's' : number(t[1]) + t[0]
  if (isColorTok(t)) return colorText(t.c)
  if (isFn(t)) return t.f === 'url' ? `url("${String(t.a[0]).slice(1)}")` : `${CAMEL[t.f] ?? t.f}(${text(t.a)})`
  return `var(${t.v}${t.d ? ', ' + text(t.d) : ''})`
}

const NAMES = /^(animation-name|font-family|content|will-change|transition-property|container-name|cursor)$/
const SIDES = ['top', 'right', 'bottom', 'left']

/** getComputedStyle(el)[prop]. With a rect it gives used sizes, as browsers do for elements that have a box. */
export function resolved(c: Computed, prop: string, rect?: Rect): string {
  if (prop.startsWith('--')) return c.vars[prop] ? text(c.vars[prop]) : ''
  const name = known(prop)
  if (!name) return ''
  if (name in SHORTHANDS) return shorthand(c, name, rect)
  const cx = c.cx!, toks = value(c, name)
  const px = (v: number) => number(v) + 'px'
  if (name === 'display') return c.display
  if (name === 'color') return colorText(c.fg)
  if (name === 'font-size') return px(c.fs)
  if (name === 'line-height') return toks[0] === 'normal' ? 'normal' : px(c.lh)
  if (name === 'direction') return c.rtl ? 'rtl' : 'ltr'
  if (rect) {
    if (name === 'width' || name === 'height') { if (c.display !== 'inline') return px(content(c, name, rect)) }
    else if (/^padding-/.test(name)) return px(used(toks[0], cx, rect.width))
    else if (name === 'transform-origin' || name === 'perspective-origin') {
      const p = place(toks, cx)
      return [px(resolve(p[0], rect.width)), px(resolve(p[1], rect.height)), ...(toks[2] !== undefined && length(toks[2], cx) ? [px(length(toks[2], cx))] : [])].join(' ')
    } else if (SIDES.includes(name) && rect[name as 'top'] !== undefined) return px(rect[name as 'top']!)
  }
  if (/^border-.*-width$|^outline-width$|^column-rule-width$/.test(name)) {
    const st = value(c, name.replace('width', 'style'))[0]
    return st === 'none' || st === 'hidden' ? '0px' : px(lineWidth(toks[0], t => length(t, cx)))
  }
  if (name === 'overflow-x' || name === 'overflow-y') return overflow(c.raw)[name === 'overflow-x' ? 0 : 1]
  if (name === 'transform') return matrixText(c, rect)
  if (name === 'box-shadow' || name === 'text-shadow') return toks[0] === 'none' ? 'none' : split(toks).map(l => shadow(l, name === 'box-shadow', c)).join(', ')
  if (name === 'filter' || name === 'backdrop-filter') return toks.map(t => isFn(t) && t.f === 'drop-shadow' ? `drop-shadow(${shadow(t.a, false, c)})` : isFn(t) ? `${t.f}(${t.a.map(a => isDim(a) && a[0] === '%' ? number(a[1] / 100) : one(a)).join(' ')})` : one(t)).join(' ')
  if (name === 'font-family') return split(toks).map(f => f.map(x => typeof x === 'string' && x[0] === '"' && /^"(-?[a-z_][\w-]*)$/i.test(x) ? x.slice(1) : one(x)).join(' ')).join(', ')
  if (name === 'text-align' && toks[0] === 'match-parent') return 'start'
  if (/^(opacity|scale|.*-opacity)$/.test(name)) return toks.map(t => isDim(t) && t[0] === '%' ? number(t[1] / 100) : one(t)).join(' ')
  if (name === 'aspect-ratio') return toks.map(one).join(' ')
  if (/^border-.*-radius$/.test(name) && toks.length === 2 && one(toks[0]) === one(toks[1])) return one(toks[0])
  if (name === 'object-position' || name === 'background-position' || name === 'mask-position') return split(toks).map(p => place(p, cx).map(lenText).join(' ')).join(', ')
  if (/-image$/.test(name)) return toks.map((t, i) => (i && t !== ',' ? ' ' : '') + (isFn(t) ? gradient(t) : one(t))).join('')
  if (LONGHANDS.get(name)!.types.has('L')) return text(toks.map(t => t === 0 ? ['px', 0] as Tok : t))
  return text(toks)
}

/** The computed tokens of a longhand. */
export function value(c: Computed, name: string): Tok[] {
  const own = inherits(name) ? c.inh[name] : c.raw[name]
  const toks = own ?? LONGHANDS.get(name)!.initial
  return NAMES.test(name) ? toks : compute_(toks, c.cx!, c.fg)
}

const lenText = (v: Len): string => plain(v) ? number(v) + 'px' : typeof v[0] === 'string' ? `${v[0]}(${(v.slice(1) as Len[]).map(lenText).join(', ')})`
  : v[0] === 0 ? number(v[1] as number) + '%' : `calc(${number(v[1] as number)}% ${v[0] < 0 ? '-' : '+'} ${number(Math.abs(v[0]))}px)`
const used = (t: Tok, cx: Context, full: number) => length(t, { ...cx, pct: full }) || 0

/** rect is the border box; width and height follow box-sizing. */
function content(c: Computed, name: string, rect: Rect): number {
  if (value(c, 'box-sizing')[0] === 'border-box') return rect[name as 'width']
  const sides = name === 'width' ? ['left', 'right'] : ['top', 'bottom']
  return Math.max(0, rect[name as 'width'] - sides.reduce((n, s) => n + parseFloat(resolved(c, 'padding-' + s, rect)) + parseFloat(resolved(c, `border-${s}-width`)), 0))
}

function shadow(layer: Tok[], spread: boolean, c: Computed): string {
  const cx = c.cx!, n = layer.map(t => length(t, cx)).filter(x => !Number.isNaN(x)), col = layer.find(t => t !== 'inset' && Number.isNaN(length(t, cx)))
  const v = color(col ?? 'currentcolor', c.fg, cx)
  return [colorText(Number.isNaN(v) ? 0 : v), ...[0, 1, 2, 3].slice(0, spread ? 4 : 3).map(i => number(n[i] ?? 0) + 'px'), ...(layer.includes('inset') ? ['inset'] : [])].join(' ')
}

function gradient(t: { f: string; a: Tok[] }): string {
  if (t.f === 'url') return one(t)
  const args = split(t.a).map(a => a.filter((x, i) => !(x === 'in' || a[i - 1] === 'in')))
  const head = args[0].join() === 'to,bottom' || !args[0].length || isDim(args[0][0]) && args[0][0][0] === 'deg' && args[0][0][1] === 180 && args[0].length === 1 ? args.slice(1) : args
  return `${t.f}(${head.map(text).join(', ')})`
}

const PLACE: Record<string, number> = { left: 0, top: 0, center: 50, right: 100, bottom: 100 }
export function place(toks: Tok[], cx: Context): [Len, Len] {
  const v = (t: Tok): Len => typeof t === 'string' ? [0, PLACE[t] ?? 0] : isDim(t) && t[0] === '%' ? [0, t[1]] : measure(t, cx) ?? 0
  if (toks.length === 4) {
    const edge = (k: Tok, t: Tok): Len => { const l = v(t); return PLACE[k as string] === 100 ? plain(l) ? [-l, 100] : [-(l[0] as number), 100 - (l[1] as number)] : l }
    const [a, b, d, e] = toks, first = edge(a, b), second = edge(d, e)
    return a === 'top' || a === 'bottom' ? [second, first] : [first, second]
  }
  const [a, b = 'center'] = toks
  return a === 'top' || a === 'bottom' || b === 'left' || b === 'right' ? [v(b), v(a)] : [v(a), v(b)]
}

function shorthand(c: Computed, name: string, rect?: Rect): string {
  const longs = SHORTHANDS[name].map(l => l.replace('>', '')), v = longs.map(l => resolved(c, l, rect))
  const same = v.every(x => x === v[0])
  if (/^(border(-(top|right|bottom|left|inline|block)(-start|-end)?)?|outline|column-rule)$/.test(name)) {
    const third = v.length / 3, [w, s, col] = [0, 1, 2].map(i => v.slice(i * third, (i + 1) * third))
    return [w, s, col].every(g => g.every(x => x === g[0])) ? (/^(outline|column)/.test(name) ? [col[0], s[0], w[0]] : [w[0], s[0], col[0]]).join(' ') : ''
  }
  if (name === 'white-space') return ({ 'collapse wrap': 'normal', 'collapse nowrap': 'nowrap', 'preserve nowrap': 'pre', 'preserve wrap': 'pre-wrap', 'preserve-breaks wrap': 'pre-line', 'break-spaces wrap': 'break-spaces' } as Record<string, string>)[v.join(' ')] ?? v.join(' ')
  if (longs.length === 1) return v[0]
  if (longs.length === 2) return same ? v[0] : v.join(' ')
  if (name === 'border-radius' || longs.length === 4 && /^(margin|padding|inset|scroll|border-(width|style|color))/.test(name)) {
    if (same) return v[0]
    if (v[1] !== v[3]) return v.join(' ')
    return v[0] === v[2] ? `${v[0]} ${v[1]}` : v.slice(0, 3).join(' ')
  }
  if (name === 'grid-area' || /^grid-(row|column)$/.test(name)) return v.join(' / ')
  if (name === 'text-decoration') return [v[0], ...(v[3] === 'auto' ? [] : [v[3]]), ...(v[1] === 'solid' ? [] : [v[1]]), ...(v[2] === colorText(c.fg) ? [] : [v[2]])].join(' ')
  if (name === 'flex') return v.join(' ')
  if (name === 'font') return [v[0], v[2], v[4]].filter(x => x !== 'normal' && x !== '400').join(' ') + (v[5] === 'normal' ? '' : ' / ' + v[5]) + ' ' + v[6]
  if (name === 'transition') return split2(v[0]).map((p, i) => [p, ...[1, 2, 3].map(k => split2(v[k])[i % split2(v[k]).length])].filter((x, k) => !(k === 2 && x === 'ease' || k === 3 && x === '0s' || k === 1 && x === '0s' && false)).join(' ')).join(', ')
  if (name === 'background') return [v[7], v[0], v[3], v[4], v[1] + ' / ' + v[2], v[5], v[6]].join(' ')
  return v.join(' ')
}
const split2 = (s: string) => s.split(/,\s*(?![^(]*\))/)

// ---- matrices ----

type M = number[]
const IDENTITY: M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** A quarter turn is exact. */
const exact = (n: number) => Math.abs(n) < 1e-15 ? 0 : n
/** Column-major, as matrix3d() lists them. */
export function multiply(a: M, b: M): M {
  const o = new Array<number>(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
export function toMatrix(list: Transform[], box: { width: number; height: number }): M {
  let m = IDENTITY
  for (const t of list) {
    const n = IDENTITY.slice(), rad = Math.PI / 180
    switch (t[0]) {
      case 'translate': n[12] = resolve(t[1], box.width); n[13] = resolve(t[2], box.height); n[14] = t[3]; break
      case 'scale': n[0] = t[1]; n[5] = t[2]; n[10] = t[3]; break
      case 'skew': n[4] = Math.tan(t[1] * rad); n[1] = Math.tan(t[2] * rad); break
      case 'perspective': if (t[1] > 0) n[11] = -1 / Math.max(1, t[1]); break
      case 'matrix': { const v = t.slice(1) as number[]; if (v.length === 6) { n[0] = v[0]; n[1] = v[1]; n[4] = v[2]; n[5] = v[3]; n[12] = v[4]; n[13] = v[5] } else v.forEach((x, i) => { n[i] = x }); break }
      case 'rotate': {
        const [, deg, ax, ay, az] = t, d = Math.hypot(ax, ay, az)
        if (!d) break
        const x = ax / d, y = ay / d, z = az / d, s = exact(Math.sin(deg * rad)), c = exact(Math.cos(deg * rad)), k = 1 - c
        n[0] = x * x * k + c; n[1] = y * x * k + z * s; n[2] = z * x * k - y * s
        n[4] = x * y * k - z * s; n[5] = y * y * k + c; n[6] = z * y * k + x * s
        n[8] = x * z * k + y * s; n[9] = y * z * k - x * s; n[10] = z * z * k + c
      }
    }
    m = multiply(m, n)
  }
  return m
}
export const matrixString = (m: M): string => [2, 3, 6, 7, 8, 9, 11, 14].every(i => Math.abs(m[i]) < 1e-9) && Math.abs(m[10] - 1) < 1e-9 && Math.abs(m[15] - 1) < 1e-9
  ? `matrix(${[0, 1, 4, 5, 12, 13].map(i => number(m[i])).join(', ')})` : `matrix3d(${m.map(number).join(', ')})`

/** The `transform` property alone. translate, rotate and scale are properties of their own. */
function matrixText(c: Computed, rect?: Rect): string {
  const t = c.raw.transform
  if (!t || t[0] === 'none') return 'none'
  const cx = c.cx!
  return matrixString(toMatrix(transforms({ transform: t }, x => measure(x, cx), (x, p = 1) => length(x, { ...cx, pct: p })), rect ?? { width: 0, height: 0 }))
}
/** translate, rotate, scale and transform together. The transform origin is not in it. */
export function matrix(c: Computed, box: { width: number; height: number }): number[] {
  const cx = c.cx!
  return toMatrix(transforms(c.raw, x => measure(x, cx), (x, p = 1) => length(x, { ...cx, pct: p })), box)
}
