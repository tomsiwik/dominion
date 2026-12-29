/** Messages between a JS context and the Blood core. Each is one JSON object. Change this file first. */

/** Context 0 is main. A window's context has the window's id, starting at 1. */
export type Ctx = number

/** Installed by crates/dominion-js on globalThis before any script runs. */
export interface Bridge {
  ctx: Ctx
  info: Info
  /** Queues a message for the core. Never blocks and returns nothing. */
  send(json: string): void
  /** Set by packages/runtime. The core calls it with one JSON message. Returning true cancels the default action of an input event: typing, scrolling, moving focus. */
  onmessage: ((json: string) => boolean | void) | null
  /**
   * 'preload' in the context of an isolated preload script, which has the same ctx as its window's page. Left out everywhere else.
   * That context has send, onmessage, info, now, random, asset, fetch, socket, cross and oncross, and nothing more.
   */
  world?: 'preload'
  /**
   * Only in a window with an isolated preload script, in both of its contexts. Calls the other one's oncross at once and returns its text.
   * null when the other one has no oncross, threw, returned something else than a string, or is gone. The only way between the two: native code
   * passes text and never an object. The page can call it with any text, so the preload side treats all of it as untrusted.
   */
  cross?(text: string): string | null
  /** Set by packages/runtime, which also owns the format of the text. */
  oncross?: ((text: string) => string) | null
  /** Milliseconds since the context started, with fractions */
  now(): number
  /** n cryptographically secure bytes, in hex */
  random(n: number): string
  /** Window contexts only. Applies `ops`, lays out, and answers at once. For getBoundingClientRect, scroll sizes and text measuring. */
  sync(json: string): string
  /** Window contexts only. Canvas, WebGL and WebGPU, installed by crates/dominion-gfx. packages/canvas types it. */
  gfx?: unknown
  /** Context 0 only: calls any C function or Objective-C method. Installed by crates/dominion-native, typed by packages/native. Pages must never get it. */
  native?: unknown
  /**
   * A file of the app, by its path inside the app directory, or null if there is none. Refuses paths that lead outside, links included.
   * The only way a page reads files. For fetch(), images, fonts and wasm.
   */
  asset(path: string): ArrayBuffer | null
  /**
   * Starts a script of the app on its own thread, with runtime.js evaluated first. Its context has only send, onmessage, info, now, random, asset, fetch and socket.
   * Messages are JSON strings. onerror gets the text of an uncaught error.
   */
  worker?(path: string, onmessage: (json: string) => void, onerror: (text: string) => void): { post(json: string): void; terminate(): void }
  /**
   * One HTTP request, for fetch, XMLHttpRequest and EventSource, and for main's net. request is JSON {url, method, headers: [name, value][], redirect}.
   * on gets {"t":"head",status,statusText,url,headers}, then {"t":"data"} with a chunk each time, then {"t":"end"} or {"t":"error",message}.
   * From pages and workers the core enforces CORS as browsers do, with the origin "https://dominion.invalid": preflights, Access-Control-Allow-Origin, and only readable headers.
   * Hosts under `connect` in dominion.json skip CORS. http and https only. Context 0 has no CORS.
   */
  fetch(request: string, body: ArrayBuffer | null, on: (event: string, chunk?: ArrayBuffer) => void): { abort(): void }
  /** ws and wss only. on gets {"t":"open",protocol}, {"t":"message",text} or {"t":"message"} with a buffer, {"t":"close",code,reason,clean}, {"t":"error"}. Sends the Origin header. */
  socket(url: string, protocols: string[], on: (event: string, data?: ArrayBuffer) => void): { send(data: string | ArrayBuffer): void; close(code?: number, reason?: string): void }
  /** Modules the runtime and page bundles must share, such as the DOM classes. Filled by the Vite plugin's build. */
  shared?: Record<string, unknown>
}
export interface Info {
  name: string; version: string; platform: 'darwin' | 'linux' | 'win32'; arch: 'arm64' | 'x64'
  appPath: string; exePath: string; home: string; temp: string; userData: string
  argv: string[]; env: Record<string, string>; locale: string
  dark: boolean; width: number; height: number; scale: number
  /** From window.load, with their leading ? and # */
  query?: string; hash?: string
  /** Window contexts: localStorage as storage.save last wrote it */
  storage?: Record<string, string>
}

