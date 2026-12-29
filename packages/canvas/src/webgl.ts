import { gl1, gl2 } from './glconst.ts'
import { translate } from './glsl.ts'
import { Call, Kind, Op } from './glops.ts'
import { kinds, type CanvasHost } from './host.ts'
import { ImageData, sourceOf } from './image.ts'
import { flush2d } from './canvas2d.ts'
import { flushAll, flushLater, gfx } from './native.ts'

const G = gl2 as Record<string, number>

class GLObject {
  _id: number; _gl: Context; _deleted = false
  constructor(gl: Context, id: number) { this._gl = gl; this._id = id }
}
export class WebGLBuffer extends GLObject { _target = 0; _size = 0 }
export class WebGLTexture extends GLObject { _target = 0; _immutable = false }
export class WebGLFramebuffer extends GLObject { _at = new Map<number, WebGLTexture | WebGLRenderbuffer>(); _used = false }
export class WebGLRenderbuffer extends GLObject { _used = false }
export class WebGLShader extends GLObject { _type = 0; _source = ''; _names = new Map<string, string>(); _translated = '' }
export class WebGLProgram extends GLObject { _shaders: WebGLShader[] = []; _names = new Map<string, string>(); _uniforms: Map<string, { type: number; size: number }> | null = null }
export class WebGLVertexArrayObject extends GLObject { _used = false; _elements: WebGLBuffer | null = null }
export class WebGLQuery extends GLObject { _target = 0 }
export class WebGLSampler extends GLObject {}
export class WebGLTransformFeedback extends GLObject {}
export class WebGLSync extends GLObject {}
export class WebGLUniformLocation { _program: WebGLProgram; _at: number; _type: number; constructor(p: WebGLProgram, at: number, type: number) { this._program = p; this._at = at; this._type = type } }
export class WebGLActiveInfo { name: string; size: number; type: number; constructor([name, size, type]: any) { this.name = name; this.size = size; this.type = type } }
export class WebGLShaderPrecisionFormat { rangeMin: number; rangeMax: number; precision: number; constructor(a: number, b: number, p: number) { this.rangeMin = a; this.rangeMax = b; this.precision = p } }

const attributes = { alpha: true, depth: true, stencil: false, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default',
  failIfMajorPerformanceCaveat: false, desynchronized: false, xrCompatible: false }

/** getParameter's names that are lists or more than a number. The rest come back as one number. */
const lists: Record<string, [number, any]> = {
  ALIASED_LINE_WIDTH_RANGE: [2, Float32Array], ALIASED_POINT_SIZE_RANGE: [2, Float32Array], BLEND_COLOR: [4, Float32Array], COLOR_CLEAR_VALUE: [4, Float32Array],
  DEPTH_RANGE: [2, Float32Array], MAX_VIEWPORT_DIMS: [2, Int32Array], SCISSOR_BOX: [4, Int32Array], VIEWPORT: [4, Int32Array],
}
const booleans = ['BLEND', 'CULL_FACE', 'DEPTH_TEST', 'DEPTH_WRITEMASK', 'DITHER', 'POLYGON_OFFSET_FILL', 'SAMPLE_COVERAGE_INVERT', 'SCISSOR_TEST', 'STENCIL_TEST', 'RASTERIZER_DISCARD',
  'TRANSFORM_FEEDBACK_ACTIVE', 'TRANSFORM_FEEDBACK_PAUSED', 'SAMPLE_ALPHA_TO_COVERAGE', 'SAMPLE_COVERAGE'].map(n => G[n])
const byValue = new Map(Object.entries(lists).map(([k, v]) => [G[k], v]))
const bufferBindings: Record<number, number> = {}, textureBindings: Record<number, number> = {}
for (const t of ['ARRAY_BUFFER', 'ELEMENT_ARRAY_BUFFER', 'PIXEL_PACK_BUFFER', 'PIXEL_UNPACK_BUFFER', 'COPY_READ_BUFFER', 'COPY_WRITE_BUFFER', 'UNIFORM_BUFFER', 'TRANSFORM_FEEDBACK_BUFFER']) bufferBindings[G[t + '_BINDING']] = G[t]
for (const t of ['2D', 'CUBE_MAP', '3D', '2D_ARRAY']) textureBindings[G['TEXTURE_BINDING_' + t]] = G['TEXTURE_' + t]

/** Extension names, with the constants and functions each adds. */
const extensions: Record<string, { on: 1 | 2 | 3; make?: (gl: any) => object }> = {
  ANGLE_instanced_arrays: { on: 1, make: gl => ({ VERTEX_ATTRIB_ARRAY_DIVISOR_ANGLE: 0x88FE, drawArraysInstancedANGLE: gl._bind('drawArraysInstanced'), drawElementsInstancedANGLE: gl._bind('drawElementsInstanced'), vertexAttribDivisorANGLE: gl._bind('vertexAttribDivisor') }) },
  EXT_blend_minmax: { on: 1, make: () => ({ MIN_EXT: 0x8007, MAX_EXT: 0x8008 }) },
  EXT_color_buffer_float: { on: 2 }, EXT_color_buffer_half_float: { on: 3, make: () => ({ RGBA16F_EXT: 0x881A, RGB16F_EXT: 0x881B, FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE_EXT: 0x8211, UNSIGNED_NORMALIZED_EXT: 0x8C17 }) },
  EXT_float_blend: { on: 3 }, EXT_frag_depth: { on: 1 }, EXT_shader_texture_lod: { on: 1 },
  EXT_sRGB: { on: 1, make: () => ({ SRGB_EXT: 0x8C40, SRGB_ALPHA_EXT: 0x8C42, SRGB8_ALPHA8_EXT: 0x8C43, FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING_EXT: 0x8210 }) },
  EXT_texture_filter_anisotropic: { on: 3, make: () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 0x84FE, MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84FF }) },
  OES_element_index_uint: { on: 1 }, OES_fbo_render_mipmap: { on: 1 }, OES_standard_derivatives: { on: 1, make: () => ({ FRAGMENT_SHADER_DERIVATIVE_HINT_OES: 0x8B8B }) },
  OES_texture_float: { on: 1 }, OES_texture_float_linear: { on: 3 }, OES_texture_half_float: { on: 1, make: () => ({ HALF_FLOAT_OES: 0x8D61 }) }, OES_texture_half_float_linear: { on: 1 },
  OES_vertex_array_object: { on: 1, make: gl => ({ VERTEX_ARRAY_BINDING_OES: 0x85B5, createVertexArrayOES: gl._bind('createVertexArray'), deleteVertexArrayOES: gl._bind('deleteVertexArray'), isVertexArrayOES: gl._bind('isVertexArray'), bindVertexArrayOES: gl._bind('bindVertexArray') }) },
  WEBGL_color_buffer_float: { on: 1, make: () => ({ RGBA32F_EXT: 0x8814, FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE_EXT: 0x8211, UNSIGNED_NORMALIZED_EXT: 0x8C17 }) },
  WEBGL_compressed_texture_s3tc: { on: 3, make: () => ({ COMPRESSED_RGB_S3TC_DXT1_EXT: 0x83F0, COMPRESSED_RGBA_S3TC_DXT1_EXT: 0x83F1, COMPRESSED_RGBA_S3TC_DXT3_EXT: 0x83F2, COMPRESSED_RGBA_S3TC_DXT5_EXT: 0x83F3 }) },
  WEBGL_debug_renderer_info: { on: 3, make: () => ({ UNMASKED_VENDOR_WEBGL: 0x9245, UNMASKED_RENDERER_WEBGL: 0x9246 }) },
  WEBGL_debug_shaders: { on: 3, make: () => ({ getTranslatedShaderSource: (s: WebGLShader) => s._translated }) },
  WEBGL_depth_texture: { on: 1, make: () => ({ UNSIGNED_INT_24_8_WEBGL: 0x84FA }) },
  WEBGL_draw_buffers: { on: 1, make: gl => {
    const e: any = { drawBuffersWEBGL: gl._bind('drawBuffers'), MAX_COLOR_ATTACHMENTS_WEBGL: 0x8CDF, MAX_DRAW_BUFFERS_WEBGL: 0x8824 }
    for (let i = 0; i < 16; i++) { e[`COLOR_ATTACHMENT${i}_WEBGL`] = 0x8CE0 + i; e[`DRAW_BUFFER${i}_WEBGL`] = 0x8825 + i }
    return e
  } },
  WEBGL_lose_context: { on: 3, make: () => ({ loseContext() {}, restoreContext() {} }) },
}

