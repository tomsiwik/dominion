import { Op } from './ops.ts'

export type Matrix = [number, number, number, number, number, number]
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
export function toMatrix(m: any): Matrix {
  if (!m) return [1, 0, 0, 1, 0, 0]
  return [m.a ?? m.m11 ?? 1, m.b ?? m.m12 ?? 0, m.c ?? m.m21 ?? 0, m.d ?? m.m22 ?? 1, m.e ?? m.m41 ?? 0, m.f ?? m.m42 ?? 0]
}

/** The path methods that Path2D and the context share. `put` appends numbers to a stream. */
export abstract class PathSink {
  abstract put(...n: number[]): void
  closePath() { this.put(Op.Close) }
  moveTo(x: number, y: number) { if (finite(x, y)) this.put(Op.Move, x, y) }
  lineTo(x: number, y: number) { if (finite(x, y)) this.put(Op.Line, x, y) }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) { if (finite(cx, cy, x, y)) this.put(Op.Quad, cx, cy, x, y) }
  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number) { if (finite(ax, ay, bx, by, x, y)) this.put(Op.Cubic, ax, ay, bx, by, x, y) }
  arc(x: number, y: number, r: number, from: number, to: number, ccw = false) {
    if (!finite(x, y, r, from, to)) return
    if (r < 0) throw new DOMException(`The radius provided (${r}) is negative.`, 'IndexSizeError')
    this.put(Op.Arc, x, y, r, from, to, +ccw)
  }
  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, from: number, to: number, ccw = false) {
    if (!finite(x, y, rx, ry, rotation, from, to)) return
    if (rx < 0 || ry < 0) throw new DOMException('The radius provided is negative.', 'IndexSizeError')
    this.put(Op.Ellipse, x, y, rx, ry, rotation, from, to, +ccw)
  }
  arcTo(ax: number, ay: number, bx: number, by: number, r: number) {
    if (!finite(ax, ay, bx, by, r)) return
    if (r < 0) throw new DOMException(`The radius provided (${r}) is negative.`, 'IndexSizeError')
    this.put(Op.ArcTo, ax, ay, bx, by, r)
  }
  rect(x: number, y: number, w: number, h: number) { if (finite(x, y, w, h)) this.put(Op.Rect, x, y, w, h) }
  roundRect(x: number, y: number, w: number, h: number, radii: number | DOMPointInit | (number | DOMPointInit)[] = 0) {
    if (!finite(x, y, w, h)) return
    const list = (Array.isArray(radii) ? radii : [radii]).map(r => typeof r === 'object' ? [r.x ?? 0, r.y ?? 0] : [+r, +r])
    if (!list.length || list.length > 4) throw new RangeError(`${list.length} radii provided. Between one and four radii are necessary.`)
    if (list.some(r => r[0] < 0 || r[1] < 0)) throw new RangeError('Radius value is negative.')
    const [a, b = a, c = a, d = b] = list
    let r = [a, b, c, d].map(p => [...p]) // top left, top right, bottom right, bottom left
    if (w < 0) { x += w; w = -w; r = [r[1], r[0], r[3], r[2]] }
    if (h < 0) { y += h; h = -h; r = [r[3], r[2], r[1], r[0]] }
    const k = Math.min(1, w / (r[0][0] + r[1][0]), w / (r[2][0] + r[3][0]), h / (r[0][1] + r[3][1]), h / (r[1][1] + r[2][1]))
    this.put(Op.RoundRect, x, y, w, h, ...r.flat().map(v => v * (k < 1 ? k : 1)))
  }
}
const finite = (...n: number[]) => n.every(Number.isFinite)

export class Path2D extends PathSink {
  /** Numbers for the stream. Path matrices stand before what they apply to. */
  _ops: number[] = []
  constructor(from?: Path2D | string) {
    super()
    if (from instanceof Path2D) this._ops = from._ops.slice()
    else if (from !== undefined) parseSvg(String(from), this)
  }
  put(...n: number[]) { for (const v of n) this._ops.push(v) }
  addPath(path: Path2D, transform?: DOMMatrix2DInit) {
    const m = toMatrix(transform), ops = path._ops
    this.put(Op.PathMatrix, ...m)
    for (let i = 0; i < ops.length;) {
      const n = sizes[ops[i]]
      if (ops[i] === Op.PathMatrix) this.put(Op.PathMatrix, ...multiply(m, ops.slice(i + 1, i + 7) as Matrix))
      else for (let j = 0; j <= n; j++) this._ops.push(ops[i + j])
      i += n + 1
    }
    this.put(Op.PathMatrix, 1, 0, 0, 1, 0, 0)
  }
}
const sizes: Record<number, number> = { [Op.Close]: 0, [Op.Move]: 2, [Op.Line]: 2, [Op.Quad]: 4, [Op.Cubic]: 6, [Op.Arc]: 6, [Op.ArcTo]: 5, [Op.Ellipse]: 8, [Op.Rect]: 4, [Op.RoundRect]: 12, [Op.PathMatrix]: 6 }

