import type { Len } from '@dominion/protocol'
import type { Tok } from './types.ts'

/** What relative units, percentages and light-dark() resolve against. cw and ch are the size container's. */
export interface Context {
  fs: number; rem: number; vw: number; vh: number; pct: number; dark: boolean
  usedViewport: boolean; lh?: number; rlh?: number; cw?: number; ch?: number
}

const PX: Record<string, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 }
const DEG: Record<string, number> = { deg: 1, rad: 180 / Math.PI, grad: 0.9, turn: 360 }
const RELATIVE = /^(r?em|r?ex|r?ch|r?cap|r?ic|r?lh|[sdl]?v([whib]|min|max)|cq([whib]|min|max)|fr|dppx|dpi|dpcm|x|hz|khz|%)$/

export function dimension(unit: string, n: number): Tok {
  unit = unit.toLowerCase()
  return unit in PX ? ['px', n * PX[unit]] : unit in DEG ? ['deg', n * DEG[unit]] : unit === 's' ? ['ms', n * 1000] : [unit, n]
}
export const isUnit = (u: string) => u in PX || u in DEG || u === 'ms' || RELATIVE.test(u)

export const isFn = (t: Tok | undefined): t is { f: string; a: Tok[] } => typeof t === 'object' && !Array.isArray(t) && 'f' in t
export const isDim = (t: Tok | undefined): t is [string, number] => Array.isArray(t)
export const isColorTok = (t: Tok | undefined): t is { c: number } => typeof t === 'object' && !Array.isArray(t) && 'c' in t

const TOKEN = /\s+|\/\*[^]*?(?:\*\/|$)|"((?:[^"\\]|\\[^])*)"?|'((?:[^'\\]|\\[^])*)'?|url\(\s*([^"')\s][^)]*?)\s*\)|#([\w-]+)|([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(%|[a-z]+)?|(--(?:[\w\u0080-\uffff-]|\\[^])*)|(-?(?:[a-z_\u0080-\uffff]|\\[^])(?:[\w\u0080-\uffff-]|\\[^])*)(\()?|[^]/gi

