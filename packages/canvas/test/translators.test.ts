// The shader translators, as text. Nothing here compiles or runs a shader.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { translate as glsl } from '../src/glsl.ts'
import { entries, parse, translate as wgsl, vertexBuffers, WGSLError, type VertexBuffer } from '../src/wgsl.ts'

const compute = (body: string, globals = '') => wgsl(parse(`${globals}\n@compute @workgroup_size(4, 2) fn main(@builtin(global_invocation_id) id: vec3u) { ${body} }`), 'main')
/** The part of the code that was made from the shader, without the fixed functions before it. */
const own = (code: string) => code.slice(code.indexOf('struct Module'))
const S = '@group(0) @binding(0) var<storage, read_write> s: array<i32>; @group(0) @binding(1) var<storage, read_write> u: array<u32>; @group(0) @binding(2) var<storage, read_write> f: array<f32>;'

test('integer division and remainder never see a zero', () => {
  const c = own(compute('s[0] = s[1] / s[2]; s[1] = s[2] % s[3]; u[0] = u[1] / u[2]; u[1] = u[2] % u[3]; s[4] /= s[5]; u[4] %= u[5];', S).code)
  assert.equal(c.match(/dm_div\(/g)?.length, 3)
  assert.equal(c.match(/dm_rem\(/g)?.length, 3)
  assert.doesNotMatch(c.replace(/sizes\[\w+\] \/ \d+u/g, ''), /[/%]/) // the lengths of the arrays are divided by a constant
  assert.match(own(compute('let v = vec2i(s[0], s[1]) / vec2i(s[2]); s[0] = v.x;', S).code), /dm_div\(/)
  assert.doesNotMatch(own(compute('f[0] = f[1] / f[2];', S).code), /dm_div\(/)
})
test('the divisor is 1 for zero, and for the one signed quotient that overflows', () => {
  const code = compute('s[0] = 1;', S).code
  assert.match(code, /uint dm_divisor\(uint, uint b\) \{ return b == 0 \? 1u : b; \}/)
  assert.match(code, /int dm_divisor\(int a, int b\) \{ return b == 0 \|\| \(b == -1 && a == INT_MIN\) \? 1 : b; \}/)
})
test('a division by a constant zero is an error', () => {
  assert.throws(() => compute('const x = 1 / 0; s[0] = x;', S), WGSLError)
  assert.throws(() => compute('const x = 1 % 0; s[0] = x;', S), WGSLError)
})

const T = `@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var a: texture_2d_array<f32>; @group(0) @binding(2) var v: texture_3d<f32>; @group(0) @binding(3) var m: texture_multisampled_2d<f32>;
@group(0) @binding(4) var o: texture_storage_2d<rgba8unorm, write>; @group(0) @binding(5) var oa: texture_storage_2d_array<rgba8unorm, write>;`
test('texture coordinates stay inside of the texture', () => {
  const c = own(compute('let p = vec2i(id.xy); let x = textureLoad(t, p, 9) + textureLoad(a, p, 99, 0) + textureLoad(v, vec3i(id), 0) + textureLoad(m, p, 7); textureStore(o, p, x); textureStore(oa, p, 99, x);', T).code)
  for (const f of ['dm_load2', 'dm_load2a', 'dm_load3', 'dm_load_ms', 'dm_store2', 'dm_store2a']) assert.ok(c.includes(f + '('), f)
  assert.doesNotMatch(c, /\.(read|write)\(/)
})
test('the functions behind them clamp what is read and drop what is written outside', () => {
  const code = compute('textureStore(o, vec2i(id.xy), vec4f());', T).code
  const all = code.split('\n').filter(l => /auto dm_load|void dm_store/.test(l))
  assert.ok(all.length >= 9)
  for (const l of all) assert.match(l, l.includes('dm_load') ? /t\.read\(min\(/ : /if \((all\()?c < .*t\.write/, l)
})

test('indexes stay inside of arrays', () => {
  const fixed = own(compute('var x = array<i32, 4>(1, 2, 3, 4); s[0] = x[u[0]];', S).code)
  assert.match(fixed, /min\(.*3u?\)/)
  assert.match(own(compute('s[u[0]] = 1;', S).code), /min\(.*sizes\[/)
  assert.throws(() => compute('var x = array<i32, 4>(); s[0] = x[4];', S), WGSLError)
  assert.throws(() => compute('var x = array<i32, 4>(); s[0] = x[-1];', S), WGSLError)
})

const V = `struct In { @location(0) p: vec4f, @location(1) c: vec4f }
@vertex fn main(i: In) -> @builtin(position) vec4f { return i.p + i.c; }`
test('vertices are read through the length of their buffer', () => {
  const buffers = vertexBuffers([{ arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }, { arrayStride: 4, stepMode: 'instance', attributes: [{ shaderLocation: 1, offset: 0, format: 'unorm8x4' }] }])
  assert.deepEqual(buffers.map(b => [b!.stride, b!.instance, b!.last]), [[16, false, 16], [4, true, 4]])
  const { code } = wgsl(parse(V), 'main', { buffers })
  assert.match(code, /e0 = dm_element\(b_vertex_index, 16u, 16u, sizes\[30\]\)/)
  assert.match(code, /e1 = dm_element\(b_instance_index, 4u, 4u, sizes\[29\]\)/)
  assert.throws(() => wgsl(parse(V), 'main', { buffers: buffers.slice(0, 1) as VertexBuffer[] }), WGSLError)
})
test('vertex buffers that make no sense are errors', () => {
  const one = (stride: number, ...attributes: any[]) => () => vertexBuffers([{ arrayStride: stride, attributes }]), at = (offset: number, format = 'float32', shaderLocation = 0) => ({ shaderLocation, offset, format })
  for (const bad of [one(-4), one(3), one(2052), one(NaN), one(8, at(8)), one(8, at(-4)), one(8, at(1)), one(8, at(0, 'float33')), one(8, at(0, 'uint8x3')), one(8, at(0, 'float32', 16)), one(8, at(0), at(4))]) assert.throws(bad, WGSLError)
  assert.throws(() => vertexBuffers(Array(9).fill({ arrayStride: 4, attributes: [] })), WGSLError)
})

test('what a shader needs is told by its bindings', () => {
  const e = compute('s[0] = i32(k.x);', '@group(0) @binding(0) var<uniform> k: vec4u; @group(1) @binding(3) var<storage, read_write> s: array<i32>;')
  assert.deepEqual(e.bindings.map(b => [b.group, b.binding, b.slot, b.kind, b.size]), [[0, 0, 0, 'uniform', 16], [1, 3, 1, 'storage', 4]])
  assert.deepEqual(e.workgroup, [4, 2, 1])
  assert.deepEqual(entries(parse(V)), [{ name: 'main', stage: 'vertex' }])
})
test('wrong shaders are errors with a place', () => {
  for (const bad of ['fn', 'fn main() { x = 1; }', '@compute fn main() {', '\u0000', '@compute @workgroup_size(1) fn main() { main2(); }'])
    assert.throws(() => { const m = parse(bad); wgsl(m, 'main') }, (e: any) => e instanceof WGSLError && e.line >= 1, bad)
})

test('GLSL ES 1.00 becomes 4.10', () => {
  const f = glsl('precision mediump float;\nvarying vec2 v; uniform sampler2D sample;\nvoid main() { gl_FragColor = texture2D(sample, v); }', false, false)
  assert.match(f.code, /^#version 410\n/)
  assert.match(f.code, /in vec2 v; uniform sampler2D sample_es;/)
  assert.match(f.code, /dm_FragColor = texture\(sample_es, v\)/)
  assert.deepEqual([...f.names], [['sample', 'sample_es']])
  assert.match(glsl('attribute vec4 p; varying vec2 v; void main() { gl_Position = p; }', true, false).code, /in vec4 p; out vec2 v;/)
})
test('GLSL ES 3.00 keeps its lines, and WebGL 1 has none of it', () => {
  const source = '#version 300 es\nprecision highp float; /* a\nb */ out vec4 o;\nvoid main() { int a = 7 / 2; o = vec4(a); }'
  const { code } = glsl(source, false, true)
  assert.equal(code.split('#line 1\n')[1].split('\n').findIndex(l => l.includes('void main')), 3)
  assert.doesNotMatch(code, /precision|highp|300 es/)
  assert.match(glsl(source, false, false).code, /^#error/)
})
test('GLSL directives of the desktop can\'t come through', () => {
  const { code } = glsl('#version 300 es\n#extension GL_ARB_gpu_shader5 : enable\n#pragma optionNV\nvoid main() {}', true, true)
  assert.doesNotMatch(code, /#extension|#pragma/)
})