// One stream for each context. The two arrays are views of the same numbers.
const SIZE = 65536
const bits = new ArrayBuffer(4), asFloat = new Float32Array(bits), asInt = new Int32Array(bits)
const float = (n: number) => { asFloat[0] = n; return asInt[0] }

/** Both versions. WebGL 1 hides what it doesn't have; neither is an instance of the other. */
class Context {
  readonly canvas: any; drawingBufferColorSpace = 'srgb'; unpackColorSpace = 'srgb'; readonly drawingBufferFormat = 0x8058
  _id: number; _version: 1 | 2; _host: CanvasHost; _attrs: any
  _i = new Int32Array(SIZE); _f = new Float32Array(this._i.buffer); _n = 0; _flush = () => this._send()
  _ids = 0; _errors: number[] = []; _ext = new Map<string, object>(); _unpack = new Map<number, number | boolean>()
  _buffers = new Map<number, WebGLBuffer | null>(); _indexed = new Map<string, WebGLBuffer | null>(); _textures = new Map<number, WebGLTexture | null>(); _samplers = new Map<number, WebGLSampler | null>()
  _unit = 0; _program: WebGLProgram | null = null; _draw: WebGLFramebuffer | null = null; _read: WebGLFramebuffer | null = null; _rb: WebGLRenderbuffer | null = null
  _vao: WebGLVertexArrayObject | null = null; _elements: WebGLBuffer | null = null; _tf: WebGLTransformFeedback | null = null; _queries = new Map<number, WebGLQuery | null>()
  _attribBuffers = new Map<string, WebGLBuffer | null>()

  constructor(canvas: any, id: number, version: 1 | 2, attrs: any, host: CanvasHost) {
    this.canvas = canvas; this._id = id; this._version = version; this._host = host; this._attrs = attrs
  }
  get drawingBufferWidth() { return this._host.width }
  get drawingBufferHeight() { return this._host.height }

  // The stream
  _send() { if (this._n) { const n = this._n; this._n = 0; gfx.glRun(this._id, this._i, n) } }
  _room(n: number) { if (this._n + n > SIZE) this._send(); if (!this._n) flushLater(this._flush) }
  _put(...v: number[]) { this._room(v.length); for (let k = 0; k < v.length; k++) this._i[this._n++] = v[k] }
  _call(op: number, ...a: any[]): any { this._send(); return gfx.gl(this._id, op, ...a) }
  _bind(name: string) { return (...a: any[]) => (this as any)[name](...a) }
  _error(code: number) { if (!this._errors.includes(code)) this._errors.push(code) }
  _new<T extends GLObject>(C: new (gl: any, id: number) => T, kind: number, extra = 0): T { const o = new C(this, ++this._ids); this._put(Op.GEN, kind, o._id, extra); return o }
  _del(o: GLObject | null, kind: number): boolean {
    if (!o || o._deleted) return false
    if (o._gl !== this) { this._error(G.INVALID_OPERATION); return false }
    o._deleted = true
    this._put(Op.DEL, kind, o._id)
    return true
  }
  /** The object's id, 0 for null. An object of another context is an error, and becomes -1. */
  _of(o: GLObject | null | undefined): number {
    if (!o) return 0
    if (o._gl !== this || o._deleted) { this._error(G.INVALID_OPERATION); return -1 }
    return o._id
  }

  getContextAttributes() { return { ...this._attrs } }
  isContextLost() { return false }
  _resized() {}
  getSupportedExtensions() { return Object.keys(extensions).filter(k => extensions[k].on & this._version) }
  getExtension(name: string): any {
    const key = Object.keys(extensions).find(k => k.toLowerCase() === String(name).toLowerCase())
    if (!key || !(extensions[key].on & this._version)) return null
    let e = this._ext.get(key)
    if (!e) this._ext.set(key, e = extensions[key].make?.(this) ?? {})
    return e
  }
  getError(): number { return this._errors.shift() ?? this._call(Call.GET_ERROR) }

