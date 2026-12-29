/** React's event system: synthetic events that go through the fiber tree, so portals bubble to their React parent. */
import { HTMLInputElement, FormData, isElement, type Element, type Node } from '@dominion/dom'
import { Event, reportError } from '@dominion/dom'
import { changed, directEvents, isDirect, setDirect } from './props.ts'

const NAMES: Record<string, string> = { focusin: 'Focus', focusout: 'Blur', dblclick: 'DoubleClick' }
for (const n of ('AuxClick Click ContextMenu Copy Cut Paste Drag DragEnd DragEnter DragExit DragLeave DragOver DragStart Drop GotPointerCapture LostPointerCapture ' +
  'Input KeyDown KeyPress KeyUp MouseDown MouseMove MouseOut MouseOver MouseUp PointerCancel PointerDown PointerMove PointerOut PointerOver PointerUp ' +
  'Reset Submit TouchCancel TouchEnd TouchMove TouchStart Wheel CompositionStart CompositionUpdate CompositionEnd AnimationStart AnimationEnd AnimationIteration TransitionEnd TransitionStart TransitionRun TransitionCancel').split(' ')) NAMES[n.toLowerCase()] = n

export interface Synthetic {
  _reactName: string | null; type: string; target: any; currentTarget: any; nativeEvent: Event; defaultPrevented: boolean
  preventDefault(): void; stopPropagation(): void; isDefaultPrevented(): boolean; isPropagationStopped(): boolean; persist(): void
  [key: string]: any
}
class SyntheticEvent {
  constructor(name: string | null, type: string, native: any, target: any) {
    for (const k in native) if (k[0] !== '_') (this as any)[k] = native[k]
    const e = this as unknown as Synthetic
    e.eventPhase = native.eventPhase
    if (native.clientX !== undefined) { e.pageX = native.pageX; e.pageY = native.pageY }
    e._reactName = name; e.type = type; e.nativeEvent = native; e.target = target; e.currentTarget = null
    e._stopped = false
    e.isDefaultPrevented = native.defaultPrevented ? () => true : () => false
  }
  preventDefault() { const e = this as any; e.defaultPrevented = true; e.nativeEvent.preventDefault(); e.isDefaultPrevented = () => true }
  stopPropagation() { const e = this as any; e._stopped = true; e.nativeEvent.stopPropagation() }
  isPropagationStopped() { return (this as any)._stopped }
  persist() {}
  isPersistent() { return true }
}

const HOST = (f: any) => f.tag === 5 || f.tag === 26 || f.tag === 27
function closestFiber(n: Node | null): any { for (; n; n = n.parentNode) if (n._fiber) return n._fiber; return null }

/** The fiber to start from if this container is the one that has to handle an event on target. */
function startFiber(container: Node, target: Node): any {
  let f = closestFiber(target)
  while (f) {
    let n = f
    for (; n; n = n.return) {
      if (n.tag !== 3 && n.tag !== 4) continue
      if (n.stateNode.containerInfo === container) return f
      if (n.tag === 4) for (let g = n.return; g; g = g.return) // the portal's own container handles it
        if ((g.tag === 3 || g.tag === 4) && g.stateNode.containerInfo === container) return null
      f = closestFiber(n.stateNode.containerInfo)
      break
    }
    if (!n) return null
  }
  return null
}

const MOUSE = /^on(Click|DoubleClick|Mouse(Down|Move|Up|Enter))(Capture)?$/
function handler(el: Element, name: string) {
  const fn = el._props?.[name]
  if (typeof fn !== 'function') return null
  return MOUSE.test(name) && (el as any).disabled && /^(button|input|select|textarea)$/.test(el.localName) ? null : fn
}
function call(e: any, el: any, fn: (e: any) => void) {
  e.currentTarget = el
  try { fn(e) } catch (error) { reportError(error) }
  e.currentTarget = null
}
/** Capture goes from the root to the target, bubble the other way. */
function run(fiber: any, name: string, type: string, ev: any, capture: boolean, stop: any = null) {
  const key = capture ? name + 'Capture' : name
  let hits: [Element, any][] | null = null
  for (let f = fiber; f && f !== stop; f = f.return) {
    if (!HOST(f)) continue
    const fn = handler(f.stateNode, key)
    if (fn) (hits ??= []).push([f.stateNode, fn])
  }
  if (!hits) return
  if (capture) hits.reverse()
  const e: any = new SyntheticEvent(name, type, ev, ev.target)
  for (const [el, fn] of hits) { if (e._stopped) break; call(e, el, fn) }
}

