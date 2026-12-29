/** Blob, File and FileReader. A blob holds its bytes in memory. */
import { Event, EventTarget, ProgressEvent } from '@dominion/dom'
import { DOMException, TextDecoder, TextEncoder } from './web/base.js'
import { ReadableStream } from './web/streams.js'

export class Blob {
  _bytes: Uint8Array
  type: string
  constructor(parts: any[] = [], options: any = {}) {
    const list = [...parts].map(p => p instanceof Blob ? p._bytes : p instanceof ArrayBuffer ? new Uint8Array(p) : ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new TextEncoder().encode(String(p)) as Uint8Array)
    this._bytes = new Uint8Array(list.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of list) { this._bytes.set(p, at); at += p.length }
    this.type = String(options.type ?? '').toLowerCase()
  }
  get size() { return this._bytes.length }
  slice(a = 0, b = this.size, type = '') { const out = new Blob([], { type }); out._bytes = this._bytes.slice(a, b); return out }
  async arrayBuffer() { return this._bytes.slice().buffer }
  async bytes() { return this._bytes.slice() }
  async text(): Promise<string> { return new TextDecoder().decode(this._bytes as any) }
  stream() { const bytes = this._bytes; return new (ReadableStream as any)({ start(c: any) { if (bytes.length) c.enqueue(bytes.slice()); c.close() } }) }
}
export class File extends Blob {
  name: string; lastModified: number; webkitRelativePath = ''
  constructor(parts: any[], name: string, options: any = {}) { super(parts, options); this.name = String(name); this.lastModified = options.lastModified ?? Date.now() }
}

export const base64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return globalThis.btoa(s) }

export class FileReader extends EventTarget {
  static EMPTY = 0; static LOADING = 1; static DONE = 2
  readyState = 0; result: any = null; error: any = null
  _turn = 0
  _read(blob: Blob, make: () => unknown) {
    if (this.readyState === 1) throw new DOMException('The object is already busy reading Blobs.', 'InvalidStateError')
    const turn = ++this._turn, tell = (t: string) => this.dispatchEvent(new ProgressEvent(t, { lengthComputable: true, loaded: blob.size, total: blob.size }))
    this.readyState = 1; this.result = null
    setTimeout(() => { if (turn !== this._turn) return; tell('loadstart'); this.result = make(); this.readyState = 2; tell('load'); tell('loadend') }, 0)
  }
  readAsText(b: Blob) { this._read(b, () => new TextDecoder().decode(b._bytes as any)) }
  readAsArrayBuffer(b: Blob) { this._read(b, () => b._bytes.slice().buffer) }
  readAsDataURL(b: Blob) { this._read(b, () => `data:${b.type || 'application/octet-stream'};base64,${base64(b._bytes)}`) }
  abort() { if (this.readyState !== 1) return; this._turn++; this.readyState = 2; this.dispatchEvent(new Event('abort')) }
}
