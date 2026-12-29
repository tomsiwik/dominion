# Electron parity

Written by `packages/electron/scripts/parity.ts` from the types of Electron 45.8.2. Do not edit. What is implemented is declared in `packages/electron/parity.ts`, and the script refuses an entry that no test names.

Every module, class, method and property exists. A missing method or constructor throws an `Error` with the code `ERR_DOMINION_NOT_IMPLEMENTED` when called. Reading a missing property gives `undefined`, or an object of the documented type if it holds one, and setting it throws. A listener for a missing event is accepted and never called.

`WebviewTag` is a DOM element and has no runtime object. There is no utility process, so its modules are typed only.

## Totals

| | Implemented | Partial | Missing | Total |
| --- | ---: | ---: | ---: | ---: |
| Constructors | 2 | 4 | 20 | 26 |
| Methods | 185 | 87 | 730 | 1002 |
| Properties | 56 | 6 | 207 | 269 |
| Events | 29 | 23 | 219 | 271 |
| All | 272 | 120 | 1176 | 1568 |

| Process | Implemented | Partial | Missing | Total |
| --- | ---: | ---: | ---: | ---: |
| main | 246 | 109 | 1004 | 1359 |
| renderer | 9 | 1 | 114 | 124 |
| shared | 17 | 10 | 45 | 72 |
| utility | 0 | 0 | 13 | 13 |

## Modules and classes

| Name | Process | Implemented | Partial | Missing | Total |
| --- | --- | ---: | ---: | ---: | ---: |
| `app` | main | 39 | 12 | 68 | 119 |
| `AppShimHost` | main | 0 | 0 | 15 | 15 |
| `autoUpdater` | main | 0 | 0 | 10 | 10 |
| `BaseWindow` | main | 0 | 0 | 187 | 187 |
| `BrowserView` | main | 0 | 0 | 6 | 6 |
| `BrowserWindow` | main | 99 | 36 | 70 | 205 |
| `ClientRequest` | main | 0 | 0 | 17 | 17 |
| `clipboard` | main | 5 | 1 | 1 | 7 |
| `ClipboardItem` | main | 3 | 0 | 0 | 3 |
| `CommandLine` | main | 0 | 5 | 0 | 5 |
| `contentTracing` | main | 0 | 0 | 4 | 4 |
| `contextBridge` | renderer | 0 | 1 | 2 | 3 |
| `Cookies` | main | 0 | 0 | 5 | 5 |
| `crashReporter` | shared | 0 | 0 | 8 | 8 |
| `Debugger` | main | 0 | 0 | 6 | 6 |
| `desktopCapturer` | main | 0 | 0 | 1 | 1 |
| `dialog` | main | 0 | 7 | 1 | 8 |
| `Dock` | main | 5 | 6 | 0 | 11 |
| `DownloadItem` | main | 0 | 0 | 28 | 28 |
| `Extensions` | main | 0 | 0 | 7 | 7 |
| `globalShortcut` | main | 6 | 1 | 0 | 7 |
| `ImageView` | main | 0 | 0 | 3 | 3 |
| `inAppPurchase` | main | 0 | 0 | 8 | 8 |
| `IncomingMessage` | main | 0 | 0 | 11 | 11 |
| `ipcMain` | main | 9 | 0 | 0 | 9 |
| `IpcMainServiceWorker` | main | 0 | 0 | 7 | 7 |
| `ipcRenderer` | renderer | 9 | 0 | 2 | 11 |
| `LanguageModelUtility` | utility | 0 | 0 | 10 | 10 |
| `localAIHandler` | utility | 0 | 0 | 1 | 1 |
| `Menu` | main | 11 | 2 | 1 | 14 |
| `MenuItem` | main | 17 | 2 | 2 | 21 |
| `MessageChannelMain` | main | 2 | 0 | 0 | 2 |
| `MessagePortMain` | main | 3 | 2 | 0 | 5 |
| `NativeImage` | shared | 16 | 5 | 3 | 24 |
| `nativeTheme` | main | 7 | 2 | 0 | 9 |
| `NavigationHistory` | main | 0 | 0 | 14 | 14 |
| `net` | main | 0 | 0 | 6 | 6 |
| `netLog` | main | 0 | 0 | 3 | 3 |
| `Notification` | main | 5 | 2 | 23 | 30 |
| `parentPort` | utility | 0 | 0 | 2 | 2 |
| `powerMonitor` | main | 0 | 0 | 16 | 16 |
| `powerSaveBlocker` | main | 0 | 0 | 3 | 3 |
| `process` | shared | 1 | 0 | 28 | 29 |
| `protocol` | main | 0 | 0 | 20 | 20 |
| `pushNotifications` | main | 0 | 0 | 3 | 3 |
| `safeStorage` | main | 0 | 0 | 8 | 8 |
| `screen` | main | 5 | 3 | 4 | 12 |
| `ServiceWorkerMain` | main | 0 | 0 | 7 | 7 |
| `ServiceWorkers` | main | 0 | 0 | 8 | 8 |
| `Session` | main | 0 | 2 | 91 | 93 |
| `sharedTexture` | shared | 0 | 0 | 4 | 4 |
| `ShareMenu` | main | 0 | 0 | 3 | 3 |
| `shell` | shared | 0 | 5 | 2 | 7 |
| `systemPreferences` | main | 0 | 0 | 28 | 28 |
| `TouchBar` | main | 0 | 0 | 12 | 12 |
| `TouchBarButton` | main | 0 | 0 | 7 | 7 |
| `TouchBarColorPicker` | main | 0 | 0 | 3 | 3 |
| `TouchBarGroup` | main | 0 | 0 | 1 | 1 |
| `TouchBarLabel` | main | 0 | 0 | 4 | 4 |
| `TouchBarOtherItemsProxy` | main | 0 | 0 | 1 | 1 |
| `TouchBarPopover` | main | 0 | 0 | 3 | 3 |
| `TouchBarScrubber` | main | 0 | 0 | 7 | 7 |
| `TouchBarSegmentedControl` | main | 0 | 0 | 5 | 5 |
| `TouchBarSlider` | main | 0 | 0 | 5 | 5 |
| `TouchBarSpacer` | main | 0 | 0 | 2 | 2 |
| `Tray` | main | 13 | 5 | 18 | 36 |
| `UtilityProcess` | main | 0 | 0 | 11 | 11 |
| `View` | main | 0 | 0 | 13 | 13 |
| `WebContents` | main | 17 | 21 | 162 | 200 |
| `WebContentsView` | main | 0 | 0 | 3 | 3 |
| `webFrame` | renderer | 0 | 0 | 29 | 29 |
| `WebFrameMain` | main | 0 | 0 | 27 | 27 |
| `WebRequest` | main | 0 | 0 | 8 | 8 |
| `WebSocket` | main | 0 | 0 | 17 | 17 |
| `webUtils` | renderer | 0 | 0 | 1 | 1 |
| `WebviewTag` | renderer | 0 | 0 | 80 | 80 |

## Started modules

### app

Implemented: `app 'activate'`, `app 'before-quit'`, `app 'browser-window-blur'`, `app 'browser-window-created'`, `app 'browser-window-focus'`, `app 'quit'`, `app 'ready'`, `app 'web-contents-created'`, `app 'will-quit'`, `app 'window-all-closed'`, `app.exit`, `app.getApplicationInfoForProtocol`, `app.getApplicationNameForProtocol`, `app.getAppPath`, `app.getBadgeCount`, `app.getFileIcon`, `app.getLocale`, `app.getLocaleCountryCode`, `app.getName`, `app.getPreferredSystemLanguages`, `app.getSystemLocale`, `app.getVersion`, `app.isActive`, `app.isEmojiPanelSupported`, `app.isHidden`, `app.isInApplicationsFolder`, `app.isReady`, `app.quit`, `app.setActivationPolicy`, `app.setAppLogsPath`, `app.setBadgeCount`, `app.setName`, `app.setPath`, `app.whenReady`, `app.badgeCount`, `app.commandLine`, `app.dock`, `app.name`, `app.runningUnderARM64Translation`

| Partial | What differs |
| --- | --- |
| `app 'did-become-active'` | Needs a manual check. |
| `app 'did-resign-active'` | Needs a manual check. |
| `app.addRecentDocument` | Needs a manual check. |
| `app.clearRecentDocuments` | Needs a manual check. |
| `app.focus` | Needs a manual check. |
| `app.getPath` | recent is not supported. Folders are the standard ones, not looked up in the system. |
| `app.getRecentDocuments` | Needs a manual check. |
| `app.hide` | Needs a manual check. |
| `app.relaunch` | Tested with another program. A bundled app is opened again with open -n, which is not tested. |
| `app.show` | Needs a manual check. |
| `app.showEmojiPanel` | Needs a manual check. |
| `app.isPackaged` | True inside a macOS .app bundle, false elsewhere. |

