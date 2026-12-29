import { windowColor } from './color.ts'
import { address, available, delegate, objc, type NativeObject, type Rect } from '@dominion/native'
import { event } from '../event.ts'
import { onMain, run } from '../host.ts'
import { flip, nsApp, nsWindow, round, withWindow } from './native.ts'

/**
 * What BrowserWindow does with its NSWindow. window.ts mixes this in. A window gets its NSWindow a moment after the
 * constructor, so until then changes wait and getters answer from `state`.
 */
interface State {
  bounds: Rect
  parent?: any
  children: Set<any>
  background: string
  maximized: boolean
  buttons?: { x: number; y: number }
  [key: string]: any
}
const states = new WeakMap<object, State>()
export const stateOf = (w: object): State => states.get(w)!

const FULL = 1 << 14, WHOLE_CONTENT = 1 << 15
const live = (w: any): NativeObject | undefined => { if (w.isDestroyed()) throw new TypeError('Object has been destroyed'); return nsWindow(w.id) }
const change = (w: any, f: (ns: NativeObject) => void): void => { live(w); withWindow(w.id, f) }

/** The size of the content of a window of this outer size. The core sizes contents, Electron whole windows. */
export function contentSize(width: number, height: number, o: Electron.BrowserWindowConstructorOptions): { width: number; height: number } {
  if (!available || o.useContentSize || o.frame === false) return { width, height }
  const r = objc.NSWindow.contentRectForFrameRect_styleMask({ x: 0, y: 0, width, height }, 15)
  return { width: r.width, height: r.height }
}

/** Runs in the constructor, after the window has its id. */
export function setUp(w: any, o: Electron.BrowserWindowConstructorOptions, bounds: Rect): void {
  states.set(w, { bounds, children: new Set(), background: o.backgroundColor ?? '#FFFFFF', maximized: false, min: [o.minWidth ?? 0, o.minHeight ?? 0], top: o.alwaysOnTop })
  if (o.parent) w.setParentWindow(o.parent)
  const flags: [unknown, string][] = [
    [o.resizable, 'setResizable'], [o.movable, 'setMovable'], [o.minimizable, 'setMinimizable'], [o.maximizable, 'setMaximizable'], [o.closable, 'setClosable'],
    [o.fullscreenable, 'setFullScreenable'], [o.hasShadow, 'setHasShadow'], [o.hiddenInMissionControl, 'setHiddenInMissionControl'],
  ]
  for (const [v, name] of flags) if (v !== undefined) w[name](v)
  if (o.opacity !== undefined) w.setOpacity(o.opacity)
  if (o.maxWidth || o.maxHeight) w.setMaximumSize(o.maxWidth ?? 0, o.maxHeight ?? 0)
  if (o.tabbingIdentifier) change(w, ns => ns.setTabbingIdentifier(o.tabbingIdentifier))
  if (o.titleBarStyle && o.titleBarStyle !== 'default') change(w, ns => {
    const frame = ns.frame()
    ns.setTitleVisibility(1)
    ns.setTitlebarAppearsTransparent(true)
    ns.setStyleMask(ns.styleMask() | WHOLE_CONTENT)
    ns.setFrame_display(frame, false)
  })
  const at = o.trafficLightPosition ?? (o.titleBarStyle === 'hiddenInset' ? { x: 12, y: 11 } : undefined)
  if (at) w.setWindowButtonPosition(at)
  if (o.center) w.center()
  if (available) withWindow(w.id, ns => watch(w, ns))
}

