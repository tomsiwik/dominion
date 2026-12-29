import { js, objc, type NativeObject } from '@dominion/native'
import { main } from './stubs.ts'
import { exists } from './files.ts'

const PNG = 4, JPEG = 3
type Size = { width: number; height: number }

/** An NSBitmapImageRep of its own pixels: RGBA, premultiplied, sRGB. */
function blank(width: number, height: number): NativeObject {
  return objc.NSBitmapImageRep.alloc().initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
    null, width, height, 8, 4, true, false, 'NSDeviceRGBColorSpace', width * 4, 32).bitmapImageRepByRetaggingWithColorSpace(objc.NSColorSpace.sRGBColorSpace())
}
/** Draws `from` of the image, in points, over all of a new bitmap. */
function draw(image: NativeObject, width: number, height: number, from = { x: 0, y: 0, width: 0, height: 0 }, quality = 3): NativeObject {
  const rep = blank(width, height), G = objc.NSGraphicsContext, c = G.graphicsContextWithBitmapImageRep(rep)
  G.saveGraphicsState()
  G.setCurrentContext(c)
  c.setImageInterpolation(quality)
  image.drawInRect_fromRect_operation_fraction({ x: 0, y: 0, width, height }, from, 1 /* copy */, 1)
  G.restoreGraphicsState()
  return rep
}
const pixels = (rep: NativeObject) => ({ width: rep.pixelsWide() as number, height: rep.pixelsHigh() as number })
/** Electron's bitmaps are BGRA. */
const swap = (d: Uint8Array) => { for (let i = 0; i < d.length; i += 4) { const r = d[i]; d[i] = d[i + 2]; d[i + 2] = r } return d }

