/** DOMRect and DOMPoint. */
export class DOMPoint {
  x: number; y: number; z: number; w: number
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w }
  static fromPoint(p: any = {}) { return new DOMPoint(p.x, p.y, p.z, p.w) }
  /** m has the fields a to f of a DOMMatrix or SVGMatrix */
  matrixTransform(m: any) { return new DOMPoint(m.a * this.x + m.c * this.y + m.e, m.b * this.x + m.d * this.y + m.f) }
}
export class DOMRect {
  x: number; y: number; width: number; height: number
  constructor(x = 0, y = 0, width = 0, height = 0) { this.x = x; this.y = y; this.width = width; this.height = height }
  static fromRect(r: any = {}) { return new DOMRect(r.x, r.y, r.width, r.height) }
  get left() { return Math.min(this.x, this.x + this.width) }
  get right() { return Math.max(this.x, this.x + this.width) }
  get top() { return Math.min(this.y, this.y + this.height) }
  get bottom() { return Math.max(this.y, this.y + this.height) }
  toJSON() { const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left } }
}
