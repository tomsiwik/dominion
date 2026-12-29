# React compatibility

`tests/compat` runs the same component module on `react-dom` 19.3.1 with happy-dom and on `@dominion/react` with a fake core. Both use the same React 19.3.1. After every step it compares:

- the element tree: tags, attributes, text, and the value, checked and selected state of form controls
- the ordered log of renders, effects, refs, events and reported errors
- on Dominion, the text the core would show, rebuilt from the ops, against the text visible in react-dom's tree

The expected output always comes from `react-dom`. Dominion runs on the real `packages/runtime`, bundled apart from the page and sharing its DOM classes, the way `vite-plugin-vessel` does it.

## Result, 28 December 2026

| | Cases |
| --- | --- |
| Same as react-dom | 164 |
| Differ, accepted | 3 |
| Differ, open | 2 |
| Total | 169 |

All cases for effects, errors, reconciling, refs, portals and Suspense match, as do the ones for zustand, react-query, react-hook-form and react-router.

`packages/react` is still being written, so these numbers will change. `node tests/compat/run.ts` prints the current ones. `pnpm --filter @dominion/compat test` fails while a difference is open.

## Accepted differences

Listed in `tests/compat/expected.ts`. Each entry pins the exact difference, so a new one in the same case still fails.

| Case | Difference | Reason |
| --- | --- | --- |
| `preload`, `preconnect` | Add no `<link>` | There is no network loader to warm up |
| `WebkitLineClamp` | Missing from the reference, present on Dominion | happy-dom drops the declaration. Chromium has it, as Dominion does |
| `flushSync` | The DOM is updated at once, the ops leave in the next microtask | The core can't draw in between |

## Open differences

| Case | react-dom | Dominion |
| --- | --- | --- |
| `<style href precedence>`, `<script async>` | Moved to `<head>`, grouped by precedence, kept after unmount | Stay in place and unmount with their parent |
| SVG `<text>`, `<foreignObject>` | Text is visible | Nothing is drawn |

## Can the cases fail?

`node tests/compat/sabotage.ts` breaks react-dom in 15 ways, one at a time, and lists cases that never notice. 168 of 169 cases failed at least once. The other, `title with several children`, was given an attribute and now fails when attributes are lost.

happy-dom isn't a browser. An earlier run of `browser.ts` compared the reference with a headless Chromium. That led to the corrections in `harness/happy.ts`, after which 168 of 169 cases matched. The exception was `-webkit-line-clamp`, which happy-dom drops. That check is currently parked, and a few cases have changed since.

## Not tested

- JavaScriptCore. Both sides run in Node.
- Drawing: colours, sizes, layout, scrolling. Only text is compared on the native side.
- Input from the core other than clicks. Typing, keys and focus are sent as DOM events.
- React's console warnings. They are recorded and not compared.
- Hydration and server rendering, production builds of React, `<ViewTransition>`, DevTools and Fast Refresh.
- Other versions of the four libraries than the ones in `pnpm-lock.yaml`.
