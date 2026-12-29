// From vessel-react (MIT), see NOTICE. The native helpers are replaced by plain JavaScript.

export const native = {
  encode(s) {
    const out = new Uint8Array(s.length * 3)
    let n = 0
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i)
      if (c < 0x80) { out[n++] = c; continue }
      if (c >= 0xd800 && c < 0xdc00) c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00)
      if (c < 0x800) out[n++] = 0xc0 | c >> 6
      else {
        if (c < 0x10000) out[n++] = 0xe0 | c >> 12
        else { out[n++] = 0xf0 | c >> 18; out[n++] = 0x80 | c >> 12 & 63 }
        out[n++] = 0x80 | c >> 6 & 63
      }
      out[n++] = 0x80 | c & 63
    }
    return out.slice(0, n)
  },
  decode(b) {
    let s = ''
    for (let i = 0; i < b.length;) {
      const c = b[i++]
      if (c < 0x80) { s += String.fromCharCode(c); continue }
      const more = c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : 0
      let v = more === 1 ? c & 31 : more === 2 ? c & 15 : c & 7, k = 0
      for (; k < more && (b[i] & 0xc0) === 0x80; k++) {
        if (k === 0 && ((c === 0xe0 && b[i] < 0xa0) || (c === 0xed && b[i] > 0x9f) || (c === 0xf0 && b[i] < 0x90) || (c === 0xf4 && b[i] > 0x8f))) break
        v = v << 6 | b[i++] & 63
      }
      s += more && k === more ? String.fromCodePoint(v) : '\ufffd'
    }
    return s
  },
}

export function scalar(value) {
  const s = String(value)
  if (s.toWellFormed) return s.toWellFormed()
  return s.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, pair => pair.length === 2 ? pair : '\ufffd')
}

export function view(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  throw new TypeError('Expected an ArrayBuffer or typed array.')
}

export class TextEncoder {
  get encoding() { return 'utf-8' }
  encode(value = '') { return native.encode(scalar(value)) }
  encodeInto(value, dest) {
    if (!(dest instanceof Uint8Array)) throw new TypeError('Expected Uint8Array destination.')
    const text = scalar(value)
    const encoded = native.encode(text)
    let written = Math.min(dest.length, encoded.length)
    while (written < encoded.length && (encoded[written] & 0xc0) === 0x80) written--
    dest.set(encoded.subarray(0, written))
    return { read: written === encoded.length ? text.length : native.decode(encoded.subarray(0, written)).length, written }
  }
}

export class TextDecoder {
  #carry = null
  #started = false
  constructor(label = 'utf-8', options = {}) {
    if (!/^(utf-?8|unicode-1-1-utf-8)$/i.test(String(label).trim())) throw new RangeError('Only UTF-8 text is supported.')
    this.fatal = !!options.fatal
    this.ignoreBOM = !!options.ignoreBOM
  }
  get encoding() { return 'utf-8' }
  decode(value = new Uint8Array(), options = {}) {
    let data = view(value)
    if (this.#carry) {
      const joined = new Uint8Array(this.#carry.length + data.length)
      joined.set(this.#carry)
      joined.set(data, this.#carry.length)
      this.#carry = null
      data = joined
    }
    if (options.stream && data.length) {
      let i = data.length - 1
      while (i > 0 && (data[i] & 0xc0) === 0x80 && data.length - i < 4) i--
      const b = data[i]
      const width = b < 0xc2 || b > 0xf4 ? 1 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4
      if (i + width > data.length) {
        this.#carry = data.slice(i)
        data = data.subarray(0, i)
      }
    }
    const text = native.decode(data)
    if (this.fatal) {
      const encoded = native.encode(text)
      if (encoded.length !== data.length || !encoded.every((b, i) => b === data[i])) {
        this.#started = false
        this.#carry = null
        throw new TypeError('Invalid UTF-8 sequence.')
      }
    }
    const strip = !this.#started && !this.ignoreBOM && text.charCodeAt(0) === 0xfeff
    this.#started = !!options.stream && (this.#started || text.length > 0)
    return strip ? text.slice(1) : text
  }
}

export class DOMException extends Error {
  constructor(message = '', name = 'Error') { super(message); this.name = String(name) }
}

