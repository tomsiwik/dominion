import type { Tok } from './types.ts'

/** What relative units, percentages and light-dark() resolve against. */
export interface Context { fs: number; rem: number; vw: number; vh: number; pct: number; dark: boolean; usedViewport: boolean }

const PX: Record<string, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 }
const DEG: Record<string, number> = { deg: 1, rad: 180 / Math.PI, grad: 0.9, turn: 360 }

export function dimension(unit: string, n: number): Tok {
  unit = unit.toLowerCase()
  return unit in PX ? ['px', n * PX[unit]] : unit in DEG ? ['deg', n * DEG[unit]] : [unit, n]
}

const TOKEN = /\s+|"([^"]*)"|'([^']*)'|#([0-9a-f]{3,8})\b|url\([^)]*\)|([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(%|[a-z]+)?|(--[\w-]+)|(-?[a-z_][\w-]*)(\()?|[(),/*+-]/gi

/** For inline styles. Sheets are tokenized by lightningcss at build time. */
export function tokenize(text: string): Tok[] {
  const stack: Tok[][] = [[]]
  for (const m of text.matchAll(TOKEN)) {
    const out = stack[stack.length - 1]
    if (m[1] !== undefined || m[2] !== undefined) out.push('"' + (m[1] ?? m[2]))
    else if (m[3]) out.push({ c: hex(m[3]) })
    else if (m[4]) out.push(m[5] ? dimension(m[5], +m[4]) : +m[4])
    else if (m[6]) out.push(m[6])
    else if (m[8] || m[0] === '(') {
      const a: Tok[] = []
      out.push({ f: (m[7] ?? '').toLowerCase(), a })
      stack.push(a)
    } else if (m[0] === ')') {
      if (stack.length > 1) stack.pop()
      const parent = stack[stack.length - 1], fn = parent[parent.length - 1] as { f: string; a: Tok[] }
      if (fn.f === 'var') parent[parent.length - 1] = toVar(fn.a)
    } else if (m[7]) out.push(m[7].toLowerCase())
    else if (m[0].trim()) out.push(m[0])
  }
  return stack[0]
}
const toVar = (a: Tok[]): Tok => a.length > 1 ? { v: a[0] as string, d: a.slice(2) } : { v: a[0] as string }

export const hasVar = (toks: Tok[]): boolean =>
  toks.some(t => typeof t === 'object' && !Array.isArray(t) && ('v' in t || ('f' in t && hasVar(t.a))))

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

/** Pixels, or the plain number for a unitless one. NaN when it is not a length. */
export function length(t: Tok | undefined, cx: Context): number {
  if (typeof t === 'number') return t
  if (t === 'infinity') return Infinity
  if (typeof t !== 'object') return NaN
  if (Array.isArray(t)) {
    const n = t[1]
    switch (t[0]) {
      case 'px': case 'deg': return n
      case 'rem': return n * cx.rem
      case 'em': return n * cx.fs
      case '%': return n / 100 * cx.pct
      case 'ch': case 'ex': return n * cx.fs / 2
      case 'lh': return n * cx.fs * 1.5
    }
    const vp = /^[sdl]?v(w|h|i|b|min|max)$/.exec(t[0])
    if (!vp) return NaN
    cx.usedViewport = true
    const side = vp[1] === 'min' ? Math.min(cx.vw, cx.vh) : vp[1] === 'max' ? Math.max(cx.vw, cx.vh) : vp[1] === 'w' || vp[1] === 'i' ? cx.vw : cx.vh
    return n / 100 * side
  }
  if (!('f' in t)) return NaN
  if (t.f === 'calc' || t.f === '') return sum(t.a, cx)
  const args = split(t.a).map(a => sum(a, cx))
  if (t.f === 'min') return Math.min(...args)
  if (t.f === 'max') return Math.max(...args)
  if (t.f === 'clamp') return Math.max(args[0], Math.min(args[1], args[2]))
  return NaN
}

function sum(toks: Tok[], cx: Context): number {
  let total = 0, sign = 1, product = NaN, op = ''
  for (const t of toks) {
    if (t === '+' || t === '-') { total += sign * product; sign = t === '+' ? 1 : -1; op = ''; product = NaN }
    else if (t === '*' || t === '/') op = t
    else {
      const n = length(t, cx)
      product = op === '*' ? product * n : op === '/' ? product / n : n
    }
  }
  return total + sign * product
}

// ---- colors ----

const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
export const rgba = (r: number, g: number, b: number, a: number) => (byte(r) << 24 | byte(g) << 16 | byte(b) << 8 | byte(a * 255)) >>> 0

function hex(h: string): number {
  if (h.length < 5) h = h.replace(/./g, '$&$&')
  return parseInt(h.length === 6 ? h + 'ff' : h, 16)
}