/** Keeps the case of names. Property code lowers keywords. */
export function tokenize(text: string): Tok[] {
  const stack: Tok[][] = [[]]
  for (const m of text.matchAll(TOKEN)) {
    const out = stack[stack.length - 1], all = m[0], ch = all[0]
    if (m[1] !== undefined || m[2] !== undefined) out.push('"' + unescape(m[1] ?? m[2]))
    else if (m[3] !== undefined) out.push({ f: 'url', a: ['"' + unescape(m[3])] })
    else if (m[4] !== undefined) out.push(/^([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(m[4]) ? { c: hex(m[4]) } : all)
    else if (m[5] !== undefined) out.push(m[6] ? dimension(m[6], +m[5]) : +m[5])
    else if (m[7] !== undefined) out.push(unescape(m[7]))
    else if (m[9] || ch === '(') {
      const a: Tok[] = []
      out.push({ f: (m[8] ?? '').toLowerCase(), a })
      stack.push(a)
    } else if (ch === ')') {
      if (stack.length === 1) continue
      stack.pop()
      const parent = stack[stack.length - 1], fn = parent[parent.length - 1] as { f: string; a: Tok[] }
      if (fn.f === 'var') parent[parent.length - 1] = fn.a.length > 1 ? { v: fn.a[0] as string, d: fn.a.slice(2) } : { v: fn.a[0] as string }
    } else if (m[8] !== undefined) out.push(unescape(m[8]))
    else if (/[^\s]/.test(ch) && !all.startsWith('/*')) out.push(ch)
  }
  return stack[0]
}
export const unescape = (s: string) => s.includes('\\')
  ? s.replace(/\\(?:([\da-f]{1,6})\s?|\n|([^]))/gi, (_, h, c) => h ? String.fromCodePoint(parseInt(h, 16) || 0xfffd) : c ?? '') : s

export const hasVar = (toks: Tok[]): boolean => toks.some(t => typeof t === 'object' && !Array.isArray(t) && ('v' in t || ('f' in t && hasVar(t.a))))

/** Replaces var(). null when a variable has no value and no fallback. */
export function substitute(toks: Tok[], get: (name: string) => Tok[] | null): Tok[] | null {
  let out: Tok[] | null = null
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    let r: Tok[] | null | undefined
    if (typeof t === 'object' && !Array.isArray(t)) {
      if ('v' in t) r = get(t.v) ?? (t.d ? substitute(t.d, get) : null)
      else if ('f' in t) {
        const a = substitute(t.a, get)
        r = a && (a === t.a ? undefined : [{ f: t.f, a }])
      }
    }
    if (r === null) return null
    if (r) (out ??= toks.slice(0, i)).push(...r)
    else out?.push(t)
  }
  return out ?? toks
}

export function split(toks: Tok[], by = ','): Tok[][] {
  const out: Tok[][] = [[]]
  for (const t of toks) t === by ? out.push([]) : out[out.length - 1].push(t)
  return out
}

// ---- numbers and lengths ----

const BIG = 33554400 // what Chromium clamps infinity to
export const plain = (v: Len): v is number => typeof v === 'number'
const nested = (v: Len): v is ['min' | 'max', ...Len[]] => Array.isArray(v) && typeof v[0] === 'string'

export function add(a: Len, b: Len): Len {
  if (plain(a) && plain(b)) return a + b
  if (nested(a)) return [a[0], ...(a.slice(1) as Len[]).map(x => add(x, b))]
  if (nested(b)) return add(b, a)
  const [p, q] = plain(a) ? [a, 0] : a as [number, number], [r, s] = plain(b) ? [b, 0] : b as [number, number]
  return q + s === 0 ? p + r : [p + r, q + s]
}
export function scale(a: Len, n: number): Len {
  if (plain(a)) return a * n
  if (nested(a)) return [n < 0 ? a[0] === 'min' ? 'max' : 'min' : a[0], ...(a.slice(1) as Len[]).map(x => scale(x, n))]
  return [(a[0] as number) * n, (a[1] as number) * n]
}
function extreme(which: 'min' | 'max', list: Len[]): Len {
  if (list.every(plain)) return Math[which](...list as number[])
  return [which, ...list.flatMap(x => nested(x) && x[0] === which ? x.slice(1) as Len[] : [x])]
}
/** Points, given what 100% is. */
export function resolve(v: Len, full: number): number {
  return plain(v) ? v : nested(v) ? Math[v[0]](...(v.slice(1) as Len[]).map(x => resolve(x, full))) : (v[0] as number) + (v[1] as number) / 100 * full
}
const bad = (v: Len): boolean => plain(v) ? Number.isNaN(v) : v.some(x => typeof x !== 'string' && bad(x as Len))

/** A number, a length in points, an angle in degrees or a time in ms. Percentages stay. null when it is none of these. */
export function measure(t: Tok | undefined, cx: Context): Len | null {
  const v = value(t, cx)
  return bad(v) ? null : plain(v) && Math.abs(v) > BIG ? Math.sign(v) * BIG : v
}
/** The same with percentages resolved against cx.pct, or NaN. */
export function length(t: Tok | undefined, cx: Context): number {
  return resolve(value(t, cx), cx.pct)
}

function value(t: Tok | undefined, cx: Context): Len {
  if (typeof t === 'number') return t
  if (typeof t === 'string') return t === 'infinity' ? Infinity : t === '-infinity' ? -Infinity : t === 'pi' ? Math.PI : t === 'e' ? Math.E : NaN
  if (isDim(t)) return unit(t[0], t[1], cx)
  if (!isFn(t)) return NaN
  const f = t.f.replace(/^-(webkit|moz)-/, '')
  if (f === 'env') return t.a.length > 2 && !String(t.a[0]).startsWith('safe-area') ? sum(t.a.slice(2), cx) : 0
  if (f === 'calc' || f === '') return sum(t.a, cx)
  if (!MATH.test(f)) return NaN
  const parts = split(t.a)
  let how = 'nearest'
  if (f === 'round' && typeof parts[0][0] === 'string') how = parts.shift()![0] as string
  const args = parts.map(a => a.length === 1 && a[0] === 'none' ? null : sum(a, cx))
  if (f === 'min' || f === 'max') return extreme(f, args as Len[])
  if (f === 'clamp') {
    const [lo, mid, hi] = args
    const upper = hi === null ? mid! : extreme('min', [mid!, hi])
    return lo === null ? upper : extreme('max', [lo, upper])
  }
  if (!args.every(x => typeof x === 'number')) return NaN
  const [a, b = 1] = args as number[], rad = Math.PI / 180
  switch (f) {
    case 'abs': return Math.abs(a)
    case 'sign': return Math.sign(a)
    case 'mod': return a - b * Math.floor(a / b)
    case 'rem': return a % b
    case 'round': return (how === 'up' ? Math.ceil : how === 'down' ? Math.floor : how === 'to-zero' ? Math.trunc : Math.round)(a / b) * b
    case 'pow': return a ** b
    case 'sqrt': return Math.sqrt(a)
    case 'exp': return Math.exp(a)
    case 'log': return args.length > 1 ? Math.log(a) / Math.log(b) : Math.log(a)
    case 'hypot': return Math.hypot(...args as number[])
    // An angle arrives in degrees, a plain number is in radians.
    case 'sin': case 'cos': case 'tan': return Math[f](hasAngle(t.a) ? a * rad : a)
    case 'asin': case 'acos': case 'atan': return Math[f](a) / rad
    case 'atan2': return Math.atan2(a, b) / rad
  }
  return NaN
}
const MATH = /^(min|max|clamp|abs|sign|mod|rem|round|pow|sqrt|exp|log|hypot|a?(sin|cos|tan)|atan2)$/
export const isMath = (t: Tok | undefined) => isFn(t) && (t.f === '' || /^(-webkit-|-moz-)?calc$/.test(t.f) || MATH.test(t.f))
const hasAngle = (a: Tok[]): boolean => a.some(t => isDim(t) ? t[0] === 'deg' : isFn(t) && (/^(asin|acos|atan2?)$/.test(t.f) || hasAngle(t.a)))

function unit(u: string, n: number, cx: Context): Len {
  switch (u) {
    case 'px': case 'deg': case 'ms': return n
    case 'rem': return n * cx.rem
    case 'em': return n * cx.fs
    case '%': return n === 0 ? [0, 0] : [0, n]
    case 'ch': case 'ex': return n * cx.fs / 2
    case 'rch': case 'rex': return n * cx.rem / 2
    case 'ic': return n * cx.fs
    case 'cap': return n * cx.fs * 0.7
    case 'lh': return n * (cx.lh || cx.fs * 1.2)
    case 'rlh': return n * (cx.rlh || cx.rem * 1.2)
    case 'dppx': case 'x': return n
    case 'dpi': return n / 96
  }
  const cq = /^cq(w|h|i|b|min|max)$/.exec(u), vp = cq ?? /^[sdl]?v(w|h|i|b|min|max)$/.exec(u)
  if (!vp) return NaN
  if (!cq || cx.cw === undefined) cx.usedViewport = true
  const w = cq && cx.cw !== undefined ? cx.cw : cx.vw, h = cq && cx.ch !== undefined ? cx.ch : cx.vh, k = vp[1]
  return n / 100 * (k === 'min' ? Math.min(w, h) : k === 'max' ? Math.max(w, h) : k === 'w' || k === 'i' ? w : h)
}

function sum(toks: Tok[], cx: Context): Len {
  let total: Len = 0, sign = 1, product: Len = NaN, op = ''
  for (const t of toks) {
    if (t === '+' || t === '-') { total = add(total, scale(product, sign)); sign = t === '+' ? 1 : -1; op = ''; product = NaN }
    else if (t === '*' || t === '/') op = t
    else {
      const n = value(t, cx)
      if (op === '*') product = plain(n) ? scale(product, n) : plain(product) ? scale(n, product) : NaN
      else if (op === '/') product = plain(n) ? scale(product, 1 / n) : NaN
      else if (typeof product === 'number' && Number.isNaN(product)) product = n
      else { total = add(total, scale(product, sign)); sign = 1; product = n } // "1px -2px" after substitution
      op = ''
    }
  }
  return add(total, scale(product, sign))
}

// ---- colors ----

const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
export const rgba = (r: number, g: number, b: number, a: number) => (byte(r) << 24 | byte(g) << 16 | byte(b) << 8 | byte(a * 255)) >>> 0
export const channels = (c: number) => [c >>> 24, c >>> 16 & 255, c >>> 8 & 255, (c & 255) / 255]

function hex(h: string): number {
  if (h.length < 5) h = h.replace(/./g, '$&$&')
  return parseInt(h.length === 6 ? h + 'ff' : h, 16)
}

type Vec = number[]
const toLinear = (v: number) => Math.abs(v) <= 0.04045 ? v / 12.92 : Math.sign(v) * ((Math.abs(v) + 0.055) / 1.055) ** 2.4
const fromLinear = (v: number) => Math.abs(v) <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * Math.abs(v) ** (1 / 2.4) - 0.055)
const times = (m: Vec, [a, b, c]: Vec): Vec => [0, 3, 6].map(i => m[i] * a + m[i + 1] * b + m[i + 2] * c)
const cos = (deg: number) => Math.cos(deg * Math.PI / 180), sin = (deg: number) => Math.sin(deg * Math.PI / 180)
const polar = ([l, a, b]: Vec): Vec => [l, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360]
const flat = ([l, c, h]: Vec): Vec => [l, c * cos(h), c * sin(h)]

