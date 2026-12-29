# State machines

A lifecycle is explicit here when it is one named value (a Blood `enum`, or in TypeScript one `state` field with a tagged union) and changes through one transition function that lists every legal step. A step that isn't listed changes nothing. What belongs to a state travels inside it, so a meaningless combination can't be written down. `Swap` in `package/src/cli/update.blood` is the example to copy.

On 29 December 2026 six read-only searches listed 141 lifecycles that were spread over flags, nullable fields, membership in several maps, or files on disk. After two rounds about 96 are explicit, about 21 more had their fault fixed without a new type, 16 were read again and are one value already, and the rest are open. The counts are approximate: some findings became two machines and some machines cover several findings. Each converted one has a test of its transition function; each fixed fault has a test that failed before the fix, unless noted.

The findings came from reading. Where a finding was wrong, it says so below.

## Explicit now

### Command line and launcher

| What | State and transition | Fault it had |
|---|---|---|
| Update swap | `Swap`, `Went`, `Swap.after` in `package/src/cli/update.blood`. `swap.json` holds the state, written whole before each step | The old app was deleted when it could not be put back. A failed wait ended silently. "Success" stayed recorded with the old app in place |
| What the launcher was started for | `Start`, `Launch`, `start` in `package/src/launcher/host.blood` | An empty script name ended with code 1 and no message |
| The launcher's main loop | `Run`, `Quit`, `Came`, `Run.after` in `launcher/host.blood`; `run` in `launcher/main.blood` holds that one value | A request to quit that the renderer refused was remembered until the renderer ended. The launcher sees no refusal, so it takes "the renderer rests without ending" for one |
| `dominion dev` | `Dev`, `DevSaw`, `Dev.after` in `cli/command.blood` | An app that crashed at start ended dev like a quit |
| Sidecar watcher | `Watch`, `Gone`, `Watch.after` in `cli/supervise.blood` | none |
| Waiting page input | `Heard`, `Step`, `Heard.after` in `launcher/pages.blood` | Input was never offered again after a listener threw |

Fixed without a new type: a release checks that the bundle and the config are the same build, each channel has its own list of releases and a damaged list is an error (`cli/release.blood`); a key file that could not be written is removed; a failed `init` leaves no folder (`cli/command.blood`); leftovers that can't be removed no longer fail a good install (`cli/install.blood`); a prepared update that was changed is removed, so it is not called ready; the headless runner takes core's exit code like the launcher; the install record is one of four things (`Record`, `record_of` in `cli/record.blood`), and an app reached through a link no longer keeps its old version there; a bundle is built beside its place and renamed, so a failed one leaves no half app.

### Core and native (`package/src/core`)

| What | State and transition | Fault it had |
|---|---|---|
| Main document of a view | `Load`, `Load.step` in `webview_lifecycle.blood`. It was kept four times | A refused main-frame answer left the view loading for good. After a crash no lifecycle events came back |
| What a view may do | `Restriction`, `Restriction.step` in `webview_registry.blood` | A second isolate, or a policy after an isolate, left core and WebKit disagreeing |
| Questions to the app, and scheme answers | `Question`, `Step.after` in `webview_questions.blood` | An answer of the wrong kind or out of order reached WebKit, or left a request open |
| Permissions for the next view | `NextView` in `webview_registry.blood` | A page's tag took the schemes the app had set for its own next view |
| Updater | `Course`, `Course.after` in `updater.blood` | A waiting check started while the helper took over |
| Launch queue | `Reader`, `Reader.after` in `launch.blood` | A URL was lost when the queue was full although it goes straight out |
| Files dragged out | `DragOut`, `DragOut.after` in `file_drag.blood` | Entries of closed views stayed |
| Parent and modal child | `Owner` in `windows.blood` | A closed modal child still blocked a new one |
| Downloads | `DownloadState.step` in `webview_downloads.blood` | none |
| Page socket | `Link`, `Link.after` in `webview_transport.blood` | 256 silent local clients kept every page out |
| Quitting | `Ending`, `Ending.after` in `lifecycle.blood` | none |
| Policy handshake | `Proof`, `Proof.after` in `webview_registry.blood` | none |
| Tray menu, single instance, notification permission | `TrayShown` (`tray.blood`), `Claim` (`instance.blood`), `Permit` (`notifications.blood`) | none |
| Save panel, sidecars, wake for page messages | `Save` (`save_as.blood`), `Pool` (`sidecars.blood`), `HostWake` (`host_queue.blood`) | none |
| Insights | `Gathering` and `Delivery` in `insights.blood` | none |
| WebKit's questions, natively | `Waits`, `Told`, `Waits.after`, `takes` in `native/macos/webview_class.blood` | An answer of the wrong kind made WebKit throw and ended the program |
| Cookie and storage waits | `Wait`, `Wait.after` in `native/macos/webviews.blood` | An answer after the timeout was kept for good (read, not seen) |

