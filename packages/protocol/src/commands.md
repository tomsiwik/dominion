# Core commands

`call` messages. The electron package sends them and `crates/dominion` answers. Unknown names reply `ERR_DOMINION_NOT_IMPLEMENTED`.

| Command | Arguments | Reply |
| --- | --- | --- |
| `window.create` | `{id, title, width, height, minWidth?, minHeight?, x?, y?, show, frame, alwaysOnTop, backgroundColor?}` | `null` |
| `window.load` | `{id, page, preload?, isolate?, query?, hash?}`. `page` is a key of `pages` in dominion.json. Creates the window's context. With `isolate: true` the preload script gets a context of its own, see below | `null` |
| `window.close`, `.destroy`, `.hide`, `.focus`, `.minimize`, `.maximize` | `{id}` | `null` |
| `window.fullscreen` | `{id, on}` | `null` |
| `window.setTitle` | `{id, title}` | `null` |
| `window.setSize` | `{id, width, height}` | `null` |
| `window.show` | `{id, inactive?}`. With `inactive: true` the window appears without becoming the key window or activating the app | `null` |
| `window.setZoom` | `{id, factor}`, from 0.25 to 5; other values become the nearest of these. Scales the page as a browser's zoom does: `info.width`, `info.height`, `info.scale`, positions and rects follow, and the page gets `window:resize`. Lasts through `window.load` | `null` |
| `window.setBackground` | `{id, color}`, a color as for `backgroundColor` | `null` |
| `window.preventClose` | `{id, on}`. While on, closing sends `window:close` and leaves the window open | `null` |
| `app.quit`, `app.exit` | `{code?}` | `null` |
| `app.setBadge` | `{text}` | `null` |
| `dialog.open` | `{title?, defaultPath?, files, directories, multiple, extensions?}` | `string[]`, or `null` if canceled |
| `dialog.save` | `{title?, defaultPath?, extensions?}` | `string` or `null` |
| `dialog.message` | `{type, title?, message, detail?, buttons, defaultId, cancelId}` | `number` |
| `shell.openExternal` | `{url}` | `null` |
| `shell.showItem` | `{path}` | `null` |
| `clipboard.readText`, `clipboard.writeText` | `{}`, `{text}` | `string`, `null` |
| `notification.show` | `{title, body}` | `null` |
| `fs.readText`, `fs.writeText`, `fs.exists`, `fs.readDir` | `{path}`, `{path, text}` | `string`, `null`, `boolean`, `string[]` |

## What pages may call

A window's context may call only the commands below. The core refuses the rest with `ERR_ACCESS_DENIED`, before reading their arguments. Everything else goes through main by IPC, as in Electron. The core takes the caller from the context that sent the message, never from the message.

| Command | Arguments | Reply |
| --- | --- | --- |
| `storage.save` | `{data}`: all of localStorage. The core picks the file | `null` |
| `clipboard.writeText` | `{text}`. Only while a click, a key press, `copy` or `cut` is being handled | `null` |
| `menu.popup` | `{id, x, y, items}`. Only for its own window | index or `null` |
| `window.close`, `window.setTitle` | As above. Only for its own window, for `window.close()` and `document.title` | `null` |

A window may `post` only to context 0.

The electron package picks window ids. `query` (`"?a=1"`) and `hash` (`"#top"`) reach the window's context as `info.query` and `info.hash`, and end up in its `location`.

## Isolated preload scripts

`window.load` with `preload` and `isolate: true` makes two contexts for the window, in this order:

1. The page's context, and runtime.js in it.
2. The preload script's context, runtime.js in it, then the preload script. If it throws, the page still runs, as in Electron.
3. The page's script.

- Both have the window's id as `ctx`. The core knows them apart by the native context a message comes from.
- Replies and timers go to the context that asked. Core events, `ui` and `raf` go to the page only.
- Commands from the preload script pass the same list as the page's, above. `ops` and `raf` from it are dropped.
- Loading again or closing the window ends both, and what either had queued is dropped. `cross` then gives `null`.
- Without `isolate` the preload script runs in the page's context.

