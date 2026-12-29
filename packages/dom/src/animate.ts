/**
 * Element.animate with its Animation object, and CSS transitions and @keyframes, which are the same objects started by a style change.
 * What animates is kept per element in `_over`: CSS text by property, laid over the element's inline style until the animation lets go.
 */
import { animations, easing, interpolate, transitions, type Motion } from '@dominion/css/motion'
import type { Computed } from '@dominion/css/next'
import { hyphen, markStyle, type Document, type Element } from './dom.ts'
import { AnimationEvent, AnimationPlaybackEvent, EventTarget, TransitionEvent, dispatch, reportError } from './events.ts'

export interface Keyframe { offset: number | null; at: number; easing: string; composite: string; style: Record<string, string> }
const property = (k: string) => k === 'cssOffset' ? 'offset' : k === 'cssFloat' ? 'float' : k.startsWith('--') ? k : hyphen(k)
const camel = (k: string) => k.startsWith('--') ? k : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
const UNITLESS = /^(opacity|z-index|order|flex(-grow|-shrink)?|line-height|font-weight|scale|orphans|widows|zoom|aspect-ratio|(fill|stroke|flood|stop)-opacity|stroke-(dasharray|dashoffset|miterlimit|width))$/
const cssText = (k: string, v: unknown) => typeof v === 'number' && v !== 0 && !UNITLESS.test(k) && !k.startsWith('--') ? v + 'px' : String(v)

/** Both forms of the first argument of animate(): a list of frames, or a list of values per property. */
export function keyframes(input: any): Keyframe[] {
  let list: Keyframe[] = []
  if (input == null) return list
  if (typeof input[Symbol.iterator] === 'function') for (const f of input) {
    const style: Record<string, string> = {}
    for (const k in f) if (!/^(offset|easing|composite)$/.test(k) && f[k] != null) { const p = property(k); style[p] = cssText(p, f[k]) }
    list.push({ offset: f.offset ?? null, at: 0, easing: f.easing ?? 'linear', composite: f.composite ?? 'auto', style })
  }
  else {
    const by = new Map<number, Keyframe>(), all = (v: any) => Array.isArray(v) ? v : [v], offsets = input.offset === undefined ? [] : all(input.offset), eases = input.easing === undefined ? ['linear'] : all(input.easing)
    for (const k in input) if (!/^(offset|easing|composite)$/.test(k) && input[k] != null) {
      const values = all(input[k]), p = property(k)
      values.forEach((v, i) => {
        const at = offsets[i] ?? (values.length === 1 ? 1 : i / (values.length - 1))
        let f = by.get(at)
        if (!f) by.set(at, f = { offset: at, at, easing: 'linear', composite: 'auto', style: {} })
        if (v != null) f.style[p] = cssText(p, v)
      })
    }
    list = [...by.values()].sort((a, b) => a.at - b.at)
    list.forEach((f, i) => { f.easing = eases[i % eases.length] })
  }
  let last = 0
  for (const f of list) if (f.offset !== null) {
    if (!(f.offset >= last && f.offset <= 1)) throw new TypeError('Offsets must be between 0 and 1, in order.')
    last = f.offset
  }
  // Frames without an offset are spread evenly between those that have one.
  const n = list.length
  list.forEach((f, i) => { f.at = f.offset ?? (i === n - 1 ? 1 : i === 0 ? 0 : NaN) })
  for (let i = 1, from = 0; i < n; i++) if (!Number.isNaN(list[i].at)) { for (let k = from + 1; k < i; k++) list[k].at = list[from].at + (list[i].at - list[from].at) * (k - from) / (i - from); from = i }
  return list
}

