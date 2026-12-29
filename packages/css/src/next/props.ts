import type { Tok } from './types.ts'
import { color, type Context, isDim, isFn, isMath, split, tokenize, malformed } from './value.ts'

/**
 * Every longhand: names = initial value : what a token may be. ~ inherits.
 * L length or percentage, N number, C color, T time, A angle, * anything; the rest are keywords.
 */
const TABLE = `
display = inline : none contents inline block flow-root list-item inline-block flex inline-flex grid inline-grid table inline-table table-row-group table-header-group table-footer-group table-row table-cell table-caption table-column table-column-group -webkit-box -webkit-inline-box flow ruby math
position = static : static relative absolute fixed sticky -webkit-sticky
top right bottom left = auto : L auto *
width height = auto : L auto min-content max-content fit-content stretch -webkit-fill-available -webkit-fit-content -webkit-max-content -webkit-min-content -moz-available -moz-fit-content fit-content() calc-size()
min-width min-height = auto : L auto min-content max-content fit-content stretch -webkit-fill-available fit-content()
max-width max-height = none : L none min-content max-content fit-content stretch -webkit-fill-available fit-content()
box-sizing = content-box : content-box border-box
aspect-ratio = auto : auto N /
margin-top margin-right margin-bottom margin-left = 0px : L auto
padding-top padding-right padding-bottom padding-left = 0px : L
float = none : none left right inline-start inline-end
clear = none : none left right both inline-start inline-end
overflow-x overflow-y = visible : visible hidden clip scroll auto overlay
overflow-clip-margin = 0px : *
z-index = auto : auto N
isolation = auto : auto isolate
order = 0 : N
flex-direction = row : row row-reverse column column-reverse
flex-wrap = nowrap : nowrap wrap wrap-reverse
flex-grow = 0 : N
flex-shrink = 1 : N
flex-basis = auto : L auto content min-content max-content fit-content stretch
align-items align-content align-self justify-content justify-items justify-self = normal : normal auto stretch center start end flex-start flex-end self-start self-end left right baseline first last space-between space-around space-evenly safe unsafe legacy anchor-center
row-gap column-gap = normal : L normal
grid-template-columns grid-template-rows grid-template-areas = none : *
grid-auto-columns grid-auto-rows = auto : *
grid-auto-flow = row : row column dense
grid-column-start grid-column-end grid-row-start grid-row-end = auto : *
column-count = auto : auto N
column-width = auto : auto L
column-span = none : none all
column-fill = balance : balance auto
column-rule-width = medium : L thin medium thick
column-rule-style = none : none hidden solid dashed dotted double groove ridge inset outset
column-rule-color = currentcolor : C
break-before break-after break-inside = auto : *
~color = canvastext : C
~font-family = system-ui : *
~font-size = 16px : L xx-small x-small small medium large x-large xx-large xxx-large smaller larger math
~font-weight = 400 : N normal bold bolder lighter
~font-style = normal : normal italic oblique A
~font-stretch = 100% : L normal ultra-condensed extra-condensed condensed semi-condensed semi-expanded expanded extra-expanded ultra-expanded
~font-variant-caps font-variant-numeric font-variant-ligatures font-variant-east-asian font-variant-position font-variant-alternates font-feature-settings font-variation-settings font-kerning font-optical-sizing font-size-adjust font-synthesis = normal : *
~line-height = normal : L N normal
~letter-spacing word-spacing = normal : L normal
~text-align = start : start end left right center justify match-parent -webkit-center -webkit-match-parent -webkit-left -webkit-right -internal-center
~text-align-last text-justify = auto : *
~text-indent = 0px : L hanging each-line
~text-transform = none : none uppercase lowercase capitalize full-width full-size-kana
~white-space-collapse = collapse : collapse preserve preserve-breaks preserve-spaces break-spaces
~text-wrap-mode = wrap : wrap nowrap
~text-wrap-style = auto : auto balance pretty stable
~word-break = normal : normal break-all keep-all break-word auto-phrase
~overflow-wrap = normal : normal break-word anywhere
~hyphens = manual : none manual auto
~line-break = auto : *
~hyphenate-character = auto : *
~tab-size = 8 : N L
~direction = ltr : ltr rtl
unicode-bidi = normal : *
~writing-mode = horizontal-tb : *
~text-orientation = mixed : *
vertical-align = baseline : L baseline sub super top text-top middle bottom text-bottom
text-overflow = clip : clip ellipsis *
-webkit-line-clamp = none : none N
-webkit-box-orient = horizontal : horizontal vertical inline-axis block-axis
text-decoration-line = none : none underline overline line-through blink spelling-error grammar-error
text-decoration-color = currentcolor : C
text-decoration-style = solid : solid double dotted dashed wavy
text-decoration-thickness = auto : L auto from-font
~text-underline-offset = auto : L auto
~text-underline-position = auto : *
~text-decoration-skip-ink = auto : *
~text-shadow = none : L C none ,
~text-emphasis-style text-emphasis-color text-emphasis-position = none : *
~list-style-type = disc : *
~list-style-position = outside : inside outside
~list-style-image = none : none url()
~caret-color accent-color = auto : C auto
~color-scheme = normal : *
~cursor = auto : *
~pointer-events = auto : auto none all visiblepainted visiblefill visiblestroke visible painted fill stroke bounding-box
~visibility = visible : visible hidden collapse
~quotes = auto : *
~orphans widows = 2 : N
~border-collapse = separate : separate collapse
~border-spacing = 0px : L
~caption-side = top : top bottom
~empty-cells = show : show hide
table-layout = auto : auto fixed
~fill = black : *
~stroke = none : *
~stroke-width = 1px : L N
~stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset fill-rule clip-rule paint-order text-anchor image-rendering shape-rendering text-rendering = auto : *
~stroke-opacity fill-opacity = 1 : N L
stop-color flood-color = black : C
stop-opacity = 1 : N L
vector-effect = none : *
~-webkit-text-fill-color -webkit-text-stroke-color = currentcolor : C
~-webkit-text-stroke-width = 0px : L thin medium thick
~-webkit-font-smoothing = auto : auto none antialiased subpixel-antialiased
~-webkit-tap-highlight-color = #0000002e : C
~-webkit-text-size-adjust = auto : *
user-select = auto : auto none text all contain
resize = none : none both horizontal vertical block inline
appearance = none : *
touch-action will-change = auto : *
content = normal : *
counter-reset counter-increment counter-set = none : *
background-color = transparent : C
background-image mask-image = none : none , url() image-set() -webkit-image-set() linear-gradient() radial-gradient() conic-gradient() repeating-linear-gradient() repeating-radial-gradient() repeating-conic-gradient() -webkit-linear-gradient() -webkit-radial-gradient() cross-fade()
background-position mask-position = 0% 0% : L left right top bottom center ,
background-size mask-size = auto : L auto cover contain ,
background-repeat mask-repeat = repeat : repeat no-repeat repeat-x repeat-y space round ,
background-attachment = scroll : scroll fixed local ,
background-origin = padding-box : border-box padding-box content-box ,
background-clip = border-box : border-box padding-box content-box text ,
background-blend-mode = normal : * ,
mask-origin = border-box : *
mask-clip = border-box : *
mask-composite = add : *
mask-mode = match-source : *
mask-type = luminance : *
border-top-width border-right-width border-bottom-width border-left-width = medium : L thin medium thick
border-top-style border-right-style border-bottom-style border-left-style = none : none hidden solid dashed dotted double groove ridge inset outset
border-top-color border-right-color border-bottom-color border-left-color = currentcolor : C
border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius = 0px : L
border-image-source border-image-slice border-image-width border-image-outset border-image-repeat = none : *
outline-width = medium : L thin medium thick
outline-style = none : none auto solid dashed dotted double groove ridge inset outset
outline-color = currentcolor : C auto invert
outline-offset = 0px : L
box-shadow = none : L C none inset ,
opacity = 1 : N L
mix-blend-mode = normal : *
filter backdrop-filter = none : none blur() brightness() contrast() grayscale() hue-rotate() invert() opacity() saturate() sepia() drop-shadow() url()
clip-path = none : *
clip = auto : *
object-fit = fill : fill contain cover none scale-down
object-position = 50% 50% : L left right top bottom center
transform = none : none matrix() matrix3d() translate() translatex() translatey() translatez() translate3d() rotate() rotatex() rotatey() rotatez() rotate3d() scale() scalex() scaley() scalez() scale3d() skew() skewx() skewy() perspective()
translate = none : L none
rotate = none : A N none x y z
scale = none : N L none
transform-origin = 50% 50% : L left right top bottom center
transform-box = view-box : *
transform-style = flat : flat preserve-3d
perspective = none : L none
perspective-origin = 50% 50% : L left right top bottom center
backface-visibility = visible : visible hidden
transition-property = all : *
transition-duration transition-delay animation-delay = 0s : T ,
animation-duration = 0s : T auto ,
transition-timing-function animation-timing-function = ease : ease linear ease-in ease-out ease-in-out step-start step-end cubic-bezier() steps() linear() ,
transition-behavior = normal : normal allow-discrete ,
animation-name = none : *
animation-iteration-count = 1 : N infinite ,
animation-direction = normal : normal reverse alternate alternate-reverse ,
animation-fill-mode = none : none forwards backwards both ,
animation-play-state = running : running paused ,
animation-composition animation-timeline = auto : *
animation-range-start animation-range-end = normal : *
container-type = normal : normal size inline-size scroll-state
container-name = none : *
contain = none : *
box-decoration-break = slice : slice clone
content-visibility = visible : visible auto hidden
contain-intrinsic-width contain-intrinsic-height = none : *
scroll-behavior = auto : auto smooth
scroll-snap-type scroll-snap-align = none : *
scroll-snap-stop = normal : normal always
scroll-margin-top scroll-margin-right scroll-margin-bottom scroll-margin-left = 0px : L
scroll-padding-top scroll-padding-right scroll-padding-bottom scroll-padding-left = auto : L auto
overscroll-behavior-x overscroll-behavior-y = auto : auto contain none
scrollbar-width = auto : auto thin none
scrollbar-gutter = auto : *
~scrollbar-color = auto : C auto
forced-color-adjust print-color-adjust = auto : *
field-sizing = content : fixed content
offset-path offset-distance offset-rotate = none : *
zoom = 1 : N L normal
view-transition-name anchor-name position-anchor position-area = none : *
interactivity = auto : *
interpolate-size = numeric-only : numeric-only allow-keywords`

