// Both processes in one module, chosen by the context it runs in. A bundler that knows the target should resolve
// 'electron' to ./main or ./renderer instead. A name of the other process is undefined, as in Electron.
import * as main from './main.ts'
import * as renderer from './renderer.ts'
import { isMain } from './host.ts'
export * from './shared.ts'

const m: Partial<typeof main> = isMain ? main : {}
const r: Partial<typeof renderer> = isMain ? {} : renderer
export const {
  app, autoUpdater, BaseWindow, BrowserView, BrowserWindow, clipboard, ClipboardItem, contentTracing, desktopCapturer, dialog, globalShortcut,
  ImageView, inAppPurchase, ipcMain, IpcMainServiceWorker, Menu, MenuItem, MessageChannelMain, nativeTheme, net, netLog, Notification, powerMonitor,
  powerSaveBlocker, protocol, pushNotifications, safeStorage, screen, session, ShareMenu, systemPreferences, TouchBar, Tray, utilityProcess, View,
  webContents, WebContentsView, webFrameMain, WebSocket,
} = m
export const { contextBridge, ipcRenderer, webFrame, webUtils } = r
export const nativeImage = isMain ? main.nativeImage : renderer.nativeImage
export const shell = isMain ? main.shell : renderer.shell
export default isMain ? main.default : renderer.default
