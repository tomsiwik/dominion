import { onMain, rt, run } from '../host.ts'
import { encode } from '../clone.ts'
import { event } from '../event.ts'
import { fileURLToPath, pathToFileURL } from '../node/url.ts'
import { basename, resolve } from '../node/path.ts'
import { notImplemented } from '../stubs.ts'
import type { FromMain } from '../wire.ts'
import { windowColor } from './color.ts'
import { allClosed, app, closePrevented, windows } from './app.ts'
import { IpcMain } from './ipc.ts'
import { accessors, contentSize, frame, setUp, shown, stateOf } from './frame.ts'
import { nsWindow } from './native.ts'
import { session } from './pages.ts'
import { forget, toWindow, type MessagePortMain } from './ports.ts'
import { main } from './stubs.ts'

const destroyed = () => new TypeError('Object has been destroyed')
const loadError = (errno: number, code: string, url: string) => Object.assign(new Error(`${code} (${errno}) loading '${url}'`), { code, errno, url })

export class WebContents extends main.klass('WebContents', 'webContents') {
  declare id: number
  #ipc?: IpcMain
  /** Read by pages.ts */
  windowOpenHandler: ((details: any) => { action: 'allow' | 'deny' }) | null = null
  constructor(id: number) {
    super()
    Object.defineProperty(this, 'id', { value: id, enumerable: true })
  }
  /** Created on first use, since most apps only use ipcMain. */
  get ipc(): IpcMain { return (this.#ipc ??= new IpcMain()) }
  get session() { return session.defaultSession }
  setWindowOpenHandler(f: WebContents['windowOpenHandler']): void { this.windowOpenHandler = f }
  isDestroyed(): boolean { return windows.get(this.id)?.webContents !== this }
  #window(): BrowserWindow { const w = windows.get(this.id); if (!w || w.webContents !== this) throw destroyed(); return w }
  loadFile(path: string, options?: LoadFileOptions): Promise<void> { return this.#window().loadFile(path, options) }
  loadURL(url: string): Promise<void> { return this.#window().loadURL(url) }
  getURL(): string { return this.#window().address ?? '' }
  getTitle(): string { return this.#window().getTitle() }
  getType(): string { return 'window' }
  isLoading(): boolean { return this.#window().loading > 0 }
  isLoadingMainFrame(): boolean { return this.isLoading() }
  focus(): void { this.#window().focus() }
  isFocused(): boolean { return this.#window().isFocused() }
  /** Edit commands go to this window's view, or to the field in it that has the focus. */
  edit(action: string): void {
    const w = nsWindow(this.#window().id)
    w?.firstResponder().tryToPerform_with(action, null)
  }
  #factor = 1
  #level = 0
  #zoom(factor: number, level: number): void {
    const f = Math.min(5, Math.max(0.25, factor))
    run('window.setZoom', { id: this.#window().id, factor: f })
    this.#factor = f
    this.#level = f === factor ? level : Math.log(f) / Math.log(1.2)
  }
  /** Read by BrowserWindow when the core reports the page's size */
  get zoomFactor(): number { return this.#factor }
  set zoomFactor(factor: number) { this.setZoomFactor(factor) }
  get zoomLevel(): number { return this.#level }
  set zoomLevel(level: number) { this.setZoomLevel(level) }
  getZoomFactor(): number { return this.#factor }
  getZoomLevel(): number { return this.#level }
  setZoomFactor(factor: number): void {
    if (typeof factor !== 'number' || !(factor > 0)) throw new Error("'zoomFactor' must be a double greater than 0.0")
    this.#zoom(factor, factor === 1 ? 0 : Math.log(factor) / Math.log(1.2))
  }
  setZoomLevel(level: number): void {
    if (typeof level !== 'number' || Number.isNaN(level)) throw new TypeError('level must be a number')
    this.#zoom(1.2 ** level, level)
  }
  undo(): void { this.edit('undo:') }
  redo(): void { this.edit('redo:') }
  cut(): void { this.edit('cut:') }
  copy(): void { this.edit('copy:') }
  paste(): void { this.edit('paste:') }
  delete(): void { this.edit('delete:') }
  selectAll(): void { this.edit('selectAll:') }
  reload(): void { this.#window().reload() }
  reloadIgnoringCache(): void { this.reload() }
  send(channel: string, ...args: unknown[]): void {
    if (typeof channel !== 'string') throw new TypeError('Missing required channel argument')
    if (this.isDestroyed()) throw destroyed()
    toRenderer(this.#window(), { t: 'ipc', c: channel, ...encode(args) })
  }
  postMessage(channel: string, message: unknown, transfer: MessagePortMain[] = []): void {
    if (typeof channel !== 'string') throw new TypeError('Missing required channel argument')
    const w = this.#window(), wire = encode([message])
    toRenderer(w, { t: 'ipc', c: channel, ...wire, ports: toWindow(w.id, w.isolated ? 'preload' : undefined, transfer) })
  }
}

/** Posts to the script of a window that has ipcRenderer. Without a preload script there is none, and the page must not get it instead. */
export function toRenderer(w: BrowserWindow, m: FromMain): void {
  if (w.hasPreload) (rt.post as (to: number, d: unknown, world?: string) => void)(w.id, m, w.isolated ? 'preload' : undefined)
}

interface LoadFileOptions { query?: Record<string, string>; search?: string; hash?: string }
let lastId = 0

export const BaseWindow = main.klass('BaseWindow')

export class BrowserWindow extends BaseWindow {
  declare id: number
  declare webContents: WebContents
  #title: string
  #visible: boolean
  #focused = false
  #preload?: string
  #isolate = true
  /** Whether this window may use IPC. ipc.ts asks here, and never the message. */
  get hasPreload(): boolean { return !!this.#preload }
  /** Whether the preload script has a context of its own. Then only that one may use IPC. */
  get isolated(): boolean { return this.#isolate && this.hasPreload }
  /** Read by webContents */
  address?: string
  loading = 0

  constructor(options: Electron.BrowserWindowConstructorOptions = {}) {
    super()
    if (!app.isReady()) throw new Error('Cannot create BrowserWindow before app is ready')
    const { title = app.getName(), width = 800, height = 600, minWidth = 0, minHeight = 0, x, y, show = true, frame = true, alwaysOnTop = false } = options
    const backgroundColor = typeof options.backgroundColor === 'string' ? windowColor(options.backgroundColor) : undefined
    const id = ++lastId
    Object.defineProperty(this, 'id', { value: id, enumerable: true })
    Object.defineProperty(this, 'webContents', { value: new WebContents(id), enumerable: true })
    this.#title = title
    this.#visible = show
    this.#preload = options.webPreferences?.preload
    this.#isolate = options.webPreferences?.contextIsolation !== false
    windows.set(id, this)
    // The core sizes the content, Electron the window with its title bar.
    const content = contentSize(width, height, options), bar = { width: width - content.width, height: height - content.height }
    const least = (v: number, more: number) => v ? Math.max(1, v - more) : undefined
    run('window.create', { id, title, ...content, minWidth: least(minWidth, bar.width), minHeight: least(minHeight, bar.height), x, y, show, frame, alwaysOnTop, backgroundColor })
    // Every close request comes here first, so that 'close' can be prevented.
    run('window.preventClose', { id, on: true })
    setUp(this, { ...options, backgroundColor }, { x: x ?? 0, y: y ?? 0, width, height })
    if (options.fullscreen) this.setFullScreen(true)
    if (options.webPreferences?.zoomFactor) this.webContents.setZoomFactor(options.webPreferences.zoomFactor)
    app.emit('web-contents-created', event(), this.webContents)
    app.emit('browser-window-created', event(), this)
  }

  static getAllWindows(): BrowserWindow[] { return [...windows.values()] }
  static fromId(id: number): BrowserWindow | null { return windows.get(id) ?? null }
  static fromWebContents(c: WebContents): BrowserWindow | null { return BrowserWindow.getAllWindows().find(w => w.webContents === c) ?? null }
  static getFocusedWindow(): BrowserWindow | null { return BrowserWindow.getAllWindows().find(w => w.#focused) ?? null }

  #alive(): void { if (this.isDestroyed()) throw destroyed() }
  #run(m: string, a?: object): void {
    this.#alive()
    run(`window.${m}`, { id: this.id, ...a })
  }

  loadFile(path: string, options: LoadFileOptions = {}): Promise<void> {
    if (typeof path !== 'string') throw new TypeError('Must pass filePath as a string')
    const url = pathToFileURL(resolve(app.getAppPath(), path))
    url.search = options.search ?? new URLSearchParams(options.query).toString()
    url.hash = options.hash ?? ''
    return this.loadURL(url.href)
  }
  loadURL(address: string): Promise<void> {
    this.#alive()
    if (!URL.canParse(address)) return this.#failed(-300, 'ERR_INVALID_URL', address)
    this.address = address
    forget(this.id)
    const url = new URL(address)
    if (url.protocol !== 'file:') notImplemented('BrowserWindow.loadURL for anything but file: URLs')
    this.loading++
    this.webContents.emit('did-start-loading')
    const loaded = rt.call('window.load', { id: this.id, page: basename(fileURLToPath(url)), preload: this.#preload, isolate: this.isolated || undefined, query: url.search, hash: url.hash }).then(() => {
      if (this.isDestroyed()) throw loadError(-3, 'ERR_ABORTED', address)
      // The core answers once the page's scripts have run.
      this.webContents.emit('dom-ready', event())
      this.webContents.emit('did-finish-load', event())
    }, e => this.#failed(-2, 'ERR_FAILED', address, e)).finally(() => {
      this.loading--
      if (!this.isDestroyed()) this.webContents.emit('did-stop-loading')
    })
    // As in Electron, a load nobody awaits does not cause an unhandled rejection.
    loaded.catch(() => {})
    return loaded
  }
  reload(): void { this.#alive(); if (this.address) this.loadURL(this.address) }
  #failed(errno: number, code: string, url: string, cause?: Error): Promise<never> {
    if (cause) console.error(`Loading ${url} failed:`, cause)
    this.webContents.emit('did-fail-load', event(), errno, code, url, true)
    const p = Promise.reject(loadError(errno, code, url))
    p.catch(() => {})
    return p
  }

  close(): void {
    this.#alive()
    const e = event()
    this.emit('close', e)
    if (e.defaultPrevented) closePrevented(app)
    else if (!this.isDestroyed()) this.destroy()
  }
  destroy(): void {
    if (this.isDestroyed()) return
    run('window.destroy', { id: this.id })
    BrowserWindow.gone(this)
  }
  isDestroyed(): boolean { return windows.get(this.id) !== this }
  show(): void { this.#run('show'); this.#visible = true }
  showInactive(): void { this.#run('show', { inactive: true }); this.#visible = true }
  hide(): void { this.#run('hide'); this.#visible = false }
  isVisible(): boolean { this.#alive(); return this.#visible }
  focus(): void { this.#run('focus') }
  isFocused(): boolean { this.#alive(); return this.#focused }
  minimize(): void { this.#run('minimize') }
  maximize(): void { this.#run('maximize') }
  setFullScreen(on: boolean): void { this.#run('fullscreen', { on }) }
  setTitle(title: string): void { this.#run('setTitle', { title }); this.#title = title }
  getTitle(): string { this.#alive(); return nsWindow(this.id)?.title() ?? this.#title }
  static gone(w: BrowserWindow): void {
    windows.delete(w.id)
    forget(w.id)
    w.#focused = false
    w.emit('closed')
    if (!windows.size) allClosed(app)
  }
  static core(name: string, id: number, d: any): void {
    const w = windows.get(id)
    if (!w) return
    switch (name) {
      case 'close': return w.close()
      case 'closed': return BrowserWindow.gone(w)
      case 'show': w.#visible = true; shown(w); break
      case 'hide': w.#visible = false; break
      case 'focus': w.#focused = true; app.emit('browser-window-focus', event(), w); break
      case 'blur': w.#focused = false; app.emit('browser-window-blur', event(), w); break
      case 'resize': {
        // The core gives the page's size, which zooming changes and the window's does not.
        const zoom = w.webContents.zoomFactor
        Object.assign(stateOf(w).bounds, { width: Math.round(d.width * zoom), height: Math.round(d.height * zoom) })
        break
      }
      case 'move': Object.assign(stateOf(w).bounds, { x: d.x, y: d.y }); break
    }
    w.emit(name === 'first-frame' ? 'ready-to-show' : name, event())
  }
}
Object.assign(BrowserWindow.prototype, frame)
Object.defineProperties(BrowserWindow.prototype, accessors)
main.fill(BrowserWindow.prototype, 'BrowserWindow')
main.fill(BrowserWindow, 'BrowserWindow#', 'BrowserWindow')

for (const n of ['close', 'closed', 'show', 'hide', 'focus', 'blur', 'resize', 'move', 'first-frame'] as const) {
  onMain(`window:${n}`, (d, id) => BrowserWindow.core(n, id, d))
}