const TIMING = { delay: 0, endDelay: 0, fill: 'auto', iterationStart: 0, iterations: 1, duration: 'auto' as number | 'auto', direction: 'normal', easing: 'linear' }
export class KeyframeEffect {
  target: Element | null
  pseudoElement: string | null; composite: string
  _frames: Keyframe[]
  _timing = { ...TIMING }
  _ease = (t: number) => t
  _owner: Animation | null = null
  constructor(target: Element | null, frames: any, options: any = {}) {
    if (typeof options === 'number') options = { duration: options }
    this.target = target; this._frames = keyframes(frames)
    this.pseudoElement = options?.pseudoElement ?? null; this.composite = options?.composite ?? 'replace'
    this.updateTiming(options)
  }
  getKeyframes() { return this._frames.map(f => ({ offset: f.offset, computedOffset: f.at, easing: f.easing, composite: f.composite, ...Object.fromEntries(Object.entries(f.style).map(([k, v]) => [camel(k), v])) })) }
  setKeyframes(frames: any) { this._frames = keyframes(frames); this._owner?._touch() }
  getTiming() { return { ...this._timing } }
  updateTiming(o: any = {}) {
    for (const k in TIMING) if (o?.[k] !== undefined) (this._timing as any)[k] = o[k]
    const t = this._timing
    if (t.duration !== 'auto' && !(t.duration >= 0)) throw new TypeError('duration must be non-negative or auto.')
    if (!(t.iterations >= 0)) throw new TypeError('iterationCount must be non-negative.')
    this._ease = easing(t.easing)
    this._owner?._touch()
  }
  get _duration() { return Number(this._timing.duration === 'auto' ? 0 : this._timing.duration) }
  get _active() { const d = this._duration, n = this._timing.iterations; return d && n ? d * n : 0 }
  get _end() { return Math.max(0, this._timing.delay + this._active + this._timing.endDelay) }
  /** The Web Animations timing model: [phase, progress, iteration] at a time of the animation. */
  _at(local: number | null, rate = 1): ['idle' | 'before' | 'active' | 'after', number | null, number | null] {
    if (local === null) return ['idle', null, null]
    const t = this._timing, d = this._duration, active = this._active, end = this._end, start = Math.max(0, Math.min(t.delay, end)), stop = Math.max(0, Math.min(t.delay + active, end))
    const phase = local < start || rate < 0 && local === start ? 'before' : local > stop || rate >= 0 && local === stop ? 'after' : 'active'
    const time = phase === 'active' ? local - t.delay : phase === 'before' ? /^(backwards|both)$/.test(t.fill) ? 0 : null : /^(forwards|both)$/.test(t.fill) ? Math.max(0, Math.min(local - t.delay, active)) : null
    if (time === null) return [phase, null, null]
    const overall = (d ? time / d : phase === 'before' ? 0 : t.iterations) + t.iterationStart
    let p = overall === Infinity ? t.iterationStart % 1 : overall % 1
    if (p === 0 && phase !== 'before' && time === active && t.iterations) p = 1
    const i = overall === Infinity ? Infinity : p === 1 ? Math.floor(overall) - 1 : Math.floor(overall)
    const back = t.direction === 'reverse' || t.direction !== 'normal' && (i + (t.direction === 'alternate-reverse' ? 1 : 0)) % 2 === 1
    return [phase, this._ease(back ? 1 - p : p), i]
  }
  getComputedTiming() {
    const a = this._owner, [, progress, currentIteration] = this._at(a ? a.currentTime : null, a?.playbackRate)
    return { ...this._timing, fill: this._timing.fill === 'auto' ? 'none' : this._timing.fill, duration: this._duration, activeDuration: this._active, endTime: this._end, localTime: a ? a.currentTime : null, progress, currentIteration }
  }
  /** Writes the values at a progress into `out`. `base` gives the value below: from earlier animations, or the element's own. */
  _write(p: number, out: Record<string, string>, base: (prop: string) => string) {
    const props = new Set(this._frames.flatMap(f => Object.keys(f.style)))
    for (const k of props) {
      const list = this._frames.filter(f => k in f.style), under = () => out[k] ?? base(k), first = list[0], last = list.at(-1)!
      if (first.at > 0) list.unshift({ ...first, at: 0, easing: 'linear', composite: 'replace', style: { [k]: under() } })
      if (last.at < 1) list.push({ ...last, at: 1, composite: 'replace', style: { [k]: under() } })
      let i = 0
      while (i < list.length - 2 && list[i + 1].at <= p) i++
      const a = list[i], b = list[i + 1] ?? a, t = b.at === a.at ? 1 : (p - a.at) / (b.at - a.at)
      const value = (f: Keyframe) => (f.composite === 'auto' ? this.composite : f.composite) === 'replace' ? f.style[k] : add(k, under(), f.style[k])
      out[k] = a === b ? value(a) : interpolate(k, value(a), value(b), easingOf(a.easing)(t))
    }
  }
}
/** composite: 'add'. Lists follow each other, numbers are summed. */
function add(k: string, under: string, v: string) {
  if (/^(transform|filter|box-shadow|text-shadow)$/.test(k)) return under === 'none' || !under ? v : v === 'none' ? under : under + (k.endsWith('shadow') ? ', ' : ' ') + v
  const a = parseFloat(under), b = parseFloat(v)
  return Number.isFinite(a) && Number.isFinite(b) && under.replace(/^[-+\d.e]+/, '') === v.replace(/^[-+\d.e]+/, '') ? a + b + v.replace(/^[-+\d.e]+/, '') : v
}
const eases = new Map<string, (t: number) => number>()
const easingOf = (css: string) => { let f = eases.get(css); if (!f) { if (eases.size > 500) eases.clear(); eases.set(css, f = easing(css)) } return f }

