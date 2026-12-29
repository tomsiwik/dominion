/** The replacement for react-dom/client: stock React on react-reconciler, with src/dom.ts as its host. */
import * as React from 'react'
// @ts-ignore react-reconciler ships no types
import createReconciler from 'react-reconciler'
import { MATH, SVG, type Document, type Element, type Node, type Text } from '@dominion/dom'
import * as events from '@dominion/dom'
import { clearProps, control, initProps, initSelect, updateProps } from './props.ts'
import { attach } from '@dominion/dom'
import { hooks, listen } from './synthetic.ts'

const NotPending = { pending: false, data: null, method: null, action: null }
export const HostTransitionContext: any = React.createContext(NotPending)

const DISCRETE = new Set(('beforeinput blur cancel change click close compositionend compositionstart compositionupdate contextmenu copy cut dblclick ' +
  'drop focus focusin focusout fullscreenchange hashchange input invalid keydown keypress keyup mousedown mouseup paste pause play pointercancel ' +
  'pointerdown pointerup popstate ratechange reset resize seeked select selectionchange submit toggle touchcancel touchend touchstart volumechange').split(' '))
const CONTINUOUS = new Set('drag dragenter dragexit dragleave dragover mousemove mouseout mouseover pointermove pointerout pointerover scroll touchmove wheel mouseenter mouseleave pointerenter pointerleave'.split(' '))
let priority = 0

const nothing = () => {}
const no = () => false
const nil = () => null
const append = (parent: Node, child: Node) => { parent.appendChild(child) }
const insert = (parent: Node, child: Node, before: Node) => { parent.insertBefore(child, before) }
const remove = (parent: Node, child: Node) => { parent.removeChild(child) }

/** body does not count as a host parent, so what is rendered in it arrives as a child of the root's container. */
const inside = (c: Node): Node => c.nodeType === 9 ? (c as Document).body : (c as Element).localName === 'html' ? c.ownerDocument.body : c