const toLinear = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export function oklab(L: number, a: number, b: number, alpha: number): number {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return rgba(fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s), alpha)
}
const cos = (deg: number) => Math.cos(deg * Math.PI / 180), sin = (deg: number) => Math.sin(deg * Math.PI / 180)
export const oklch = (l: number, c: number, h: number, alpha: number) => oklab(l, c * cos(h), c * sin(h), alpha)

export function hsl(h: number, s: number, l: number, alpha: number): number {
  const f = (n: number) => {
    const k = (n + ((h % 360) + 360) % 360 / 30) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return rgba(f(0), f(8), f(4), alpha)
}

const channels = (c: number) => [c >>> 24, c >>> 16 & 255, c >>> 8 & 255, (c & 255) / 255]
function toOklab(c: number): number[] {
  const [r, g, b] = channels(c).map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

function mix(args: Tok[], current: number, cx: Context): number {
  const [how, ...rest] = split(args)
  const parts = rest.map(p => {
    const pct = p.find(t => Array.isArray(t) && t[0] === '%') as [string, number] | undefined
    return { c: color(p.find(t => t !== pct), current, cx), p: pct && pct[1] / 100 }
  })
  if (parts.length !== 2) return NaN
  const [x, y] = parts
  let p = x.p ?? 1 - (y.p ?? 0.5), q = y.p ?? 1 - p
  const total = p + q, scale = Math.min(1, total)
  p /= total; q /= total
  if (!(total > 0) || Number.isNaN(x.c + y.c)) return NaN
  const xa = (x.c & 255) / 255, ya = (y.c & 255) / 255, alpha = xa * p + ya * q
  if (!alpha) return 0
  const wx = xa * p / alpha, wy = ya * q / alpha
  if (how[1] === 'srgb') {
    const a = channels(x.c), b = channels(y.c)
    return rgba(a[0] * wx + b[0] * wy, a[1] * wx + b[1] * wy, a[2] * wx + b[2] * wy, alpha * scale)
  }
  const a = toOklab(x.c), b = toOklab(y.c)
  if (how[1] === 'oklch') {
    const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2])
    let ha = Math.atan2(a[2], a[1]) * 180 / Math.PI, hb = Math.atan2(b[2], b[1]) * 180 / Math.PI
    if (ca < 1e-4 || !xa) ha = hb // no hue of its own
    if (cb < 1e-4 || !ya) hb = ha
    const turn = ((hb - ha) % 360 + 540) % 360 - 180
    return oklch(a[0] * wx + b[0] * wy, ca * wx + cb * wy, ha + turn * q, alpha * scale)
  }
  return oklab(a[0] * wx + b[0] * wy, a[1] * wx + b[1] * wy, a[2] * wx + b[2] * wy, alpha * scale)
}

/** 0xRRGGBBAA, or NaN when it is not a color. `current` is what currentColor means. */
export function color(t: Tok | undefined, current: number, cx: Context): number {
  if (typeof t === 'string') return t === 'currentcolor' ? current : t === 'transparent' ? 0 : NAMED.get(t) ?? NaN
  if (typeof t !== 'object' || Array.isArray(t)) return NaN
  if ('c' in t) return t.c
  if (!('f' in t)) return NaN
  if (t.f === 'color-mix') return mix(t.a, current, cx)
  if (t.f === 'light-dark') return color(split(t.a)[cx.dark ? 1 : 0]?.[0], current, cx)
  const args = t.a.filter(a => a !== ',' && a !== '/')
  // Percentages are relative to `full`.
  const n = (i: number, full: number) => args[i] === undefined ? full : args[i] === 'none' ? 0 : length(args[i], { ...cx, pct: full })
  const alpha = Math.max(0, Math.min(1, n(3, 1)))
  if (args.length < 3) return NaN
  switch (t.f) {
    case 'rgb': case 'rgba': return checked(rgba, n(0, 255), n(1, 255), n(2, 255), alpha)
    case 'hsl': case 'hsla': return checked(hsl, n(0, 360), n(1, 100) / 100, n(2, 100) / 100, alpha)
    case 'oklch': return checked(oklch, n(0, 1), n(1, 0.4), n(2, 360), alpha)
    case 'oklab': return checked(oklab, n(0, 1), n(1, 0.4), n(2, 0.4), alpha)
  }
  return NaN
}
const checked = (f: (a: number, b: number, c: number, d: number) => number, a: number, b: number, c: number, d: number) =>
  Number.isNaN(a + b + c + d) ? NaN : f(a, b, c, d)

const NAMED = new Map(('aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32').split(' ').map(s => {
  const [name, value] = s.split(':')
  return [name, hex(value)]
}))