Missing: `app 'accessibility-support-changed'`, `app 'activity-was-continued'`, `app 'app-shim-connected'`, `app 'app-shim-version-mismatch'`, `app 'certificate-error'`, `app 'child-process-gone'`, `app 'continue-activity'`, `app 'continue-activity-error'`, `app 'gpu-info-update'`, `app 'login'`, `app 'new-window-for-tab'`, `app 'open-file'`, `app 'open-url'`, `app 'render-process-gone'`, `app 'second-instance'`, `app 'select-client-certificate'`, `app 'session-created'`, `app 'update-activity-state'`, `app 'will-continue-activity'`, `app 'will-finish-launching'`, `app.configureHostResolver`, `app.configureWebAuthn`, `app.disableDomainBlockingFor3DAPIs`, `app.disableHardwareAcceleration`, `app.enableSandbox`, `app.getAccessibilitySupportFeatures`, `app.getAppMetrics`, `app.getCurrentActivityType`, `app.getGPUFeatureStatus`, `app.getGPUInfo`, `app.getJumpListSettings`, `app.getLoginItemSettings`, `app.hasSingleInstanceLock`, `app.importCertificate`, `app.invalidateCurrentActivity`, `app.isAccessibilitySupportEnabled`, `app.isDefaultProtocolClient`, `app.isHardwareAccelerationEnabled`, `app.isSecureKeyboardEntryEnabled`, `app.moveToApplicationsFolder`, `app.releaseSingleInstanceLock`, `app.removeAsDefaultProtocolClient`, `app.requestSingleInstanceLock`, `app.resignCurrentActivity`, `app.resolveProxy`, `app.setAboutPanelOptions`, `app.setAccessibilitySupportEnabled`, `app.setAccessibilitySupportFeatures`, `app.setAppUserModelId`, `app.setAsDefaultProtocolClient`, `app.setClientCertRequestPasswordHandler`, `app.setDesktopName`, `app.setJumpList`, `app.setLoginItemSettings`, `app.setProxy`, `app.setSecureKeyboardEntryEnabled`, `app.setToastActivatorCLSID`, `app.setUserActivity`, `app.setUserTasks`, `app.showAboutPanel`, `app.startAccessingSecurityScopedResource`, `app.startAppShimServer`, `app.stopAppShimServer`, `app.updateCurrentActivity`, `app.accessibilitySupportEnabled`, `app.applicationMenu`, `app.toastActivatorCLSID`, `app.userAgentFallback`

### BrowserWindow

Implemented: `BrowserWindow 'always-on-top-changed'`, `BrowserWindow 'blur'`, `BrowserWindow 'close'`, `BrowserWindow 'closed'`, `BrowserWindow 'focus'`, `BrowserWindow 'hide'`, `BrowserWindow 'move'`, `BrowserWindow 'moved'`, `BrowserWindow 'ready-to-show'`, `BrowserWindow 'resize'`, `BrowserWindow 'show'`, `BrowserWindow.fromId`, `BrowserWindow.fromWebContents`, `BrowserWindow.getAllWindows`, `BrowserWindow.getFocusedWindow`, `BrowserWindow.center`, `BrowserWindow.destroy`, `BrowserWindow.focus`, `BrowserWindow.getBackgroundColor`, `BrowserWindow.getChildWindows`, `BrowserWindow.getContentBounds`, `BrowserWindow.getContentSize`, `BrowserWindow.getMaximumSize`, `BrowserWindow.getMediaSourceId`, `BrowserWindow.getMinimumSize`, `BrowserWindow.getNativeWindowHandle`, `BrowserWindow.getOpacity`, `BrowserWindow.getParentWindow`, `BrowserWindow.getPosition`, `BrowserWindow.getRepresentedFilename`, `BrowserWindow.getSize`, `BrowserWindow.getWindowButtonPosition`, `BrowserWindow.hasShadow`, `BrowserWindow.hide`, `BrowserWindow.invalidateShadow`, `BrowserWindow.isAlwaysOnTop`, `BrowserWindow.isClosable`, `BrowserWindow.isContentProtected`, `BrowserWindow.isDestroyed`, `BrowserWindow.isDocumentEdited`, `BrowserWindow.isFocused`, `BrowserWindow.isFullScreen`, `BrowserWindow.isFullScreenable`, `BrowserWindow.isHiddenInMissionControl`, `BrowserWindow.isMaximizable`, `BrowserWindow.isMaximized`, `BrowserWindow.isMinimizable`, `BrowserWindow.isMinimized`, `BrowserWindow.isModal`, `BrowserWindow.isMovable`, `BrowserWindow.isNormal`, `BrowserWindow.isResizable`, `BrowserWindow.isTabletMode`, `BrowserWindow.isVisible`, `BrowserWindow.isVisibleOnAllWorkspaces`, `BrowserWindow.maximize`, `BrowserWindow.minimize`, `BrowserWindow.setAlwaysOnTop`, `BrowserWindow.setBounds`, `BrowserWindow.setClosable`, `BrowserWindow.setContentBounds`, `BrowserWindow.setContentProtection`, `BrowserWindow.setContentSize`, `BrowserWindow.setDocumentEdited`, `BrowserWindow.setFullScreen`, `BrowserWindow.setFullScreenable`, `BrowserWindow.setHasShadow`, `BrowserWindow.setHiddenInMissionControl`, `BrowserWindow.setMaximizable`, `BrowserWindow.setMaximumSize`, `BrowserWindow.setMinimizable`, `BrowserWindow.setMinimumSize`, `BrowserWindow.setMovable`, `BrowserWindow.setOpacity`, `BrowserWindow.setParentWindow`, `BrowserWindow.setPosition`, `BrowserWindow.setRepresentedFilename`, `BrowserWindow.setResizable`, `BrowserWindow.setTitle`, `BrowserWindow.setVisibleOnAllWorkspaces`, `BrowserWindow.setWindowButtonPosition`, `BrowserWindow.setWindowButtonVisibility`, `BrowserWindow.show`, `BrowserWindow.closable`, `BrowserWindow.documentEdited`, `BrowserWindow.excludedFromShownWindowsMenu`, `BrowserWindow.fullScreen`, `BrowserWindow.fullScreenable`, `BrowserWindow.id`, `BrowserWindow.maximizable`, `BrowserWindow.minimizable`, `BrowserWindow.movable`, `BrowserWindow.representedFilename`, `BrowserWindow.resizable`, `BrowserWindow.shadow`, `BrowserWindow.tabbingIdentifier`, `BrowserWindow.title`, `BrowserWindow.visibleOnAllWorkspaces`, `BrowserWindow.webContents`

| Partial | What differs |
| --- | --- |
| `BrowserWindow 'enter-full-screen'` | Needs a manual check. |
| `BrowserWindow 'leave-full-screen'` | Needs a manual check. |
| `BrowserWindow 'maximize'` | Needs a manual check. |
| `BrowserWindow 'minimize'` | Needs a manual check. |
| `BrowserWindow 'resized'` | Needs a manual check. |
| `BrowserWindow 'restore'` | Needs a manual check. |
| `BrowserWindow 'sheet-begin'` | Needs a manual check. |
| `BrowserWindow 'sheet-end'` | Needs a manual check. |
| `BrowserWindow 'unmaximize'` | Needs a manual check. |
| `new BrowserWindow` | Uses the options for size, limits, position, show, frame, alwaysOnTop, backgroundColor, fullscreen, webPreferences.zoomFactor, parent, resizable, movable, minimizable, maximizable, closable, fullscreenable, hasShadow, hiddenInMissionControl, opacity, center, tabbingIdentifier, titleBarStyle, trafficLightPosition, useContentSize and webPreferences.preload. Other options are ignored. |
| `BrowserWindow.addTabbedWindow` | Needs a manual check. |
| `BrowserWindow.blur` | Needs a manual check. |
| `BrowserWindow.close` | beforeunload is not asked. |
| `BrowserWindow.flashFrame` | Needs a manual check. |
| `BrowserWindow.getBounds` | x and y are 0 until the window moves, unless the constructor set them. |
| `BrowserWindow.getNormalBounds` | The current bounds, also while maximized. |
| `BrowserWindow.getTitle` | The page's title does not change it. |
| `BrowserWindow.loadFile` | Opens a page of dominion.json, found by file name. |
| `BrowserWindow.loadURL` | file: URLs of pages in dominion.json only. Other schemes throw. |
| `BrowserWindow.mergeAllWindows` | Needs a manual check. |
| `BrowserWindow.moveAbove` | Checked on a hidden window only. |
| `BrowserWindow.moveTabToNewWindow` | Needs a manual check. |
| `BrowserWindow.moveTop` | Checked on a hidden window only. |
| `BrowserWindow.reload` | Loads the page again in a new context. |
| `BrowserWindow.restore` | Checked on a hidden window only. |
| `BrowserWindow.selectNextTab` | Needs a manual check. |
| `BrowserWindow.selectPreviousTab` | Needs a manual check. |
| `BrowserWindow.setAspectRatio` | extraSize is ignored. |
| `BrowserWindow.setBackgroundColor` | Alpha is ignored, since windows are not transparent. An invalid color is white, as in Electron, and is logged. Not run in a window yet. |
| `BrowserWindow.setIgnoreMouseEvents` | forward is ignored. |
| `BrowserWindow.setProgressBar` | Needs a manual check. |
| `BrowserWindow.setSize` | animate is ignored. |
| `BrowserWindow.showAllTabs` | Needs a manual check. |
| `BrowserWindow.showInactive` | Does nothing if the window is visible. Not run in a window yet. |
| `BrowserWindow.toggleTabBar` | Needs a manual check. |
| `BrowserWindow.unmaximize` | Checked on a hidden window only. |