  getParameter(p: number): any {
    switch (p) {
      case G.VERSION: return this._version === 2 ? 'WebGL 2.0' : 'WebGL 1.0'
      case G.SHADING_LANGUAGE_VERSION: return this._version === 2 ? 'WebGL GLSL ES 3.00' : 'WebGL GLSL ES 1.0'
      case G.VENDOR: return 'Dominion'
      case G.RENDERER: return 'Dominion WebGL'
      case 0x9245: return this._call(Call.GET_STRING, G.VENDOR)
      case 0x9246: return this._call(Call.GET_STRING, G.RENDERER)
      case G.CURRENT_PROGRAM: return this._program
      case G.FRAMEBUFFER_BINDING: return this._draw
      case G.READ_FRAMEBUFFER_BINDING: return this._read
      case G.RENDERBUFFER_BINDING: return this._rb
      case G.VERTEX_ARRAY_BINDING: return this._vao
      case G.TRANSFORM_FEEDBACK_BINDING: return this._tf
      case G.SAMPLER_BINDING: return this._samplers.get(this._unit) ?? null
      case G.ELEMENT_ARRAY_BUFFER_BINDING: return this._vao ? this._vao._elements : this._elements
      case G.UNPACK_FLIP_Y_WEBGL: case G.UNPACK_PREMULTIPLY_ALPHA_WEBGL: return !!this._unpack.get(p)
      case G.UNPACK_COLORSPACE_CONVERSION_WEBGL: return this._unpack.get(p) ?? G.BROWSER_DEFAULT_WEBGL
      case G.COMPRESSED_TEXTURE_FORMATS: return new Uint32Array(this._ext.has('WEBGL_compressed_texture_s3tc') ? [0x83F0, 0x83F1, 0x83F2, 0x83F3] : [])
      case G.COLOR_WRITEMASK: return this._call(Call.GET, p, 4).map(Boolean)
      case G.RED_BITS: case G.GREEN_BITS: case G.BLUE_BITS: return 8
      case G.ALPHA_BITS: return this._attrs.alpha ? 8 : 0
      case G.DEPTH_BITS: return this._attrs.depth ? 24 : 0
      case G.STENCIL_BITS: return this._attrs.stencil ? 8 : 0
      case G.SAMPLES: return this._attrs.antialias ? 4 : 0
      case G.SAMPLE_BUFFERS: return +this._attrs.antialias
      case G.GENERATE_MIPMAP_HINT: case G.FRAGMENT_SHADER_DERIVATIVE_HINT: return G.DONT_CARE
      case G.IMPLEMENTATION_COLOR_READ_FORMAT: return G.RGBA
      case G.IMPLEMENTATION_COLOR_READ_TYPE: return G.UNSIGNED_BYTE
      // Core GL counts these in components.
      case G.MAX_VERTEX_UNIFORM_VECTORS: return this._call(Call.GET, G.MAX_VERTEX_UNIFORM_COMPONENTS, 1)[0] >> 2
      case G.MAX_FRAGMENT_UNIFORM_VECTORS: return this._call(Call.GET, G.MAX_FRAGMENT_UNIFORM_COMPONENTS, 1)[0] >> 2
      case G.MAX_VARYING_VECTORS: return 15
      case G.MAX_VARYING_COMPONENTS: return 60
      case G.MAX_ELEMENT_INDEX: return 0xfffffffe
      case G.MAX_SERVER_WAIT_TIMEOUT: case G.MAX_CLIENT_WAIT_TIMEOUT_WEBGL: return 0
      case G.ALIASED_POINT_SIZE_RANGE: return new Float32Array(this._call(Call.GET, 0x0B12, 2)) // SMOOTH_POINT_SIZE_RANGE
      case G.ALIASED_LINE_WIDTH_RANGE: return new Float32Array([1, 1])
    }
    if (bufferBindings[p]) return this._buffers.get(bufferBindings[p]) ?? null
    if (textureBindings[p]) return this._textures.get(this._unit * 0x10000 + textureBindings[p]) ?? null
    const list = byValue.get(p)
    if (list) return new list[1](this._call(Call.GET, p, list[0]))
    const v = this._call(Call.GET, p, 1)[0]
    return booleans.includes(p) ? !!v : v
  }
  getIndexedParameter(p: number, i: number): any {
    if (p === G.UNIFORM_BUFFER_BINDING) return this._indexed.get(G.UNIFORM_BUFFER + ':' + i) ?? null
    if (p === G.TRANSFORM_FEEDBACK_BUFFER_BINDING) return this._indexed.get(G.TRANSFORM_FEEDBACK_BUFFER + ':' + i) ?? null
    return this._call(Call.GET_AT, p, i)
  }
  isEnabled(cap: number): boolean { return this._call(Call.IS_ENABLED, cap) }

  // State
  activeTexture(t: number) { this._unit = t - G.TEXTURE0; this._put(Op.ACTIVE_TEXTURE, t) }
  blendColor(r: number, g: number, b: number, a: number) { this._put(Op.BLEND_COLOR, float(r), float(g), float(b), float(a)) }
  blendEquation(m: number) { this._put(Op.BLEND_EQ, m, m) }
  blendEquationSeparate(a: number, b: number) { this._put(Op.BLEND_EQ, a, b) }
  blendFunc(s: number, d: number) { this._put(Op.BLEND_FUNC, s, d, s, d) }
  blendFuncSeparate(a: number, b: number, c: number, d: number) { this._put(Op.BLEND_FUNC, a, b, c, d) }
  clear(mask: number) { this._put(Op.CLEAR, mask) }
  clearColor(r: number, g: number, b: number, a: number) { this._put(Op.CLEAR_COLOR, float(r), float(g), float(b), float(a)) }
  clearDepth(d: number) { this._put(Op.CLEAR_DEPTH, float(d)) }
  clearStencil(s: number) { this._put(Op.CLEAR_STENCIL, s) }
  colorMask(r: any, g: any, b: any, a: any) { this._put(Op.COLOR_MASK, +!!r, +!!g, +!!b, +!!a) }
  cullFace(m: number) { this._put(Op.CULL, m) }
  depthFunc(f: number) { this._put(Op.DEPTH_FUNC, f) }
  depthMask(on: any) { this._put(Op.DEPTH_MASK, +!!on) }
  depthRange(a: number, b: number) { this._put(Op.DEPTH_RANGE, float(a), float(b)) }
  enable(cap: number) { this._put(Op.ENABLE, cap, 1) }
  disable(cap: number) { this._put(Op.ENABLE, cap, 0) }
  frontFace(m: number) { this._put(Op.FRONT_FACE, m) }
  hint() {}
  lineWidth(w: number) { if (!(w > 0)) this._error(G.INVALID_VALUE) } // the core profile draws lines 1 pixel wide
  pixelStorei(p: number, v: number | boolean) { this._unpack.set(p, v); this._put(Op.PIXEL_STORE, p, +v) }
  polygonOffset(f: number, u: number) { this._put(Op.POLYGON_OFFSET, float(f), float(u)) }
  sampleCoverage(v: number, invert: boolean) { this._put(Op.SAMPLE_COVERAGE, float(v), +invert) }
  scissor(x: number, y: number, w: number, h: number) { this._put(Op.SCISSOR, x, y, w, h) }
  viewport(x: number, y: number, w: number, h: number) { this._put(Op.VIEWPORT, x, y, w, h) }
  stencilFunc(f: number, ref: number, mask: number) { this._put(Op.STENCIL_FUNC, G.FRONT_AND_BACK, f, ref, mask) }
  stencilFuncSeparate(face: number, f: number, ref: number, mask: number) { this._put(Op.STENCIL_FUNC, face, f, ref, mask) }
  stencilMask(m: number) { this._put(Op.STENCIL_MASK, G.FRONT_AND_BACK, m) }
  stencilMaskSeparate(face: number, m: number) { this._put(Op.STENCIL_MASK, face, m) }
  stencilOp(a: number, b: number, c: number) { this._put(Op.STENCIL_OP, G.FRONT_AND_BACK, a, b, c) }
  stencilOpSeparate(face: number, a: number, b: number, c: number) { this._put(Op.STENCIL_OP, face, a, b, c) }
  flush() { this._put(Op.FLUSH) }
  finish() { this._put(Op.FINISH); this._send() }