### Electron layer (`package/src/electron`)

| What | State and transition | Fault it had |
|---|---|---|
| Quit | `AppQuit`, `appQuitAfter` in `app.ts`; `Quit`, `quitAfter` in `sdks/main/proc/quit.ts` | Cmd-Q with no window never ended the program. `#quitting` could stick. `preventDefault` plus `destroy` in 'close' cancelled the quit |
| autoUpdater | `Update`, `updateAfter` in `autoUpdater.ts`; `QuitAsk` in `sdks/main/core/UpdaterClient.ts` | `quitAndInstall()` never installed |
| A page: load, whose navigation, script jobs, attach | `Page`, `Doc`, `pageAfter` in `webContents.ts` | `loadURL(B)` during A rejected B. A load started in did-finish-load was settled by the old one. Scripts ran in the old document or never settled |
| Window life | `Life`, `lifeAfter` in `window.ts` | A constructor that threw left a window that blocked quitting |
| A view's place | `Seat`, `seatAfter` in `window.ts` | A removed view never ended. A refused move still changed the tree |
| Utility process output | `Flow`, `flowAfter` in `utilityProcess.ts` | A listener that threw cut the child off. Waiting chunks were lost |
| Net request | `Sending`, `sendingAfter` in `net.ts` | 'close' came twice |
| Download item | `Download`, `downloadAfter` in `session.ts` | A cancel in 'will-download' was accepted anyway. A page that went left its downloads "progressing" |
| Scheme request | `Asked`, `askedAfter` in `protocol.ts` | A handler was never told that its page left, and was held for ever |
| Context menus | `Popup`, `popupAfter` in `menu.ts` | A click in the first of two popups was lost |
| Tray, a side of a message channel | `Shown`, `shownAfter` in `tray.ts`; `Hold`, `holdAfter` in `messageChannel.ts` | none |

Fixed without a new type: `whenReady()` resolves when a 'ready' listener throws; a port sent to nobody is closed; observers start on `prependListener` too; a replaced notification hears 'close'; a commit sends 'blur'; an IPC call that can't be decoded gets an answer.

### SDK and pages (`package/src/sdks/main`, `shared`, `browser`, `preload`)