/** SVG path data. Stops at the first error and keeps what came before, as browsers do. */
export function parseSvg(d: string, to: PathSink): void {
  const token = /\s*,?\s*(?:([a-zA-Z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?))/y
  const flag = /\s*,?\s*([01])/y
  let at = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, last = ''
  const number = (): number => { token.lastIndex = at; const m = token.exec(d); if (!m?.[2]) return NaN; at = token.lastIndex; return +m[2] }
  const bit = (): number => { flag.lastIndex = at; const m = flag.exec(d); if (!m) return NaN; at = flag.lastIndex; return +m[1] }
  const count: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
  while (at < d.length) {
    token.lastIndex = at
    const m = token.exec(d)
    if (!m) return
    if (m[1]) { cmd = m[1]; at = token.lastIndex } else if (!cmd || cmd === 'z' || cmd === 'Z') return
    const C = cmd.toUpperCase(), rel = C !== cmd, n = count[C]
    if (n === undefined || (!last && C !== 'M')) return
    const v: number[] = []
    for (let i = 0; i < n; i++) v.push(C === 'A' && (i === 3 || i === 4) ? bit() : number())
    if (v.some(Number.isNaN)) return
    if (rel && C !== 'A') for (let i = 0; i < n; i++) v[i] += C === 'V' || (C !== 'H' && i % 2) ? y : x
    switch (C) {
      case 'M': [x, y] = v; to.moveTo(sx = x, sy = y); cmd = rel ? 'l' : 'L'; break
      case 'L': [x, y] = v; to.lineTo(x, y); break
      case 'H': to.lineTo(x = v[0], y); break
      case 'V': to.lineTo(x, y = v[0]); break
      case 'C': to.bezierCurveTo(v[0], v[1], cx = v[2], cy = v[3], x = v[4], y = v[5]); break
      case 'S': {
        const smooth = last === 'C' || last === 'S'
        to.bezierCurveTo(smooth ? 2 * x - cx : x, smooth ? 2 * y - cy : y, cx = v[0], cy = v[1], x = v[2], y = v[3])
        break
      }
      case 'Q': to.quadraticCurveTo(cx = v[0], cy = v[1], x = v[2], y = v[3]); break
      case 'T': {
        const smooth = last === 'Q' || last === 'T'
        cx = smooth ? 2 * x - cx : x; cy = smooth ? 2 * y - cy : y
        to.quadraticCurveTo(cx, cy, x = v[0], y = v[1])
        break
      }
      case 'A': {
        const nx = rel ? x + v[5] : v[5], ny = rel ? y + v[6] : v[6]
        svgArc(to, x, y, Math.abs(v[0]), Math.abs(v[1]), v[2] * Math.PI / 180, v[3], v[4], nx, ny)
        x = nx; y = ny
        break
      }
      case 'Z': to.closePath(); x = sx; y = sy
    }
    last = C
  }
}
/** The conversion from SVG's appendix B.2.4. */
function svgArc(to: PathSink, x1: number, y1: number, rx: number, ry: number, rot: number, large: number, sweep: number, x2: number, y2: number) {
  if (x1 === x2 && y1 === y2) return
  if (!rx || !ry) return to.lineTo(x2, y2)
  const c = Math.cos(rot), s = Math.sin(rot), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, px = c * dx + s * dy, py = c * dy - s * dx
  const grow = px * px / (rx * rx) + py * py / (ry * ry)
  if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow) }
  const q = rx * rx * py * py + ry * ry * px * px
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - q) / q)), ux = k * rx * py / ry, uy = -k * ry * px / rx
  const from = Math.atan2((py - uy) / ry, (px - ux) / rx), end = Math.atan2((-py - uy) / ry, (-px - ux) / rx)
  to.ellipse(c * ux - s * uy + (x1 + x2) / 2, s * ux + c * uy + (y1 + y2) / 2, rx, ry, rot, from, end, !sweep)
}