  // Buffers
  createBuffer() { return this._new(WebGLBuffer, Kind.BUFFER) }
  deleteBuffer(b: WebGLBuffer | null) {
    if (!this._del(b, Kind.BUFFER)) return
    for (const [k, v] of this._buffers) if (v === b) this._buffers.set(k, null)
    for (const [k, v] of this._indexed) if (v === b) this._indexed.set(k, null)
    if (this._elements === b) this._elements = null
    if (this._vao?._elements === b) this._vao!._elements = null
  }
  isBuffer(b: any) { return b instanceof WebGLBuffer && b._gl === this && !b._deleted && !!b._target }
  bindBuffer(target: number, b: WebGLBuffer | null) {
    const id = this._of(b)
    if (id < 0) return
    if (b) b._target ||= target
    if (target === G.ELEMENT_ARRAY_BUFFER) { if (this._vao) this._vao._elements = b; else this._elements = b } else this._buffers.set(target, b)
    this._put(Op.BIND_BUFFER, target, id)
  }
  bindBufferBase(target: number, i: number, b: WebGLBuffer | null) {
    const id = this._of(b)
    if (id < 0) return
    if (b) b._target ||= target
    this._buffers.set(target, b); this._indexed.set(target + ':' + i, b)
    this._put(Op.BIND_BASE, target, i, id)
  }
  bindBufferRange(target: number, i: number, b: WebGLBuffer | null, offset: number, size: number) {
    const id = this._of(b)
    if (id < 0) return
    if (b) b._target ||= target
    this._buffers.set(target, b); this._indexed.set(target + ':' + i, b)
    this._put(Op.BIND_RANGE, target, i, id, offset, size)
  }
  bufferData(target: number, data: number | ArrayBuffer | ArrayBufferView | null, usage: number, from = 0, length = 0) { this._call(Call.BUFFER_DATA, target, typeof data === 'object' ? part(data ?? new Uint8Array(0), from, length) : data, usage) }
  bufferSubData(target: number, at: number, data: ArrayBuffer | ArrayBufferView, from = 0, length = 0) { this._call(Call.BUFFER_SUB, target, at, part(data, from, length)) }
  copyBufferSubData(from: number, to: number, a: number, b: number, size: number) { this._put(Op.COPY_BUFFER, from, to, a, b, size) }
  getBufferSubData(target: number, at: number, into: ArrayBufferView, from = 0, length = 0) { this._call(Call.READ_BUFFER_DATA, target, at, part(into, from, length)) }
  getBufferParameter(target: number, p: number) { return null }

  // Shaders
  createShader(type: number) { const s = this._new(WebGLShader, Kind.SHADER, type); s._type = type; return s }
  deleteShader(s: WebGLShader | null) { this._del(s, Kind.SHADER) }
  isShader(s: any) { return s instanceof WebGLShader && s._gl === this && !s._deleted }
  shaderSource(s: WebGLShader, source: string) { s._source = String(source) }
  getShaderSource(s: WebGLShader) { return s._source }
  compileShader(s: WebGLShader) {
    const t = translate(s._source, s._type === G.VERTEX_SHADER, this._version === 2)
    s._names = t.names; s._translated = t.code
    this._call(Call.SHADER_SOURCE, s._id, t.code)
    this._put(Op.COMPILE, s._id)
  }
  getShaderParameter(s: WebGLShader, p: number): any {
    if (p === G.SHADER_TYPE) return s._type
    if (p === G.DELETE_STATUS) return s._deleted
    return !!this._call(Call.SHADER_PARAM, s._id, p)
  }
  getShaderInfoLog(s: WebGLShader): string { return this._call(Call.SHADER_LOG, s._id) }
  getShaderPrecisionFormat(_: number, type: number) { return type >= G.LOW_INT ? new WebGLShaderPrecisionFormat(31, 30, 0) : new WebGLShaderPrecisionFormat(127, 127, 23) }
  createProgram() { return this._new(WebGLProgram, Kind.PROGRAM) }
  deleteProgram(p: WebGLProgram | null) { this._del(p, Kind.PROGRAM) }
  isProgram(p: any) { return p instanceof WebGLProgram && p._gl === this && !p._deleted }
  attachShader(p: WebGLProgram, s: WebGLShader) { if (this._of(p) > 0 && this._of(s) > 0) { p._shaders.push(s); this._put(Op.ATTACH, p._id, s._id) } }
  detachShader(p: WebGLProgram, s: WebGLShader) { p._shaders = p._shaders.filter(x => x !== s); this._put(Op.DETACH, p._id, s._id) }
  getAttachedShaders(p: WebGLProgram) { return [...p._shaders] }
  _names(p: WebGLProgram) { for (const s of p._shaders) for (const [k, v] of s._names) p._names.set(k, v) }
  linkProgram(p: WebGLProgram) { p._uniforms = null; this._names(p); this._put(Op.LINK, p._id) }
  validateProgram(p: WebGLProgram) { this._put(Op.VALIDATE, p._id) }
  useProgram(p: WebGLProgram | null) { const id = this._of(p); if (id >= 0) { this._program = p; this._put(Op.USE, id) } }
  getProgramParameter(p: WebGLProgram, q: number): any {
    if (q === G.DELETE_STATUS) return p._deleted
    if (q === G.ATTACHED_SHADERS) return p._shaders.length
    const v = this._call(Call.PROGRAM_PARAM, p._id, q)
    return q === G.LINK_STATUS || q === G.VALIDATE_STATUS ? !!v : v
  }
  getProgramInfoLog(p: WebGLProgram): string { return this._call(Call.PROGRAM_LOG, p._id) }
  /** A name as the shader's author wrote it, and back. Members and indexes stay as they are. */
  _to(p: WebGLProgram, name: string) { return name.replace(/[A-Za-z_]\w*/g, w => p._names.get(w) ?? w) }
  _from(p: WebGLProgram, name: string) { return name.replace(/[A-Za-z_]\w*_es\b/g, w => p._names.get(w.slice(0, -3)) === w ? w.slice(0, -3) : w) }
  _info(op: number, p: WebGLProgram, i: number) {
    const v = this._call(op, p._id, i)
    if (!v) return null
    v[0] = this._from(p, v[0])
    return new WebGLActiveInfo(v)
  }
  getActiveAttrib(p: WebGLProgram, i: number) { return this._info(Call.ACTIVE_ATTRIB, p, i) }
  getActiveUniform(p: WebGLProgram, i: number) { return this._info(Call.ACTIVE_UNIFORM, p, i) }
  getTransformFeedbackVarying(p: WebGLProgram, i: number) { return this._info(Call.VARYING, p, i) }
  getAttribLocation(p: WebGLProgram, name: string): number { return this._call(Call.ATTRIB_AT, p._id, this._to(p, name)) }
  bindAttribLocation(p: WebGLProgram, i: number, name: string) { this._names(p); this._call(Call.BIND_ATTRIB, p._id, i, this._to(p, name)) }
  getFragDataLocation(p: WebGLProgram, name: string): number { return this._call(Call.FRAG_DATA, p._id, this._to(p, name)) }
  getUniformLocation(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    if (!p._uniforms) {
      p._uniforms = new Map()
      for (let i = 0, n = this.getProgramParameter(p, G.ACTIVE_UNIFORMS); i < n; i++) { const u = this.getActiveUniform(p, i); if (u) p._uniforms.set(u.name.replace(/\[0\]$/, ''), u) }
    }
    const at = this._call(Call.UNIFORM_AT, p._id, this._to(p, String(name)))
    return at < 0 ? null : new WebGLUniformLocation(p, at, p._uniforms.get(String(name).replace(/\[\d+\]$/, ''))?.type ?? 0)
  }
  getUniform(p: WebGLProgram, l: WebGLUniformLocation): any {
    const t = l._type, matrix: Record<number, number> = { [G.FLOAT_MAT2]: 4, [G.FLOAT_MAT3]: 9, [G.FLOAT_MAT4]: 16, [G.FLOAT_MAT2x3]: 6, [G.FLOAT_MAT3x2]: 6, [G.FLOAT_MAT2x4]: 8, [G.FLOAT_MAT4x2]: 8, [G.FLOAT_MAT3x4]: 12, [G.FLOAT_MAT4x3]: 12 }
    const vec = (base: number) => t >= base && t < base + 3 ? t - base + 2 : 0
    const n = matrix[t] || vec(G.FLOAT_VEC2) || vec(G.INT_VEC2) || vec(G.BOOL_VEC2) || vec(G.UNSIGNED_INT_VEC2) || 1
    const kind = t === G.FLOAT || vec(G.FLOAT_VEC2) || matrix[t] ? 0 : t === G.UNSIGNED_INT || vec(G.UNSIGNED_INT_VEC2) ? 2 : 1
    const v = this._call(Call.GET_UNIFORM, p._id, l._at, n, kind)
    if (t === G.BOOL) return !!v[0]
    if (vec(G.BOOL_VEC2)) return v.map(Boolean)
    return n === 1 ? v[0] : new (kind === 0 ? Float32Array : kind === 1 ? Int32Array : Uint32Array)(v)
  }
  _uniform(op: number, per: number, l: WebGLUniformLocation | null, v: ArrayLike<number>, from = 0, length = 0) {
    if (!l) return
    if (l._program !== this._program) return this._error(G.INVALID_OPERATION)
    const n = length || v.length - from
    if (n % per || !n) return this._error(G.INVALID_VALUE)
    if (n + 4 > SIZE) return this._error(G.INVALID_VALUE)
    this._room(n + 4)
    const i = this._i
    i[this._n++] = op; i[this._n++] = per; i[this._n++] = l._at; i[this._n++] = n
    const to = op === Op.UNIFORM_F ? this._f : i
    for (let k = 0; k < n; k++) to[this._n++] = v[from + k]
  }
  _matrix(c: number, r: number, l: WebGLUniformLocation | null, transpose: boolean, v: ArrayLike<number>, from = 0, length = 0) {
    if (!l) return
    if (l._program !== this._program) return this._error(G.INVALID_OPERATION)
    const n = length || v.length - from
    if (n % (c * r) || !n || n + 6 > SIZE || (transpose && this._version === 1)) return this._error(G.INVALID_VALUE)
    this._room(n + 6)
    const i = this._i
    i[this._n++] = Op.UNIFORM_M; i[this._n++] = c; i[this._n++] = r; i[this._n++] = l._at; i[this._n++] = +!!transpose; i[this._n++] = n
    for (let k = 0; k < n; k++) this._f[this._n++] = v[from + k]
  }

