# Native features

Dominion calls macOS from TypeScript. This page compares its native features with Electron and Tauri, shows how to add one, and lists what has to be checked by hand. [PARITY.md](PARITY.md) lists each Electron API and what differs.

## Comparison

Sources: Electron 45.8.2, tauri-apps/tauri at c85537e, and the plugin table of tauri-apps/plugins-workspace at 8e51118, all read in December 2026. A name in the Tauri column is a plugin, "core" is Tauri itself. The Dominion column is about macOS, the only system these features run on so far.

"Not built" means there is no code in the repository. "Real host" means an automatic test in the real program, with hidden windows. "By hand" means the steps below, which nobody has gone through yet.

| Feature | Electron | Tauri | Dominion | Tested how |
| --- | --- | --- | --- | --- |
| Application and context menus | `Menu` | core | yes | Real host. On screen by hand |
| Menu bar item | `Tray` | core | yes | Real host. Mouse by hand |
| Global shortcuts | `globalShortcut` | global-shortcut | yes, without media keys | Real host. Key press by hand |
| Window size, limits, level, title bar, parents | `BrowserWindow` | core | yes | Real host |
| Window tabs, minimize, full screen, progress bar | `BrowserWindow` | core. Tabs only by identifier | yes | By hand |
| Show without focus, change the background color | `BrowserWindow` | color in core | yes | Fake core only, not in a window yet |
| Page zoom | `webContents.setZoomFactor`, zoom menu roles | core | yes, for each window by itself | Fake core only, not in a window yet |
| Window effects (vibrancy) | `BrowserWindow` | core | not built | |
| Remember window places | `windowStatePersistence` | window-state | not built | |
| Move windows to common places | no | positioner | `center` only | Real host |
| Displays | `screen` | core | yes | Real host, one set of displays |
| Light and dark | `nativeTheme` | core | yes | Real host |
| File and message dialogs | `dialog` | dialog | yes | Real host builds them. Shown by hand |
| Clipboard | `clipboard` | clipboard-manager: text, HTML, images | yes, with images, files and own formats | Real host, on a separate pasteboard |
| Open files and links, Trash | `shell` | opener, without Trash | yes | Refusals in the real host. The rest by hand |
| Images and icons | `nativeImage` | core | yes | Real host |
| Dock badge, bounce, menu | `app.dock` | core, without a menu | yes | Badge in the real host. The rest by hand |
| Notifications | `Notification` | notification, on phones also scheduled | title and body | Fake core only |
| HTTP and WebSocket | `net` | http, websocket | `fetch` and `WebSocket`. `net` is not built | Real host |
| Files | Node's `fs` | fs | text only | Fake core only |
| Updates | `autoUpdater` | updater | written, untested, switched off | Tests not built |
| One instance only | `app.requestSingleInstanceLock` | single-instance | not built | |
| Open the app by link or file | `open-url`, `open-file` | deep-link, core for files | not built | |
| Start at login | `app.setLoginItemSettings` | autostart | not built | |
| Encrypted secrets | `safeStorage` | stronghold | not built | |
| Sleep, lock and power events | `powerMonitor`, `powerSaveBlocker` | no | not built | |
| Child processes | Node, `utilityProcess` | shell | not built | |
| Own URL schemes for pages | `protocol` | core | not built | |
| Command line | `app.commandLine` | cli, with parsing | switches only | Real host |
| Relaunch | `app.relaunch` | core, process | yes | Real host, but not with a bundle |
| Key-value store | no | store | `localStorage` in pages | Not by these tests |
| Read and write bytes in files | Node's `fs` | fs | not built | |
| Preload script apart from the page | `contextIsolation` | isolation pattern | yes, see [ISOLATION.md](ISOLATION.md) | Real host |
| SQL, logging, uploads, localhost server | npm packages | sql, log, upload, localhost | no | |
| Screen capture | `desktopCapturer` | no | not built | |
| In-app purchases, Touch Bar, share menu | yes | no | not built | |

**Other systems.** Not applicable yet: Windows jump lists, thumbnail toolbars, overlay icons, shortcut links and app user model ids, and the Linux selection clipboard.

**Phones only.** Not applicable: Tauri's barcode-scanner, biometric, geolocation, haptics and nfc.

**What cannot work without Chromium.** DevTools and `webContents.debugger`, Chrome extensions, command line switches of Chromium, `<webview>`, `printToPDF` and `contentTracing` as Chromium makes them, its spelling checker, and any page that needs a complete browser. Pages run in Dominion's own renderer, so a website cannot be loaded in a window.

## Add a native feature

Write one TypeScript file. There is no compiler step, no second language and no list of permissions. This is a complete one:

```ts
import { objc, observe } from '@dominion/native'

const names = ['nominal', 'fair', 'serious', 'critical']
/** How hot the Mac is */
export const thermalState = (): string => names[objc.NSProcessInfo.processInfo().thermalState()]
/** Calls f when that changes. Returns a function that stops it. */
export const onThermalState = (f: (state: string) => void) =>
  observe('NSProcessInfoThermalStateDidChangeNotification', () => f(thermalState()))
```

Import it in the main process. A page has no access to native code, so give it what it needs over IPC, and check what it sends.

