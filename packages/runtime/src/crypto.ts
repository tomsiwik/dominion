/** crypto: random values from the core, and the SHA digests. JavaScriptCore has neither. */
import type { Bridge } from '@dominion/protocol'
import { DOMException } from './web/base.js'

/** The first bits of the fractional parts of roots of primes, which is where the SHA constants come from. */
const primes: number[] = []
for (let n = 2; primes.length < 80; n++) if (primes.every(p => n % p)) primes.push(n)
const root = (n: bigint, k: bigint, bits: bigint) => { // floor(n^(1/k) * 2^bits), without the whole part
  const want = n << bits * k
  let lo = 0n, hi = 1n << bits + 5n
  while (hi - lo > 1n) { const m = lo + hi >> 1n; if (m ** k <= want) lo = m; else hi = m }
  return lo & (1n << bits) - 1n
}
const start64 = () => primes.slice(0, 8).map(p => root(BigInt(p), 2n, 64n)), start384 = () => primes.slice(8, 16).map(p => root(BigInt(p), 2n, 64n))
let K: bigint[] | null = null
const constants = () => K ??= primes.map(p => root(BigInt(p), 3n, 64n))

/** Bytes padded to whole blocks, with the length in bits at the end. */
function padded(data: Uint8Array, block: number) {
  const out = new Uint8Array(Math.ceil((data.length + 1 + block / 8) / block) * block)
  out.set(data); out[data.length] = 0x80
  new DataView(out.buffer).setBigUint64(out.length - 8, BigInt(data.length) * 8n)
  return new DataView(out.buffer)
}
function sha1(data: Uint8Array) {
  const v = padded(data, 64), h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0], w = new Int32Array(80), rot = (x: number, n: number) => x << n | x >>> 32 - n
  for (let at = 0; at < v.byteLength; at += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? v.getInt32(at + i * 4) : rot(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    let [a, b, c, d, e] = h
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [b & c | ~b & d, 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [b & c | b & d | c & d, 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6]
      const t = rot(a, 5) + f + e + k + w[i] | 0
      e = d; d = c; c = rot(b, 30); b = a; a = t
    }
    ;[a, b, c, d, e].forEach((x, i) => { h[i] = h[i] + x | 0 })
  }
  return words(h)
}
function sha256(data: Uint8Array) {
  const v = padded(data, 64), k = Int32Array.from(constants().slice(0, 64), x => Number(x >> 32n) | 0), h = start64().map(x => Number(x >> 32n) | 0), w = new Int32Array(64), rot = (x: number, n: number) => x >>> n | x << 32 - n
  for (let at = 0; at < v.byteLength; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = v.getInt32(at + i * 4); continue }
      const a = w[i - 15], b = w[i - 2]
      w[i] = w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ a >>> 3) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ b >>> 10)
    }
    const s = h.slice()
    for (let i = 0; i < 64; i++) {
      const [a, b, c, , e, f, g] = s
      const t = s[7] + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + k[i] + w[i] | 0
      const u = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0
      s.unshift(t + u | 0); s.pop(); s[4] = s[4] + t | 0
    }
    s.forEach((x, i) => { h[i] = h[i] + x | 0 })
  }
  return words(h)
}
function sha512(data: Uint8Array, first: bigint[], size: number) {
  const v = padded(data, 128), k = constants(), h = first, w = new BigUint64Array(80), M = (1n << 64n) - 1n, rot = (x: bigint, n: bigint) => (x >> n | x << 64n - n) & M
  for (let at = 0; at < v.byteLength; at += 128) {
    for (let i = 0; i < 80; i++) {
      if (i < 16) { w[i] = v.getBigUint64(at + i * 8); continue }
      const a = w[i - 15], b = w[i - 2]
      w[i] = w[i - 16] + (rot(a, 1n) ^ rot(a, 8n) ^ a >> 7n) + w[i - 7] + (rot(b, 19n) ^ rot(b, 61n) ^ b >> 6n)
    }
    const s = h.slice()
    for (let i = 0; i < 80; i++) {
      const [a, b, c, , e, f, g] = s
      const t = s[7] + (rot(e, 14n) ^ rot(e, 18n) ^ rot(e, 41n)) + (e & f ^ ~e & M & g) + k[i] + w[i] & M
      const u = (rot(a, 28n) ^ rot(a, 34n) ^ rot(a, 39n)) + (a & b ^ a & c ^ b & c) & M
      s.unshift(t + u & M); s.pop(); s[4] = s[4] + t & M
    }
    s.forEach((x, i) => { h[i] = h[i] + x & M })
  }
  const out = new DataView(new ArrayBuffer(64))
  h.forEach((x, i) => out.setBigUint64(i * 8, x))
  return out.buffer.slice(0, size)
}
const words = (h: number[]) => { const v = new DataView(new ArrayBuffer(h.length * 4)); h.forEach((x, i) => v.setInt32(i * 4, x)); return v.buffer }

export function crypto(bridge: Bridge) {
  const bytes = (n: number) => {
    if (!bridge.random) throw new DOMException('There is no source of secure random numbers here.', 'NotSupportedError')
    const hex = bridge.random(n), out = new Uint8Array(n)
    for (let i = 0; i < n; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    return out
  }
  const missing = (name: string) => () => Promise.reject(new DOMException(`crypto.subtle.${name} is not available in Dominion yet.`, 'NotSupportedError'))
  const subtle: Record<string, unknown> = {
    async digest(how: string | { name: string }, data: ArrayBuffer | ArrayBufferView) {
      const b = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data), name = (typeof how === 'string' ? how : how.name).toUpperCase()
      if (name === 'SHA-1') return sha1(b)
      if (name === 'SHA-256') return sha256(b)
      if (name === 'SHA-384') return sha512(b, start384(), 48)
      if (name === 'SHA-512') return sha512(b, start64(), 64)
      throw new DOMException('Unrecognized name.', 'NotSupportedError')
    },
  }
  for (const k of ['encrypt', 'decrypt', 'sign', 'verify', 'generateKey', 'deriveKey', 'deriveBits', 'importKey', 'exportKey', 'wrapKey', 'unwrapKey']) subtle[k] = missing(k)
  return {
    subtle,
    getRandomValues<T extends ArrayBufferView>(view: T): T {
      if (view.byteLength > 65536) throw new DOMException(`The ArrayBufferView's byte length (${view.byteLength}) exceeds the number of bytes of entropy available via this API (65536).`, 'QuotaExceededError')
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(bytes(view.byteLength))
      return view
    },
    randomUUID() {
      const b = bytes(16)
      b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128
      return Array.from(b, (x, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + x.toString(16).padStart(2, '0')).join('')
    },
  }
}