Missing: `BrowserWindow 'app-command'`, `BrowserWindow 'enter-html-full-screen'`, `BrowserWindow 'leave-html-full-screen'`, `BrowserWindow 'new-window-for-tab'`, `BrowserWindow 'page-title-updated'`, `BrowserWindow 'persisted-state-restored'`, `BrowserWindow 'query-session-end'`, `BrowserWindow 'responsive'`, `BrowserWindow 'rotate-gesture'`, `BrowserWindow 'session-end'`, `BrowserWindow 'swipe'`, `BrowserWindow 'system-context-menu'`, `BrowserWindow 'unresponsive'`, `BrowserWindow 'will-move'`, `BrowserWindow 'will-resize'`, `BrowserWindow.fromBrowserView`, `BrowserWindow.addBrowserView`, `BrowserWindow.blurWebView`, `BrowserWindow.capturePage`, `BrowserWindow.closeFilePreview`, `BrowserWindow.focusOnWebView`, `BrowserWindow.getAccentColor`, `BrowserWindow.getBrowserView`, `BrowserWindow.getBrowserViews`, `BrowserWindow.hookWindowMessage`, `BrowserWindow.isEnabled`, `BrowserWindow.isFocusable`, `BrowserWindow.isKiosk`, `BrowserWindow.isMenuBarAutoHide`, `BrowserWindow.isMenuBarVisible`, `BrowserWindow.isSimpleFullScreen`, `BrowserWindow.isSnapped`, `BrowserWindow.isWindowMessageHooked`, `BrowserWindow.previewFile`, `BrowserWindow.removeBrowserView`, `BrowserWindow.removeMenu`, `BrowserWindow.setAccentColor`, `BrowserWindow.setAppDetails`, `BrowserWindow.setAutoHideCursor`, `BrowserWindow.setAutoHideMenuBar`, `BrowserWindow.setBackgroundMaterial`, `BrowserWindow.setBrowserView`, `BrowserWindow.setEnabled`, `BrowserWindow.setFocusable`, `BrowserWindow.setIcon`, `BrowserWindow.setKiosk`, `BrowserWindow.setMenu`, `BrowserWindow.setMenuBarVisibility`, `BrowserWindow.setOverlayIcon`, `BrowserWindow.setShape`, `BrowserWindow.setSheetOffset`, `BrowserWindow.setSimpleFullScreen`, `BrowserWindow.setSkipTaskbar`, `BrowserWindow.setThumbarButtons`, `BrowserWindow.setThumbnailClip`, `BrowserWindow.setThumbnailToolTip`, `BrowserWindow.setTitleBarOverlay`, `BrowserWindow.setTopBrowserView`, `BrowserWindow.setTouchBar`, `BrowserWindow.setVibrancy`, `BrowserWindow.showDefinitionForSelection`, `BrowserWindow.unhookAllWindowMessages`, `BrowserWindow.unhookWindowMessage`, `BrowserWindow.accessibleTitle`, `BrowserWindow.autoHideMenuBar`, `BrowserWindow.focusable`, `BrowserWindow.kiosk`, `BrowserWindow.menuBarVisible`, `BrowserWindow.simpleFullScreen`, `BrowserWindow.snapped`

### clipboard

Implemented: `clipboard.clear`, `clipboard.has`, `clipboard.read`, `clipboard.readText`, `clipboard.writeText`

| Partial | What differs |
| --- | --- |
| `clipboard.write` | electron application/findtext is untested, because it changes the find text of all apps. |

Missing: `clipboard.selection`

### ClipboardItem

Implemented: `new ClipboardItem`, `ClipboardItem.getType`, `ClipboardItem.types`

### CommandLine

| Partial | What differs |
| --- | --- |
| `CommandLine.appendArgument` | No Chromium switch has an effect. |
| `CommandLine.appendSwitch` | No Chromium switch has an effect. |
| `CommandLine.getSwitchValue` | No Chromium switch has an effect. |
| `CommandLine.hasSwitch` | No Chromium switch has an effect. |
| `CommandLine.removeSwitch` | No Chromium switch has an effect. |

### contextBridge

| Partial | What differs |
| --- | --- |
| `contextBridge.exposeInMainWorld` | A page cannot pass an element or event to an exposed function. See docs/ISOLATION.md. |

Missing: `contextBridge.executeInMainWorld`, `contextBridge.exposeInIsolatedWorld`

### dialog

| Partial | What differs |
| --- | --- |
| `dialog.showErrorBox` | Shown dialogs need a manual check. Before the ready event Electron writes to stderr, this shows the alert. |
| `dialog.showMessageBox` | Shown dialogs need a manual check. Without a parent window it blocks the main process while open. |
| `dialog.showMessageBoxSync` | Shown dialogs need a manual check. Never a sheet. |
| `dialog.showOpenDialog` | Shown dialogs need a manual check. promptToCreate, dontAddToRecent and securityScopedBookmarks are ignored. |
| `dialog.showOpenDialogSync` | Shown dialogs need a manual check. Never a sheet. |
| `dialog.showSaveDialog` | Shown dialogs need a manual check. dontAddToRecent and securityScopedBookmarks are ignored. |
| `dialog.showSaveDialogSync` | Shown dialogs need a manual check. Never a sheet. |

Missing: `dialog.showCertificateTrustDialog`

### Dock

Implemented: `Dock.getMenu`, `Dock.hide`, `Dock.isVisible`, `Dock.setBadge`, `Dock.show`

| Partial | What differs |
| --- | --- |
| `Dock.bounce` | Needs a manual check. |
| `Dock.cancelBounce` | Needs a manual check. |
| `Dock.downloadFinished` | Needs a manual check. |
| `Dock.getBadge` | Returns the last text set by the app. |
| `Dock.setIcon` | Needs a manual check. |
| `Dock.setMenu` | Needs a manual check. |

### globalShortcut

Implemented: `globalShortcut.isRegistered`, `globalShortcut.isSuspended`, `globalShortcut.registerAll`, `globalShortcut.setSuspended`, `globalShortcut.unregister`, `globalShortcut.unregisterAll`

| Partial | What differs |
| --- | --- |
| `globalShortcut.register` | Media, volume and lock keys return false. Tested with the event macOS sends, not with a key press. |

### ipcMain

Implemented: `ipcMain.addListener`, `ipcMain.handle`, `ipcMain.handleOnce`, `ipcMain.off`, `ipcMain.on`, `ipcMain.once`, `ipcMain.removeAllListeners`, `ipcMain.removeHandler`, `ipcMain.removeListener`

### ipcRenderer

Implemented: `ipcRenderer.addListener`, `ipcRenderer.invoke`, `ipcRenderer.off`, `ipcRenderer.on`, `ipcRenderer.once`, `ipcRenderer.postMessage`, `ipcRenderer.removeAllListeners`, `ipcRenderer.removeListener`, `ipcRenderer.send`

Missing: `ipcRenderer.sendSync`, `ipcRenderer.sendToHost`

### Menu

Implemented: `Menu 'menu-will-close'`, `Menu 'menu-will-show'`, `new Menu`, `Menu.buildFromTemplate`, `Menu.sendActionToFirstResponder`, `Menu.setApplicationMenu`, `Menu.append`, `Menu.closePopup`, `Menu.getMenuItemById`, `Menu.insert`, `Menu.items`

| Partial | What differs |
| --- | --- |
| `Menu.getApplicationMenu` | null until the app sets a menu. The bar shows a built-in one before. |
| `Menu.popup` | Timers and pages pause while the menu is open. frame and sourceType are ignored. |

Missing: `Menu.setHighlightColors`

### MenuItem

Implemented: `MenuItem.accelerator`, `MenuItem.accessibilityLabel`, `MenuItem.badge`, `MenuItem.checked`, `MenuItem.click`, `MenuItem.commandId`, `MenuItem.enabled`, `MenuItem.icon`, `MenuItem.id`, `MenuItem.label`, `MenuItem.menu`, `MenuItem.registerAccelerator`, `MenuItem.role`, `MenuItem.sublabel`, `MenuItem.submenu`, `MenuItem.toolTip`, `MenuItem.visible`

| Partial | What differs |
| --- | --- |
| `new MenuItem` | The roles for DevTools, the spelling checker and sharing are disabled. sharingItem is ignored. |
| `MenuItem.type` | palette is shown as a normal submenu. |

Missing: `MenuItem.sharingItem`, `MenuItem.userAccelerator`

### MessageChannelMain

Implemented: `MessageChannelMain.port1`, `MessageChannelMain.port2`

### MessagePortMain

Implemented: `MessagePortMain 'message'`, `MessagePortMain.close`, `MessagePortMain.postMessage`

| Partial | What differs |
| --- | --- |
| `MessagePortMain 'close'` | Not sent when a page only forgets its port. The port closes with the window or its next load. |
| `MessagePortMain.start` | At most 1000 messages or 64 MB wait for it. More than that closes the channel. |

### NativeImage

