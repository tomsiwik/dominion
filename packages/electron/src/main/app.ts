import { available, observe } from '@dominion/native'
import { info, onMain, run } from '../host.ts'
import { event } from '../event.ts'
import { atExit, dock, nativeApp } from './app-native.ts'
import { nsApp } from './native.ts'
import EventEmitter from '../node/events.ts'
import { main } from './stubs.ts'
import type { BrowserWindow } from './window.ts'

/** Open windows by id. window.ts adds and removes them. */
export const windows = new Map<number, BrowserWindow>()

const home = info.home
const paths: Record<string, string> = {
  home, temp: info.temp, userData: info.userData, sessionData: info.userData, exe: info.exePath, module: info.exePath, assets: info.appPath,
  appData: info.platform === 'darwin' ? `${home}/Library/Application Support` : `${home}/.config`,
  logs: info.platform === 'darwin' ? `${home}/Library/Logs/${info.name}` : `${info.userData}/logs`,
  crashDumps: `${info.userData}/Crashpad`,
  desktop: `${home}/Desktop`, documents: `${home}/Documents`, downloads: `${home}/Downloads`, music: `${home}/Music`, pictures: `${home}/Pictures`,
  videos: `${home}/${info.platform === 'darwin' ? 'Movies' : 'Videos'}`,
}

// Quitting follows shell/browser/browser.cc. The core only learns the outcome, through app.exit.
class App extends EventEmitter {
  #ready = Promise.withResolvers<void>()
  #isReady = false
  #quitting = false
  #exiting = false
  #done = false
  #code = 0

  constructor() {
    super()
    onMain('app:ready', () => {
      this.#isReady = true
      this.emit('ready', event(), {})
      this.#ready.resolve()
    })
    onMain('app:activate', () => this.emit('activate', event(), [...windows.values()].some(w => w.isVisible())))
    onMain('app:before-quit', () => this.quit())
  }
  #name = info.name
  get name(): string { return this.#name }
  set name(v: string) { this.setName(v) }
  get isPackaged(): boolean { return /\.app\/Contents\/MacOS\//.test(info.exePath) }
  isReady(): boolean { return this.#isReady }
  whenReady(): Promise<void> { return this.#ready.promise }
  getName(): string { return this.#name }
  setName(name: string): void { this.#name = String(name) }
  getVersion(): string { return info.version }
  getLocale(): string { return info.locale }
  getAppPath(): string { return info.appPath }
  getPath(name: string): string {
    if (!Object.hasOwn(paths, name)) throw new Error(`Failed to get '${name}' path`)
    return paths[name]
  }
  setPath(name: string, path: string): void {
    if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('Path must be absolute')
    if (!Object.hasOwn(paths, name)) throw new Error(`Failed to set path '${name}'`)
    paths[name] = path
  }
  setAppLogsPath(path = paths.logs): void { this.setPath('logs', path) }

  quit(): void {
    if (this.#quitting) return
    const e = event()
    this.emit('before-quit', e)
    if (e.defaultPrevented) return
    this.#quitting = true
    if (!windows.size) return this.#willQuit()
    for (const w of [...windows.values()].reverse()) if (!w.isDestroyed()) w.close()
  }
  exit(code = 0): void {
    this.#exiting = true
    this.#code = code
    if (!windows.size) return this.#shutdown()
    for (const w of [...windows.values()]) if (!w.isDestroyed()) w.destroy()
  }
  #about: Electron.AboutPanelOptionsOptions = {}
  setAboutPanelOptions(o: Electron.AboutPanelOptionsOptions): void { this.#about = { ...o } }
  showAboutPanel(): void {
    const a = this.#about
    const options: Record<string, unknown> = {
      ApplicationName: a.applicationName ?? this.#name, ApplicationVersion: a.applicationVersion ?? info.version, Version: a.version ?? '', Copyright: a.copyright,
    }
    nsApp().orderFrontStandardAboutPanelWithOptions(options)
  }

  #willQuit(): void {
    if (this.#done) return
    const e = event()
    this.emit('will-quit', e)
    if (e.defaultPrevented) this.#quitting = false
    else this.#shutdown()
  }
  #shutdown(): void {
    if (this.#done) return
    this.#done = this.#quitting = true
    try {
      this.emit('quit', event(), this.#code)
    } finally {
      atExit()
      run('app.exit', { code: this.#code })
    }
  }
  /** A 'close' listener kept a window open, which also cancels quitting. */
  static closePrevented(a: App): void { a.#quitting = false }
  static allClosed(a: App): void {
    if (a.#exiting) a.#shutdown()
    else if (a.#quitting) a.#willQuit()
    else if (!a.emit('window-all-closed')) a.quit()
  }
}
export const { closePrevented, allClosed } = App
export const app = main.fill(Object.defineProperties(new App(), Object.getOwnPropertyDescriptors(nativeApp)) as App & typeof nativeApp, 'app')
Object.defineProperty(app, 'dock', { value: info.platform === 'darwin' ? dock : undefined, enumerable: true })
if (available) {
  observe('NSApplicationDidBecomeActiveNotification', () => app.emit('did-become-active', event()))
  observe('NSApplicationDidResignActiveNotification', () => app.emit('did-resign-active', event()))
}
