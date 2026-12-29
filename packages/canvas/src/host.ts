import { CanvasRenderingContext2D } from './canvas2d.ts'
import { ImageBitmap } from './image.ts'
import { flushAll, freed, gfx } from './native.ts'

/** Makes the context for a canvas. webgl.ts and webgpu.ts add themselves, so that apps without them don't carry them. */
export const kinds: Record<string, (canvas: any, id: number, attrs: any, host: CanvasHost) => any> = {
  '2d': (canvas, id, attrs) => new CanvasRenderingContext2D(canvas, id, attrs),
}

/** What HTMLCanvasElement and OffscreenCanvas have in common. */
export class CanvasHost {
  readonly id: number
  context: any = null
  kind = ''
  #canvas: WeakRef<object>; #w = 300; #h = 150; #moved = false
  constructor(canvas: object, w = 300, h = 150) {
    this.#canvas = new WeakRef(canvas); this.#w = w; this.#h = h
    this.id = gfx.create(w, h)
    freed.register(canvas, this.id, canvas)
  }
  get width() { return this.#w }
  set width(v) { this.resize(v, this.#h) }
  get height() { return this.#h }
  set height(v) { this.resize(this.#w, v) }
  resize(w: number, h: number) {
    this.#w = Math.max(0, Math.trunc(w) || 0); this.#h = Math.max(0, Math.trunc(h) || 0)
    flushAll()
    gfx.resize(this.id, this.#w, this.#h)
    if (this.kind === '2d') this.context.reset()
    else this.context?._resized?.(this.#w, this.#h)
  }
  getContext(type: string, attrs?: any): any {
    if (this.#moved) throw new DOMException('The canvas has been transferred to an OffscreenCanvas.', 'InvalidStateError')
    type = String(type)
    if (type === 'experimental-webgl') type = 'webgl'
    if (this.context) return this.kind === type ? this.context : null
    const make = kinds[type], context = make?.(this.#canvas.deref(), this.id, attrs, this)
    if (!context) return null
    this.kind = type
    return this.context = context
  }
  #encode(type: string, quality?: number): { bytes: ArrayBuffer; type: string } | null {
    if (!this.#w || !this.#h) return null
    if (!this.context) this.getContext('2d')
    flushAll()
    if (typeof quality !== 'number' || !(quality >= 0 && quality <= 1)) quality = .92
    const bytes = gfx.encode(this.id, type, quality)
    return bytes ? { bytes, type } : { bytes: gfx.encode(this.id, 'image/png', 1)!, type: 'image/png' }
  }
  toDataURL(type = 'image/png', quality?: number): string {
    const r = this.#encode(String(type).toLowerCase(), quality)
    return r ? `data:${r.type};base64,${base64(new Uint8Array(r.bytes))}` : 'data:,'
  }
  toBlob(done: (blob: any) => void, type = 'image/png', quality?: number): void {
    const r = this.#encode(String(type).toLowerCase(), quality)
    setTimeout(() => done(r && new Blob([r.bytes], { type: r.type })), 0)
  }
  transferControlToOffscreen(): OffscreenCanvas {
    if (this.context || this.#moved) throw new DOMException('Cannot transfer control from a canvas that has a rendering context.', 'InvalidStateError')
    this.#moved = true
    return new OffscreenCanvas(this.#w, this.#h, this.id)
  }
}

export class OffscreenCanvas extends EventTarget {
  _host: CanvasHost
  constructor(w: number, h: number, id?: number) {
    super()
    this._host = new CanvasHost(this, w, h)
    if (id !== undefined) { gfx.free(this._host.id); Object.defineProperty(this._host, 'id', { value: id }) }
  }
  get width() { return this._host.width }
  set width(v) { this._host.width = v }
  get height() { return this._host.height }
  set height(v) { this._host.height = v }
  getContext(type: string, attrs?: any): any { return this._host.getContext(type, attrs) }
  convertToBlob({ type = 'image/png', quality }: { type?: string; quality?: number } = {}): Promise<Blob> { return new Promise(done => this._host.toBlob(done, type, quality)) }
  transferToImageBitmap(): ImageBitmap {
    const { width, height } = this, copy = new OffscreenCanvas(width, height)
    if (!this._host.context) throw new DOMException('The canvas has no context.', 'InvalidStateError')
    copy.getContext('2d')!.drawImage(this, 0, 0)
    flushAll()
    // The bitmap takes the copy's native canvas over.
    const id = copy._host.id
    freed.unregister(copy)
    const bitmap = new ImageBitmap(id, width, height)
    if (this._host.kind === '2d') { const c = this._host.context; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, width, height); c.restore() }
    return bitmap
  }
}

const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function base64(b: Uint8Array): string {
  const out: string[] = []
  for (let i = 0; i < b.length; i += 3) {
    const n = b[i] << 16 | (b[i + 1] ?? 0) << 8 | (b[i + 2] ?? 0)
    out.push(digits[n >> 18] + digits[n >> 12 & 63] + (i + 1 < b.length ? digits[n >> 6 & 63] : '=') + (i + 2 < b.length ? digits[n & 63] : '='))
  }
  return out.join('')
}
