# A separate preload script, and custom protocols in pages

Part 1 is built as option C and is the default. The contract is in packages/protocol, and packages/electron/tests/apps/isolate.ts attacks it from a page in the real host. Part 2 is a proposal, and nothing of it is built.

# 1. A preload script with its own globals

## Why

Without isolation the preload script runs in the page's JavaScript context. `contextBridge` copies and freezes what it exposes, but both sides share `globalThis`, `Object.prototype` and every other built-in. That is still so with `webPreferences.contextIsolation: false`.

Separate globals alone are not enough. Every page holds `__dominion.send`, which can post to the main process with one line:

```js
__dominion.send(JSON.stringify({ k: 'post', to: 0, d: { t: 'ipc', c: 'secret', a: ['…'] } }))
```

In Electron a page can only use the channels its preload script offers. So the core tells main which script sent a message, and main refuses IPC from pages. It also refuses it from windows without a preload script. Only `contextIsolation: false` lets a page use IPC.

## What a preload script must still watch

- **Calls.** A page can call any function it was given, with any values. Check them, as in Electron.
- **Events.** A page can call a preload script's DOM listeners with a made-up event, or dispatch one itself. Do not take an event as proof that the user did something.
- **Messages.** Treat `event.data` of a `message` event as input from the page. `event.source === window` and `event.origin` are the same for both sides, so they do not prove who sent it. The data is a copy, so it cannot change after you checked it.
- **The DOM.** What the preload script reads from the page can be false.

Differences from Electron:
- A page cannot pass an element or an event to an exposed function. It gets "An object could not be cloned". The preload side cannot tell a real element from a forged one. Pass an id or a selector instead, and let the preload script find the element in its own `document`. From an event, pass the values it needs as plain data. The other direction works: a function of the preload script can return an element or an event to the page.
- `window.postMessage` reaches the `message` listeners of both sides, as in Electron. A `MessagePort` in it goes to the other side only, and the sender's own copy has `null` there. In Electron both sides can use it.
- A `message` event that the page makes itself and sends with `dispatchEvent` does not reach the preload script.
- One Vite setting, `vessel({ contextIsolation: false })`, covers the whole app.

## Ports

A `MessagePort` is a permission to talk to whoever has the other end. Electron's patterns work: `MessageChannelMain`, `webContents.postMessage`, `ipcRenderer.postMessage`, and a preload script that hands a port to its page with `window.postMessage(message, '*', [port])`. The page can then talk to main, or to another window, without going through the preload script.

- Main keeps the table of all ports that leave a script (packages/electron/src/main/ports.ts). A port belongs to one script of one window, for one load. The core says which script a message comes from.
- A port's name counts only in its owner's table. Guessing it, or knowing the name of another script's port, gives nothing. A transfer gives the port a new random name.
- Messages that a script received but has not handled move along with a transferred port, in order and once. Main keeps its own copy of each until the runtime reports it as handled, so the old owner never hands over text. Only the owner's reports count.
- Closing or loading a window closes its ports, and the other ends get `close`.
- Until `start()`, main keeps at most 1000 messages or 64 MB for a port. More than that closes the channel. A script can have 10,000 ports.
- What comes through a port from a page is input from the page, in main too.

Limits:
- A page that owned a port before can hold back its reports. The next owner then gets messages again that the page had seen already. They are still the messages the other end sent.
- A script that takes messages and never reports them has its channel closed after 100,000 messages or 256 MB.
- A port that a page only forgets stays open until the window closes or loads again.
- Ports cannot be sent to workers.

## What has to hold

1. A page cannot reach the preload script's objects, `ipcRenderer` or IPC channels. It gets only what the preload script exposes.
2. A page that changes its built-ins, such as `Array.prototype.map` or `Promise`, does not change what the preload script does.
3. Preload scripts written for Electron keep working: synchronous calls through `contextBridge`, promises, callbacks and `document`.

What the preload script reads from the page's DOM stays untrusted, as in Electron.

## Options

| | Separate globals | Synchronous calls | Extra start time | Extra memory | Main weakness |
| --- | --- | --- | --- | --- | --- |
| A. One context, frozen built-ins | no | yes | not measured | not measured | Breaks libraries that extend built-ins. Still one global object |
| B. Second context in the window's group, passing objects | yes | yes | 2 to 2.5 ms | 1.8 MB | One leaked object gives the page everything |
| C. Second context in the window's group, passing only strings | yes | yes | 2 to 2.5 ms | 1.8 MB | DOM access from the preload script is slower |
| D. Second context in a group of its own, passing only strings | yes | yes | 11 to 13 ms | 4.2 to 4.5 MB | Same as C, and costs more |
| E. Preload script on another thread or in another process | yes | no | not measured | not measured | `window.api.version()` could only return a promise |

ShadowRealm, the JavaScript feature made for this, does not exist in the JavaScriptCore of this Mac.

