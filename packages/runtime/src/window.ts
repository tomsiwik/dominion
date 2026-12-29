/** The browser side of a window's context: document, location, history, storage, media queries. */
import * as dom from '@dominion/dom'
import * as events from '@dominion/dom'
import type { PagePost } from '@dominion/protocol'
import type { Runtime } from './core.ts'
import { clone } from './clone.ts'
import { poster } from './ports.ts'
import { ORIGIN } from './globals.ts'
import { DOMException } from './web/base.js'
import { URL } from './web/url.js'

/** Everything a window's global object needs. `target` becomes `window`: globalThis in the app, any object in tests. */
export function installWindow(target: any, rt: Runtime) {
  const { info } = rt
  const { Event, EventTarget, PopStateEvent } = events
  const soon = rt.timers.soon

  // window is an EventTarget at the end of every event's path.
  for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent'] as const) target[k] = EventTarget.prototype[k].bind(target)
  const fire = (ev: events.Event) => events.dispatch(target, ev)

  const document = dom.createDocument()
  document.defaultView = target
  dom.attach(document)

  // ---- location and history ----

  const query = info.query ?? ''
  const hash = info.hash ? '#' + info.hash.replace(/^#/, '') : ''
  let url = new URL('/' + (query && !query.startsWith('?') ? '?' : '') + query + hash, ORIGIN)
  const entries: { url: any; state: any }[] = [{ url, state: null }]
  let at = 0

  // Main decides about other sites, with the app's will-navigate and setWindowOpenHandler.
  const ask = (m: PagePost) => rt.post(0, m)
  const go = (to: any, replace: boolean) => {
    if (to.origin !== ORIGIN) { if (to.protocol !== 'javascript:') ask({ k: 'dom', t: 'navigate', url: to.href }); return }
    const from = url
    change(to, null, replace)
    fire(new PopStateEvent('popstate', { state: null, isTrusted: true }))
    if (from.hash !== to.hash && from.pathname === to.pathname && from.search === to.search) fire(new events.HashChangeEvent('hashchange', { oldURL: from.href, newURL: to.href, isTrusted: true }))
  }
  const change = (to: any, state: any, replace: boolean) => {
    url = to
    if (replace) entries[at] = { url, state }
    else { entries.length = ++at; entries.push({ url, state }) }
  }
  const set = (state: any, href: any, replace: boolean) => {
    const to = href == null ? url : new URL(String(href), url)
    if (to.origin !== ORIGIN) throw new DOMException(`A history state cannot be created for ${to.href}.`, 'SecurityError')
    change(to, state == null ? null : clone(state), replace)
  }
  const history = {
    get length() { return entries.length },
    get state() { return entries[at].state },
    scrollRestoration: 'auto',
    pushState(state: any, _title: string, href?: any) { set(state, href, false) },
    replaceState(state: any, _title: string, href?: any) { set(state, href, true) },
    go(n = 0) {
      soon(() => {
        if (!n || !entries[at + n]) return
        at += n
        const from = url
        url = entries[at].url
        fire(new PopStateEvent('popstate', { state: entries[at].state, isTrusted: true }))
        if (from.hash !== url.hash) fire(new events.HashChangeEvent('hashchange', { oldURL: from.href, newURL: url.href, isTrusted: true }))
      })
    },
    back() { this.go(-1) },
    forward() { this.go(1) },
  }
  const location: any = {
    assign: (href: any) => go(new URL(String(href), url), false),
    replace: (href: any) => go(new URL(String(href), url), true),
    reload() { target.console.warn('location.reload is not available in Dominion yet.') },
    toString: () => url.href,
  }
  for (const k of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) Object.defineProperty(location, k, {
    enumerable: true, get: () => url[k],
    set: v => { if (k === 'href') { location.assign(v); return } const to = new URL(url.href); to[k] = v; go(to, false) },
  })
  const open = (href: any, name = '_blank', features = '') => {
    const to = new URL(String(href), url)
    if (to.protocol !== 'javascript:') ask({ k: 'dom', t: 'open', url: to.href, name: String(name), features: String(features) })
    return null
  }
  document._navigate = (href, where) => {
    let to: any
    try { to = new URL(href, url) } catch { return } // an href nothing can open
    if (where && !/^_(self|top|parent)$/.test(where) && to.origin !== ORIGIN) open(href, where); else go(to, false)
  }
  rt.base = () => url.href
  document._read = rt.read ?? null

  // ---- Storage ----

  let saving = false
  const data = new Map(Object.entries(info.storage ?? {}))
  const localStorage = storage(data, () => {
    if (saving) return
    saving = true
    rt.timers.setTimeout(() => { saving = false; rt.call('storage.save', { data: Object.fromEntries(data) }).catch(e => target.console.warn('localStorage was not saved:', e.message)) }, 50)
  })

  let asked = 0
  const waiting = new Map<number, { resolve(v: any): void; reject(e: any): void }>()
  rt.on('post', (d, from) => {
    if (from !== 0 || d?.k !== 'dom' || d.t !== 'reply') return
    const w = waiting.get(d.id)
    waiting.delete(d.id)
    if (d.ok) w?.resolve(d.v); else w?.reject(new DOMException(d.e.message, d.e.code))
  })
  const readText = () => new Promise<string>((resolve, reject) => { waiting.set(++asked, { resolve, reject }); ask({ k: 'dom', t: 'clipboard.readText', id: asked }) })

  // ---- Media queries ----

  /** Evaluates a media query list against the window. */
  const media = (q: string) => new dom.cssom.MediaQueryList(q, () => ({ ...info, hover: true })).matches
  const lists = new Set<MediaQueryList>()
  class MediaQueryList extends EventTarget {
    media: string; matches: boolean
    onchange: ((ev: any) => void) | null = null
    constructor(q: string) { super(); this.media = q; this.matches = media(q) }
    addListener(fn: any) { this.addEventListener('change', fn) }
    removeListener(fn: any) { this.removeEventListener('change', fn) }
  }
  const matchMedia = (q: string) => { const m = new MediaQueryList(String(q)); lists.add(m); return m }
  const update = () => {
    for (const m of [...lists]) {
      const now = media(m.media)
      if (now === m.matches) continue
      m.matches = now
      m.dispatchEvent(new events.MediaQueryListEvent('change', { matches: now, media: m.media, isTrusted: true }))
    }
    // Lists nobody listens to are forgotten here, so calling matchMedia in a render does not pile up.
    for (const m of [...lists]) if (!m.onchange && !m._ls?.change?.length) dead.has(m) ? lists.delete(m) : dead.add(m)
  }
  const dead = new WeakSet<MediaQueryList>()
  rt.on('window:resize', d => {
    Object.assign(info, { width: d.width, height: d.height, scale: d.scale ?? info.scale })
    update()
    fire(new Event('resize', { isTrusted: true }))
  })
  rt.on('theme', d => { info.dark = d.dark; update() })
  rt.on('window:focus', () => fire(new Event('focus', { isTrusted: true })))
  rt.on('window:blur', () => fire(new Event('blur', { isTrusted: true })))
  const visible = (on: boolean) => { document.hidden = !on; document.visibilityState = on ? 'visible' : 'hidden'; document.dispatchEvent(new Event('visibilitychange', { bubbles: true, isTrusted: true })) }
  rt.on('window:show', () => visible(true))
  rt.on('window:hide', () => visible(false))

  // ---- Frames and observers ----

  let frames = new Map<number, (t: number) => void>(), lastFrame = 0
  // The core says when the screen refreshes.
  const requestAnimationFrame = (fn: (t: number) => void) => {
    if (!frames.size) rt.sendJson('{"k":"raf"}')
    frames.set(++lastFrame, fn)
    return lastFrame
  }
  rt.on('raf', () => {
    const now = frames
    frames = new Map()
    const t = target.performance.now()
    for (const f of now.values()) try { f(t) } catch (e) { events.reportError(e) }
  })
  document._frame = () => { requestAnimationFrame(() => dom.measure()) }

  rt.loading = () => { document.readyState = 'loading' }
  rt.loaded = () => {
    const state = (s: string) => { document.readyState = s; document.dispatchEvent(new Event('readystatechange', { isTrusted: true })) }
    state('interactive')
    document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true, isTrusted: true }))
    soon(() => { state('complete'); fire(new Event('load', { isTrusted: true })); fire(new Event('pageshow', { isTrusted: true })) })
  }

  const view: Record<string, unknown> = {
    window: target, self: target, top: target, parent: target, document, location, history, localStorage, sessionStorage: storage(new Map(), () => {}), matchMedia,
    origin: ORIGIN, isSecureContext: true, closed: false, name: '',
    navigator: { userAgent: `Dominion/${info.version} (${info.platform}; ${info.arch})`, platform: info.platform === 'darwin' ? 'MacIntel' : info.platform, language: info.locale, languages: [info.locale], onLine: true, hardwareConcurrency: 4, maxTouchPoints: 0, vendor: '',
      clipboard: { readText, writeText: (text: string) => rt.call('clipboard.writeText', { text: String(text) }).then(() => undefined) } },
    requestAnimationFrame, cancelAnimationFrame: (id: number) => { frames.delete(id) },
    requestIdleCallback: (fn: any) => rt.timers.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1), cancelIdleCallback: rt.timers.clear,
    getComputedStyle: (el: dom.Element, pseudo?: string | null) => document._computed?.(el, pseudo),
    scrollTo: (x: any, y: any) => document.documentElement.scrollTo(x, y), scrollBy: (x: any, y: any) => document.documentElement.scrollBy(x, y), scroll: (x: any, y: any) => document.documentElement.scrollTo(x, y),
    open, postMessage: poster(target, rt, ORIGIN),
    close: () => { rt.call('window.close', { id: rt.ctx }).catch(e => target.console.error(e)) },
    focus() {}, blur() {},
    getSelection: () => document.getSelection(),
    CSS: dom.cssom.CSS,
    screen: { get width() { return info.width }, get height() { return info.height }, availWidth: info.width, availHeight: info.height, colorDepth: 24 },
    Storage: Object, MediaQueryList, HTMLCollection: dom.NodeList, HTMLDocument: dom.Document, HTMLUnknownElement: dom.HTMLElement, RadioNodeList: dom.NodeList,
    customElements: dom.createRegistry(document),
    Image: function (w?: number, h?: number) { const el = document.createElement('img'); if (w !== undefined) el.width = w; if (h !== undefined) el.height = h; return el },
    Audio: function (src?: string) { const el = document.createElement('audio'); if (src !== undefined) el.setAttribute('src', src); return el },
    Option: function (text = '', value?: string, chosen = false, selected = false) { const el = document.createElement('option'); if (text) el.textContent = text; if (value !== undefined) el.value = value; if (chosen) el.defaultSelected = true; el.selected = selected; return el },
    DOMParser: class { parseFromString(html: string) { const doc = document.implementation.createHTMLDocument(); (/<(html|head|body)\b/i.test(html) ? doc.documentElement : doc.body).innerHTML = String(html).replace(/^[^]*?<html[^>]*>|<\/html>[^]*$/gi, ''); return doc } },
    XMLSerializer: class { serializeToString(n: any) { return n.outerHTML ?? '' } },
    ...dom.classes, ...events.eventClasses,
  }
  for (const [k, v] of Object.entries(dom.cssom)) if (/^CSS\w|^MediaList$/.test(k)) view[k] = v
  for (const k of ['Node', 'NodeList', 'CharacterData', 'Text', 'Comment', 'Attr', 'Element', 'HTMLElement', 'SVGElement', 'Document', 'DocumentFragment', 'ShadowRoot', 'Range', 'Selection', 'TreeWalker', 'NodeFilter',
    'DOMRect', 'DOMPoint', 'Animation', 'KeyframeEffect', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver'] as const) view[k] = dom[k]
  for (const k in view) Object.defineProperty(target, k, { value: view[k], configurable: true, writable: true, enumerable: true })
  Object.defineProperty(target, 'location', { get: () => location, set: v => location.assign(v), configurable: true, enumerable: true })
  for (const [k, get] of Object.entries({ innerWidth: () => info.width, innerHeight: () => info.height, outerWidth: () => info.width, outerHeight: () => info.height, devicePixelRatio: () => info.scale,
    scrollX: () => document.documentElement.scrollLeft, scrollY: () => document.documentElement.scrollTop, pageXOffset: () => document.documentElement.scrollLeft, pageYOffset: () => document.documentElement.scrollTop, event: () => events.current }))
    Object.defineProperty(target, k, { get, configurable: true, enumerable: true })
}

function storage(data: Map<string, string>, changed: () => void) {
  const api = {
    getItem: (k: any) => data.get(String(k)) ?? null,
    setItem: (k: any, v: any) => { k = String(k); v = String(v); if (data.get(k) !== v) { data.set(k, v); changed() } },
    removeItem: (k: any) => { if (data.has(String(k))) { data.delete(String(k)); changed() } },
    clear: () => { if (data.size) { for (const k of [...data.keys()]) data.delete(k); changed() } },
    key: (i: number) => [...data.keys()][i] ?? null,
  }
  return new Proxy(api as any, {
    get: (_, k) => k === 'length' ? data.size : k in api ? (api as any)[k] : typeof k === 'string' ? data.get(k) : undefined,
    set: (_, k, v) => { api.setItem(k, v); return true },
    has: (_, k) => k in api || data.has(String(k)),
    deleteProperty: (_, k) => { api.removeItem(k); return true },
    ownKeys: () => [...data.keys()],
    getOwnPropertyDescriptor: (_, k) => data.has(String(k)) ? { value: data.get(String(k)), enumerable: true, configurable: true, writable: true } : undefined,
  })
}