  // Vertices
  enableVertexAttribArray(i: number) { this._put(Op.ATTRIB_ARRAY, i, 1) }
  disableVertexAttribArray(i: number) { this._put(Op.ATTRIB_ARRAY, i, 0) }
  _attrib(i: number) { this._attribBuffers.set((this._vao?._id ?? 0) + ':' + i, this._buffers.get(G.ARRAY_BUFFER) ?? null) }
  vertexAttribPointer(i: number, size: number, type: number, norm: boolean, stride: number, offset: number) { this._attrib(i); this._put(Op.ATTRIB_POINTER, i, size, type, +!!norm, stride, offset) }
  vertexAttribIPointer(i: number, size: number, type: number, stride: number, offset: number) { this._attrib(i); this._put(Op.ATTRIB_I_POINTER, i, size, type, stride, offset) }
  vertexAttribDivisor(i: number, d: number) { this._put(Op.DIVISOR, i, d) }
  vertexAttribI4i(i: number, a: number, b: number, c: number, d: number) { this._put(Op.ATTRIB_I, i, a, b, c, d) }
  vertexAttribI4ui(i: number, a: number, b: number, c: number, d: number) { this._put(Op.ATTRIB_U, i, a, b, c, d) }
  vertexAttribI4iv(i: number, v: ArrayLike<number>) { this.vertexAttribI4i(i, v[0], v[1], v[2], v[3]) }
  vertexAttribI4uiv(i: number, v: ArrayLike<number>) { this.vertexAttribI4ui(i, v[0], v[1], v[2], v[3]) }
  getVertexAttribOffset(i: number, p: number): number { return this._call(Call.GET_ATTRIB, i, p) }
  getVertexAttrib(i: number, p: number): any {
    if (p === G.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING) return this._attribBuffers.get((this._vao?._id ?? 0) + ':' + i) ?? null
    const v = this._call(Call.GET_ATTRIB, i, p)
    if (p === G.CURRENT_VERTEX_ATTRIB) return new Float32Array(v)
    return p === G.VERTEX_ATTRIB_ARRAY_ENABLED || p === G.VERTEX_ATTRIB_ARRAY_NORMALIZED || p === G.VERTEX_ATTRIB_ARRAY_INTEGER ? !!v[0] : v[0]
  }
  createVertexArray() { return this._new(WebGLVertexArrayObject, Kind.VAO) }
  deleteVertexArray(v: WebGLVertexArrayObject | null) { if (v && v === this._vao) this.bindVertexArray(null); this._del(v, Kind.VAO) }
  isVertexArray(v: any) { return v instanceof WebGLVertexArrayObject && v._gl === this && !v._deleted && v._used }
  bindVertexArray(v: WebGLVertexArrayObject | null) { const id = this._of(v); if (id < 0) return; if (v) v._used = true; this._vao = v; this._put(Op.BIND_VAO, id) }
  drawArrays(mode: number, first: number, count: number) { this._put(Op.DRAW_ARRAYS, mode, first, count, -1) }
  drawArraysInstanced(mode: number, first: number, count: number, instances: number) { this._put(Op.DRAW_ARRAYS, mode, first, count, instances) }
  /** Without a buffer GL would take the offset for an address. */
  _indexes() { if (this._vao ? this._vao._elements : this._elements) return true; this._error(G.INVALID_OPERATION); return false }
  drawElements(mode: number, count: number, type: number, offset: number) { if (this._indexes()) this._put(Op.DRAW_ELEMENTS, mode, count, type, offset, -1) }
  drawElementsInstanced(mode: number, count: number, type: number, offset: number, instances: number) { if (this._indexes()) this._put(Op.DRAW_ELEMENTS, mode, count, type, offset, instances) }
  drawRangeElements(mode: number, _a: number, _b: number, count: number, type: number, offset: number) { this.drawElements(mode, count, type, offset) }