export type ToCore =
  | { k: 'log'; level: 'debug' | 'info' | 'warn' | 'error'; text: string }
  | { k: 'timer'; id: number; ms: number }
  | { k: 'untimer'; id: number }
  /** m is "module.method", for example "window.create". The core answers with a reply of the same id. */
  | { k: 'call'; id: number; m: string; a: Record<string, unknown> }
  /** Delivered to the other context untouched. world: to the preload script of that window. Only main may say that, the core drops it from others. */
  | { k: 'post'; to: Ctx; d: unknown; world?: 'preload' }
  /** Only from window contexts. */
  | { k: 'ops'; o: Op[] }
  /** Only from window contexts. Asks for one `raf` message at the next refresh of the window's display. */
  | { k: 'raf' }

/**
 * MessagePorts between a window's scripts and main, or through main to another window. All of it are posts to and from main, so the core needs
 * nothing new. A port that stays in one context is the runtime's own business and never gets here.
 *
 * Main owns the table. A port belongs to one script of one window, the page or its preload script, for one load. Its name (`p`) means something only in
 * that script's table: main looks it up by the window and world the core gives with each post, so a name from anywhere else is nothing. Each time
 * a port changes hands it gets a new random name, and the old one ends. Names that a page puts anywhere else are only text.
 * `v` is a value in the runtime's own checked text form (rt.pack, rt.unpack), because a page can write it.
 */
export type PortToMain =
  /** Two connected ports for the sender, who picks two random names. For a MessageChannel of which one port leaves the script. */
  | { k: 'port'; t: 'new'; a: string; b: string }
  /**
   * `ports` go along. If one of them is not the sender's, is listed twice, or is an end of this channel, the message is
   * dropped, and those that are the sender's are closed. In `v`, ['P', i] stands for ports[i], so main must keep their order.
   */
  | { k: 'port'; t: 'post'; p: string; v: unknown; ports?: string[] }
  /** Until this comes, messages wait in main: at most 1000, or 64 MB. More than that closes the channel. */
  | { k: 'port'; t: 'start'; p: string }
  /**
   * The next n `post` messages of this port were dispatched, or dropped by the runtime. Counted before the listener runs. Can be sent for many at once,
   * but always before a `close`, `post`, `window` or IPC message that closes or transfers the port. What was not reported when the port is
   * transferred goes to its next owner, from main's own copy, so the runtime must not dispatch it any more.
   */
  | { k: 'port'; t: 'done'; p: string; n: number }
  | { k: 'port'; t: 'close'; p: string }
  /** window.postMessage with ports, in a window with an isolated preload script. The ports go to the window's other script. */
  | { k: 'port'; t: 'window'; v: unknown; ports: string[] }
export type PortFromMain =
  /** `ports` are names for ports that now belong to the receiver. */
  | { k: 'port'; t: 'post'; p: string; v: unknown; ports: string[] }
  /** The other end closed, or is gone with its window. Comes after the messages before it. If the port was not started, waiting ones still come after start. */
  | { k: 'port'; t: 'close'; p: string }
  /** After `close`: nothing more will come. Main keeps the name until the runtime answers with its own `close`, after it dispatched everything. */
  | { k: 'port'; t: 'end'; p: string }
  /**
   * To both scripts of the window, in the order sent. own: the receiver sent it. Its copy has no ports.
   * One answer with own: true comes for each `window` message, with refused: true if it was dropped. The other script then gets nothing.
   */
  | { k: 'port'; t: 'window'; v: unknown; ports: string[]; own?: true; refused?: true }

/**
 * What the runtime of a page posts to main. The electron package decides: see its src/main/pages.ts.
 * Everything in it is untrusted. The window is the post's `from`, and whether the user clicked is its `user`.
 */
export type PagePost =
  /** A link or location.href to another origin. url is absolute. */
  | { k: 'dom'; t: 'navigate'; url: string }
  /** window.open, and links with target=_blank */
  | { k: 'dom'; t: 'open'; url: string; name: string; features: string }
  /** Answered with a PageReply of the same id */
  | { k: 'dom'; t: 'clipboard.readText'; id: number }
export type PageReply = { k: 'dom'; t: 'reply'; id: number } & ({ ok: true; v: unknown } | { ok: false; e: { code: string; message: string } })