const names: Record<string, string> = {
  NSWindowDidMiniaturizeNotification: 'minimize', NSWindowDidDeminiaturizeNotification: 'restore', NSWindowDidEnterFullScreenNotification: 'enter-full-screen',
  NSWindowDidExitFullScreenNotification: 'leave-full-screen', NSWindowDidEndLiveResizeNotification: 'resized', NSWindowWillBeginSheetNotification: 'sheet-begin', NSWindowDidEndSheetNotification: 'sheet-end',
  NSWindowDidResizeNotification: '', NSWindowDidMoveNotification: 'moved',
}
const watching = new Map<number, NativeObject>()
function watch(w: any, ns: NativeObject): void {
  const center = objc.NSNotificationCenter.defaultCenter()
  const target = delegate({
    'notify:': ['v@', n => {
      const name = names[n.name()], s = stateOf(w)
      if (w.isDestroyed()) return
      if (!name) {
        place(w, ns)
        const now = ns.isZoomed() && !(ns.styleMask() & FULL)
        if (now !== s.maximized) w.emit((s.maximized = now) ? 'maximize' : 'unmaximize', event())
        return
      }
      if (name === 'leave-full-screen') place(w, ns)
      w.emit(name, event())
    }],
  })
  for (const n in names) center.addObserver_selector_name_object(target, 'notify:', n, ns)
  watching.set(w.id, target)
}
onMain('window:closed', (_d, id) => {
  const t = watching.get(id)
  watching.delete(id)
  if (t) objc.NSNotificationCenter.defaultCenter().removeObserver(t)
})

const buttons = (ns: NativeObject): NativeObject[] => [0, 1, 2].map(i => ns.standardWindowButton(i)).filter(Boolean)
/** Puts the close, minimize and zoom buttons where the app wants them. Cocoa moves them back on every resize. */
function place(w: any, ns: NativeObject): void {
  const at = stateOf(w).buttons, all = buttons(ns)
  if (!at || all.length < 3 || ns.styleMask() & FULL) return
  const box = all[0].superview().superview(), size = all[0].frame(), gap = all[1].frame().x - size.x, height = size.height + 2 * at.y
  box.setFrame({ x: 0, y: ns.frame().height - height, width: ns.frame().width, height })
  all.forEach((b, i) => b.setFrameOrigin({ x: at.x + i * gap, y: at.y }))
}

/** Cocoa ignores minSize and maxSize when the content has limits of its own, and pkg/ui sets them. */
function inner(ns: NativeObject, width: number, height: number) {
  const r = ns.contentRectForFrameRect({ x: 0, y: 0, width, height })
  return { width: Math.max(0, r.width), height: Math.max(0, r.height) }
}
const levels: Record<string, number> = { normal: 0, floating: 3, 'torn-off-menu': 3, 'modal-panel': 8, 'main-menu': 24, status: 25, 'pop-up-menu': 101, 'screen-saver': 1000 }
const mask = (ns: NativeObject, bit: number, on: boolean) => ns.setStyleMask(on ? ns.styleMask() | bit : ns.styleMask() & ~bit)
const collect = (ns: NativeObject, bit: number, on: boolean) => ns.setCollectionBehavior(on ? ns.collectionBehavior() | bit : ns.collectionBehavior() & ~bit)