  // Textures
  createTexture() { return this._new(WebGLTexture, Kind.TEXTURE) }
  deleteTexture(t: WebGLTexture | null) { if (this._del(t, Kind.TEXTURE)) for (const [k, v] of this._textures) if (v === t) this._textures.set(k, null) }
  isTexture(t: any) { return t instanceof WebGLTexture && t._gl === this && !t._deleted && !!t._target }
  bindTexture(target: number, t: WebGLTexture | null) {
    const id = this._of(t)
    if (id < 0) return
    if (t) { if (t._target && t._target !== target) return this._error(G.INVALID_OPERATION); t._target = target }
    this._textures.set(this._unit * 0x10000 + target, t)
    this._put(Op.BIND_TEXTURE, target, id)
  }
  texParameteri(target: number, p: number, v: number) { this._put(Op.TEX_PARAM_I, target, p, v) }
  texParameterf(target: number, p: number, v: number) { this._put(Op.TEX_PARAM_F, target, p, float(v)) }
  getTexParameter(target: number, p: number): any { return p === G.TEXTURE_IMMUTABLE_FORMAT ? !!this._textures.get(this._unit * 0x10000 + target)?._immutable : this._call(Call.TEX_PARAM, target, p) }
  generateMipmap(target: number) { this._put(Op.MIPMAP, target) }
  /** For calls that answer whether the memory they were given is large enough. */
  _fits(op: number, ...a: any[]): void { if (!this._call(op, ...a)) this._error(G.INVALID_OPERATION) }
  /** Uploads from an array, null, a buffer offset, or something drawn. */
  _image(dims: 2 | 3, sub: boolean, target: number, level: number, internal: number, x: number, y: number, z: number, w: number, h: number, d: number, format: number, type: number, data: any, from = 0) {
    if (typeof data === 'number') return this._fits(Call.TEX_FROM_BUFFER, dims, +sub, target, level, internal, x, y, z, w, h, d, format, type, data)
    if (data === null || data === undefined || ArrayBuffer.isView(data)) return this._fits(Call.TEX_IMAGE, dims, +sub, target, level, internal, x, y, z, w, h, d, format, type, data ? part(data, from, 0) : null)
    if (data.data && ArrayBuffer.isView(data.data) || data instanceof ImageData) {
      // Its bytes are RGBA whatever the texture takes, so GL converts.
      const direct = format === G.RGBA && type === G.UNSIGNED_BYTE
      if (direct) return this._fits(Call.TEX_IMAGE, dims, +sub, target, level, internal, x, y, z, data.width, data.height, 1, format, type, data.data)
      const c = new (globalThis as any).OffscreenCanvas(data.width, data.height)
      c.getContext('2d').putImageData(data, 0, 0)
      data = c
    }
    const s = sourceOf(data)
    if (!s) return
    flush2d()
    if (data._host?.kind !== '2d') flushAll()
    if (dims === 3 && !sub) this._call(Call.TEX_IMAGE, 3, 0, target, level, internal, 0, 0, 0, w, h, d, format, type, null)
    this._call(Call.TEX_SOURCE, +(sub || dims === 3), target, level, internal, x, y, s.handle, format, type, z, dims)
  }
  texImage2D(target: number, level: number, internal: number, ...a: any[]) {
    if (a.length <= 3) this._image(2, false, target, level, internal, 0, 0, 0, 0, 0, 1, a[0], a[1], a[2])
    else this._image(2, false, target, level, internal, 0, 0, 0, a[0], a[1], 1, a[3], a[4], a[5], a[6])
  }
  texSubImage2D(target: number, level: number, x: number, y: number, ...a: any[]) {
    if (a.length <= 3) this._image(2, true, target, level, 0, x, y, 0, 0, 0, 1, a[0], a[1], a[2])
    else this._image(2, true, target, level, 0, x, y, 0, a[0], a[1], 1, a[2], a[3], a[4], a[5])
  }
  texImage3D(target: number, level: number, internal: number, w: number, h: number, d: number, _border: number, format: number, type: number, data: any, from?: number) { this._image(3, false, target, level, internal, 0, 0, 0, w, h, d, format, type, data, from) }
  texSubImage3D(target: number, level: number, x: number, y: number, z: number, w: number, h: number, d: number, format: number, type: number, data: any, from?: number) { this._image(3, true, target, level, 0, x, y, z, w, h, d, format, type, data, from) }
  _immutable(target: number) { const t = this._textures.get(this._unit * 0x10000 + target); if (t) t._immutable = true }
  texStorage2D(target: number, levels: number, format: number, w: number, h: number) { this._immutable(target); this._put(Op.TEX_STORAGE2, target, levels, format, w, h) }
  texStorage3D(target: number, levels: number, format: number, w: number, h: number, d: number) { this._immutable(target); this._put(Op.TEX_STORAGE3, target, levels, format, w, h, d) }
  compressedTexImage2D(target: number, level: number, format: number, w: number, h: number, _b: number, data: ArrayBufferView, from = 0, length = 0) { this._call(Call.COMPRESSED, 2, 0, target, level, format, 0, 0, 0, w, h, 1, part(data, from, length)) }
  compressedTexSubImage2D(target: number, level: number, x: number, y: number, w: number, h: number, format: number, data: ArrayBufferView, from = 0, length = 0) { this._call(Call.COMPRESSED, 2, 1, target, level, format, x, y, 0, w, h, 1, part(data, from, length)) }
  compressedTexImage3D(target: number, level: number, format: number, w: number, h: number, d: number, _b: number, data: ArrayBufferView, from = 0, length = 0) { this._call(Call.COMPRESSED, 3, 0, target, level, format, 0, 0, 0, w, h, d, part(data, from, length)) }
  compressedTexSubImage3D(target: number, level: number, x: number, y: number, z: number, w: number, h: number, d: number, format: number, data: ArrayBufferView, from = 0, length = 0) { this._call(Call.COMPRESSED, 3, 1, target, level, format, x, y, z, w, h, d, part(data, from, length)) }
  copyTexImage2D(target: number, level: number, format: number, x: number, y: number, w: number, h: number, _b: number) { this._put(Op.COPY_TEX, target, level, format, x, y, w, h) }
  copyTexSubImage2D(target: number, level: number, dx: number, dy: number, x: number, y: number, w: number, h: number) { this._put(Op.COPY_SUB, target, level, dx, dy, x, y, w, h) }
  copyTexSubImage3D(target: number, level: number, dx: number, dy: number, dz: number, x: number, y: number, w: number, h: number) { this._put(Op.COPY_SUB3, target, level, dx, dy, dz, x, y, w, h) }
  createSampler() { return this._new(WebGLSampler, Kind.SAMPLER) }
  deleteSampler(s: WebGLSampler | null) { if (this._del(s, Kind.SAMPLER)) for (const [k, v] of this._samplers) if (v === s) this._samplers.set(k, null) }
  isSampler(s: any) { return s instanceof WebGLSampler && s._gl === this && !s._deleted }
  bindSampler(unit: number, s: WebGLSampler | null) { const id = this._of(s); if (id >= 0) { this._samplers.set(unit, s); this._put(Op.BIND_SAMPLER, unit, id) } }
  samplerParameteri(s: WebGLSampler, p: number, v: number) { this._put(Op.SAMPLER_I, s._id, p, v) }
  samplerParameterf(s: WebGLSampler, p: number, v: number) { this._put(Op.SAMPLER_F, s._id, p, float(v)) }
  getSamplerParameter(s: WebGLSampler, p: number): number { return this._call(Call.SAMPLER_PARAM, s._id, p) }

