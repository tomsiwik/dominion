// node tests/native.test.ts <host binary>: opens the apps in tests/apps in the real host. Skipped without a host.
// They show no window, take no focus and leave nothing behind. What cannot be tested like that is listed in docs/NATIVE.md.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { build } from './apps/build.ts'

const host = process.argv[2], only = process.argv[3]
/** Opens tests/apps/<name>.ts as the main script of an app, and reports each of its checks. */
function api(_names: string, name: string, after?: (dir: string) => Promise<void>): void {
  test(name, { skip: !host || (only && only !== name) ? 'no host given' : false, timeout: 60_000 }, async t => {
    const dir = await build(name)
    try {
      let out = ''
      const child = spawn(host, [dir], { stdio: ['ignore', 'pipe', 'pipe'] })
      const kill = setTimeout(() => child.kill(), 50_000)
      for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d })
      const code = await new Promise(ok => child.on('close', (c, signal) => ok(signal ?? c)))
      clearTimeout(kill)
      if (process.argv[4]) console.log(out, "exit", code)
      for (const [, json] of out.matchAll(/CHECK (\{.*\})/g)) {
        const { name, error } = JSON.parse(json)
        await t.test(name, () => { if (error) assert.fail(error) })
      }
      assert.match(out, /CHECKED/, out)
      assert.equal(code, 0, out)
      await after?.(dir)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
}

api(`new Menu, Menu.append, Menu.insert, Menu.items, Menu.getMenuItemById, Menu.popup, Menu.closePopup, Menu.buildFromTemplate, Menu.setApplicationMenu, Menu.getApplicationMenu, Menu.sendActionToFirstResponder,
  Menu 'menu-will-show', Menu 'menu-will-close', new MenuItem, MenuItem.accelerator, MenuItem.checked, MenuItem.click, MenuItem.commandId, MenuItem.enabled, MenuItem.icon, MenuItem.id, MenuItem.label, MenuItem.menu,
  MenuItem.registerAccelerator, MenuItem.role, MenuItem.sublabel, MenuItem.submenu, MenuItem.toolTip, MenuItem.type, MenuItem.visible, MenuItem.badge, MenuItem.accessibilityLabel, BrowserWindow.reload, WebContents.reload`, 'menu')
api(`new Tray, Tray 'click', Tray 'right-click', Tray 'double-click', Tray.setImage, Tray.setPressedImage, Tray.setTitle, Tray.getTitle, Tray.setToolTip, Tray.setContextMenu, Tray.popUpContextMenu, Tray.closeContextMenu,
  Tray.setIgnoreDoubleClickEvents, Tray.getIgnoreDoubleClickEvents, Tray.getBounds, Tray.getGUID, Tray.destroy, Tray.isDestroyed`, 'tray')
api(`globalShortcut.register, globalShortcut.registerAll, globalShortcut.isRegistered, globalShortcut.unregister, globalShortcut.unregisterAll, globalShortcut.setSuspended, globalShortcut.isSuspended`, 'shortcut')
api(`nativeImage.createEmpty, nativeImage.createFromPath, nativeImage.createFromBuffer, nativeImage.createFromBitmap, nativeImage.createFromDataURL, nativeImage.createFromNamedImage, NativeImage.toPNG, NativeImage.toJPEG,
  NativeImage.toBitmap, NativeImage.getBitmap, NativeImage.toDataURL, NativeImage.isEmpty, NativeImage.getSize, NativeImage.getAspectRatio, NativeImage.getScaleFactors, NativeImage.setTemplateImage, NativeImage.isTemplateImage,
  NativeImage.isMacTemplateImage, NativeImage.resize, NativeImage.crop, NativeImage.addRepresentation`, 'image')
api(`WebContents 'will-navigate', WebContents.setWindowOpenHandler, Session.setPermissionRequestHandler`, 'links')
api(`BrowserWindow.setBounds, BrowserWindow.getContentBounds, BrowserWindow.setContentBounds, BrowserWindow.getContentSize, BrowserWindow.setContentSize, BrowserWindow.center, BrowserWindow.setMinimumSize, BrowserWindow.getMinimumSize, BrowserWindow.setMaximumSize, BrowserWindow.getMaximumSize, BrowserWindow.isNormal, BrowserWindow.isMinimized, BrowserWindow.isMaximized, BrowserWindow.isFullScreen, BrowserWindow.isModal, BrowserWindow.isTabletMode, BrowserWindow.getPosition, BrowserWindow.setPosition, BrowserWindow.getMediaSourceId, BrowserWindow.getNativeWindowHandle, BrowserWindow.setAlwaysOnTop, BrowserWindow.isAlwaysOnTop, BrowserWindow.setOpacity, BrowserWindow.getOpacity, BrowserWindow.setHasShadow, BrowserWindow.hasShadow, BrowserWindow.invalidateShadow, BrowserWindow.setContentProtection, BrowserWindow.isContentProtected, BrowserWindow.setVisibleOnAllWorkspaces, BrowserWindow.isVisibleOnAllWorkspaces, BrowserWindow.setWindowButtonVisibility, BrowserWindow.setWindowButtonPosition, BrowserWindow.getWindowButtonPosition, BrowserWindow.setRepresentedFilename, BrowserWindow.getRepresentedFilename, BrowserWindow.setDocumentEdited, BrowserWindow.isDocumentEdited, BrowserWindow.setParentWindow, BrowserWindow.getParentWindow, BrowserWindow.getChildWindows, BrowserWindow.setResizable, BrowserWindow.isResizable, BrowserWindow.setMovable, BrowserWindow.isMovable, BrowserWindow.setMinimizable, BrowserWindow.isMinimizable, BrowserWindow.setMaximizable, BrowserWindow.isMaximizable, BrowserWindow.setFullScreenable, BrowserWindow.isFullScreenable, BrowserWindow.setClosable, BrowserWindow.isClosable, BrowserWindow.setHiddenInMissionControl, BrowserWindow.isHiddenInMissionControl, BrowserWindow.resizable, BrowserWindow.movable, BrowserWindow.minimizable, BrowserWindow.maximizable, BrowserWindow.closable, BrowserWindow.fullScreenable, BrowserWindow.shadow, BrowserWindow.documentEdited, BrowserWindow.excludedFromShownWindowsMenu, BrowserWindow.visibleOnAllWorkspaces, BrowserWindow.title, BrowserWindow.fullScreen, BrowserWindow.representedFilename, BrowserWindow.tabbingIdentifier, BrowserWindow.getNormalBounds, BrowserWindow.setAspectRatio, BrowserWindow.setIgnoreMouseEvents, BrowserWindow.moveTop, BrowserWindow.moveAbove, BrowserWindow.restore, BrowserWindow.unmaximize, BrowserWindow.blur, BrowserWindow.flashFrame, BrowserWindow.setProgressBar, BrowserWindow.addTabbedWindow, BrowserWindow.mergeAllWindows, BrowserWindow.selectNextTab, BrowserWindow.selectPreviousTab, BrowserWindow.moveTabToNewWindow, BrowserWindow.toggleTabBar, BrowserWindow.showAllTabs, BrowserWindow 'moved', BrowserWindow 'always-on-top-changed', BrowserWindow 'minimize', BrowserWindow 'restore', BrowserWindow 'maximize', BrowserWindow 'unmaximize', BrowserWindow 'enter-full-screen', BrowserWindow 'leave-full-screen', BrowserWindow 'resized', BrowserWindow 'sheet-begin', BrowserWindow 'sheet-end', WebContents.loadFile, WebContents.loadURL, WebContents.getURL, WebContents.getType, WebContents.isLoading, WebContents.isLoadingMainFrame, WebContents.isFocused, WebContents.getTitle, WebContents.focus, WebContents.undo, WebContents.redo, WebContents.cut, WebContents.copy, WebContents.paste, WebContents.delete, WebContents.selectAll, WebContents 'did-start-loading', WebContents 'did-stop-loading', app 'browser-window-created', app 'web-contents-created'`, 'window')
api(`screen.getAllDisplays, screen.getPrimaryDisplay, screen.getCursorScreenPoint, screen.getDisplayNearestPoint, screen.getDisplayMatching, screen 'display-added', screen 'display-removed', screen 'display-metrics-changed', nativeTheme.themeSource, nativeTheme.shouldUseHighContrastColors, nativeTheme.shouldUseInvertedColorScheme, nativeTheme.prefersReducedTransparency, nativeTheme.shouldDifferentiateWithoutColor, nativeTheme.inForcedColorsMode, nativeTheme.shouldUseDarkColorsForSystemIntegratedUI, nativeTheme 'updated', dialog.showOpenDialog, dialog.showSaveDialog, dialog.showMessageBox, dialog.showErrorBox, dialog.showOpenDialogSync, dialog.showSaveDialogSync, dialog.showMessageBoxSync, clipboard.readText, clipboard.writeText, clipboard.clear, clipboard.has, clipboard.read, clipboard.write, ClipboardItem.getType, ClipboardItem.types, new ClipboardItem, shell.openExternal, shell.openPath, shell.trashItem, shell.beep, shell.showItemInFolder`, 'system')
api(`app.setName, app.setPath, app.setAppLogsPath, app.commandLine, app.isHidden, app.isActive, app.getLocaleCountryCode, app.getSystemLocale, app.getPreferredSystemLanguages, app.badgeCount, app.getBadgeCount, app.setBadgeCount, app.getApplicationNameForProtocol, app.getApplicationInfoForProtocol, app.getFileIcon, app.isInApplicationsFolder, app.setActivationPolicy, app.isEmojiPanelSupported, app.runningUnderARM64Translation, app.relaunch, app.focus, app.hide, app.show, app.addRecentDocument, app.clearRecentDocuments, app.getRecentDocuments, app.showEmojiPanel, app 'did-become-active', app 'did-resign-active', CommandLine.hasSwitch, CommandLine.getSwitchValue, CommandLine.appendSwitch, CommandLine.removeSwitch, CommandLine.appendArgument, Dock.isVisible, Dock.hide, Dock.show, Dock.getMenu, Dock.bounce, Dock.cancelBounce, Dock.downloadFinished, Dock.setIcon, Dock.setMenu, app.name`, 'app', async dir => {
  for (let i = 0; i < 50 && !existsSync(join(dir, 'relaunched')); i++) await new Promise(r => setTimeout(r, 100))
  assert.ok(existsSync(join(dir, 'relaunched')), 'relaunch started the program after the app was gone')
})
api(`ipcMain.on, ipcMain.handle`, 'ipc')

api(`contextBridge.exposeInMainWorld, ipcRenderer.send, ipcRenderer.invoke, ipcRenderer.on`, 'isolate')
api(`MessagePortMain.postMessage, WebContents.postMessage, ipcRenderer.postMessage`, 'ports')