**About the numbers.** They come from a small C program that loads today's 557 KB runtime in its form without a DOM, two runs, on a busy Mac (load about 37). Treat them as rough. A new context by itself takes 0.1 ms and almost no memory. The rest is the runtime, so a smaller runtime for preload scripts would lower it. A second page context costs 3.5 to 4.2 ms and 3.1 MB, for comparison.

**Why not B.** Contexts in one group can hold each other's objects. In the test, one plain object from the preload context was enough for the page:

```js
raw.constructor.constructor('return secret')()   // runs in the preload script's context
```

B is safe only if every object is wrapped, in every case, including errors that the engine throws itself when the stack is full. One mistake opens everything.

**Why C.** Native code takes a string from one context and gives a string to the other. An object cannot cross, because there is no way to pass one. In the test, a stack overflow in the preload context reached the page as `null`, and a call made with the page's stack nearly full still returned a string. A round trip takes 0.6 µs with a small JSON message, and 1 MB both ways takes 0.8 to 0.9 ms.

C and D use the same code, so changing the group later is one line in `js.c`. D would protect against a mistake in our own C code that passes a value to the wrong context.

## How C works

### What crosses

`packages/electron/src/clone.ts` already turns every structured-clone type into text and back. Each side encodes and decodes with its own built-ins, so all received objects belong to the receiver.

| Value | How it crosses |
| --- | --- |
| Text, numbers, objects, arrays, dates, maps, typed arrays | Copied, as for IPC. Cycles are kept |
| Function | Gets a number. The other side makes a function that calls that number. A function that comes back is the original again |
| Promise | Gets a number. Settling it sends a second message |
| Thrown error, rejection | Caught at the border. A new `Error` with the same message is made on the other side. Other properties are lost, as in Electron |
| Element | From the preload script to the page, and in answers and events of the DOM: gets a number, see below. In calls from the page: refused |
| Blob | Its bytes and type are copied. Electron passes these too |
| Symbol | Dropped, as in Electron |
| Class instance | Its own properties, without the prototype |

A number is only valid in its own window, for the direction it was made for, until the page is closed or loaded again. When one side no longer holds a function, a `FinalizationRegistry` tells the other to forget it. JavaScriptCore has that.

Binary data travels as base64 at first. If that is too slow, native code can copy the bytes itself.

### Prototype pollution

- The page's `Object.prototype` and the preload script's are different objects, so changing one has no effect on the other.
- A key called `__proto__` is defined as a normal property, which `clone.ts` already does.
- The runtime runs in the page before the page's script and keeps the built-ins it needs. If a page breaks them anyway, it can only send wrong text, and it could send wrong arguments already.
- `exposeInMainWorld` defines a frozen value that cannot be replaced.

### The DOM

Dominion's DOM is JavaScript and lives in the page's context. Chromium's is C++, so there both sides get their own wrappers for the same nodes. Three ways to give the preload script a `document`:

1. **None.** Simple, but it breaks preload scripts that wait for `DOMContentLoaded` or fill in a text, as Electron's quick start does.
2. **A second DOM in the preload context**, kept in step with the first. Doubles the work of every change.
3. **Handles.** `document` in the preload script is a proxy. Reading a property, setting one or calling a method sends a string, and nodes are numbers. Listeners are functions that cross as above.

Handles are what is built. Each access costs about one round trip, so a hundred thousand accesses take at least 0.06 seconds. That suits a preload script, and page code is not affected.

Limits to accept:
- The page can change its DOM classes, so what the preload script reads may be false.
- Properties that a script adds to a node are seen only on its own side, as in Electron.
- The preload script cannot define custom elements or subclass DOM classes.

### Order when a window loads

1. The page's context is made and the runtime runs in it.
2. The preload context is made, then the runtime without a DOM, then the preload script. What it exposes is defined on the page's `window`.
3. The page's script runs.

`preventDefault()` in a preload listener still works, because the calls are synchronous. Both contexts share one microtask queue: in the test, a promise in the preload context ran after the page's script had ended. A preload script that never returns blocks the page, as it does today.

A window without a preload script gets no second context and pays nothing.

## Where it is

- crates/dominion-js: the second context and `cross`. Its bridge has no `sync`, `gfx`, `worker` or `native`.
- crates/dominion: the load order, and `world` on posts, which is never copied from the message.
- packages/runtime/src/isolate.ts: the text format, `rt.expose` and the DOM handles.
- packages/electron: `ipcMain` accepts only the preload context, and answers go there.
- packages/vite-plugin-vessel: a page that uses `ipcRenderer` fails to build, with a hint to use `contextBridge`.

# 2. Custom protocols in pages

`protocol.handle('app', handler)` in the main process answers requests that pages make to `app://…`. `protocol` itself is not built yet.

## Principles

