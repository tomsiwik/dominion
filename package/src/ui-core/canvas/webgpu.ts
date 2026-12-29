/** WebGPU on Metal. Its own entry, '@dominion/canvas/webgpu', so that an app that doesn't import it doesn't carry it. */
import { Call, Op } from './gpuops.ts'
import { kinds, type CanvasHost } from './host.ts'
import { ImageData, sourceOf } from './image.ts'
import { flushAll, gfx } from './native.ts'
import { entries, parse, translate, vertexBuffers, WGSLError, type Binding, type Entry, type Module, type VertexBuffer } from './wgsl.ts'

let ids = 0
const gone = new FinalizationRegistry<number>(id => gfx.gpu(Call.FREE, id))
const flags = (names: string, start = 1) => Object.freeze(Object.fromEntries(names.split(' ').map((n, i) => [n, start << i])))
export const GPUBufferUsage: any = flags('MAP_READ MAP_WRITE COPY_SRC COPY_DST INDEX VERTEX UNIFORM STORAGE INDIRECT QUERY_RESOLVE')
export const GPUTextureUsage: any = flags('COPY_SRC COPY_DST TEXTURE_BINDING STORAGE_BINDING RENDER_ATTACHMENT')
export const GPUShaderStage: any = flags('VERTEX FRAGMENT COMPUTE')
export const GPUMapMode: any = flags('READ WRITE')
export const GPUColorWrite: any = { ...flags('RED GREEN BLUE ALPHA'), ALL: 15 }

export class GPUError { message: string; constructor(message: string) { this.message = message } }
export class GPUValidationError extends GPUError {}
export class GPUOutOfMemoryError extends GPUError {}
export class GPUInternalError extends GPUError {}
export class GPUPipelineError extends Error { reason: string; constructor(message = '', o: { reason: string } = { reason: 'validation' }) { super(message); this.name = 'GPUPipelineError'; this.reason = o.reason } }
export class GPUUncapturedErrorEvent extends Event { error: GPUError; constructor(type: string, o: { error: GPUError }) { super(type, o as any); this.error = o.error } }

class Obj { label: string; constructor(d?: { label?: string }) { this.label = d?.label ?? '' } }
class Native extends Obj { _id = ++ids; _own() { gone.register(this, this._id, this) } _free() { gone.unregister(this); gfx.gpu(Call.FREE, this._id) } }

const size3 = (s: any): [number, number, number] => typeof s?.[Symbol.iterator] === 'function' ? (([w, h = 1, d = 1]) => [w, h, d])([...s] as any) as any : [s.width, s.height ?? 1, s.depthOrArrayLayers ?? 1]
const at3 = (o: any): [number, number, number] => !o ? [0, 0, 0] : typeof o[Symbol.iterator] === 'function' ? (([x = 0, y = 0, z = 0]) => [x, y, z])([...o] as any) as any : [o.x ?? 0, o.y ?? 0, o.z ?? 0]
const color4 = (c: any): [number, number, number, number] => !c ? [0, 0, 0, 0] : typeof c[Symbol.iterator] === 'function' ? [...c] as any : [c.r, c.g, c.b, c.a]
const aspects: Record<string, number> = { all: 0, 'depth-only': 1, 'stencil-only': 2 }
/** Whether these can go into the stream as they are. Native code repeats the checks of ranges, since a page could call it itself. */
const whole = (...v: number[]) => v.every(x => Number.isInteger(x) && x >= 0 && x <= 0xffffffff)
/** Bytes of a texel, or of a 4x4 block. */
const texel = (f: string, aspect = 0): number => {
  if (f.startsWith('bc')) return /^bc[14]/.test(f) ? 8 : 16
  if (f === 'stencil8' || aspect === 2) return 1
  if (f.startsWith('depth')) return f === 'depth16unorm' ? 2 : 4
  if (/^rgb/.test(f) && !f.startsWith('rgba') || f === 'rg11b10ufloat') return 4
  const m = /^(r|rg|rgba|bgra)(\d+)/.exec(f)!
  return { r: 1, rg: 2, rgba: 4, bgra: 4 }[m[1]]! * +m[2] / 8
}

const blockOf = (t: GPUTexture) => t.format.startsWith('bc') ? 4 : 1
/** Whether a copy lies inside of a level of the texture. Compressed levels end at a whole block. */
function inTexture(t: any, [x, y, z]: number[], [w, h, d]: number[]): boolean {
  const x4: GPUTexture = t.texture, mip = t.mipLevel ?? 0, b = blockOf(x4)
  if (!whole(x, y, z, w, h, d, mip) || mip >= x4.mipLevelCount || x % b || y % b) return false
  const size = (n: number) => Math.ceil(Math.max(1, n >> mip) / b) * b, W = size(x4.width), H = x4.dimension === '1d' ? 1 : size(x4.height), D = x4.dimension === '3d' ? Math.max(1, x4.depthOrArrayLayers >> mip) : x4.depthOrArrayLayers
  return x + w <= W && y + h <= H && z + d <= D && (x + w === W || w % b === 0) && (y + h === H || h % b === 0)
}
/** Where the rows of a copy lie, and how many bytes from `offset` on it needs. Null when they overlap or aren't whole texels. */
function rowsOf(l: any, t: any, [w, h, d]: number[]): { offset: number; row: number; image: number; need: number; aspect: number; px: number } | null {
  const aspect = aspects[t.aspect ?? 'all'], b = blockOf(t.texture), px = texel(t.texture.format, aspect), across = Math.ceil(w / b) * px, rows = Math.ceil(h / b)
  const offset = l.offset ?? 0, row = l.bytesPerRow ?? across, image = row * (l.rowsPerImage ?? rows)
  if (!whole(offset, row, image) || row < across || row % px || image < row * rows) return null
  return { offset, row, image, need: w && h && d ? image * (d - 1) + row * (rows - 1) + across : 0, aspect, px }
}

