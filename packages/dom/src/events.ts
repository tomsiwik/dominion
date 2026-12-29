/** Event, EventTarget and dispatch with capture and bubbling. No dependency, so the main context can use it too. */

type Listener = ((ev: any) => void) | { handleEvent(ev: any): void }
interface Entry { fn: Listener; capture: boolean; once: boolean; passive: boolean; gone: boolean }

/** target, currentTarget and eventPhase are getters, because Solid and Svelte redefine them on the event. */
export class Event {
  static NONE = 0; static CAPTURING_PHASE = 1; static AT_TARGET = 2; static BUBBLING_PHASE = 3
  type: string
  bubbles: boolean; cancelable: boolean; composed: boolean
  defaultPrevented = false; isTrusted: boolean
  timeStamp = now()
  _target: any = null; _at: any = null; _phase = 0
  _stop = false; _stopNow = false; _passive = false; _path: any[] = []
  constructor(type: string, init?: any) {
    this.type = String(type)
    this.bubbles = !!init?.bubbles; this.cancelable = !!init?.cancelable; this.composed = !!init?.composed; this.isTrusted = !!init?.isTrusted
  }
  get target() { return this._target }
  get srcElement() { return this._target }
  get currentTarget() { return this._at }
  get eventPhase() { return this._phase }
  get cancelBubble() { return this._stop }
  set cancelBubble(v: boolean) { if (v) this._stop = true }
  get returnValue() { return !this.defaultPrevented }
  set returnValue(v: any) { if (v === false) this.preventDefault() }
  preventDefault() { if (this.cancelable && !this._passive) this.defaultPrevented = true }
  stopPropagation() { this._stop = true }
  stopImmediatePropagation() { this._stop = this._stopNow = true }
  composedPath(): any[] { return this._path.slice() }
  initEvent(type: string, bubbles = false, cancelable = false) { this.type = type; this.bubbles = bubbles; this.cancelable = cancelable }
  getModifierState(key: string) { return !!(this as any)[{ Control: 'ctrlKey', Shift: 'shiftKey', Alt: 'altKey', Meta: 'metaKey' }[key] ?? ''] }
}
const now = () => globalThis.performance?.now() ?? 0

type EventClass = { new (type: string, init?: any): any; prototype: any }
/** An event class with these fields, which its init object can set. */
const kind = (Base: EventClass, fields: Record<string, unknown>): EventClass => class extends Base {
  constructor(type: string, init?: any) {
    super(type, init)
    for (const k in fields) (this as any)[k] = init?.[k] === undefined ? fields[k] : init[k]
  }
}
const KEYS = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false }
export const UIEvent = kind(Event, { detail: 0, view: null })
export class MouseEvent extends kind(UIEvent, { ...KEYS, clientX: 0, clientY: 0, screenX: 0, screenY: 0, movementX: 0, movementY: 0, button: 0, buttons: 0, relatedTarget: null }) {
  get x(): number { return (this as any).clientX }
  get y(): number { return (this as any).clientY }
  get pageX(): number { return this.x + (globalThis as any).scrollX || this.x }
  get pageY(): number { return this.y + (globalThis as any).scrollY || this.y }
  get offsetX(): number { return this.x - (this.target?.getBoundingClientRect?.().left ?? 0) }
  get offsetY(): number { return this.y - (this.target?.getBoundingClientRect?.().top ?? 0) }
}
export const PointerEvent = kind(MouseEvent as any, { pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1, pressure: 0, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0 })
export class WheelEvent extends kind(MouseEvent as any, { deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0 }) { static DOM_DELTA_PIXEL = 0; static DOM_DELTA_LINE = 1; static DOM_DELTA_PAGE = 2 }
export const DragEvent = kind(MouseEvent as any, { dataTransfer: null })
export const KeyboardEvent = kind(UIEvent, { ...KEYS, key: '', code: '', location: 0, keyCode: 0, which: 0, charCode: 0, repeat: false, isComposing: false })
export const InputEvent = kind(UIEvent, { data: null, inputType: '', isComposing: false })
export const FocusEvent = kind(UIEvent, { relatedTarget: null })
export const CompositionEvent = kind(UIEvent, { data: '' })
export const CustomEvent = kind(Event, { detail: null })
export const SubmitEvent = kind(Event, { submitter: null })
export const PopStateEvent = kind(Event, { state: null })
export const HashChangeEvent = kind(Event, { oldURL: '', newURL: '' })
export const StorageEvent = kind(Event, { key: null, oldValue: null, newValue: null, url: '', storageArea: null })
export const MessageEvent = kind(Event, { data: null, origin: '', lastEventId: '', source: null, ports: [] })
export const CloseEvent = kind(Event, { code: 0, reason: '', wasClean: false })
export const ErrorEvent = kind(Event, { error: null, message: '', filename: '', lineno: 0, colno: 0 })
export const PromiseRejectionEvent = kind(Event, { promise: null, reason: undefined })
export const ProgressEvent = kind(Event, { lengthComputable: false, loaded: 0, total: 0 })
export const ClipboardEvent = kind(Event, { clipboardData: null })
export const ToggleEvent = kind(Event, { oldState: '', newState: '' })
export const TransitionEvent = kind(Event, { propertyName: '', elapsedTime: 0, pseudoElement: '' })
export const AnimationEvent = kind(Event, { animationName: '', elapsedTime: 0, pseudoElement: '' })
export const AnimationPlaybackEvent = kind(Event, { currentTime: null, timelineTime: null })
export const MediaQueryListEvent = kind(Event, { matches: false, media: '' })
/** Everything above, for the runtime to put on window. */
export const eventClasses: Record<string, EventClass> = {
  Event, UIEvent, MouseEvent: MouseEvent as any, PointerEvent, WheelEvent: WheelEvent as any, DragEvent, KeyboardEvent, InputEvent, FocusEvent, CompositionEvent, CustomEvent, SubmitEvent, PopStateEvent,
  HashChangeEvent, StorageEvent, MessageEvent, CloseEvent, ErrorEvent, PromiseRejectionEvent, ProgressEvent, ClipboardEvent, ToggleEvent, TransitionEvent, AnimationEvent, AnimationPlaybackEvent, MediaQueryListEvent,
}
for (const k in eventClasses) Object.defineProperty(eventClasses[k], 'name', { value: k, configurable: true })