export type ToJs =
  | { k: 'timer'; id: number }
  | { k: 'reply'; id: number; ok: true; v: unknown }
  | { k: 'reply'; id: number; ok: false; e: { code: string; message: string } }
  /**
   * user: the core sent a click, pointerdown or keydown to the window in the 5 seconds before it took the post.
   * world: an isolated preload script sent it, not the page.
   * Both are set by the core for posts from windows, never copied from the message.
   */
  | { k: 'post'; from: Ctx; d: unknown; user?: true; world?: 'preload' }
  /** Core events. w is the window, or 0 for the app. */
  | { k: 'ev'; n: CoreEvent; w: Ctx; d: Record<string, unknown> }
  /** t is on the clock of Bridge.now */
  | { k: 'raf'; t: number }
  /** Input on a node. v is the text for input and change, and the key name for keydown. */
  | { k: 'ui'; id: number; t: UiEvent; v?: string } & Partial<Input>
  /**
   * The user changed what text is selected, from `a`, where it began, to `b`. Both left out: nothing is. Each is a text node and an offset
   * in the `t` it was sent with, in UTF-16 units. Never a node with noSelect, and never the answer to a `pick`.
   */
  | { k: 'select'; a?: [number, number]; b?: [number, number] }

/** What ui messages carry besides their node */
export interface Input {
  /** Pointer events: points from the window's top left, on the innermost node. mods adds up shift 1, ctrl 2, alt 4, meta 8. */
  x: number; y: number; button: number; buttons: number; mods: number; clicks: number
  /** wheel */
  dx: number; dy: number
  /** keydown, keyup: to the focused node, or the root */
  key: string; code: string; repeat: boolean
  /** input: the selection, in UTF-16 units */
  start: number; end: number
  /** beforeinput, and input when it came from there */
  how: 'insertFromPaste' | 'deleteByCut'
  /** scroll */
  left: number; top: number
  /** load: the image's own size */
  w: number; h: number
}

/** What Bridge.sync takes and returns. Rects are in points from the window's top left, transforms included. */
export type SyncRequest =
  | { q: 'rects'; ops: Op[]; ids: number[] }        // [x, y, w, h][]
  /** Without transforms, and with the size of what is inside: [x, y, w, h, contentWidth, contentHeight][] */
  | { q: 'boxes'; ops: Op[]; ids: number[] }
  /** The topmost node at a point, or 0 */
  | { q: 'hit'; ops: Op[]; x: number; y: number }
  | { q: 'scroll'; ops: Op[]; id: number }          // [left, top, width, height, clientWidth, clientHeight]
  | { q: 'text'; text: string; style: NativeStyle } // [width, ascent, descent]

export type CoreEvent =
  | 'app:ready' | 'app:window-all-closed' | 'app:before-quit' | 'app:activate'
  /** To main and the window, once its native window exists and before it is shown */
  | 'window:created'
  | 'window:close' | 'window:closed' | 'window:focus' | 'window:blur' | 'window:show' | 'window:hide'
  /** Sent once per window, after its first frame with content is presented */
  | 'window:first-frame'
  | 'window:resize' | 'window:move' | 'theme' // resize d is {width,height,scale}, move d is {x,y}, theme d is {dark}
/** pointermove and wheel are sent only while the root's `ev` lists them. Moves come at most once a frame, and go on outside the window while a button is down. */
export type UiEvent = 'click' | 'input' | 'keydown' | 'keyup' | 'focus' | 'blur'
  | 'pointerdown' | 'pointermove' | 'pointerup' | 'wheel' | 'contextmenu' | 'scroll' | 'load' | 'error' | 'animationend'
  /** The user is about to copy the selected text of the page: to the focused node, or the root. Preventing it leaves the clipboard alone, and lets the handler call clipboard.writeText. */
  | 'copy'
  /** The same for cutting. When it is let through, the text goes to the clipboard, and then an editable field gets `beforeinput`. */
  | 'cut'
  /** The user pastes, and v is the clipboard's plain text. Sent only for the user's own Command-V or Edit > Paste, to the focused node or the root. What password managers mark as concealed is sent only when an editable field has the focus. */
  | 'paste'
  /** After `paste` or `cut` was let through, to an editable field whose text is about to change: v is what goes in, '' for a cut, and `how` says which. Preventing it leaves the text alone. */
  | 'beforeinput'