export const frame: Record<string, any> = {
  getBounds(this: any): Rect { const ns = live(this); return ns ? round(flip(ns.frame())) : { ...stateOf(this).bounds } },
  setBounds(this: any, b: Partial<Rect>, animate = false): void {
    const s = stateOf(this), next = s.bounds = { ...this.getBounds(), ...b }
    if (!available) return run('window.setSize', { id: this.id, width: next.width, height: next.height })
    change(this, ns => ns.setFrame_display_animate(flip(next), true, animate))
  },
  getSize(this: any) { const { width, height } = this.getBounds(); return [width, height] },
  setSize(this: any, width: number, height: number, animate = false): void { this.setBounds({ width, height }, animate) },
  getPosition(this: any) { const { x, y } = this.getBounds(); return [x, y] },
  setPosition(this: any, x: number, y: number, animate = false): void { this.setBounds({ x, y }, animate) },
  getContentBounds(this: any): Rect { const ns = live(this); return ns ? round(flip(ns.contentRectForFrameRect(ns.frame()))) : { ...stateOf(this).bounds } },
  setContentBounds(this: any, b: Rect, animate = false): void { change(this, ns => ns.setFrame_display_animate(ns.frameRectForContentRect(flip({ ...this.getContentBounds(), ...b })), true, animate)) },
  getContentSize(this: any) { const { width, height } = this.getContentBounds(); return [width, height] },
  setContentSize(this: any, width: number, height: number, animate = false): void { this.setContentBounds({ width, height }, animate) },
  getNormalBounds(this: any): Rect { return this.getBounds() },
  center(this: any): void {
    change(this, ns => {
      const area = (ns.screen() ?? objc.NSScreen.mainScreen()).visibleFrame(), f = ns.frame()
      ns.setFrameOrigin({ x: Math.round(area.x + (area.width - f.width) / 2), y: Math.round(area.y + (area.height - f.height) / 2) })
    })
  },
  setMinimumSize(this: any, width: number, height: number): void { stateOf(this).min = [width, height]; change(this, ns => ns.setContentMinSize(inner(ns, width, height))) },
  getMinimumSize(this: any) { return [...stateOf(this).min ?? [0, 0]] },
  setMaximumSize(this: any, width: number, height: number): void {
    stateOf(this).max = [width, height]
    change(this, ns => ns.setContentMaxSize(inner(ns, width || 1e5, height || 1e5)))
  },
  getMaximumSize(this: any) { return [...stateOf(this).max ?? [0, 0]] },
  setAspectRatio(this: any, ratio: number, extra = { width: 0, height: 0 }): void {
    if (extra.width || extra.height) console.warn('setAspectRatio ignores extraSize')
    change(this, ns => ratio > 0 ? ns.setContentAspectRatio({ width: ratio, height: 1 }) : ns.setContentResizeIncrements({ width: 1, height: 1 }))
  },

  isMaximized(this: any): boolean { const ns = live(this); return !!ns && ns.isZoomed() && !(ns.styleMask() & FULL) },
  unmaximize(this: any): void { change(this, ns => { if (ns.isZoomed()) ns.zoom(null) }) },
  isMinimized(this: any): boolean { return live(this)?.isMiniaturized() ?? false },
  restore(this: any): void { change(this, ns => ns.isMiniaturized() ? ns.deminiaturize(null) : ns.isZoomed() && ns.zoom(null)) },
  isFullScreen(this: any): boolean { return !!((live(this)?.styleMask() ?? 0) & FULL) },
  isNormal(this: any): boolean { return !this.isMaximized() && !this.isMinimized() && !this.isFullScreen() },
  isModal: () => false,
  isTabletMode: () => false,
  blur(this: any): void { change(this, ns => { if (ns.isKeyWindow()) { ns.orderOut(null); ns.orderBack(null) } }) },
  moveTop(this: any): void { change(this, ns => { if (ns.isVisible()) ns.orderWindow_relativeTo(1, 0) }) },
  moveAbove(this: any, id: string): void {
    const n = Number(/^window:(\d+):/.exec(id)?.[1])
    if (!n) throw new Error('Invalid media source id')
    change(this, ns => { if (ns.isVisible()) ns.orderWindow_relativeTo(1, n) })
  },
  getMediaSourceId(this: any): string { return `window:${live(this)?.windowNumber() ?? 0}:0` },
  getNativeWindowHandle(this: any): Uint8Array {
    const ns = live(this)
    if (!ns) throw new Error('The window has no native handle yet')
    return new Uint8Array(new BigUint64Array([address(ns.contentView())]).buffer)
  },

  setAlwaysOnTop(this: any, on: boolean, level = 'floating', relative = 0): void {
    if (!Object.hasOwn(levels, level)) throw new Error(`Unknown window level: ${level}`)
    stateOf(this).top = !!on
    change(this, ns => {
      const was = ns.level() !== 0
      ns.setLevel(on ? levels[level] + relative : 0)
      if (was !== !!on) this.emit('always-on-top-changed', event(), !!on)
    })
  },
  isAlwaysOnTop(this: any): boolean { const ns = live(this); return ns ? ns.level() > 0 : stateOf(this).top ?? false },
  setOpacity(this: any, v: number): void { stateOf(this).opacity = Math.min(1, Math.max(0, v)); change(this, ns => ns.setAlphaValue(stateOf(this).opacity)) },
  getOpacity(this: any): number { return stateOf(this).opacity ?? 1 },
  setBackgroundColor(this: any, color: string): void {
    if (typeof color !== 'string') throw new TypeError('color must be a string')
    run('window.setBackground', { id: this.id, color: stateOf(this).background = windowColor(color) })
  },
  getBackgroundColor(this: any): string { return stateOf(this).background },
  invalidateShadow(this: any): void { change(this, ns => ns.invalidateShadow()) },
  setIgnoreMouseEvents(this: any, on: boolean, _o?: object): void { change(this, ns => ns.setIgnoresMouseEvents(!!on)) },
  setContentProtection(this: any, on: boolean): void { stateOf(this).secret = !!on; change(this, ns => ns.setSharingType(on ? 0 : 1)) },
  isContentProtected(this: any): boolean { return stateOf(this).secret ?? false },
  setVisibleOnAllWorkspaces(this: any, on: boolean, o: { visibleOnFullScreen?: boolean } = {}): void {
    stateOf(this).everywhere = !!on
    change(this, ns => { collect(ns, 1, on); collect(ns, 1 << 8, !!on && !!o.visibleOnFullScreen) })
  },
  isVisibleOnAllWorkspaces(this: any): boolean { return stateOf(this).everywhere ?? false },
  setWindowButtonVisibility(this: any, on: boolean): void { change(this, ns => { for (const b of buttons(ns)) b.setHidden(!on) }) },
  setWindowButtonPosition(this: any, at: { x: number; y: number } | null): void { stateOf(this).buttons = at ?? undefined; change(this, ns => place(this, ns)) },
  getWindowButtonPosition(this: any) { return stateOf(this).buttons ?? null },
  setRepresentedFilename(this: any, path: string): void { stateOf(this).file = path; change(this, ns => ns.setRepresentedFilename(path)) },
  getRepresentedFilename(this: any): string { return stateOf(this).file ?? '' },
  flashFrame(this: any, on: boolean): void {
    const s = stateOf(this)
    if (on) s.flash ??= nsApp().requestUserAttention(10)
    else if (s.flash !== undefined) { nsApp().cancelUserAttentionRequest(s.flash); s.flash = undefined }
  },
  /** On macOS the bar is on the Dock icon. */
  setProgressBar(this: any, v: number): void {
    live(this)
    const tile = nsApp().dockTile()
    if (v < 0) { tile.setContentView(null); return tile.display() }
    const size = tile.size(), view = objc.NSImageView.imageViewWithImage(nsApp().applicationIconImage())
    const bar = objc.NSProgressIndicator.alloc().initWithFrame({ x: 0, y: 0, width: size.width, height: 15 })
    bar.setStyle(0)
    bar.setIndeterminate(v > 1)
    bar.setMinValue(0)
    bar.setMaxValue(1)
    bar.setDoubleValue(Math.min(1, v))
    view.addSubview(bar)
    tile.setContentView(view)
    tile.display()
  },
  setParentWindow(this: any, parent: any): void {
    live(this)
    const s = stateOf(this)
    if (s.parent && !s.parent.isDestroyed()) {
      stateOf(s.parent).children.delete(this)
      const p = nsWindow(s.parent.id), c = nsWindow(this.id)
      if (p && c) p.removeChildWindow(c)
    }
    s.parent = parent ?? undefined
    if (parent) { stateOf(parent).children.add(this); attach(this) }
  },
  getParentWindow(this: any) { live(this); const p = stateOf(this).parent; return p && !p.isDestroyed() ? p : null },
  getChildWindows(this: any) { live(this); return [...stateOf(this).children].filter(c => !c.isDestroyed()) },
  mergeAllWindows(this: any): void { change(this, ns => ns.mergeAllWindows(null)) },
  selectNextTab(this: any): void { change(this, ns => ns.selectNextTab(null)) },
  selectPreviousTab(this: any): void { change(this, ns => ns.selectPreviousTab(null)) },
  moveTabToNewWindow(this: any): void { change(this, ns => ns.moveTabToNewWindow(null)) },
  toggleTabBar(this: any): void { change(this, ns => ns.toggleTabBar(null)) },
  showAllTabs(this: any): void { change(this, ns => ns.toggleTabOverview(null)) },
  addTabbedWindow(this: any, other: any): void {
    if (other === this) throw new Error('AddTabbedWindow cannot be called by a window on itself.')
    change(this, ns => withWindow(other.id, o => ns.addTabbedWindow_ordered(o, 1)))
  },
}
/** Cocoa shows a child as soon as it is attached, so only a visible window is. */
function attach(w: any): void {
  const p = stateOf(w).parent
  if (!available || !p || p.isDestroyed() || !w.isVisible()) return
  const parent = nsWindow(p.id), child = nsWindow(w.id)
  if (parent && child?.isVisible() && !child.parentWindow()) parent.addChildWindow_ordered(child, 1)
}
export const shown = attach