interface Longhand { inherits: boolean; initial: Tok[]; types: Set<string> }
export const LONGHANDS = new Map<string, Longhand>()
for (const line of TABLE.trim().split('\n')) {
  const [, tilde, names, initial, types] = /^(~?)(.*?) = (.*?) : (.*)$/.exec(line)!
  for (const n of names.split(' ')) LONGHANDS.set(n, { inherits: tilde === '~', initial: tokenize(initial), types: new Set(types.split(' ')) })
}
LONGHANDS.get('field-sizing')!.initial = ['fixed']
export const inherits = (p: string) => LONGHANDS.get(p)?.inherits ?? false

const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(c => `border-${c}-radius`)
const LINE_PARTS = ['width', 'style', 'color']

/** The longhands each shorthand sets, in the order one to four values fill them. */
export const SHORTHANDS: Record<string, string[]> = {
  background: ['image', 'position', 'size', 'repeat', 'attachment', 'origin', 'clip', 'color'].map(x => 'background-' + x),
  mask: ['image', 'position', 'size', 'repeat', 'origin', 'clip', 'composite', 'mode'].map(x => 'mask-' + x),
  outline: LINE_PARTS.map(x => 'outline-' + x), 'column-rule': LINE_PARTS.map(x => 'column-rule-' + x),
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'], 'flex-flow': ['flex-direction', 'flex-wrap'],
  gap: ['row-gap', 'column-gap'], overflow: ['overflow-x', 'overflow-y'], 'overscroll-behavior': ['overscroll-behavior-x', 'overscroll-behavior-y'],
  'place-items': ['align-items', 'justify-items'], 'place-self': ['align-self', 'justify-self'], 'place-content': ['align-content', 'justify-content'],
  'grid-column': ['grid-column-start', 'grid-column-end'], 'grid-row': ['grid-row-start', 'grid-row-end'],
  'grid-area': ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end'],
  'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'],
  grid: ['grid-template-rows', 'grid-template-columns', 'grid-template-areas', 'grid-auto-flow', 'grid-auto-rows', 'grid-auto-columns'],
  'text-decoration': ['line', 'style', 'color', 'thickness'].map(x => 'text-decoration-' + x),
  'list-style': ['type', 'position', 'image'].map(x => 'list-style-' + x),
  font: ['font-style', 'font-variant-caps', 'font-weight', 'font-stretch', 'font-size', 'line-height', 'font-family', 'font-variant-numeric', 'font-variant-ligatures', 'font-feature-settings', 'font-variation-settings'],
  'font-variant': ['font-variant-caps', 'font-variant-numeric', 'font-variant-ligatures', 'font-variant-east-asian', 'font-variant-position'],
  columns: ['column-width', 'column-count'],
  transition: ['property', 'duration', 'timing-function', 'delay', 'behavior'].map(x => 'transition-' + x),
  animation: ['name', 'duration', 'timing-function', 'delay', 'iteration-count', 'direction', 'fill-mode', 'play-state'].map(x => 'animation-' + x),
  'white-space': ['white-space-collapse', 'text-wrap-mode'], 'text-wrap': ['text-wrap-mode', 'text-wrap-style'],
  container: ['container-name', 'container-type'], 'border-radius': CORNERS,
  '-webkit-text-stroke': ['-webkit-text-stroke-width', '-webkit-text-stroke-color'],
  'border-image': ['border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat'],
  'text-emphasis': ['text-emphasis-style', 'text-emphasis-color'], 'contain-intrinsic-size': ['contain-intrinsic-width', 'contain-intrinsic-height'],
  'animation-range': ['animation-range-start', 'animation-range-end'], all: [],
}
/** Inline names carry a mark, because right-to-left text swaps them. */
const LOGICAL = '>'
for (const [axis, sides] of [['', SIDES], ['-inline', ['left', 'right']], ['-block', ['top', 'bottom']], ['-inline-start', ['left']], ['-inline-end', ['right']], ['-block-start', ['top']], ['-block-end', ['bottom']],
  ...SIDES.map(s => ['-' + s, [s]])] as [string, string[]][]) {
  const mark = axis.startsWith('-inline') ? LOGICAL : ''
  for (const k of ['margin', 'padding', 'scroll-margin', 'scroll-padding']) if (!LONGHANDS.has(k + axis)) SHORTHANDS[k + axis] = sides.map(s => `${mark}${k}-${s}`)
  if (!LONGHANDS.has(axis.slice(1))) SHORTHANDS['inset' + axis] = sides.map(s => mark + s)
  for (const k of LINE_PARTS) if (!LONGHANDS.has(`border${axis}-${k}`)) SHORTHANDS[`border${axis}-${k}`] = sides.map(s => `${mark}border-${s}-${k}`)
  SHORTHANDS['border' + axis] = LINE_PARTS.flatMap(k => sides.map(s => `${mark}border-${s}-${k}`))
}
for (const [a, b] of [['start', 'top'], ['end', 'bottom']]) for (const [c, d] of [['start', 'left'], ['end', 'right']]) SHORTHANDS[`border-${a}-${c}-radius`] = [`>border-${b}-${d}-radius`]
for (const [k, v] of [['inline', 'width'], ['block', 'height']]) for (const m of ['', 'min-', 'max-']) SHORTHANDS[`${m}${k}-size`] = [m + v]
for (const k of ['overflow', 'overscroll-behavior']) { SHORTHANDS[k + '-inline'] = [k + '-x']; SHORTHANDS[k + '-block'] = [k + '-y'] }

