import './node/process.ts'
import { app } from './main/app.ts'
import { clipboard, ClipboardItem } from './main/clipboard.ts'
import { dialog } from './main/dialog.ts'
import { ipcMain } from './main/ipc.ts'
import { main } from './main/stubs.ts'
import { nativeImage } from './main/image.ts'
import { Menu, MenuItem } from './main/menu.ts'
import { session } from './main/pages.ts'
import { MessageChannelMain } from './main/ports.ts'
import { screen } from './main/screen.ts'
import { shell } from './main/shell.ts'
import { globalShortcut } from './main/shortcut.ts'
import { Notification } from './main/system.ts'
import { nativeTheme } from './main/theme.ts'
import { Tray } from './main/tray.ts'
import { BaseWindow, BrowserWindow, WebContents } from './main/window.ts'
import * as shared from './shared.ts'
export * from './shared.ts'
export { app, BaseWindow, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, MenuItem, MessageChannelMain, nativeImage, nativeTheme, Notification, screen, session, shell, Tray }

// Not started. Each exists and throws when used.
// Written in main/updater.ts, but untested, so it is not loaded.
export const autoUpdater = main.object('autoUpdater')
export const contentTracing = main.object('contentTracing')
export const desktopCapturer = main.object('desktopCapturer')
export const inAppPurchase = main.object('inAppPurchase')
export const net = main.object('net')
export const netLog = main.object('netLog')
export const powerMonitor = main.object('powerMonitor')
export const powerSaveBlocker = main.object('powerSaveBlocker')
export const protocol = main.object('protocol')
export const pushNotifications = main.object('pushNotifications')
export const safeStorage = main.object('safeStorage')
export const systemPreferences = main.object('systemPreferences')
export const utilityProcess = main.klass('UtilityProcess', 'utilityProcess')
export const webContents = main.fill(WebContents, 'WebContents#', 'webContents')
export const webFrameMain = main.klass('WebFrameMain', 'webFrameMain')
export const BrowserView = main.klass('BrowserView')
export const ImageView = main.klass('ImageView')
export const IpcMainServiceWorker = main.klass('IpcMainServiceWorker')
export const ShareMenu = main.klass('ShareMenu')
export const TouchBar = main.klass('TouchBar')
export const View = main.klass('View')
export const WebContentsView = main.klass('WebContentsView')
export const WebSocket = main.klass('WebSocket')

export default {
  ...shared,
  app, autoUpdater, BaseWindow, BrowserView, BrowserWindow, clipboard, ClipboardItem, contentTracing, desktopCapturer, dialog, globalShortcut,
  ImageView, inAppPurchase, ipcMain, IpcMainServiceWorker, Menu, MenuItem, MessageChannelMain, nativeImage, nativeTheme, net, netLog, Notification, powerMonitor,
  powerSaveBlocker, protocol, pushNotifications, safeStorage, screen, session, ShareMenu, shell, systemPreferences, TouchBar, Tray, utilityProcess, View,
  webContents, WebContentsView, webFrameMain, WebSocket,
}