/** set, is, property, value before it is set, read, write */
type Flag = [string, string, string, boolean, (ns: NativeObject) => boolean, (ns: NativeObject, on: boolean) => void]
const flags: Flag[] = [
  ['setResizable', 'isResizable', 'resizable', true, ns => !!(ns.styleMask() & 8), (ns, on) => mask(ns, 8, on)],
  ['setMovable', 'isMovable', 'movable', true, ns => ns.isMovable(), (ns, on) => ns.setMovable(on)],
  ['setMinimizable', 'isMinimizable', 'minimizable', true, ns => !!(ns.styleMask() & 4), (ns, on) => mask(ns, 4, on)],
  ['setClosable', 'isClosable', 'closable', true, ns => !!(ns.styleMask() & 2), (ns, on) => mask(ns, 2, on)],
  ['setMaximizable', 'isMaximizable', 'maximizable', true, ns => ns.standardWindowButton(2)?.isEnabled() ?? false, (ns, on) => ns.standardWindowButton(2)?.setEnabled(on)],
  ['setFullScreenable', 'isFullScreenable', 'fullScreenable', true, ns => !!(ns.collectionBehavior() & 1 << 7), (ns, on) => { collect(ns, 1 << 7, on); collect(ns, 1 << 9, !on) }],
  ['setHasShadow', 'hasShadow', 'shadow', true, ns => ns.hasShadow(), (ns, on) => ns.setHasShadow(on)],
  ['setDocumentEdited', 'isDocumentEdited', 'documentEdited', false, ns => ns.isDocumentEdited(), (ns, on) => ns.setDocumentEdited(on)],
  ['setHiddenInMissionControl', 'isHiddenInMissionControl', '', false, ns => !!(ns.collectionBehavior() & 1 << 3), (ns, on) => collect(ns, 1 << 3, on)],
  ['', '', 'excludedFromShownWindowsMenu', false, ns => ns.isExcludedFromWindowsMenu(), (ns, on) => ns.setExcludedFromWindowsMenu(on)],
]
export const accessors: PropertyDescriptorMap = {
  title: { get(this: any) { return this.getTitle() }, set(this: any, v) { this.setTitle(v) } },
  fullScreen: { get(this: any) { return this.isFullScreen() }, set(this: any, v) { this.setFullScreen(v) } },
  representedFilename: { get(this: any) { return this.getRepresentedFilename() }, set(this: any, v) { this.setRepresentedFilename(v) } },
  visibleOnAllWorkspaces: { get(this: any) { return this.isVisibleOnAllWorkspaces() }, set(this: any, v) { this.setVisibleOnAllWorkspaces(v) } },
  tabbingIdentifier: { get(this: any) { return live(this)?.tabbingIdentifier() } },
}
for (const [set, is, name, first, read, write] of flags) {
  const setter = function (this: any, on: boolean) { stateOf(this)[name || is] = !!on; change(this, ns => write(ns, !!on)) }
  const getter = function (this: any) { const ns = live(this); return ns ? read(ns) : stateOf(this)[name || is] ?? first }
  if (set) { frame[set] = setter; frame[is] = getter }
  if (name) accessors[name] = { get: getter, set: setter }
}
for (const k in accessors) accessors[k].configurable = true