class GPUSupportedLimits {}
const baseLimits = { maxTextureDimension1D: 8192, maxTextureDimension2D: 8192, maxTextureDimension3D: 2048, maxTextureArrayLayers: 256, maxBindGroups: 4, maxBindGroupsPlusVertexBuffers: 24, maxBindingsPerBindGroup: 1000,
  maxDynamicUniformBuffersPerPipelineLayout: 8, maxDynamicStorageBuffersPerPipelineLayout: 4, maxSampledTexturesPerShaderStage: 16, maxSamplersPerShaderStage: 16, maxStorageBuffersPerShaderStage: 8, maxStorageTexturesPerShaderStage: 4,
  maxUniformBuffersPerShaderStage: 12, maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728, minUniformBufferOffsetAlignment: 256, minStorageBufferOffsetAlignment: 256, maxVertexBuffers: 8, maxBufferSize: 268435456,
  maxVertexAttributes: 16, maxVertexBufferArrayStride: 2048, maxInterStageShaderVariables: 16, maxColorAttachments: 8, maxColorAttachmentBytesPerSample: 32, maxComputeWorkgroupStorageSize: 16384, maxComputeInvocationsPerWorkgroup: 256,
  maxComputeWorkgroupSizeX: 256, maxComputeWorkgroupSizeY: 256, maxComputeWorkgroupSizeZ: 64, maxComputeWorkgroupsPerDimension: 65535 }

export class GPUAdapterInfo { vendor = 'apple'; architecture = ''; device = ''; description = ''; subgroupMinSize = 4; subgroupMaxSize = 64; isFallbackAdapter = false }
export class GPUAdapter {
  features: Set<string>; limits: any; info = new GPUAdapterInfo(); isFallbackAdapter = false
  constructor(facts: number[]) {
    const [maxBuffer, bc, apple7, memory, threads, filter32] = facts
    this.features = new Set(['depth-clip-control', 'depth32float-stencil8', 'indirect-first-instance', 'rg11b10ufloat-renderable', 'bgra8unorm-storage', 'shader-f16', 'dual-source-blending', ...(apple7 ? ['subgroups', 'float32-blendable'] : []), ...(bc ? ['texture-compression-bc'] : []), ...(filter32 ? ['float32-filterable'] : [])])
    this.limits = Object.assign(new GPUSupportedLimits(), baseLimits, { maxTextureDimension1D: 16384, maxTextureDimension2D: 16384, maxTextureArrayLayers: 2048, maxBufferSize: Math.min(maxBuffer, 4294967292), maxStorageBufferBindingSize: Math.min(maxBuffer, 4294967292),
      maxStorageBuffersPerShaderStage: 10, maxComputeWorkgroupStorageSize: memory, maxComputeInvocationsPerWorkgroup: threads, maxComputeWorkgroupSizeX: threads, maxComputeWorkgroupSizeY: threads, maxComputeWorkgroupSizeZ: threads })
    this.info.description = gfx.gpu(Call.NAME)
  }
  async requestDevice(d: any = {}): Promise<GPUDevice> {
    for (const f of d?.requiredFeatures ?? []) if (!this.features.has(f)) throw new TypeError(`The adapter doesn't support the feature '${f}'.`)
    const limits = Object.assign(new GPUSupportedLimits(), baseLimits) as any
    for (const [k, v] of Object.entries(d?.requiredLimits ?? {}) as [string, number][]) {
      if (v === undefined) continue
      if (!(k in limits) || (k.startsWith('min') ? v < this.limits[k] : v > this.limits[k])) throw new DOMException(`The adapter doesn't support ${v} for the limit '${k}'.`, 'OperationError')
      limits[k] = k.startsWith('min') ? Math.min(v, limits[k]) : Math.max(v, limits[k])
    }
    return new GPUDevice(this, new Set(d?.requiredFeatures ?? []), limits, d)
  }
}