Implemented: `nativeImage.createEmpty`, `nativeImage.createFromBitmap`, `nativeImage.createFromBuffer`, `nativeImage.createFromDataURL`, `nativeImage.createFromPath`, `NativeImage.addRepresentation`, `NativeImage.crop`, `NativeImage.getAspectRatio`, `NativeImage.getScaleFactors`, `NativeImage.getSize`, `NativeImage.isEmpty`, `NativeImage.isTemplateImage`, `NativeImage.resize`, `NativeImage.setTemplateImage`, `NativeImage.toDataURL`, `NativeImage.isMacTemplateImage`

| Partial | What differs |
| --- | --- |
| `nativeImage.createFromNamedImage` | hslShift is ignored. Also finds SF Symbols. |
| `NativeImage.getBitmap` | Gives a Uint8Array, a copy. |
| `NativeImage.toBitmap` | Gives a Uint8Array. |
| `NativeImage.toJPEG` | Gives a Uint8Array. |
| `NativeImage.toPNG` | Gives a Uint8Array. |

Missing: `nativeImage.createMenuSymbol`, `nativeImage.createThumbnailFromPath`, `NativeImage.getNativeHandle`

### nativeTheme

Implemented: `nativeTheme 'updated'`, `nativeTheme.prefersReducedTransparency`, `nativeTheme.shouldDifferentiateWithoutColor`, `nativeTheme.shouldUseDarkColors`, `nativeTheme.shouldUseHighContrastColors`, `nativeTheme.shouldUseInvertedColorScheme`, `nativeTheme.themeSource`

| Partial | What differs |
| --- | --- |
| `nativeTheme.inForcedColorsMode` | Always false, as on macOS. |
| `nativeTheme.shouldUseDarkColorsForSystemIntegratedUI` | Same as shouldUseDarkColors. |

### Notification

Implemented: `Notification 'failed'`, `Notification.isSupported`, `Notification.show`, `Notification.body`, `Notification.title`

| Partial | What differs |
| --- | --- |
| `Notification 'show'` | Sent when the core has accepted it. |
| `new Notification` | Uses title and body. Other options are ignored. |

Missing: `Notification 'action'`, `Notification 'click'`, `Notification 'close'`, `Notification 'reply'`, `Notification.getHistory`, `Notification.handleActivation`, `Notification.remove`, `Notification.removeAll`, `Notification.removeGroup`, `Notification.close`, `Notification.actions`, `Notification.closeButtonText`, `Notification.groupId`, `Notification.groupTitle`, `Notification.hasReply`, `Notification.id`, `Notification.replyPlaceholder`, `Notification.silent`, `Notification.sound`, `Notification.subtitle`, `Notification.timeoutType`, `Notification.toastXml`, `Notification.urgency`

### process

Implemented: `process.type`

Missing: `process 'loaded'`, `process.crash`, `process.getBlinkMemoryInfo`, `process.getCPUUsage`, `process.getCreationTime`, `process.getHeapStatistics`, `process.getProcessMemoryInfo`, `process.getSystemMemoryInfo`, `process.getSystemVersion`, `process.hang`, `process.setFdLimit`, `process.takeHeapSnapshot`, `process.chrome`, `process.contextId`, `process.contextIsolated`, `process.defaultApp`, `process.electron`, `process.isMainFrame`, `process.mas`, `process.noAsar`, `process.noDeprecation`, `process.parentPort`, `process.resourcesPath`, `process.sandboxed`, `process.throwDeprecation`, `process.traceDeprecation`, `process.traceProcessWarnings`, `process.windowsStore`

### screen

Implemented: `screen.getAllDisplays`, `screen.getCursorScreenPoint`, `screen.getDisplayMatching`, `screen.getDisplayNearestPoint`, `screen.getPrimaryDisplay`

| Partial | What differs |
| --- | --- |
| `screen 'display-added'` | Tested without changing the displays. |
| `screen 'display-metrics-changed'` | Tested without changing the displays. |
| `screen 'display-removed'` | Tested without changing the displays. |

Missing: `screen.dipToScreenPoint`, `screen.dipToScreenRect`, `screen.screenToDipPoint`, `screen.screenToDipRect`

### Session

| Partial | What differs |
| --- | --- |
| `session.defaultSession` | The only session. |
| `Session.setPermissionRequestHandler` | Asked for clipboard-read only. |

Missing: `session.fromPartition`, `session.fromPath`, `Session 'extension-loaded'`, `Session 'extension-ready'`, `Session 'extension-unloaded'`, `Session 'file-system-access-restricted'`, `Session 'hid-device-added'`, `Session 'hid-device-removed'`, `Session 'hid-device-revoked'`, `Session 'preconnect'`, `Session 'select-hid-device'`, `Session 'select-serial-port'`, `Session 'select-usb-device'`, `Session 'select-webauthn-account'`, `Session 'select-webauthn-authenticator'`, `Session 'serial-port-added'`, `Session 'serial-port-removed'`, `Session 'serial-port-revoked'`, `Session 'spellcheck-dictionary-download-begin'`, `Session 'spellcheck-dictionary-download-failure'`, `Session 'spellcheck-dictionary-download-success'`, `Session 'spellcheck-dictionary-initialized'`, `Session 'usb-device-added'`, `Session 'usb-device-removed'`, `Session 'usb-device-revoked'`, `Session 'will-download'`, `Session.addWordToSpellCheckerDictionary`, `Session.allowNTLMCredentialsForDomains`, `Session.clearAuthCache`, `Session.clearCache`, `Session.clearCodeCaches`, `Session.clearData`, `Session.clearHostResolverCache`, `Session.clearSharedDictionaryCache`, `Session.clearSharedDictionaryCacheForIsolationKey`, `Session.clearStorageData`, `Session.closeAllConnections`, `Session.createInterruptedDownload`, `Session.disableNetworkEmulation`, `Session.downloadURL`, `Session.enableNetworkEmulation`, `Session.fetch`, `Session.flushStorageData`, `Session.forceReloadProxyConfig`, `Session.getAllExtensions`, `Session.getBlobData`, `Session.getCacheSize`, `Session.getExtension`, `Session.getPreloads`, `Session.getPreloadScripts`, `Session.getSharedDictionaryInfo`, `Session.getSharedDictionaryUsageInfo`, `Session.getSpellCheckerLanguages`, `Session.getStoragePath`, `Session.getUserAgent`, `Session.isPersistent`, `Session.isSpellCheckerEnabled`, `Session.listWordsInSpellCheckerDictionary`, `Session.loadExtension`, `Session.preconnect`, `Session.registerLocalAIHandler`, `Session.registerPreloadScript`, `Session.removeExtension`, `Session.removeWordFromSpellCheckerDictionary`, `Session.resolveHost`, `Session.resolveProxy`, `Session.setBluetoothPairingHandler`, `Session.setCertificateVerifyProc`, `Session.setCodeCachePath`, `Session.setDevicePermissionHandler`, `Session.setDisplayMediaRequestHandler`, `Session.setDownloadPath`, `Session.setPermissionCheckHandler`, `Session.setPreloads`, `Session.setProxy`, `Session.setSpellCheckerDictionaryDownloadURL`, `Session.setSpellCheckerEnabled`, `Session.setSpellCheckerLanguages`, `Session.setSSLConfig`, `Session.setUSBProtectedClassesHandler`, `Session.setUserAgent`, `Session.unregisterPreloadScript`, `Session.availableSpellCheckerLanguages`, `Session.cookies`, `Session.extensions`, `Session.netLog`, `Session.protocol`, `Session.serviceWorkers`, `Session.spellCheckerEnabled`, `Session.storagePath`, `Session.webRequest`

### shell

| Partial | What differs |
| --- | --- |
| `shell.beep` | Main process only. Needs a manual check. |
| `shell.openExternal` | Refusals are tested, opening needs a manual check. In a window the core refuses it, as Electron does in a sandboxed renderer. Use IPC. |
| `shell.openPath` | Main process only. Refusals are tested, the rest needs a manual check. |
| `shell.showItemInFolder` | Main process only. Needs a manual check. |
| `shell.trashItem` | Main process only. Refusals are tested, the rest needs a manual check. |

Missing: `shell.readShortcutLink`, `shell.writeShortcutLink`

### Tray

Implemented: `Tray.closeContextMenu`, `Tray.destroy`, `Tray.getBounds`, `Tray.getGUID`, `Tray.getIgnoreDoubleClickEvents`, `Tray.getTitle`, `Tray.isDestroyed`, `Tray.setContextMenu`, `Tray.setIgnoreDoubleClickEvents`, `Tray.setImage`, `Tray.setPressedImage`, `Tray.setTitle`, `Tray.setToolTip`

| Partial | What differs |
| --- | --- |
| `Tray 'click'` | Untested with a real mouse. |
| `Tray 'double-click'` | Untested with a real mouse. |
| `Tray 'right-click'` | Untested with a real mouse. |
| `new Tray` | guid keeps the place in the menu bar. |
| `Tray.popUpContextMenu` | position is ignored, as on macOS. Untested: it needs an open menu. |

Missing: `Tray 'balloon-click'`, `Tray 'balloon-closed'`, `Tray 'balloon-show'`, `Tray 'drag-end'`, `Tray 'drag-enter'`, `Tray 'drag-leave'`, `Tray 'drop'`, `Tray 'drop-files'`, `Tray 'drop-text'`, `Tray 'middle-click'`, `Tray 'mouse-down'`, `Tray 'mouse-enter'`, `Tray 'mouse-leave'`, `Tray 'mouse-move'`, `Tray 'mouse-up'`, `Tray.displayBalloon`, `Tray.focus`, `Tray.removeBalloon`