const flips = new Map<string, [string, string]>()
/** The physical name of a marked longhand. */
export function physical(name: string, rtl: boolean): string {
  if (name[0] !== LOGICAL) return name
  let f = flips.get(name)
  if (!f) {
    const ltr = name.slice(1)
    flips.set(name, f = [ltr, ltr.replace(/left|right/, s => s === 'left' ? 'right' : 'left')])
  }
  return f[rtl ? 1 : 0]
}

const ALIAS: Record<string, string> = {
  'word-wrap': 'overflow-wrap', 'grid-gap': 'gap', 'grid-row-gap': 'row-gap', 'grid-column-gap': 'column-gap', 'color-adjust': 'print-color-adjust',
  'page-break-inside': 'break-inside', 'page-break-before': 'break-before', 'page-break-after': 'break-after',
  '-webkit-margin-start': 'margin-inline-start', '-webkit-margin-end': 'margin-inline-end', '-webkit-padding-start': 'padding-inline-start', '-webkit-padding-end': 'padding-inline-end',
  '-webkit-text-decoration': 'text-decoration', 'line-clamp': '-webkit-line-clamp',
}
const known_ = new Map<string, string>()
/** The name a property is stored under, or '' when we don't have it. */
export function known(prop: string): string {
  if (prop.startsWith('--')) return prop
  let k = known_.get(prop)
  if (k === undefined) {
    k = prop.toLowerCase()
    k = ALIAS[k] ?? k
    const has = (p: string) => LONGHANDS.has(p) || Object.hasOwn(SHORTHANDS, p)
    if (!has(k) && k !== '-webkit-hyphens') { k = k.replace(/^-(webkit)-/, ''); }
    if (!has(k)) k = ''
    known_.set(prop, k)
  }
  return k
}
export const longhands = (prop: string) => prop === 'all' ? [...LONGHANDS.keys()].filter(k => k !== 'direction' && k !== 'unicode-bidi') : SHORTHANDS[prop] ?? [prop]

