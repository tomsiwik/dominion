/** Input messages from the core as the events a browser fires, in its order, with their default actions. */
import { markStyle, shownParent, type Document, type Element } from './dom.ts'
import { Event, KeyboardEvent, MouseEvent, PointerEvent, WheelEvent, dispatch } from './events.ts'
import { HTMLInputElement } from './forms.ts'

/** Bits of el._state, as @dominion/css reads them. */
export const HOVER = 1, ACTIVE = 2, FOCUSED = 4, FOCUS_VISIBLE = 8, FOCUS_WITHIN = 16

const CODES: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, CapsLock: 20, Escape: 27, ' ': 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Meta: 91 }
const isText = (el: Element) => el.localName === 'textarea' || el instanceof HTMLInputElement && !el._checkable && !/^(button|submit|reset|image|file|color|range)$/.test(el.type)

const isRange = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'range'

/** The element and its ancestors in the flat tree, innermost first. */
function chain(el: Element | null) { const out: Element[] = []; for (; el; el = shownParent(el)) out.push(el); return out }

export class Input {
  doc: Document
  hover: Element[] = []
  active: Element[] = []
  focused: Element[] = []
  x = 0; y = 0
  /** Was the last input a key? Then focus is shown. */
  keys = false
  space: Element | null = null
  /** The range whose thumb the pointer holds */
  held: HTMLInputElement | null = null

  constructor(doc: Document) { this.doc = doc }

  /** Gives `next` the bit and takes it from the rest of `old`. */
  mark(old: Element[], next: Element[], bit: number) {
    for (const el of old) if (!next.includes(el)) { el._state &= ~bit; markStyle(el) }
    for (const el of next) if (!(el._state & bit)) { el._state |= bit; markStyle(el) }
    return next
  }

  /** For document._focusChanged */
  focus(el: Element | null) {
    const path = chain(el), seen = !!el && (this.keys || isText(el))
    this.mark(this.focused.slice(0, 1), path.slice(0, 1), FOCUSED)
    this.mark(this.focused.slice(0, 1), seen ? path.slice(0, 1) : [], FOCUS_VISIBLE)
    this.focused = this.mark(this.focused, path, FOCUS_WITHIN)
  }

  /** true: the core should leave out its default action. */
  handle(el: Element, t: string, v: string | undefined, m: any): boolean {
    const doc = this.doc
    if (t === 'keydown' || t === 'keyup') return this.key(doc._active ?? el, t, m.key ?? v ?? '', m)
    if (t === 'animationend') return false
    if (t === 'load' || t === 'error') { dispatch(el, new Event(t, { isTrusted: true })); return false }
    if (t === 'scroll') { dispatch(el === doc.documentElement ? doc : el, new Event('scroll', { bubbles: el === doc.documentElement, isTrusted: true })); return false }

    const top = doc._modals.at(-1)
    if (top && !chain(el).includes(top)) el = top // the backdrop belongs to the dialog, and the rest is inert
    const mods = m.mods ?? 0, init = {
      bubbles: true, cancelable: true, composed: true, isTrusted: true, view: doc.defaultView, clientX: m.x, clientY: m.y, screenX: m.x, screenY: m.y,
      button: m.button ?? 0, buttons: m.buttons ?? 0, detail: 0, shiftKey: !!(mods & 1), ctrlKey: !!(mods & 2), altKey: !!(mods & 4), metaKey: !!(mods & 8),
      movementX: m.x - this.x, movementY: m.y - this.y, pressure: m.buttons ? .5 : 0,
    }
    this.x = m.x; this.y = m.y
    const settle = () => doc._settle?.()
    if (t === 'wheel') return !dispatch(el, new WheelEvent('wheel', { ...init, deltaX: m.dx, deltaY: m.dy }))
    if (t === 'contextmenu') return !dispatch(el, new PointerEvent('contextmenu', { ...init, button: 2 }))
    if (t === 'click') {
      const detail = m.clicks ?? 1
      if (init.button) { dispatch(el, new PointerEvent('auxclick', { ...init, detail })); return false }
      const ok = el.dispatchEvent(new PointerEvent('click', { ...init, detail }))
      settle()
      if (detail === 2) dispatch(el, new MouseEvent('dblclick', { ...init, detail }))
      return !ok
    }

    const held = doc._capture
    if (held && !held.el.isConnected) doc._capture = null
    const to = doc._capture?.el ?? el
    this.over(to, init)
    settle()
    const off = (to as any).disabled // a disabled control gets pointer events, but no mouse events
    if (t === 'pointermove') {
      if (this.held) this.slide(m.x)
      dispatch(to, new PointerEvent('pointermove', { ...init, button: -1 }))
      if (!off) dispatch(to, new MouseEvent('mousemove', init))
      return false
    }
    if (t === 'pointerdown') {
      this.keys = false
      this.active = this.mark(this.active, chain(to), ACTIVE)
      const quiet = !dispatch(to, new PointerEvent('pointerdown', init))
      settle()
      const ok = off || quiet || dispatch(to, new MouseEvent('mousedown', { ...init, detail: m.clicks ?? 1 }))
      if (ok && !off) {
        const f = chain(to).find(e => !(e as any).disabled && (e.tabIndex >= 0 || e.hasAttribute('tabindex')))
        if (f) f.focus(); else doc._active?.blur()
        if (!init.button && isRange(to)) { this.held = to; this.slide(m.x) }
      }
      return !ok
    }
    if (t === 'pointerup') {
      this.active = this.mark(this.active, [], ACTIVE)
      this.held?._commitChange(); this.held = null
      dispatch(to, new PointerEvent('pointerup', init))
      settle()
      if (!off) dispatch(to, new MouseEvent('mouseup', { ...init, detail: m.clicks ?? 1 }))
      if (doc._capture) { const was = doc._capture.el; doc._capture = null; dispatch(was, new PointerEvent('lostpointercapture', init)); this.over(el, init) }
    }
    return false
  }