/**
 * Tree changes, applied in order. Ids are positive integers that a window never reuses.
 * c: create. p: replace all props. k: replace the child list. d: delete one node. r: set the root.
 * f: set only what the compositor can change without layout. Used per frame by JS animations.
 * a: start an animation the compositor runs by itself. x: cancel it. Its end arrives as a ui event 'animationend' with v = its id.
 * s: scroll to left, top. focus: move keyboard focus, 0 for none. sel: select in an input, in UTF-16 units.
 * pick: select page text from a node and offset to another, as in the `select` message, or nothing. A node that is gone clears it, an offset past the end means the end.
 */
export type Op =
  | ['c', number, Kind, Props]
  | ['p', number, Props]
  | ['k', number, number[]]
  | ['d', number]
  | ['r', number]
  | ['f', number, Fast]
  | ['a', number, string, Animation]
  | ['x', number, string]
  | ['s', number, number, number]
  | ['focus', number]
  | ['sel', number, number, number]
  | ['pick', number, number, number, number]
  | ['pick']

/** m is a 2D or 3D CSS matrix, already multiplied out, around the node's origin. tf is the same as in Style: its percentages are resolved here. */
export interface Fast { m?: number[]; tf?: Transform[]; opacity?: number; bg?: Rgba }
export interface Animation {
  frames: (Fast & { offset: number; ease?: [number, number, number, number] | 'linear' })[]
  ms: number; delay?: number; iterations?: number | 'infinite'; direction?: 'normal' | 'reverse' | 'alternate' | 'alternate-reverse'
  fill?: 'none' | 'forwards' | 'backwards' | 'both'
}

/** view: container. text: a leaf. input: one line. path: filled SVG paths, stage 1 only; svg replaces it. */
export type Kind = 'view' | 'text' | 'input' | 'path' | 'textarea' | 'image' | 'svg' | 'canvas'
export interface Props {
  s?: NativeStyle
  /**
   * Stage 2. A style's number. The first op that uses a number carries the style in `y`; later ones only name it, so
   * a thousand equal rows send it once. Numbers are never reused for another style.
   */
  yi?: number; y?: Style
  /** Stage 2, text: its characters. The node takes its style from its parent, and lays out inline among its siblings. */
  t?: string
  /** Table cells, and columns or column groups. Left out when 1. */
  colSpan?: number; rowSpan?: number; span?: number
  /** text */
  runs?: Run[]
  /** input */
  value?: string; placeholder?: string; disabled?: boolean; password?: boolean
  /** path: SVG path data, in the coordinates of box [x, y, w, h] */
  paths?: { d: string; fill: Rgba }[]; box?: [number, number, number, number]
  /** Events someone listens to. A node without any is not interactive. */
  ev?: UiEvent[]
  /** Accessible name */
  label?: string
  // Stage 2 from here on.
  /** Accessibility: ARIA role, and states such as checked by their ARIA name without aria- */
  role?: string; aria?: Record<string, string>
  /** Takes keyboard focus. Tab reaches it from 0 up. */
  tabIndex?: number
  /** input, textarea */
  readOnly?: boolean; maxLength?: number; placeholderFg?: Rgba
  /** Size when CSS sets none, left out when 20 and 2. textarea: both. input: only cols, from `size`, for types that show text. */
  cols?: number; rows?: number
  /** image: an absolute file path or a data: URL */
  src?: string
  /** canvas: the handle crates/dominion-gfx gave out */
  canvas?: number
  /** canvas, svg: the size when CSS sets none. An image has its own. */
  natural?: [number, number]
  /** svg: painted in order, in the coordinates of `box`, which is fitted as preserveAspectRatio says ("none" stretches) */
  shapes?: Shape[]; aspect?: string
}
/** Circles, lines, <use> and the like are already path data. m is an SVG matrix [a, b, c, d, e, f] to the svg's coordinates. */
export interface Shape {
  /** The element's node id, for events and rects */
  id?: number
  d?: string; text?: { t: string; x: number; y: number; anchor?: 'middle' | 'end'; ff?: string[]; fs: number; fw?: number }
  fill?: Paint; evenodd?: boolean
  stroke?: Paint; strokeW?: number; cap?: 'round' | 'square'; join?: 'round' | 'bevel'; miter?: number; dash?: number[]; dashOffset?: number
  opacity?: number; m?: number[]
}
/** A gradient's coordinates are in the shape's own */
export type Paint = Rgba | { linear: [number, number, number, number]; stops: [Rgba, number][] } | { radial: [number, number, number]; focus?: [number, number]; stops: [Rgba, number][] }
export interface Run { t: string; fg?: Rgba; fs?: number; fw?: number; mono?: boolean; bg?: Rgba; underline?: boolean }

