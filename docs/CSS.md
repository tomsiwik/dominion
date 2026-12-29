# CSS support

Nothing on this page has been compared with Chromium yet. The comparison pages (box rects, computed styles, pixels) do not exist, so a "pass" below means a unit test with a hand-written expected value, and no more.

`packages/css` holds two engines:

- `@dominion/css/next`, with `/parse`, `/cssom`, `/motion` and `/resolve`: the one apps use, described here.
- `@dominion/css`: the first engine. The renderer no longer reads its output. It stays until the new one has been compared with Chromium.

## Results

`cd packages/css && node --test test/next.test.ts`

| Feature | Result |
| --- | --- |
| Specificity, order, `@layer`, `!important`, `revert`, `revert-layer`, `all` | pass |
| Nesting, `:is`, `:where`, `:not`, `:has`, `:nth-child(of)`, attribute selectors, invalid selector lists | pass |
| `:hover`, `:active`, `:focus`, `:checked`, on the element and through group, peer and `:has` | pass |
| `var()`, fallbacks, cycles, `@property` | pass |
| Container queries by width, named, `cqw` | pass |
| `::before`, `::after`, `::placeholder`, `::marker` | pass, computed values only |
| `::selection` colors, passed on to descendants; table fields in `Style` | pass; drawing not tested |
| oklch, hsl, lab, hwb, `color()`, `color-mix`, relative colors, `light-dark` | pass |
| Shadow trees: scoped sheets, `:host`, `:host()`, `::slotted()`, order against page rules | pass, on made-up elements; not run with Lit |
| `color-scheme`, `<meta name="color-scheme">` through `styler.setSchemes()`, dark form colors | pass, also with real tags in `packages/dom/test/render.test.ts`; not run in an app |
| Used line heights in 1/64 px, `cellspacing`, `cellpadding`, `border-style: hidden` in tables | pass; rules read in Chromium's source, not compared with its output |
| Malformed colors drop the declaration, also inside gradients and shadows | pass, 36 valid and 92 malformed forms from the grammar |
| `scrollbar-width`, `scrollbar-color`, `color-scheme` for scroll bars | pass; drawing not tested |
| Logical properties in right-to-left text | pass |
| Grid tracks, gaps, insets, percentages in `calc` and `min`, transforms, shadows, gradients as `Style` | pass |
| Transitions, `@starting-style`, `@keyframes`, interpolation, easing | pass, values only; no clock or DOM events here |
| `insertRule`, `deleteRule`, `rule.style`, `el.style`, `CSS.supports`, `CSS.escape`, `matchMedia` | pass, without a document |
| Six Tailwind utilities through to `Style`, `animate-spin`, `before:content-*` | pass |

`cd tests/css && node tailwind-coverage.ts` compiles all 24,120 utilities and 590 variants that Tailwind 4.3.5 lists, with typography, forms and tw-animate-css. It shows only whether the parser accepts them:

- 59,990 declarations read. Dropped: `-webkit-hyphens`, on purpose, because Tailwind tests for it to detect Safari, and `-moz-osx-font-smoothing`, which is Firefox's.
- No selector dropped.
- 74 listed names give no CSS, such as `not-not:flex`.

Many properties are accepted without checking their value (type `*` in `src/next/props.ts`), and some have no field in `Style`. Accepted therefore does not mean drawn.

## Not tested

- Everything against Chromium, and everything on screen.
- styled-components, Emotion, goober, vanilla-extract, StyleX, Panda, UnoCSS, Linaria, CSS modules, Sass, Less. The packages are installed in `tests/css`; no page or build uses them yet.
- `adoptedStyleSheets`, `<style>` text changes and `getComputedStyle` in a document. The DOM package has to connect them.

## Known gaps

- `color()` in a98-rgb, prophoto-rgb, rec2020 and xyz-d50 is valid CSS, but we can't convert it, so the declaration is dropped. Inside a gradient only that stop is. `color-mix()` in these spaces mixes in oklab instead. It takes exactly two colors and needs its `in` part.
- `text-transform` is computed, but nothing applies it to the text yet.
- Not drawn yet when the renderer's author last listed them: floats, tables, `background-attachment: fixed`, radial focus points in SVG gradients.
- `@import` inside a run-time sheet is recorded and not loaded.
- `@scope` ignores its lower limit (`to (...)`).
- `:host-context()` and `::part()` never match. `@property` rules in a shadow tree apply to the whole document.
- Vendor states such as `:autofill` and `:fullscreen` never match.

## Size and speed

`cd tests/css && node bench.ts file.css`, Node 26, load average about 50. Not measured in JavaScriptCore.

| | |
| --- | --- |
| Styler, minified and gzipped | 35 KB |
| With the run-time parser | 40 KB |
| With CSSOM, transitions and animations | 47 KB |
| Parse 32 KB of CSS | 1.7 ms |
| 1,000 `insertRule` calls and one compile | 3.2 ms |
| Style 1,000 rows of 3 elements, empty cache | 1.1 ms |
| The same rows again | 0.4 ms |
| 1,000 rows, each with its own inline width | 5 ms |