export const WIDE = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer'])
const UNSET: Tok[] = ['unset']
/** Names in these keep their case. */
const NAMES = /^(animation-name|font-family|grid-(template|row|column)|container-name|content|counter|quotes|list-style-type|will-change|view-transition|anchor|position-a|transition-property|text-overflow|hyphenate)/
const SCRATCH: Context = { fs: 16, rem: 16, vw: 0, vh: 0, pct: 0, dark: false, usedViewport: false }

export function valid(name: string, toks: Tok[]): boolean {
  const def = LONGHANDS.get(name[0] === LOGICAL ? name.slice(1) : name)
  if (!def || !toks.length) return false
  const { types } = def
  if (types.has('*')) return true
  if (name === 'scrollbar-color' && toks.length !== (toks.some(t => t === 'auto' || WIDE.has(t as string)) ? 1 : 2)) return false
  if (toks.length === 1 && WIDE.has(toks[0] as string)) return true
  return toks.every(t => {
    if (typeof t === 'string') return types.has(t) || (types.has('C') && !Number.isNaN(color(t, 0, SCRATCH)))
    if (typeof t === 'number') return types.has('N') || (types.has('L') && t === 0)
    if (isDim(t)) return types.has(t[0] === 'ms' ? 'T' : t[0] === 'deg' ? 'A' : 'L')
    if (isFn(t)) return types.has(t.f + '()') ? !malformed(t, SCRATCH) : (isMath(t) || t.f === 'env' ? types.has('L') || types.has('N') || types.has('T') || types.has('A') : types.has('C') && !Number.isNaN(color(t, 0, SCRATCH)))
    return types.has('C')
  })
}