| What | State and transition | Fault it had |
|---|---|---|
| The three page tags | `TagLife`, `tagStep` in `preload/tagLife.ts` | A tag removed while its view was made left a native view behind. A failed start queued `loadHTML` for ever |
| Drag-region mirrors | `SourceState`, `sourceStep` in `preload/dragRegions.ts` | A stylesheet taken out and put back lost its drag regions |
| Window close | `WindowLife`, `windowLifeStep` in `sdks/main/core/windowLife.ts` | A handler that threw kept the window, or leaked it |
| Page-to-host socket | `HostLink`, `hostLinkStep` in `browser/hostLink.ts` | Messages changed order when the socket closed or failed |
| RPC requests | `RequestWait`, `requestStep` in `shared/rpc.ts` | A request to a removed view never settled |
| Reactive memo | `MemoState`, `memoStep` in `shared/warren/reactive.ts` | A memo that threw froze everything that read it |
| Tray, Insights, display observer, downloads, WebGPU context | `TrayLife`, `InsightsState`, `DisplayWatch`, `TransferState`, `ContextPhase` | A removed tray came back. Insights started a second clock |
| The page's key | `Cipher`, `cipherStep` in `preload/encryption.ts` | An encrypted frame that came before the key was imported was dropped |
| BrowserView life | `ViewLife`, `viewLifeStep` in `sdks/main/core/BrowserView.ts` | A transport that threw in `remove()` left the native view for good |
| Observers, overlay sync, launch events, updater client | `Watch` (`proc/systemObserver.ts`), `Feed` (`proc/webviewLifecycle.ts`), `OverlaySync` (`preload/overlaySync.ts`), `LaunchSource` (`proc/launch.ts`), `ClientLife` (`core/UpdaterClient.ts`) | none |
| Warren's flush | `Flush`, `flushAfter` in `shared/warren/reactive.ts` | none |

Fixed without a new type: the page's internal RPC gate can't stay shut; a row whose render throws leaves nothing behind; `prependListener` goes through an `on` that a subclass overrides.

### Own renderer (`package/src/ui-core`, `sdks/main/ui`)

| What | State and transition | Fault it had |
|---|---|---|
| Clipboard steps | `Turn`, `turnAfter` in `sdks/main/ui/renderer.ts`; `Clipped`, `Step.after` in `view/clip.blood` | In views of `createUI`, cut deleted nothing and paste inserted nothing |
| A canvas's picture | `Picture`, `Picture.after` in `gfx/canvas.blood` | A canvas drawn while off screen showed its old picture |
| Asked selection | `Chosen`, `Chosen.after` in `view/input.blood` | A selection for one field landed in another |
| Sync answer | `Reply`, `Reply.after` in `view/api.blood` | The same request sent again had its ops dropped |
| Pointer press | `Press`, `Press.after` in `view/input.blood` | A second button during a bar drag made a click |
| Image | `Load`, `Load.after` in `view/tree.blood` | A late answer for an old source set the new image's size |
| Layer effects | `Dress`, `dress_after` in `view/paint.blood` | A removed filter or mask stayed |
| Window, UI object, document buffer | `Life` in `host/core.blood`, `state` in `sdks/main/ui/index.ts`, `DocumentState` in `sdks/main/ui/document.ts` | Commands after `dispose()` piled up |
| A native callback | `Hold`, `Hold.after` in `bridge/calls.blood` | A callback freed while it was called crashed |
| Network request | `Stage`, `Stage.after` in `js/net.blood` | none |
| What a page owes the screen | `Owed`, `Owed.after` in `view/tree.blood` | none |

Fixed without a new type: a node that ends leaves its parent, its children and the scrolled list; the keyboard leaves a field that ends; a page's timers end with it (they kept an app without windows running, and reached the window's next page); `<electrobun-ui>` mounts, because a view that a page's tag made now gets its object, and its mount ends within 250 ms of the tag going. The headless program has a fake field with a selection and a fake clipboard in memory, so cut and paste are tested end to end.

### JavaScript runtime (`cottontail/src`)