const LMS = [0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005]
const UNLMS = [4.0767416621, -3.3077115913, 0.2309699292, -1.2684380046, 2.6097574011, -0.3413193965, -0.0041960863, -0.7034186147, 1.707614701]
const LAB = [0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099, 0.0259040371, 0.7827717662, -0.808675766]
const UNLAB = [1, 0.3963377774, 0.2158037573, 1, -0.1055613458, -0.0638541728, 1, -0.0894841775, -1.291485548]
// Linear sRGB and XYZ with a D50 white, and D65
const D50 = [0.4360657, 0.3851515, 0.1430784, 0.2224932, 0.7168870, 0.0606169, 0.0139239, 0.0970814, 0.7140994]
const UND50 = [3.1341359, -1.6173863, -0.4906619, -0.9787955, 1.9162544, 0.0334427, 0.0719554, -0.2289768, 1.4053860]
const UND65 = [3.2409699, -1.5373832, -0.4986108, -0.9692436, 1.8759675, 0.0415551, 0.0556301, -0.2039770, 1.0569715]
const P3 = [1.2249402, -0.2249402, 0, -0.0420570, 1.0420570, 0, -0.0196376, -0.0786361, 1.0982736]
const WHITE = [0.9642956, 1, 0.8251046]

/** From sRGB, 0 to 1, to the space a color function is written in, and back. */
const SPACES: Record<string, { to: (c: Vec) => Vec; from: (c: Vec) => Vec; names: string; full: Vec }> = {
  rgb: { to: c => c.map(v => v * 255), from: c => c.map(v => v / 255), names: 'rgb', full: [255, 255, 255] },
  srgb: { to: c => c, from: c => c, names: 'rgb', full: [1, 1, 1] },
  'srgb-linear': { to: c => c.map(toLinear), from: c => c.map(fromLinear), names: 'rgb', full: [1, 1, 1] },
  'display-p3': { to: c => c, from: c => times(P3, c.map(toLinear)).map(fromLinear), names: 'rgb', full: [1, 1, 1] },
  xyz: { to: c => c, from: c => times(UND65, c).map(fromLinear), names: 'xyz', full: [1, 1, 1] },
  hsl: {
    names: 'hsl', full: [360, 100, 100],
    to: ([r, g, b]) => {
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2
      const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l * 100]
    },
    from: ([h, s, l]) => {
      s = Math.max(0, s) / 100; l /= 100
      return [0, 8, 4].map(n => {
        const k = (n + (h % 360 + 360) % 360 / 30) % 12
        return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
      })
    },
  },
  hwb: {
    names: 'hwb', full: [360, 100, 100],
    to: c => [SPACES.hsl.to(c)[0], Math.min(...c) * 100, 100 - Math.max(...c) * 100],
    from: ([h, w, b]) => {
      w /= 100; b /= 100
      return w + b >= 1 ? [w / (w + b), w / (w + b), w / (w + b)] : SPACES.hsl.from([h, 100, 50]).map(v => v * (1 - w - b) + w)
    },
  },
  oklab: {
    names: 'lab', full: [1, 0.4, 0.4],
    to: c => times(LAB, times(LMS, c.map(toLinear)).map(Math.cbrt)),
    from: c => times(UNLMS, times(UNLAB, c).map(v => v ** 3)).map(fromLinear),
  },
  oklch: { names: 'lch', full: [1, 0.4, 360], to: c => polar(SPACES.oklab.to(c)), from: c => SPACES.oklab.from(flat(c)) },
  lab: {
    names: 'lab', full: [100, 125, 125],
    to: c => {
      const [x, y, z] = times(D50, c.map(toLinear)).map((v, i) => (v /= WHITE[i]) > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116)
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
    },
    from: ([l, a, b]) => {
      const y = (l + 16) / 116
      return times(UND50, [y + a / 500, y, y - b / 200].map((v, i) => WHITE[i] * (v ** 3 > 216 / 24389 ? v ** 3 : (116 * v - 16) / (24389 / 27)))).map(fromLinear)
    },
  },
  lch: { names: 'lch', full: [100, 150, 360], to: c => polar(SPACES.lab.to(c)), from: c => SPACES.lab.from(flat(c)) },
}
const ALIAS: Record<string, string> = { rgba: 'rgb', hsla: 'hsl', 'xyz-d65': 'xyz' }

