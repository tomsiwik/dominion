/** happy-dom as globals, corrected where `node browser.ts` showed that it differs from Chromium. */
import { Window } from 'happy-dom'

export function install(g: any) {
  const win = new Window({ url: 'http://localhost/', width: 1024, height: 768 }) as any
  g.window = win; g.self = g
  for (const k of ['document', 'location', 'history', 'navigator', 'Node', 'Element', 'HTMLElement', 'HTMLInputElement', 'SVGElement', 'Event', 'FormData',
    'getComputedStyle', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'scrollTo', 'sessionStorage', 'localStorage',
    'addEventListener', 'removeEventListener', 'dispatchEvent']) {
    const v = win[k]
    Object.defineProperty(g, k, { value: typeof v === 'function' && !/^[A-Z]/.test(k) ? v.bind(win) : v, configurable: true, writable: true })
  }

  // option.defaultSelected is missing. It reflects the attribute.
  Object.defineProperty(win.HTMLOptionElement.prototype, 'defaultSelected', {
    configurable: true, get(this: any) { return this.hasAttribute('selected') }, set(this: any, v) { this.toggleAttribute('selected', !!v) },
  })
  // select.selectedIndex is only right after someone sets it, and select.size is missing.
  const select = win.HTMLSelectElement.prototype
  Object.defineProperty(select, 'selectedIndex', { ...Object.getOwnPropertyDescriptor(select, 'selectedIndex')!, get(this: any) { return [...this.options].findIndex((o: any) => o.selected) } })
  Object.defineProperty(select, 'size', { configurable: true, get(this: any) { return Number(this.getAttribute('size')) || 0 }, set(this: any, v) { this.setAttribute('size', v) } })
  // video.muted is a state of the player and leaves the attribute alone.
  const muted = Symbol()
  Object.defineProperty(win.HTMLMediaElement.prototype, 'muted', { configurable: true, get(this: any) { return this[muted] ?? this.hasAttribute('muted') }, set(this: any, v) { this[muted] = !!v } })
  // Removing the last declaration leaves style="", happy-dom drops the attribute. It also ignores style.WebkitX.
  const proto = win.HTMLElement.prototype, style = Object.getOwnPropertyDescriptor(proto, 'style')!, proxies = new WeakMap()
  Object.defineProperty(proto, 'style', { ...style, get(this: any) {
    if (proxies.has(this)) return proxies.get(this)
    const el = this, real = style.get!.call(this)
    const keep = (f: () => any) => { const had = el.hasAttribute('style'), r = f(); if (had && !el.hasAttribute('style')) el.setAttribute('style', ''); return r }
    const p = new Proxy(real, {
      get: (t, k) => { const v = Reflect.get(t, k, t); return typeof v === 'function' ? (...a: any[]) => keep(() => v.apply(t, a)) : v },
      set: (t, k, v) => { keep(() => typeof k === 'string' && /^Webkit[A-Z]/.test(k) ? t.setProperty('-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).slice(1), String(v)) : Reflect.set(t, k, v, t)); return true },
    })
    proxies.set(this, p)
    return p
  } })
  // window.event is the event being dispatched. React reads it to choose an update's priority.
  const dispatch = win.EventTarget.prototype.dispatchEvent
  win.EventTarget.prototype.dispatchEvent = function (ev: any) { const before = win.event; win.event = ev; try { return dispatch.call(this, ev) } finally { win.event = before } }
}
