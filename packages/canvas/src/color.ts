/** CSS colors as [r, g, b, a] from 0 to 1. */
const names: Record<string, number> = {}
for (const part of ('aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32').match(/\w+ \w+/g)!) {
  const [name, hex] = part.split(' ')
  names[name] = parseInt(hex, 16)
}
export type Rgba = readonly [number, number, number, number]
const cache = new Map<string, Rgba | null>()

export function parseColor(css: string): Rgba | null {
  let c = cache.get(css)
  if (c !== undefined) return c
  if (cache.size > 4096) cache.clear()
  cache.set(css, c = parse(css.trim().toLowerCase()))
  return c
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const of24 = (n: number): Rgba => [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1]

function parse(s: string): Rgba | null {
  if (s === 'transparent') return [0, 0, 0, 0]
  if (s === 'currentcolor') return [0, 0, 0, 1]
  if (Object.hasOwn(names, s)) return of24(names[s])
  if (s[0] === '#') {
    if (!/^#[0-9a-f]+$/.test(s)) return null
    const h = s.length < 6 ? s.slice(1).replace(/./g, '$&$&') : s.slice(1)
    if (h.length !== 6 && h.length !== 8) return null
    const [r, g, b] = of24(parseInt(h.slice(0, 6), 16))
    return [r, g, b, h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1]
  }
  const m = /^(rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\((.*)\)$/.exec(s)
  if (!m) return null
  const parts = m[2].split(/[\s,/]+/).filter(Boolean)
  const kind = m[1], space = kind === 'color' ? parts.shift() : ''
  if (parts.length < 3 || parts.length > 4) return null
  /** `whole` is what 100% stands for. */
  const n = (i: number, whole: number) => {
    const p = parts[i]
    return p === undefined ? 1 : p === 'none' ? 0 : p.endsWith('%') ? parseFloat(p) / 100 * whole : Number(p)
  }
  const angle = (i: number) => {
    const p = parts[i], v = parseFloat(p)
    return p.endsWith('grad') ? v * .9 : p.endsWith('rad') ? v * 180 / Math.PI : p.endsWith('turn') ? v * 360 : v
  }
  const a = clamp(n(3, 1))
  let out: number[]
  switch (kind) {
    case 'rgb': out = [Math.round(n(0, 255)) / 255, Math.round(n(1, 255)) / 255, Math.round(n(2, 255)) / 255]; break
    case 'hsl': out = hsl(angle(0), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100); break
    case 'hwb': {
      const w = parseFloat(parts[1]) / 100, b = parseFloat(parts[2]) / 100
      out = w + b >= 1 ? [w / (w + b), w / (w + b), w / (w + b)] : hsl(angle(0), 1, .5).map(x => x * (1 - w - b) + w)
      break
    }
    case 'oklab': out = oklab(n(0, 1), n(1, .4), n(2, .4)); break
    case 'oklch': out = oklab(n(0, 1), ...polar(n(1, .4), angle(2))); break
    case 'lab': out = lab(n(0, 100), n(1, 125), n(2, 125)); break
    case 'lch': out = lab(n(0, 100), ...polar(n(1, 150), angle(2))); break
    default: {
      const v = [n(0, 1), n(1, 1), n(2, 1)]
      if (space === 'srgb') out = v
      else if (space === 'srgb-linear') out = v.map(gamma)
      else if (space === 'display-p3') {
        const [r, g, b] = v.map(linear)
        out = [1.2249401763 * r - .2249401763 * g, -.0420569547 * r + 1.0420569547 * g, -.0196375546 * r - .0786360456 * g + 1.0982736 * b].map(gamma)
      } else return null
    }
  }
  return out.some(Number.isNaN) || Number.isNaN(a) ? null : [clamp(out[0]), clamp(out[1]), clamp(out[2]), a]
}
const linear = (c: number) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4
const gamma = (c: number) => c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055
const polar = (c: number, h: number): [number, number] => [c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)]
function hsl(h: number, s: number, l: number): number[] {
  const f = (n: number) => { const k = ((n + h / 30) % 12 + 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return [f(0), f(8), f(4)]
}
function oklab(L: number, a: number, b: number): number[] {
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(gamma)
}
function lab(L: number, a: number, b: number): number[] {
  const y = (L + 16) / 116, f = (t: number) => t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29)
  const X = .96422 * f(y + a / 500), Y = f(y), Z = .82521 * f(y - b / 200) // D50
  return [3.1341359 * X - 1.6173863 * Y - .4906619 * Z, -.978795503 * X + 1.916254567 * Y + .03344273 * Z, .0719554 * X - .2289768 * Y + 1.4053861 * Z].map(gamma)
}
/** As fillStyle reads back: "#rrggbb", or "rgba(r, g, b, a)". */
export function formatColor([r, g, b, a]: Rgba): string {
  const [x, y, z] = [r, g, b].map(v => Math.round(v * 255))
  return a === 1 ? '#' + (1 << 24 | x << 16 | y << 8 | z).toString(16).slice(1) : `rgba(${x}, ${y}, ${z}, ${+a.toFixed(a * 255 % 1 ? 3 : 2)})`
}
