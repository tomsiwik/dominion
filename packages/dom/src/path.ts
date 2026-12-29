/** SVG shapes as path data, and what needs their geometry: bounds, length and the point at a length. */
import type { Element } from './dom.ts'

const num = (el: Element, k: string, or = 0) => { const v = el._style?.[k] ?? el.getAttribute(k); const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : or }
/** The `d` of a path, circle, ellipse, rect, line, polygon or polyline. */
export function pathOf(el: Element): string | null {
  switch (el.localName) {
    case 'path': { const css = el._style?.d as string | undefined; return css ? css.replace(/^path\(["']?|["']?\)$/g, '') : el.getAttribute('d') }
    case 'circle': case 'ellipse': {
      const x = num(el, 'cx'), y = num(el, 'cy'), r = num(el, 'r'), a = el.localName === 'circle' ? r : num(el, 'rx'), b = el.localName === 'circle' ? r : num(el, 'ry')
      return a > 0 && b > 0 ? `M${x + a} ${y}A${a} ${b} 0 0 1 ${x} ${y + b}A${a} ${b} 0 0 1 ${x - a} ${y}A${a} ${b} 0 0 1 ${x} ${y - b}A${a} ${b} 0 0 1 ${x + a} ${y}Z` : null
    }
    case 'rect': {
      const x = num(el, 'x'), y = num(el, 'y'), w = num(el, 'width'), h = num(el, 'height')
      if (!(w > 0 && h > 0)) return null
      const rx = Math.min(num(el, 'rx', num(el, 'ry')), w / 2), ry = Math.min(num(el, 'ry', num(el, 'rx')), h / 2)
      if (!(rx > 0 && ry > 0)) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
      const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`
      return `M${x + rx} ${y}H${x + w - rx}${arc(rx, ry)}V${y + h - ry}${arc(-rx, ry)}H${x + rx}${arc(-rx, -ry)}V${y + ry}${arc(rx, -ry)}Z`
    }
    case 'line': return `M${num(el, 'x1')} ${num(el, 'y1')}L${num(el, 'x2')} ${num(el, 'y2')}`
    case 'polyline': case 'polygon': { const p = (el.getAttribute('points') ?? '').trim(); return p ? 'M' + p + (el.localName === 'polygon' ? 'Z' : '') : null }
  }
  return null
}

const NUM = '([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?)[\\s,]*', ARC = new RegExp(NUM + NUM + NUM + '([01])[\\s,]*([01])[\\s,]*' + NUM + NUM, 'gi')
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }
interface Lines { points: number[]; /** Where each move starts, as an index of points */ moves: Set<number>; at: number[]; length: number }
const cache = new Map<string, Lines>()
/** The path as short straight lines, with the length up to each point. */
export function segments(d: string): Lines {
  const hit = cache.get(d)
  if (hit) return hit
  const points: number[] = [], moves = new Set<number>()
  let x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, last = ''
  const to = (a: number, b: number) => { points.push(a, b); x = a; y = b }
  const curve = (f: (t: number) => [number, number]) => { for (let i = 1; i <= 32; i++) points.push(...f(i / 32)); x = points.at(-2)!; y = points.at(-1)! }
  for (const [, cmd, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*(?:e[-+]?\d+[^a-zA-Z]*)*)/g)) {
    let c = cmd.toLowerCase()
    const want = ARGS[c], rel = c === cmd
    if (want === undefined) break
    // An arc's two flags may be written without a space after them.
    const n = c === 'a' ? [...rest.matchAll(ARC)].flatMap(m => m.slice(1).map(Number))
      : (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
    for (let i = 0; i === 0 || i + want <= n.length && want > 0; i += want || 1) {
      if (n.length < i + want) break
      const a = n.slice(i, i + want), ox = rel ? x : 0, oy = rel ? y : 0
      if (c === 'm') { moves.add(points.length); to(a[0] + ox, a[1] + oy); sx = x; sy = y; c = 'l' }
      else if (c === 'l') to(a[0] + ox, a[1] + oy)
      else if (c === 'h') to(a[0] + ox, y)
      else if (c === 'v') to(x, a[0] + oy)
      else if (c === 'z') to(sx, sy)
      else if (c === 'c' || c === 's') {
        const x0 = x, y0 = y, [x1, y1] = c === 'c' ? [a[0] + ox, a[1] + oy] : /[cs]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y]
        const k = c === 'c' ? 2 : 0, x2 = a[k] + ox, y2 = a[k + 1] + oy, x3 = a[k + 2] + ox, y3 = a[k + 3] + oy
        curve(t => { const u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t; return [p * x0 + q * x1 + r * x2 + s * x3, p * y0 + q * y1 + r * y2 + s * y3] })
        cx = x2; cy = y2
      } else if (c === 'q' || c === 't') {
        const x0 = x, y0 = y, [x1, y1] = c === 'q' ? [a[0] + ox, a[1] + oy] : /[qt]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y]
        const k = c === 'q' ? 2 : 0, x2 = a[k] + ox, y2 = a[k + 1] + oy
        curve(t => { const u = 1 - t; return [u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2] })
        cx = x1; cy = y1
      } else if (c === 'a') arc(x, y, a, a[5] + ox, a[6] + oy)
      last = c
    }
  }
  function arc(x0: number, y0: number, [rx, ry, turn, large, sweep]: number[], x1: number, y1: number) {
    rx = Math.abs(rx); ry = Math.abs(ry)
    if (!rx || !ry || (x0 === x1 && y0 === y1)) { to(x1, y1); return }
    const phi = turn * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi), dx = (x0 - x1) / 2, dy = (y0 - y1) / 2
    const px = cos * dx + sin * dy, py = cos * dy - sin * dx, grow = Math.sqrt(px * px / (rx * rx) + py * py / (ry * ry))
    if (grow > 1) { rx *= grow; ry *= grow }
    const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px))) * (large === sweep ? -1 : 1)
    const qx = k * rx * py / ry, qy = -k * ry * px / rx, mx = cos * qx - sin * qy + (x0 + x1) / 2, my = sin * qx + cos * qy + (y0 + y1) / 2
    const from = Math.atan2((py - qy) / ry, (px - qx) / rx)
    let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from
    if (sweep && by < 0) by += 2 * Math.PI; else if (!sweep && by > 0) by -= 2 * Math.PI
    curve(t => { const a = from + by * t, u = rx * Math.cos(a), v = ry * Math.sin(a); return [cos * u - sin * v + mx, sin * u + cos * v + my] })
  }
  const at: number[] = [0]
  let length = 0
  for (let i = 2; i < points.length; i += 2) at.push(length += moves.has(i) ? 0 : Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]))
  if (cache.size > 200) cache.clear()
  const out = { points, moves, at, length }
  cache.set(d, out)
  return out
}
export function pointAt({ points, at, length }: Lines, want: number): [number, number] {
  want = Math.max(0, Math.min(length, want))
  let i = at.findIndex(l => l >= want)
  if (i <= 0) return [points[0] ?? 0, points[1] ?? 0]
  const t = (want - at[i - 1]) / (at[i] - at[i - 1]) || 0
  return [points[2 * i - 2] + t * (points[2 * i] - points[2 * i - 2]), points[2 * i - 1] + t * (points[2 * i + 1] - points[2 * i - 1])]
}
export function bounds(d: string): number[] | null {
  const { points: p } = segments(d)
  if (!p.length) return null
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]) }
  return b
}