const lower = (toks: Tok[]): Tok[] => toks.some(t => typeof t === 'string' && t[0] !== '"' && /[A-Z]/.test(t)) ? toks.map(t => typeof t === 'string' && t[0] !== '"' ? t.toLowerCase() : t) : toks

/**
 * Splits a var-free declaration into longhands and checks them. Returns false, and sets nothing, when it is invalid.
 * With toks null it sets every longhand to unset, which is what CSS does with a var() that fails.
 */
export function expand(prop: string, toks: Tok[] | null, set: (longhand: string, toks: Tok[]) => void): boolean {
  if (!toks) { for (const l of longhands(prop)) set(l, UNSET); return true }
  if (!toks.length) return false
  if (toks.length === 1 && typeof toks[0] === 'string' && WIDE.has(toks[0].toLowerCase())) {
    const t = lower(toks)
    for (const l of longhands(prop)) set(l, t)
    return true
  }
  const longs = SHORTHANDS[prop]
  if (!longs) {
    if (!NAMES.test(prop)) toks = lower(toks)
    if (!valid(prop, toks)) return false
    set(prop, toks)
    return true
  }
  const out: [string, Tok[]][] = []
  if (!shorthand(prop, longs, toks, (l, t) => { out.push([l, t]) })) return false
  if (!out.every(([l, t]) => valid(l, t))) return false
  for (const [l, t] of out) set(l, t)
  return true
}

const LINE = LONGHANDS.get('border-top-style')!.types
const isSize = (t: Tok) => typeof t === 'number' || (isDim(t) && t[0] !== 'ms') || t === 'thin' || t === 'medium' || t === 'thick' || isMath(t) || (isFn(t) && t.f === 'env')
const isColor = (t: Tok) => !Number.isNaN(color(t, 0, SCRATCH))
const isTime = (t: Tok) => isDim(t) && t[0] === 'ms' || isMath(t)
const isEasing = (t: Tok) => isFn(t) ? /^(cubic-bezier|steps|linear)$/.test(t.f) : LONGHANDS.get('transition-timing-function')!.types.has(t as string) && t !== ','
const isImage = (t: Tok) => isFn(t) && LONGHANDS.get('background-image')!.types.has(t.f + '()')
const join = (list: Tok[][]) => list.flatMap((x, i) => i ? [',', ...x] : x)