- The core decides, main only answers. Every request takes the path of `fetch` in `crates/dominion-js/net.m`, so CORS and the app's settings are enforced in native code, before and after main is asked.
- A page never talks to the handler directly. It cannot choose the origin that main sees, or answer another page's request.
- Answers are streamed, and a fast handler waits for a slow page.

## Setting it up

| Command, from main only | Arguments | Meaning |
| --- | --- | --- |
| `protocol.privileged` | `{schemes: [{scheme, standard?, secure?, supportFetchAPI?, corsEnabled?, stream?}]}` | Once, before `app:ready`. For `registerSchemesAsPrivileged` |
| `protocol.handle` | `{scheme}` | From now on the core asks main |
| `protocol.unhandle` | `{scheme}` | Later requests fail. Running ones finish |

A scheme is lower case and starts with a letter. The first version refuses `http`, `https`, `file`, `data`, `blob`, `ws`, `wss`, `about`, `javascript` and `dominion`. Electron allows some of these, so this is a difference to list in PARITY.md.

## A request

The core sends main an event:

```ts
{ k: 'ev', n: 'protocol:request', w: 3, d: { id: 17, url, method, headers: [name, value][], body: boolean, destination: 'fetch' | 'image' | 'font' | 'media' } }
```

`id` is chosen by the core and is only valid for this request. `Origin` is set by the core.

Bodies do not travel as JSON. Main's bridge gets one native function, `respond`, and pages and workers do not:

```ts
respond(id: number, event: string, chunk?: ArrayBuffer): boolean
// {"t":"head","status":200,"statusText":"OK","headers":[…]}, once and first
// {"t":"data"} with a chunk, any number of times
// {"t":"end"} or {"t":"error"}, once and last
```

- **Slow pages.** `respond` returns `false` when more than 1 MB is waiting. Main then stops reading from the handler's stream until the core sends `protocol:drain {id}`.
- **Cancelling.** `protocol:cancel {id}` comes when the page aborts, loads again or closes. Main aborts the `signal` of the handler's request. Later calls of `respond` for that id do nothing.
- **Request bodies.** `protocol:body {id}` carries chunks the other way, with the same limit.
- **Order.** `head` twice, or `data` before `head`, ends the request with an error.
- **Errors.** If the handler throws or gives no `Response`, the page sees a network error without the reason. The reason goes to main's log.

There is no time limit, as in Electron. JavaScript in main and pages takes turns on one thread, so everything here is asynchronous and nothing can wait for an answer.

## CORS and permissions

- The origin of `app://host/path` is `app://host` for a `standard` scheme. Other schemes have an opaque origin.
- Pages have the origin `https://dominion.invalid`, so a custom scheme is another origin. Its answer needs `Access-Control-Allow-Origin`, and other methods or headers need a preflight, which the handler gets as an `OPTIONS` request.
- `fetch` works only for schemes with `supportFetchAPI`. A cross-origin `fetch` also needs `corsEnabled`.
- `connect` in `dominion.json` can list `app://host` to skip CORS, as for web hosts today.
- Images and fonts follow the rules they follow for web addresses. An image without CORS can be shown, but a canvas that drew it cannot be read.
- A redirect goes through all checks again, for its new address. A handler cannot redirect to `file:` or into the app's folder.
- Cookies and credentials are never sent, as for `fetch` today.

A handler has more rights than the page. If it loads an address that the page chose, with main's `net.fetch`, the page can read any website through it. The documentation has to say so.

The page's own origin stands for the app's files and has no server. The network code refuses every request, redirect and socket to that host, from main too, before the name is looked up. A handler therefore cannot redirect to it, and main cannot open it in a browser.

## What it does not do

`win.loadURL('app://bundle/index.html')` is common in Electron apps. Dominion compiles pages when the app is built and has no HTML parser for whole pages at runtime, so the handler cannot supply the page itself. `loadURL` could find the built page by its path and leave the handler for the page's data and pictures.

## What changes

- **net.m** (mine): sends requests for handled schemes to main, `respond`, the 1 MB limit, and CORS for origins with other schemes.
- **crates/dominion** (view agent): the three commands, the events, and cancelling when a window loads or closes.
- **crates/dominion-view** (view agent): pictures come only from the app's folder and `data:` addresses today, and are read at once. They have to come from this path too, and appear when they arrive.
- **packages/protocol** (main): the types above.
- **packages/electron** (mine): `protocol.handle`, `unhandle`, `isProtocolHandled` and `registerSchemesAsPrivileged`. The older `registerFileProtocol` family stays a stub.

## Tests it needs

A streamed answer that arrives in parts. A page that aborts. A window that closes in the middle. A handler that throws. An answer of 100 MB without memory growing by more than a few MB. A cross-origin answer without the CORS header, which must fail. A page that calls `respond`, which must not exist there. A redirect to `file:`.

## Recommendation

Build it as described, for `fetch` first and pictures second, after the preload script is isolated. Both change how the core tags messages, so doing isolation first avoids changing that twice.