export class GPUBuffer extends Native {
  readonly size: number; readonly usage: number; mapState: 'unmapped' | 'pending' | 'mapped' = 'unmapped'; _ranges: { offset: number; bytes: ArrayBuffer }[] = []; #writes = false; _device: GPUDevice; _destroyed = false; #wait = 0
  constructor(device: GPUDevice, d: any) {
    super(d)
    this._device = device; this.size = d.size; this.usage = d.usage
    if (!gfx.gpu(Call.BUFFER, this._id, d.size, d.usage)) device._fail(new GPUOutOfMemoryError(`No memory for a buffer of ${d.size} bytes.`))
    this._own()
    if (d.mappedAtCreation) { this.mapState = 'mapped'; this.#writes = true }
  }
  async mapAsync(mode: number, _offset = 0, _size?: number): Promise<void> {
    if (this.mapState !== 'unmapped' || this._destroyed || !(this.usage & mode)) { this._device._invalid('The buffer can\'t be mapped now, or not in this mode.'); throw new DOMException('The buffer can\'t be mapped.', 'OperationError') }
    this.mapState = 'pending'
    const wait = ++this.#wait
    await this._device.queue.onSubmittedWorkDone()
    if (wait !== this.#wait) throw new DOMException('The buffer was unmapped before it was mapped.', 'AbortError')
    this.mapState = 'mapped'; this.#writes = !!(mode & GPUMapMode.WRITE)
  }
  getMappedRange(offset = 0, size = this.size - offset): ArrayBuffer {
    if (this.mapState !== 'mapped') throw new DOMException('The buffer isn\'t mapped.', 'OperationError')
    const a = gfx.gpu(Call.MAPPED, this._id, offset, size)
    if (!a) throw new DOMException('The range is outside of the buffer.', 'OperationError')
    this._ranges.push({ offset, bytes: a })
    return a
  }
  unmap() {
    this.#wait++
    this.mapState = 'unmapped'
    // Detaches the pages' view of the memory, where the engine allows it.
    for (const { offset, bytes } of this._ranges) {
      if (this.#writes) gfx.unmapped?.(this._id, offset, bytes)
      try { (bytes as any).transfer(0) } catch {}
    }
    this._ranges = []
  }
  destroy() { if (!this._destroyed) { this.unmap(); this._destroyed = true; this._free() } }
}

export class GPUTexture extends Native {
  readonly width: number; readonly height: number; readonly depthOrArrayLayers: number; readonly mipLevelCount: number; readonly sampleCount: number; readonly dimension: string; readonly format: string; readonly usage: number; _device: GPUDevice
  _whole: GPUTextureView | null = null
  constructor(device: GPUDevice, d: any, id?: number) {
    super(d)
    ;[this.width, this.height, this.depthOrArrayLayers] = size3(d.size)
    this.mipLevelCount = d.mipLevelCount ?? 1; this.sampleCount = d.sampleCount ?? 1; this.dimension = d.dimension ?? '2d'; this.format = d.format; this.usage = d.usage; this._device = device
    if (id !== undefined) this._id = id
    else if (!gfx.gpu(Call.TEXTURE, this._id, this.format, parseInt(this.dimension), this.width, this.height, this.depthOrArrayLayers, this.mipLevelCount, this.sampleCount, this.usage)) device._invalid(`No texture of format ${this.format} and size ${this.width}x${this.height} could be made.`)
    this._own()
  }
  createView(d: any = {}) { return new GPUTextureView(this, d ?? {}) }
  destroy() { this._free() }
}
export class GPUTextureView extends Native {
  _texture: GPUTexture; _format: string; _dim: string; _w: number; _h: number
  constructor(t: GPUTexture, d: any) {
    super(d)
    const volume = t.dimension === '3d', mip = d.baseMipLevel ?? 0, layer = d.baseArrayLayer ?? 0
    const dim = d.dimension ?? (t.dimension === '2d' && t.depthOrArrayLayers > 1 && d.arrayLayerCount !== 1 ? '2d-array' : t.dimension)
    const layers = d.arrayLayerCount ?? (dim === 'cube' ? 6 : dim === '2d' || dim === '1d' || volume ? 1 : t.depthOrArrayLayers - layer)
    this._texture = t; this._format = d.format ?? t.format; this._dim = dim; this._w = Math.max(1, t.width >> mip); this._h = Math.max(1, t.height >> mip)
    if (!gfx.gpu(Call.VIEW, this._id, t._id, this._format, dim, mip, d.mipLevelCount ?? t.mipLevelCount - mip, layer, layers, aspects[d.aspect ?? 'all'])) t._device._invalid('The view doesn\'t fit its texture.')
    this._own()
  }
}
const viewOf = (v: any): GPUTextureView => v instanceof GPUTexture ? v._whole ??= v.createView() : v

const modes = ['clamp-to-edge', 'repeat', 'mirror-repeat'], compares = ['never', 'less', 'equal', 'less-equal', 'greater', 'not-equal', 'greater-equal', 'always']
export class GPUSampler extends Native {
  constructor(d: any = {}) {
    super(d)
    const mode = (m?: string) => Math.max(0, modes.indexOf(m!)), linear = (f?: string) => +(f === 'linear')
    gfx.gpu(Call.SAMPLER, this._id, mode(d.addressModeU), mode(d.addressModeV), mode(d.addressModeW), linear(d.magFilter), linear(d.minFilter), linear(d.mipmapFilter), d.lodMinClamp ?? 0, d.lodMaxClamp ?? 32, d.compare ? compares.indexOf(d.compare) : -1, d.maxAnisotropy ?? 1)
    this._own()
  }
}

export class GPUCompilationMessage { message: string; type = 'error'; lineNum: number; linePos: number; offset = 0; length = 0; constructor(e: WGSLError) { this.message = e.message; this.lineNum = e.line; this.linePos = e.column } }
export class GPUShaderModule extends Obj {
  _module: Module | null = null; _error: WGSLError | null = null
  constructor(device: GPUDevice, d: any) {
    super(d)
    try { this._module = parse(String(d.code)) } catch (e) {
      if (!(e instanceof WGSLError)) throw e
      this._error = e
      device._invalid(`${e.line}:${e.column} ${e.message}`)
    }
  }
  async getCompilationInfo() { return { messages: this._error ? [new GPUCompilationMessage(this._error)] : [] } }
}

export class GPUBindGroupLayout extends Obj {
  _entries: any[]
  constructor(d: any) { super(d); this._entries = [...d.entries]; this._dynamic = this._entries.filter(e => e.buffer?.hasDynamicOffset).map(e => e.binding).sort((a, b) => a - b) }
  _dynamic: number[]
}
export class GPUPipelineLayout extends Obj { _groups: GPUBindGroupLayout[]; constructor(d: any) { super(d); this._groups = [...d.bindGroupLayouts] } }
type Bound = { view?: GPUTextureView; sampler?: GPUSampler; buffer?: GPUBuffer; offset: number; size: number }
export class GPUBindGroup extends Obj {
  _by = new Map<number, Bound>(); _dynamic: number[]
  constructor(d: any) {
    super(d)
    this._dynamic = d.layout._dynamic
    for (const { binding, resource: r } of d.entries) {
      if (r instanceof GPUSampler) this._by.set(binding, { sampler: r, offset: 0, size: 0 })
      else if (r instanceof GPUTextureView || r instanceof GPUTexture) this._by.set(binding, { view: viewOf(r), offset: 0, size: 0 })
      else { const buffer = r instanceof GPUBuffer ? r : r.buffer, offset = r.offset ?? 0; this._by.set(binding, { buffer, offset, size: r.size ?? buffer.size - offset }) }
    }
  }
}

/** The layout entries that the shaders ask for, for layout: 'auto'. */
function autoLayout(stages: [number, Entry][]): GPUBindGroupLayout[] {
  const groups: Map<number, any>[] = []
  for (const [visibility, e] of stages) for (const b of e.bindings) {
    const g = groups[b.group] ??= new Map(), have = g.get(b.binding)
    if (have) { have.visibility |= visibility; continue }
    const t = b.texture
    g.set(b.binding, { binding: b.binding, visibility, ...(b.kind === 'sampler' ? { sampler: { type: 'filtering' } } : b.kind === 'comparison' ? { sampler: { type: 'comparison' } }
      : b.kind === 'texture' ? { texture: { sampleType: t!.sample, viewDimension: t!.dim, multisampled: t!.multisampled } } : b.kind === 'storage-texture' ? { storageTexture: { access: t!.access, format: t!.format, viewDimension: t!.dim } }
      : { buffer: { type: b.kind, minBindingSize: b.size } }) })
  }
  return Array.from(groups, g => new GPUBindGroupLayout({ entries: [...(g?.values() ?? [])] }))
}
class Pipeline extends Native {
  _groups: GPUBindGroupLayout[] = []; _stages: [stage: number, bindings: Binding[]][] = []; _buffers: (VertexBuffer | null)[] = []
  getBindGroupLayout(i: number) { return this._groups[i] ?? new GPUBindGroupLayout({ entries: [] }) }
}
export class GPURenderPipeline extends Pipeline {}
export class GPUComputePipeline extends Pipeline {}

function stage(s: any, kind: Entry['stage'], points = false, buffers?: (VertexBuffer | null)[]): Entry {
  const m: GPUShaderModule = s.module
  if (!m._module) throw new WGSLError('The shader module has errors.')
  const name = s.entryPoint ?? entries(m._module).find(e => e.stage === kind)?.name
  if (!name) throw new WGSLError(`The module has no ${kind} entry point.`)
  return translate(m._module, name, { constants: s.constants, points, buffers })
}
/** What the shaders read, for the native side to check draws against: stage, 0 buffer, 1 texture or 2 sampler, slot, least bytes. */
const needs = (p: Pipeline) => p._stages.flatMap(([stage, all]) => all.map(b => [stage, /sampler|comparison/.test(b.kind) ? 2 : b.texture ? 1 : 0, b.slot, b.size]))
function makePipeline(device: GPUDevice, d: any, render: boolean): { pipeline: Pipeline; bad: string | null } {
  const pipeline = render ? new GPURenderPipeline(d) : new GPUComputePipeline(d)
  let bad: string | null
  try {
    if (render) {
      const topology = d.primitive?.topology ?? 'triangle-list', buffers = pipeline._buffers = vertexBuffers(d.vertex.buffers ?? []), v = stage(d.vertex, 'vertex', topology === 'point-list', buffers), f = d.fragment && stage(d.fragment, 'fragment'), z = d.depthStencil
      pipeline._stages = [[0, v.bindings], ...(f ? [[1, f.bindings] as [number, Binding[]]] : [])]
      pipeline._groups = d.layout === 'auto' ? autoLayout([[1, v], ...(f ? [[2, f] as [number, Entry]] : [])]) : d.layout._groups
      bad = gfx.gpu(Call.RENDER_PIPELINE, pipeline._id, JSON.stringify({ vertex: v.code, fragment: f?.code, topology, cullMode: d.primitive?.cullMode, frontFace: d.primitive?.frontFace, unclippedDepth: d.primitive?.unclippedDepth,
        targets: [...(d.fragment?.targets ?? [])], depth: z && { ...z }, samples: d.multisample?.count, alphaToCoverage: d.multisample?.alphaToCoverageEnabled,
        needs: needs(pipeline), fetches: buffers.flatMap((b, i) => b ? [[i, +b.instance, b.stride, b.last]] : []) }))
    } else {
      const c = stage(d.compute, 'compute')
      pipeline._stages = [[2, c.bindings]]
      pipeline._groups = d.layout === 'auto' ? autoLayout([[4, c]]) : d.layout._groups
      bad = gfx.gpu(Call.COMPUTE_PIPELINE, pipeline._id, c.code, ...c.workgroup, JSON.stringify({ needs: needs(pipeline) }))
    }
  } catch (e) {
    if (!(e instanceof WGSLError)) throw e
    bad = `${e.line}:${e.column} ${e.message}`
  }
  pipeline._own()
  return { pipeline, bad }
}

// Encoding. One growing array of 32-bit numbers for each encoder, which the command buffer takes over.
const bits = new ArrayBuffer(4), asFloat = new Float32Array(bits), asInt = new Int32Array(bits)
const float = (n: number) => { asFloat[0] = n; return asInt[0] }
class Stream {
  i = new Int32Array(1024); n = 0
  /** What the commands name, so that it isn't collected before they are sent. */
  keep = new Set<object>()
  put(...v: number[]) {
    if (this.n + v.length > this.i.length) { const bigger = new Int32Array(Math.max(this.i.length * 2, this.n + v.length)); bigger.set(this.i); this.i = bigger }
    for (let k = 0; k < v.length; k++) this.i[this.n++] = v[k]
  }
  id(o: Native): number { this.keep.add(o); return o._id }
}
class Labels extends Obj { pushDebugGroup() {} popDebugGroup() {} insertDebugMarker() {} }

class PassEncoder extends Labels {
  _s: Stream; _pipeline: Pipeline | null = null; _bound: { group: GPUBindGroup; offsets: number[] }[] = []; _dirty = true; _device: GPUDevice; _open = true
  constructor(device: GPUDevice, s: Stream, d: any) { super(d); this._device = device; this._s = s }
  setBindGroup(i: number, group: GPUBindGroup | null, offsets?: ArrayLike<number>, start = 0, length = offsets ? offsets.length - start : 0) {
    if (group) this._bound[i] = { group, offsets: offsets ? Array.from(offsets).slice(start, start + length) : [] }
    else delete this._bound[i]
    this._dirty = true
  }
  /** Metal has no bind groups, so before a draw each resource goes to the slot that the shader has for it. */
  _ready(): boolean {
    if (!this._pipeline) { this._device._invalid('No pipeline is set.'); return false }
    if (!this._dirty) return true
    const s = this._s
    for (const [stage, bindings] of this._pipeline._stages) for (const b of bindings) {
      const bound = this._bound[b.group], r = bound?.group._by.get(b.binding)
      if (!r) { this._device._invalid(`Nothing is bound to @group(${b.group}) @binding(${b.binding}).`); return false }
      if (r.buffer) {
        const k = bound.group._dynamic.indexOf(b.binding), offset = r.offset + (k >= 0 ? bound.offsets[k] ?? 0 : 0)
        // The shader keeps its indexes inside of the size it is told, so that has to be true.
        if (!(offset >= 0 && r.size >= b.size && offset + r.size <= r.buffer.size)) { this._device._invalid(`@group(${b.group}) @binding(${b.binding}) needs ${b.size} bytes, inside of its buffer.`); return false }
        s.put(Op.SET_BUFFER, stage, b.slot, s.id(r.buffer), offset, r.size)
      } else if (r.view) {
        const t = b.texture, v = r.view
        if (!t || t.dim !== v._dim || t.multisampled !== v._texture.sampleCount > 1 || t.format && (t.format !== v._format || !(v._texture.usage & GPUTextureUsage.STORAGE_BINDING))) { this._device._invalid(`The texture at @group(${b.group}) @binding(${b.binding}) isn't what the shader declares.`); return false }
        s.put(Op.SET_TEXTURE, stage, b.slot, s.id(v))
      } else s.put(Op.SET_SAMPLER, stage, b.slot, s.id(r.sampler!))
    }
    this._dirty = false
    return true
  }
  /** What is in them is checked on the GPU, right before their use. */
  _arguments(b: GPUBuffer, offset: number, size: number): boolean {
    const fine = whole(offset) && offset % 4 === 0 && offset + size <= b.size
    if (!fine) this._device._invalid('The indirect arguments aren\'t inside of their buffer.')
    return fine
  }
  end() { if (this._open) { this._open = false; this._s.put(Op.END_PASS) } }
}
export class GPUComputePassEncoder extends PassEncoder {
  setPipeline(p: GPUComputePipeline) { this._pipeline = p; this._dirty = true; this._s.put(Op.SET_COMPUTE, this._s.id(p)) }
  dispatchWorkgroups(x: number, y = 1, z = 1) {
    if (![x, y, z].every(n => whole(n) && n <= 65535)) return this._device._invalid('A dispatch can have 65535 workgroups in each dimension.')
    if (this._ready()) this._s.put(Op.DISPATCH, x, y, z)
  }
  dispatchWorkgroupsIndirect(b: GPUBuffer, offset: number) { if (this._arguments(b, offset, 12) && this._ready()) this._s.put(Op.DISPATCH_INDIRECT, this._s.id(b), offset) }
}
class RenderCommands extends PassEncoder {
  /** Bytes in each vertex buffer from its offset on, and in the index buffer. */
  _vertex: (number | undefined)[] = []; _index: { bytes: number; unit: number } | null = null
  setPipeline(p: GPURenderPipeline) { this._pipeline = p; this._dirty = true; this._s.put(Op.SET_RENDER, this._s.id(p)) }
  setVertexBuffer(slot: number, b: GPUBuffer | null, offset = 0, size = b ? b.size - offset : 0) {
    if (!whole(slot, offset, size) || slot > 7 || offset % 4 || b && offset + size > b.size) return this._device._invalid(`The vertex buffer ${slot} isn't inside of its buffer.`)
    this._vertex[slot] = b ? size : undefined
    if (b) this._s.put(Op.SET_VERTEX, slot, this._s.id(b), offset, size)
  }
  setIndexBuffer(b: GPUBuffer, format: string, offset = 0, size = b.size - offset) {
    const unit = format === 'uint32' ? 4 : 2
    if (!whole(offset, size) || offset % unit || offset + size > b.size) return this._device._invalid('The indexes aren\'t inside of their buffer.')
    this._index = { bytes: size, unit }
    this._s.put(Op.SET_INDEX, this._s.id(b), +(unit === 4), offset, size)
  }
  /** The shader keeps to the buffers in any case. This is for the error. Without counts only the buffers have to be there. */
  _vertices(count: number | null, first: number, instances: number, firstInstance: number): boolean {
    const p = this._pipeline
    if (p) for (const [i, b] of p._buffers.entries()) {
      if (!b) continue
      const have = this._vertex[i], n = b.instance ? firstInstance + instances : count === null ? 0 : first + count
      if (have === undefined) { this._device._invalid(`The vertex buffer ${i} isn't set.`); return false }
      if (n && (n - 1) * b.stride + b.last > have) { this._device._invalid(`The vertex buffer ${i} has ${have} bytes, too few for ${n} ${b.instance ? 'instances' : 'vertices'}.`); return false }
    }
    return true
  }
  draw(n: number, instances = 1, first = 0, firstInstance = 0) {
    if (!whole(n, instances, first, firstInstance)) return this._device._invalid('The counts of a draw have to be whole numbers.')
    if (this._vertices(n, first, instances, firstInstance) && this._ready()) this._s.put(Op.DRAW, n, instances, first, firstInstance)
  }
  drawIndexed(n: number, instances = 1, first = 0, base = 0, firstInstance = 0) {
    if (!whole(n, instances, first, firstInstance) || base !== (base | 0)) return this._device._invalid('The counts of a draw have to be whole numbers.')
    if (!this._index || (first + n) * this._index.unit > this._index.bytes) return this._device._invalid(this._index ? 'The index buffer has fewer indexes than the draw.' : 'No index buffer is set.')
    if (this._vertices(null, 0, instances, firstInstance) && this._ready()) this._s.put(Op.DRAW_INDEXED, n, instances, first, base, firstInstance)
  }
  drawIndirect(b: GPUBuffer, offset: number) { if (this._arguments(b, offset, 16) && this._vertices(null, 0, 0, 0) && this._ready()) this._s.put(Op.DRAW_INDIRECT, this._s.id(b), offset) }
  drawIndexedIndirect(b: GPUBuffer, offset: number) {
    if (!this._index) return this._device._invalid('No index buffer is set.')
    if (this._arguments(b, offset, 20) && this._vertices(null, 0, 0, 0) && this._ready()) this._s.put(Op.DRAW_INDEXED_INDIRECT, this._s.id(b), offset)
  }
}
export class GPURenderPassEncoder extends RenderCommands {
  _w = 0; _h = 0
  setViewport(x: number, y: number, w: number, h: number, near: number, far: number) {
    if (![x, y, w, h].every(n => Math.abs(n) <= 32768) || !(w >= 0 && h >= 0 && near >= 0 && near <= far && far <= 1)) return this._device._invalid('The viewport is out of range.')
    this._s.put(Op.SET_VIEWPORT, float(x), float(y), float(w), float(h), float(near), float(far))
  }
  setScissorRect(x: number, y: number, w: number, h: number) {
    if (!whole(x, y, w, h) || x + w > this._w || y + h > this._h) return this._device._invalid('The scissor rectangle is larger than the attachments.')
    this._s.put(Op.SET_SCISSOR, x, y, w, h)
  }
  setBlendConstant(c: any) { this._s.put(Op.SET_BLEND, ...color4(c).map(float)) }
  setStencilReference(v: number) { this._s.put(Op.SET_STENCIL, v) }
  beginOcclusionQuery(i: number) { this._s.put(Op.BEGIN_OCCLUSION, i) }
  endOcclusionQuery() { this._s.put(Op.END_OCCLUSION) }
  executeBundles(bundles: Iterable<GPURenderBundle>) {
    for (const b of bundles) { this._s.put(...b._s.i.subarray(0, b._s.n)); for (const o of b._s.keep) this._s.keep.add(o) }
    this._pipeline = null; this._bound = []; this._dirty = true; this._vertex = []; this._index = null
  }
}
export class GPURenderBundle extends Obj { _s: Stream; constructor(s: Stream, d: any) { super(d); this._s = s } }
export class GPURenderBundleEncoder extends RenderCommands {
  constructor(device: GPUDevice, d: any) { super(device, new Stream(), d) }
  finish(d?: any) { return new GPURenderBundle(this._s, d) }
}
export class GPUCommandBuffer extends Obj { _s: Stream | null; constructor(s: Stream, d: any) { super(d); this._s = s } }
export class GPUQuerySet extends Native {
  type: string; count: number
  constructor(device: GPUDevice, d: any) { super(d); this.type = d.type; this.count = d.count; if (d.type !== 'occlusion') device._invalid('Only occlusion queries are supported.'); gfx.gpu(Call.BUFFER, this._id, d.count * 8); this._own() }
  destroy() { this._free() }
}
export class GPUCommandEncoder extends Labels {
  _s = new Stream(); _device: GPUDevice
  constructor(device: GPUDevice, d: any) { super(d); this._device = device }
  beginRenderPass(d: any): GPURenderPassEncoder {
    const s = this._s, colors = [...d.colorAttachments], z = d.depthStencilAttachment, p = new GPURenderPassEncoder(this._device, s, d)
    s.put(Op.RENDER_PASS, colors.length)
    for (const c of colors) {
      if (!c) { s.put(0, 0, 0, 0, 0, 0, 0, 0, 0); continue }
      const v = viewOf(c.view)
      p._w = v._w; p._h = v._h
      s.put(s.id(v), c.resolveTarget ? s.id(viewOf(c.resolveTarget)) : 0, +(c.loadOp === 'clear'), +(c.storeOp === 'store'), ...color4(c.clearValue).map(float), c.depthSlice ?? 0)
    }
    const v = z && viewOf(z.view)
    if (v && !p._w) { p._w = v._w; p._h = v._h }
    // Read-only depth has no operations: it keeps what is there.
    if (z) s.put(s.id(v), +(z.depthLoadOp === 'clear'), +(z.depthStoreOp !== 'discard'), float(z.depthClearValue ?? 0), +(z.stencilLoadOp === 'clear'), +(z.stencilStoreOp !== 'discard'), z.stencilClearValue ?? 0)
    else s.put(0, 0, 0, 0, 0, 0, 0)
    s.put(d.occlusionQuerySet ? s.id(d.occlusionQuerySet) : 0)
    return p
  }
  beginComputePass(d?: any) { this._s.put(Op.COMPUTE_PASS); return new GPUComputePassEncoder(this._device, this._s, d) }
  copyBufferToBuffer(from: GPUBuffer, a: any, b?: any, c?: number, size?: number) {
    if (a instanceof GPUBuffer) { size = b; b = a; a = 0; c = 0 } // (source, destination, size)
    size ??= from.size - a; c ??= 0
    if (!whole(a, c, size) || a % 4 || c % 4 || size % 4 || from === b || a + size > from.size || c + size > b.size) return this._device._invalid(`${size} bytes at ${a} can't be copied to ${c} in a buffer of ${b.size}.`)
    if (size) this._s.put(Op.BUFFER_TO_BUFFER, this._s.id(from), a, this._s.id(b), c, size)
  }
  #image(op: number, b: any, t: any, size: any) {
    const s = size3(size), at = at3(t.origin), l = inTexture(t, at, s) && t.texture.sampleCount === 1 ? rowsOf(b, t, s) : null
    if (!l || l.offset % l.px || l.offset + l.need > b.buffer.size) return this._device._invalid('The copy isn\'t inside of its texture and buffer.')
    if (l.need) this._s.put(op, this._s.id(b.buffer), l.offset, l.row, l.image, this._s.id(t.texture), t.mipLevel ?? 0, ...at, ...s, l.aspect)
  }
  copyBufferToTexture(b: any, t: any, size: any) { this.#image(Op.BUFFER_TO_TEXTURE, b, t, size) }
  copyTextureToBuffer(t: any, b: any, size: any) { this.#image(Op.TEXTURE_TO_BUFFER, b, t, size) }
  copyTextureToTexture(a: any, b: any, size: any) {
    const s = size3(size), x: GPUTexture = a.texture, y: GPUTexture = b.texture
    if (!inTexture(a, at3(a.origin), s) || !inTexture(b, at3(b.origin), s) || x.format.replace('-srgb', '') !== y.format.replace('-srgb', '') || x.sampleCount !== y.sampleCount) return this._device._invalid('The copy isn\'t inside of its textures, or they differ in format or samples.')
    if (x === y && (a.mipLevel ?? 0) === (b.mipLevel ?? 0) && (x.dimension === '3d' || Math.abs(at3(a.origin)[2] - at3(b.origin)[2]) < s[2])) return this._device._invalid('A texture can\'t be copied onto the same layers of itself.')
    if (s[0] && s[1] && s[2]) this._s.put(Op.TEXTURE_TO_TEXTURE, this._s.id(x), a.mipLevel ?? 0, ...at3(a.origin), this._s.id(y), b.mipLevel ?? 0, ...at3(b.origin), ...s)
  }
  clearBuffer(b: GPUBuffer, offset = 0, size = b.size - offset) {
    if (!whole(offset, size) || offset % 4 || size % 4 || offset + size > b.size) return this._device._invalid(`${size} bytes at ${offset} can't be cleared in a buffer of ${b.size}.`)
    if (size) this._s.put(Op.CLEAR_BUFFER, this._s.id(b), offset, size)
  }
  resolveQuerySet(q: GPUQuerySet, first: number, count: number, b: GPUBuffer, offset: number) {
    if (!whole(first, count, offset) || first + count > q.count || offset % 256 || offset + count * 8 > b.size) return this._device._invalid('The queries don\'t fit.')
    if (count) this._s.put(Op.BUFFER_TO_BUFFER, this._s.id(q), first * 8, this._s.id(b), offset, count * 8)
  }
  finish(d?: any) { return new GPUCommandBuffer(this._s, d) }
}

export class GPUQueue extends Obj {
  _device: GPUDevice
  constructor(device: GPUDevice, d?: any) { super(d); this._device = device }
  submit(all: Iterable<GPUCommandBuffer>) {
    for (const c of all) {
      if (!c._s) { this._device._invalid('A command buffer can be submitted once.'); continue }
      const mapped = [...c._s.keep].some(o => o instanceof GPUBuffer && (o.mapState !== 'unmapped' || o._destroyed))
      if (mapped) this._device._invalid('A buffer that the commands use is mapped or destroyed.')
      else {
        const bad = gfx.gpu(Call.SUBMIT, c._s.i, c._s.n)
        if (bad) this._device._invalid(`The commands were refused: ${bad}.`)
      }
      c._s = null
    }
  }
  writeBuffer(b: GPUBuffer, offset: number, data: any, from = 0, size?: number) {
    const view = ArrayBuffer.isView(data), unit = view ? (data as any).BYTES_PER_ELEMENT ?? 1 : 1, start = (view ? data.byteOffset : 0) + from * unit
    const length = size === undefined ? data.byteLength - from * unit : size * unit
    if (!whole(offset, from, length) || length > data.byteLength - from * unit) throw new DOMException('The data is smaller than the write.', 'OperationError')
    if (offset + length > b.size || length % 4 || offset % 4) return this._device._invalid(`${length} bytes at ${offset} can't be written to a buffer of ${b.size}.`)
    if (length) gfx.gpu(Call.WRITE_BUFFER, b._id, offset, new Uint8Array(view ? data.buffer : data, start, length))
  }
  writeTexture(t: any, data: any, l: any, size: any) {
    const s = size3(size), at = at3(t.origin), view = ArrayBuffer.isView(data), k = inTexture(t, at, s) && t.texture.sampleCount === 1 ? rowsOf(l, t, s) : null
    if (!k) return this._device._invalid('The copy isn\'t inside of its texture.')
    if (k.offset + k.need > data.byteLength) throw new DOMException('The data is smaller than the copy.', 'OperationError')
    if (k.need) gfx.gpu(Call.WRITE_TEXTURE, t.texture._id, t.mipLevel ?? 0, ...at, ...s, k.row, k.image, k.aspect, new Uint8Array(view ? data.buffer : data, (view ? data.byteOffset : 0) + k.offset, k.need))
  }
  copyExternalImageToTexture(from: any, t: any, size: any) {
    const [w, h] = size3(size), [x, y] = at3(from.origin)
    let source = from.source
    if (source instanceof ImageData) { const c = new (globalThis as any).OffscreenCanvas(source.width, source.height); c.getContext('2d').putImageData(source, 0, 0); source = c }
    const s = sourceOf(source)
    flushAll()
    if (!s || !inTexture(t, at3(t.origin), [w, h, 1]) || !whole(x, y) || !gfx.gpu(Call.COPY_IMAGE, s.handle, t.texture._id, t.mipLevel ?? 0, ...at3(t.origin), w, h, x, y, +!!from.flipY, +!!t.premultipliedAlpha)) this._device._invalid('The image can only be copied to an rgba8unorm or bgra8unorm texture, inside of the image.')
  }
  onSubmittedWorkDone(): Promise<void> { return new Promise(done => gfx.gpu(Call.DONE, () => done())) }
}

export class GPUDevice extends EventTarget {
  label: string; features: Set<string>; limits: any; queue: GPUQueue; adapterInfo: GPUAdapterInfo; lost: Promise<any>; onuncapturederror: ((e: any) => void) | null = null
  #scopes: { filter: string; error: GPUError | null }[] = []; #lose!: (info: any) => void
  constructor(adapter: GPUAdapter, features: Set<string>, limits: any, d: any) {
    super()
    this.label = d?.label ?? ''; this.features = features; this.limits = limits; this.adapterInfo = adapter.info; this.queue = new GPUQueue(this, d?.defaultQueue)
    this.lost = new Promise(done => { this.#lose = done })
  }
  /** Errors go to the innermost scope that asked for them, else to the uncapturederror event and the console. */
  _fail(error: GPUError): void {
    const filter = error instanceof GPUValidationError ? 'validation' : error instanceof GPUOutOfMemoryError ? 'out-of-memory' : 'internal'
    for (let i = this.#scopes.length - 1; i >= 0; i--) if (this.#scopes[i].filter === filter) { this.#scopes[i].error ??= error; return }
    queueMicrotask(() => {
      const e = new GPUUncapturedErrorEvent('uncapturederror', { error })
      this.onuncapturederror?.(e)
      this.dispatchEvent(e)
      console.error('WebGPU: ' + error.message)
    })
  }
  _invalid(message: string): void { this._fail(new GPUValidationError(message)) }
  pushErrorScope(filter: string) { this.#scopes.push({ filter, error: null }) }
  async popErrorScope(): Promise<GPUError | null> { const s = this.#scopes.pop(); if (!s) throw new DOMException('There is no error scope.', 'OperationError'); return s.error }
  destroy() { this.#lose({ reason: 'destroyed', message: 'The device was destroyed.' }) }
  createBuffer(d: any) { return new GPUBuffer(this, d) }
  createTexture(d: any) { return new GPUTexture(this, d) }
  createSampler(d?: any) { return new GPUSampler(d) }
  createShaderModule(d: any) { return new GPUShaderModule(this, d) }
  createBindGroupLayout(d: any) { return new GPUBindGroupLayout(d) }
  createPipelineLayout(d: any) { return new GPUPipelineLayout(d) }
  createBindGroup(d: any) { return new GPUBindGroup(d) }
  createCommandEncoder(d?: any) { return new GPUCommandEncoder(this, d) }
  createRenderBundleEncoder(d: any) { return new GPURenderBundleEncoder(this, d) }
  createQuerySet(d: any) { return new GPUQuerySet(this, d) }
  createRenderPipeline(d: any) { const { pipeline, bad } = makePipeline(this, d, true); if (bad) this._invalid(bad); return pipeline as GPURenderPipeline }
  createComputePipeline(d: any) { const { pipeline, bad } = makePipeline(this, d, false); if (bad) this._invalid(bad); return pipeline as GPUComputePipeline }
  async createRenderPipelineAsync(d: any) { const { pipeline, bad } = makePipeline(this, d, true); if (bad) throw new GPUPipelineError(bad); return pipeline }
  async createComputePipelineAsync(d: any) { const { pipeline, bad } = makePipeline(this, d, false); if (bad) throw new GPUPipelineError(bad); return pipeline }
}

export class GPUCanvasContext {
  readonly canvas: any; _id: number; _host: CanvasHost; #config: any = null; #texture: GPUTexture | null = null
  constructor(canvas: any, id: number, host: CanvasHost) { this.canvas = canvas; this._id = id; this._host = host }
  configure(d: any) {
    if (d.format !== 'bgra8unorm') throw new TypeError(`A canvas can't have the format '${d.format}' here. Use navigator.gpu.getPreferredCanvasFormat().`)
    this.#config = { usage: GPUTextureUsage.RENDER_ATTACHMENT, alphaMode: 'opaque', ...d }
    gfx.gpu(Call.CONFIGURE, this._id, d.format, +(this.#config.alphaMode === 'opaque'), this.#config.usage)
    this.#texture = null
  }
  unconfigure() { this.#config = null; this.#texture = null }
  getConfiguration() { return this.#config && { ...this.#config } }
  _resized() { this.#texture = null }
  getCurrentTexture(): GPUTexture {
    if (!this.#config) throw new DOMException('The canvas isn\'t configured.', 'InvalidStateError')
    const next = ++ids, id = gfx.gpu(Call.CURRENT, this._id, next), c = this.#config
    if (this.#texture && this.#texture._id === id) return this.#texture
    return this.#texture = new GPUTexture(c.device, { size: [this._host.width, this._host.height], format: c.format, usage: c.usage }, id)
  }
}

export class GPU {
  wgslLanguageFeatures = new Set<string>(['packed_4x8_integer_dot_product', 'pointer_composite_access'])
  async requestAdapter(_?: any): Promise<GPUAdapter | null> { const facts = gfx.gpu(Call.INFO); return facts ? new GPUAdapter(facts) : null }
  getPreferredCanvasFormat() { return 'bgra8unorm' }
}

/** Adds navigator.gpu, getContext('webgpu') and the classes. Runs after install() of '@dominion/canvas'. */
export function installWebGPU(g: any): void {
  if (!g.__dominion?.gfx) return
  kinds.webgpu = (canvas, id, _attrs, host) => new GPUCanvasContext(canvas, id, host)
  const all = { GPU, GPUAdapter, GPUAdapterInfo, GPUBindGroup, GPUBindGroupLayout, GPUBuffer, GPUBufferUsage, GPUCanvasContext, GPUColorWrite, GPUCommandBuffer, GPUCommandEncoder, GPUCompilationMessage, GPUComputePassEncoder, GPUComputePipeline,
    GPUDevice, GPUError, GPUInternalError, GPUMapMode, GPUOutOfMemoryError, GPUPipelineError, GPUPipelineLayout, GPUQuerySet, GPUQueue, GPURenderBundle, GPURenderBundleEncoder, GPURenderPassEncoder, GPURenderPipeline, GPUSampler,
    GPUShaderModule, GPUShaderStage, GPUSupportedLimits, GPUTexture, GPUTextureUsage, GPUTextureView, GPUUncapturedErrorEvent, GPUValidationError }
  for (const [name, value] of Object.entries(all)) Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: false })
  Object.defineProperty(g.navigator ?? (g.navigator = {}), 'gpu', { value: new GPU(), configurable: true, enumerable: true })
}