const deferred = () => { let resolve!: (v: any) => void, reject!: (e: any) => void; const promise = new Promise<any>((a, b) => { resolve = a; reject = b }); promise.catch(() => {}); return { promise, resolve, reject, done: false } }
let order = 0

export class Animation extends EventTarget {
  id = ''
  effect: KeyframeEffect | null
  timeline: any
  onfinish: any = null; oncancel: any = null; onremove: any = null
  replaceState = 'active'; pending = false
  _doc: Document
  _start: number | null = null; _hold: number | null = null; _rate = 1
  _finished = deferred(); _ready: Promise<Animation> = Promise.resolve(this)
  _order = order++
  /** For CSS: which transition or animation it is, and what was already told about it */
  _css: { kind: string; name: string; to?: string; phase: string; turn: number } | null = null
  constructor(effect: KeyframeEffect | null = null, timeline?: any) {
    super()
    this._doc = effect?.target?.ownerDocument ?? (globalThis as any).document
    this.effect = effect; this.timeline = timeline === undefined ? this._doc?.timeline : timeline
    if (effect) effect._owner = this
  }
  /** The time of this frame. Between frames that nothing asked for, the real time. */
  get _clock(): number { const c = this._doc._clock; return c.asked ? c.now : c.now = c.time() }
  get ready() { return this._ready }
  get finished() { return this._finished.promise }
  get startTime() { return this._start }
  set startTime(v: number | null) { const now = this.currentTime; this._start = v; this._hold = v === null ? now : null; this._touch() }
  get currentTime(): number | null { return this._hold ?? (this._start === null ? null : (this._clock - this._start) * this._rate) }
  set currentTime(v: number | null) {
    if (v === null) { if (this.currentTime !== null) throw new TypeError('currentTime may not be changed from resolved to unresolved'); return }
    if (this._hold !== null || this._start === null || !this._rate) { this._hold = v; if (this._start !== null) { this._start = null; if (this._playing) this._go(v) } } else this._go(v)
    this._touch()
  }
  _playing = false
  _go(at: number) { this._hold = null; this._start = this._clock - at / (this._rate || 1); if (!this._rate) this._hold = at }
  get playbackRate() { return this._rate }
  set playbackRate(v: number) { const now = this.currentTime; this._rate = v; if (now !== null && this._playing) this._go(now); this._touch() }
  updatePlaybackRate(v: number) { this.playbackRate = v }
  get playState(): string {
    const t = this.currentTime
    return t === null ? 'idle' : !this._playing ? 'paused' : this._over(t) ? 'finished' : 'running'
  }
  _over(t: number) { return this._rate > 0 ? t >= (this.effect?._end ?? 0) : this._rate < 0 && t <= 0 }
  play() {
    const end = this.effect?._end ?? 0, t = this.currentTime
    const at = this._rate >= 0 ? t === null || t < 0 || t >= end ? 0 : t : t === null || t <= 0 || t > end ? end : t
    if (at === Infinity) throw new DOMException('Cannot play a reversed animation without an end.', 'InvalidStateError')
    this._playing = true
    this._go(at)
    if (this._finished.done) this._finished = deferred()
    this._ready = Promise.resolve(this)
    this._touch()
  }
  pause() { const t = this.currentTime ?? (this._rate >= 0 ? 0 : this.effect?._end ?? 0); this._playing = false; this._hold = t; this._start = null; if (this._finished.done) this._finished = deferred(); this._touch() }
  reverse() { const t = this.currentTime; this._rate = -this._rate; if (t !== null) this._hold = t; this.play() }
  finish() {
    const end = this.effect?._end ?? 0
    if (!this._rate || this._rate > 0 && end === Infinity) throw new DOMException('Cannot finish an animation without an end.', 'InvalidStateError')
    this._playing = true
    this._go(this._rate > 0 ? end : 0)
    this._settle()
    this._touch()
  }
  cancel() {
    if (this.currentTime === null) return
    this._start = this._hold = null; this._playing = false
    if (!this._finished.done) this._finished.reject(new DOMException('The user aborted a request.', 'AbortError'))
    this._finished = deferred()
    this._tell('cancel', null)
    this._touch()
  }
  persist() { this.replaceState = 'persisted' }
  commitStyles() {
    const el = this.effect?.target as any
    if (!el?.isConnected) throw new DOMException('Target element is not rendered.', 'InvalidStateError')
    const now = overlay(el, this)
    for (const k of new Set(this.effect!._frames.flatMap(f => Object.keys(f.style)))) if (now[k] !== undefined) el.style.setProperty(k, now[k])
  }
  _tell(type: string, currentTime: number | null) { const ev = new AnimationPlaybackEvent(type, { currentTime, timelineTime: this._clock }); queueMicrotask(() => dispatch(this, ev)) }
  /** At its end the time stops there. */
  _settle() {
    const t = this.currentTime
    if (t === null || !this._playing || !this._over(t)) return
    this._hold = this._rate > 0 ? Math.min(t, this.effect?._end ?? 0) : 0
    if (this._finished.done) return
    this._finished.done = true
    this._finished.resolve(this)
    this._tell('finish', this._hold)
  }
  /** The compositor runs it: the node it was given for, and the name it has there */
  _native: { id: number; name: string } | null = null
  _turn = 0
  _touch() { this._turn++; this._doc?._clock.add(this) }
  /** Has it something to show, or something still to come? */
  get _live() { return this.currentTime !== null && (this.playState !== 'finished' || this.effect?._at(this.currentTime, this._rate)[1] !== null) }
}