  // Framebuffers
  createFramebuffer() { return this._new(WebGLFramebuffer, Kind.FRAMEBUFFER) }
  deleteFramebuffer(f: WebGLFramebuffer | null) { if (this._del(f, Kind.FRAMEBUFFER)) { if (this._draw === f) this._draw = null; if (this._read === f) this._read = null } }
  isFramebuffer(f: any) { return f instanceof WebGLFramebuffer && f._gl === this && !f._deleted && f._used }
  bindFramebuffer(target: number, f: WebGLFramebuffer | null) {
    const id = this._of(f)
    if (id < 0) return
    if (f) f._used = true
    if (target !== G.READ_FRAMEBUFFER) this._draw = f
    if (target !== G.DRAW_FRAMEBUFFER) this._read = f
    this._put(Op.BIND_FB, target, id)
  }
  _attach(target: number, at: number, o: any) { const f = target === G.READ_FRAMEBUFFER ? this._read : this._draw; if (o) f?._at.set(at, o); else f?._at.delete(at); if (!f) this._error(G.INVALID_OPERATION); return !!f }
  framebufferTexture2D(target: number, at: number, face: number, t: WebGLTexture | null, level: number) { if (this._attach(target, at, t)) this._put(Op.FB_TEXTURE, target, at, face, this._of(t), level) }
  framebufferTextureLayer(target: number, at: number, t: WebGLTexture | null, level: number, layer: number) { if (this._attach(target, at, t)) this._put(Op.FB_LAYER, target, at, this._of(t), level, layer) }
  framebufferRenderbuffer(target: number, at: number, _: number, r: WebGLRenderbuffer | null) { if (this._attach(target, at, r)) this._put(Op.FB_RB, target, at, this._of(r)) }
  checkFramebufferStatus(target: number): number { return this._call(Call.CHECK_FB, target) }
  getFramebufferAttachmentParameter(target: number, at: number, p: number): any {
    const f = target === G.READ_FRAMEBUFFER ? this._read : this._draw
    if (p === G.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME) return f?._at.get(at) ?? null
    if (!f) {
      const sizes: Record<number, number> = { [G.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE]: G.FRAMEBUFFER_DEFAULT, [G.FRAMEBUFFER_ATTACHMENT_RED_SIZE]: 8, [G.FRAMEBUFFER_ATTACHMENT_GREEN_SIZE]: 8, [G.FRAMEBUFFER_ATTACHMENT_BLUE_SIZE]: 8,
        [G.FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE]: this._attrs.alpha ? 8 : 0, [G.FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING]: G.LINEAR, [G.FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE]: G.UNSIGNED_NORMALIZED }
      return sizes[p] ?? 0
    }
    return this._call(Call.FB_PARAM, target, at, p)
  }
  createRenderbuffer() { return this._new(WebGLRenderbuffer, Kind.RENDERBUFFER) }
  deleteRenderbuffer(r: WebGLRenderbuffer | null) { if (this._del(r, Kind.RENDERBUFFER) && this._rb === r) this._rb = null }
  isRenderbuffer(r: any) { return r instanceof WebGLRenderbuffer && r._gl === this && !r._deleted && r._used }
  bindRenderbuffer(_: number, r: WebGLRenderbuffer | null) { const id = this._of(r); if (id < 0) return; if (r) r._used = true; this._rb = r; this._put(Op.BIND_RB, id) }
  renderbufferStorage(_: number, format: number, w: number, h: number) { this._put(Op.RB_STORAGE, 0, format, w, h) }
  renderbufferStorageMultisample(_: number, samples: number, format: number, w: number, h: number) { this._put(Op.RB_STORAGE, samples, format, w, h) }
  getRenderbufferParameter(_: number, p: number): number { return this._call(Call.RB_PARAM, p) }
  getInternalformatParameter(target: number, format: number, p: number): any { return p === G.SAMPLES ? new Int32Array(this._call(Call.FORMAT_SAMPLES, target, format)) : null }
  readPixels(x: number, y: number, w: number, h: number, format: number, type: number, into: ArrayBufferView | number | null, from = 0) {
    if (typeof into === 'number') return this._fits(Call.READ_TO_BUFFER, x, y, w, h, format, type, into)
    if (!into || !this._call(Call.READ_PIXELS, x, y, w, h, format, type, part(into, from, 0))) this._error(into ? G.INVALID_OPERATION : G.INVALID_VALUE)
  }
  blitFramebuffer(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, mask: number, filter: number) { this._put(Op.BLIT, a, b, c, d, e, f, g, h, mask, filter) }
  readBuffer(b: number) { this._put(Op.READ_BUFFER, b) }
  drawBuffers(b: number[]) { this._put(Op.DRAW_BUFFERS, b.length, ...b) }
  invalidateFramebuffer() {} // only a hint
  invalidateSubFramebuffer() {}
  clearBufferfv(b: number, i: number, v: ArrayLike<number>, from = 0) { this._put(Op.CLEAR_BUFFER_F, b, i, ...four(v, from).map(float)) }
  clearBufferiv(b: number, i: number, v: ArrayLike<number>, from = 0) { this._put(Op.CLEAR_BUFFER_I, b, i, ...four(v, from)) }
  clearBufferuiv(b: number, i: number, v: ArrayLike<number>, from = 0) { this._put(Op.CLEAR_BUFFER_U, b, i, ...four(v, from)) }
  clearBufferfi(b: number, i: number, depth: number, stencil: number) { this._put(Op.CLEAR_BUFFER_FI, b, i, float(depth), stencil) }