/** 0xRRGGBBAA */
export type Rgba = number
/** Points, "fill" for the space the parent has left, "hug" for the content's size */
export type Size = number | 'fill' | 'hug'
/** top, right, bottom, left. null in a margin means auto. */
export type Edges = [number, number, number, number]

/** Already resolved: no units, variables, percentages, media queries or inheritance. Omitted means CSS's initial value. */
export interface NativeStyle {
  dir?: 'row' | 'col' | 'grid'
  /** Grid columns: a number is points, a negative number is fr (-1 is 1fr) */
  cols?: number[]
  wrap?: boolean
  w?: Size; h?: Size
  minW?: number; maxW?: number; minH?: number; maxH?: number
  pad?: Edges; margin?: [number | null, number | null, number | null, number | null]
  /** Along the main axis, and across it for wrapped rows and grids */
  gap?: number; crossGap?: number
  align?: 'start' | 'center' | 'end' | 'stretch' | 'baseline'
  justify?: 'start' | 'center' | 'end' | 'between' | 'around' | 'evenly'
  grow?: number
  bg?: Rgba; hoverBg?: Rgba; fg?: Rgba; hoverFg?: Rgba
  /** Linear gradient: angle in CSS degrees, first and last color */
  grad?: [number, Rgba, Rgba]
  borderW?: number; border?: Rgba; hoverBorder?: Rgba; radius?: number
  opacity?: number
  /** Vertical offset, blur, color */
  shadow?: [number, number, Rgba]
  clip?: boolean; scroll?: boolean
  /** Font size, weight 100..900, line height in points */
  fs?: number; fw?: number; lh?: number; mono?: boolean
  ta?: 'left' | 'center' | 'right'
  /** Taken out of flow. Offsets from the parent's edges, null where unset. */
  abs?: [number | null, number | null, number | null, number | null]
  cursor?: 'pointer'
  /** Per-side border widths, drawn in the border color. Sent instead of borderW when the sides differ. */
  borderSides?: Edges
  /** Overrides the parent's align for this child */
  alignSelf?: 'start' | 'center' | 'end' | 'stretch'
  /** Grid columns this child covers */
  span?: number
  /** Letter spacing in points */
  ls?: number
  serif?: boolean
  /** Moves the drawing without affecting layout: x, y. hoverShift replaces it while hovered. */
  shift?: [number, number]; hoverShift?: [number, number]
}

/**
 * Stage 2. Computed CSS for a layout engine that follows the CSS specs. Replaces NativeStyle, which goes once nothing reads it.
 * Relative units, var(), currentColor, media queries and inheritance are resolved. Percentages stay, because layout resolves them.
 * Omitted means CSS's initial value, also for inherited properties: every style is complete by itself.
 */