/** The values of all animations on an element right now. Later ones win, transitions are the lowest. */
export function overlay(el: Element, last?: Animation | null, drawn = false): Record<string, string> {
  const out: Record<string, string> = {}, base = (p: string) => el.ownerDocument._value?.(el, p) ?? (el._style?.[camel(p)] as string) ?? ''
  for (const a of el._anims ?? []) {
    if (drawn && a._native) continue
    const p = a.effect!._at(a.currentTime, a._rate)[1]
    if (p !== null) a.effect!._write(p, out, base)
    if (a === last) break
  }
  return out
}
const rank = (a: Animation) => a._css ? a._css.kind === 'transition' ? 0 : 1 : 2

/** document.timeline, and the frame loop. It stops when nothing moves. */
export class Clock {
  now = 0
  doc: Document
  live = new Set<Animation>()
  asked = false
  constructor(doc: Document) { this.doc = doc; this.now = this.time() }
  time() { return globalThis.performance?.now() ?? Date.now() }
  /** An animation started or changed. */
  add(a: Animation) {
    this.live.add(a)
    const el = a.effect?.target
    if (el) {
      const list = (el._anims ??= []) as Animation[]
      if (!list.includes(a)) { list.push(a); list.sort((x, y) => rank(x) - rank(y) || x._order - y._order) }
      this.show(el)
    }
    this.plan()
  }
  timer: any = null
  /** A tick each frame while JavaScript draws something. For what the compositor runs, one at its next event. */
  plan() {
    const view = this.doc.defaultView ?? globalThis
    if (this.timer !== null) { view.clearTimeout(this.timer); this.timer = null }
    if (!this.live.size) return
    let wait = Infinity
    for (const a of this.live) {
      if (!a._native) { this.ask(); return }
      const e = a.effect!, t = a.currentTime!, d = e._duration, from = t - e._timing.delay
      wait = Math.min(wait, from < 0 ? -from : a._css?.kind === 'animation' ? Math.min(e._end - t, d - from % d) : e._end - t)
    }
    if (wait < 0x7fffffff) this.timer = view.setTimeout(() => { this.timer = null; this.tick() }, Math.max(0, Math.ceil(wait)))
  }
  ask() {
    if (this.asked) return
    this.asked = true
    const raf = this.doc.defaultView?.requestAnimationFrame, run = () => { this.asked = false; this.tick() }
    if (raf) raf(run); else setTimeout(run, 16)
  }
  tick() {
    this.now = this.time()
    const els = new Set<Element>()
    for (const a of [...this.live]) {
      a._settle()
      if (a._css) this.tell(a)
      const el = a.effect?.target, going = a.playState === 'running'
      if (el) { if (!a._live) { el._anims = el._anims!.filter((x: Animation) => x !== a); if (!el._anims.length) el._anims = null } els.add(el) }
      if (!going) this.live.delete(a)
    }
    for (const el of els) try { this.show(el) } catch (e) { reportError(e) }
    this.plan()
  }
  /** Recomputes an element's overlay. */
  show(el: Element) {
    this.doc._compose?.(el)
    const next = el._anims ? overlay(el, null, true) : null, old = el._over
    if (!old && (!next || !Object.keys(next).length)) return
    let same = !!next && !!old
    if (same) { for (const k in next!) if (next![k] !== old![k]) same = false; for (const k in old!) if (!(k in next!)) same = false }
    if (same) return
    el._over = next && Object.keys(next).length ? next : null
    if (this.doc._moved) this.doc._moved(el); else markStyle(el)
  }

