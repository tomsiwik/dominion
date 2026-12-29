import { cfn, objc } from '@dominion/native'
import { app, BrowserWindow, Menu, MenuItem, nativeImage } from '../../src/main.ts'
import { keyCode, parse, SHIFT } from '../../src/main/accelerator.ts'
import { nsApp } from '../../src/main/native.ts'
import { checks, eq, fails, soon } from './lib.ts'

const M = Menu as any, I = MenuItem as any
/** What the user sees: titles of the native menu */
const titles = (ns: any): any[] => [...ns.itemArray()].map(i => i.isSeparatorItem() ? '-' : i.title())
/** A press of a key as this keyboard would send it, given to the menu bar directly. The system never sees it. */
function press(accelerator: string): boolean {
  const a = parse(accelerator)!, k = keyCode(a)!
  const e = cfn('CGEventCreateKeyboardEvent', '+@^vSB')(null, k.code, true)
  cfn('CGEventSetFlags', 'v@Q')(e, a.mods | (k.shift ? SHIFT : 0))
  return nsApp().mainMenu().performKeyEquivalent(objc.NSEvent.eventWithCGEvent(e))
}
const CMD = 1 << 20

app.on('window-all-closed', () => {})
app.whenReady().then(() => checks({
  'a template becomes the menu bar'() {
    const m = M.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { label: 'Tools', submenu: [{ label: 'One' }, { type: 'separator' }, { type: 'separator' }, { label: 'Two', visible: false }, { type: 'separator' }] }, { role: 'windowMenu' }, { role: 'help', submenu: [] }])
    eq(M.getApplicationMenu(), null)
    M.setApplicationMenu(m)
    eq(M.getApplicationMenu() === m, true)
    const bar = nsApp().mainMenu()
    eq(titles(bar), ['Dominion Test', 'Edit', 'Tools', 'Window', 'Help'])
    eq(titles(bar.itemAtIndex(0).submenu()), ['About Dominion Test', '-', 'Services', '-', 'Hide Dominion Test', 'Hide Others', 'Show All', '-', 'Quit Dominion Test'])
    eq(titles(bar.itemAtIndex(2).submenu()), ['One', '-', 'Two'])
    eq([nsApp().windowsMenu().title(), nsApp().helpMenu().title()], ['Window', 'Help'])
    const copy = bar.itemAtIndex(1).submenu().itemWithTitle('Copy')
    eq([copy.action(), copy.target(), copy.keyEquivalent(), copy.keyEquivalentModifierMask()], ['copy:', null, 'c', CMD])
  },
  'an accelerator calls click with the item and event'() {
    const got: any[] = []
    M.setApplicationMenu(M.buildFromTemplate([{ label: 'A', submenu: [
      { id: 'k', label: 'Go', accelerator: 'CmdOrCtrl+Shift+K', click: (i: any, w: any, e: any) => got.push([i.id, w === undefined, typeof e.shiftKey]) },
      { label: 'Off', accelerator: 'Cmd+J', enabled: false, click: () => got.push('off') }, { label: 'Hidden key', accelerator: 'Cmd+L', registerAccelerator: false, click: () => got.push('l') },
      { label: 'Plus', accelerator: 'Cmd+Plus', click: () => got.push('plus') }, { label: 'F5', accelerator: 'F5', click: () => got.push('f5') },
    ] }]))
    eq(press('Cmd+Shift+K'), true)
    press('Cmd+K'); press('Cmd+J'); press('Cmd+L'); press('Cmd+Plus'); press('F5')
    eq(got, [['k', true, 'boolean'], 'plus', 'f5'])
  },
  'changes reach the native item'() {
    const m = new M(), i = new I({ label: 'x', sublabel: 's', toolTip: 't', accessibilityLabel: 'a', badge: { type: 'alerts', count: 3 }, icon: nativeImage.createFromNamedImage('NSActionTemplate') })
    m.append(i)
    const ns = m.native().itemAtIndex(0)
    eq([ns.subtitle(), ns.toolTip(), ns.accessibilityLabel(), !!ns.image(), ns.badge().stringValue().includes('3')], ['s', 't', 'a', true, true])
    i.label = 'y'; i.visible = false; i.enabled = false; i.icon = undefined
    m.native().update()
    eq([ns.title(), ns.isHidden(), ns.isEnabled(), ns.image()], ['y', true, false, null])
    i.enabled = true; m.native().update()
    eq([ns.isEnabled(), i.menu === m, i.commandId > 0], [true, true, true])
    m.insert(0, new I({ label: 'first' }))
    eq([titles(m.native()), m.items.length], [['first', 'y'], 2])
    fails(() => m.insert(9, i), /greater than/)
    fails(() => m.append({}), /Invalid item/)
  },
  'checkboxes and radio groups'() {
    const m = M.buildFromTemplate([{ label: 'c', type: 'checkbox' }, { label: 'r1', type: 'radio' }, { label: 'r2', type: 'radio' }, { type: 'separator' }, { label: 'q1', type: 'radio' }, { label: 'q2', type: 'radio', checked: true }])
    const state = () => [...m.native().itemArray()].map((i: any) => i.state())
    eq(state(), [0, 1, 0, 0, 0, 1])
    m.native().performActionForItemAtIndex(0); m.native().performActionForItemAtIndex(2)
    eq([state(), m.items.map((i: any) => i.checked)], [[1, 0, 1, 0, 0, 1], [true, false, true, false, false, true]])
  },
  'roles'() {
    const i = new I({ role: 'pasteAndMatchStyle' })
    eq([i.role, i.label, i.type, new I({ role: 'toggleDevTools' }).enabled], ['pasteandmatchstyle', 'Paste and Match Style', 'normal', false])
    fails(() => new I({ role: 'nope' }), /Unknown menu role/)
    let own = 0
    const q = M.buildFromTemplate([{ role: 'copy', click: () => own++ }])
    q.native().performActionForItemAtIndex(0)
    eq(own, 1)
    M.sendActionToFirstResponder('dominionNothing:')
  },
  'ids and placement'() {
    const m = M.buildFromTemplate([{ id: 'c', label: 'c' }, { id: 'a', label: 'a', before: ['c'] }, { id: 'b', label: 'b', after: ['a'] }, { label: 's', submenu: [{ id: 'deep', label: 'd' }] }])
    eq([titles(m.native()), m.getMenuItemById('deep').label, m.getMenuItemById('no')], [['a', 'b', 'c', 's'], 'd', null])
    fails(() => M.buildFromTemplate({}), /must be an array/)
    fails(() => M.buildFromTemplate([{}]), /must have at least one/)
  },
  'popup needs a window, opens and closes'() {
    const m = M.buildFromTemplate([{ label: 'x' }]), log: string[] = []
    fails(() => m.popup(), /without a BrowserWindow/)
    m.on('menu-will-show', () => { log.push('show'); m.closePopup() }).on('menu-will-close', () => log.push('close'))
    m.native().delegate().menuWillOpen(m.native()); m.native().delegate().menuDidClose(m.native())
    eq(log, ['show', 'close'])
    M.setApplicationMenu(null)
    eq([M.getApplicationMenu(), titles(nsApp().mainMenu())], [null, ['Dominion Test']])
  },
  async 'reload runs the page again'() {
    const w = new (BrowserWindow as any)({ show: false }); let loads = 0
    w.webContents.on('did-finish-load', () => loads++)
    await w.loadFile('index.html')
    w.webContents.reload()
    await soon(() => loads === 2, 'a second load')
    w.destroy()
  },
}))
