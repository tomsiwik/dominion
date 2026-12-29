import { available, cfn, observe, objc, type NativeObject, type Rect } from '@dominion/native'
import { event } from '../event.ts'
import EventEmitter from '../node/events.ts'
import { app } from './app.ts'
import { flip, round } from './native.ts'
import { main } from './stubs.ts'

type Point = { x: number; y: number }
function display(s: NativeObject): Electron.Display {
  const d = s.deviceDescription(), id: number = d.objectForKey('NSScreenNumber'), bounds = round(flip(s.frame())), workArea = round(flip(s.visibleFrame()))
  const mode = s.maximumFramesPerSecond(), space = s.colorSpace(), bits: number = d.objectForKey('NSDeviceBitsPerSample') ?? 8
  return {
    id, label: s.localizedName(), bounds, workArea, size: { width: bounds.width, height: bounds.height }, workAreaSize: { width: workArea.width, height: workArea.height },
    scaleFactor: s.backingScaleFactor(), rotation: Math.round(rotation(id)), internal: !!builtin(id), displayFrequency: mode, colorDepth: bits * 3, depthPerComponent: bits,
    colorSpace: space?.localizedName() ?? '', monochrome: space ? space.numberOfColorComponents() === 1 : false, detected: true, nativeOrigin: { x: bounds.x, y: bounds.y },
    maximumCursorSize: { width: 0, height: 0 }, touchSupport: 'unavailable', accelerometerSupport: 'unavailable',
  }
}
const rotation = cfn('CGDisplayRotation', 'dI'), builtin = cfn('CGDisplayIsBuiltin', 'II')
const all = (): Electron.Display[] => [...objc.NSScreen.screens() as Iterable<NativeObject>].map(display)
const distance = (r: Rect, p: Point) => Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.width), Math.max(r.y - p.y, 0, p.y - r.y - r.height))
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

class Screen extends EventEmitter {
  #known: Electron.Display[] = []
  #watching = false
  #start(): void {
    if (!app.isReady()) throw new Error("The 'screen' module can't be used before the app 'ready' event")
    if (this.#watching || !available) return
    this.#watching = true
    this.#known = all()
    observe('NSApplicationDidChangeScreenParametersNotification', () => this.changed(all()))
  }
  /** Compares with the displays known before and reports what differs. */
  changed(now: Electron.Display[]): void {
    const before = new Map(this.#known.map(d => [d.id, d]))
    this.#known = now
    for (const d of now) {
      const old = before.get(d.id)
      before.delete(d.id)
      if (!old) { this.emit('display-added', event(), d); continue }
      const what = (['bounds', 'workArea', 'scaleFactor', 'rotation'] as const).filter(k => JSON.stringify(d[k]) !== JSON.stringify(old[k]))
      if (what.length) this.emit('display-metrics-changed', event(), d, what)
    }
    for (const d of before.values()) this.emit('display-removed', event(), d)
  }
  on(name: string, f: (...a: any[]) => void): this { if (app.isReady()) this.#start(); return super.on(name, f) }
  getAllDisplays(): Electron.Display[] { this.#start(); return all() }
  getPrimaryDisplay(): Electron.Display { this.#start(); return display(objc.NSScreen.screens().firstObject()) }
  getCursorScreenPoint(): Point { this.#start(); const { x, y } = round(flip({ ...objc.NSEvent.mouseLocation(), width: 0, height: 0 })); return { x, y } }
  getDisplayNearestPoint(p: Point): Electron.Display { this.#start(); return all().reduce((a, b) => distance(b.bounds, p) < distance(a.bounds, p) ? b : a) }
  getDisplayMatching(r: Rect): Electron.Display {
    this.#start()
    const list = all(), best = list.reduce((a, b) => overlap(b.bounds, r) > overlap(a.bounds, r) ? b : a)
    return overlap(best.bounds, r) ? best : this.getDisplayNearestPoint({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
  }
}
export const screen = main.fill(new Screen(), 'screen')
