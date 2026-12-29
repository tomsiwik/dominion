import { app, BrowserWindow } from '../../src/main.ts'
import { nsWindow } from '../../src/main/native.ts'
import { checks, eq, fails, soon, wait } from './lib.ts'

const W = BrowserWindow as any
app.on('window-all-closed', () => {})
const open = async (o: object = {}) => {
  const w = new W({ show: false, width: 500, height: 400, x: 120, y: 90, ...o })
  await soon(() => nsWindow(w.id), 'a native window')
  await wait(50)
  return w
}
app.whenReady().then(() => checks({
  async 'bounds'() {
    const w = await open()
    eq(w.getBounds(), { x: 120, y: 90, width: 500, height: 400 }, 'bounds')
    const bar = 400 - w.getContentSize()[1]
    eq([w.getContentSize()[0], bar > 15 && bar < 60], [500, true], `title bar of ${bar}`)
    w.setBounds({ x: 140, width: 620 })
    eq(w.getBounds(), { x: 140, y: 90, width: 620, height: 400 })
    w.setSize(510, 410); w.setPosition(130, 95)
    eq([w.getSize(), w.getPosition()], [[510, 410], [130, 95]])
    w.setContentSize(300, 200)
    eq([w.getContentSize(), w.getSize()], [[300, 200], [300, 200 + bar]])
    w.setContentBounds({ x: 150, y: 200, width: 320, height: 220 })
    eq(w.getContentBounds(), { x: 150, y: 200, width: 320, height: 220 })
    w.center()
    const s = nsWindow(w.id)!.screen() ?? undefined, [x] = w.getPosition()
    if (s) { const a = s.visibleFrame(); eq(Math.abs(x - (a.x + (a.width - 320) / 2)) <= 1, true, `x ${x}`) }
    w.destroy()
  },
  async 'limits'() {
    const w = await open({ minWidth: 200, minHeight: 150, maxWidth: 900, maxHeight: 700 }), ns = nsWindow(w.id)!
    eq([w.getMinimumSize(), w.getMaximumSize()], [[200, 150], [900, 700]])
    const frame = (s: any) => { const r = ns.frameRectForContentRect({ x: 0, y: 0, ...s }); return [r.width, r.height] }
    eq([frame(ns.contentMinSize()), frame(ns.contentMaxSize())], [[200, 150], [900, 700]], 'native limits')
    w.setMinimumSize(250, 260); w.setMaximumSize(0, 0)
    eq([w.getMinimumSize(), frame(ns.contentMinSize()), ns.contentMaxSize().width > 9e4], [[250, 260], [250, 260], true])
    w.setAspectRatio(2)
    eq(ns.contentAspectRatio(), { width: 2, height: 1 })
    w.setAspectRatio(0)
    w.destroy()
  },
  async 'flags and their options'() {
    const w = await open({ resizable: false, minimizable: false, hasShadow: false, opacity: 0.5, movable: false }), ns = nsWindow(w.id)!
    eq([w.isResizable(), w.isMinimizable(), w.hasShadow(), w.isMovable(), w.getOpacity(), ns.alphaValue()], [false, false, false, false, 0.5, 0.5])
    for (const [set, is] of [['setResizable', 'isResizable'], ['setMovable', 'isMovable'], ['setMinimizable', 'isMinimizable'], ['setClosable', 'isClosable'], ['setMaximizable', 'isMaximizable'], ['setFullScreenable', 'isFullScreenable'],
      ['setHasShadow', 'hasShadow'], ['setDocumentEdited', 'isDocumentEdited'], ['setHiddenInMissionControl', 'isHiddenInMissionControl'], ['setVisibleOnAllWorkspaces', 'isVisibleOnAllWorkspaces'], ['setContentProtection', 'isContentProtected'], ['setAlwaysOnTop', 'isAlwaysOnTop']])
      for (const on of [true, false, true]) { w[set](on); eq(w[is](), on, is) }
    for (const p of ['resizable', 'movable', 'minimizable', 'closable', 'maximizable', 'fullScreenable', 'shadow', 'documentEdited', 'excludedFromShownWindowsMenu', 'visibleOnAllWorkspaces']) { w[p] = false; eq(w[p], false, p); w[p] = true; eq(w[p], true, p) }
    eq([ns.sharingType(), ns.level()], [0, 3])
    w.destroy()
  },
  async 'level, title bar and the rest'() {
    const w = await open({ titleBarStyle: 'hiddenInset', tabbingIdentifier: 'tabs' }), ns = nsWindow(w.id)!, seen: boolean[] = []
    eq([ns.titleVisibility(), ns.titlebarAppearsTransparent(), w.getContentSize(), w.getSize(), w.tabbingIdentifier], [1, true, [500, 400], [500, 400], 'tabs'])
    eq([w.getWindowButtonPosition(), ns.standardWindowButton(0).frame().x], [{ x: 12, y: 11 }, 12])
    w.setWindowButtonPosition({ x: 30, y: 20 })
    eq(ns.standardWindowButton(0).frame().x, 30)
    w.setWindowButtonVisibility(false)
    eq(ns.standardWindowButton(0).isHidden(), true)
    w.on('always-on-top-changed', (_e: unknown, on: boolean) => seen.push(on))
    w.setAlwaysOnTop(true, 'screen-saver', 1); eq(ns.level(), 1001)
    w.setAlwaysOnTop(false)
    eq([ns.level(), seen], [0, [true, false]])
    fails(() => w.setAlwaysOnTop(true, 'x'), /Unknown window level/)
    w.setRepresentedFilename('/etc/hosts'); eq([w.getRepresentedFilename(), w.representedFilename, ns.representedFilename()], ['/etc/hosts', '/etc/hosts', '/etc/hosts'])
    w.setIgnoreMouseEvents(true); eq(ns.ignoresMouseEvents(), true)
    w.title = 'Named'; await wait(50); eq([w.title, w.getTitle(), ns.title()], ['Named', 'Named', 'Named'])
    eq([w.isMaximized(), w.isMinimized(), w.isFullScreen(), w.fullScreen, w.isNormal(), w.isModal(), w.isTabletMode()], [false, false, false, false, true, false, false])
    eq([/^window:\d+:0$/.test(w.getMediaSourceId()), w.getNativeWindowHandle().length, w.getNormalBounds()], [true, 8, w.getBounds()])
    fails(() => w.moveAbove('x'), /Invalid media source id/)
    w.invalidateShadow(); w.moveTop(); w.restore(); w.unmaximize()
    w.destroy()
    fails(() => w.getBounds(), /destroyed/)
  },
  async 'parents and tabs'() {
    const a = await open(), b = await open({ parent: a })
    eq([b.getParentWindow() === a, a.getChildWindows().length, a.getParentWindow()], [true, 1, null])
    b.setParentWindow(null)
    eq([b.getParentWindow(), a.getChildWindows().length], [null, 0])
    fails(() => a.addTabbedWindow(a), /itself/)
    b.destroy(); a.destroy()
  },
  async 'events of the window and the app'() {
    const seen: string[] = []
    app.on('browser-window-created', () => seen.push('window'))
    app.on('web-contents-created', () => seen.push('contents'))
    const w = await open()
    app.removeAllListeners('browser-window-created'); app.removeAllListeners('web-contents-created')
    eq(seen, ['contents', 'window'])
    w.on('moved', () => seen.push('moved')); w.on('resize', () => seen.push('resize'))
    w.setBounds({ x: 160, y: 100 }); w.setSize(520, 420)
    await soon(() => seen.includes('moved') && seen.includes('resize'), `moved and resize, only ${seen}`)
    for (const n of ['did-start-loading', 'did-stop-loading']) w.webContents.on(n, () => seen.push(n))
    const loading = w.loadFile('index.html')
    eq(w.webContents.isLoading(), true)
    await loading; await wait(20)
    eq([seen.slice(-2), w.webContents.isLoading(), w.webContents.isLoadingMainFrame(), w.webContents.getType()], [['did-start-loading', 'did-stop-loading'], false, false, 'window'])
    eq([/index\.html$/.test(w.webContents.getURL()), w.webContents.getTitle() === w.getTitle(), w.webContents.isFocused()], [true, true, false])
    await w.webContents.loadFile('index.html')
    for (const n of ['undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'selectAll']) if (n !== 'cut' && n !== 'copy' && n !== 'paste') w.webContents[n]()
    w.destroy()
  },
}))