const R = createReconciler({
  rendererPackageName: 'react-dom',
  rendererVersion: React.version,
  extraDevToolsConfig: null,
  isPrimaryRenderer: true,
  warnsIfNotActing: true,
  supportsMutation: true, supportsPersistence: false, supportsHydration: false,
  supportsResources: true, supportsSingletons: true, supportsTestSelectors: false,
  supportsMicrotasks: true,
  noTimeout: -1,
  scheduleTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  cancelTimeout: (id: any) => clearTimeout(id),
  scheduleMicrotask: (fn: () => void) => queueMicrotask(fn),

  // The host context is the namespace.
  getRootHostContext: (c: Element) => c.namespaceURI === SVG || c.namespaceURI === MATH ? c.namespaceURI : '',
  getChildHostContext: (parent: string, type: string) => type === 'svg' ? SVG : type === 'math' ? MATH : type === 'foreignObject' ? '' : parent,
  getPublicInstance: (n: Node) => n,
  prepareForCommit: nil, resetAfterCommit: nothing, preparePortalMount: (c: Node) => listen(c),
  beforeActiveInstanceBlur: nothing, afterActiveInstanceBlur: nothing,
  getInstanceFromNode: (n: Node) => n._fiber, getInstanceFromScope: nil, prepareScopeUpdate: nothing,
  detachDeletedInstance: (n: Node) => { n._fiber = n._props = null },

  createInstance(type: string, props: any, root: Node, ns: string, fiber: any) {
    const doc = root.ownerDocument
    ns = type === 'svg' ? SVG : type === 'math' ? MATH : ns
    const el: any = ns ? doc.createElementNS(ns, type) : doc.createElement(type)
    if (type === 'script') el._done = true // as in react-dom, a rendered script does not run
    el._fiber = fiber
    initProps(el, props)
    return el
  },
  createTextInstance(text: string, root: Node, _ns: string, fiber: any) {
    const n = root.ownerDocument.createTextNode(text)
    n._fiber = fiber
    return n
  },
  shouldSetTextContent: (type: string, props: any) => {
    const c = props.children, t = typeof c
    return t === 'string' || t === 'number' || t === 'bigint' || type === 'textarea' || type === 'noscript' || props.dangerouslySetInnerHTML?.__html != null
  },
  appendInitialChild: append,
  finalizeInitialChildren(el: Element, type: string, props: any) {
    if (type === 'select') initSelect(el, props)
    return !!props.autoFocus
  },
  commitMount: (el: Element, _type: string, props: any) => { if (props.autoFocus) el.focus() },
  commitUpdate: (el: Element, _type: string, prev: any, next: any) => updateProps(el, prev, next),
  commitTextUpdate: (n: Text, _old: string, text: string) => { n.data = text },
  resetTextContent: (el: Element) => { el.textContent = '' },
  appendChild: append, insertBefore: insert,
  appendChildToContainer: (c: Node, n: Node) => append(inside(c), n), insertInContainerBefore: (c: Node, n: Node, b: Node) => insert(inside(c), n, b),
  removeChild: remove, removeChildFromContainer: (c: Node, n: Node) => remove(inside(c), n),
  clearContainer: (c: Node) => {
    if (c.nodeType !== 9) { c._clear(); return }
    const { head, body } = c as Document
    head?._clear(); body?._clear()
  },

  // html, head and body are the document's own, so document.body is the same element before, during and after a render.
  isHostSingletonType: (type: string) => type === 'html' || type === 'head' || type === 'body',
  isSingletonScope: (type: string) => type === 'head',
  resolveSingletonInstance(type: string, _props: any, root: Node) {
    const doc = root.ownerDocument, el = type === 'html' ? doc.documentElement : type === 'head' ? doc.head : doc.body
    if (!el) throw new Error(`React expected an <${type}> element to exist in the Document but one was not found.`)
    return el
  },
  acquireSingletonInstance(_type: string, props: any, el: Element, fiber: any) {
    for (const name of el.getAttributeNames()) el.removeAttribute(name)
    el._fiber = fiber
    initProps(el, props)
  },
  releaseSingletonInstance(el: Element, _type: string, props: any) { clearProps(el, props); el._fiber = el._props = null },

  // title, meta and link go to the head, wherever they are rendered. So do a style with href and precedence and an async script,
  // which are shared by everyone who renders them and stay when the last one unmounts. Those are React's "resources".
  isHostHoistableType: (type: string, p: any, ns: string) => ns !== SVG && p.itemProp == null && (type === 'title' || type === 'meta' || resourceKey(type, p) !== null ||
    (type === 'link' && typeof p.rel === 'string' && p.rel !== 'stylesheet' && !!p.href && typeof p.href === 'string' && !p.onLoad && !p.onError)),
  getHoistableRoot: (c: Node) => c.ownerDocument,
  getResource(type: string, _current: any, props: any, old: Resource | null): Resource | null {
    const key = resourceKey(type, props)
    return key === null ? null : old?.key === key ? old : { type, key }
  },
  acquireResource(doc: Document, r: Resource, props: any): Element {
    const attr = r.type === 'script' ? 'src' : 'data-href'
    const found = doc.querySelectorAll(r.type).find((e: Element) => e.getAttribute(attr) === r.key)
    if (found) return found
    const el: Element = doc.createElement(r.type)
    if (r.type === 'script') { initProps(el, props); doc.head.appendChild(el); return el }
    const { href, precedence, ...rest } = props
    initProps(el, { ...rest, 'data-href': href, 'data-precedence': precedence })
    // After the last one of the same precedence. A new precedence goes to the end.
    const all: Element[] = doc.querySelectorAll('style[data-precedence]'), same = all.filter(e => e.getAttribute('data-precedence') === precedence)
    const before = same.at(-1) ?? all.at(-1)
    if (before) before.after(el); else doc.head.prepend(el)
    return el
  },
  releaseResource: nothing, preloadResource: () => true, mayResourceSuspendCommit: no, suspendResource: nothing,
  prepareToCommitHoistables: nothing, hydrateHoistable: nil,
  createHoistableInstance(type: string, props: any, root: Node, fiber: any) {
    const el: Element = root.ownerDocument.createElement(type)
    el._fiber = fiber
    initProps(el, props)
    return el
  },
  mountHoistable(doc: Document, type: string, el: Element) { doc.head.insertBefore(el, type === 'title' ? doc.querySelector('head > title') : null) },
  unmountHoistable: (el: Element) => el.remove(),
  hideInstance: (el: Element) => el._setStyle('display', 'none !important'),
  unhideInstance: (el: Element, props: any) => el._setStyle('display', props.style?.display ?? ''),
  hideTextInstance: (n: Text) => { n.data = '' },
  unhideTextInstance: (n: Text, text: string) => { n.data = text },
  resetFormInstance: (form: any) => form.reset(),

  setCurrentUpdatePriority: (p: number) => { priority = p },
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => {
    if (priority) return priority
    const type = events.current?.type
    return type === undefined ? 32 : DISCRETE.has(type) ? 2 : CONTINUOUS.has(type) ? 8 : 32
  },
  shouldAttemptEagerTransition: () => events.current?.type === 'popstate',
  trackSchedulerEvent: nothing, resolveEventType: () => events.current?.type ?? null, resolveEventTimeStamp: () => events.current?.timeStamp ?? -1.1,
  requestPostPaintCallback: nothing,
  bindToConsole: (method: 'error', args: any[]) => (console as any)[method].bind(console, ...args),

  // Nothing suspends a commit: there are no stylesheets or images to wait for.
  maySuspendCommit: no, maySuspendCommitOnUpdate: no, maySuspendCommitInSyncRender: no, preloadInstance: () => true,
  startSuspendingCommit: nil, suspendInstance: nothing, suspendOnActiveViewTransition: nothing, waitForCommitToBeReady: nil, getSuspendedCommitReason: nil,
  NotPendingTransition: NotPending, HostTransitionContext,

  // View transitions commit at once, without an animation.
  applyViewTransitionName: nothing, restoreViewTransitionName: nothing, cancelViewTransitionName: nothing,
  cancelRootViewTransitionName: nothing, restoreRootViewTransitionName: nothing, cloneRootViewTransitionContainer: nil, removeRootViewTransitionClone: nothing,
  measureInstance: () => ({}), measureClonedInstance: () => ({}), wasInstanceInViewport: no, hasInstanceChanged: no, hasInstanceAffectedParent: no,
  startViewTransition(_s: any, _c: any, _t: any, mutate: () => void, layout: () => void, after: () => void, spawned: () => void) {
    mutate(); layout(); after(); spawned()
    return null
  },
  startGestureTransition: nil, stopViewTransition: nothing, addViewTransitionFinishedListener: nothing,
  getCurrentGestureOffset: () => 0, createViewTransitionInstance: (name: string) => ({ name }),

  createFragmentInstance: (fiber: any) => new FragmentRef(fiber),
  updateFragmentInstanceFiber: (fiber: any, ref: FragmentRef) => { ref._fragment = fiber },
  commitNewChildToFragmentInstance: (n: Node, ref: FragmentRef) => { for (const l of ref._listeners) n.addEventListener(...l) },
  deleteChildFromFragmentInstance: (n: Node, ref: FragmentRef) => { for (const l of ref._listeners) n.removeEventListener(...l) },
})