  // Queries, fences, uniform blocks, transform feedback
  createQuery() { return this._new(WebGLQuery, Kind.QUERY) }
  deleteQuery(q: WebGLQuery | null) { this._del(q, Kind.QUERY) }
  isQuery(q: any) { return q instanceof WebGLQuery && q._gl === this && !q._deleted && !!q._target }
  beginQuery(target: number, q: WebGLQuery) { q._target = target; this._queries.set(target, q); this._put(Op.BEGIN_QUERY, target, q._id) }
  endQuery(target: number) { this._queries.set(target, null); this._put(Op.END_QUERY, target) }
  getQuery(target: number, _: number) { return this._queries.get(target) ?? null }
  getQueryParameter(q: WebGLQuery, p: number): any { const v = this._call(Call.QUERY_PARAM, q._id, p); return p === G.QUERY_RESULT_AVAILABLE ? !!v : v }
  fenceSync(_c: number, _f: number) { const s = new WebGLSync(this, ++this._ids); this._put(Op.FENCE, s._id); return s }
  deleteSync(s: WebGLSync | null) { this._del(s, Kind.SYNC) }
  isSync(s: any) { return s instanceof WebGLSync && s._gl === this && !s._deleted }
  clientWaitSync(s: WebGLSync, flags: number, ns: number): number { return this._call(Call.WAIT, s._id, flags, Math.max(0, ns)) }
  waitSync() {}
  getSyncParameter(s: WebGLSync, p: number): any {
    if (p === G.SYNC_STATUS) { const r = this.clientWaitSync(s, 0, 0); return r === G.ALREADY_SIGNALED || r === G.CONDITION_SATISFIED ? G.SIGNALED : G.UNSIGNALED }
    return p === G.OBJECT_TYPE ? G.SYNC_FENCE : p === G.SYNC_CONDITION ? G.SYNC_GPU_COMMANDS_COMPLETE : 0
  }
  getUniformIndices(p: WebGLProgram, names: string[]): number[] { return names.map(n => this._call(Call.UNIFORM_INDEX, p._id, this._to(p, n))) }
  getActiveUniforms(p: WebGLProgram, at: number[], q: number): any[] { return at.map(i => { const v = this._call(Call.UNIFORM_PARAM, p._id, i, q); return q === G.UNIFORM_IS_ROW_MAJOR ? !!v : v }) }
  getUniformBlockIndex(p: WebGLProgram, name: string): number { return this._call(Call.BLOCK_INDEX, p._id, this._to(p, name)) }
  getActiveUniformBlockParameter(p: WebGLProgram, i: number, q: number): any {
    const v = this._call(Call.BLOCK_PARAM, p._id, i, q)
    return q === G.UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES ? new Uint32Array(v) : q === G.UNIFORM_BLOCK_REFERENCED_BY_VERTEX_SHADER || q === G.UNIFORM_BLOCK_REFERENCED_BY_FRAGMENT_SHADER ? !!v : v
  }
  getActiveUniformBlockName(p: WebGLProgram, i: number): string { return this._from(p, this._call(Call.BLOCK_NAME, p._id, i)) }
  uniformBlockBinding(p: WebGLProgram, i: number, binding: number) { this._put(Op.BLOCK_BINDING, p._id, i, binding) }
  createTransformFeedback() { return this._new(WebGLTransformFeedback, Kind.FEEDBACK) }
  deleteTransformFeedback(t: WebGLTransformFeedback | null) { this._del(t, Kind.FEEDBACK) }
  isTransformFeedback(t: any) { return t instanceof WebGLTransformFeedback && t._gl === this && !t._deleted }
  bindTransformFeedback(_: number, t: WebGLTransformFeedback | null) { const id = this._of(t); if (id >= 0) { this._tf = t; this._put(Op.BIND_TF, id) } }
  beginTransformFeedback(mode: number) { this._put(Op.BEGIN_TF, mode) }
  endTransformFeedback() { this._put(Op.END_TF) }
  pauseTransformFeedback() { this._put(Op.PAUSE_TF) }
  resumeTransformFeedback() { this._put(Op.RESUME_TF) }
  transformFeedbackVaryings(p: WebGLProgram, names: string[], mode: number) { this._names(p); this._call(Call.VARYINGS, p._id, names.map(n => this._to(p, n)), mode, names.length) }
}
interface Context { [name: string]: any }
export class WebGL2RenderingContext extends Context {}

const four = (v: ArrayLike<number>, from: number) => [v[from] ?? 0, v[from + 1] ?? 0, v[from + 2] ?? 0, v[from + 3] ?? 0]
/** Part of a view, counted in its elements. The view shares the memory. */
function part(d: ArrayBuffer | ArrayBufferView, from: number, length: number): any {
  if (!from && !length) return d
  if (d instanceof ArrayBuffer) return new Uint8Array(d, from, length || undefined)
  if (d instanceof DataView) return new Uint8Array(d.buffer, d.byteOffset + from, length || d.byteLength - from)
  return (d as Uint8Array).subarray(from, length ? from + length : undefined)
}

// uniform1f to uniform4uiv, vertexAttrib1f to 4fv, uniformMatrix2fv to 4x3fv
const P = Context.prototype as any
for (let n = 1; n <= 4; n++) {
  for (const [name, op] of [['f', Op.UNIFORM_F], ['i', Op.UNIFORM_I], ['ui', Op.UNIFORM_U]] as const) {
    P[`uniform${n}${name}`] = function (l: any, ...v: number[]) { v.length = n; this._uniform(op, n, l, v) }
    P[`uniform${n}${name}v`] = function (l: any, v: any, from?: number, length?: number) { this._uniform(op, n, l, v, from, length) }
  }
  P[`vertexAttrib${n}f`] = function (i: number, ...v: number[]) { this._put(Op.ATTRIB_F, i, float(v[0]), float(n > 1 ? v[1] : 0), float(n > 2 ? v[2] : 0), float(n > 3 ? v[3] : 1)) }
  P[`vertexAttrib${n}fv`] = function (i: number, v: ArrayLike<number>) { P[`vertexAttrib${n}f`].call(this, i, ...Array.from(v).slice(0, n)) }
}
for (let c = 2; c <= 4; c++) for (let r = 2; r <= 4; r++)
  P[`uniformMatrix${c === r ? c : `${c}x${r}`}fv`] = function (l: any, t: boolean, v: any, from?: number, length?: number) { this._matrix(c, r, l, t, v, from, length) }

/** WebGL 1 has fewer methods, and pages look for them to tell the versions apart. */
export class WebGLRenderingContext extends Context {}
const later = /^(?:.*(?:Instanced|3D|Sampler|Query|Sync|TransformFeedback|VertexArray|IndexedParameter|UniformBlock|Uniforms|UniformIndices).*|.*\dui.*|.*\dx\dfv|vertexAttribI.*|vertexAttribDivisor|drawRangeElements|(?:draw|read)Buffers?|clearBuffer.*|blitFramebuffer|invalidate.*|bindBuffer(?:Base|Range)|(?:copy|get)BufferSubData|texStorage.*|framebufferTextureLayer|renderbufferStorageMultisample|getInternalformatParameter|getFragDataLocation)$/
const hidden = WebGLRenderingContext.prototype as any
for (const name of Object.getOwnPropertyNames(P)) if (later.test(name) && name[0] !== '_') Object.defineProperty(hidden, name, { value: undefined, configurable: true })
hidden._bind = function (name: string) { return (...a: any[]) => P[name].apply(this, a) }

for (const [C, list] of [[WebGL2RenderingContext, gl2], [WebGLRenderingContext, gl1]] as const)
  for (const [name, value] of Object.entries(list)) for (const o of [C, C.prototype]) Object.defineProperty(o, name, { value, enumerable: true })

const start = (version: 1 | 2, C: typeof Context) => (canvas: any, id: number, attrs: any, host: CanvasHost) => {
  const a: any = { ...attributes }
  for (const k in a) if (attrs?.[k] !== undefined) a[k] = attrs[k]
  const flags = +!!a.alpha | +!!a.depth << 1 | +!!a.stencil << 2 | +!!a.antialias << 3 | +!!a.premultipliedAlpha << 4 | +!!a.preserveDrawingBuffer << 5
  return gfx.glStart(id, version, flags) ? new C(canvas, id, version, a, host) : null
}
/** Adds getContext('webgl') and ('webgl2') and the classes. */
export function installWebGL(g: any): void {
  kinds.webgl = start(1, WebGLRenderingContext)
  kinds.webgl2 = start(2, WebGL2RenderingContext)
  const all = { WebGL2RenderingContext, WebGLRenderingContext, WebGLBuffer, WebGLTexture, WebGLFramebuffer, WebGLRenderbuffer, WebGLShader, WebGLProgram, WebGLVertexArrayObject,
    WebGLQuery, WebGLSampler, WebGLTransformFeedback, WebGLSync, WebGLUniformLocation, WebGLActiveInfo, WebGLShaderPrecisionFormat }
  for (const [name, value] of Object.entries(all)) Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: false })
}
