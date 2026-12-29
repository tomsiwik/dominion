import { delegate, objc, type NativeObject } from '@dominion/native'
import { event } from '../event.ts'
import { app } from './app.ts'
import { ALT, CMD, CTRL, parse, SHIFT } from './accelerator.ts'
import { type NativeImage, toImage } from './image.ts'
import { keys, nsApp, nsWindow } from './native.ts'
import { main } from './stubs.ts'
import { BrowserWindow } from './window.ts'

type Options = Electron.MenuItemConstructorOptions
interface Role {
  label: string | (() => string)
  accelerator?: string
  /** Sent to whatever has the focus. Cocoa enables the item if something answers it. */
  sel?: string
  click?: (w?: BrowserWindow) => void
  submenu?: () => Options[]
  /** Needs Chromium */
  missing?: true
}
const named = (s: string) => () => `${s} ${app.name}`
const separator: Options = { type: 'separator' }
const roles: Record<string, Role> = {
  undo: { label: 'Undo', accelerator: 'CmdOrCtrl+Z', sel: 'undo:' },
  redo: { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', sel: 'redo:' },
  cut: { label: 'Cut', accelerator: 'CmdOrCtrl+X', sel: 'cut:' },
  copy: { label: 'Copy', accelerator: 'CmdOrCtrl+C', sel: 'copy:' },
  paste: { label: 'Paste', accelerator: 'CmdOrCtrl+V', sel: 'paste:' },
  pasteandmatchstyle: { label: 'Paste and Match Style', accelerator: 'Cmd+Option+Shift+V', sel: 'pasteAsPlainText:' },
  delete: { label: 'Delete', sel: 'delete:' },
  selectall: { label: 'Select All', accelerator: 'CmdOrCtrl+A', sel: 'selectAll:' },
  about: { label: named('About'), click: () => app.showAboutPanel() },
  close: { label: 'Close Window', accelerator: 'CmdOrCtrl+W', click: w => w?.close() },
  quit: { label: named('Quit'), accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
  minimize: { label: 'Minimize', accelerator: 'CmdOrCtrl+M', sel: 'performMiniaturize:' },
  zoom: { label: 'Zoom', sel: 'performZoom:' },
  front: { label: 'Bring All to Front', sel: 'arrangeInFront:' },
  hide: { label: named('Hide'), accelerator: 'Command+H', sel: 'hide:' },
  hideothers: { label: 'Hide Others', accelerator: 'Command+Alt+H', sel: 'hideOtherApplications:' },
  unhide: { label: 'Show All', sel: 'unhideAllApplications:' },
  togglefullscreen: { label: 'Toggle Full Screen', accelerator: 'Control+Command+F', sel: 'toggleFullScreen:' },
  reload: { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: w => w?.webContents.reload() },
  forcereload: { label: 'Force Reload', accelerator: 'Shift+CmdOrCtrl+R', click: w => w?.webContents.reload() },
  toggledevtools: { label: 'Toggle Developer Tools', accelerator: 'Alt+Command+I', missing: true },
  resetzoom: { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: w => w?.webContents.setZoomLevel(0) },
  zoomin: { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: w => { if (w) w.webContents.zoomLevel += 0.5 } },
  zoomout: { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: w => { if (w) w.webContents.zoomLevel -= 0.5 } },
  togglespellchecker: { label: 'Check Spelling While Typing', missing: true },
  showsubstitutions: { label: 'Show Substitutions', sel: 'orderFrontSubstitutionsPanel:' },
  togglesmartquotes: { label: 'Smart Quotes', sel: 'toggleAutomaticQuoteSubstitution:' },
  togglesmartdashes: { label: 'Smart Dashes', sel: 'toggleAutomaticDashSubstitution:' },
  toggletextreplacement: { label: 'Text Replacement', sel: 'toggleAutomaticTextReplacement:' },
  startspeaking: { label: 'Start Speaking', sel: 'startSpeaking:' },
  stopspeaking: { label: 'Stop Speaking', sel: 'stopSpeaking:' },
  toggletabbar: { label: 'Toggle Tab Bar', sel: 'toggleTabBar:' },
  selectnexttab: { label: 'Select Next Tab', sel: 'selectNextTab:' },
  selectprevioustab: { label: 'Select Previous Tab', sel: 'selectPreviousTab:' },
  showalltabs: { label: 'Show All Tabs', sel: 'toggleTabOverview:' },
  mergeallwindows: { label: 'Merge All Windows', sel: 'mergeAllWindows:' },
  movetabtonewwindow: { label: 'Move Tab to New Window', sel: 'moveTabToNewWindow:' },
  clearrecentdocuments: { label: 'Clear Menu', sel: 'clearRecentDocuments:' },
  recentdocuments: { label: 'Open Recent', submenu: () => [{ role: 'clearRecentDocuments' }] },
  services: { label: 'Services', submenu: () => [] },
  window: { label: 'Window' },
  help: { label: 'Help' },
  sharemenu: { label: 'Share', missing: true, submenu: () => [] },
  appmenu: {
    label: () => app.name,
    submenu: () => [{ role: 'about' }, separator, { role: 'services' }, separator, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, separator, { role: 'quit' }],
  },
  filemenu: { label: 'File', submenu: () => [{ role: 'close' }] },
  editmenu: {
    label: 'Edit',
    submenu: () => [{ role: 'undo' }, { role: 'redo' }, separator, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }, separator,
      { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }],
  },
  viewmenu: { label: 'View', submenu: () => [{ role: 'reload' }, { role: 'forceReload' }, separator, { role: 'togglefullscreen' }] },
  windowmenu: { label: 'Window', submenu: () => [{ role: 'minimize' }, { role: 'zoom' }, separator, { role: 'front' }] },
}

let lastCommand = 0
const byCommand = new Map<number, WeakRef<MenuItem>>()
const gone = new FinalizationRegistry<number>(id => byCommand.delete(id))
const itemOf = (ns: NativeObject) => byCommand.get(ns.tag())?.deref()
let target: NativeObject | undefined
/** Every item that does not go to the focused view reports here. */
const clicks = () => target ??= delegate({
  'dominionClick:': ['v@', ns => itemOf(ns)?.click(keys(), BrowserWindow.getFocusedWindow() ?? undefined)],
  'validateMenuItem:': ['B@', ns => itemOf(ns)?.enabled ?? false],
})

/** Properties of an item that reach the native one as soon as they change */
type Live = 'label' | 'sublabel' | 'toolTip' | 'enabled' | 'visible' | 'checked' | 'icon' | 'accessibilityLabel' | 'badge'

export class MenuItem extends main.klass('MenuItem') {
  type: string
  role?: string
  submenu?: Menu
  id: string
  accelerator: string | null
  registerAccelerator: boolean
  acceleratorWorksWhenHidden: boolean
  commandId = ++lastCommand
  menu: Menu | undefined
  click: (e?: any, w?: BrowserWindow, focused?: unknown) => void
  label!: string
  enabled!: boolean
  visible!: boolean
  checked!: boolean
  icon!: NativeImage | string | undefined
  #live: Record<string, any>
  #ns?: NativeObject

  constructor(o: Options) {
    super()
    const role = o.role?.toLowerCase(), r = role ? roles[role] : undefined
    if (role && !r) throw new Error(`Unknown menu role: ${o.role}`)
    const submenu = o.submenu ?? r?.submenu?.()
    this.type = o.type ?? (submenu ? 'submenu' : 'normal')
    if (!['normal', 'separator', 'submenu', 'checkbox', 'radio', 'header', 'palette'].includes(this.type)) throw new Error(`Unknown menu item type: ${this.type}`)
    if (submenu) this.submenu = submenu instanceof Menu ? submenu : Menu.buildFromTemplate(submenu as Options[])
    if (this.type === 'submenu' && !this.submenu) throw new Error('Invalid submenu')
    if (o.icon) toImage(o.icon)
    this.role = role
    this.id = o.id ?? ''
    this.accelerator = o.accelerator ?? r?.accelerator ?? null
    this.registerAccelerator = o.registerAccelerator ?? true
    this.acceleratorWorksWhenHidden = o.acceleratorWorksWhenHidden ?? true
    this.#live = {
      label: o.label ?? (typeof r?.label === 'function' ? r.label() : r?.label) ?? '', sublabel: o.sublabel ?? '', toolTip: o.toolTip ?? '', accessibilityLabel: o.accessibilityLabel ?? '',
      enabled: o.enabled ?? !r?.missing, visible: o.visible ?? true, checked: o.checked ?? false, icon: o.icon, badge: o.badge,
    }
    for (const k of Object.keys(this.#live) as Live[]) Object.defineProperty(this, k, {
      enumerable: true, get: () => this.#live[k],
      set: v => {
        if (k === 'checked' && this.type === 'radio') { if (v) this.menu?.radio(this); return }
        this.#live[k] = v
        this.#sync(k)
      },
    })
    const own = o.click
    this.click = (e = {}, w) => {
      if (this.type === 'checkbox') this.checked = !this.checked
      if (this.type === 'radio') this.checked = true
      if (own) own(this as any, w as any, e)
      else if (r?.click) r.click(w)
      // Only here when an app calls click() itself. Cocoa sends these to the focused view without it.
      else if (r?.sel) nsApp().sendAction_to_from(r.sel, null, this.#ns ?? null)
    }
    this.#own = !!own
    byCommand.set(this.commandId, new WeakRef(this))
    gone.register(this, this.commandId)
  }
  #own: boolean
  /** Called by the menu's radio(). */
  setChecked(on: boolean): void { this.#live.checked = on; this.#sync('checked') }

  #sync(k: Live): void {
    const ns = this.#ns, v = this.#live[k]
    if (!ns) return
    switch (k) {
      case 'label': ns.setTitle(v); this.submenu?.native().setTitle(v); break
      case 'sublabel': if (ns.respondsToSelector('setSubtitle:')) ns.setSubtitle(v || null); break
      case 'toolTip': ns.setToolTip(v || null); break
      case 'accessibilityLabel': ns.setAccessibilityLabel(v || null); break
      case 'visible': ns.setHidden(!v); break
      case 'checked': ns.setState(v ? 1 : 0); break
      case 'icon': ns.setImage(v ? toImage(v).ns : null); break
      case 'enabled': this.#aim(); break
      case 'badge': {
        if (!ns.respondsToSelector('setBadge:')) break
        const B = objc.NSMenuItemBadge
        ns.setBadge(!v ? null : v.type === 'alerts' ? B.alertsWithCount(v.count) : v.type === 'updates' ? B.updatesWithCount(v.count) : v.type === 'new-items' ? B.newItemsWithCount(v.count) : B.alloc().initWithString(v.content ?? String(v.count ?? '')))
      }
    }
  }
  /** Decides who gets the click. */
  #aim(): void {
    const ns = this.#ns!, sel = this.role ? roles[this.role].sel : undefined
    if (this.submenu) { ns.setAction(null); ns.setTarget(null); ns.setEnabled(this.enabled); return }
    const direct = sel && !this.#own && this.enabled
    ns.setAction(direct ? sel : 'dominionClick:')
    ns.setTarget(direct ? null : clicks())
  }
  /** The NSMenuItem, made when the menu is first shown. */
  native(): NativeObject {
    if (this.#ns) return this.#ns
    const I = objc.NSMenuItem
    if (this.type === 'separator') return (this.#ns = I.separatorItem())
    if (this.type === 'header' && objc.NSMenuItem.respondsToSelector('sectionHeaderWithTitle:')) return (this.#ns = I.sectionHeaderWithTitle(this.label))
    const ns = this.#ns = I.alloc().initWithTitle_action_keyEquivalent(this.label, null, '')
    ns.setTag(this.commandId)
    this.#aim()
    const key = this.accelerator && this.registerAccelerator ? parse(this.accelerator) : undefined
    if (key) {
      ns.setKeyEquivalent(key.char)
      ns.setKeyEquivalentModifierMask(key.mods & (SHIFT | CTRL | ALT | CMD))
      ns.setAllowsKeyEquivalentWhenHidden(this.acceleratorWorksWhenHidden)
    }
    if (this.submenu) {
      const sub = this.submenu.native()
      sub.setTitle(this.label)
      ns.setSubmenu(sub)
      const app = nsApp()
      if (this.role === 'window' || this.role === 'windowmenu') app.setWindowsMenu(sub)
      if (this.role === 'help') app.setHelpMenu(sub)
      if (this.role === 'services') app.setServicesMenu(sub)
    }
    for (const k of ['sublabel', 'toolTip', 'accessibilityLabel', 'visible', 'checked', 'icon', 'badge'] as Live[]) if (this.#live[k] !== (k === 'visible') && this.#live[k]) this.#sync(k)
    if (!this.visible) this.#sync('visible')
    return ns
  }
}
main.fill(MenuItem.prototype, 'MenuItem')

let applicationMenu: Menu | null = null
/** NSMenu keeps its delegate weakly. */
const kept = new WeakMap<NativeObject, NativeObject>()

export class Menu extends main.klass('Menu') {
  items: MenuItem[] = []
  #ns?: NativeObject
  #closed?: () => void

  static buildFromTemplate(template: (Options | MenuItem)[]): Menu {
    if (!Array.isArray(template)) throw new TypeError('Invalid template for Menu: Menu template must be an array')
    for (const t of template) if (t === null || typeof t !== 'object' || !('label' in t || 'role' in t || (t as Options).type === 'separator')) throw new TypeError('Invalid template for MenuItem: must have at least one of label, role or type')
    const menu = new Menu()
    for (const t of tidy(arrange(template as Options[]))) menu.append(t instanceof MenuItem ? t : new MenuItem(t))
    return menu
  }
  static setApplicationMenu(menu: Menu | null): void {
    if (menu && !(menu instanceof Menu)) throw new TypeError('Invalid menu')
    applicationMenu = menu
    // Without a menu the bar still shows the app's name.
    const shown = menu ?? Menu.buildFromTemplate([{ label: app.name, submenu: [] }])
    nsApp().setMainMenu(shown.native())
    bar = shown
  }
  static getApplicationMenu(): Menu | null { return applicationMenu }
  static sendActionToFirstResponder(action: string): void { nsApp().sendAction_to_from(action, null, null) }

  append(item: MenuItem): void { this.insert(this.items.length, item) }
  insert(at: number, item: MenuItem): void {
    if (!(item instanceof MenuItem)) throw new TypeError('Invalid item')
    if (at < 0) throw new RangeError(`Position ${at} cannot be less than 0`)
    if (at > this.items.length) throw new RangeError(`Position ${at} cannot be greater than the total MenuItem count`)
    this.items.splice(at, 0, item)
    item.menu = this
    if (item.type === 'radio') {
      const group = this.#group(item), on = group.filter(i => i.checked)
      if (on.length !== 1) this.radio(on.length ? item : group[0])
    }
    this.#ns?.insertItem_atIndex(item.native(), at)
  }
  /** Radio items next to each other form a group, of which one is checked. */
  #group(item: MenuItem): MenuItem[] {
    let a = this.items.indexOf(item), b = a
    while (this.items[a - 1]?.type === 'radio') a--
    while (this.items[b + 1]?.type === 'radio') b++
    return this.items.slice(a, b + 1)
  }
  radio(item: MenuItem): void { for (const i of this.#group(item)) i.setChecked(i === item) }
  getMenuItemById(id: string): MenuItem | null {
    for (const i of this.items) { const found = i.id === id ? i : i.submenu?.getMenuItemById(id); if (found) return found }
    return null
  }

  /** The NSMenu, made when it is first needed. */
  native(): NativeObject {
    if (this.#ns) return this.#ns
    const ns = this.#ns = objc.NSMenu.alloc().initWithTitle('')
    const self = delegate({
      'menuWillOpen:': ['v@', () => this.emit('menu-will-show', event())],
      'menuDidClose:': ['v@', () => { this.emit('menu-will-close', event()); this.#closed?.() }],
    }, ['NSMenuDelegate'])
    kept.set(this as any, self)
    ns.setDelegate(self)
    for (const i of this.items) ns.addItem(i.native())
    return ns
  }
  popup(o: Electron.PopupOptions = {}): void {
    const w = (o.window as unknown as BrowserWindow | undefined) ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    if (!w) throw new Error('Cannot open Menu without a BrowserWindow present')
    const ns = this.native(), first = o.positioningItem !== undefined ? this.items[o.positioningItem]?.native() ?? null : null
    this.#closed = () => { this.#closed = undefined; o.callback?.() }
    // Cocoa returns only when the menu is closed, but popup() returns at once.
    setTimeout(() => {
      const view = nsWindow(w.id)?.contentView()
      if (!view) return this.#closed?.()
      const at = o.x !== undefined && o.y !== undefined ? { x: o.x, y: view.isFlipped() ? o.y : view.bounds().height - o.y } : null
      if (at) ns.popUpMenuPositioningItem_atLocation_inView(first, at, view)
      else ns.popUpMenuPositioningItem_atLocation_inView(first, objc.NSEvent.mouseLocation(), null)
    }, 0)
  }
  closePopup(): void { this.#ns?.cancelTracking() }
}
main.fill(Menu.prototype, 'Menu')
main.fill(Menu, 'Menu#', 'Menu')
/** Keeps the shown menu bar alive. */
let bar: Menu | undefined

/** Moves items to where `before`, `after` and the group options put them. */
function arrange(template: Options[]): Options[] {
  const at = (list: Options[], ids?: string[]) => { for (const id of ids ?? []) { const i = list.findIndex(t => t.id === id); if (i >= 0) return i } return -1 }
  const placed = template.filter(t => !(t.before || t.after || t.beforeGroupContaining || t.afterGroupContaining))
  for (const t of template) {
    if (placed.includes(t)) continue
    const before = at(placed, t.before), after = at(placed, t.after), group = at(placed, t.beforeGroupContaining ?? t.afterGroupContaining)
    let i = before >= 0 ? before : after >= 0 ? after + 1 : placed.length
    if (before < 0 && after < 0 && group >= 0) {
      i = group
      if (t.beforeGroupContaining) while (i > 0 && placed[i - 1].type !== 'separator') i--
      else while (i < placed.length && placed[i].type !== 'separator') i++
    }
    placed.splice(i, 0, t)
  }
  return placed
}
/** Drops separators next to each other and at the ends, as Electron does. */
function tidy(template: Options[]): Options[] {
  const separator = (t: Options) => t.type === 'separator' && t.visible !== false
  return template.filter((t, i) => !separator(t) || i === 0 || template[i - 1].type !== 'separator').filter((t, i, all) => !separator(t) || (i !== 0 && i !== all.length - 1))
}