  // ---- CSS ----

  /** The element's own computed style changed: starts and stops what `transition` and `animation` say. */
  style(el: Element, old: Computed | null, next: Computed, find: (name: string) => any) {
    const mine = ((el._anims ?? []) as Animation[]).filter(a => a._css)
    if (old || next.start) for (const m of transitions(old ?? next.start, next)) {
      const to = m.frames[1].style[m.name], was = mine.find(a => a._css!.kind === 'transition' && a._css!.name === m.name)
      if (was) {
        if (was._css!.to === to) continue
        const now = overlay(el)[m.name] // go on from where it is
        if (now !== undefined) m.frames[0].style[m.name] = now
        this.stop(was)
      }
      this.start(el, m, to)
    }
    const names = next.raw['animation-name'] ? animations(next, find) : NONE
    if (!names.length && !mine.some(a => a._css!.kind === 'animation')) return
    const kept = new Set<Animation>()
    for (const m of names) {
      const was = mine.find(a => a._css!.kind === 'animation' && a._css!.name === m.name && !kept.has(a))
      if (!was) { this.start(el, m); continue }
      kept.add(was)
      if (m.paused && was._playing) was.pause(); else if (!m.paused && !was._playing && was.currentTime !== null) was.play()
    }
    for (const a of mine) if (a._css!.kind === 'animation' && !kept.has(a)) this.stop(a)
  }
  start(el: Element, m: Motion, to?: string) {
    const effect = new KeyframeEffect(el, m.frames.map(f => ({ ...f.style, offset: f.offset, easing: f.easing })), { duration: m.ms, delay: m.delay, iterations: m.iterations, direction: m.direction, fill: m.fill, easing: m.easing })
    const a: any = new Animation(effect)
    a._css = { kind: m.kind, name: m.name, to, phase: '', turn: 0 }
    if (m.kind === 'transition') a.transitionProperty = m.name; else a.animationName = m.name
    a.play()
    if (m.paused) a.pause()
    if (m.kind === 'transition') this.fire(a, 'transitionrun', 0)
    this.tell(a)
  }
  stop(a: Animation) {
    const over = a.playState === 'finished'
    const t = Math.max(0, a.currentTime ?? 0)
    a.cancel()
    if (!over) this.fire(a, a._css!.kind + 'cancel', t)
  }
  gone(el: Element) { for (const a of [...(el._anims ?? [])] as Animation[]) { if (a._css) this.stop(a); this.live.delete(a) } }
  tell(a: Animation) {
    const c = a._css!, e = a.effect!, [phase, , turn] = e._at(a.currentTime, a._rate)
    if (phase === 'idle') return
    const began = c.phase === 'active' || c.phase === 'after'
    if ((phase === 'active' || phase === 'after') && !began) this.fire(a, c.kind + 'start', 0)
    if (phase === 'active' && c.kind === 'animation' && began && turn !== null && turn > c.turn) this.fire(a, 'animationiteration', turn * e._duration)
    if (phase === 'after' && c.phase !== 'after') this.fire(a, c.kind + 'end', e._active)
    c.phase = phase; c.turn = turn ?? c.turn
  }
  fire(a: Animation, type: string, ms: number) {
    const el = a.effect!.target!, init = { bubbles: true, isTrusted: true, elapsedTime: ms / 1000 }
    const ev = a._css!.kind === 'transition' ? new TransitionEvent(type, { ...init, propertyName: a._css!.name }) : new AnimationEvent(type, { ...init, animationName: a._css!.name })
    queueMicrotask(() => dispatch(el, ev))
  }
}
const NONE: Motion[] = []

export function animate(el: Element, frames: any, options: any = {}) {
  const a = new Animation(new KeyframeEffect(el, frames, options), options?.timeline)
  if (options?.id) a.id = options.id
  a.play()
  return a
}
export function getAnimations(root: Element | Document, subtree: boolean): Animation[] {
  const all = root.nodeType === 9 ? (root as Document).querySelectorAll('*') : [root, ...(subtree ? (root as Element).querySelectorAll('*') : [])]
  return [...all].flatMap((e: any) => e._anims ?? []).filter((a: Animation) => a._live)
}
