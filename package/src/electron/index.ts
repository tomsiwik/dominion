// Electron's main process module on Dominion's SDK. In a preload script, require("electron") gives renderer.ts instead.
import { app } from "./app.ts";
import { autoUpdater } from "./autoUpdater.ts";
import { ClipboardItem, clipboard } from "./clipboard.ts";
import { desktopCapturer } from "./desktopCapturer.ts";
import { dialog } from "./dialog.ts";
import { globalShortcut } from "./globalShortcut.ts";
import { ipcMain } from "./ipc.ts";
import { Menu, MenuItem } from "./menu.ts";
import {
	BrowserView, ImageView, IpcMainServiceWorker, ShareMenu, TouchBar, contentTracing, crashReporter, inAppPurchase, localAIHandler, netLog, pushNotifications, sharedTexture,
} from "./missing.ts";
import { MessageChannelMain } from "./messageChannel.ts";
import { nativeImage } from "./nativeImage.ts";
import { nativeTheme } from "./nativeTheme.ts";
import { net } from "./net.ts";
import { Notification } from "./notification.ts";
import { powerMonitor } from "./powerMonitor.ts";
import { powerSaveBlocker } from "./powerSaveBlocker.ts";
import { protocol } from "./protocol.ts";
import { safeStorage } from "./safeStorage.ts";
import { screen } from "./screen.ts";
import { session } from "./session.ts";
import { shell } from "./shell.ts";
import { systemPreferences } from "./systemPreferences.ts";
import { Tray } from "./tray.ts";
import { utilityProcess } from "./utilityProcess.ts";
import { webContents } from "./webContents.ts";
import { WebFrameMain as webFrameMain } from "./webFrameMain.ts";
import { WebSocket } from "./webSocket.ts";
import { BaseWindow, BrowserWindow, View, WebContentsView } from "./window.ts";

const electron = {
	app, autoUpdater, BaseWindow, BrowserView, BrowserWindow, clipboard, ClipboardItem, contentTracing, crashReporter, desktopCapturer, dialog, globalShortcut, ImageView, inAppPurchase, ipcMain,
	IpcMainServiceWorker, localAIHandler, Menu, MenuItem, MessageChannelMain, nativeImage, nativeTheme, net, netLog, Notification, powerMonitor, powerSaveBlocker, protocol, pushNotifications, safeStorage,
	screen, session, sharedTexture, ShareMenu, shell, systemPreferences, TouchBar, Tray, utilityProcess, View, webContents, WebContentsView, webFrameMain, WebSocket,
};
export default electron;
export {
	app, autoUpdater, BaseWindow, BrowserView, BrowserWindow, clipboard, ClipboardItem, contentTracing, crashReporter, desktopCapturer, dialog, globalShortcut, ImageView, inAppPurchase, ipcMain,
	IpcMainServiceWorker, localAIHandler, Menu, MenuItem, MessageChannelMain, nativeImage, nativeTheme, net, netLog, Notification, powerMonitor, powerSaveBlocker, protocol, pushNotifications, safeStorage,
	screen, session, sharedTexture, ShareMenu, shell, systemPreferences, TouchBar, Tray, utilityProcess, View, webContents, WebContentsView, webFrameMain, WebSocket,
};
