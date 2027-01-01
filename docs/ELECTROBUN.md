# Matching Electrobun

Dominion's desktop layer follows Electrobun's features and folders, with Blood in the place of Zig, C++ and Objective-C. macOS arm64 only. Reference source: Electrobun `9affed6`, Cottontail `c69ff4c`, `bloodhq/quickjs` `a5958dc`.

## Electron compatibility

The shipping adapter lives in [package/src/electron](../package/src/electron). The declaration file under `packages/electron` supplies names to `members.mjs`. Its generated list includes methods that throw, unsupported events and methods with partial option support. It measures API shape. The older renderer's `docs/PARITY.md` does not describe the shipping adapter.

[Electrobun](https://docs.electrobun.dev/electrobun/guides/what-is-electrobun/) normally uses the system WebView and also offers an optional Chromium engine. Dominion uses macOS WebKit and Cottontail. Keep the behaviors applications depend on at this boundary.

| App behavior | What Dominion does | Remaining gap |
|---|---|---|
| [Navigation history](https://www.electronjs.org/docs/latest/api/navigation-history) | Reads the active index, length and entries from WebKit and follows indexes and offsets. Page-created entries and a changed forward path count too. | No history removal, clear, restoration or Chromium page state. |
| [WebContents](https://www.electronjs.org/docs/latest/api/web-contents) | Stops loading in WebKit, reloads from origin, queries inspector visibility and returns PDF and PNG bytes in memory. A capture rectangle uses view coordinates. | WebKit chooses PDF layout. Capture rectangles must fit the view. Inspector visibility depends on WebKit exposing its inspector. |
| [Dialogs](https://www.electronjs.org/docs/latest/api/dialog) | Async file panels can stand alone or attach to a parent. A parented message box supports abort. The save panel supports a custom name label and tag visibility. | Visible interaction needs a Mac UI check. Security-scoped bookmarks are unsupported. |
| [Message ports](https://www.electronjs.org/docs/latest/api/message-port-main) | Main-process messages own a snapshot at send time. Queued messages, transferred ports and close events preserve delivery order. | Port transfer between the main process and a page or utility process is still missing. |
| [Window controls](https://www.electronjs.org/docs/latest/api/base-window) | AppKit supplies movement, shadow, opacity, close, minimize, resize, document edits and the represented file. | Animated bounds changes, kiosk mode and separate maximize policy remain unsupported. |
| Views and sessions | Use `WebContentsView` for embedded content. A session can set a fixed proxy. | Moving an attached view between windows and multiple proxies are unsupported. |

Prioritize view lifetime, cancellation, permissions and cross-process delivery before adding more names. Leave Chromium tracing, DevTools target IDs and Chrome-specific internals unsupported where WebKit has no equivalent. The adapter reports unsupported members with `ERR_DOMINION_NOT_IMPLEMENTED`.

## Folders

```
package/                    a Blood workspace of its own
  src/platform              services: what core asks of the system, one per feature. No code
  src/native/macos          those services on macOS (`platform_mac`). Blood only
  src/native/fake           those services in memory, for tests (`platform_fake`)
  src/core                  Electrobun's core functions, by the same names, JSON in and out
  src/launcher              the program: engine + core + a platform. `dominion` is real, `dominion-headless` uses the fake
  src/extractor             self-extracting bundles, installer, binary patches
  src/cli                   build, bundle, sign, dev
  src/preload  src/browser  code that runs in pages (TypeScript)
  src/shared                RPC and types used by both sides (TypeScript)
  src/sdks/main             the main-process SDK (TypeScript), same exports as Electrobun's
  src/ui-core               our own renderer: layout, painting, input, canvas
  vendors/objc              Blood's objc package. Local, because only local packages may touch raw memory
  parity                    the manifest of Electrobun's exports, and its generator
cottontail/                 the JavaScript runtime, a Blood workspace of its own
  vendors/quickjs           bloodhq/quickjs at its pinned commit with patches/ applied
kitchen/  templates/        test app and starters
```

## One feature, five files

`dock` is the example. Copy its shape.

- `src/platform/dock.blood`: `service Dock`.
- `src/native/fake/dock.blood` keeps the legacy headless program compatible with the service interface.
- `src/native/macos/dock.blood`: the layer that calls AppKit through `extern service`s with `@objc("selector:")`. Handles are `Id`, `Class` and `Sel` from `handle.blood`.
- `src/core/dock.blood`: `pub fn dock(name, args: std.json.Cursor) -> Option<str>`. It answers None for names that aren't its own. Checks and state rules belong here, not in the macOS file, so the fake exercises them.
- Test the result an application can observe. Put a cross-layer test in the launcher when it needs both core and a macOS service.

Core keeps its own state in structs passed as `mut`. Failures answer JSON with Electrobun's status name, never a trap.

**Callbacks.** Blood has no globals, so a callback can't reach state. It provides `Rt` itself and calls `post(json)`, which leaves the event in a mailbox. The loop reads it with `platform.Events.next()`. `mailbox_tests.blood` has a class defined in Blood that Objective-C calls. A callback that must answer at once (a navigation decision) reads what it needs from an associated object that core filled beforehand.

## JavaScript and core

Cottontail has a service, `cottontail.Extension`, through which the launcher adds one internal module, `dominion:core`:

```ts
call(name: string, args?: object): any                          // JSON both ways, synchronous
bytes(name: string, args: object, data?: Uint8Array): Uint8Array // for images and patches
onEvent(handler: (event: { type: string }) => void): void
```

The SDK's `proc/native.ts` uses only this. JavaScript, core and AppKit share the main thread. The launcher's loop runs one turn of Cottontail, then waits in NSApplication until an event, a timer or a finished background operation.

## Testing a change

From the repository root, `mise install` selects the pinned [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28) toolchain. Use `mise exec -- blood` in a shell that still resolves an older copy. Install the root development tools with `pnpm install --frozen-lockfile --ignore-scripts --filter dominion-workspace`.

- `pnpm test:unit` runs only `package/src/**/*.unit.test.ts` in Vitest. Use this for portable TypeScript behavior such as listener order, message snapshots and transport options. `pnpm test:unit messageChannel` selects one file.
- `mise exec -- blood test -k 'frames of every size'` checks the native codec. Use a focused filter for a Blood service, parser or launcher change.
- `pnpm test:boundary --list` lists the macOS and core cases tagged `@tag("boundary")`. `pnpm test:boundary` runs them. They use detached WebKit views, an unshown AppKit window, a local socket and launcher services. For one case use `pnpm test:boundary -k 'the owner collects PDF'`.
- After changing the renderer script or its imports, run `node package/src/electron/build.mjs` and the tagged Electron preload test. This checks the script WebKit executes.
- Use `mise exec -- blood check` at the root for workspace and capability changes. The shared desktop services live in `ui_desk`. Each executable grants its own host capabilities.

No test above starts the app. Keep new tests on public results, error outcomes and event order. Use the actual runtime on each side of an integration. Existing suites using `dominion-headless` exercise a simulated platform. They cannot establish native behavior. Visible sheets, focus changes and permission prompts require separate interactive checks.

## Building what ships

`package/release/build.sh OUT` builds the four programs in about three minutes, the launcher from a profile of its own work. `docs/SPEED.md` has the numbers. During development a plain `blood build launcher.main.main` does.

## A framework's server in the main process

Server rendering and server functions need a server. An Electron app has Node in its main process and gives the framework's request handler to `protocol.handle`. An Electrobun app has Bun and starts `Bun.serve` on 127.0.0.1. Neither has a feature for it. Dominion does it Electron's way, so no port is open, and the app doesn't wire it. The view names its server in `dominion.config.ts`:

```ts
build: { main: "src/main/index.ts", views: { main: { root: ".", output: "dist/client", server: "dist/server/server.js" } } },
```

and the main script opens `app://main/`. The build puts a script before the app's own one that makes `app` a scheme for pages and gives each such view's requests to its server. A request for a file of the client's build gets the file, every other one goes to the server. The `tanstack-start` template is built this way, and `package/checks/server.sh` runs it. For another scheme, `serve` from `dominion/server` is the handler to give to `protocol.handle`.

What makes a server build run in Cottontail, which has no Node:

- The app's build (`package/src/config/build.mjs`) builds the views first, so the main script can import what the framework wrote beside its pages.
- In the main script, `node:async_hooks`, `node:buffer` and `node:stream` are the stand-ins in `package/src/sdks/main/node/`, `react-dom/server` is React's renderer for web streams, and a `process` with an empty `env` exists.
- The server sees `http://localhost` in place of `app://start`, in the address and in the `Origin` and `Referer` of the app's own pages. An address with a custom scheme has no origin, and frameworks refuse server functions called from another origin.

Limits. `AsyncLocalStorage` cannot follow promises here, so `serve` answers one request at a time and reads a streamed answer to its end before the page gets it: there is no streaming to the page. Other Node modules are still refused. Only TanStack Start with React was tried.

## Known limits

### The backend's JavaScript stands still while AppKit keeps the main thread

JavaScript runs only in `rt.turn()`, which the loop in `src/launcher/main.blood` calls between two calls of `app_turn` (`src/native/macos/app.blood`). While AppKit runs a loop of its own inside either of them, no timer, promise, event handler or RPC answer of the backend runs. Pages live in WebKit's own processes and go on, but whatever they ask the backend waits. Events queue up and arrive afterwards, in order.

Inside the JavaScript call itself, so the call returns only when the user is done:

- Synchronous open, save and message dialogs, the SDK's message box and an Electron message box without a parent still use `runModal` in `src/native/macos/dialogs.blood`.
- The native renderer's open and save panels, alerts and popup menus: `src/ui-core/desk/desk.blood`. The renderer shares the loop with the script.

Inside `app_turn`:

- An open context, tray or application menu. The Dock shows the Dock menu itself, and whether that holds the app is unknown. `menu-will-show`, `menu-will-close` and the end of a popup reach JavaScript together, after the menu has closed. That is why Electron's `Menu.closePopup` throws.
- Resizing a window by its edge, and controls that follow the mouse themselves, such as native sliders and scroll bars. AppKit handles these inside `sendEvent:` until the button is released. `resize` events arrive after that.

Parented asynchronous dialogs, the page's file input picker and printing use sheets. Unparented asynchronous file dialogs use AppKit's completion handler. Moving a window from a page uses `performWindowDragWithEvent:`; whether that call, or dragging a title bar, holds the loop is unknown.

What this rests on: which calls are made, and where, comes from reading the files named here. That AppKit blocks in them, and that pages go on meanwhile, is general knowledge of AppKit and WebKit that wasn't looked up or measured. Nothing was tried with a visible menu, dialog or window. Tested on macOS without showing anything: a menu's delegate posts its open and close events, and a context menu whose window is gone still reports its end.

Two areas remain.

1. For `app_turn`: also run a turn of the script from a run loop source or timer that is registered for `NSEventTrackingRunLoopMode` and `NSModalPanelRunLoopMode`, in the way `watch` in `src/native/macos/webview_host.blood` already does for the pages' sockets. The script isn't on the stack there, so the turn is safe if it can't start inside another one. This needs a guard in the launcher, and a test that closes windows and quits from inside such a turn. `closePopup` can then use `cancelTracking`.
2. The native renderer still runs its own modal dialogs. A nested runtime turn cannot run while the caller's JavaScript is on the stack. Electron's synchronous functions intentionally block.

## Rules for everyone working here

1. Work in your own copy, `rsync`ed from `package/` or `cottontail/` into the scratch folder. Copy back only your own files, only when `blood check` and `blood test` pass together with everyone else's current files. A syntax error in one file stops the whole workspace for everybody.
2. No C, Objective-C, C++ or Zig source of our own.
3. No windows, no Chromium, no GPU work, unless main says so. Creating `NSApplication` in a test is fine; anything that shows, activates, asks for permission, or changes the clipboard, login items, keychain or system settings is not.
4. A test that only runs the fake doesn't prove the macOS file. Say so when you report. Where it's safe, add a macOS test without a window.
5. The user's hooks are final. If a command is blocked, stop, drop that step and report it. Don't reach the same result another way.
6. Pages never get the backend's environment. Only `VITE_*` values at build time.
7. Electrobun is MIT. Ported TypeScript keeps its notice in `package/NOTICE.md`.

## Known gaps on 30 December 2026

- See [Electron compatibility](#electron-compatibility) for the behaviors still missing.
- Context isolation: eight holes were found and fixed by an attack from a second agent. It had no outside security review. The checks on a page's address, on late titles and on opening local files were tested on the fake system only. An element inside a page's shadow tree can't cross `contextBridge`; it throws.
- Not tested for real: the keychain, notifications, the general clipboard, login items, global shortcuts, Trash, visible menus, trays and dialogs, a real click in an Electron window, canvas, WebGL and WebGPU on the GPU, and a Developer ID signature with notarization.
- `ui_view`: in 1 of 995 random pages, adding a text and scrolling its box in the same batch gave another node order than a layout from scratch. Cause unknown.
- JavaScript's Warren test "live Show fallback isolates branch bindings" failed once at 08:53 and in none of 40 later runs. Cause unknown.