/** Reports an error the way a browser does: an `error` event on window if someone listens, otherwise console.error. */
export function reportError(error: unknown) {
  const g = globalThis as any
  const report = g.reportError
  if (typeof report === 'function' && report !== reportError) report(error)
  else if (g._ls?.error?.length) {
    const ev = new ErrorEvent('error', { error, message: String((error as any)?.message ?? error), cancelable: true })
    invoke(g, ev, false)
    if (!ev.defaultPrevented) g.console.error(error)
  } else g.console.error(error)
}

function invoke(node: any, ev: Event, capture: boolean) {
  const list: Entry[] | undefined = node._ls?.[ev.type]
  ev._at = node
  node._react?.(ev, capture)
  if (ev._stopNow) return
  if (list) for (const l of list.slice()) {
    if (l.capture !== capture || l.gone) continue
    if (l.once) off(node, ev.type, l)
    ev._passive = l.passive
    try { typeof l.fn === 'function' ? l.fn.call(node, ev) : l.fn.handleEvent(ev) } catch (e) { reportError(e) }
    ev._passive = false
    if (ev._stopNow) return
  }
  if (!capture) {
    const fn = node['on' + ev.type]
    if (typeof fn === 'function') try { if (fn.call(node, ev) === false) ev.preventDefault() } catch (e) { reportError(e) }
  }
}

function off(node: any, type: string, l: Entry) {
  l.gone = true
  node._ls[type] = node._ls[type].filter((x: Entry) => x !== l)
  node._listen?.(type)
}

/** The event being dispatched right now, like `window.event`. React reads it to pick an update's priority. */
export let current: Event | undefined

export function dispatch(target: any, ev: any): boolean {
  let foreign: any
  if (!(ev instanceof Event)) { // Node's own Event class in tests
    foreign = ev
    ev = new Event(ev.type, ev)
    ev.key = foreign.key; ev.detail = foreign.detail
  }
  const path: any[] = []
  let seen: any[] | null = null // the target as each node on the path sees it, once a shadow tree is involved
  let as = target
  for (let n = target; n;) {
    path.push(n)
    seen?.push(as)
    if (n.host && n.nodeType === 11) { // out of a shadow tree
      if (!ev.composed && target.getRootNode() === n) break
      seen ??= path.map(() => as)
      if (as.getRootNode?.() === n) as = n.host
    }
    n = n._eventParent?.() ?? null
  }
  ev._target = target; ev._path = path; ev._stop = ev._stopNow = false
  const before = current
  current = ev
  const at = (i: number) => { if (seen) ev._target = seen[i]; ev._phase = path[i] === ev._target ? 2 : 0 }
  try {
    for (let i = path.length - 1; i >= 0 && !ev._stop; i--) { at(i); ev._phase ||= 1; invoke(path[i], ev, true) }
    for (let i = 0; i < path.length && !ev._stop; i++) {
      at(i)
      if (!ev._phase) { if (!ev.bubbles) { if (seen) continue; break } ev._phase = 3 }
      invoke(path[i], ev, false)
    }
  } finally { current = before }
  if (seen) ev._target = seen.at(-1)
  ev._phase = 0; ev._at = null; ev._path = []
  if (ev.defaultPrevented) foreign?.preventDefault()
  return !ev.defaultPrevented
}

export class EventTarget {
  /** Does anything listen to the wheel? Only then the core has to ask before it scrolls. */
  static _wheel = false
  static _wheelWanted: (() => void) | null = null
  static _useWheel() { if (!EventTarget._wheel) { EventTarget._wheel = true; EventTarget._wheelWanted?.() } }
  _ls: Record<string, Entry[]> | undefined = undefined
  /** Called when the listeners of a type change. */
  _listen?(type: string): void
  _eventParent?(): any
  /** React's handler on root and portal containers. It runs before the other listeners. */
  declare _react?: (ev: Event, capture: boolean) => void
  addEventListener(type: string, fn: Listener | null, opts?: boolean | { capture?: boolean; once?: boolean; passive?: boolean; signal?: any }) {
    if (!fn) return
    const o = typeof opts === 'object' && opts ? opts : { capture: !!opts }
    if (o.signal?.aborted) return
    if (type === 'wheel') EventTarget._useWheel()
    const capture = !!o.capture
    const all = (this._ls ??= Object.create(null) as Record<string, Entry[]>)
    const list = (all[type] ??= [])
    if (list.some(l => l.fn === fn && l.capture === capture)) return
    list.push({ fn, capture, once: !!o.once, passive: !!o.passive, gone: false })
    o.signal?.addEventListener?.('abort', () => this.removeEventListener(type, fn, capture), { once: true })
    this._listen?.(type)
  }
  removeEventListener(type: string, fn: Listener | null, opts?: boolean | { capture?: boolean }) {
    const capture = typeof opts === 'object' && opts ? !!opts.capture : !!opts
    const l = this._ls?.[type]?.find(l => l.fn === fn && l.capture === capture)
    if (l) off(this, type, l)
  }
  dispatchEvent(ev: any): boolean { return dispatch(this, ev) }
}