const unpack = (c: number): Vec => channels(c).slice(0, 3).map(v => v / 255)
const pack = ([r, g, b]: Vec, alpha: number) => Number.isNaN(r + g + b + alpha) ? NaN : rgba(r * 255, g * 255, b * 255, alpha)

/** Mixes two colors with weights p and 1 - p, on premultiplied channels, as CSS does. */
export function blend(x: number, y: number, p: number, space = 'srgb', hue = 'shorter', alphaScale = 1): number {
  const s = SPACES[ALIAS[space] ?? space] ?? SPACES.oklab, q = 1 - p
  const xa = (x & 255) / 255, ya = (y & 255) / 255, alpha = xa * p + ya * q
  if (!alpha) return 0
  const a = s.to(unpack(x)), b = s.to(unpack(y)), h = s.names.indexOf('h')
  const out = a.map((v, i) => (v * xa * p + b[i] * ya * q) / alpha)
  if (h >= 0) {
    const dull = (c: Vec) => s.names === 'lch' ? c[1] < 1e-4 * s.full[1] * 10 : c[1] < 0.01
    let ha = a[h], hb = b[h]
    if (!xa || dull(a)) ha = hb
    if (!ya || dull(b)) hb = ha
    let d = ((hb - ha) % 360 + 360) % 360
    if (hue === 'shorter' ? d > 180 : hue === 'longer' ? d < 180 && d > 0 : hue === 'decreasing') d -= 360
    out[h] = ha + d * q
  }
  return pack(s.from(out), alpha * alphaScale)
}

