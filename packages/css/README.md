# @dominion/css

Turns Tailwind v4 or ordinary CSS into `NativeStyle` values.

```ts
// build time, Node
import { compileCss } from '@dominion/css/compile'
const sheet = compileCss(cssText, 'styles.css')        // JSON.stringify it into the bundle

// run time, JavaScriptCore
import { createStyler } from '@dominion/css'
const styler = createStyler([sheet], { width: 1100, height: 800, dark: false, hover: true })

const html = styler.compute(htmlEl, null)              // parents before children
const body = styler.compute(bodyEl, html)
const nHtml = styler.toNative(html, styler.rootBox())
const nBody = styler.toNative(body, nHtml.box)         // each result carries the box for its children
send(['p', id, { s: nBody.s }])
```

Apps use the engine in `src/next/`, importable as `@dominion/css/next`. It outputs the protocol's `Style` and has a run-time parser and CSSOM. See `docs/CSS.md`. The rest of this page is about the first engine, which the renderer no longer reads.

## API

```ts
createStyler(sheets: CompiledSheet[], env: Env): Styler

interface Env { width: number; height: number; dark: boolean; hover: boolean }

interface Styler {
  /** true: every Computed is stale, recompute from the root. false: only boxes changed, run toNative again. */
  setEnv(partial: Partial<Env>): boolean
  /** Same meaning as setEnv returning true. */
  addSheet(sheet: CompiledSheet): void
  /** el must already be in the tree: ancestors and siblings are read while matching. */
  compute(el: StyleElement, parent: Computed | null): Computed
  toNative(c: Computed, box: Box): Native
  /** The box for the root element: the window. */
  rootBox(): Box
}

interface StyleElement {
  localName: string; id: string; className: string
  classList: { contains(name: string): boolean }
  getAttribute(name: string): string | null
  parentElement: StyleElement | null
  previousElementSibling: StyleElement | null
  nextElementSibling: StyleElement | null
  children: ArrayLike<StyleElement>
  style?: Record<string, string | number>   // React's style object
}

/** Opaque and shared: same reference means same style. Read only `display`. */
interface Computed { readonly display: Display }

type Display = 'none' | 'contents' | 'inline' | 'inline-block' | 'inline-flex' | 'inline-grid'
             | 'block' | 'list-item' | 'flex' | 'grid'

/** Content box of the parent. null: the size depends on content. 'fill': stretched, size unknown. */
interface Box {
  parentWidth: number | null
  parentHeight: number | 'fill' | null
  parentDisplay: 'block' | 'row' | 'col' | 'grid'
  /** The parent is a flex box with align-items: stretch */
  stretch?: boolean
  /** The parent is a grid: how many columns, and the space between them. parentWidth is then one column. */
  cols?: number
  gap?: number
}

/** Shared too: same Computed and equal box give the same object. */
interface Native {
  display: Display
  /** Goes to the core as it is. */
  s: NativeStyle
  /** For text inside this element: spread into a Run. Always has fg, fs, fw. */
  run: Omit<Run, 't'>
  /** Pass to toNative for this element's children. */
  box: Box
  /** Things the protocol has no field for. Omitted when they have the usual value. */
  transform?: 'uppercase' | 'lowercase' | 'capitalize'   // apply to the text
  ws?: 'nowrap' | 'pre' | 'pre-wrap' | 'pre-line'        // omitted: collapse white space
  list?: string            // on list-item: 'disc', 'decimal', ... Draw the marker. Omitted for none
  order?: number           // sort flex and grid children by it (stable), 0 when omitted
  z?: number               // z-index, for sorting absolute children
  srOnly?: true            // visually hidden text (Tailwind sr-only): use as label, do not draw
  inert?: true             // pointer-events: none
  fixed?: true             // position: fixed. s.abs is set, relative to the window
  /** Only when the visible borders have different colors. With one color, s.borderSides and s.border carry them.
      Widths and colors as top, right, bottom, left. s.pad already includes the widths. */
  sides?: { w: Edges; color: [Rgba, Rgba, Rgba, Rgba] }
}
```

## Rules for the caller

