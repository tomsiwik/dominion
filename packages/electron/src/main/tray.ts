import { delegate, dispose, objc, type NativeObject } from '@dominion/native'
import { event } from '../event.ts'
import { type NativeImage, toImage } from './image.ts'
import type { Menu } from './menu.ts'
import { flip, keys, nsApp, round } from './native.ts'
import { main } from './stubs.ts'

/** The item stays until destroy(), as in Electron when the Tray object is kept. */
const all = new Set<Tray>()

export class Tray extends main.klass('Tray') {
  #item: NativeObject | undefined
  #target: NativeObject
  #menu: Menu | null = null
  #title = ''
  #ignoreDouble = false
  #guid: string | null

  constructor(image: NativeImage | string, guid?: string) {
    super()
    if (guid !== undefined && !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(guid)) throw new Error('Invalid GUID format - GUID must be a string')
    this.#guid = guid ?? null
    const ns = toImage(image).ns
    const item = this.#item = objc.NSStatusBar.systemStatusBar().statusItemWithLength(-1)
    // Remembers where the user moved it.
    if (guid) item.setAutosaveName(guid)
    this.#target = delegate({ 'clicked:': ['v@', () => this.#clicked()] })
    const b = item.button()
    b.setImage(ns)
    b.setImagePosition(2 /* before the title */)
    b.setTarget(this.#target)
    b.setAction('clicked:')
    b.sendActionOn(1 << 2 | 1 << 4) // left and right mouse up
    all.add(this)
  }
  /** The NSStatusItem */
  native(): NativeObject { return this.#alive() }
  #alive(): NativeObject { if (!this.#item) throw new TypeError('Object has been destroyed'); return this.#item }
  #clicked(): void {
    const e = nsApp().currentEvent(), { triggeredByAccelerator: _, ...held } = keys(e), bounds = this.getBounds()
    if (e?.type() === 4) return void this.emit('right-click', event(held), bounds)
    const double = !this.#ignoreDouble && e?.clickCount() === 2
    this.emit(double ? 'double-click' : 'click', event(held), bounds, flipPoint(objc.NSEvent.mouseLocation()))
    if (this.#menu && this.#item) this.popUpContextMenu()
  }
  destroy(): void {
    if (!this.#item) return
    objc.NSStatusBar.systemStatusBar().removeStatusItem(this.#item)
    dispose(this.#item)
    this.#item = undefined
    all.delete(this)
  }
  isDestroyed(): boolean { return !this.#item }
  setImage(image: NativeImage | string): void { this.#alive().button().setImage(toImage(image).ns) }
  setPressedImage(image: NativeImage | string): void { this.#alive().button().setAlternateImage(toImage(image).ns) }
  setToolTip(text: string): void { this.#alive().button().setToolTip(text) }
  setTitle(title: string, o: { fontType?: 'monospaced' | 'monospacedDigit' } = {}): void {
    const b = this.#alive().button(), size = objc.NSFont.menuBarFontOfSize(0).pointSize()
    b.setFont(o.fontType === 'monospaced' ? objc.NSFont.monospacedSystemFontOfSize_weight(size, 0) : o.fontType === 'monospacedDigit' ? objc.NSFont.monospacedDigitSystemFontOfSize_weight(size, 0) : objc.NSFont.menuBarFontOfSize(0))
    b.setTitle(this.#title = title)
  }
  getTitle(): string { this.#alive(); return this.#title }
  setIgnoreDoubleClickEvents(on: boolean): void { this.#alive(); this.#ignoreDouble = on }
  getIgnoreDoubleClickEvents(): boolean { return this.#ignoreDouble }
  setContextMenu(menu: Menu | null): void { this.#alive(); this.#menu = menu }
  popUpContextMenu(menu: Menu | null = this.#menu): void {
    const item = this.#alive()
    if (!menu) return
    // With a menu set, a click opens it in place. Without one, clicks come here.
    item.setMenu(menu.native())
    item.button().performClick(null)
    item.setMenu(null)
  }
  closeContextMenu(): void { this.#alive(); this.#menu?.closePopup() }
  getBounds(): Electron.Rectangle {
    const w = this.#alive().button().window()
    return w ? round(flip(w.frame())) : { x: 0, y: 0, width: 0, height: 0 }
  }
  getGUID(): string | null { return this.#guid }
}
main.fill(Tray.prototype, 'Tray')

function flipPoint(p: { x: number; y: number }) { const { x, y } = round(flip({ ...p, width: 0, height: 0 })); return { x, y } }