// The grammar of https://drafts.csswg.org/css-color-5/. One mistake makes the color, and with it the declaration, invalid.

/** What a number, or math that is one, stands for: '#' a number, '%', 'deg' or another unit. '' when it is none. `names`: channel keywords of a relative color. */
function kind(t: Tok | undefined, names = ''): string {
  if (typeof t === 'number') return '#'
  if (typeof t === 'string') return /^(-?infinity|pi|e)$/.test(t) || names && (t === 'alpha' || t.length === 1 && names.includes(t)) ? '#' : ''
  if (isDim(t)) return UNITS.test(t[0]) ? 'px' : t[0]
  if (!isMath(t)) return isFn(t) && t.f === 'env' ? '#' : ''
  const { f, a } = t as { f: string; a: Tok[] }, parts = split(a)
  if (f === '' || /calc$/.test(f)) return parts.length === 1 ? sumKind(a, names) : ''
  if (f === 'round' && /^(nearest|up|down|to-zero)$/.test(String(parts[0][0]))) parts.shift()
  const kinds = parts.filter(p => !(f === 'clamp' && p.length === 1 && p[0] === 'none')).map(p => sumKind(p, names)), k = kinds[0]
  if (!k || kinds.some(x => x !== k)) return ''
  if (/^(sin|cos|tan)$/.test(f)) return k === '#' || k === 'deg' ? '#' : ''
  if (/^(asin|acos|atan|pow|sqrt|log|exp)$/.test(f) && k !== '#') return ''
  return /^a(sin|cos|tan2?)$/.test(f) ? 'deg' : f === 'sign' ? '#' : k
}
const UNITS = /^(?!%$|deg$|ms$|fr$|dppx$|dpi$|x$)/
/** Sums need the same kind on both sides. Of a product only one factor may have a unit, and dividing by the same unit removes it. */
function sumKind(toks: Tok[], names: string): string {
  let all = '', now = '', op = ''
  for (const t of toks) {
    if (t === '+' || t === '-' || t === '*' || t === '/') {
      if (op || !now) return ''
      if (t === '+' || t === '-') { if (all && all !== now) return ''; all = now; now = '' }
      op = t
      continue
    }
    const k = kind(t, names)
    if (!k || now && !op) return ''
    if (op === '*') { if (now !== '#' && k !== '#') return ''; now = now === '#' ? k : now }
    else if (op === '/') { if (k !== '#' && k !== now) return ''; now = k === '#' ? now : '#' }
    else now = k
    op = ''
  }
  return op || !now || all && all !== now ? '' : now
}