  slide(x: number) { const r = this.held!.getBoundingClientRect(); this.held!._slide((x - r.x - 8) / (r.width - 16)) }

  /** The pointer is over `el` now: out, leave, over and enter for what changed. */
  over(el: Element | null, init: any) {
    const old = this.hover.filter(e => e.isConnected), from = old[0] ?? null
    if (from === el) { this.hover = old; return }
    const path = chain(el), quiet = { ...init, bubbles: false, cancelable: false, composed: false }
    const gone = old.filter(e => !path.includes(e)), come = path.filter(e => !old.includes(e)).reverse()
    this.hover = this.mark(this.hover, path, HOVER)
    for (const [kind, Cls] of [['pointer', PointerEvent], ['mouse', MouseEvent]] as const) {
      if (from) dispatch(from, new Cls(kind + 'out', { ...init, relatedTarget: el }))
      for (const e of gone) dispatch(e, new Cls(kind + 'leave', { ...quiet, relatedTarget: el }))
      if (el) dispatch(el, new Cls(kind + 'over', { ...init, relatedTarget: from }))
      for (const e of come) dispatch(e, new Cls(kind + 'enter', { ...quiet, relatedTarget: from }))
    }
  }

  key(el: Element, t: string, key: string, m: any): boolean {
    const doc = this.doc, mods = m.mods ?? 0, code = CODES[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : /^F\d+$/.test(key) ? 111 + Number(key.slice(1)) : 0)
    const init = { key, code: m.code ?? '', repeat: !!m.repeat, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true, isTrusted: true, view: doc.defaultView,
      shiftKey: !!(mods & 1), ctrlKey: !!(mods & 2), altKey: !!(mods & 4), metaKey: !!(mods & 8) }
    this.keys = true
    const ok = dispatch(el, new KeyboardEvent(t, init)), button = el.localName === 'button' || el.localName === 'summary' || el instanceof HTMLInputElement && !isText(el)
    doc._settle?.()
    if (t === 'keyup') {
      const press = ok && key === ' ' && this.space === el
      this.space = null
      if (press) el.click()
      return !ok
    }
    if (!ok) return true
    if (key.length === 1 && !(mods & 10) || key === 'Enter') { if (!dispatch(el, new KeyboardEvent('keypress', { ...init, charCode: key === 'Enter' ? 13 : key.charCodeAt(0) }))) return true }
    if (key === ' ' && button) { this.space = el; return true }
    if (key === 'Enter' && !m.repeat) {
      if (el instanceof HTMLInputElement && el.localName === 'input' && (isText(el) || el._checkable)) { el._commitChange(); submitFrom(el); return true }
      if (button || el.localName === 'a' && el.hasAttribute('href')) { el.click(); return true }
    }
    if ((key === ' ' || key === 'ArrowDown' || key === 'ArrowUp') && el.localName === 'select') { el.click(); return true }
    const by = isRange(el) && !el.disabled ? { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[key] : 0
    if (by) { (el as HTMLInputElement)._slide(0, by); (el as HTMLInputElement)._commitChange(); return true }
    const top: any = doc._modals.at(-1)
    if (key === 'Escape' && top) { top._cancel(); return true }
    return false
  }
}

/** Enter in a text field presses the form's submit button. Without one it submits if the form has a single text field. */
export function submitFrom(el: HTMLInputElement) {
  const form = el.form as any
  if (!form) return
  const button = form.elements.find((b: Element) => b.localName === 'button' ? (b.getAttribute('type') ?? 'submit') === 'submit' : b.localName === 'input' && b.getAttribute('type') === 'submit')
  if (button) button.click()
  else if (form.elements.filter((e: any) => e instanceof HTMLInputElement && !e._checkable && e.localName === 'input').length === 1) form.requestSubmit()
}