/** Set by client.ts, which owns the reconciler. */
export const hooks = {
  restore(_el: Element) {},
  startAction(_fiber: any, _pending: any, _action: any, _data: any) {},
}

export function listen(container: Node) { container._react ??= (ev, capture) => onEvent(container, ev, capture) }

function onEvent(container: Node, ev: Event, capture: boolean) {
  // As in React, only for text that goes in
  const name = ev.type === 'beforeinput' && (ev as any).data !== null ? 'BeforeInput' : NAMES[ev.type]
  if (!name && ev.type !== 'change') return
  const target = ev.target
  if (!target || target.nodeType === undefined) return
  const fiber = startFiber(container, target)
  if (!fiber) return
  if (name) run(fiber, 'on' + name, name === 'Focus' || name === 'Blur' ? name.toLowerCase() : ev.type, ev, capture)
  if (name === 'MouseOver' || name === 'MouseOut' || name === 'PointerOver' || name === 'PointerOut') { if (!capture) enterLeave(ev, fiber) }
  else if (isChange(target, ev.type)) {
    // The value is compared once, in the capture phase. It has to be known again in the bubble phase.
    const e = ev as any
    if (e._change === undefined) e._change = changed(target)
    if (e._change) {
      run(fiber, 'onChange', 'change', ev, capture)
      if (!capture) restoreLater(target)
    }
  }
  if (!capture && ev.type === 'submit') formAction(ev, target)
}

function isChange(el: any, type: string) {
  if (!isElement(el)) return false
  if (el instanceof HTMLInputElement) return el._checkable ? type === 'click' : type === 'input' || type === 'change'
  return el.localName === 'select' && type === 'change'
}
function restoreLater(el: Element) {
  hooks.restore(el)
}

function enterLeave(ev: any, _fiber: any) {
  const related = closestFiber(ev.relatedTarget), out = ev.type.endsWith('out')
  if (!out && related) return // the matching out event did both
  const from = out ? closestFiber(ev.target) : null, to = out ? related : closestFiber(ev.target)
  if (from === to) return
  const above = new Set<any>()
  for (let f = from; f; f = f.return) { above.add(f); if (f.alternate) above.add(f.alternate) }
  let common = to
  while (common && !above.has(common)) common = common.return
  let end = from
  while (end && end !== common && end !== common?.alternate) end = end.return
  const kind = ev.type.startsWith('pointer') ? 'Pointer' : 'Mouse'
  const fire = (fiber: any, stop: any, name: string, down: boolean) => {
    const list: [Element, any][] = []
    for (let f = fiber; f && f !== stop; f = f.return) if (HOST(f)) { const fn = handler(f.stateNode, name); if (fn) list.push([f.stateNode, fn]) }
    if (down) list.reverse()
    const e: any = new SyntheticEvent(name, name.slice(2).toLowerCase(), ev, fiber?.stateNode)
    for (const [el, fn] of list) call(e, el, fn)
  }
  if (from) fire(from, end, `on${kind}Leave`, false)
  if (to) fire(to, common, `on${kind}Enter`, true)
}

function formAction(ev: any, form: any) {
  if (form._props == null || form.localName !== 'form') return
  const submitter = ev.submitter
  const own = submitter?._props?.formAction
  const action = own != null ? own : form._props.action
  if (typeof action !== 'function' || ev.defaultPrevented) return
  ev.preventDefault()
  const data = new FormData(form, submitter)
  hooks.startAction(form._fiber, { pending: true, data, method: form._props.method ?? 'get', action }, action, data)
}

setDirect((el, ev, capture) => {
  if (ev.target !== el || !directEvents.has(ev.type)) return
  for (const k in el._props) if (k.toLowerCase() === 'on' + ev.type + (capture ? 'capture' : '') && isDirect(el, k.replace(/Capture$/, '')) && typeof el._props[k] === 'function')
    call(new SyntheticEvent(k, ev.type, ev, el), el, el._props[k])
})
