/** What JavaScriptCore does not bring by itself, for every context. A global that exists is kept. */
import type { Runtime } from './core.ts'
import * as events from '@dominion/dom'
import { FormData } from '@dominion/dom'
import { AbortController, AbortSignal } from './abort.ts'
import { DOMException, TextDecoder, TextEncoder } from './web/base.js'
import { Headers, Request, Response } from './web/http.js'
import { ReadableStream } from './web/streams.js'
import { URL, URLSearchParams } from './web/url.js'
import { move } from './clone.ts'
import { codec } from './isolate.ts'
import { ports } from './ports.ts'
import { Blob, File, FileReader } from './blob.ts'
import { crypto } from './crypto.ts'
import { network, objectURLs } from './net.ts'

/** Where a page's own files are, read with Bridge.asset. The core sends it as the Origin of requests. .invalid never resolves, and https is what routers accept. */
export const ORIGIN = 'https://dominion.invalid'

export function format(args: unknown[]): string {
  const first = args[0]
  let rest = args
  let text = ''
  if (typeof first === 'string' && first.includes('%') && args.length > 1) { // React's messages use these
    let i = 1
    text = first.replace(/%([sdifoOc%])/g, (all, k) => k === '%' ? '%' : i >= args.length ? all : k === 'c' ? (i++, '') : show(args[i++], 0))
    rest = args.slice(i)
    if (!rest.length) return text
    text += ' '
  }
  return text + rest.map(a => show(a, 0)).join(' ')
}
function show(v: any, depth: number, seen: any[] = []): string {
  if (typeof v === 'string') return depth ? JSON.stringify(v) : v
  if (typeof v === 'function') return `[Function ${v.name || 'anonymous'}]`
  if (typeof v === 'bigint') return v + 'n'
  if (typeof v !== 'object' || v === null) return String(v)
  if (v instanceof Error || typeof v.stack === 'string') {
    const head = `${v.name}: ${v.message}`, stack = String(v.stack ?? '')
    return (stack.startsWith(head) ? stack : head + (stack ? '\n' + stack : '')) + (v.cause !== undefined ? '\ncaused by ' + show(v.cause, depth, seen) : '')
  }
  if (seen.includes(v)) return '[Circular]'
  if (typeof v.nodeType === 'number') return `<${v.localName ?? v.nodeName}>`
  if (depth > 3) return Array.isArray(v) ? '[…]' : '{…}'
  const next = [...seen, v], kid = (x: unknown) => show(x, depth + 1, next)
  try {
    if (Array.isArray(v)) return `[${v.slice(0, 100).map(kid).join(', ')}${v.length > 100 ? ', …' : ''}]`
    if (v instanceof Map) return `Map {${[...v].map(([a, b]) => kid(a) + ' => ' + kid(b)).join(', ')}}`
    if (v instanceof Set) return `Set {${[...v].map(kid).join(', ')}}`
    if (v instanceof Date) return v.toISOString()
    if (v instanceof RegExp) return String(v)
    const name = v.constructor?.name
    return (name && name !== 'Object' ? name + ' ' : '') + `{${Object.keys(v).slice(0, 50).map(k => k + ': ' + kid(v[k])).join(', ')}}`
  } catch { return '[object]' }
}

export function globals(rt: Runtime): Record<string, unknown> {
  const { setTimeout, setInterval, clear, soon } = rt.timers
  const log = (level: 'debug' | 'info' | 'warn' | 'error') => (...args: unknown[]) => rt.send({ k: 'log', level, text: format(args) })
  const now = rt.bridge.now ? () => rt.bridge.now() : (at => () => Date.now() - at)(Date.now()), counts = new Map<string, number>(), marks = new Map<string, number>()
  const info = log('info'), error = log('error')
  const console = {
    log: info, info, debug: log('debug'), warn: log('warn'), error, dir: info, table: info, group: info, groupCollapsed: info, groupEnd() {},
    trace: (...a: unknown[]) => info(...a, new Error().stack),
    assert: (ok: unknown, ...a: unknown[]) => { if (!ok) error('Assertion failed', ...a) },
    count: (l = 'default') => { counts.set(l, (counts.get(l) ?? 0) + 1); info(`${l}: ${counts.get(l)}`) },
    time: (l = 'default') => { marks.set(l, now()) },
    timeEnd: (l = 'default') => info(`${l}: ${(now() - (marks.get(l) ?? now())).toFixed(1)}ms`),
    clear() {},
  }

  Object.assign(rt, codec(rt))
  const { Event, EventTarget, CustomEvent, MessageEvent, ErrorEvent, CloseEvent, ProgressEvent } = events
  const { read, ...net } = network(rt.bridge, ORIGIN, () => rt.base?.())
  rt.read = read
  objectURLs(URL, ORIGIN)
  return {
    console, setTimeout, setInterval, clearTimeout: clear, clearInterval: clear,
    queueMicrotask: (fn: () => void) => { Promise.resolve().then(fn).catch(events.reportError) },
    performance: { now, timeOrigin: Date.now() - now(), mark() {}, measure() {}, clearMarks() {}, clearMeasures() {}, getEntriesByName: () => [], getEntriesByType: () => [] },
    ...ports(rt), MessageEvent, Event, EventTarget, CustomEvent, ErrorEvent, CloseEvent, ProgressEvent,
    URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, AbortSignal, DOMException,
    Headers, Request, Response, ReadableStream, FormData,
    structuredClone: (v: unknown, o?: { transfer?: unknown[] }) => move(v, o?.transfer).data, atob, btoa, reportError: events.reportError,
    crypto: crypto(rt.bridge), Blob, File, FileReader, ...net,
    global: globalThis,
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function btoa(input: unknown): string {
  const s = String(input)
  let out = ''
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2)
    if (a > 255 || b > 255 || c > 255) throw new DOMException('The string contains characters outside of Latin1.', 'InvalidCharacterError')
    out += B64[a >> 2] + B64[(a & 3) << 4 | b >> 4] + (i + 1 < s.length ? B64[(b & 15) << 2 | c >> 6] : '=') + (i + 2 < s.length ? B64[c & 63] : '=')
  }
  return out
}
function atob(input: unknown): string {
  let s = String(input).replace(/[\t\n\f\r ]/g, '')
  if (s.length % 4 === 0) s = s.replace(/==?$/, '')
  if (s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s)) throw new DOMException('The string is not correctly encoded.', 'InvalidCharacterError')
  let out = '', bits = 0, n = 0
  for (const c of s) { bits = bits << 6 | B64.indexOf(c); n += 6; if (n >= 8) { n -= 8; out += String.fromCharCode(bits >> n & 255) } }
  return out
}