function shorthand(prop: string, longs: string[], toks: Tok[], set: (l: string, t: Tok[]) => void): boolean {
  if (!/^(font|animation|container|grid|list-style|will|transition)/.test(prop)) toks = lower(toks)
  const only = (allowed: number) => toks.length <= allowed
  const initial = (l: string) => LONGHANDS.get(l)!.initial
  /** Hands out tokens by the first test that takes them, once each. */
  const deal = (list: Tok[], tests: [string, (t: Tok) => boolean][], use = set) => {
    const got = new Map<string, Tok>()
    for (const t of list) {
      const hit = tests.find(([l, f]) => !got.has(l) && f(t))
      if (!hit) return false
      got.set(hit[0], t)
    }
    for (const [l] of tests) use(l, got.has(l) ? [got.get(l)!] : initial(l))
    return true
  }
  const is = (l: string) => (t: Tok) => valid(l, [t])

  if (prop === 'background' || prop === 'mask') return layers(prop, toks, set)
  if (/^(border(-(inline|block)(-(start|end))?|-(top|right|bottom|left))?|outline|column-rule)$/.test(prop)) {
    const got = new Map<string, Tok[]>()
    if (!deal(toks, [['border-top-width', isSize], ['border-top-style', t => LINE.has(t as string) || t === 'auto' && prop === 'outline'], ['border-top-color', isColor]], (l, t) => got.set(l.slice(11), t))) return false
    for (const l of longs) set(l, got.get(/[a-z]+$/.exec(l)![0])!)
    return true
  }
  if (prop === 'border-radius') {
    const [h, v] = split(toks, '/')
    if (!h.length || h.length > 4) return false
    longs.forEach((l, i) => { const x = h[i] ?? h[i - 2] ?? h[0]; set(l, v ? [x, v[i] ?? v[i - 2] ?? v[0]] : [x]) })
    return true
  }
  if (/-radius$/.test(prop)) { set(longs[0], toks); return true }
  if (prop === 'flex') {
    if (toks.length === 1 && toks[0] === 'none') { set(longs[0], [0]); set(longs[1], [0]); set(longs[2], ['auto']); return true }
    const nums = toks.filter(t => typeof t === 'number' || isMath(t) && !hasUnit(t)), basis = toks.filter(t => !nums.includes(t))
    if (basis.length > 1 || nums.length > 3) return false
    set(longs[0], [nums[0] ?? 1]); set(longs[1], [nums[1] ?? 1])
    set(longs[2], [basis[0] ?? (nums.length === 3 ? ['px', 0] : ['%', 0])])
    return true
  }
  if (prop === 'flex-flow') return deal(toks, [[longs[0], is(longs[0])], [longs[1], is(longs[1])]])
  if (prop === 'text-decoration') {
    const lines = toks.filter(t => typeof t === 'string' && LONGHANDS.get(longs[0])!.types.has(t))
    return deal(toks.filter(t => !lines.includes(t)), [[longs[1], is(longs[1])], [longs[2], isColor], [longs[3], is(longs[3])]]) && (set(longs[0], lines.length ? lines : ['none']), true)
  }
  if (prop === 'list-style') {
    const none = toks.filter(t => t === 'none').length, rest = toks.filter(t => t !== 'none')
    const ok = deal(rest, [[longs[1], is(longs[1])], [longs[2], isImage], [longs[0], t => typeof t === 'string' || isFn(t)]])
    if (none && !rest.some(t => typeof t === 'string' && t !== 'inside' && t !== 'outside')) set(longs[0], ['none'])
    return ok
  }
  if (/^place-/.test(prop)) {
    const at = toks.findIndex((t, i) => i > 0 && !/^(baseline|center|start|end|flex-start|flex-end)$/.test(t as string) === false && !/^(first|last|safe|unsafe)$/.test(toks[i - 1] as string))
    const cut = at > 0 ? at : toks.length > 1 && !/^(first|last|safe|unsafe)$/.test(toks[0] as string) ? 1 : toks.length
    set(longs[0], toks.slice(0, cut))
    set(longs[1], cut < toks.length ? toks.slice(cut) : toks)
    return true
  }
  if (/^grid-(row|column|area)$/.test(prop)) {
    const v = split(toks, '/'), named = (t?: Tok[]) => t && t.length === 1 && typeof t[0] === 'string' && t[0] !== 'auto' ? t : ['auto']
    if (v.length > longs.length) return false
    const get = (i: number): Tok[] => v[i] ?? (longs.length === 2 ? named(v[0]) : i === 3 ? named(v[1] ?? v[0]) : named(v[0]))
    longs.forEach((l, i) => set(l, get(i)))
    return true
  }
  if (prop === 'grid-template' || prop === 'grid') {
    for (const l of longs) set(l, initial(l))
    const [rows, cols] = split(toks, '/'), flow = [rows, cols].findIndex(x => x?.includes('auto-flow'))
    if (prop === 'grid' && flow >= 0) {
      const auto = [rows, cols][flow].filter(t => t !== 'auto-flow' && t !== 'dense'), dense = [rows, cols][flow].includes('dense')
      set('grid-auto-flow', [flow ? 'column' : 'row', ...(dense ? ['dense'] : [])])
      if (auto.length) set(flow ? 'grid-auto-columns' : 'grid-auto-rows', auto)
      set(flow ? 'grid-template-rows' : 'grid-template-columns', (flow ? rows : cols) ?? ['none'])
      return true
    }
    const text = rows.filter(t => typeof t === 'string' && t[0] === '"')
    if (text.length) {
      set('grid-template-areas', text)
      const sizes: Tok[] = []
      rows.forEach((t, i) => { if (text.includes(t)) { const n = rows[i + 1]; if (n === undefined || text.includes(n) || n === '[') sizes.push('auto') } else sizes.push(t) })
      set('grid-template-rows', sizes)
    } else set('grid-template-rows', rows)
    if (cols) set('grid-template-columns', cols)
    return true
  }
  if (prop === 'font') return font(toks, set)
  if (prop === 'font-variant') {
    for (const l of longs) set(l, ['normal'])
    const v = lower(toks), pick = (l: string, re: RegExp) => { const x = v.filter(t => re.test(t as string)); if (x.length) set(l, x) }
    pick('font-variant-caps', /caps$|unicase/); pick('font-variant-numeric', /nums$|fractions$|ordinal|slashed-zero/); pick('font-variant-ligatures', /ligatures$|contextual|^none$/)
    return true
  }
  if (prop === 'transition' || prop === 'animation') {
    const lists = new Map<string, Tok[][]>(longs.map(l => [l, []]))
    for (const item of split(toks)) {
      const rest: [string, (t: Tok) => boolean][] = prop === 'transition'
        ? [[longs[1], isTime], [longs[2], isEasing], [longs[3], isTime], [longs[4], t => t === 'normal' || t === 'allow-discrete'], [longs[0], t => typeof t === 'string']]
        : [[longs[1], isTime], [longs[2], isEasing], [longs[3], isTime], [longs[4], is(longs[4])], [longs[5], is(longs[5])], [longs[6], is(longs[6])], [longs[7], is(longs[7])], [longs[0], t => typeof t === 'string']]
      if (!deal(item, rest, (l, t) => lists.get(l)!.push(t))) return false
    }
    for (const [l, v] of lists) set(l, join(v))
    return true
  }
  if (prop === 'white-space') {
    const w = ({ normal: 'collapse wrap', nowrap: 'collapse nowrap', pre: 'preserve nowrap', 'pre-wrap': 'preserve wrap', 'pre-line': 'preserve-breaks wrap', 'break-spaces': 'break-spaces wrap' } as Record<string, string>)[toks[0] as string]?.split(' ')
    if (w && only(1)) { set(longs[0], [w[0]]); set(longs[1], [w[1]]); return true }
    return deal(toks, [[longs[0], is(longs[0])], [longs[1], is(longs[1])]])
  }
  if (prop === 'text-wrap') return deal(toks, [[longs[0], is(longs[0])], [longs[1], is(longs[1])]])
  if (prop === 'columns') return deal(toks.filter(t => t !== 'auto'), [[longs[1], t => typeof t === 'number'], [longs[0], isSize]])
  if (prop === 'container') { const [name, type] = split(toks, '/'); set(longs[0], name); set(longs[1], type ? lower(type) : ['normal']); return true }
  if (prop === '-webkit-text-stroke') return deal(toks, [[longs[0], isSize], [longs[1], isColor]])
  if (prop === 'border-image') { for (const l of longs) set(l, initial(l)); set(longs[0], [toks.find(isImage) ?? 'none']); return true }
  if (prop === 'text-emphasis') { set(longs[1], [toks.find(isColor) ?? 'currentcolor']); set(longs[0], toks.filter(t => !isColor(t))); return true }
  if (prop === 'animation-range') { set(longs[0], toks); set(longs[1], ['normal']); return true }
  if (prop === 'all') return false
  // One to four values for box sides, one or two for pairs.
  if (toks.length > Math.min(4, longs.length)) return false
  longs.forEach((l, i) => set(l, [longs.length === 4 ? toks[i] ?? toks[i - 2] ?? toks[0] : toks[i] ?? toks[0]]))
  return true
}
const hasUnit = (t: Tok): boolean => isDim(t) || (isFn(t) && t.a.some(hasUnit))

