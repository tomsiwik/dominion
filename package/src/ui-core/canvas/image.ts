import { OffscreenCanvas } from './host.ts'
import { flushAll, freed, gfx } from './native.ts'

export class ImageData {
  readonly data: Uint8ClampedArray; readonly width: number; readonly height: number; readonly colorSpace = 'srgb'
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') {
      this.width = a >>> 0; this.height = b >>> 0
      if (!this.width || !this.height) throw new DOMException('The source width or height is zero.', 'IndexSizeError')
      this.data = new Uint8ClampedArray(this.width * this.height * 4)
    } else {
      this.width = b >>> 0; this.height = c ?? a.length / 4 / b
      if (a.length !== this.width * this.height * 4) throw new DOMException('The input data length is not equal to (4 * width * height).', 'InvalidStateError')
      this.data = a
    }
  }
}

export class ImageBitmap {
  _handle: number; width: number; height: number
  constructor(handle: number, width: number, height: number) { this._handle = handle; this.width = width; this.height = height; freed.register(this, handle, this) }
  close() { if (this._handle) { flushAll(); gfx.free(this._handle); freed.unregister(this) } this._handle = this.width = this.height = 0 }
}

/** The native canvas behind a canvas, an ImageBitmap or a loaded <img>, or null when there is nothing to draw yet. */
export function sourceOf(s: any): { handle: number; w: number; h: number } | null {
  if (s instanceof ImageBitmap) {
    if (!s._handle) throw new DOMException('The image source is detached.', 'InvalidStateError')
    return { handle: s._handle, w: s.width, h: s.height }
  }
  const host = s?._host ?? s?.__host
  if (host) {
    if (!host.width || !host.height) throw new DOMException('The image argument is a canvas element with a width or height of 0.', 'InvalidStateError')
    host.context ?? host.getContext('2d') // never drawn to: transparent
    return { handle: host.id, w: host.width, h: host.height }
  }
  if (s?.__bitmap) return { handle: s.__bitmap._handle, w: s.__bitmap.width, h: s.__bitmap.height }
  if (s?.tagName === 'CANVAS' && s.getContext) { s.getContext('2d'); return s._host || s.__host ? sourceOf(s) : null }
  if (s?.tagName === 'IMG') return null
  throw new TypeError("The provided value is not of type '(CanvasImageSource or ImageData)'.")
}

export function decodeImage(bytes: ArrayBuffer | ArrayBufferView): Promise<ImageBitmap> {
  return new Promise((resolve, reject) => gfx.decode(bytes, (handle, w, h) => handle
    ? resolve(new ImageBitmap(handle, w!, h!))
    : reject(new DOMException('The source image could not be decoded.', 'InvalidStateError'))))
}

interface BitmapOptions { imageOrientation?: 'from-image' | 'none' | 'flipY'; premultiplyAlpha?: string; resizeWidth?: number; resizeHeight?: number; resizeQuality?: string }
/** createImageBitmap(source[, sx, sy, sw, sh][, options]) */
export async function createImageBitmap(source: any, ...rest: any[]): Promise<ImageBitmap> {
  const options: BitmapOptions = (typeof rest[0] === 'number' ? rest[4] : rest[0]) ?? {}
  let from = source, w: number, h: number
  if (typeof source?.arrayBuffer === 'function') from = await decodeImage(await source.arrayBuffer())
  if (from instanceof ImageData) {
    const c = new OffscreenCanvas(from.width, from.height)
    c.getContext('2d')!.putImageData(from, 0, 0)
    w = from.width; h = from.height
    from = c
  } else {
    const s = sourceOf(from)
    if (!s) throw new DOMException('The image is not loaded.', 'InvalidStateError')
    w = s.w; h = s.h
  }
  let [x, y, cw, ch] = typeof rest[0] === 'number' ? rest as number[] : [0, 0, w, h]
  if (!cw || !ch) throw new RangeError('The crop rect width or height is 0.')
  if (cw < 0) { x += cw; cw = -cw }
  if (ch < 0) { y += ch; ch = -ch }
  const rw = options.resizeWidth ?? (options.resizeHeight ? Math.ceil(cw * options.resizeHeight / ch) : cw)
  const rh = options.resizeHeight ?? (options.resizeWidth ? Math.ceil(ch * options.resizeWidth / cw) : ch)
  const out = new OffscreenCanvas(rw, rh), g = out.getContext('2d')!
  if (options.resizeQuality === 'pixelated') g.imageSmoothingEnabled = false
  if (options.imageOrientation === 'flipY') { g.translate(0, rh); g.scale(1, -1) }
  g.scale(rw / cw, rh / ch)
  g.drawImage(from, -x, -y)
  return out.transferToImageBitmap()
}