export interface Style {
  // Box
  disp?: 'none' | 'contents' | 'inline' | 'block' | 'flow-root' | 'list-item' | 'inline-block' | 'flex' | 'inline-flex' | 'grid' | 'inline-grid'
    | 'table' | 'inline-table' | 'table-row-group' | 'table-header-group' | 'table-footer-group' | 'table-row' | 'table-cell' | 'table-caption' | 'table-column' | 'table-column-group'
  pos?: 'relative' | 'absolute' | 'fixed' | 'sticky'
  /** top, right, bottom, left. null is auto, here and in margin. */
  inset?: [Len | null, Len | null, Len | null, Len | null]
  w?: Extent; h?: Extent; minW?: Extent; minH?: Extent; maxW?: Extent; maxH?: Extent
  /** box-sizing: border-box */
  bb?: boolean
  /** aspect-ratio as width / height. autoRatio: `auto <ratio>`, a replaced element's own ratio wins. */
  ratio?: number; autoRatio?: boolean
  margin?: [Len | null, Len | null, Len | null, Len | null]
  pad?: [Len, Len, Len, Len]
  float?: 'left' | 'right'; clear?: 'left' | 'right' | 'both'
  /** Each 'visible' when omitted. 'hidden' can still be scrolled by script, 'clip' cannot. */
  ox?: 'hidden' | 'clip' | 'scroll' | 'auto'; oy?: 'hidden' | 'clip' | 'scroll' | 'auto'
  z?: number; isolate?: boolean
  order?: number
  // Flex
  dir?: 'column' | 'row-reverse' | 'column-reverse'
  wrap?: 'wrap' | 'wrap-reverse'
  grow?: number; shrink?: number; basis?: Extent | 'content'
  // Alignment. Omitted: normal, or auto for the self ones.
  ai?: Align; as?: Align; ac?: Align; ji?: Align; js?: Align; jc?: Align
  /** row, column */
  gap?: [Len, Len]
  // Grid
  cols?: Track[]; rows?: Track[]; autoCols?: Track[]; autoRows?: Track[]
  /** grid-auto-flow */
  flow?: 'column' | 'row dense' | 'column dense'
  /** grid-template-areas, row by row. null is a dot. */
  areas?: (string | null)[][]
  /** start and end line */
  gridCol?: [Line | null, Line | null]; gridRow?: [Line | null, Line | null]
  // Text, inherited in CSS
  fg?: Rgba
  /** font-family in order. Generic names have no quotes in CSS and arrive as '~serif', '~sans-serif', '~monospace', '~system-ui', ... */
  ff?: string[]
  fs?: number; fw?: number
  italic?: boolean
  /** font-stretch in percent */
  stretch?: number
  /** Line height in points. Omitted: normal, from the font. */
  lh?: number
  ls?: number; wordSpace?: number
  ta?: 'left' | 'right' | 'center' | 'justify' | 'end'
  /** white-space-collapse and text-wrap-mode */
  ws?: 'preserve' | 'preserve-breaks' | 'break-spaces'; nowrap?: boolean
  balance?: boolean
  /** -webkit-font-smoothing: antialiased. Inherited. */
  thin?: boolean
  /** word-break and overflow-wrap */
  wb?: 'break-all' | 'keep-all'; ow?: 'break-word' | 'anywhere'
  indent?: Len; tab?: number; rtl?: boolean
  va?: 'sub' | 'super' | 'top' | 'text-top' | 'middle' | 'bottom' | 'text-bottom' | Len
  /** text-overflow: ellipsis, and -webkit-line-clamp */
  ellipsis?: boolean; clamp?: number
  /** All decorations that apply to this text, its ancestors' first */
  deco?: { line: ('under' | 'over' | 'through')[]; color: Rgba; style?: 'wavy' | 'dotted' | 'dashed' | 'double'; thick?: number; offset?: number }[]
  /** OpenType features and variation axes by tag */
  feat?: Record<string, number>; axes?: Record<string, number>
  textShadow?: Omit<Shadow, 'spread' | 'inset'>[]
  // Paint
  bg?: Rgba
  /** background-image, first layer on top */
  layers?: Layer[]
  /** background-clip of the color; 'text' also applies to the layers */
  bgClip?: 'padding' | 'content' | 'text'
  /** Widths after border-style is taken into account */
  bw?: Edges; bc?: [Rgba, Rgba, Rgba, Rgba]
  bs?: [LineStyle, LineStyle, LineStyle, LineStyle]
  /** Corners from the top left, clockwise. A pair is horizontal and vertical radius. */
  rad?: [Radius, Radius, Radius, Radius]
  outline?: { w: number; color: Rgba; style: LineStyle; offset?: number }
  shadow?: Shadow[]
  opacity?: number
  /** visibility: hidden. Takes space and hides itself; children carry their own value. */
  hidden?: boolean
  blend?: string
  filter?: Filter[]; backdrop?: Filter[]
  clip?: ClipShape
  mask?: Layer[]
  fit?: 'contain' | 'cover' | 'none' | 'scale-down'; fitPos?: [Len, Len]
  // Transforms: translate, rotate, scale and transform in the order they apply
  tf?: Transform[]
  /** transform-origin. Omitted: the center. */
  org?: [Len, Len, number]
  persp?: number; perspOrg?: [Len, Len]; preserve3d?: boolean; hideBack?: boolean
  // Tables
  /** On the table: horizontal and vertical, 0 when omitted */
  borderSpacing?: [number, number]; borderCollapse?: 'collapse'; tableLayout?: 'fixed'
  /** On the caption, and on a cell */
  captionSide?: 'bottom'; emptyCells?: 'hide'
  // Interaction
  cursor?: string
  /** pointer-events: none */
  inert?: boolean
  noSelect?: boolean
  /** ::selection, on the element whose text is selected. Omitted: the system's color behind the text's own. */
  selBg?: Rgba; selFg?: Rgba
  caret?: Rgba; accent?: Rgba
  /** scroll-snap-type as given, and scroll-snap-align as block, inline */
  snap?: string; snapAlign?: [string, string]
  /** The used color-scheme is dark: scroll bars. */
  dark?: boolean
  /** Hides the scrollbar */
  noBar?: boolean
  /** scrollbar-width and scrollbar-color. Omitted is auto; `none` is noBar. */
  scrollbarWidth?: 'thin'; scrollbarColor?: [thumb: Rgba, track: Rgba]
}
/** Points, or [points, percent] which add up, or the smallest or largest of several */
export type Len = number | [number, number] | ['min' | 'max', ...Len[]]
/** Omitted is auto, or none for the maximums */
export type Extent = Len | 'auto' | 'min-content' | 'max-content' | 'fit-content' | 'stretch'
export type Align = 'normal' | 'start' | 'center' | 'end' | 'flex-start' | 'flex-end' | 'stretch' | 'baseline' | 'last baseline'
  | 'space-between' | 'space-around' | 'space-evenly' | 'left' | 'right'
