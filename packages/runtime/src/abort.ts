import { Event, EventTarget } from '@dominion/dom'
import { DOMException } from './web/base.js'

const reasonOf = (r: unknown) => r === undefined ? new DOMException('signal is aborted without reason', 'AbortError') : r

export class AbortSignal extends EventTarget {
  aborted = false
  reason: any = undefined
  onabort: ((ev: any) => void) | null = null
  throwIfAborted() { if (this.aborted) throw this.reason }
  _abort(reason: unknown) {
    if (this.aborted) return
    this.aborted = true
    this.reason = reason
    this.dispatchEvent(new Event('abort', { isTrusted: true }))
  }
  static abort(reason?: unknown) { const s = new AbortSignal(); s._abort(reasonOf(reason)); return s }
  static timeout(ms: number) { const s = new AbortSignal(); setTimeout(() => s._abort(new DOMException('The operation timed out.', 'TimeoutError')), ms); return s }
  static any(signals: AbortSignal[]) {
    const s = new AbortSignal(), done = signals.find(x => x.aborted)
    if (done) s._abort(done.reason)
    else for (const x of signals) x.addEventListener('abort', () => s._abort(x.reason), { once: true })
    return s
  }
}
export class AbortController {
  signal = new AbortSignal()
  abort(reason?: unknown) { this.signal._abort(reasonOf(reason)) }
}