- `display: 'none'`: skip the element and its children. `contents`: use its children in its place, with the box this result carries.
- Block, list-item and inline-block elements come out as `dir: 'col'`. A run of inline children has to become one `text` node, using each inline element's `run`.
- Block children of a block parent get `w: 'fill'`. Inline-level boxes get `w: 'hug'`. `width: 100%` is `'fill'`, except in a row, where it is a number if the parent's width is known.
- Root and body get no `clip` or `scroll`, because in CSS their overflow belongs to the window. The caller makes the window scroll and paints the body background behind everything.
- After the class, id, attributes or `style` of an element change, compute it and its descendants again. After children are added, removed or moved, compute that parent's children again too (`:last-child`, `+`, `~`). Unchanged elements return the same object at the cost of one map lookup, so stop descending when a Computed is `===` the old one and nothing below it changed.
- `run.bg` and `run.underline` belong to inline elements.
- `s.borderSides` takes space like `s.borderW`: its widths are not in `s.pad`. The widths in `sides` are.
- Class names that no selector mentions are ignored, so they do not make a new Computed.

## Speed

`node scripts/bench.ts`, with the starter's stylesheet (270 rules) on an Apple Silicon Mac that was busy with other work. Each row is 3 elements, and the time covers `compute` and `toNative`. Medians of 30 runs. The JavaScriptCore columns ran the same bundle in the system's `jsc`.

| | Node 26 | JavaScriptCore | JavaScriptCore, JIT off |
| --- | --- | --- | --- |
| Create the styler | 0.3 ms | 0.3 ms | 0.9 ms |
| 1,000 rows, empty cache | 1.0 ms | 0.8 ms | 3.8 ms |
| The same rows again | 0.6 ms | 0.4 ms | 3.0 ms |
| 1,000 rows, each with its own inline width, empty cache | 19 ms | 9 ms | 68 ms |

The first run, before the JIT warms up, takes 5 to 7 ms for 1,000 rows with an empty cache, and 29 to 74 ms with an inline width per row.

## Not supported

Ignored:

- `::before`, `::after` and every other pseudo-element. `:focus`, `:active`, `:visited`, `:has()` and `:nth-child(... of ...)` never match. `:hover` on an ancestor (`group-hover`) never matches either.
- `@keyframes`, `animation`, `transition`, `@container`, `@font-face`, `@import`.
- `scale`, `rotate`, `skew`, `matrix`, `filter`, `backdrop-filter`, `mask`, `outline`, `font-style`, `vertical-align`, `float`, `aspect-ratio`, `text-overflow`, `line-clamp`, `flex-shrink`, `align-content`, `justify-items`, `justify-self`, `object-fit`, `background-size`.
- `radial-gradient`, `conic-gradient` and background images.
- `lab()`, `lch()`, `color()`, relative colors, and the math functions other than calc, min, max and clamp.
- Grid rows, areas, dense flow and the start column (`col-start-2`). Column spans work. `auto` and content-sized columns become `1fr`.
- Real tables: rows are flex boxes with equal columns.

Reduced:

- Hover changes only the background color, text color, border color and translation.
- A linear gradient keeps its angle and its first and last color. Stop positions are dropped, and corners (`to top right`) are 45 degrees.
- `box-shadow` keeps the outer shadow with the most blur, without x offset and spread. Rings are dropped.
- Four different corner radii become the largest one.
- `font-family` only tells monospace, serif and the rest apart. Serif means the list holds `serif` or a well-known serif.
- Letter spacing and serif belong to the whole text node. `run` has no field for them, so an inline element cannot differ from its paragraph.
- A translation in percent needs the element's own size. Where that is unknown it counts as 0, which is common for heights.
- `row-reverse` and `column-reverse` lay out forwards.
- `position: relative` offsets and `sticky` are ignored. `absolute` is relative to the parent, even when the parent is not positioned.
- `align-self: baseline` is ignored.
- Vertical margins do not collapse. Tailwind's preflight removes the browser's margins, so this shows up mostly in plain CSS.
- A percentage of an unknown width is treated as auto. Inside calc, min, max or clamp it uses the window's width.
- `overflow: hidden` on the x axis alone becomes scrolling, because CSS then makes the y axis `auto`.

## Files

`src/compile.ts` build time. `src/runtime.ts` cascade and caches. `src/match.ts` selectors. `src/props.ts` shorthands. `src/value.ts` lengths, colors, var(). `src/native.ts` Computed to NativeStyle. `src/ua.css` browser defaults; run `node scripts/ua.ts` after changing it. `test/starter.html` is the starter's home page as static markup.
