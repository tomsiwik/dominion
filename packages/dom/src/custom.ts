/** customElements. Elements with a dash in their name are upgraded when they are created by script, or when they enter the document. */
import type { Element } from './dom.ts'
import { reportError } from './events.ts'

interface Definition { name: string; tag: string; ctor: any; observed: Set<string> }
const byName = new Map<string, Definition>(), byClass = new Map<any, Definition>()
const waiting = new Map<string, { promise: Promise<any>; resolve(c: any): void }>()
/** The element that the constructor running right now belongs to. HTMLElement's constructor returns it. */
export const making: { el: Element | null } = { el: null }

export const definitionOf = (ctor: any) => byClass.get(ctor)
export const isDefined = (el: Element) => !el.localName.includes('-') || !!el._def
const nameOf = (el: Element) => el.getAttribute('is') ?? el.localName

/** Turns a plain element into its custom class, if there is one. */
export function upgrade(el: Element): void {
  if (el._def !== null) return
  const def = byName.get(nameOf(el))
  if (!def || def.tag !== el.localName) return
  el._def = def
  Object.setPrototypeOf(el, def.ctor.prototype)
  const before = making.el
  making.el = el
  try { new def.ctor() } catch (e) { el._def = undefined; reportError(e); return } finally { making.el = before }
  for (const name of el.getAttributeNames()) attributeChanged(el, name, null, el.getAttribute(name))
}
/** A reaction must not stop the DOM method that caused it. */
export function react(el: any, name: string, ...args: unknown[]) {
  if (typeof el[name] === 'function') try { el[name](...args) } catch (e) { reportError(e) }
}
export function attributeChanged(el: Element, name: string, old: string | null, value: string | null) {
  if (el._def?.observed.has(name)) react(el, 'attributeChangedCallback', name, old, value, null)
}

export const customElements = (root: () => Element | null) => ({
  define(name: string, ctor: any, options?: { extends?: string }) {
    if (!/^[a-z][^A-Z\s/>]*-[^A-Z\s/>]*$/.test(name)) throw new DOMException(`"${name}" is not a valid custom element name`, 'SyntaxError')
    if (byName.has(name) || byClass.has(ctor)) throw new DOMException(`the name "${name}" or its class has already been used with this registry`, 'NotSupportedError')
    const def: Definition = { name, tag: options?.extends ?? name, ctor, observed: new Set(typeof ctor.prototype.attributeChangedCallback === 'function' ? ctor.observedAttributes ?? [] : []) }
    byName.set(name, def); byClass.set(ctor, def)
    const walk = (el: any) => {
      if (el.nodeType === 1 && nameOf(el) === name) { upgrade(el); if (el._def) react(el, 'connectedCallback') }
      if (el.shadowRoot || el._shadow) walk(el._shadow)
      for (let n = el._first; n; n = n._next) if (n._hot) walk(n)
    }
    const top = root()
    if (top?._hot) walk(top)
    waiting.get(name)?.resolve(ctor)
    waiting.delete(name)
  },
  get: (name: string) => byName.get(name)?.ctor,
  getName: (ctor: any) => byClass.get(ctor)?.name ?? null,
  whenDefined(name: string): Promise<any> {
    const def = byName.get(name)
    if (def) return Promise.resolve(def.ctor)
    let w = waiting.get(name)
    if (!w) { let resolve!: (c: any) => void; const promise = new Promise<any>(r => { resolve = r }); waiting.set(name, w = { promise, resolve }) }
    return w.promise
  },
  upgrade(node: any) { upgradeTree(node) },
})
export function upgradeTree(node: any) {
  if (!node._hot) return
  if (node.nodeType === 1 && node._def === null) upgrade(node)
  for (let n = node._first; n; n = n._next) upgradeTree(n)
}