interface Resource { type: string; key: string }
/** What makes two rendered elements the same resource, or null if this is an ordinary element. */
function resourceKey(type: string, p: any): string | null {
  if (type === 'style') return typeof p.precedence === 'string' && typeof p.href === 'string' && p.href !== '' ? p.href : null
  return type === 'script' && p.async && typeof p.async !== 'function' && typeof p.src === 'string' && p.src !== '' && !p.onLoad && !p.onError ? p.src : null
}

/** What a ref on a Fragment gets. */
class FragmentRef {
  _fragment: any
  _listeners: [string, any, any][] = []
  constructor(fiber: any) { this._fragment = fiber }
  _nodes(): Element[] {
    const out: Element[] = []
    const walk = (f: any) => { for (; f; f = f.sibling) if (f.tag === 5) out.push(f.stateNode); else if (f.tag !== 4) walk(f.child) }
    walk(this._fragment.child)
    return out
  }
  addEventListener(...l: [string, any, any]) { this._listeners.push(l); for (const n of this._nodes()) n.addEventListener(...l) }
  removeEventListener(...l: [string, any, any]) {
    this._listeners = this._listeners.filter(x => x[0] !== l[0] || x[1] !== l[1])
    for (const n of this._nodes()) n.removeEventListener(...l)
  }
  focus() { for (const n of this._nodes()) { n.focus(); if (n.ownerDocument._active === n) return } }
  blur() { const n = this._nodes()[0]; n?.ownerDocument._active?.blur() }
  getClientRects() { return this._nodes().map(n => n.getBoundingClientRect()) }
  observeUsing(o: any) { for (const n of this._nodes()) o.observe(n) }
  unobserveUsing(o: any) { for (const n of this._nodes()) o.unobserve(n) }
}

hooks.startAction = (fiber, pending, action, data) => R.startHostTransition(fiber, pending, action, data)
hooks.restore = el => {
  if (el._props == null) return
  R.flushSyncWork()
  if (el._props == null) return
  control(el, el._props)
  if (el._props.type === 'radio' && el._props.name != null)
    for (const o of el.getRootNode() instanceof Object ? (el.ownerDocument.querySelectorAll('input[type=radio]')) : [])
      if (o !== el && o._props?.name === el._props.name && o.closest('form') === el.closest('form')) control(o, o._props)
}

export interface RootOptions {
  identifierPrefix?: string
  onUncaughtError?(error: unknown, info: { componentStack?: string }): void
  onCaughtError?(error: unknown, info: { componentStack?: string; errorBoundary?: any }): void
  onRecoverableError?(error: unknown, info: { componentStack?: string }): void
}
export interface Root { render(children: React.ReactNode): void; unmount(): void }

export function createRoot(container: any, options: RootOptions = {}): Root {
  if (!container || ![1, 9, 11].includes(container.nodeType)) throw new Error('Target container is not a DOM element.')
  const doc: Document = container.ownerDocument
  attach(doc)
  doc._settle = () => { R.flushSyncWork() }
  listen(container)
  const root = R.createContainer(container, 1, null, false, null, options.identifierPrefix ?? '',
    options.onUncaughtError ?? events.reportError, options.onCaughtError ?? R.defaultOnCaughtError,
    options.onRecoverableError ?? events.reportError, nothing)
  let gone = false
  return {
    render(children) {
      if (gone) throw new Error('Cannot update an unmounted root.')
      R.updateContainer(children, root, null, null)
    },
    unmount() {
      if (gone) return
      gone = true
      R.updateContainerSync(null, root, null, null)
      R.flushSyncWork()
    },
  }
}
/** There is no server markup to keep, so this renders from scratch. */
export function hydrateRoot(container: any, children: React.ReactNode, options?: RootOptions): Root {
  const root = createRoot(container, options)
  root.render(children)
  return root
}
export const reconciler = R
export default { createRoot, hydrateRoot }
