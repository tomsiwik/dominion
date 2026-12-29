import { CanvasGradient, CanvasPattern, CanvasRenderingContext2D, TextMetrics } from './canvas2d.ts'
import { CanvasHost, OffscreenCanvas } from './host.ts'
import { createImageBitmap, decodeImage, ImageBitmap, ImageData } from './image.ts'
import { Path2D } from './path.ts'
import { installWebGL } from './webgl.ts'

export { CanvasHost, decodeImage }

/** Adds the classes of canvas 2D and WebGL to a window's global object, and the factory packages/dom looks for. Runs after runtime.js. */
export function install(g: any): void {
  if (!g.__dominion?.gfx) return
  const all = { CanvasGradient, CanvasPattern, CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D: CanvasRenderingContext2D, TextMetrics,
    OffscreenCanvas, createImageBitmap, ImageBitmap, ImageData, Path2D }
  for (const [name, value] of Object.entries(all)) Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: false })
  installWebGL(g)
  g.__dominion.canvas = (element: object) => new CanvasHost(element)
  g.__dominion.decodeImage = decodeImage
}
