# @dominion/runtime

`src/index.ts` is the entry of `runtime.js`. Bundle it as a classic script (`format: 'iife'`) and evaluate it first in every context. It reads the raw `globalThis.__dominion` (see `Bridge` in `packages/protocol`), sets `onmessage`, and installs the globals JavaScriptCore lacks. Evaluating it twice in one context does nothing the second time.

## API

Everything is on `globalThis.__dominion.rt`. Use that from another bundle (main.js, preload.js, renderer.js), so there is one instance per context. For types: `import type { Runtime } from '@dominion/runtime'`.

```ts
const rt = globalThis.__dominion.rt

rt.ctx                     // 0 in main, the window's id in a window
rt.info                    // Info. dark, width, height and scale stay current in a window
rt.call('window.create', { id: 1, title: 'Hi' })  // Promise. Rejects with an Error that has .code
rt.post(ctx, data)         // to another context. data must survive JSON
const off = rt.on('post', (data, from) => {})
rt.on('window:resize', (d, w) => {})   // any CoreEvent: d is the data, w the window id (0 for the app)
rt.on('app:ready', () => {})
rt.send(message)           // any ToCore message
rt.sendJson(json)          // the same, for a message that is JSON already
rt.ready                   // Promise, resolved once localStorage has been read from disk
```

- A listener that throws is logged and does not stop the others.
- Posts that arrive before the first `post` listener are kept and delivered to it, in order. Core events are not kept: subscribe while the script evaluates.
- The preload script and the renderer share the window's context, so they share `rt`.

A renderer entry that needs `localStorage` in its first render should `await __dominion.rt.ready` before it mounts. The core has no synchronous file read, so before that the storage is empty. When stored values arrive late, `window` gets one `storage` event per key.

## Globals

Every context: `console`, `setTimeout`/`setInterval` and their clears, `queueMicrotask`, `performance.now`, `MessageChannel`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `Event`, `CustomEvent`, `EventTarget`, `AbortController`, `AbortSignal`, `DOMException`, `structuredClone`, `atob`, `btoa`, `crypto.randomUUID`, `Headers`, `Request`, `Response`, `ReadableStream`, `fetch`, `global`. There is no `process`: bundle with `process.env.NODE_ENV` defined.

Windows only: `window`, `self`, `document` and the element classes, `location`, `history`, `localStorage`, `sessionStorage`, `matchMedia`, `navigator`, `innerWidth`, `innerHeight`, `devicePixelRatio`, `requestAnimationFrame`, `getComputedStyle`, `IntersectionObserver`, `ResizeObserver`, `MutationObserver`, `scrollTo`, `open`, `CSS`. The main context has none of these, so `typeof window === 'undefined'` there.

`runtime.js` sets `globalThis.document`, and `@dominion/react` renders into it.

## What is different from a browser

- `fetch` rejects with a clear message.
- `crypto.randomUUID` uses `Math.random`. JavaScriptCore has no secure source, so `crypto.getRandomValues` is left undefined on purpose.
- `performance.now` has millisecond precision.
- `location.origin` is `http://localhost`. The path starts as `/`; query and hash come from `info.query` and `info.hash`. Assigning a same-origin URL pushes a history entry and fires `popstate`; an external one opens in the browser.
- `matchMedia` knows `prefers-color-scheme`, `prefers-reduced-motion` and the width and height features, with `change` events.
- `IntersectionObserver` reports every target as visible once. `ResizeObserver` reports each target once. `MutationObserver` never reports. None of them knows the real layout.
- `localStorage` is `localStorage.json` in `info.userData`. Every window loads it at start and writes all of its own values, so two windows writing at the same time overwrite each other.
