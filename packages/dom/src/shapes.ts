/** An svg element's descendants as the protocol's shapes: everything is path data with colors, lengths and one matrix. */
import type { Paint, Rgba, Shape } from '@dominion/protocol'
import type { Element } from './dom.ts'
import { bounds, pathOf, segments } from './path.ts'

type M = number[]
type Box = { x: number; y: number; width: number; height: number }
/** Computed style of one element. matrix is its CSS transform, 4 by 4 by columns. */
export interface Look { id: number; get(prop: string): string; fg: Rgba; none: boolean; /** transform-origin is set */ origin: boolean; matrix: number[] | null }

const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
const move = (x: number, y: number): M => [1, 0, 0, 1, x, y]
const ONE: M = [1, 0, 0, 1, 0, 0]
/** The transform attribute. */
export function transformOf(text: string | null): M {
  let m = ONE
  for (const [, name, args] of (text ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = args.trim().split(/[\s,]+/).map(Number), turn = (n[0] || 0) * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn)
    if (name === 'translate') m = mul(m, move(n[0], n[1] ?? 0))
    else if (name === 'scale') m = mul(m, [n[0], 0, 0, n[1] ?? n[0], 0, 0])
    else if (name === 'rotate') m = mul(mul(mul(m, move(n[1] ?? 0, n[2] ?? 0)), [c, s, -s, c, 0, 0]), move(-(n[1] ?? 0), -(n[2] ?? 0)))
    else if (name === 'skewX') m = mul(m, [1, 0, Math.tan(turn), 1, 0, 0])
    else if (name === 'skewY') m = mul(m, [1, Math.tan(turn), 0, 1, 0, 0])
    else if (name === 'matrix' && n.length === 6) m = mul(m, n)
  }
  return m
}
export function viewBox(el: Element): number[] | null {
  const v = (el.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  return v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? v : null
}
export function foreign(svg: Element): Element[] { return svg.querySelectorAll('foreignObject').filter((f: Element) => f._c && (f._c as any).display !== 'none') as unknown as Element[] }

/** A resolved color, rgb() or rgba(). */
export function rgbaOf(text: string): Rgba | null {
  const m = /^rgba?\(([^)]+)\)$/.exec(text)
  if (!m) return null
  const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  return (r << 24 | g << 16 | b << 8 | Math.round(a * 255)) >>> 0
}
const fade = (c: Rgba, o: number): Rgba => o >= 1 ? c : ((c & 0xffffff00) | Math.round((c & 255) * o)) >>> 0
const num = (el: Element, k: string, or = 0) => { const v = parseFloat(el.getAttribute(k) ?? ''); return Number.isFinite(v) ? v : or }

