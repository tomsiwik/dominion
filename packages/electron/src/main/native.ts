import { available, framework, objc, type NativeObject, type Rect } from '@dominion/native'
import { onMain } from '../host.ts'

/** Shared by the modules that call Cocoa. Everything is found on first use, so importing them costs nothing. */
export const nsApp = (): NativeObject => objc.NSApplication.sharedApplication()

const found = new Map<number, NativeObject>()
const waiting = new Map<number, (() => void)[]>()

/** The NSWindow of a BrowserWindow, or undefined before the core has created it and after it closed. */
export function nsWindow(id: number): NativeObject | undefined {
  if (!available) return
  let w = found.get(id)
  if (!w) for (const x of nsApp().windows() as Iterable<NativeObject>) if (x.identifier() === `dominion-${id}`) { found.set(id, w = x); break }
  return w
}
/** Runs f with the native window: now, or before it is first shown. */
export function withWindow(id: number, f: (w: NativeObject) => void): void {
  if (!available) return
  const w = nsWindow(id)
  if (w) return f(w)
  const list = waiting.get(id) ?? []
  waiting.set(id, list)
  list.push(() => { const w = nsWindow(id); if (w) f(w) })
}
onMain('window:created', (_d, id) => {
  const list = waiting.get(id) ?? []
  waiting.delete(id)
  for (const f of list) f()
})
onMain('window:closed', (_d, id) => { found.delete(id); waiting.delete(id) })

/** Cocoa measures up from the bottom of the main screen, Electron down from its top. */
export function flip(r: Rect): Rect {
  const main = objc.NSScreen.screens().firstObject()
  return { ...r, y: (main ? main.frame().height : 0) - r.y - r.height }
}
export const round = (r: Rect): Rect => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })

/** The modifier keys held during an NSEvent, as Electron's KeyboardEvent */
export function keys(e: NativeObject | null = nsApp().currentEvent()) {
  const f = e ? e.modifierFlags() : 0, type = e ? e.type() : 0
  return { shiftKey: !!(f & 1 << 17), ctrlKey: !!(f & 1 << 18), altKey: !!(f & 1 << 19), metaKey: !!(f & 1 << 20), triggeredByAccelerator: type === 10 }
}
const loaded = new Set<string>()
export function use(name: string): void { if (!loaded.has(name)) { framework(name); loaded.add(name) } }