export class NativeImage extends main.klass('NativeImage', 'nativeImage') {
  /** The NSImage. nil inside when empty. */
  declare ns: NativeObject
  constructor(ns: NativeObject | null = null) {
    super()
    Object.defineProperty(this, 'ns', { value: ns ?? objc.NSImage.alloc().init(), enumerable: false })
  }
  #reps(): NativeObject[] { return [...this.ns.representations() as Iterable<NativeObject>] }
  /** The representation for a scale factor: the nearest one that is large enough, or the largest. */
  #rep(scale = 1): NativeObject | undefined {
    const at = (r: NativeObject) => r.pixelsWide() / (this.ns.size().width || 1)
    const all = this.#reps().sort((a, b) => at(a) - at(b))
    return all.find(r => at(r) >= scale - 0.01) ?? all.at(-1)
  }
  #bitmap(scale?: number): NativeObject | undefined {
    const { width, height } = this.ns.size()
    if (!width || !height) return
    const rep = this.#rep(scale), size = rep?.pixelsWide() ? pixels(rep) : { width: Math.round(width * (scale ?? 1)), height: Math.round(height * (scale ?? 1)) }
    return draw(this.ns, size.width, size.height)
  }
  #encode(type: number, properties: object, scale?: number): Uint8Array {
    return js(this.#bitmap(scale)?.representationUsingType_properties(type, properties)) ?? new Uint8Array(0)
  }
  toPNG(o: { scaleFactor?: number } = {}): Uint8Array { return this.#encode(PNG, {}, o.scaleFactor) }
  toJPEG(quality: number): Uint8Array { return this.#encode(JPEG, { NSImageCompressionFactor: Math.min(100, Math.max(0, quality)) / 100 }) }
  toBitmap(o: { scaleFactor?: number } = {}): Uint8Array {
    const rep = this.#bitmap(o.scaleFactor)
    if (!rep) return new Uint8Array(0)
    const { width, height } = pixels(rep)
    return swap(js(objc.NSData.dataWithBytes_length(rep.bitmapData(), width * height * 4)))
  }
  getBitmap(o?: { scaleFactor?: number }): Uint8Array { return this.toBitmap(o) }
  toDataURL(o: { scaleFactor?: number } = {}): string {
    return `data:image/png;base64,${objc.NSData.dataWithData(this.toPNG(o)).base64EncodedStringWithOptions(0)}`
  }
  isEmpty(): boolean { const { width, height } = this.ns.size(); return !width || !height }
  getSize(): Size { const { width, height } = this.ns.size(); return { width: Math.round(width), height: Math.round(height) } }
  getAspectRatio(): number { const { width, height } = this.ns.size(); return height ? width / height : 1 }
  getScaleFactors(): number[] {
    const w = this.ns.size().width
    return w ? [...new Set(this.#reps().map(r => Math.round(r.pixelsWide() / w * 100) / 100))].sort((a, b) => a - b) : [1]
  }
  setTemplateImage(on: boolean): void { this.ns.setTemplate(!!on) }
  isTemplateImage(): boolean { return this.ns.isTemplate() }
  get isMacTemplateImage(): boolean { return this.isTemplateImage() }
  set isMacTemplateImage(on: boolean) { this.setTemplateImage(on) }
  resize(o: { width?: number; height?: number; quality?: 'good' | 'better' | 'best' }): NativeImage {
    const from = this.ns.size()
    if (this.isEmpty()) return new NativeImage()
    const width = o.width ?? (o.height! / from.height) * from.width, height = o.height ?? (o.width! / from.width) * from.height
    return this.#draw(Math.round(width), Math.round(height), undefined, o.quality === 'good' ? 2 : 3)
  }
  crop(r: { x: number; y: number; width: number; height: number }): NativeImage {
    const s = this.ns.size(), x = Math.max(0, r.x), y = Math.max(0, r.y), width = Math.min(r.width, s.width - x), height = Math.min(r.height, s.height - y)
    if (!(width > 0 && height > 0)) return new NativeImage()
    return this.#draw(width, height, { x, y: s.height - y - height, width, height })
  }
  #draw(width: number, height: number, from?: any, quality?: number): NativeImage {
    const ns = objc.NSImage.alloc().initWithSize({ width, height })
    for (const scale of this.getScaleFactors()) {
      const rep = draw(this.ns, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), from, quality)
      rep.setSize({ width, height })
      ns.addRepresentation(rep)
    }
    ns.setTemplate(this.ns.isTemplate())
    return new NativeImage(ns)
  }
  addRepresentation(o: { scaleFactor?: number; width?: number; height?: number; buffer?: Uint8Array; dataURL?: string }): void {
    const image = o.dataURL ? NativeImage.createFromDataURL(o.dataURL) : NativeImage.createFromBuffer(o.buffer!, o)
    if (image.isEmpty()) return
    if (this.isEmpty()) this.ns.setSize(image.ns.size())
    for (const r of image.#reps()) { r.setSize(this.ns.size()); this.ns.addRepresentation(r) }
  }

  static createEmpty(): NativeImage { return new NativeImage() }
  static createFromPath(path: string): NativeImage {
    const ns = objc.NSImage.alloc().init(), [, base, ext] = /^(.*?)(\.[^./]*)?$/.exec(path)!
    let size: Size | undefined
    for (const [suffix, scale] of [['', 1], ['@2x', 2], ['@3x', 3]] as const) {
      const file = base + suffix + (ext ?? '')
      if (!exists(file)) continue
      const reps = objc.NSBitmapImageRep.imageRepsWithContentsOfFile(file) ?? objc.NSImage.alloc().initWithContentsOfFile(file)?.representations()
      for (const r of (reps ?? []) as Iterable<NativeObject>) {
        // A file's own resolution is ignored, as in Electron: one pixel is one point, divided by the @ factor.
        const p = pixels(r)
        if (p.width) r.setSize(size ?? { width: p.width / scale, height: p.height / scale })
        if (!size) ns.setSize(size = r.size() as Size)
        ns.addRepresentation(r)
      }
    }
    if (/Template(@\dx)?$/.test(base)) ns.setTemplate(true)
    return new NativeImage(ns)
  }
  static createFromBuffer(buffer: Uint8Array, o: { width?: number; height?: number; scaleFactor?: number } = {}): NativeImage {
    if (!ArrayBuffer.isView(buffer)) throw new TypeError('buffer must be a node Buffer')
    const rep = objc.NSBitmapImageRep.imageRepWithData(buffer)
    if (!rep) return o.width && o.height ? NativeImage.createFromBitmap(buffer, o as Size) : new NativeImage()
    const p = pixels(rep), s = o.scaleFactor ?? 1, size = { width: p.width / s, height: p.height / s }
    rep.setSize(size)
    const ns = objc.NSImage.alloc().initWithSize(size)
    ns.addRepresentation(rep)
    return new NativeImage(ns)
  }
  static createFromBitmap(buffer: Uint8Array, o: { width: number; height: number; scaleFactor?: number }): NativeImage {
    const { width, height, scaleFactor: s = 1 } = o
    if (buffer.byteLength !== width * height * 4) throw new Error('invalid buffer size')
    const rep = blank(width, height), size = { width: width / s, height: height / s }
    objc.NSData.dataWithData(swap(new Uint8Array(buffer))).getBytes_length(rep.bitmapData(), buffer.byteLength)
    rep.setSize(size)
    const ns = objc.NSImage.alloc().initWithSize(size)
    ns.addRepresentation(rep)
    return new NativeImage(ns)
  }
  static createFromDataURL(url: string): NativeImage {
    const m = /^data:[^,]*;base64,(.*)$/s.exec(url)
    const data = m && objc.NSData.alloc().initWithBase64EncodedString_options(m[1], 1)
    return data ? NativeImage.createFromBuffer(js(data)) : new NativeImage()
  }
  static createFromNamedImage(name: string): NativeImage {
    const ns = objc.NSImage.imageNamed(name) ?? objc.NSImage.imageWithSystemSymbolName_accessibilityDescription(name, null)
    return new NativeImage(ns?.copy() ?? null)
  }
}
main.fill(NativeImage.prototype, 'NativeImage')
main.fill(NativeImage, 'NativeImage#', 'nativeImage')
export const nativeImage = NativeImage

/** An image where an API takes a path too. Throws for a path that holds no image, as Electron does. */
export function toImage(v: unknown, what = 'image'): NativeImage {
  if (v instanceof NativeImage) return v
  if (typeof v !== 'string') throw new TypeError(`${what} must be a NativeImage or a path`)
  const image = NativeImage.createFromPath(v)
  if (image.isEmpty()) throw new Error(`Failed to load image from path '${v}'`)
  return image
}