export function shapesOf(svg: Element, look: (el: Element, box: Box | null) => Look | null): Shape[] {
  const out: Shape[] = [], round = (n: number) => Math.round(n * 1e4) / 1e4
  const byId = (id: string) => !id ? null : svg.querySelector('#' + CSSescape(id)) ?? svg.ownerDocument.getElementById(id)

  function paint(v: string, opacity: number, l: Look, box: Box): Paint | undefined {
    const url = /^url\(["']?#([^"')]+)["']?\)\s*(.*)$/.exec(v)
    if (!url) { const c = v === 'currentcolor' ? l.fg : rgbaOf(v); return c === null || !(c & 255) ? undefined : fade(c, opacity) }
    let g = byId(url[1])
    if (!g) return url[2] ? paint(url[2], opacity, l, box) : undefined
    // Attributes and stops may come from another gradient.
    const from: Element[] = []
    for (let e: Element | null = g; e && !from.includes(e); e = byId((e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? '').slice(1))) from.push(e)
    const attr = (k: string) => from.find(e => e.hasAttribute(k))?.getAttribute(k) ?? null
    const user = attr('gradientUnits') === 'userSpaceOnUse', m = transformOf(attr('gradientTransform'))
    const at = (k: string, or: string) => { const t = attr(k) ?? or, n = parseFloat(t) || 0; return t.endsWith('%') ? n / 100 : n }
    const point = (x: number, y: number): [number, number] => { const [a, b, c, d, e, f] = m, u = a * x + c * y + e, w = b * x + d * y + f; return user ? [u, w] : [box.x + u * box.width, box.y + w * box.height] }
    const stops = [...(from.find(e => e.querySelector('stop'))?.querySelectorAll('stop') ?? [])].map((s: any): [Rgba, number] => {
      const sl = look(s, null), t = s.getAttribute('offset') ?? '0', n = parseFloat(t) || 0
      return [fade(sl ? rgbaOf(sl.get('stop-color')) ?? sl.fg : 0xff, opacity * (sl ? parseFloat(sl.get('stop-opacity')) || 0 : 1)), Math.max(0, Math.min(1, t.endsWith('%') ? n / 100 : n))]
    })
    if (!stops.length) return undefined
    if (g.localName === 'linearGradient') return { linear: [...point(at('x1', '0%'), at('y1', '0%')), ...point(at('x2', '100%'), at('y2', '0%'))] as [number, number, number, number], stops }
    const c = point(at('cx', '50%'), at('cy', '50%')), r = at('r', '50%') * Math.hypot(m[0], m[1]) * (user ? 1 : Math.sqrt((box.width ** 2 + box.height ** 2) / 2))
    return { radial: [...c, r] as [number, number, number], ...(attr('fx') || attr('fy') ? { focus: point(at('fx', attr('cx') ?? '50%'), at('fy', attr('cy') ?? '50%')) } : {}), stops }
  }

  function walk(el: Element, m: M, opacity: number) {
    if (/^(defs|clipPath|mask|symbol|title|desc|style|linearGradient|radialGradient|pattern|marker|filter|metadata|foreignObject)$/.test(el.localName)) return
    const d = pathOf(el), b = d ? bounds(d) : null, box: Box = b ? { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1] } : { x: 0, y: 0, width: 0, height: 0 }
    const l = look(el, box)
    if (!l || l.none) return
    if (el !== svg) {
      opacity *= parseFloat(l.get('opacity')) || 0
      if (l.matrix) {
        // Around the shape's own box when transform-box says so, otherwise around the svg's origin.
        const own = /^(fill-box|content-box|stroke-box|border-box)$/.test(l.get('transform-box')), o = l.get('transform-origin').split(' ').map(parseFloat)
        const set = own || l.origin, x = set ? (o[0] || 0) + (own ? box.x : 0) : 0, y = set ? (o[1] || 0) + (own ? box.y : 0) : 0, t = l.matrix
        m = mul(mul(mul(m, move(x, y)), [t[0], t[1], t[4], t[5], t[12], t[13]]), move(-x, -y))
      } else m = mul(m, transformOf(el.getAttribute('transform')))
      if (el.localName === 'svg') m = mul(m, move(num(el, 'x'), num(el, 'y')))
    }
    if (d) shape(el, l, m, opacity, box, { d })
    if (el.localName === 'text' || el.localName === 'tspan') words(el, l, m, opacity, { x: num(el, 'x') + num(el, 'dx'), y: num(el, 'y') + num(el, 'dy') })
    else if (el.localName === 'use') {
      const t = byId((el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').slice(1))
      if (!t) return
      let at = mul(m, move(num(el, 'x'), num(el, 'y')))
      const v = t.localName === 'symbol' && viewBox(t)
      if (v) { const s = Math.min(num(el, 'width', v[2]) / v[2], num(el, 'height', v[3]) / v[3]); at = mul(at, [s, 0, 0, s, -v[0] * s, -v[1] * s]) }
      if (t.localName === 'symbol') for (const c of t.children) walk(c, at, opacity); else walk(t, at, opacity)
    } else for (const c of el.children) walk(c, m, opacity)
  }

  function shape(el: Element, l: Look, m: M, opacity: number, box: Box, what: Pick<Shape, 'd' | 'text'>) {
    if (l.get('visibility') !== 'visible') return
    const fill = l.get('fill') === 'none' ? undefined : paint(l.get('fill'), parseFloat(l.get('fill-opacity')), l, box), stroke = l.get('stroke') === 'none' ? undefined : paint(l.get('stroke'), parseFloat(l.get('stroke-opacity')), l, box)
    const w = parseFloat(l.get('stroke-width')) || 0, s: Shape = { id: l.id, ...what }
    if (fill !== undefined) s.fill = fill
    if (l.get('fill-rule') === 'evenodd') s.evenodd = true
    if (stroke !== undefined && w > 0) {
      s.stroke = stroke; s.strokeW = w
      const cap = l.get('stroke-linecap'), join = l.get('stroke-linejoin'), miter = parseFloat(l.get('stroke-miterlimit'))
      if (cap === 'round' || cap === 'square') s.cap = cap
      if (join === 'round' || join === 'bevel') s.join = join
      if (miter > 0 && miter !== 4) s.miter = miter
      // pathLength says how long the author takes the path to be. Dashes are in that unit.
      const wanted = num(el, 'pathLength'), scale = wanted > 0 && what.d ? segments(what.d).length / wanted : 1
      const dash = (l.get('stroke-dasharray').match(/[\d.]+(e-?\d+)?/g) ?? []).map(n => round(Number(n) * scale))
      if (dash.some(n => n > 0)) { s.dash = dash.length % 2 ? [...dash, ...dash] : dash; const o = parseFloat(l.get('stroke-dashoffset')) * scale; if (o) s.dashOffset = round(o) }
    }
    if (opacity < 1) s.opacity = round(opacity)
    if (m.some((n, i) => Math.abs(n - ONE[i]) > 1e-9)) s.m = m.map(round)
    out.push(s)
  }
  /** Text with its own x or y starts there. A tspan without them follows on, and is drawn with the text around it. */
  function words(el: Element, l: Look, m: M, opacity: number, at: { x: number; y: number }) {
    let t = ''
    const placed: Element[] = []
    const collect = (e: Element) => { for (const c of e.childNodes) if (c.nodeType === 3) t += (c as any)._data; else if (c.nodeType === 1) { const k = c as Element; if (k.hasAttribute('x') || k.hasAttribute('y') || k.hasAttribute('dy')) placed.push(k); else collect(k) } }
    collect(el)
    t = cased(t.replace(/\s+/g, ' ').trim(), l.get('text-transform'))
    if (t) {
      const anchor = l.get('text-anchor'), fw = parseFloat(l.get('font-weight'))
      shape(el, l, m, opacity, { ...at, width: 0, height: 0 }, { text: { t, ...at, ...(anchor === 'middle' || anchor === 'end' ? { anchor } : {}), ff: l.get('font-family').split(',').map(f => f.trim().replace(/^"|"$/g, '')), fs: parseFloat(l.get('font-size')), ...(fw && fw !== 400 ? { fw } : {}) } })
    }
    for (const k of placed) { const kl = look(k, null); if (kl && !kl.none) words(k, kl, m, opacity, { x: num(k, 'x', at.x) + num(k, 'dx'), y: num(k, 'y', at.y) + num(k, 'dy') }) }
  }
  walk(svg, ONE, 1)
  return out
}
const CSSescape = (s: string) => s.replace(/[^\w-\u0080-\uffff]/g, c => '\\' + c)
/** text-transform */
export function cased(t: string, how: unknown): string {
  switch (how) {
    case 'uppercase': return t.toUpperCase()
    case 'lowercase': return t.toLowerCase()
    case 'capitalize': return t.replace(/(?<![\p{L}\p{N}\p{M}'\u2019_])\p{L}/gu, l => l.toUpperCase())
  }
  return t
}
