// From vessel-react (MIT), see NOTICE. Without its fetch, and with Blob, FormData and Response.type added.
import { native, scalar, TextDecoder, view } from './base.js'
import { AbortSignal } from '../abort.ts'
import { ReadableStream } from './streams.js'
import { URL, URLSearchParams } from './url.js'
import { Blob, File } from '../blob.ts'
import { FormData } from '@dominion/dom'

function nameOf(input) {
  const name = String(input)
  if (!/^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/.test(name)) throw new TypeError('Invalid HTTP header name.')
  return name.toLowerCase()
}
function valueOf(input) {
  const value = String(input)
  if (/[^\t\x20-\x7e\x80-\xff]/.test(value)) throw new TypeError('Invalid HTTP header value.')
  let start = 0, end = value.length
  while (start < end && (value[start] === ' ' || value[start] === '\t')) start++
  while (end > start && (value[end-1] === ' ' || value[end-1] === '\t')) end--
  return value.slice(start,end)
}
// The renderer owns these new input headers. Public Request/Response
// constructors still take defensive copies from application code.
export const transportHeaders = Symbol('transportHeaders')
export class Headers {
  static empty(headers) { return headers.#values.size === 0 }
  #values = new Map()
  constructor(input = []) {
    if (input instanceof Headers) {
      for (const [name,values] of input.#values) this.#values.set(name, [...values])
      return
    }
    if (input == null) throw new TypeError('Expected headers.')
    for (const pair of input[Symbol.iterator] ? input : Object.entries(input)) {
      if (pair.length !== 2 || typeof pair === 'string') throw new TypeError('Expected [name, value] header pairs.')
      this.append(pair[0], pair[1])
    }
  }
  get(name) {
    const values = this.#values.get(nameOf(name))
    return !values ? null : values.length === 1 ? values[0] : values.join(', ')
  }
  getSetCookie() { return [...(this.#values.get('set-cookie') ?? [])] }
  has(name) { return this.#values.has(nameOf(name)) }
  append(name, value) {
    name = nameOf(name)
    const current = this.#values.get(name)
    if (current) current.push(valueOf(value))
    else this.#values.set(name, [valueOf(value)])
  }
  set(name, value) { this.#values.set(nameOf(name), [valueOf(value)]) }
  delete(name) { this.#values.delete(nameOf(name)) }
  *entries() {
    for (const name of [...this.#values.keys()].sort()) {
      const values = this.#values.get(name)
      if (!values) continue
      if (name === 'set-cookie') {
        for (const value of values) yield [name,value]
      } else yield [name,values.join(', ')]
    }
  }
  *keys() { for (const [name] of this) yield name }
  *values() { for (const [,value] of this) yield value }
  [Symbol.iterator]() { return this.entries() }
  forEach(fn, receiver) { for (const [name,value] of this) fn.call(receiver, value, name, this) }
}

const raw = Symbol('body')
const consume = Symbol('consume')
function bytes(data) {
  if (data == null) return new Uint8Array()
  return typeof data === 'string' ? native.encode(data) : data
}
function requireFree(body) {
  if (body.bodyUsed || body[raw]?.locked) throw new TypeError('Body already used.')
}
export function responsePayload(body) {
  return body[consume]()
}

class Body {
  #used = false
  constructor(headers, data, own = false) {
    this.headers = own ? headers : new Headers(headers)
    if (data == null) this[raw] = null
    else if (data instanceof ReadableStream) {
      if (data.locked || data.disturbed) throw new TypeError('Stream already used.')
      this[raw] = data
    } else if (ArrayBuffer.isView(data) || data instanceof ArrayBuffer) {
      this[raw] = view(data).slice()
    } else if (data instanceof Blob) {
      this[raw] = data._bytes
      if (data.type && !this.headers.has('content-type')) this.headers.set('content-type', data.type)
    } else if (data instanceof FormData) {
      const mark = '----DominionFormBoundary' + Math.random().toString(36).slice(2), quote = s => String(s).replace(/"/g, '%22').replace(/\r?\n/g, '%0D%0A'), parts = []
      for (const [k, v] of data) parts.push(`--${mark}\r\nContent-Disposition: form-data; name="${quote(k)}"`, ...(v instanceof Blob ? [`; filename="${quote(v.name ?? 'blob')}"\r\nContent-Type: ${v.type || 'application/octet-stream'}\r\n\r\n`, v] : ['\r\n\r\n', v]), '\r\n')
      this[raw] = new Blob([...parts, `--${mark}--\r\n`])._bytes
      if (!this.headers.has('content-type')) this.headers.set('content-type', 'multipart/form-data; boundary=' + mark)
    } else {
      this[raw] = scalar(data)
      if (!this.headers.has('content-type')) this.headers.set('content-type', data instanceof URLSearchParams ?
        'application/x-www-form-urlencoded;charset=UTF-8' : 'text/plain;charset=UTF-8')
    }
  }
  get bodyUsed() { return this.#used || !!this[raw]?.disturbed }
  [consume]() {
    requireFree(this)
    this.#used = this[raw] != null
    return this[raw]
  }
  get body() {
    const data = this[raw]
    if (data == null || data instanceof ReadableStream) return data
    this[raw] = new ReadableStream({ start(controller) {
      controller.enqueue(bytes(data))
      controller.close()
    } })
    if (this.#used) this[raw].getReader().read()
    return this[raw]
  }
  async bytes() {
    const data = this[consume]()
    if (data == null) return new Uint8Array()
    if (!(data instanceof ReadableStream)) return bytes(data)
    const chunks = []
    let length = 0
    for await (const chunk of data) {
      if (!(chunk instanceof Uint8Array)) throw new TypeError('Expected stream of bytes.')
      length += chunk.length
      chunks.push(chunk)
    }
    const buffer = new Uint8Array(length)
    let offset = 0
    for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length }
    return buffer
  }
  async arrayBuffer() { return (await this.bytes()).buffer }
  async blob() { return new Blob([await this.bytes()], { type: this.headers.get('content-type') ?? '' }) }
  async formData() {
    const type = this.headers.get('content-type') ?? '', out = new FormData()
    if (type.startsWith('application/x-www-form-urlencoded')) { for (const [k, v] of new URLSearchParams(await this.text())) out.append(k, v); return out }
    const mark = /boundary="?([^";]+)/.exec(type)?.[1]
    if (!mark) throw new TypeError('Could not parse content as FormData.')
    // One character per byte, so that offsets are byte offsets.
    const data = await this.bytes(), text = Array.from(data, b => String.fromCharCode(b)).join('')
    for (const part of text.split('--' + mark).slice(1, -1)) {
      const at = part.indexOf('\r\n\r\n'), head = part.slice(0, at), body = Uint8Array.from(part.slice(at + 4, -2), c => c.charCodeAt(0))
      const name = /name="([^"]*)"/.exec(head)?.[1] ?? '', file = /filename="([^"]*)"/.exec(head)?.[1]
      out.append(name, file === undefined ? new TextDecoder().decode(body) : new File([body], file, { type: /content-type: (.*)/i.exec(head)?.[1] ?? '' }))
    }
    return out
  }
  async text() { return new TextDecoder().decode(await this.bytes()) }
  async json() { return JSON.parse(await this.text()) }
  _copy() {
    requireFree(this)
    const data = this[raw]
    if (data instanceof ReadableStream) throw new TypeError('Cloning a stream is unsupported.')
    return data
  }
}

const method = value => {
  const token = String(value)
  if (!/^[A-Za-z]+$/.test(token) || /^(CONNECT|TRACE|TRACK)$/i.test(token)) throw new TypeError('Invalid HTTP method.')
  return token.toUpperCase()
}

export class Request extends Body {
  constructor(input, init = {}) {
    const prior = input instanceof Request ? input : null
    const body = init.body ?? prior?._copy()
    super(init.headers ?? prior?.headers, body, init[transportHeaders])
    this.method = method(init.method ?? prior?.method ?? 'GET')
    if ((this.method === 'GET' || this.method === 'HEAD') && body != null) throw new TypeError('Invalid request body.')
    this.url = prior?.url ?? (init[transportHeaders] === true ? input : new URL(input).href)
    this.signal = init.signal ?? prior?.signal ?? new AbortSignal()
    for (const k of ['mode', 'credentials', 'cache', 'redirect', 'referrer', 'integrity']) this[k] = init[k] ?? prior?.[k] ?? { mode: 'cors', credentials: 'same-origin', cache: 'default', redirect: 'follow' }[k] ?? ''
  }
  clone() { return new Request(this) }
}

export class Response extends Body {
  constructor(body = null, init = {}) {
    super(init.headers, body)
    const status = init.status ?? 200
    if (!Number.isInteger(status) || status < 200 || status > 599) throw new RangeError('Invalid response status.')
    if ([204,205,304].includes(status) && body != null) throw new TypeError('Invalid response body.')
    this.status = status
    this.type = 'default'
    this.statusText = valueOf(init.statusText ?? '')
    this.url = ''
    this.redirected = false
  }
  get ok() { return this.status >= 200 && this.status < 300 }
  clone() {
    const copy = new Response(this._copy(), this)
    copy.url = this.url
    copy.redirected = this.redirected
    return copy
  }
  static json(value, init = {}) {
    const text = JSON.stringify(value)
    if (text === undefined) throw new TypeError('A JSON response needs a serializable value.')
    const headers = new Headers(init.headers)
    if (!headers.has('content-type')) headers.set('content-type', 'application/json')
    return new Response(text, {...init,headers})
  }
  static error() { const r = new Response(); r.type = 'error'; r.status = 0; return r }
  static redirect(url, status = 302) {
    if (![301,302,303,307,308].includes(status)) throw new RangeError('Invalid redirect status.')
    return new Response(null, {status, headers:{location:new URL(url).href}})
  }
}