function font(toks: Tok[], set: (l: string, t: Tok[]) => void): boolean {
  if (toks.length === 1) return false // caption, menu and other system fonts
  for (const l of SHORTHANDS.font) set(l, LONGHANDS.get(l)!.initial)
  const sizes = LONGHANDS.get('font-size')!.types
  const at = toks.findIndex(t => (isDim(t) && t[0] !== 'deg') || isMath(t) || (typeof t === 'string' && t !== 'normal' && sizes.has(t.toLowerCase())))
  if (at < 0) return false
  for (const t of lower(toks.slice(0, at))) {
    if (t === 'normal') continue
    const l = ['font-style', 'font-weight', 'font-stretch'].find(x => valid(x, [t])) ?? (t === 'small-caps' ? 'font-variant-caps' : '')
    if (!l) return false
    set(l, [t])
  }
  set('font-size', lower([toks[at]]))
  const slash = toks[at + 1] === '/', family = toks.slice(at + (slash ? 3 : 1))
  if (slash) set('line-height', lower([toks[at + 2]]))
  if (!family.length) return false
  set('font-family', family)
  return true
}

function layers(kind: string, toks: Tok[], set: (l: string, t: Tok[]) => void): boolean {
  const parts = ['image', 'position', 'size', 'repeat', 'attachment', 'origin', 'clip', 'composite', 'mode'].filter(p => SHORTHANDS[kind].includes(`${kind}-${p}`))
  const lists = Object.fromEntries(parts.map(p => [p, [] as Tok[][]])), all = split(toks)
  let last: Tok = 'transparent'
  for (const [i, layer] of all.entries()) {
    const got: Record<string, Tok[]> = {}
    let slash = false
    for (const t of layer) {
      const put = (p: string) => (got[p] ??= []).push(t)
      if (t === '/') slash = true
      else if (t === 'none' || isImage(t)) put('image')
      else if (slash && (isSize(t) || /^(auto|cover|contain)$/.test(t as string)) && (got.size?.length ?? 0) < 2) put('size')
      else if (isSize(t) || /^(left|right|top|bottom|center)$/.test(t as string)) put('position')
      else if (/^(repeat|no-repeat|repeat-x|repeat-y|space|round)$/.test(t as string)) put('repeat')
      else if (/^(fixed|local|scroll)$/.test(t as string) && kind === 'background') put('attachment')
      else if (/^((border|padding|content|fill|stroke|view)-box|text|no-clip)$/.test(t as string)) { if (got.origin || t === 'text' || t === 'no-clip') (got.clip = [t]); else { put('origin'); got.clip = [t] } }
      else if (/^(add|subtract|intersect|exclude)$/.test(t as string) && kind === 'mask') put('composite')
      else if (/^(alpha|luminance|match-source)$/.test(t as string) && kind === 'mask') put('mode')
      else if (kind === 'background' && i === all.length - 1 && last === 'transparent' && isColor(t)) last = t
      else return false
    }
    for (const p of parts) lists[p].push(got[p] ?? LONGHANDS.get(`${kind}-${p}`)!.initial)
  }
  for (const p of parts) set(`${kind}-${p}`, join(lists[p]))
  if (kind === 'background') set('background-color', [last])
  return true
}
