# @dominion/react

Stock React 19 on `react-reconciler`, with a small DOM as its host and protocol ops as its output. It takes the place of `react-dom`.

| Import | Becomes |
| --- | --- |
| `react-dom` | `@dominion/react` |
| `react-dom/client` | `@dominion/react/client` |
| `react` | itself |

`runtime.js` creates the document, so a page bundle has to use the DOM classes of `runtime.js` and not a second copy of `src/dom.ts` and `src/events.ts`. The Vite plugin does this.

Styles come from `packages/css`:

```ts
import { addStyleSheet } from '@dominion/react'
addStyleSheet(sheet) // from compileCss(). Any time: what is on screen is styled again
```

## How a change reaches the screen

1. React, or app code, writes to the DOM in `src/dom.ts`. A write to something on screen puts the element on a list. Nodes that are not on screen yet cost nothing.
2. A microtask runs one flush (`src/render.ts`), so a commit and the layout effects it runs become one `ops` message.
3. Elements on the list, and what inherits from them, ask `packages/css` for their style. An unchanged style is the same object and ends the descent.
4. Elements with a new style, text or child list build their protocol node again. Its props are compared as JSON, and only a difference is sent.

One changed text sends one `p`. The whole tree is only walked after a resize or theme change that flips a media query.

## What becomes what

- A block that holds only text and inline elements is one `text` node with runs. White space collapses as in a browser.
- Text next to an inline box, or with a clickable inline element inside, becomes a wrapping row. Lines over 40 characters are split into words, so they wrap where a paragraph would.
- `svg` is one `path` node with the fills of `path`, `circle`, `ellipse`, `rect` and `polygon`.
- `input` and `textarea` are an `input` node. Checkbox and radio are drawn as a box. A `select` shows its value, and a click picks the next option.
- `position: fixed` nodes hang beside the scrolling page. `sr-only` text becomes the label of its element. Lists get a marker.
- `title` sets the window's title. `head`, `script`, `style`, `meta` and `link` draw nothing.

## Different from react-dom

- `hydrateRoot` renders from scratch. There is no server markup.
- A `script` never runs, whatever its content. That includes TanStack's `ScriptOnce`, which renders nothing on the client anyway. The starter's theme is applied by its own effect, and before that by `prefers-color-scheme`.
- `style`, `script` and stylesheet links with `precedence` or `async` stay where they are rendered. react-dom moves them to the head and removes duplicates.
- `preload`, `preconnect` and the like do nothing. Nothing delays a commit, and `ViewTransition` changes without an animation.
- Hover, wheel and touch events don't arrive, because the core reports clicks, text input, keys and focus. A click also fires `pointerdown`, `mousedown`, `pointerup` and `mouseup`. `event.target` is the closest element that listens, not the innermost one. Key events carry `key` without modifiers.
- `el.focus()` updates `document.activeElement` and fires the events, but doesn't move the native focus.
- `getBoundingClientRect` is empty, except on `html` and `body`, which report the window.
- `position: absolute` is relative to the parent, whatever the parent's `position`. Margins of neighbouring blocks add up instead of collapsing.
- SVG strokes, gradients and images are not drawn.

## Tests and bench

```sh
node --test
NODE_ENV=production node bench/main.ts
```

`src/testing.ts` (`@dominion/react/testing`) has `createApp()`: a window with the runtime on a fake bridge that applies the ops to a tree, and throws on an op the core could not apply.