### WebContents

Implemented: `WebContents 'did-start-loading'`, `WebContents 'did-stop-loading'`, `WebContents 'ipc-message'`, `WebContents.getType`, `WebContents.getURL`, `WebContents.getZoomFactor`, `WebContents.getZoomLevel`, `WebContents.isDestroyed`, `WebContents.isFocused`, `WebContents.isLoading`, `WebContents.isLoadingMainFrame`, `WebContents.postMessage`, `WebContents.send`, `WebContents.id`, `WebContents.ipc`, `WebContents.zoomFactor`, `WebContents.zoomLevel`

| Partial | What differs |
| --- | --- |
| `WebContents 'did-fail-load'` | The code is ERR_FAILED or ERR_INVALID_URL. The process and routing ids are left out. |
| `WebContents 'did-finish-load'` | Sent when the page's scripts have run. |
| `WebContents 'dom-ready'` | Sent when the page's scripts have run. |
| `WebContents 'will-navigate'` | Sent for links to other sites. They open in the browser after a click, unless a listener prevents it. Pages of the app do not send it. |
| `WebContents.copy` | Needs a manual check. |
| `WebContents.cut` | Needs a manual check. |
| `WebContents.delete` | Needs a manual check. |
| `WebContents.focus` | Needs a manual check. |
| `WebContents.getTitle` | The title of the window. |
| `WebContents.loadFile` | Same as in BrowserWindow. |
| `WebContents.loadURL` | Same as in BrowserWindow. |
| `WebContents.paste` | Needs a manual check. |
| `WebContents.redo` | Needs a manual check. |
| `WebContents.reload` | Loads the page again in a new context. |
| `WebContents.reloadIgnoringCache` | Same as reload. |
| `WebContents.selectAll` | Needs a manual check. |
| `WebContents.setWindowOpenHandler` | allow opens no window. Without a handler, http and https links open in the browser after a click. |
| `WebContents.setZoomFactor` | For this window only. In Electron all windows of one origin zoom together. Not run in a window yet. |
| `WebContents.setZoomLevel` | For this window only, as setZoomFactor. Not run in a window yet. |
| `WebContents.undo` | Needs a manual check. |
| `WebContents.session` | Always the default session. |

Missing: `webContents.fromDevToolsTargetId`, `webContents.fromFrame`, `webContents.fromId`, `webContents.getAllWebContents`, `webContents.getFocusedWebContents`, `WebContents 'audio-state-changed'`, `WebContents 'before-input-event'`, `WebContents 'before-mouse-event'`, `WebContents 'blur'`, `WebContents 'certificate-error'`, `WebContents 'console-message'`, `WebContents 'content-bounds-updated'`, `WebContents 'context-menu'`, `WebContents 'cursor-changed'`, `WebContents 'destroyed'`, `WebContents 'devtools-closed'`, `WebContents 'devtools-focused'`, `WebContents 'devtools-open-url'`, `WebContents 'devtools-opened'`, `WebContents 'devtools-reload-page'`, `WebContents 'devtools-search-query'`, `WebContents 'did-attach-webview'`, `WebContents 'did-change-theme-color'`, `WebContents 'did-create-window'`, `WebContents 'did-fail-provisional-load'`, `WebContents 'did-frame-finish-load'`, `WebContents 'did-frame-navigate'`, `WebContents 'did-navigate'`, `WebContents 'did-navigate-in-page'`, `WebContents 'did-redirect-navigation'`, `WebContents 'did-start-navigation'`, `WebContents 'enter-html-full-screen'`, `WebContents 'focus'`, `WebContents 'found-in-page'`, `WebContents 'frame-created'`, `WebContents 'input-event'`, `WebContents 'ipc-message-sync'`, `WebContents 'leave-html-full-screen'`, `WebContents 'login'`, `WebContents 'media-paused'`, `WebContents 'media-started-playing'`, `WebContents 'page-favicon-updated'`, `WebContents 'page-title-updated'`, `WebContents 'paint'`, `WebContents 'preferred-size-changed'`, `WebContents 'preload-error'`, `WebContents 'render-process-gone'`, `WebContents 'responsive'`, `WebContents 'select-bluetooth-device'`, `WebContents 'select-client-certificate'`, `WebContents 'unresponsive'`, `WebContents 'update-target-url'`, `WebContents 'will-attach-webview'`, `WebContents 'will-frame-navigate'`, `WebContents 'will-prevent-unload'`, `WebContents 'will-redirect'`, `WebContents 'zoom-changed'`, `WebContents.addWorkSpace`, `WebContents.adjustSelection`, `WebContents.beginFrameSubscription`, `WebContents.canGoBack`, `WebContents.canGoForward`, `WebContents.canGoToOffset`, `WebContents.capturePage`, `WebContents.centerSelection`, `WebContents.clearHistory`, `WebContents.clone`, `WebContents.close`, `WebContents.closeDevTools`, `WebContents.copyImageAt`, `WebContents.copyVideoFrameAt`, `WebContents.disableDeviceEmulation`, `WebContents.downloadURL`, `WebContents.enableDeviceEmulation`, `WebContents.endFrameSubscription`, `WebContents.executeJavaScript`, `WebContents.executeJavaScriptInIsolatedWorld`, `WebContents.findInPage`, `WebContents.forcefullyCrashRenderer`, `WebContents.getAllSharedWorkers`, `WebContents.getBackgroundThrottling`, `WebContents.getDevToolsTitle`, `WebContents.getFrameRate`, `WebContents.getMediaSourceId`, `WebContents.getOrCreateDevToolsTargetId`, `WebContents.getOSProcessId`, `WebContents.getPrintersAsync`, `WebContents.getProcessId`, `WebContents.getUserAgent`, `WebContents.getWebRTCIPHandlingPolicy`, `WebContents.getWebRTCUDPPortRange`, `WebContents.getZoomMode`, `WebContents.goBack`, `WebContents.goForward`, `WebContents.goToIndex`, `WebContents.goToOffset`, `WebContents.insertCSS`, `WebContents.insertText`, `WebContents.inspectElement`, `WebContents.inspectServiceWorker`, `WebContents.inspectSharedWorker`, `WebContents.inspectSharedWorkerById`, `WebContents.invalidate`, `WebContents.isAudioMuted`, `WebContents.isBeingCaptured`, `WebContents.isCaretBrowsingEnabled`, `WebContents.isCrashed`, `WebContents.isCurrentlyAudible`, `WebContents.isDevToolsFocused`, `WebContents.isDevToolsOpened`, `WebContents.isOffscreen`, `WebContents.isPainting`, `WebContents.isWaitingForResponse`, `WebContents.openDevTools`, `WebContents.pasteAndMatchStyle`, `WebContents.print`, `WebContents.printToPDF`, `WebContents.removeInsertedCSS`, `WebContents.removeWorkSpace`, `WebContents.replace`, `WebContents.replaceMisspelling`, `WebContents.savePage`, `WebContents.saveVideoFrameAs`, `WebContents.scrollToBottom`, `WebContents.scrollToTop`, `WebContents.sendInputEvent`, `WebContents.sendToFrame`, `WebContents.setAudioMuted`, `WebContents.setBackgroundThrottling`, `WebContents.setCaretBrowsingEnabled`, `WebContents.setDevToolsTitle`, `WebContents.setDevToolsWebContents`, `WebContents.setFrameRate`, `WebContents.setIgnoreMenuShortcuts`, `WebContents.setImageAnimationPolicy`, `WebContents.setUserAgent`, `WebContents.setVisualZoomLevelLimits`, `WebContents.setWebRTCIPHandlingPolicy`, `WebContents.setWebRTCUDPPortRange`, `WebContents.setZoomMode`, `WebContents.showDefinitionForSelection`, `WebContents.startDrag`, `WebContents.startPainting`, `WebContents.stop`, `WebContents.stopFindInPage`, `WebContents.stopPainting`, `WebContents.takeHeapSnapshot`, `WebContents.toggleDevTools`, `WebContents.unselect`, `WebContents.audioMuted`, `WebContents.backgroundThrottling`, `WebContents.caretBrowsingEnabled`, `WebContents.debugger`, `WebContents.devToolsWebContents`, `WebContents.focusedFrame`, `WebContents.frameRate`, `WebContents.hostWebContents`, `WebContents.mainFrame`, `WebContents.navigationHistory`, `WebContents.opener`, `WebContents.userAgent`, `WebContents.zoomMode`

## Not started