| What | State and transition | Fault it had |
|---|---|---|
| HTTP exchange | `Stand`, `Stand.after`, `Frame` in `runtime/http.blood` | A connection that failed between two reads left the reader waiting for ever |
| Content decoding | `Coding.Deflate(Vec<u8>)` | A deflate body in several pieces gave raw bytes |
| Event loop | `Life`, `Life.after` in `runtime/state.blood` | Timers that were always due kept files and sockets waiting |
| `tee` | `TEE` table in `js/streams.js` | Two reads on one branch hung |
| WebSocket | one `#state`, `after` in `js/websocket.js` | Bad close frames counted as clean |
| Body | `bodyAfter` in `js/fetch.js` | A body was "used" after a refused read |
| Writable and readable streams | `writableAfter`, `readableAfter` in `js/streams.js` | An abort ran while a write was under way |
| Connection, idle pool, child, timers, TextDecoder | `Link` (`net.blood`), `Owner.Idle`, `Fate` (`process.blood`), `Repeat`, `#carry` | Dead idle connections filled the pool. A child whose status could not be taken reported exit 0 |
| TransformStream | `transformAfter` in `js/streams.js` | `terminate()` inside `flush` made the close fail |
| `pipeTo` | `pipeAfter` in `js/streams.js` | An abort during the final close failed a pipe that had written everything |
| Globals that load late | `lazy` in `js/bootstrap.js` | A global that a script replaced or deleted was put back |
| Native promises, a child's pipe, background jobs | `Promised` and `Pool` in `runtime/state.blood`, `Pipe` in `runtime/process.blood` | A promise settled twice was counted twice |

`cottontail/DIFFERENCES.md` lists the behaviour that changed.

## Findings that were wrong

- A TCP socket's `closed` "never settles": it does, at the next read. Reading is on demand by design.
- "Second-instance entries never leave the launch queue" and "a refused push cancels a live download": both by design, and tests say so.
- "After a renderer crash nothing settles" in the Electron layer: the load was already rejected; only scripts hung.

## Read again and left: one value already

Electron: the schemes a view knows, window mode, visibility (asks core each time), global shortcuts. Core: output jobs, the wake for file drops. Runtime: fetch abort, `run()` with a timeout, iterators. Renderer: workers (two one-way facts of two parties), text selection, GPU encoders, WebGPU's `mapState`. SDK: the host-to-page queue, output jobs, save dialogs and file drags, policy sessions, appearance and power, the sidecar channel.

## Open

Faults here are read, not proven.

**Needs a visible window to test.** Full screen and its buttons, native parent and sheet, the native download record, mouse press and window drag (`native/macos/window_class.blood`, `webview_class.blood`). Compositor animations under a culled ancestor, the refresh request when a view leaves its window, IME composition, secure input when a password field is shown as text (`ui-core/macos/field.blood`: a test would switch on secure input for the whole system).

**Needs a signing identity.** `dominion sign PATH` signs only the outer app and takes its entitlements from the current project. `bundle --installer` never notarizes the installer.

**Needs a decision.**
- `dominion/server` answers one request at a time, so an answer that never ends (server-sent events) holds every later request. That follows from the `AsyncLocalStorage` stand-in, which can't follow promises.
- The updater client stops polling after one failed poll until the next call, and its `shutdown` has no caller.
- `new Request(req)` doesn't use up the source's body; `clone()` and `fetch(req)` build on that.

**Small, known.**
- Core tells nobody when a page removes a GPU or UI tag; the SDK polls. `remove_gpu_view` in `core/wgpu.blood` could send an event.
- Core has no event for a page that cancels a scheme request, so a handler hears of it at its next write.
- The launcher infers a refused quit; `ui-core/host` could say it.
- `packages/dom/src/dom.ts` should send the blur itself when a focused element is removed.
- An unheard 'error' of `net.request` can't be tested: an unhandled rejection ends the runtime.
- `wait_any` in `cli/supervise.blood` never closes its kqueue; the installer's folder is built in place.
- The JavaScriptCore engine's turn protocol and module load (its package has no test command); the page's GPU view in `launcher/pages.blood`; the release build script.

## Checks on the final code

`blood test` for the whole workspace: 712 passed. Runtime: 14 of 14 upstream files, all 13 files of `tests-dominion`. SDK suite 403 passed, six runs; Electron suite 93 passed, three runs; parity exit 0; build test 5 ok. `server.sh` ok, `update.sh` 28 ok (a real self-update, twice), `pages.mjs` 9 ok, `apps.sh` 2 ok, `ui.sh` hidden 9 ok, `window.sh` 16 ok.

The SDK's test runner gives each test its own turn: Warren postpones updates once a turn has used 8 ms, and tests that shared a turn failed now and then.
