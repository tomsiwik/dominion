import { available, objc, observe } from '@dominion/native'
import { info, onMain } from '../host.ts'
import EventEmitter from '../node/events.ts'
import { nsApp } from './native.ts'
import { main } from './stubs.ts'

const names = { light: 'NSAppearanceNameAqua', dark: 'NSAppearanceNameDarkAqua' }
const setting = (name: string) => (): boolean => available && objc.NSWorkspace.sharedWorkspace()[name]()
const contrast = setting('accessibilityDisplayShouldIncreaseContrast'), inverted = setting('accessibilityDisplayShouldInvertColors')
const opaque = setting('accessibilityDisplayShouldReduceTransparency'), noColor = setting('accessibilityDisplayShouldDifferentiateWithoutColor')

class NativeTheme extends EventEmitter {
  #dark = info.dark
  #source: 'system' | 'light' | 'dark' = 'system'
  #last = ''
  constructor() {
    super()
    // The core reports the appearance of the app, which themeSource changes too.
    onMain('theme', d => {
      if (d.dark === this.#dark) return
      this.#dark = d.dark
      this.emit('updated')
    })
    if (!available) return
    this.#last = this.#options()
    observe('NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification', () => {
      const now = this.#options()
      if (now !== this.#last) { this.#last = now; this.emit('updated') }
    }, objc.NSWorkspace.sharedWorkspace().notificationCenter())
  }
  #options(): string { return [contrast(), inverted(), opaque(), noColor()].join() }
  get themeSource(): 'system' | 'light' | 'dark' { return this.#source }
  set themeSource(v: 'system' | 'light' | 'dark') {
    if (v !== 'system' && !Object.hasOwn(names, v)) throw new TypeError(`Invalid themeSource: ${v}`)
    if (v === this.#source) return
    this.#source = v
    nsApp().setAppearance(v === 'system' ? null : objc.NSAppearance.appearanceNamed(names[v]))
    const dark = this.#native()
    if (dark !== this.#dark) { this.#dark = dark; this.emit('updated') }
  }
  #native(): boolean { return nsApp().effectiveAppearance().bestMatchFromAppearancesWithNames([names.light, names.dark]) === names.dark }
  get shouldUseDarkColors(): boolean { return this.#dark }
  get shouldUseDarkColorsForSystemIntegratedUI(): boolean { return this.#dark }
  get shouldUseHighContrastColors(): boolean { return contrast() }
  get shouldUseInvertedColorScheme(): boolean { return inverted() }
  get prefersReducedTransparency(): boolean { return opaque() }
  get shouldDifferentiateWithoutColor(): boolean { return noColor() }
  get inForcedColorsMode(): boolean { return false }
}
export const nativeTheme = main.fill(new NativeTheme(), 'nativeTheme')