/** {fr}: a flexible track. {names}: names of the line at this place. {repeat}: as many as fit. */
export type Track = Len | 'auto' | 'min-content' | 'max-content' | { fr: number } | { min: Track; max: Track } | { fit: Len } | { names: string[] } | { repeat: 'auto-fill' | 'auto-fit'; tracks: Track[] }
/** A line number, a name, or how many tracks to span */
export type Line = number | string | { span: number }
export type LineStyle = 'none' | 'hidden' | 'solid' | 'dashed' | 'dotted' | 'double' | 'groove' | 'ridge' | 'inset' | 'outset'
export type Radius = Len | { x: Len; y: Len }
export interface Shadow { x: number; y: number; blur?: number; spread?: number; color: Rgba; inset?: boolean }
export type Filter = ['blur' | 'brightness' | 'contrast' | 'grayscale' | 'hue-rotate' | 'invert' | 'opacity' | 'saturate' | 'sepia', number] | ['drop-shadow', Shadow]
/** Angles in degrees. A corner such as `to top right` is a string, because its angle depends on the box. Stop positions may be missing, as in CSS. */
export type Image =
  | { url: string }
  | { linear: number | string; stops: Stop[]; repeat?: boolean; space?: string }
  | { radial: 'circle' | 'ellipse'; size: 'closest-side' | 'closest-corner' | 'farthest-side' | 'farthest-corner' | [Len, Len]; at: [Len, Len]; stops: Stop[]; repeat?: boolean; space?: string }
  | { conic: number; at: [Len, Len]; stops: Stop[]; repeat?: boolean; space?: string }
/** Color and position. A conic gradient's position is in degrees. A null color is a midpoint hint. */
export type Stop = [Rgba | null, Len?]
export interface Layer {
  img: Image
  size?: 'cover' | 'contain' | [Len | 'auto', Len | 'auto']
  pos?: [Len, Len]
  repeat?: ['repeat' | 'no-repeat' | 'space' | 'round', 'repeat' | 'no-repeat' | 'space' | 'round']
  origin?: 'border' | 'content'; clip?: 'padding' | 'content' | 'text'; fixed?: boolean; blend?: string
}
export type Transform = ['translate', Len, Len, number] | ['rotate', number, number, number, number] | ['scale', number, number, number]
  | ['skew', number, number] | ['matrix', ...number[]] | ['perspective', number]
export type ClipShape = { inset: [Len, Len, Len, Len]; rad?: [Radius, Radius, Radius, Radius] } | { circle: Len | string; at: [Len, Len] }
  | { ellipse: [Len | string, Len | string]; at: [Len, Len] } | { polygon: [Len, Len][]; evenodd?: boolean } | { path: string; evenodd?: boolean }

/** dominion.json, at the root of a built app directory */
export interface AppManifest {
  name: string; version: string
  main: string        // "main.js"
  runtime: string     // "runtime.js", evaluated first in every context
  /** What BrowserWindow.loadFile and loadURL may open, by file name. "index.html" to "renderer.js" */
  pages: Record<string, string>
  /** Origins that pages may read without CORS, such as "https://api.example.com" */
  connect?: string[]
}
