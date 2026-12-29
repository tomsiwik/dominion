/** `__dominion.gfx`, from ui-core/gfx, or from sdks/main/proc/canvasDoor.ts in the main process. */
export interface Gfx {
  create(w: number, h: number): number
  resize(canvas: number, w: number, h: number): void
  free(canvas: number): void
  encode(canvas: number, type: string, quality: number): ArrayBuffer | null
  decode(bytes: ArrayBuffer | ArrayBufferView, done: (canvas?: number, w?: number, h?: number) => void): void
  start2d(canvas: number, opaque: boolean): void
  draw(stream: Float64Array, count: number, strings: string[]): void
  measure(canvas: number, text: string): number[]
  hit(canvas: number, stroke: boolean, evenodd: boolean, x: number, y: number): boolean
  read(canvas: number, x: number, y: number, w: number, h: number, into: Uint8ClampedArray): void
  write(canvas: number, from: Uint8ClampedArray, sw: number, sh: number, x: number, y: number, dx: number, dy: number, dw: number, dh: number): void
  glStart(canvas: number, version: number, flags: number): boolean
  glRun(canvas: number, stream: Int32Array, count: number): void
  gl(canvas: number, op: number, ...args: any[]): any
  gpu(op: number, ...args: any[]): any
  /** Where Call.MAPPED answers a copy: takes what the script wrote into it. */
  unmapped?(buffer: number, offset: number, bytes: ArrayBuffer): void
}
export const gfx: Gfx = (globalThis as any).__dominion?.gfx

/** Work that waits to be sent: a flush runs before anything reads a canvas, and at the end of the current task. */
const waiting = new Set<() => void>()
let scheduled = false
export function flushLater(flush: () => void): void {
  waiting.add(flush)
  if (scheduled) return
  scheduled = true
  queueMicrotask(flushAll)
}
export function flushAll(): void {
  scheduled = false
  for (const flush of waiting) { waiting.delete(flush); flush() }
}
/** Frees a canvas's native memory when its object is collected. */
export const freed = new FinalizationRegistry<number>(id => gfx.free(id))