const HUE = /^(hsl|hwb|lch|oklch)$/, PREDEFINED = /^(srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65)$/
/** Three channels and an alpha: with commas as in CSS 3, or with spaces and a slash. `name` is the function's, without the a of rgba. */
function wellFormed(name: string, args: Tok[], names: string): boolean {
  const relative = args[0] === 'from', hue = HUE.test(name) ? names.indexOf('h') : -1
  if (relative) args = args.slice(2)
  if (name === 'color') { if (!PREDEFINED.test(String(args[0]))) return false; args = args.slice(1) }
  const keywords = relative ? names : ''
  if (args.includes(',')) {
    if (relative || name !== 'rgb' && name !== 'hsl') return false
    const parts = split(args)
    if (parts.length < 3 || parts.length > 4 || parts.some(p => p.length !== 1)) return false
    const [a, b, c, alpha = '#'] = parts.map(p => kind(p[0]))
    return (alpha === '#' || alpha === '%') && (name === 'rgb' ? (a === '#' || a === '%') && b === a && c === a : (a === '#' || a === 'deg') && b === '%' && c === '%')
  }
  if (args.length !== 3 && !(args.length === 5 && args[3] === '/')) return false
  return args.every((t, i) => {
    if (i === 3 || t === 'none') return true
    const k = kind(t, keywords)
    return k === '#' || k === (i === hue ? 'deg' : '%')
  })
}
const lowered = (toks: Tok[]): Tok[] => toks.map(t => typeof t === 'string' ? t.toLowerCase() : t)

function mix(args: Tok[], current: number, cx: Context): number {
  const [how, ...rest] = split(args).map(lowered), hues = /^(hsl|hwb|lch|oklch)$/.test(String(how[1]))
  if (how[0] !== 'in' || !(PREDEFINED.test(String(how[1])) || /^(ok)?lab$/.test(String(how[1])) || hues)) return NaN
  if (how.length !== 2 && !(hues && how.length === 4 && /^(shorter|longer|increasing|decreasing)$/.test(String(how[2])) && how[3] === 'hue')) return NaN
  // A color and, before or after it, a percentage from 0 to 100
  if (!rest.every(p => p.length === 1 || p.length === 2 && p.filter(t => kind(t) === '%' && !(isDim(t) && (t[1] < 0 || t[1] > 100))).length === 1)) return NaN
  const parts = rest.map(p => {
    const pct = p.find(t => isDim(t) && t[0] === '%' || isMath(t)), c = p.find(t => t !== pct), v = pct === undefined ? null : measure(pct, cx)
    return { c: color(c, current, cx), p: v === null ? undefined : (plain(v) ? v : v[1] as number) / 100 }
  })
  if (parts.length !== 2) return NaN
  const [x, y] = parts, p = x.p ?? 1 - (y.p ?? 0.5), q = y.p ?? 1 - p, total = p + q
  if (!(total > 0) || Number.isNaN(x.c + y.c)) return NaN
  return blend(x.c, y.c, p / total, how[1] as string, how[2] as string | undefined, Math.min(1, total))
}

