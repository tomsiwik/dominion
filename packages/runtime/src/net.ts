/** fetch, XMLHttpRequest, EventSource, WebSocket and Worker, on the core's few primitives. The core enforces CORS. */
import type { Bridge } from '@dominion/protocol'
import { CloseEvent, ErrorEvent, Event, EventTarget, MessageEvent, ProgressEvent, reportError } from '@dominion/dom'
import { Blob } from './blob.ts'
import { clone } from './clone.ts'
import { DOMException, TextDecoder, TextEncoder } from './web/base.js'
import { Headers, Request, Response, responsePayload } from './web/http.js'
import { ReadableStream } from './web/streams.js'
import { URL } from './web/url.js'

const TYPES: Record<string, string> = {
  html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', map: 'application/json', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', xml: 'application/xml',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', hdr: 'image/vnd.radiance', pdf: 'application/pdf',
}
const blobs = new Map<string, Blob>()
let lastBlob = 0

/** origin: where the app's own files are. base: what relative URLs are relative to. */
export function network(bridge: Bridge, origin: string, base: () => string | undefined) {
  /** A file of the app, a data: or a blob: URL. undefined: none of these. null: not found. */
  const local = (url: any): { bytes: Uint8Array; type: string } | null | undefined => {
    if (url.protocol === 'data:') {
      const m = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(url.href)
      if (!m) return null
      const text = decodeURIComponent(m[3].replace(/%(?![0-9a-f]{2})/gi, '%25'))
      return { type: m[1] || 'text/plain;charset=US-ASCII', bytes: m[2] ? Uint8Array.from(globalThis.atob(text), c => c.charCodeAt(0)) : new TextEncoder().encode(text) }
    }
    if (url.protocol === 'blob:') { const b = blobs.get(url.href); return b ? { bytes: b._bytes, type: b.type } : null }
    if (url.origin !== origin) return undefined
    let path = ''
    try { path = decodeURIComponent(url.pathname).replace(/^\/+/, '') } catch { return null }
    const file = path ? bridge.asset?.(path) : null
    return file ? { bytes: new Uint8Array(file), type: TYPES[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? ''] ?? 'application/octet-stream' } : null
  }
  const absolute = (url: unknown) => { try { return new URL(String(url), base()) } catch { throw new TypeError(`Failed to parse URL from ${url}`) } }

  async function fetch(input: any, init: any = {}): Promise<any> {
    const from = input instanceof Request ? input : null
    const request: any = new Request(from ?? absolute(input).href, init), signal = init.signal ?? from?.signal
    const mode = init.mode ?? (from as any)?.mode ?? 'cors'
    signal?.throwIfAborted()
    const own = local(new URL(request.url))
    if (own !== undefined) {
      const res: any = own && request.method !== 'POST' ? new Response(request.method === 'HEAD' ? null : own.bytes as any, { headers: { 'content-type': own.type, 'content-length': String(own.bytes.length) } }) : new Response(null, { status: 404, statusText: 'Not Found' })
      res.url = request.url; res.type = 'basic'
      return res
    }
    if (!bridge.fetch) throw new TypeError('Failed to fetch')
    let body = request.body === null ? null : (await request.arrayBuffer()) as ArrayBuffer
    signal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      let feed: any, over = false
      const fail = (e: unknown) => { if (over) return; over = true; if (feed) feed.error(e); else reject(e) }
      const stop = () => { const e = signal.reason; call?.abort(); fail(e) }
      const done = () => { over = true; signal?.removeEventListener('abort', stop) }
      const call = bridge.fetch(JSON.stringify({ url: request.url, method: request.method, headers: [...request.headers], redirect: init.redirect ?? (from as any)?.redirect ?? 'follow', mode }), body, (json, chunk) => {
        if (over) return
        const m = JSON.parse(json)
        if (m.t === 'data') feed.enqueue(new Uint8Array(chunk!))
        else if (m.t === 'end') { feed?.close(); done() }
        else if (m.t === 'error') { signal?.removeEventListener('abort', stop); fail(new TypeError(m.message || 'Failed to fetch')) }
        else if (m.t === 'head') {
          const empty = m.status < 200 || [204, 205, 304].includes(m.status) || request.method === 'HEAD'
          const stream = empty ? null : new ReadableStream({ start(c: any) { feed = c }, cancel() { over = true; call.abort() } })
          const res: any = new Response(stream as any, { status: m.status < 200 ? 200 : m.status, statusText: m.statusText ?? '', headers: m.headers ?? [] })
          feed ??= { enqueue() {}, close() {}, error() {} }
          Object.assign(res, { url: m.url ?? '', status: m.status, redirected: !!m.url && m.url !== request.url, type: m.status === 0 ? 'opaque' : 'cors' })
          resolve(res)
        }
      })
      signal?.addEventListener('abort', stop, { once: true })
    })
  }
  /** Bytes for images, scripts and styles. */
  const read = async (url: string): Promise<ArrayBuffer> => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url}: ${res.status || 'not readable'}`)
    return res.arrayBuffer()
  }

  class XMLHttpRequest extends EventTarget {
    static UNSENT = 0; static OPENED = 1; static HEADERS_RECEIVED = 2; static LOADING = 3; static DONE = 4
    readyState = 0; status = 0; statusText = ''; response: any = ''; responseType = ''; responseURL = ''; timeout = 0; withCredentials = false
    upload = new EventTarget()
    onreadystatechange: any = null
    _method = 'GET'; _url = ''; _sent: any[] = []; _got: any = null; _stop: any = null
    open(method: string, url: string, async = true) {
      if (!async) throw new DOMException('Synchronous requests are not available.', 'InvalidAccessError')
      this._method = method; this._url = absolute(url).href; this._sent = []; this._got = null; this._to(1)
    }
    setRequestHeader(k: string, v: string) { this._sent.push([k, v]) }
    getResponseHeader(k: string) { return this._got?.headers.get(k) ?? null }
    getAllResponseHeaders() { return this._got ? [...this._got.headers].map(([k, v]: any) => `${k}: ${v}\r\n`).join('') : '' }
    overrideMimeType() {}
    get responseText() { return typeof this.response === 'string' ? this.response : '' }
    _to(n: number) { this.readyState = n; this.dispatchEvent(new Event('readystatechange')) }
    _end(type: string, loaded = 0, total = 0) { for (const t of [type, 'loadend']) this.dispatchEvent(new ProgressEvent(t, { loaded, total, lengthComputable: total > 0 })) }
    send(body: any = null) {
      const stop = this._stop = new (globalThis as any).AbortController(), timer = this.timeout ? setTimeout(() => { stop.abort('timeout') }, this.timeout) : undefined
      this.dispatchEvent(new ProgressEvent('loadstart'))
      fetch(this._url, { method: this._method, headers: this._sent, body: /^(get|head)$/i.test(this._method) ? null : body, signal: stop.signal }).then(async res => {
        this._got = res; this.status = res.status; this.statusText = res.statusText; this.responseURL = res.url
        this._to(2); this._to(3)
        const total = Number(res.headers.get('content-length')) || 0, parts: Uint8Array[] = []
        let loaded = 0
        if (res.body) for await (const c of res.body) { parts.push(c); loaded += c.length; this.dispatchEvent(new ProgressEvent('progress', { loaded, total, lengthComputable: total > 0 })) }
        const blob = new Blob(parts, { type: res.headers.get('content-type') ?? '' })
        this.response = this.responseType === 'arraybuffer' ? blob._bytes.buffer : this.responseType === 'blob' ? blob : await blob.text()
        if (this.responseType === 'json') try { this.response = JSON.parse(this.response) } catch { this.response = null }
        this._to(4); this._end('load', loaded, total)
      }).catch(() => { this.status = 0; const why = stop.signal.aborted ? stop.signal.reason === 'timeout' ? 'timeout' : 'abort' : 'error'; this._to(4); this._end(why) }).finally(() => clearTimeout(timer))
    }
    abort() { this._stop?.abort('abort') }
  }

  class EventSource extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2
    readyState = 0; url: string; withCredentials = false
    _stop: any; _last = ''; _wait = 3000
    constructor(url: string) { super(); this.url = absolute(url).href; this._run() }
    async _run() {
      this._stop = new (globalThis as any).AbortController()
      try {
        const res = await fetch(this.url, { headers: { accept: 'text/event-stream', ...(this._last && { 'last-event-id': this._last }) }, signal: this._stop.signal })
        if (!res.ok || !res.headers.get('content-type')?.startsWith('text/event-stream')) { this.readyState = 2; this.dispatchEvent(new Event('error')); return }
        this.readyState = 1; this.dispatchEvent(new Event('open'))
        const decode = new TextDecoder()
        let rest = '', data = '', type = ''
        for await (const chunk of res.body) {
          const lines = (rest + decode.decode(chunk, { stream: true })).split(/\r\n|\n|\r(?!$)/)
          rest = lines.pop()!
          for (const line of lines) {
            if (line === '') { if (data) this.dispatchEvent(new MessageEvent(type || 'message', { data: data.slice(0, -1), lastEventId: this._last, origin: new URL(this.url).origin })); data = type = ''; continue }
            const at = line.indexOf(':'), k = at < 0 ? line : line.slice(0, at), v = at < 0 ? '' : line.slice(at + 1).replace(/^ /, '')
            if (k === 'data') data += v + '\n'; else if (k === 'event') type = v; else if (k === 'id') this._last = v; else if (k === 'retry' && /^\d+$/.test(v)) this._wait = Number(v)
          }
        }
      } catch { /* connects again below */ }
      if (this.readyState === 2) return
      this.readyState = 0; this.dispatchEvent(new Event('error'))
      setTimeout(() => { if (this.readyState !== 2) this._run() }, this._wait)
    }
    close() { this.readyState = 2; this._stop.abort() }
  }

  class WebSocket extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3
    CONNECTING = 0; OPEN = 1; CLOSING = 2; CLOSED = 3
    readyState = 0; url: string; protocol = ''; extensions = ''; binaryType: 'blob' | 'arraybuffer' = 'blob'; bufferedAmount = 0
    _socket: any
    constructor(url: string, protocols: string | string[] = []) {
      super()
      this.url = String(url).replace(/^http/, 'ws')
      if (!/^wss?:/.test(this.url)) throw new DOMException(`The URL '${url}' is invalid.`, 'SyntaxError')
      this._socket = bridge.socket(this.url, [protocols].flat(), (json, bytes) => {
        const m = JSON.parse(json)
        if (m.t === 'open') { this.readyState = 1; this.protocol = m.protocol ?? ''; this.dispatchEvent(new Event('open')) }
        else if (m.t === 'message') this.dispatchEvent(new MessageEvent('message', { data: m.text ?? (this.binaryType === 'blob' ? new Blob([bytes]) : bytes) }))
        else if (m.t === 'close') { this.readyState = 3; this.dispatchEvent(new CloseEvent('close', { code: m.code, reason: m.reason, wasClean: m.clean })) }
        else this.dispatchEvent(new Event('error'))
      })
    }
    send(data: any) {
      if (this.readyState === 0) throw new DOMException('Still in CONNECTING state.', 'InvalidStateError')
      if (this.readyState !== 1) return
      this._socket.send(typeof data === 'string' ? data : data instanceof Blob ? data._bytes.slice().buffer : ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data instanceof ArrayBuffer ? data : String(data))
    }
    close(code?: number, reason?: string) { if (this.readyState < 2) { this.readyState = 2; this._socket.close(code, reason) } }
  }

  class Worker extends EventTarget {
    _w: any
    constructor(url: any) {
      super()
      const to = absolute(url)
      if (to.origin !== origin) throw new DOMException(`Script at '${to.href}' cannot be accessed from this app.`, 'SecurityError')
      if (!bridge.worker) throw new DOMException('Workers are not available here.', 'NotSupportedError')
      this._w = bridge.worker(decodeURIComponent(to.pathname).replace(/^\/+/, ''), json => {
        const m = JSON.parse(json)
        if (m.k === 'message') this.dispatchEvent(new MessageEvent('message', { data: unpack(m.d) }))
        else if (m.k === 'close') this.terminate()
      }, text => { const ev = new ErrorEvent('error', { message: text, cancelable: true }); if (this.dispatchEvent(ev)) console.error('Worker: ' + text) })
    }
    postMessage(data: unknown) { this._w.post(JSON.stringify({ k: 'message', d: pack(data) })) }
    terminate() { this._w.terminate() }
  }
  return { fetch, read, XMLHttpRequest, EventSource, WebSocket, Worker }
}

/** The static methods of URL for blobs. */
export function objectURLs(cls: any, origin: string) {
  cls.createObjectURL = (b: Blob) => { const url = `blob:${origin}/${++lastBlob}`; blobs.set(url, b); return url }
  cls.revokeObjectURL = (url: string) => { blobs.delete(url) }
}

/** Structured data as JSON. Whatever JSON cannot say becomes {$: kind, v}. Two references to one object become two objects. */
const VIEWS = ['Uint8Array', 'Int8Array', 'Uint8ClampedArray', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView']
const latin = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return globalThis.btoa(s) }
export function pack(value: unknown): unknown {
  const walk = (v: any): any => {
    if (v === undefined) return { $: 'undefined' }
    if (typeof v === 'bigint') return { $: 'bigint', v: String(v) }
    if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0))) return { $: 'number', v: Object.is(v, -0) ? '-0' : String(v) }
    if (typeof v !== 'object' || v === null) return v
    if (Array.isArray(v)) return v.map(walk)
    if (v instanceof Date) return { $: 'date', v: v.getTime() }
    if (v instanceof Map) return { $: 'map', v: [...v].map(walk) }
    if (v instanceof Set) return { $: 'set', v: [...v].map(walk) }
    if (v instanceof RegExp) return { $: 'regexp', v: [v.source, v.flags] }
    if (v instanceof Error) return { $: 'error', v: [v.name, v.message, v.stack] }
    if (v instanceof ArrayBuffer) return { $: 'buffer', v: latin(new Uint8Array(v)) }
    if (ArrayBuffer.isView(v)) return { $: 'view', k: v.constructor.name, v: latin(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }
    if (v instanceof Blob) return { $: 'blob', k: v.type, v: latin(v._bytes) }
    const o: any = {}
    for (const k of Object.keys(v)) o[k] = walk(v[k])
    return '$' in v ? { $: 'object', v: Object.entries(o) } : o
  }
  return walk(clone(value))
}
export function unpack(v: any): any {
  if (typeof v !== 'object' || v === null) return v
  if (Array.isArray(v)) return v.map(unpack)
  if (!('$' in v)) { for (const k in v) v[k] = unpack(v[k]); return v }
  const bytes = () => Uint8Array.from(globalThis.atob(v.v), c => c.charCodeAt(0))
  switch (v.$) {
    case 'undefined': return undefined
    case 'bigint': return BigInt(v.v)
    case 'number': return Number(v.v)
    case 'date': return new Date(v.v)
    case 'map': return new Map(v.v.map(unpack))
    case 'set': return new Set(v.v.map(unpack))
    case 'regexp': return new RegExp(v.v[0], v.v[1])
    case 'error': return Object.assign(new ((globalThis as any)[v.v[0]] ?? Error)(v.v[1]), { stack: v.v[2] })
    case 'buffer': return bytes().buffer
    case 'view': return VIEWS.includes(v.k) ? new (globalThis as any)[v.k](bytes().buffer) : undefined
    case 'blob': return new Blob([bytes()], { type: v.k })
    default: return Object.fromEntries(v.v.map(([k, x]: any) => [k, unpack(x)]))
  }
}
/** Inside a worker: self.postMessage and onmessage. */
export function installWorker(g: any, bridge: Bridge, origin: string) {
  const target = new EventTarget()
  for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent'] as const) g[k] = (EventTarget.prototype as any)[k].bind(target)
  g.self = g; g.name = ''; g.onmessage = null
  g.postMessage = (data: unknown) => bridge.send(JSON.stringify({ k: 'message', d: pack(data) }))
  g.close = () => bridge.send('{"k":"close"}')
  g.importScripts = (...urls: string[]) => { for (const u of urls) { const to = new URL(u, origin + '/'), file = to.origin === origin ? bridge.asset(decodeURIComponent(to.pathname.slice(1))) : null; if (!file) throw new DOMException(`The script at '${u}' failed to load.`, 'NetworkError'); (0, eval)(new TextDecoder().decode(new Uint8Array(file))) } }
  const timers = bridge.onmessage!
  bridge.onmessage = json => {
    const m = JSON.parse(json)
    if (m.k !== 'message') return timers(json)
    const ev = new MessageEvent('message', { data: unpack(m.d) })
    try { g.onmessage?.(ev) } catch (e) { reportError(e) }
    target.dispatchEvent(ev)
  }
}
export { Headers, responsePayload }