- `AppShimHost`: `AppShimHost 'activate'`, `AppShimHost 'disconnected'`, `AppShimHost 'open-file'`, `AppShimHost 'open-url'`, `AppShimHost 'quit-requested'`, `AppShimHost.bounce`, `AppShimHost.cancelBounce`, `AppShimHost.isConnected`, `AppShimHost.quit`, `AppShimHost.satisfiesCodeRequirement`, `AppShimHost.setApplicationMenu`, `AppShimHost.setBadge`, `AppShimHost.bundleId`, `AppShimHost.bundlePath`, `AppShimHost.pid`
- `autoUpdater`: `autoUpdater 'before-quit-for-update'`, `autoUpdater 'checking-for-update'`, `autoUpdater 'error'`, `autoUpdater 'update-available'`, `autoUpdater 'update-downloaded'`, `autoUpdater 'update-not-available'`, `autoUpdater.checkForUpdates`, `autoUpdater.getFeedURL`, `autoUpdater.quitAndInstall`, `autoUpdater.setFeedURL`
- `BaseWindow`: `BaseWindow 'always-on-top-changed'`, `BaseWindow 'app-command'`, `BaseWindow 'blur'`, `BaseWindow 'close'`, `BaseWindow 'closed'`, `BaseWindow 'enter-full-screen'`, `BaseWindow 'focus'`, `BaseWindow 'hide'`, `BaseWindow 'leave-full-screen'`, `BaseWindow 'maximize'`, `BaseWindow 'minimize'`, `BaseWindow 'move'`, `BaseWindow 'moved'`, `BaseWindow 'new-window-for-tab'`, `BaseWindow 'persisted-state-restored'`, `BaseWindow 'query-session-end'`, `BaseWindow 'resize'`, `BaseWindow 'resized'`, `BaseWindow 'restore'`, `BaseWindow 'rotate-gesture'`, `BaseWindow 'session-end'`, `BaseWindow 'sheet-begin'`, `BaseWindow 'sheet-end'`, `BaseWindow 'show'`, `BaseWindow 'swipe'`, `BaseWindow 'system-context-menu'`, `BaseWindow 'unmaximize'`, `BaseWindow 'will-move'`, `BaseWindow 'will-resize'`, `new BaseWindow`, `BaseWindow.clearPersistedState`, `BaseWindow.fromId`, `BaseWindow.getAllWindows`, `BaseWindow.getFocusedWindow`, `BaseWindow.addTabbedWindow`, `BaseWindow.blur`, `BaseWindow.center`, `BaseWindow.close`, `BaseWindow.closeFilePreview`, `BaseWindow.destroy`, `BaseWindow.flashFrame`, `BaseWindow.focus`, `BaseWindow.getAccentColor`, `BaseWindow.getBackgroundColor`, `BaseWindow.getBounds`, `BaseWindow.getChildWindows`, `BaseWindow.getContentBounds`, `BaseWindow.getContentSize`, `BaseWindow.getContentView`, `BaseWindow.getMaximumSize`, `BaseWindow.getMediaSourceId`, `BaseWindow.getMinimumSize`, `BaseWindow.getNativeWindowHandle`, `BaseWindow.getNormalBounds`, `BaseWindow.getOpacity`, `BaseWindow.getParentWindow`, `BaseWindow.getPosition`, `BaseWindow.getRepresentedFilename`, `BaseWindow.getSize`, `BaseWindow.getTitle`, `BaseWindow.getWindowButtonPosition`, `BaseWindow.hasShadow`, `BaseWindow.hide`, `BaseWindow.hookWindowMessage`, `BaseWindow.invalidateShadow`, `BaseWindow.isAlwaysOnTop`, `BaseWindow.isClosable`, `BaseWindow.isContentProtected`, `BaseWindow.isDestroyed`, `BaseWindow.isDocumentEdited`, `BaseWindow.isEnabled`, `BaseWindow.isFocusable`, `BaseWindow.isFocused`, `BaseWindow.isFullScreen`, `BaseWindow.isFullScreenable`, `BaseWindow.isHiddenInMissionControl`, `BaseWindow.isKiosk`, `BaseWindow.isMaximizable`, `BaseWindow.isMaximized`, `BaseWindow.isMenuBarAutoHide`, `BaseWindow.isMenuBarVisible`, `BaseWindow.isMinimizable`, `BaseWindow.isMinimized`, `BaseWindow.isModal`, `BaseWindow.isMovable`, `BaseWindow.isNormal`, `BaseWindow.isResizable`, `BaseWindow.isSimpleFullScreen`, `BaseWindow.isSnapped`, `BaseWindow.isTabletMode`, `BaseWindow.isVisible`, `BaseWindow.isVisibleOnAllWorkspaces`, `BaseWindow.isWindowMessageHooked`, `BaseWindow.maximize`, `BaseWindow.mergeAllWindows`, `BaseWindow.minimize`, `BaseWindow.moveAbove`, `BaseWindow.moveTabToNewWindow`, `BaseWindow.moveTop`, `BaseWindow.previewFile`, `BaseWindow.removeMenu`, `BaseWindow.restore`, `BaseWindow.selectNextTab`, `BaseWindow.selectPreviousTab`, `BaseWindow.setAccentColor`, `BaseWindow.setAlwaysOnTop`, `BaseWindow.setAppDetails`, `BaseWindow.setAspectRatio`, `BaseWindow.setAutoHideCursor`, `BaseWindow.setAutoHideMenuBar`, `BaseWindow.setBackgroundColor`, `BaseWindow.setBackgroundMaterial`, `BaseWindow.setBounds`, `BaseWindow.setClosable`, `BaseWindow.setContentBounds`, `BaseWindow.setContentProtection`, `BaseWindow.setContentSize`, `BaseWindow.setContentView`, `BaseWindow.setDocumentEdited`, `BaseWindow.setEnabled`, `BaseWindow.setFocusable`, `BaseWindow.setFullScreen`, `BaseWindow.setFullScreenable`, `BaseWindow.setHasShadow`, `BaseWindow.setHiddenInMissionControl`, `BaseWindow.setIcon`, `BaseWindow.setIgnoreMouseEvents`, `BaseWindow.setKiosk`, `BaseWindow.setMaximizable`, `BaseWindow.setMaximumSize`, `BaseWindow.setMenu`, `BaseWindow.setMenuBarVisibility`, `BaseWindow.setMinimizable`, `BaseWindow.setMinimumSize`, `BaseWindow.setMovable`, `BaseWindow.setOpacity`, `BaseWindow.setOverlayIcon`, `BaseWindow.setParentWindow`, `BaseWindow.setPosition`, `BaseWindow.setProgressBar`, `BaseWindow.setRepresentedFilename`, `BaseWindow.setResizable`, `BaseWindow.setShape`, `BaseWindow.setSheetOffset`, `BaseWindow.setSimpleFullScreen`, `BaseWindow.setSize`, `BaseWindow.setSkipTaskbar`, `BaseWindow.setThumbarButtons`, `BaseWindow.setThumbnailClip`, `BaseWindow.setThumbnailToolTip`, `BaseWindow.setTitle`, `BaseWindow.setTitleBarOverlay`, `BaseWindow.setTouchBar`, `BaseWindow.setVibrancy`, `BaseWindow.setVisibleOnAllWorkspaces`, `BaseWindow.setWindowButtonPosition`, `BaseWindow.setWindowButtonVisibility`, `BaseWindow.show`, `BaseWindow.showAllTabs`, `BaseWindow.showInactive`, `BaseWindow.toggleTabBar`, `BaseWindow.unhookAllWindowMessages`, `BaseWindow.unhookWindowMessage`, `BaseWindow.unmaximize`, `BaseWindow.accessibleTitle`, `BaseWindow.autoHideMenuBar`, `BaseWindow.closable`, `BaseWindow.contentView`, `BaseWindow.documentEdited`, `BaseWindow.excludedFromShownWindowsMenu`, `BaseWindow.focusable`, `BaseWindow.fullScreen`, `BaseWindow.fullScreenable`, `BaseWindow.id`, `BaseWindow.kiosk`, `BaseWindow.maximizable`, `BaseWindow.menuBarVisible`, `BaseWindow.minimizable`, `BaseWindow.movable`, `BaseWindow.representedFilename`, `BaseWindow.resizable`, `BaseWindow.shadow`, `BaseWindow.simpleFullScreen`, `BaseWindow.snapped`, `BaseWindow.tabbingIdentifier`, `BaseWindow.title`, `BaseWindow.visibleOnAllWorkspaces`
- `BrowserView`: `new BrowserView`, `BrowserView.getBounds`, `BrowserView.setAutoResize`, `BrowserView.setBackgroundColor`, `BrowserView.setBounds`, `BrowserView.webContents`
- `ClientRequest`: `ClientRequest 'abort'`, `ClientRequest 'close'`, `ClientRequest 'error'`, `ClientRequest 'finish'`, `ClientRequest 'login'`, `ClientRequest 'redirect'`, `ClientRequest 'response'`, `new ClientRequest`, `ClientRequest.abort`, `ClientRequest.end`, `ClientRequest.followRedirect`, `ClientRequest.getHeader`, `ClientRequest.getUploadProgress`, `ClientRequest.removeHeader`, `ClientRequest.setHeader`, `ClientRequest.write`, `ClientRequest.chunkedEncoding`
- `contentTracing`: `contentTracing.getCategories`, `contentTracing.getTraceBufferUsage`, `contentTracing.startRecording`, `contentTracing.stopRecording`
- `Cookies`: `Cookies 'changed'`, `Cookies.flushStore`, `Cookies.get`, `Cookies.remove`, `Cookies.set`
- `crashReporter`: `crashReporter.addExtraParameter`, `crashReporter.getLastCrashReport`, `crashReporter.getParameters`, `crashReporter.getUploadedReports`, `crashReporter.getUploadToServer`, `crashReporter.removeExtraParameter`, `crashReporter.setUploadToServer`, `crashReporter.start`
- `Debugger`: `Debugger 'detach'`, `Debugger 'message'`, `Debugger.attach`, `Debugger.detach`, `Debugger.isAttached`, `Debugger.sendCommand`
- `desktopCapturer`: `desktopCapturer.getSources`
- `DownloadItem`: `DownloadItem 'done'`, `DownloadItem 'updated'`, `DownloadItem.cancel`, `DownloadItem.canResume`, `DownloadItem.getContentDisposition`, `DownloadItem.getCurrentBytesPerSecond`, `DownloadItem.getEndTime`, `DownloadItem.getETag`, `DownloadItem.getFilename`, `DownloadItem.getInitiatorOrigin`, `DownloadItem.getLastModifiedTime`, `DownloadItem.getMimeType`, `DownloadItem.getPercentComplete`, `DownloadItem.getReceivedBytes`, `DownloadItem.getSaveDialogOptions`, `DownloadItem.getSavePath`, `DownloadItem.getStartTime`, `DownloadItem.getState`, `DownloadItem.getTotalBytes`, `DownloadItem.getURL`, `DownloadItem.getURLChain`, `DownloadItem.hasUserGesture`, `DownloadItem.isPaused`, `DownloadItem.pause`, `DownloadItem.resume`, `DownloadItem.setSaveDialogOptions`, `DownloadItem.setSavePath`, `DownloadItem.savePath`
- `Extensions`: `Extensions 'extension-loaded'`, `Extensions 'extension-ready'`, `Extensions 'extension-unloaded'`, `Extensions.getAllExtensions`, `Extensions.getExtension`, `Extensions.loadExtension`, `Extensions.removeExtension`
- `ImageView`: `ImageView 'bounds-changed'`, `new ImageView`, `ImageView.setImage`
- `inAppPurchase`: `inAppPurchase 'transactions-updated'`, `inAppPurchase.canMakePayments`, `inAppPurchase.finishAllTransactions`, `inAppPurchase.finishTransactionByDate`, `inAppPurchase.getProducts`, `inAppPurchase.getReceiptURL`, `inAppPurchase.purchaseProduct`, `inAppPurchase.restoreCompletedTransactions`
- `IncomingMessage`: `IncomingMessage 'aborted'`, `IncomingMessage 'data'`, `IncomingMessage 'end'`, `IncomingMessage 'error'`, `IncomingMessage.headers`, `IncomingMessage.httpVersion`, `IncomingMessage.httpVersionMajor`, `IncomingMessage.httpVersionMinor`, `IncomingMessage.rawHeaders`, `IncomingMessage.statusCode`, `IncomingMessage.statusMessage`
- `IpcMainServiceWorker`: `IpcMainServiceWorker.handle`, `IpcMainServiceWorker.handleOnce`, `IpcMainServiceWorker.on`, `IpcMainServiceWorker.once`, `IpcMainServiceWorker.removeAllListeners`, `IpcMainServiceWorker.removeHandler`, `IpcMainServiceWorker.removeListener`
- `LanguageModelUtility`: `new LanguageModelUtility`, `LanguageModelUtility.availability`, `LanguageModelUtility.create`, `LanguageModelUtility.append`, `LanguageModelUtility.clone`, `LanguageModelUtility.destroy`, `LanguageModelUtility.measureContextUsage`, `LanguageModelUtility.prompt`, `LanguageModelUtility.contextUsage`, `LanguageModelUtility.contextWindow`
- `localAIHandler`: `localAIHandler.setPromptAPIHandler`
- `NavigationHistory`: `NavigationHistory.canGoBack`, `NavigationHistory.canGoForward`, `NavigationHistory.canGoToOffset`, `NavigationHistory.clear`, `NavigationHistory.getActiveIndex`, `NavigationHistory.getAllEntries`, `NavigationHistory.getEntryAtIndex`, `NavigationHistory.goBack`, `NavigationHistory.goForward`, `NavigationHistory.goToIndex`, `NavigationHistory.goToOffset`, `NavigationHistory.length`, `NavigationHistory.removeEntryAtIndex`, `NavigationHistory.restore`
- `net`: `net.fetch`, `net.isOnline`, `net.request`, `net.resolveHost`, `net.online`, `net.WebSocket`
- `netLog`: `netLog.startLogging`, `netLog.stopLogging`, `netLog.currentlyLogging`
- `parentPort`: `parentPort 'message'`, `parentPort.postMessage`
- `powerMonitor`: `powerMonitor 'lock-screen'`, `powerMonitor 'on-ac'`, `powerMonitor 'on-battery'`, `powerMonitor 'resume'`, `powerMonitor 'shutdown'`, `powerMonitor 'speed-limit-change'`, `powerMonitor 'suspend'`, `powerMonitor 'thermal-state-change'`, `powerMonitor 'unlock-screen'`, `powerMonitor 'user-did-become-active'`, `powerMonitor 'user-did-resign-active'`, `powerMonitor.getCurrentThermalState`, `powerMonitor.getSystemIdleState`, `powerMonitor.getSystemIdleTime`, `powerMonitor.isOnBatteryPower`, `powerMonitor.onBatteryPower`
- `powerSaveBlocker`: `powerSaveBlocker.isStarted`, `powerSaveBlocker.start`, `powerSaveBlocker.stop`
- `protocol`: `protocol.getSource`, `protocol.handle`, `protocol.interceptBufferProtocol`, `protocol.interceptFileProtocol`, `protocol.interceptHttpProtocol`, `protocol.interceptStreamProtocol`, `protocol.interceptStringProtocol`, `protocol.isProtocolHandled`, `protocol.isProtocolIntercepted`, `protocol.isProtocolRegistered`, `protocol.registerBufferProtocol`, `protocol.registerFileProtocol`, `protocol.registerHttpProtocol`, `protocol.registerSchemesAsPrivileged`, `protocol.registerSource`, `protocol.registerStreamProtocol`, `protocol.registerStringProtocol`, `protocol.unhandle`, `protocol.uninterceptProtocol`, `protocol.unregisterProtocol`
- `pushNotifications`: `pushNotifications 'received-apns-notification'`, `pushNotifications.registerForAPNSNotifications`, `pushNotifications.unregisterForAPNSNotifications`
- `safeStorage`: `safeStorage.decryptString`, `safeStorage.decryptStringAsync`, `safeStorage.encryptString`, `safeStorage.encryptStringAsync`, `safeStorage.getSelectedStorageBackend`, `safeStorage.isAsyncEncryptionAvailable`, `safeStorage.isEncryptionAvailable`, `safeStorage.setUsePlainTextEncryption`
- `ServiceWorkerMain`: `ServiceWorkerMain.isDestroyed`, `ServiceWorkerMain.send`, `ServiceWorkerMain.startTask`, `ServiceWorkerMain.ipc`, `ServiceWorkerMain.scope`, `ServiceWorkerMain.scriptURL`, `ServiceWorkerMain.versionId`
- `ServiceWorkers`: `ServiceWorkers 'console-message'`, `ServiceWorkers 'registration-completed'`, `ServiceWorkers 'running-status-changed'`, `ServiceWorkers.getAllRunning`, `ServiceWorkers.getFromVersionID`, `ServiceWorkers.getInfoFromVersionID`, `ServiceWorkers.getWorkerFromVersionID`, `ServiceWorkers.startWorkerForScope`
- `sharedTexture`: `sharedTexture.importSharedTexture`, `sharedTexture.sendSharedTexture`, `sharedTexture.setSharedTextureReceiver`, `sharedTexture.subtle`
- `ShareMenu`: `new ShareMenu`, `ShareMenu.closePopup`, `ShareMenu.popup`
- `systemPreferences`: `systemPreferences 'accent-color-changed'`, `systemPreferences 'color-changed'`, `systemPreferences.askForMediaAccess`, `systemPreferences.canPromptTouchID`, `systemPreferences.getAccentColor`, `systemPreferences.getAnimationSettings`, `systemPreferences.getColor`, `systemPreferences.getEffectiveAppearance`, `systemPreferences.getMediaAccessStatus`, `systemPreferences.getSystemColor`, `systemPreferences.getUserDefault`, `systemPreferences.isSwipeTrackingFromScrollEventsEnabled`, `systemPreferences.isTrustedAccessibilityClient`, `systemPreferences.postLocalNotification`, `systemPreferences.postNotification`, `systemPreferences.postWorkspaceNotification`, `systemPreferences.promptTouchID`, `systemPreferences.registerDefaults`, `systemPreferences.removeUserDefault`, `systemPreferences.setUserDefault`, `systemPreferences.subscribeLocalNotification`, `systemPreferences.subscribeNotification`, `systemPreferences.subscribeWorkspaceNotification`, `systemPreferences.unsubscribeLocalNotification`, `systemPreferences.unsubscribeNotification`, `systemPreferences.unsubscribeWorkspaceNotification`, `systemPreferences.accessibilityDisplayShouldReduceTransparency`, `systemPreferences.effectiveAppearance`
- `TouchBar`: `new TouchBar`, `TouchBar.escapeItem`, `TouchBar.TouchBarButton`, `TouchBar.TouchBarColorPicker`, `TouchBar.TouchBarGroup`, `TouchBar.TouchBarLabel`, `TouchBar.TouchBarOtherItemsProxy`, `TouchBar.TouchBarPopover`, `TouchBar.TouchBarScrubber`, `TouchBar.TouchBarSegmentedControl`, `TouchBar.TouchBarSlider`, `TouchBar.TouchBarSpacer`
- `TouchBarButton`: `new TouchBarButton`, `TouchBarButton.accessibilityLabel`, `TouchBarButton.backgroundColor`, `TouchBarButton.enabled`, `TouchBarButton.icon`, `TouchBarButton.iconPosition`, `TouchBarButton.label`
- `TouchBarColorPicker`: `new TouchBarColorPicker`, `TouchBarColorPicker.availableColors`, `TouchBarColorPicker.selectedColor`
- `TouchBarGroup`: `new TouchBarGroup`
- `TouchBarLabel`: `new TouchBarLabel`, `TouchBarLabel.accessibilityLabel`, `TouchBarLabel.label`, `TouchBarLabel.textColor`
- `TouchBarOtherItemsProxy`: `new TouchBarOtherItemsProxy`
- `TouchBarPopover`: `new TouchBarPopover`, `TouchBarPopover.icon`, `TouchBarPopover.label`
- `TouchBarScrubber`: `new TouchBarScrubber`, `TouchBarScrubber.continuous`, `TouchBarScrubber.items`, `TouchBarScrubber.mode`, `TouchBarScrubber.overlayStyle`, `TouchBarScrubber.selectedStyle`, `TouchBarScrubber.showArrowButtons`
- `TouchBarSegmentedControl`: `new TouchBarSegmentedControl`, `TouchBarSegmentedControl.mode`, `TouchBarSegmentedControl.segments`, `TouchBarSegmentedControl.segmentStyle`, `TouchBarSegmentedControl.selectedIndex`
- `TouchBarSlider`: `new TouchBarSlider`, `TouchBarSlider.label`, `TouchBarSlider.maxValue`, `TouchBarSlider.minValue`, `TouchBarSlider.value`
- `TouchBarSpacer`: `new TouchBarSpacer`, `TouchBarSpacer.size`
- `UtilityProcess`: `utilityProcess.fork`, `UtilityProcess 'error'`, `UtilityProcess 'exit'`, `UtilityProcess 'login'`, `UtilityProcess 'message'`, `UtilityProcess 'spawn'`, `UtilityProcess.kill`, `UtilityProcess.postMessage`, `UtilityProcess.pid`, `UtilityProcess.stderr`, `UtilityProcess.stdout`
- `View`: `View 'bounds-changed'`, `new View`, `View.addChildView`, `View.getBounds`, `View.getVisible`, `View.removeChildView`, `View.setBackgroundBlur`, `View.setBackgroundColor`, `View.setBorderRadius`, `View.setBounds`, `View.setLayout`, `View.setVisible`, `View.children`
- `WebContentsView`: `WebContentsView 'bounds-changed'`, `new WebContentsView`, `WebContentsView.webContents`
- `webFrame`: `webFrame 'isolated-world-created'`, `webFrame.clearCache`, `webFrame.executeJavaScript`, `webFrame.executeJavaScriptInIsolatedWorld`, `webFrame.findFrameByName`, `webFrame.findFrameByRoutingId`, `webFrame.findFrameByToken`, `webFrame.getFrameForSelector`, `webFrame.getIsolatedWorlds`, `webFrame.getResourceUsage`, `webFrame.getWordSuggestions`, `webFrame.getZoomFactor`, `webFrame.getZoomLevel`, `webFrame.insertCSS`, `webFrame.insertText`, `webFrame.isWordMisspelled`, `webFrame.removeInsertedCSS`, `webFrame.setIsolatedWorldInfo`, `webFrame.setSpellCheckProvider`, `webFrame.setVisualZoomLevelLimits`, `webFrame.setZoomFactor`, `webFrame.setZoomLevel`, `webFrame.firstChild`, `webFrame.frameToken`, `webFrame.nextSibling`, `webFrame.opener`, `webFrame.parent`, `webFrame.routingId`, `webFrame.top`
- `WebFrameMain`: `webFrameMain.fromFrameToken`, `webFrameMain.fromId`, `WebFrameMain 'dom-ready'`, `WebFrameMain.collectJavaScriptCallStack`, `WebFrameMain.copyVideoFrameAt`, `WebFrameMain.executeJavaScript`, `WebFrameMain.isDestroyed`, `WebFrameMain.postMessage`, `WebFrameMain.printToPDF`, `WebFrameMain.reload`, `WebFrameMain.saveVideoFrameAs`, `WebFrameMain.send`, `WebFrameMain.detached`, `WebFrameMain.frames`, `WebFrameMain.framesInSubtree`, `WebFrameMain.frameToken`, `WebFrameMain.frameTreeNodeId`, `WebFrameMain.ipc`, `WebFrameMain.name`, `WebFrameMain.origin`, `WebFrameMain.osProcessId`, `WebFrameMain.parent`, `WebFrameMain.processId`, `WebFrameMain.routingId`, `WebFrameMain.top`, `WebFrameMain.url`, `WebFrameMain.visibilityState`
- `WebRequest`: `WebRequest.onBeforeRedirect`, `WebRequest.onBeforeRequest`, `WebRequest.onBeforeSendHeaders`, `WebRequest.onCompleted`, `WebRequest.onErrorOccurred`, `WebRequest.onHeadersReceived`, `WebRequest.onResponseStarted`, `WebRequest.onSendHeaders`
- `WebSocket`: `new WebSocket`, `WebSocket.close`, `WebSocket.send`, `WebSocket.binaryType`, `WebSocket.bufferedAmount`, `WebSocket.extensions`, `WebSocket.onclose`, `WebSocket.onerror`, `WebSocket.onmessage`, `WebSocket.onopen`, `WebSocket.protocol`, `WebSocket.readyState`, `WebSocket.url`, `WebSocket.CLOSED`, `WebSocket.CLOSING`, `WebSocket.CONNECTING`, `WebSocket.OPEN`
- `webUtils`: `webUtils.getPathForFile`
- `WebviewTag`: `WebviewTag.addEventListener`, `WebviewTag.removeEventListener`, `WebviewTag.adjustSelection`, `WebviewTag.canGoBack`, `WebviewTag.canGoForward`, `WebviewTag.canGoToOffset`, `WebviewTag.capturePage`, `WebviewTag.centerSelection`, `WebviewTag.clearHistory`, `WebviewTag.closeDevTools`, `WebviewTag.copy`, `WebviewTag.cut`, `WebviewTag.delete`, `WebviewTag.downloadURL`, `WebviewTag.executeJavaScript`, `WebviewTag.findInPage`, `WebviewTag.getTitle`, `WebviewTag.getURL`, `WebviewTag.getUserAgent`, `WebviewTag.getWebContentsId`, `WebviewTag.getZoomFactor`, `WebviewTag.getZoomLevel`, `WebviewTag.goBack`, `WebviewTag.goForward`, `WebviewTag.goToIndex`, `WebviewTag.goToOffset`, `WebviewTag.insertCSS`, `WebviewTag.insertText`, `WebviewTag.inspectElement`, `WebviewTag.inspectServiceWorker`, `WebviewTag.inspectSharedWorker`, `WebviewTag.isAudioMuted`, `WebviewTag.isCrashed`, `WebviewTag.isCurrentlyAudible`, `WebviewTag.isDevToolsFocused`, `WebviewTag.isDevToolsOpened`, `WebviewTag.isLoading`, `WebviewTag.isLoadingMainFrame`, `WebviewTag.isWaitingForResponse`, `WebviewTag.loadURL`, `WebviewTag.openDevTools`, `WebviewTag.paste`, `WebviewTag.pasteAndMatchStyle`, `WebviewTag.print`, `WebviewTag.printToPDF`, `WebviewTag.redo`, `WebviewTag.reload`, `WebviewTag.reloadIgnoringCache`, `WebviewTag.removeInsertedCSS`, `WebviewTag.replace`, `WebviewTag.replaceMisspelling`, `WebviewTag.scrollToBottom`, `WebviewTag.scrollToTop`, `WebviewTag.selectAll`, `WebviewTag.send`, `WebviewTag.sendInputEvent`, `WebviewTag.sendToFrame`, `WebviewTag.setAudioMuted`, `WebviewTag.setUserAgent`, `WebviewTag.setVisualZoomLevelLimits`, `WebviewTag.setZoomFactor`, `WebviewTag.setZoomLevel`, `WebviewTag.showDefinitionForSelection`, `WebviewTag.stop`, `WebviewTag.stopFindInPage`, `WebviewTag.undo`, `WebviewTag.unselect`, `WebviewTag.allowpopups`, `WebviewTag.disableblinkfeatures`, `WebviewTag.disablewebsecurity`, `WebviewTag.enableblinkfeatures`, `WebviewTag.httpreferrer`, `WebviewTag.nodeintegration`, `WebviewTag.nodeintegrationinsubframes`, `WebviewTag.partition`, `WebviewTag.plugins`, `WebviewTag.preload`, `WebviewTag.src`, `WebviewTag.useragent`, `WebviewTag.webpreferences`