/** 0xRRGGBBAA, or NaN when it is not a color. `current` is what currentColor means. */
export function color(t: Tok | undefined, current: number, cx: Context): number {
  if (typeof t === 'string') { t = t.toLowerCase(); return t === 'currentcolor' ? current : t === 'transparent' ? 0 : named().get(t) ?? SYSTEM[t]?.[cx.dark ? 1 : 0] ?? NaN }
  if (typeof t !== 'object' || Array.isArray(t)) return NaN
  if ('c' in t) return t.c
  if (!('f' in t)) return NaN
  if (t.f === 'color-mix') return mix(t.a, current, cx)
  if (t.f === 'light-dark') {
    const both = split(t.a), found = both.map(c => c.length === 1 ? color(c[0], current, cx) : NaN)
    return both.length === 2 && !found.some(Number.isNaN) ? found[cx.dark ? 1 : 0] : NaN
  }
  const written = lowered(t.a)
  let args = written.filter(a => a !== ',' && a !== '/'), base: Vec | null = null, space = ALIAS[t.f] ?? t.f, alpha = 1
  if (args[0] === 'from') {
    const c = color(args[1], current, cx)
    if (Number.isNaN(c)) return NaN
    base = unpack(c); alpha = (c & 255) / 255
    args = args.slice(2)
  }
  if (t.f === 'color') { const name = args.shift() as string; space = ALIAS[name] ?? name }
  const s = Object.hasOwn(SPACES, space) ? SPACES[space] : null
  if (!s || t.f !== 'color' && PREDEFINED.test(space) || !wellFormed(t.f === 'color' ? 'color' : space, written, s.names)) return NaN
  if (base) {
    const own = s.to(base), bind = (list: Tok[]): Tok[] => list.map(a => typeof a === 'string' ? a === 'alpha' ? alpha : s.names.includes(a) ? own[s.names.indexOf(a)] : a : isFn(a) ? { f: a.f, a: bind(a.a) } : a)
    args = bind(args)
  } else alpha = 1
  const n = (i: number, full: number) => args[i] === 'none' ? 0 : length(args[i], { ...cx, pct: full })
  if (args[3] !== undefined) alpha = n(3, 1)
  return pack(s.from(s.full.map((full, i) => n(i, full))), Math.max(0, Math.min(1, alpha)))
}

const COLOR = /^(rgba?|hsla?|hwb|(ok)?lab|(ok)?lch|color|color-mix|light-dark)$/, LACKING = /a98-rgb|prophoto-rgb|rec2020|xyz-d50/
/** Is there a malformed color anywhere inside a function, such as a gradient? Spaces that we can't convert don't count. */
export const malformed = (t: Tok, cx: Context): boolean => isFn(t) && (COLOR.test(t.f) ? Number.isNaN(color(t, 0, cx)) && !LACKING.test(JSON.stringify(t)) : t.a.some(x => malformed(x, cx)))

const SYSTEM: Record<string, [number, number]> = {
  canvas: [0xffffffff, 0x121212ff], canvastext: [0xff, 0xffffffff], linktext: [0x0000eeff, 0x9e9effff], buttonface: [0xefefefff, 0x6b6b6bff], buttontext: [0xff, 0xffffffff],
  buttonborder: [0xff, 0xffffffff], field: [0xffffffff, 0x3b3b3bff], fieldtext: [0xff, 0xffffffff], highlight: [0xb3d7ffff, 0x3f638bff], highlighttext: [0xff, 0xffffffff],
  graytext: [0x808080ff, 0x808080ff], threedface: [0xc0c0c0ff, 0xc0c0c0ff], mark: [0xffff00ff, 0xffff00ff], marktext: [0xff, 0xff], accentcolor: [0x0075ffff, 0x99c8ffff], accentcolortext: [0xffffffff, 0xff],
}
let names: Map<string, number> | null = null
const named = () => names ??= new Map('aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32'.split(' ').map(s => {
  const [name, v] = s.split(':')
  return [name, hex(v)]
}))