- **Methods.** `-[NSWindow setFrame:display:]` is `win.setFrame_display(rect, true)`. Strings, numbers, arrays and rectangles are converted. An `NSString` result is a JavaScript string, so it has no Objective-C methods. To write text to a file, make an `NSData`.
- **Errors.** Leave out a last `error:` argument, and a failure throws.
- **C functions.** `cfn('CGDisplayRotation', 'dI')`: the result, then the arguments, as Objective-C type encodings.
- **Callbacks.** `block`, `callback` for C function pointers, and `delegate` for objects that Cocoa calls. Keep a delegate in a variable: Cocoa usually does not.
- **Slow C functions.** `inBackground` runs one on another thread and gives a promise.

A wrong type in `cfn` or `block` can crash the app, as a wrong declaration in C would. Check it against the header. Methods need no types, because macOS knows them.

The same feature elsewhere:

| | Files to write | Languages | Build |
| --- | --- | --- | --- |
| Dominion | 1 | TypeScript | none |
| Electron, by its guide for Objective-C | `package.json`, `binding.gyp`, a header, the Objective-C++ file, the Node-API bridge, a JavaScript wrapper | Objective-C++, JavaScript | node-gyp or electron-rebuild, for each architecture |
| Tauri, as a plugin | `Cargo.toml`, the plugin and its commands, permission files, a JavaScript wrapper | Rust, TypeScript | cargo, for each architecture |

A Tauri app can also hold the command in its own Rust code, without a plugin.

## Automatic tests

```sh
cd packages/electron
node tests/native.test.ts <host binary>
```

This opens small apps with hidden windows in the real host. It takes no focus and uses a pasteboard of its own.

## Manual checks

```sh
cd packages/electron
python3 /private/tmp/claude-501/s/023718236988/scratchpad/on-v.py node tests/manual.ts <host binary>
```

The launcher in front moves the app's windows to AeroSpace workspace V, so go there. It is a temporary file. Without it the window opens on the current workspace.

A window called "Manual checks" opens. Everything that happens is printed in the terminal as `MANUAL …`. Go through the steps from top to bottom. Each says what should happen.

### Page

1. Click "Link to example.com". The browser opens it and the page stays.
2. Click "window.open example.org". The browser opens it.
3. Click `Copy "from the page"` and paste in another app. The text is `from the page`. This replaces your clipboard.

### Menus and hot key

4. Open any menu and hold it open. Note whether "page timer" in the window keeps counting. PARITY.md says it pauses, which is untested.
5. Click the gear in the menu bar: `tray click`. Double-click it: `tray double-click`. Right-click it: `tray right-click`, and a menu with "From the tray" opens. Choose it: `tray menu`.
6. Switch to another app and press Control+Option+Command+F9: `hot key`.

### Dialogs menu

7. "Open, as a sheet": the panel hangs from the window, and a list lets you pick Text or Images. Each limits the files you can choose. Choose two files: both paths are printed. `sheet-begin` and `sheet-end` are printed too.
8. "Open a folder": only folders can be chosen.
9. "Open, sync": the path is printed. Again with Cancel: `undefined`.
10. "Save": the name is `note.txt`. The path is printed and no file is written.
11. "Message, as a sheet", "Message" and "Message, sync": Return answers 0, Escape answers 1, "Later" answers 2. The first two also print the checkbox.
12. "Message that closes after 3 seconds": wait. It closes by itself with response 1.
13. "Error box": one alert with "Title" and "Content".

### Shell menu

14. "Open example.com", "Open a text file" (prints an empty text), "Show it in Finder", "Move it to the Trash" (`dominion.txt` is in the Trash), "Beep".

### This window menu

15. "Blur": the window goes behind the others.
16. "Bounce the Dock icon" and "Critical bounce": switch to another app within 3 seconds. The icon bounces once, or until 4 seconds have passed.
17. "Progress bar": a bar on the Dock icon for 4 seconds.
18. "Second window as a tab", then the other tab items.
19. Use the window's own buttons and drag it: minimize, restore, zoom, full screen, move and resize print `minimize`, `restore`, `maximize`, `unmaximize`, `enter-full-screen`, `leave-full-screen`, `moved` and `resized`.

### App menu

20. "Hide, and show after 3 seconds": the window comes back.
21. "Take the focus": switch to another app within 3 seconds. This one comes to the front. `did-resign-active` and `did-become-active` are printed.
22. "About panel" and "Emoji panel": each opens.
23. "Dock icon and menu": the icon is a warning sign. Right-click it and choose "From the Dock": `Dock menu`.
24. "Recent document": a list with `dominion.txt`, then an empty one.

### Edit menu

25. In any app with a text field: select, cut, copy, paste, undo and redo from the menu. `webContents.cut()` and the others use the same actions.

### Any app with a page that scrolls and a text field

26. In System Settings > Appearance, switch "Show scroll bars" between "When scrolling" and "Always". The open window changes at once. With "Always" the bar takes 15 points and the page gets narrower. With "When scrolling" it lies over the page and fades. Then set it back.
27. Select text on the page, press Command+C and paste in another app. The same with Edit > Copy. This replaces your clipboard.
28. Copy text in another app and paste it into a field with Command+V, then with Edit > Paste. It goes in once each time.
29. Copy a password from a password manager and press Command+V with no field focused: the page gets no `paste` event. With a field focused it is pasted.
