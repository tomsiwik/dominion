/**
 * WGSL to the Metal shading language. A module is parsed once; `translate` then writes one entry point with what it reaches.
 * Functions and variables become members of a struct, since Metal has no global variables. Every name of the shader's gets a trailing underscore.
 * An index outside of an array, vector or matrix gives its last element, as the WGSL specification allows, and so do vertex buffers and textureLoad.
 * textureStore outside of the texture does nothing. Vertex attributes are read here rather than by Metal, which doesn't check them.
 */
export class WGSLError extends Error {
  line: number; column: number
  constructor(message: string, at?: Token) { super(message); this.line = at?.line ?? 0; this.column = at?.column ?? 0 }
}

// Tokens
interface Token { k: 'id' | 'num' | 'op' | 'end'; s: string; line: number; column: number }
function lex(source: string): Token[] {
  const out: Token[] = []
  const re = /(\s+|\/\/[^\n]*)|(0[xX](?:[\da-fA-F]*\.?[\da-fA-F]*[pP][+-]?\d+[fh]?|[\da-fA-F]+\.[\da-fA-F]*|\.[\da-fA-F]+|[\da-fA-F]+[iu]?)|\d*\.\d+(?:[eE][+-]?\d+)?[fh]?|\d+\.?(?:[eE][+-]?\d+)?[fhiu]?)|([\p{XID_Start}_][\p{XID_Continue}]*)|(<<=|>>=|->|&&|\|\||<<|>>|<=|>=|==|!=|\+\+|--|[-+*\/%&|^]=|[-+*\/%&|^!~<>=@(){}\[\].,;:])/yu
  let at = 0, line = 1, start = 0
  while (at < source.length) {
    if (source.startsWith('/*', at)) { // nests
      let depth = 0
      do {
        if (source.startsWith('/*', at)) { depth++; at += 2 } else if (source.startsWith('*/', at)) { depth--; at += 2 } else { if (source[at] === '\n') { line++; start = at + 1 } at++ }
      } while (depth && at < source.length)
      continue
    }
    re.lastIndex = at
    const m = re.exec(source), t = { line, column: at - start + 1 }
    if (!m) throw new WGSLError(`unexpected character '${source[at]}'`, { k: 'op', s: '', ...t })
    if (m[1]) for (let i = 0; i < m[1].length; i++) if (m[1][i] === '\n') { line++; start = at + i + 1 }
    if (!m[1]) out.push({ k: m[2] ? 'num' : m[3] ? 'id' : 'op', s: m[0], ...t })
    at = re.lastIndex
  }
  out.push({ k: 'end', s: 'end of file', line, column: at - start + 1 })
  return out
}

// Syntax tree
type Attrs = Record<string, any[]>
type TypeE = { name: string; args: (TypeE | Expr)[]; at: Token }
type Expr = { k: string; at: Token; [x: string]: any }
type Stmt = { k: string; at: Token; [x: string]: any }
interface Param { name: string; type: TypeE; attrs: Attrs }
interface Fn { name: string; params: Param[]; ret: TypeE | null; retAttrs: Attrs; body: Stmt[]; attrs: Attrs; at: Token }
interface Global { kind: 'var' | 'const' | 'override'; name: string; type: TypeE | null; init: Expr | null; space: string; access: string; attrs: Attrs; at: Token }
interface StructE { name: string; members: Param[]; at: Token }
export interface Module { fns: Map<string, Fn>; globals: Map<string, Global>; structs: Map<string, StructE>; aliases: Map<string, TypeE> }

const templated = /^(vec[234]|mat[234]x[234]|array|bitcast|ptr|atomic|texture_\w+)$/
const precedence: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 }

export function parse(source: string): Module {
  const t = lex(source)
  let i = 0
  const m: Module = { fns: new Map(), globals: new Map(), structs: new Map(), aliases: new Map() }
  const is = (s: string) => t[i].s === s && t[i].k !== 'num'
  const eat = (s: string) => is(s) && !!++i
  const need = (s: string) => { if (!eat(s)) throw new WGSLError(`expected '${s}' but found '${t[i].s}'`, t[i]) }
  const id = () => { if (t[i].k !== 'id') throw new WGSLError(`expected a name but found '${t[i].s}'`, t[i]); return t[i++].s }
  /** Closes a template, which can be the first half of '>>' or '>='. */
  const close = () => {
    if (eat('>')) return
    if (t[i].k === 'op' && t[i].s[0] === '>' && t[i].s.length > 1) { t[i] = { ...t[i], s: t[i].s.slice(1), column: t[i].column + 1 }; return }
    need('>')
  }
  const attrs = (): Attrs => {
    const out: Attrs = {}
    while (eat('@')) {
      const name = id(), args: any[] = []
      if (eat('(')) { while (!is(')')) { args.push(expr()); if (!eat(',')) break } need(')') }
      out[name] = args
    }
    return out
  }
  const type = (): TypeE => {
    const at = t[i], name = id(), args: (TypeE | Expr)[] = []
    if (is('<')) { i++; while (t[i].s[0] !== '>') { args.push(t[i].k === 'num' || t[i].s === '(' || name === 'array' && args.length === 1 ? template() : type()); if (!eat(',')) break } close() }
    return { name, args, at }
  }
  /** An array's size: any expression without a bare '>' or '>>', which close the template. */
  const template = (): Expr => binary(9)
  const primary = (): Expr => {
    const at = t[i]
    if (at.k === 'num') { i++; return { k: 'num', at, s: at.s } }
    if (eat('(')) { const e = expr(); need(')'); return { k: 'paren', at, e } }
    if (at.s === 'true' || at.s === 'false') { i++; return { k: 'bool', at, v: at.s === 'true' } }
    const name = id()
    let ty: TypeE = { name, args: [], at }
    if (templated.test(name) && is('<')) { i--; ty = type() }
    if (eat('(')) {
      const args: Expr[] = []
      while (!is(')')) { args.push(expr()); if (!eat(',')) break }
      need(')')
      return { k: 'call', at, type: ty, name, args }
    }
    return { k: 'id', at, name }
  }
  const unary = (): Expr => {
    const at = t[i]
    if (at.k === 'op' && ['-', '!', '~', '*', '&'].includes(at.s)) { i++; return { k: 'unary', at, op: at.s, e: unary() } }
    let e = primary()
    for (;;) {
      const at = t[i]
      if (eat('.')) e = { k: 'member', at, e, name: id() }
      else if (eat('[')) { e = { k: 'index', at, e, i: expr() }; need(']') } else return e
    }
  }
  const binary = (min: number): Expr => {
    let l = unary()
    for (;;) {
      const at = t[i], p = at.k === 'op' ? precedence[at.s] : 0
      if (!p || p < min) return l
      i++
      l = { k: 'binary', at, op: at.s, l, r: binary(p + 1) }
    }
  }
  const expr = () => binary(1)
  const local = (): Stmt => {
    const at = t[i], k = id()
    let space = 'function', access = ''
    if (k === 'var' && eat('<')) { space = id(); if (eat(',')) access = id(); close() }
    const name = id(), ty = eat(':') ? type() : null, init = eat('=') ? expr() : null
    return { k, at, name, type: ty, init, space, access }
  }
  /** Without the semicolon, for the head of a for loop too. */
  const simple = (): Stmt => {
    const at = t[i]
    if (is('var') || is('let') || is('const')) return local()
    if (is('_') ) { i++; need('='); return { k: 'expr', at, e: expr() } }
    const l = unary(), op = t[i].s
    if (eat('++')) return { k: 'assign', at, l, op: '+', r: { k: 'num', at, s: '1' } }
    if (eat('--')) return { k: 'assign', at, l, op: '-', r: { k: 'num', at, s: '1' } }
    if (/^([-+*\/%&|^]|<<|>>)?=$/.test(op)) { i++; return { k: 'assign', at, l, op: op.slice(0, -1), r: expr() } }
    return { k: 'expr', at, e: l }
  }
  const block = (): Stmt[] => {
    const out: Stmt[] = []
    attrs()
    need('{')
    while (!eat('}')) { const s = stmt(); if (s) out.push(s) }
    return out
  }
  const stmt = (): Stmt | null => {
    attrs()
    const at = t[i]
    if (eat(';')) return null
    if (is('{')) return { k: 'block', at, body: block() }
    if (eat('if')) {
      const c = expr(), a = block()
      let b: Stmt[] | null = null
      if (eat('else')) b = is('if') ? [stmt()!] : block()
      return { k: 'if', at, c, a, b }
    }
    if (eat('while')) return { k: 'while', at, c: expr(), body: block() }
    if (eat('for')) {
      need('(')
      const a = is(';') ? null : simple(); need(';')
      const c = is(';') ? null : expr(); need(';')
      const b = is(')') ? null : simple(); need(')')
      return { k: 'for', at, a, c, b, body: block() }
    }
    if (eat('loop')) return { k: 'loop', at, body: block() }
    if (eat('continuing')) return { k: 'continuing', at, body: block() }
    if (eat('switch')) {
      const e = expr(), cases: { on: (Expr | null)[]; body: Stmt[] }[] = []
      attrs()
      need('{')
      while (!eat('}')) {
        const on: (Expr | null)[] = []
        if (eat('default')) on.push(null)
        else { need('case'); while (!is(':') && !is('{')) { on.push(eat('default') ? null : expr()); if (!eat(',')) break } }
        eat(':')
        cases.push({ on, body: block() })
      }
      return { k: 'switch', at, e, cases }
    }
    let s: Stmt
    if (eat('break')) s = eat('if') ? { k: 'breakif', at, c: expr() } : { k: 'break', at }
    else if (eat('continue')) s = { k: 'continue', at }
    else if (eat('discard')) s = { k: 'discard', at }
    else if (eat('return')) s = { k: 'return', at, e: is(';') ? null : expr() }
    else if (eat('const_assert')) { expr(); s = { k: 'nothing', at } }
    else s = simple()
    need(';')
    return s
  }

  while (t[i].k !== 'end') {
    if (eat(';')) continue
    if (is('enable') || is('requires') || is('diagnostic')) { while (!eat(';')) i++; continue }
    const a = attrs(), at = t[i], word = id()
    if (word === 'const_assert') { expr(); need(';') }
    else if (word === 'alias') { const name = id(); need('='); m.aliases.set(name, type()); need(';') }
    else if (word === 'struct') {
      const name = id(), members: Param[] = []
      need('{')
      while (!is('}')) { const at = attrs(), n = id(); need(':'); members.push({ name: n, type: type(), attrs: at }); if (!eat(',')) break }
      need('}')
      m.structs.set(name, { name, members, at })
    } else if (word === 'fn') {
      const name = id(), params: Param[] = []
      need('(')
      while (!is(')')) { const at = attrs(), n = id(); need(':'); params.push({ name: n, type: type(), attrs: at }); if (!eat(',')) break }
      need(')')
      let ret: TypeE | null = null, retAttrs: Attrs = {}
      if (eat('->')) { retAttrs = attrs(); ret = type() }
      m.fns.set(name, { name, params, ret, retAttrs, body: block(), attrs: a, at })
    } else if (word === 'var' || word === 'const' || word === 'override') {
      let space = 'handle', access = ''
      if (word === 'var' && eat('<')) { space = id(); if (eat(',')) access = id(); close() }
      const name = id(), ty = eat(':') ? type() : null, init = eat('=') ? expr() : null
      need(';')
      m.globals.set(name, { kind: word, name, type: ty, init, space, access, attrs: a, at })
    } else throw new WGSLError(`unexpected '${word}'`, at)
  }
  return m
}

// Types. 'af' and 'ai' are the types of literals that haven't met a type yet.
type Type =
  | { k: 'scalar'; e: string } | { k: 'vec'; n: number; e: string } | { k: 'mat'; c: number; r: number; e: string }
  | { k: 'array'; of: Type; n: number | null } | { k: 'struct'; name: string; members: Member[]; align: number; size: number }
  | { k: 'ptr'; space: string; access: string; of: Type } | { k: 'atomic'; e: string } | { k: 'sampler'; compare: boolean }
  | { k: 'texture'; dim: string; e: string; depth: boolean; ms: boolean; array: boolean; storage: string; format: string } | { k: 'void' }
interface Member { name: string; type: Type; attrs: Attrs; offset: number; packed: boolean; pad: number }
type Value = { t: Type; code: (e: string) => string; cv?: number; space?: string; access?: string; raw?: string; bytes?: string }

const S = (e: string): Type => ({ k: 'scalar', e }), V = (n: number, e: string): Type => ({ k: 'vec', n, e })
const none: Type = { k: 'void' }
const msl: Record<string, string> = { f32: 'float', f16: 'half', i32: 'int', u32: 'uint', bool: 'bool' }
const short: Record<string, string> = { f: 'f32', h: 'f16', i: 'i32', u: 'u32' }
const elem = (t: Type): string => 'e' in t ? t.e : ''
const abstract = (t: Type): boolean => t.k === 'array' ? abstract(t.of) : elem(t)[0] === 'a'
const withElem = (t: Type, e: string): Type => t.k === 'array' ? { ...t, of: withElem(t.of, e) } : 'e' in t ? { ...t, e } as Type : t
const hasBool = (t: Type): boolean => t.k === 'struct' ? t.members.some(x => hasBool(x.type)) : t.k === 'array' ? hasBool(t.of) : elem(t) === 'bool'
const up = (n: number, a: number) => Math.ceil(n / a) * a
/** Whether it ends in an array whose length only the binding knows. Values and pointers of these carry `bytes`, the size from their start on. */
const open = (t: Type): boolean => t.k === 'array' ? t.n === null : t.k === 'struct' && !!t.members.length && open(t.members.at(-1)!.type)
const inner = (t: Type): string => t.k === 'array' ? inner(t.of) : elem(t)

function literal(v: number, e: string): string {
  if (e === 'f32' || e === 'f16') {
    if (!Number.isFinite(v)) return v > 0 ? 'INFINITY' : v < 0 ? '(-INFINITY)' : 'NAN'
    const s = Object.is(v, -0) ? '-0.0' : String(v)
    return (v < 0 || s[0] === '-' ? '(' : '') + (/[.e]/.test(s) ? s : s + '.0') + (e === 'f32' ? 'f' : 'h') + (v < 0 || s[0] === '-' ? ')' : '')
  }
  if (e === 'u32') return (v >>> 0) + 'u'
  return v === -2147483648 ? '(-2147483647 - 1)' : v < 0 ? `(${v})` : String(v)
}

const sameAs = 'acos acosh asin asinh atan atanh ceil cos cosh exp exp2 floor fract log log2 sin sinh sqrt tan tanh trunc saturate normalize'.split(' ')
const js: Record<string, (...a: number[]) => number> = { ...Object.fromEntries('acos acosh asin asinh atan atanh ceil cos cosh exp floor log log2 sin sinh sqrt tan tanh trunc abs min max pow atan2 sign'.split(' ').map(n => [n, (Math as any)[n]])),
  exp2: x => 2 ** x, fract: x => x - Math.floor(x), inverseSqrt: x => 1 / Math.sqrt(x), radians: x => x * Math.PI / 180, degrees: x => x * 180 / Math.PI, clamp: (x, a, b) => Math.min(Math.max(x, a), b),
  saturate: x => Math.min(Math.max(x, 0), 1), mix: (a, b, t) => a * (1 - t) + b * t, step: (e, x) => +(e <= x) }
/** The result has the arguments' type. */
const alike: Record<string, string> = { ...Object.fromEntries(sameAs.map(n => [n, n])), abs: 'abs', max: 'max', min: 'min', clamp: 'clamp', atan2: 'atan2', pow: 'pow', fma: 'fma', step: 'step', smoothstep: 'smoothstep',
  mix: 'mix', reflect: 'reflect', cross: 'cross', faceForward: 'faceforward', round: 'rint', inverseSqrt: 'rsqrt', sign: 'dm_sign', radians: 'dm_radians', degrees: 'dm_degrees', dpdx: 'dfdx', dpdy: 'dfdy', dpdxFine: 'dfdx',
  dpdyFine: 'dfdy', dpdxCoarse: 'dfdx', dpdyCoarse: 'dfdy', fwidth: 'fwidth', fwidthFine: 'fwidth', fwidthCoarse: 'fwidth', countOneBits: 'popcount', countLeadingZeros: 'clz', countTrailingZeros: 'ctz', reverseBits: 'reverse_bits',
  firstLeadingBit: 'dm_first_high', firstTrailingBit: 'dm_first_low', quantizeToF16: 'dm_quantize',
  subgroupAdd: 'simd_sum', subgroupMul: 'simd_product', subgroupMin: 'simd_min', subgroupMax: 'simd_max', subgroupAnd: 'simd_and', subgroupOr: 'simd_or', subgroupXor: 'simd_xor', subgroupBroadcastFirst: 'simd_broadcast_first',
  subgroupExclusiveAdd: 'simd_prefix_exclusive_sum', subgroupInclusiveAdd: 'simd_prefix_inclusive_sum', subgroupExclusiveMul: 'simd_prefix_exclusive_product', subgroupInclusiveMul: 'simd_prefix_inclusive_product' }
const integers = new Set('abs max min clamp sign countOneBits countLeadingZeros countTrailingZeros reverseBits firstLeadingBit firstTrailingBit'.split(' '))
const packs: Record<string, [string, Type]> = { pack4x8snorm: ['pack_float_to_snorm4x8', S('u32')], pack4x8unorm: ['pack_float_to_unorm4x8', S('u32')], pack2x16snorm: ['pack_float_to_snorm2x16', S('u32')], pack2x16unorm: ['pack_float_to_unorm2x16', S('u32')],
  unpack4x8snorm: ['unpack_snorm4x8_to_float', V(4, 'f32')], unpack4x8unorm: ['unpack_unorm4x8_to_float', V(4, 'f32')], unpack2x16snorm: ['unpack_snorm2x16_to_float', V(2, 'f32')], unpack2x16unorm: ['unpack_unorm2x16_to_float', V(2, 'f32')],
  pack2x16float: ['dm_pack_half', S('u32')], unpack2x16float: ['dm_unpack_half', V(2, 'f32')], pack4xU8: ['dm_pack_u8', S('u32')], pack4xI8: ['dm_pack_i8', S('u32')], unpack4xU8: ['dm_unpack_u8', V(4, 'u32')], unpack4xI8: ['dm_unpack_i8', V(4, 'i32')] }
const atomics: Record<string, string> = { atomicAdd: 'fetch_add', atomicSub: 'fetch_sub', atomicMax: 'fetch_max', atomicMin: 'fetch_min', atomicAnd: 'fetch_and', atomicOr: 'fetch_or', atomicXor: 'fetch_xor', atomicExchange: 'exchange' }

const prelude = `#include <metal_stdlib>
using namespace metal;
template <typename T> T dm_sign(T x) { return select(select(T(0), T(1), x > T(0)), T(-1), x < T(0)); }
template <typename T> T dm_radians(T x) { return x * 0.017453292519943295f; }
template <typename T> T dm_degrees(T x) { return x * 57.29577951308232f; }
template <typename T> T dm_first_low(T x) { return select(T(ctz(x)), T(-1), x == T(0)); }
inline uint dm_first_high(uint x) { return x ? 31u - clz(x) : ~0u; }
inline int dm_first_high(int x) { return x == 0 || x == -1 ? -1 : int(31u - clz(uint(x < 0 ? ~x : x))); }
template <int N> vec<uint, N> dm_first_high(vec<uint, N> x) { for (int i = 0; i < N; i++) x[i] = dm_first_high(x[i]); return x; }
template <int N> vec<int, N> dm_first_high(vec<int, N> x) { for (int i = 0; i < N; i++) x[i] = dm_first_high(x[i]); return x; }
template <int N> uint dm_dot(vec<uint, N> a, vec<uint, N> b) { uint s = 0; for (int i = 0; i < N; i++) s += a[i] * b[i]; return s; }
template <int N> int dm_dot(vec<int, N> a, vec<int, N> b) { return as_type<int>(dm_dot(vec<uint, N>(a), vec<uint, N>(b))); }
inline int dm_abs(int x) { return max(x, as_type<int>(0u - as_type<uint>(x))); }
template <int N> vec<int, N> dm_abs(vec<int, N> x) { return max(x, as_type<vec<int, N>>(0u - as_type<vec<uint, N>>(x))); }
inline uint dm_divisor(uint, uint b) { return b == 0 ? 1u : b; }
inline int dm_divisor(int a, int b) { return b == 0 || (b == -1 && a == INT_MIN) ? 1 : b; }
template <typename T, int N> vec<T, N> dm_divisor(vec<T, N> a, vec<T, N> b) { for (int i = 0; i < N; i++) b[i] = dm_divisor(a[i], b[i]); return b; }
template <typename T> T dm_div(T a, T b) { return a / dm_divisor(a, b); }
template <typename T> T dm_rem(T a, T b) { b = dm_divisor(a, b); return a - a / b * b; }
template <typename X> uint dm_size1(X t, uint l) { return t.get_width(l); }
template <typename X> uint2 dm_size2(X t, uint l) { return uint2(t.get_width(l), t.get_height(l)); }
template <typename X> uint3 dm_size3(X t, uint l) { return uint3(t.get_width(l), t.get_height(l), t.get_depth(l)); }
template <typename X> auto dm_load1(X t, uint c, uint) { return t.read(min(c, t.get_width() - 1)); }
template <typename X> auto dm_load2(X t, uint2 c, uint l) { l = min(l, t.get_num_mip_levels() - 1); return t.read(min(c, dm_size2(t, l) - 1), l); }
template <typename X> auto dm_load3(X t, uint3 c, uint l) { l = min(l, t.get_num_mip_levels() - 1); return t.read(min(c, dm_size3(t, l) - 1), l); }
template <typename X> auto dm_load2a(X t, uint2 c, uint a, uint l) { l = min(l, t.get_num_mip_levels() - 1); return t.read(min(c, dm_size2(t, l) - 1), min(a, t.get_array_size() - 1), l); }
template <typename X> auto dm_load_ms(X t, uint2 c, uint s) { return t.read(min(c, uint2(t.get_width(), t.get_height()) - 1), min(s, t.get_num_samples() - 1)); }
template <typename X, typename V> void dm_store1(X t, V v, uint c) { if (c < t.get_width()) t.write(v, c); }
template <typename X, typename V> void dm_store2(X t, V v, uint2 c) { if (all(c < dm_size2(t, 0))) t.write(v, c); }
template <typename X, typename V> void dm_store3(X t, V v, uint3 c) { if (all(c < dm_size3(t, 0))) t.write(v, c); }
template <typename X, typename V> void dm_store2a(X t, V v, uint2 c, uint a) { if (all(c < dm_size2(t, 0)) && a < t.get_array_size()) t.write(v, c, a); }
inline uint dm_element(uint i, uint stride, uint last, uint size) { return size < last ? ~0u : stride ? min(i, (size - last) / stride) * stride : 0u; }
inline float dm_quantize(float x) { return float(half(x)); }
template <int N> vec<float, N> dm_quantize(vec<float, N> x) { return vec<float, N>(vec<half, N>(x)); }
inline uint dm_pack_half(float2 v) { return as_type<uint>(half2(v)); }
inline float2 dm_unpack_half(uint v) { return float2(as_type<half2>(v)); }
inline uint dm_pack_u8(uint4 v) { return as_type<uint>(uchar4(v)); }
inline uint dm_pack_i8(int4 v) { return as_type<uint>(char4(v)); }
inline uint4 dm_unpack_u8(uint v) { return uint4(as_type<uchar4>(v)); }
inline int4 dm_unpack_i8(uint v) { return int4(as_type<char4>(v)); }
template <typename T> T dm_mod(T a, T b) { return a - b * trunc(a / b); }
`

export interface Binding { group: number; binding: number; slot: number; kind: 'uniform' | 'storage' | 'read-only-storage' | 'sampler' | 'comparison' | 'texture' | 'storage-texture'; size: number; texture?: { dim: string; sample: string; multisampled: boolean; format: string; access: string } }
export interface Entry { name: string; stage: 'vertex' | 'fragment' | 'compute'; code: string; bindings: Binding[]; size: [number, number, number]; workgroup: number[]; outputs: number }
/** The buffer slot of the array that holds the lengths of the buffers, by slot. Vertex buffer i is in slot 30 - i. */
export const SIZES = 22

export interface VertexBuffer { stride: number; instance: boolean; /** Where the last attribute ends. */ last: number; attributes: { location: number; offset: number; format: string }[] }
const vertexFormat = /^(uint|sint|unorm|snorm|float)(8|16|32)(?:x([234]))?(-bgra)?$/
/** Bytes of a vertex format, 0 when there is none of that name. */
const formatSize = (f: string) => { const m = vertexFormat.exec(f); return f === 'unorm10-10-10-2' ? 4 : !m || m[4] && f !== 'unorm8x4-bgra' || (m[2] === '32' ? /norm/ : m[3] === '3' ? /./ : m[2] === '8' ? /float/ : /^$/).test(m[1]) ? 0 : +m[2] / 8 * +(m[3] ?? 1) }
/** Checks GPUVertexState.buffers. What the shader reads, and so what it can reach, follows from the result. */
export function vertexBuffers(list: Iterable<any>): (VertexBuffer | null)[] {
  const seen = new Set<number>()
  return [...list].map((b, i) => {
    if (!b) return null
    const stride = b.arrayStride, attributes = [...b.attributes].map((a: any) => ({ location: a.shaderLocation, offset: a.offset, format: String(a.format) }))
    if (i >= 8 || !Number.isInteger(stride) || stride < 0 || stride > 2048 || stride % 4) throw new WGSLError(`The vertex buffer ${i} can't have a stride of ${stride}.`)
    for (const a of attributes) {
      const size = formatSize(a.format)
      if (!size) throw new WGSLError(`There is no vertex format '${a.format}'.`)
      if (!Number.isInteger(a.offset) || a.offset < 0 || a.offset % Math.min(4, size) || a.offset + size > (stride || 2048)) throw new WGSLError(`The attribute ${a.location} doesn't fit into its vertex buffer.`)
      if (!Number.isInteger(a.location) || a.location < 0 || a.location > 15 || seen.has(a.location)) throw new WGSLError(`The attribute location ${a.location} is taken or out of range.`)
      seen.add(a.location)
    }
    return { stride, instance: b.stepMode === 'instance', last: Math.max(0, ...attributes.map(a => a.offset + formatSize(a.format))), attributes }
  })
}

/** The entry points of a module, by name. */
export function entries(m: Module): { name: string; stage: Entry['stage'] }[] {
  return [...m.fns.values()].flatMap(f => (['vertex', 'fragment', 'compute'] as const).filter(s => f.attrs[s]).map(stage => ({ name: f.name, stage })))
}

export function translate(m: Module, entryName: string, options: { constants?: Record<string, number>; points?: boolean; buffers?: (VertexBuffer | null)[] } = {}): Entry {
  const entry = m.fns.get(entryName)
  if (!entry) throw new WGSLError(`there is no entry point '${entryName}'`)
  const stage = entry.attrs.vertex ? 'vertex' : entry.attrs.fragment ? 'fragment' : 'compute'
  const structs = new Map<string, Type & { k: 'struct' }>(), declarations: string[] = [], bodies: string[] = []
  const done = new Set<string>(), used = new Map<string, { g: Global; t: Type }>(), constants = new Map<string, string>(), signatures = new Map<string, { params: Type[]; ret: Type }>()
  const fail = (s: string, at?: Token): never => { throw new WGSLError(s, at) }

  // Types
  const layout = (t: Type): [size: number, align: number] => {
    switch (t.k) {
      case 'scalar': case 'atomic': return t.e === 'f16' ? [2, 2] : t.e === 'bool' ? [1, 1] : [4, 4]
      case 'vec': { const s = t.e === 'f16' ? 2 : t.e === 'bool' ? 1 : 4; return [t.n * s, (t.n === 2 ? 2 : 4) * s] }
      case 'mat': { const [, a] = layout(V(t.r, t.e)); return [t.c * a, a] }
      case 'array': { const [s, a] = layout(t.of); return [up(s, a) * (t.n ?? 1), a] }
      case 'struct': return [t.size, t.align]
      default: return [0, 1]
    }
  }
  /** Size and alignment of what name(t) writes, which are Metal's own. */
  const native = (t: Type): [number, number] => {
    if (t.k === 'vec') { const [, a] = layout(t); return [a, a] }
    if (t.k === 'array') { const [s, a] = native(t.of); return [up(s, a) * (t.n ?? 1), a] }
    if (t.k === 'struct') return [t.size, Math.max(1, ...t.members.map(x => x.packed ? layout(S(elem(x.type)))[0] : native(x.type)[1]))]
    return layout(t)
  }
  const name = (t: Type): string => {
    switch (t.k) {
      case 'scalar': return msl[t.e] ?? fail(`no type '${t.e}'`)
      case 'vec': return msl[t.e] + t.n
      case 'mat': return `${msl[t.e]}${t.c}x${t.r}`
      case 'array': return t.n === null ? name(t.of) : `array<${name(t.of)}, ${t.n}>`
      case 'struct': return t.name + '_'
      case 'atomic': return t.e === 'u32' ? 'atomic_uint' : 'atomic_int'
      case 'ptr': return `${where(t.space, t.access)} ${name(t.of)}*`
      case 'sampler': return 'sampler'
      case 'texture': {
        const access = t.storage ? `, access::${t.storage}` : t.ms ? ', access::read' : ''
        return `${t.depth ? 'depth' : 'texture'}${t.dim}${t.ms ? '_ms' : ''}${t.array ? '_array' : ''}<${msl[t.e]}${access}>`
      }
      default: return 'void'
    }
  }
  const where = (space: string, access = '') => space === 'uniform' ? 'constant' : space === 'storage' ? access === 'read_write' || access === 'write' ? 'device' : 'const device' : space === 'workgroup' ? 'threadgroup' : 'thread'
  const type = (e: TypeE): Type => {
    const n = e.name, sub = () => type(e.args[0] as TypeE)
    let r: RegExpExecArray | null
    if (msl[n]) return S(n)
    if (m.aliases.has(n)) return type(m.aliases.get(n)!)
    if (m.structs.has(n)) return struct(n)
    if ((r = /^vec([234])([fhiu])?$/.exec(n))) return V(+r[1], r[2] ? short[r[2]] : e.args.length ? elem(sub()) : fail(`${n} needs a type`, e.at))
    if ((r = /^mat([234])x([234])([fh])?$/.exec(n))) return { k: 'mat', c: +r[1], r: +r[2], e: r[3] ? short[r[3]] : e.args.length ? elem(sub()) : fail(`${n} needs a type`, e.at) }
    if (n === 'array') {
      const count = e.args[1] ? fixed(e.args[1] as Expr) : null
      if (count !== null && !(Number.isInteger(count) && count > 0 && count < 2 ** 31)) fail(`an array can't have ${count} elements`, e.at)
      return { k: 'array', of: stored(e.args.length ? sub() : fail('array needs a type', e.at), e.at), n: count }
    }
    if (n === 'atomic') return { k: 'atomic', e: elem(sub()) }
    if (n === 'ptr') { const space = (e.args[0] as TypeE).name; return { k: 'ptr', space, of: type(e.args[1] as TypeE), access: (e.args[2] as TypeE)?.name ?? '' } }
    if (n === 'sampler' || n === 'sampler_comparison') return { k: 'sampler', compare: n !== 'sampler' }
    if ((r = /^texture_(storage_|depth_|multisampled_|depth_multisampled_)?(1d|2d|3d|cube)(_array)?$/.exec(n))) {
      const kind = r[1] ?? '', format = kind === 'storage_' ? (e.args[0] as TypeE).name : '', access = kind === 'storage_' ? (e.args[1] as TypeE).name : ''
      return { k: 'texture', dim: r[2], array: !!r[3], depth: kind.startsWith('depth'), ms: kind.includes('multi'), format, storage: access,
        e: kind === 'storage_' ? /uint$/.test(format) ? 'u32' : /sint$/.test(format) ? 'i32' : 'f32' : kind.startsWith('depth') ? 'f32' : elem(sub()) }
    }
    return fail(`no type '${n}'`, e.at)
  }
  /** Pointers are only made with '&', so that each one points at something. */
  const stored = (t: Type, at?: Token): Type => t.k === 'ptr' || t.k === 'sampler' || t.k === 'texture' ? fail('this type can\'t be stored', at) : t
  const struct = (n: string): Type => {
    const have = structs.get(n)
    if (have) return have
    const s = m.structs.get(n)!, members: Member[] = []
    let at = 0, align = 1
    for (const x of s.members) {
      const t = stored(type(x.type), s.at), [size, a] = layout(t), al = x.attrs.align ? fixed(x.attrs.align[0]) : a, room = x.attrs.size ? fixed(x.attrs.size[0]) : size
      if (!Number.isInteger(room) || room < size || al < a || !Number.isInteger(Math.log2(al))) fail(`'${x.name}' can't have this size or alignment`, s.at)
      at = up(at, al)
      members.push({ name: x.name, type: t, attrs: x.attrs, offset: at, packed: false, pad: 0 })
      at += room
      align = Math.max(align, al)
    }
    const out: Type & { k: 'struct' } = { k: 'struct', name: n, members, align, size: up(at, align) }
    // A vec3 takes 16 bytes in Metal and 12 in WGSL, so something may sit in its last 4.
    let body = '', end = 0, args: string[] = []
    members.forEach((x, i) => {
      const next = members[i + 1]?.offset ?? out.size
      x.packed = x.type.k === 'vec' && x.type.n === 3 && next < x.offset + native(x.type)[0]
      const [size, a] = x.packed ? [layout(x.type)[0], layout(S(elem(x.type)))[1]] : native(x.type)
      if (up(end, a) < x.offset) body += `  char pad${i}[${x.offset - end}];\n`
      body += `  ${x.packed ? 'packed_' : ''}${name(x.type)} ${x.name}_${x.type.k === 'array' && x.type.n === null ? '[1]' : ''};\n`
      end = x.offset + size
    })
    const [, a] = [0, Math.max(1, ...members.map(x => x.packed ? layout(S(elem(x.type)))[1] : native(x.type)[1]))]
    if (up(end, a) < out.size) body += `  char pad[${out.size - end}];\n`
    const plain = !members.some(x => x.type.k === 'atomic' || x.type.k === 'array' && x.type.n === null)
    if (plain) args = members.map(x => `${name(x.type)} ${x.name}_`)
    structs.set(n, out)
    // Metal's own layout has to come out as WGSL's, or buffers would be read wrong.
    const sized = !hasBool(out) && !members.some(x => x.type.k === 'array' && x.type.n === null)
    declarations.push(`struct ${n}_ {\n${body}};\n` + (sized ? `static_assert(sizeof(${n}_) == ${out.size}, "layout of ${n}");\n` : '') + (plain && members.length ? `${n}_ make_${n}_(${args.join(', ')}) { ${n}_ s; ${members.map(x => `s.${x.name}_ = ${x.name}_;`).join(' ')} return s; }\n` : ''))
    return out
  }
  const fixed = (e: Expr): number => ex(e).cv ?? fail('expected a constant', e.at)

  // Names
  let scopes: Map<string, Value>[] = [new Map()], count = 0
  const find = (n: string) => { for (let i = scopes.length - 1; i >= 0; i--) { const v = scopes[i].get(n); if (v) return v } }
  const declare = (n: string, t: Type, space = '', access = '') => {
    const code = find(n) ? `${n}_${++count}` : n + '_'
    scopes.at(-1)!.set(n, { t, code: () => code, space, access })
    return code
  }
  const global = (n: string, at: Token): Value => {
    const g = m.globals.get(n) ?? fail(`unresolved value '${n}'`, at)
    if (g.kind !== 'var') {
      const given = g.kind === 'override' ? options.constants?.[g.attrs.id ? String(fixed(g.attrs.id[0])) : n] : undefined
      const kept = scopes
      scopes = [new Map()] // what is around the use isn't visible there
      try {
        let v: Value
        if (given !== undefined) { const t = g.type ? type(g.type) : concrete(ex(g.init!)).t; v = { t, cv: +given, code: () => elem(t) === 'bool' ? String(!!given) : literal(+given, elem(t)) } }
        else { if (!g.init) fail(`the constant '${n}' has no value`, at); v = g.type ? to(ex(g.init!), type(g.type), at) : g.kind === 'override' ? concrete(ex(g.init!)) : ex(g.init!) }
        if (v.t.k === 'array') {
          const w = concrete(v)
          if (!constants.has(n)) constants.set(n, `constant ${name(w.t)} ${n}_ = ${w.code('')};\n`)
          return { t: w.t, code: () => n + '_' }
        }
        return v
      } finally { scopes = kept }
    }
    let u = used.get(n)
    if (!u) {
      const t = g.type ? type(g.type) : concrete(ex(g.init!)).t
      used.set(n, u = { g, t: g.space === 'handle' ? t : stored(t, at) })
    }
    const access = g.access || (g.space === 'storage' ? 'read' : 'read_write')
    const code = g.space === 'handle' || g.space === 'private' || u.t.k === 'array' && u.t.n === null ? n + '_' : `(*${n}_)`
    if (open(u.t)) lengths.add(n)
    return { t: u.t, code: () => code, space: g.space, access, bytes: open(u.t) ? `sizes[${n}_at]` : undefined }
  }

  // Values
  const plain = (e: string) => e === 'af' ? 'f32' : e === 'ai' ? 'i32' : e
  const val = (t: Type, code: string, cv?: number): Value => ({ t, code: () => code, cv })
  /** Gives literals their default type. */
  const concrete = (v: Value): Value => { if (!abstract(v.t)) return v; const e = plain(inner(v.t)); return { t: withElem(v.t, e), code: () => v.code(e), cv: v.cv } }
  /** Converts literals to `t`. Everything else has to have that type already, which Metal's compiler checks. */
  const to = (v: Value, t: Type, _at?: Token): Value => abstract(v.t) ? { t: withElem(v.t, inner(t)), code: () => v.code(inner(t)), cv: v.cv } : v
  const common = (vs: Value[]): string => { const e = vs.map(v => inner(v.t)); return e.find(x => x && x[0] !== 'a') ?? (e.includes('af') ? 'af' : 'ai') }
  /** For functions that only take floats. */
  const floats = (vs: Value[]) => { const e = common(vs); return e === 'ai' ? 'af' : e }
  const loaded = (v: Value): Value => v.raw ? { ...v, raw: undefined } : v
  const lvalue = (v: Value) => v.raw ?? v.code('')
  const deref = (v: Value): Value => v.t.k !== 'ptr' ? v : { t: v.t.of, code: v.t.of.k === 'array' && v.t.of.n === null ? v.code : e => `(*${v.code(e)})`, space: v.t.space, access: v.t.access || (v.t.space === 'storage' ? 'read' : ''), bytes: v.bytes }

  const countOf = (v: Value, t: Type & { k: 'array' }, at: Token): string => { const [s, a] = layout(t.of); return `(${v.bytes ?? fail('the length of this array is not known', at)} / ${up(s, a)}u)` }

  const ex = (e: Expr): Value => {
    switch (e.k) {
      case 'paren': { const v = ex(e.e); return { ...v, code: x => `(${v.code(x)})`, raw: v.raw && `(${v.raw})` } }
      case 'bool': return val(S('bool'), String(e.v), +e.v)
      case 'num': {
        const r = /^(0[xX].*?|[^xX]*?)([iuhf]?)$/.exec(e.s)!
        let digits = r[1], suffix = r[2]
        if (/^0x/i.test(e.s) && !/p/i.test(e.s) && (suffix === 'f' || suffix === 'h')) { digits = e.s; suffix = '' }
        const hex = /^0x([\da-f]*)\.?([\da-f]*)(?:p([+-]?\d+))?$/i.exec(digits)
        const v = hex ? parseInt((hex[1] + hex[2]) || '0', 16) * 2 ** (+(hex[3] ?? 0) - 4 * hex[2].length) : Number(digits)
        const t = suffix ? short[suffix] : /[.p]/i.test(digits) || !hex && /e/i.test(digits) ? 'af' : 'ai'
        return { t: S(t), cv: v, code: x => literal(v, t[0] === 'a' ? x : t) }
      }
      case 'value': return e.v
      case 'id': return find(e.name) ?? global(e.name, e.at)
      case 'member': {
        const v = deref(ex(e.e)), t = v.t
        if (t.k === 'struct') {
          const x = t.members.find(x => x.name === e.name) ?? fail(`'${t.name}' has no member '${e.name}'`, e.at), code = `${v.code('')}.${x.name}_`
          return { t: x.type, code: () => x.packed ? `${name(x.type)}(${code})` : code, raw: x.packed ? code : undefined, space: v.space, access: v.access, bytes: open(x.type) ? `(${v.bytes} - ${x.offset}u)` : undefined }
        }
        if (t.k !== 'vec' || !/^([xyzw]{1,4}|[rgba]{1,4})$/.test(e.name)) return fail(`no member '${e.name}'`, e.at)
        const swizzle = e.name.replace(/[rgba]/g, (c: string) => 'xyzw'['rgba'.indexOf(c)])
        return { t: swizzle.length === 1 ? S(t.e) : V(swizzle.length, t.e), code: x => `${swizzle.length === 1 && v.raw || v.code(x)}.${swizzle}`, space: v.space, access: v.access }
      }
      case 'index': {
        const v = deref(ex(e.e)), i = concrete(ex(e.i)), t = v.t
        const of = t.k === 'array' ? t.of : t.k === 'vec' ? S(t.e) : t.k === 'mat' ? V(t.r, t.e) : fail('this has no elements', e.at)
        const n = t.k === 'array' ? t.n : t.k === 'vec' ? t.n : (t as Type & { k: 'mat' }).c
        if (i.cv !== undefined && !(Number.isInteger(i.cv) && i.cv >= 0 && i.cv < (n ?? 2 ** 32))) fail(`the index ${i.cv} is out of bounds`, e.at)
        // A negative index is a large one here, so one comparison is enough.
        const index = i.cv !== undefined ? `${i.cv}u` : `uint(${i.code('')})`
        const at = i.cv !== undefined && n !== null ? index : `min(${index}, ${n === null ? `max(${countOf(v, t as Type & { k: 'array' }, e.at)}, 1u) - 1u` : `${n - 1}u`})`
        return { t: of, code: x => `${v.raw ?? v.code(x)}[${at}]`, space: v.space, access: v.access }
      }
      case 'unary': {
        const v = ex(e.e)
        if (e.op === '*') return deref(v)
        if (e.op === '&') {
          if (v.raw) fail('a pointer to a vec3 that shares its last 4 bytes is not supported', e.at)
          return { t: { k: 'ptr', space: v.space || 'function', access: v.access ?? '', of: v.t }, code: () => v.t.k === 'array' && v.t.n === null ? v.code('') : `(${v.space === 'private' ? `(thread ${name(v.t)}*)` : ''}&${v.code('')})`, bytes: v.bytes }
        }
        const el = inner(v.t), cv = v.cv === undefined ? undefined : e.op === '!' ? +!v.cv : wrap(e.op === '-' ? -v.cv : ~v.cv, el)
        if (e.op === '-' && el === 'i32') return { t: v.t, cv, code: () => cv !== undefined ? literal(cv, el) : `as_type<${name(v.t)}>(0u - as_type<${name(withElem(v.t, 'u32'))}>(${v.code('')}))` }
        return abstract(v.t) && cv !== undefined ? { t: v.t, cv, code: x => literal(cv, x) } : { t: v.t, cv, code: x => `(${e.op}${v.code(x)})` }
      }
      case 'binary': return binary(e.op, ex(e.l), ex(e.r), e.at)
      case 'call': return call(e)
    }
    return fail('unexpected expression', e.at)
  }
  /** Integers with a type wrap around. */
  const wrap = (v: number, e: string) => e === 'i32' ? v | 0 : e === 'u32' ? v >>> 0 : v
  const fold = (op: string, a: number, b: number, e: string): number | undefined => {
    const whole = e === 'ai' || e === 'i32' || e === 'u32', big = (f: (a: bigint, b: bigint) => bigint) => Number.isInteger(a) && Number.isInteger(b) ? wrap(Number(f(BigInt(a), BigInt(b))), e) : undefined
    switch (op) {
      case '+': return wrap(a + b, e); case '-': return wrap(a - b, e); case '*': return whole && e !== 'ai' ? wrap(Math.imul(a, b), e) : a * b
      case '/': return whole ? wrap(Math.trunc(a / b), e) : a / b; case '%': return whole ? wrap(a % b, e) : a % b
      case '<<': return e === 'ai' ? a * 2 ** b : wrap(a << b, e); case '>>': return e === 'u32' ? a >>> b : e === 'i32' ? a >> b : Math.floor(a / 2 ** b)
      case '&': return big((a, b) => a & b); case '|': return big((a, b) => a | b); case '^': return big((a, b) => a ^ b)
      case '==': return +(a === b); case '!=': return +(a !== b); case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b)
      case '&&': return +(a && b); case '||': return +(a || b)
    }
  }
  const binary = (op: string, l: Value, r: Value, at: Token): Value => {
    const compares = /^([=!<>]=|<|>)$/.test(op), shift = op === '<<' || op === '>>'
    const el = shift ? inner(l.t) : common([l, r]), whole = el === 'ai' || el === 'i32' || el === 'u32'
    const divides = whole && (op === '/' || op === '%')
    if (divides && r.cv === 0) fail('division by zero', at)
    if (divides && r.cv === -1 && l.cv === -2147483648 && el === 'i32') fail('the division overflows', at)
    if (shift && r.cv !== undefined && !(r.cv >= 0 && r.cv < 32)) fail(`can't shift by ${r.cv} bits`, at)
    const cv = l.cv !== undefined && r.cv !== undefined ? fold(op, l.cv, r.cv, el) : undefined
    let t: Type
    if (op === '*' && (l.t.k === 'mat' || r.t.k === 'mat'))
      t = l.t.k === 'mat' && r.t.k === 'mat' ? { k: 'mat', c: r.t.c, r: l.t.r, e: el } : l.t.k === 'mat' && r.t.k === 'vec' ? V(l.t.r, el) : r.t.k === 'mat' && l.t.k === 'vec' ? V(r.t.c, el) : withElem(l.t.k === 'mat' ? l.t : r.t, el)
    else t = withElem(r.t.k === 'vec' && !shift ? r.t : l.t, el)
    if (compares) t = withElem(t, 'bool')
    if (abstract(l.t) && abstract(r.t) && cv !== undefined && !shift) return compares ? val(S('bool'), String(!!cv), cv) : { t, cv, code: x => literal(cv, x) }
    // Between literals a comparison still needs a type.
    const e = (x: string) => el[0] !== 'a' ? el : compares ? plain(el) : x
    if (op === '%' && !whole) return { t, cv, code: x => { const n = name(withElem(t, e(x))); return `dm_mod(${n}(${l.code(e(x))}), ${n}(${r.code(e(x))}))` } }
    if (el === 'bool' && (op === '&' || op === '|')) return val(t, `${name(t)}(${l.code('')} ${op} ${r.code('')})`)
    if (cv !== undefined && (el === 'i32' || el === 'u32')) return compares ? val(t, String(!!cv), cv) : val(t, literal(cv, el), cv)
    return { t, cv, code: x => {
      const k = e(x), a = l.code(k), b = r.code(shift ? 'u32' : k), whole = k === 'i32' || k === 'u32'
      if (shift) return `(${a} ${op} ${r.cv !== undefined ? b : `(${b} & 31u)`})`
      if (whole && divides && (r.cv === undefined || r.cv === -1)) { const n = name(withElem(t, k)); return `dm_${op === '/' ? 'div' : 'rem'}(${n}(${a}), ${n}(${b}))` }
      // Metal takes for granted that signed numbers don't overflow, and may drop the check of an index for it.
      if (k === 'i32' && /^[-+*]$/.test(op)) return `as_type<${name(withElem(t, k))}>(as_type<${name(withElem(l.t, 'u32'))}>(${a}) ${op} as_type<${name(withElem(r.t, 'u32'))}>(${b}))`
      return `(${a} ${op} ${b})`
    } }
  }

  const call = (e: Expr): Value => {
    const n: string = e.name, at = e.at
    if (find(n)) fail(`'${n}' is not a function`, at)
    const f = m.fns.get(n)
    if (f) {
      const s = signature(f), given: Value[] = e.args.map((a: Expr) => loaded(ex(a)))
      const args = given.flatMap((a, i) => { const p = s.params[i] ?? none, code = to(a, p).code(''); return p.k === 'ptr' && open(p.of) ? [code, a.bytes ?? fail('the length of this array is not known', at)] : [code] })
      if (given.length !== s.params.length) fail(`'${n}' takes ${s.params.length} arguments`, at)
      if (!done.has(n)) { done.add(n); pending.push(f) }
      return val(s.ret, `${n}_(${args.join(', ')})`)
    }
    if (n === 'bitcast') { const t = type(e.type.args[0] as TypeE); if (t.k !== 'scalar' && t.k !== 'vec') fail('bitcast can\'t give this type', at); const a = concrete(ex(e.args[0])); return val(t, `as_type<${name(t)}>(${a.code('')})`) }
    if (msl[n] || m.structs.has(n) || m.aliases.has(n) || /^(vec[234][fhiu]?|mat[234]x[234][fh]?|array)$/.test(n)) return construct(e)
    const v: Value[] = e.args.map((a: Expr) => loaded(ex(a)))
    if (n.startsWith('texture')) return texture(n, v, at)
    if (n.startsWith('atomic')) {
      const p = v[0].t.k === 'ptr' && v[0].t.of.k === 'atomic' ? v[0].t.of : fail(`${n} needs a pointer to an atomic`, at), t = S(p.e), a = v.slice(1).map(x => to(x, t).code(''))
      if (n === 'atomicLoad') return val(t, `atomic_load_explicit(${v[0].code('')}, memory_order_relaxed)`)
      if (n === 'atomicStore') return val(none, `atomic_store_explicit(${v[0].code('')}, ${a[0]}, memory_order_relaxed)`)
      if (n === 'atomicCompareExchangeWeak') {
        const s = `Exchanged_${p.e}`
        if (!structs.has(s)) {
          structs.set(s, { k: 'struct', name: s, align: 4, size: 8, members: [{ name: 'old_value', type: t, attrs: {}, offset: 0, packed: false, pad: 0 }, { name: 'exchanged', type: S('bool'), attrs: {}, offset: 4, packed: false, pad: 0 }] })
          declarations.push(`struct ${s}_ { ${name(t)} old_value_; bool exchanged_; };\ntemplate <typename A> ${s}_ dm_exchange(A a, ${name(t)} expected, ${name(t)} wanted) { ${s}_ r; r.old_value_ = expected; r.exchanged_ = atomic_compare_exchange_weak_explicit(a, &r.old_value_, wanted, memory_order_relaxed, memory_order_relaxed); return r; }\n`)
        }
        return val(structs.get(s)!, `dm_exchange(${v[0].code('')}, ${a.join(', ')})`)
      }
      return val(t, `atomic_${atomics[n] ?? fail(`no function '${n}'`, at)}_explicit(${v[0].code('')}, ${a[0]}, memory_order_relaxed)`)
    }
    switch (n) {
      case 'select': {
        const el = common([v[0], v[1]]), t = withElem(v[0].t.k === 'vec' ? v[0].t : v[1].t, el), c = v[2]
        if (c.t.k === 'vec') return { t, code: x => { const k = el[0] === 'a' ? x : el; return `select(${v[0].code(k)}, ${v[1].code(k)}, ${c.code('')})` } }
        return { t, code: x => { const k = el[0] === 'a' ? x : el; return `(${c.code('')} ? ${v[1].code(k)} : ${v[0].code(k)})` } }
      }
      case 'all': case 'any': return v[0].t.k === 'vec' ? val(S('bool'), `${n}(${v[0].code('')})`) : v[0]
      case 'arrayLength': {
        const t = v[0].t.k === 'ptr' && v[0].t.of.k === 'array' ? v[0].t.of : fail('arrayLength needs a pointer to an array', at)
        return val(S('u32'), countOf(v[0], t, at))
      }
      case 'workgroupBarrier': return val(none, 'threadgroup_barrier(mem_flags::mem_threadgroup)')
      case 'storageBarrier': return val(none, 'threadgroup_barrier(mem_flags::mem_device)')
      case 'textureBarrier': return val(none, 'threadgroup_barrier(mem_flags::mem_texture)')
      case 'workgroupUniformLoad': {
        const d = deref(v[0]), t = d.t.k === 'atomic' ? S(d.t.e) : d.t
        const load = d.t.k === 'atomic' ? `atomic_load_explicit(${v[0].code('')}, memory_order_relaxed)` : d.code('')
        // A lambda would need a capture, so this is a statement expression.
        return val(t, `({ threadgroup_barrier(mem_flags::mem_threadgroup); ${name(t)} loaded = ${load}; threadgroup_barrier(mem_flags::mem_threadgroup); loaded; })`)
      }
      case 'subgroupElect': return val(S('bool'), 'simd_is_first()')
      case 'subgroupAll': case 'subgroupAny': return val(S('bool'), `simd_${n.slice(8).toLowerCase()}(${v[0].code('')})`)
      case 'subgroupBroadcast': case 'subgroupShuffle': { const a = concrete(v[0]); return val(a.t, `simd_${n.slice(8).toLowerCase()}(${a.code('')}, ushort(${concrete(v[1]).code('')}))`) }
      case 'transpose': { const a = concrete(v[0]), t = a.t as Type & { k: 'mat' }; return val({ ...t, c: t.r, r: t.c }, `transpose(${a.code('')})`) }
      case 'determinant': { const a = concrete(v[0]); return val(S(elem(a.t)), `determinant(${a.code('')})`) }
      case 'refract': { const k = plain(floats(v)); return val(withElem(v[0].t, k), `refract(${v.map(x => x.code(k)).join(', ')})`) }
      case 'ldexp': { const k = plain(floats([v[0]])); return val(withElem(v[0].t, k), `ldexp(${v[0].code(k)}, ${v[1].code('i32')})`) }
      case 'length': case 'distance': case 'dot': {
        const k = plain(n === 'dot' ? common(v) : floats(v)), a = v.map(x => x.code(k))
        if (v[0].t.k !== 'vec') return val(S(k), `abs(${a.join(' - ')})`)
        return val(S(k), `${n === 'dot' && k !== 'f32' && k !== 'f16' ? 'dm_dot' : n}(${a.join(', ')})`)
      }
      case 'dot4U8Packed': return val(S('u32'), `dm_dot(dm_unpack_u8(${v[0].code('u32')}), dm_unpack_u8(${v[1].code('u32')}))`)
      case 'dot4I8Packed': return val(S('i32'), `dm_dot(dm_unpack_i8(${v[0].code('u32')}), dm_unpack_i8(${v[1].code('u32')}))`)
      case 'extractBits': case 'insertBits': {
        const bits = n === 'extractBits' ? 1 : 2, k = plain(common(v.slice(0, bits))), a = v.map((x, i) => x.code(i < bits ? k : 'u32'))
        return val(withElem(v[0].t, k), `${n === 'extractBits' ? 'extract_bits' : 'insert_bits'}(${a.join(', ')})`)
      }
      case 'modf': case 'frexp': {
        const a = concrete(to(v[0], S('f32'))), second: Type = n === 'modf' ? a.t : withElem(a.t, 'i32'), s = `${n}_${name(a.t)}`
        if (!structs.has(s)) {
          const mem = (x: string, t: Type): Member => ({ name: x, type: t, attrs: {}, offset: 0, packed: false, pad: 0 }), whole = n === 'modf' ? 'whole' : 'exp'
          structs.set(s, { k: 'struct', name: s, align: 16, size: 32, members: [mem('fract', a.t), mem(whole, second)] })
          declarations.push(`struct ${s}_ { ${name(a.t)} fract_; ${name(second)} ${whole}_; };\ninline ${s}_ dm_${s}(${name(a.t)} x) { ${s}_ r; r.fract_ = ${n}(x, r.${whole}_); return r; }\n`)
        }
        return val(structs.get(s)!, `dm_${s}(${a.code('')})`)
      }
    }
    if (packs[n]) { const k = n[0] === 'u' ? 'u32' : /I8/.test(n) ? 'i32' : /U8/.test(n) ? 'u32' : 'f32'; return val(packs[n][1], `${packs[n][0]}(${v[0].code(k)})`) }
    const same = alike[n] ?? fail(`unresolved call target '${n}'`, at), el = integers.has(n) || n.startsWith('subgroup') ? common(v) : floats(v)
    const wide = v.find(x => x.t.k === 'vec') ?? v[0], t = withElem(wide.t, el)
    if (el[0] === 'a' && js[n] && v.every(x => x.cv !== undefined)) { const cv = js[n](...v.map(x => x.cv!)); return { t: S(el), cv, code: x => literal(cv, x) } }
    const cv = js[n] && v.every(x => x.cv !== undefined) ? js[n](...v.map(x => x.cv!)) : undefined
    return { t, cv, code: x => { const k = el[0] === 'a' ? x : el; return `${n === 'abs' && k === 'i32' ? 'dm_abs' : same}(${v.map(a => a.code(k)).join(', ')})` } }
  }

  const construct = (e: Expr): Value => {
    let te: TypeE = e.type
    while (m.aliases.has(te.name)) te = m.aliases.get(te.name)!
    const args: Value[] = e.args.map((a: Expr) => loaded(ex(a))), r = /^(?:vec([234])|mat([234])x([234]))$/.exec(te.name)
    let t: Type
    // vec3(...) and array(...) take their type from the arguments.
    if (te.name === 'array' && !te.args.length) { const k = common(args); t = { k: 'array', of: withElem(args[0]?.t ?? fail('array() needs a type', e.at), k), n: args.length } }
    else if (r && !te.args.length) { const k = args.length ? r[2] ? floats(args) : common(args) : 'ai'; t = r[1] ? V(+r[1], k) : { k: 'mat', c: +r[2], r: +r[3], e: k } }
    else t = type(te)
    if (t.k === 'array' && t.n === null) t = { ...t, n: args.length }
    if (!args.length) return { t, cv: t.k === 'scalar' ? 0 : undefined, code: x => { const n = name(abstract(t) ? withElem(t, x) : t); return t.k === 'struct' || t.k === 'array' ? `${n}{}` : `${n}(0)` } }
    if (t.k === 'struct') return val(t, `make_${t.name}_(${args.map((a, i) => to(a, (t as any).members[i]?.type ?? none).code('')).join(', ')})`)
    if (t.k === 'scalar') {
      const a = args[0], k = t.e, cv = a.cv === undefined ? undefined : k === 'bool' ? +!!a.cv : k === 'i32' ? Math.trunc(a.cv) | 0 : k === 'u32' ? Math.trunc(a.cv) >>> 0 : a.cv
      if (abstract(a.t) && cv !== undefined) return val(t, k === 'bool' ? String(!!cv) : literal(cv, k), cv)
      return val(t, `${msl[k]}(${concrete(a).code('')})`, cv)
    }
    return { t, code: x => {
      const full = abstract(t) ? withElem(t, x) : t, k = inner(full), c = args.map(a => abstract(a.t) ? a.code(k) : a.code(''))
      return t.k === 'array' ? `${name(full)}{{${c.join(', ')}}}` : `${name(full)}(${c.join(', ')})`
    } }
  }

  const texture = (n: string, v: Value[], at: Token): Value => {
    let component = ''
    if (n === 'textureGather' && v[0].t.k !== 'texture') component = `, component::${'xyzw'[v.shift()!.cv ?? 0]}`
    const t = v[0].t.k === 'texture' ? v[0].t : fail(`${n} needs a texture`, at), tex = v[0].code(''), dims = t.dim === '1d' ? 1 : t.dim === '3d' ? 3 : 2
    const a = v.slice(1), four = t.depth ? S('f32') : V(4, t.e), i32 = (x: Value) => concrete(x).code('')
    const layer = (x: Value) => `, uint(clamp(int(${i32(x)}), 0, int(${tex}.get_array_size()) - 1))`
    if (n === 'textureDimensions') {
      const l = a[0] ? i32(a[0]) : '', d = ['width', 'height', 'depth'].slice(0, dims).map(x => `${tex}.get_${x}(${l})`)
      return val(dims === 1 ? S('u32') : V(dims, 'u32'), dims === 1 ? d[0] : `uint${dims}(${d.join(', ')})`)
    }
    const counts: Record<string, string> = { textureNumLayers: 'get_array_size', textureNumLevels: 'get_num_mip_levels', textureNumSamples: 'get_num_samples' }
    if (counts[n]) return val(S('u32'), `${tex}.${counts[n]}()`)
    const texel = (x: Value) => `${dims === 1 ? 'uint' : `uint${dims}`}(${i32(x)})`
    if (n === 'textureLoad') {
      const last = a[t.array ? 2 : 1]
      return val(four, `dm_load${t.ms ? '_ms' : dims}${t.array ? 'a' : ''}(${tex}, ${texel(a[0])}${t.array ? `, uint(${i32(a[1])})` : ''}, ${last ? `uint(${i32(last)})` : '0u'})`)
    }
    if (n === 'textureStore') return val(none, `dm_store${dims}${t.array ? 'a' : ''}(${tex}, ${to(a[t.array ? 2 : 1], V(4, t.e)).code('')}, ${texel(a[0])}${t.array ? `, uint(${i32(a[1])})` : ''})`)
    const s = a.shift()!.code(''), uv = a.shift()!.code('f32'), l = t.array ? layer(a.shift()!) : ''
    if (n === 'textureSampleBaseClampToEdge') return val(four, `${tex}.sample(${s}, clamp(${uv}, 0.5f / float2(${tex}.get_width(), ${tex}.get_height()), 1.0f - 0.5f / float2(${tex}.get_width(), ${tex}.get_height())), level(0))`)
    const f = () => a.shift()!.code('f32'), offset = () => a.length ? `, ${a.shift()!.code('i32')}` : ''
    switch (n) {
      case 'textureSample': return val(four, `${tex}.sample(${s}, ${uv}${l}${offset()})`)
      case 'textureSampleLevel': { const x = f(); return val(four, `${tex}.sample(${s}, ${uv}${l}${dims === 1 ? '' : `, level(${t.depth ? `float(${x})` : x})`}${offset()})`) }
      case 'textureSampleBias': return val(four, `${tex}.sample(${s}, ${uv}${l}, bias(${f()})${offset()})`)
      case 'textureSampleGrad': { const x = f(), y = f(); return val(four, `${tex}.sample(${s}, ${uv}${l}, gradient${t.dim === 'cube' ? 'cube' : t.dim}(${x}, ${y})${offset()})`) }
      case 'textureSampleCompare': return val(S('f32'), `${tex}.sample_compare(${s}, ${uv}${l}, ${f()}${offset()})`)
      case 'textureSampleCompareLevel': return val(S('f32'), `${tex}.sample_compare(${s}, ${uv}${l}, ${f()}, level(0)${offset()})`)
      case 'textureGatherCompare': return val(V(4, 'f32'), `${tex}.gather_compare(${s}, ${uv}${l}, ${f()}${offset()})`)
      case 'textureGather': return val(V(4, t.e), `${tex}.gather(${s}, ${uv}${l}${offset() || (component && t.dim !== 'cube' ? ', int2(0)' : '')}${component})`)
    }
    return fail(`unresolved call target '${n}'`, at)
  }

  // Statements
  let ret: Type = none
  const scoped = (f: () => string) => { scopes.push(new Map()); try { return f() } finally { scopes.pop() } }
  const block = (b: Stmt[], pad: string, more = () => '') => scoped(() => `{\n${b.map(s => stmt(s, pad + '  ')).join('')}${more()}${pad}}`)
  const continues = (b: Stmt[]): boolean => b.some(s => s.k === 'continue' || s.k === 'block' && continues(s.body) || s.k === 'if' && (continues(s.a) || !!s.b && continues(s.b)) || s.k === 'switch' && s.cases.some((c: any) => continues(c.body)))
  const local = (s: Stmt): string => {
    if (s.k === 'const') { const v = ex(s.init); if (abstract(v.t) && !s.type) { scopes.at(-1)!.set(s.name, v); return '' } }
    let v = s.init ? loaded(ex(s.init)) : null
    const t = s.type ? type(s.type) : concrete(v!).t
    if (s.k === 'var') stored(t, s.at)
    if (v) v = to(v, t)
    const code = v?.code('')
    const n = declare(s.name, t, s.k === 'var' ? 'function' : '', 'read_write')
    if (v?.cv !== undefined && s.k === 'const') scopes.at(-1)!.get(s.name)!.cv = v.cv
    if (t.k === 'ptr') scopes.at(-1)!.get(s.name)!.bytes = v?.bytes
    return `${name(t)} ${n} = ${code ?? `${name(t)}${t.k === 'array' || t.k === 'struct' ? '{}' : '(0)'}`}`
  }
  const simple = (s: Stmt): string => {
    if (s.k === 'expr') { const v = ex(s.e); return `${v.t.k === 'void' ? '' : '(void)'}${v.code(plain(inner(v.t)))}` }
    if (s.k !== 'assign') return local(s)
    // The left side is evaluated once and first. C++ does neither, so its indexes are kept when a call could tell.
    const kept: string[] = [], l = ex(calls(s.l) || calls(s.r) ? keep(s.l, kept) : s.l), r = loaded(ex(s.r))
    const v = s.op ? binary(s.op, loaded(l), r, s.at) : r, code = `${lvalue(l)} = ${to(v, l.t).code(plain(inner(l.t)))}`
    return kept.length ? `({ ${kept.join(' ')} ${code}; })` : code
  }
  const calls = (e: any): boolean => !!e && typeof e === 'object' && (e.k === 'call' && (m.fns.has(e.name) || e.name.startsWith('atomic')) || [e.e, e.l, e.r, e.i, ...(e.args ?? [])].some(calls))
  const keep = (e: Expr, out: string[]): Expr => {
    if (e.k !== 'index') return e.e ? { ...e, e: keep(e.e, out) } : e
    const base = keep(e.e, out), i = concrete(ex(e.i))
    if (i.cv !== undefined) return { ...e, e: base }
    const n = `at_${++count}`
    out.push(`${name(i.t)} ${n} = ${i.code('')};`)
    return { ...e, e: base, i: { k: 'value', at: e.at, v: val(i.t, n) } }
  }
  const stmt = (s: Stmt, pad: string): string => {
    switch (s.k) {
      case 'nothing': return ''
      case 'block': return `${pad}${block(s.body, pad)}\n`
      case 'if': return `${pad}if (${ex(s.c).code('')}) ${block(s.a, pad)}${s.b ? ` else ${block(s.b, pad)}` : ''}\n`
      case 'while': return `${pad}while (${ex(s.c).code('')}) ${block(s.body, pad)}\n`
      case 'for': return scoped(() => { const a = s.a ? simple(s.a) : '', c = s.c ? ex(s.c).code('') : '', b = s.b ? simple(s.b) : ''; return `${pad}for (${a}; ${c}; ${b}) ${block(s.body, pad)}\n` })
      case 'loop': {
        const last = s.body.at(-1), next: Stmt[] = last?.k === 'continuing' ? last.body : [], body: Stmt[] = next.length ? s.body.slice(0, -1) : s.body
        // At the end of the body the continuing block sees the body's variables. With a continue it has to come first in the next round.
        if (!next.length || !continues(body)) return `${pad}while (true) ${block(body, pad, () => next.length ? `${pad}  ${block(next, pad + '  ')}\n` : '')}\n`
        const n = `again_${++count}`
        return `${pad}{ bool ${n} = false;\n${pad}while (true) { if (${n}) ${block(next, pad + '  ')}\n${pad}  ${n} = true;\n${pad}  ${block(body, pad + '  ')}\n${pad}} }\n`
      }
      case 'breakif': return `${pad}if (${ex(s.c).code('')}) break;\n`
      case 'switch': {
        const v = concrete(ex(s.e))
        return `${pad}switch (${v.code('')}) {\n${s.cases.map((c: any) => `${pad}  ${c.on.map((x: Expr | null) => x ? `case ${to(ex(x), v.t).code('')}:` : 'default:').join(' ')} ${block(c.body, pad + '  ')} break;\n`).join('')}${pad}}\n`
      }
      case 'break': case 'continue': return `${pad}${s.k};\n`
      case 'discard': return `${pad}discard_fragment();\n`
      case 'return': return `${pad}return${s.e ? ' ' + to(loaded(ex(s.e)), ret).code('') : ''};\n`
    }
    const code = simple(s)
    return code ? `${pad}${code};\n` : ''
  }

  const signature = (f: Fn) => {
    let s = signatures.get(f.name)
    if (!s) signatures.set(f.name, s = { params: f.params.map(p => type(p.type)), ret: f.ret ? stored(type(f.ret), f.at) : none })
    return s
  }
  const pending: Fn[] = [entry], lengths = new Set<string>()
  done.add(entry.name)
  while (pending.length) {
    const f = pending.pop()!, s = signature(f)
    scopes = [new Map()]
    const params = f.params.map((p, i) => {
      const t = s.params[i], n = declare(p.name, t), text = `${name(t)} ${n}`
      if (t.k !== 'ptr' || !open(t.of)) return text
      scopes[0].get(p.name)!.bytes = `${n}bytes`
      return `${text}, uint ${n}bytes`
    })
    ret = s.ret
    bodies.push(`  ${name(s.ret)} ${f.name}_(${params.join(', ')}) {\n${f.body.map(x => stmt(x, '    ')).join('')}  }\n`)
  }
  scopes = [new Map()]

  // Resources
  const bindings: Binding[] = [], members: string[] = [], params: string[] = [], sets: string[] = []
  const slots = { buffer: 0, texture: 0, sampler: 0 }
  let zero = ''
  const clear = (code: string, t: Type, depth = 0): string => {
    const atomic = (t: Type): boolean => t.k === 'atomic' || t.k === 'array' && atomic(t.of) || t.k === 'struct' && t.members.some(x => atomic(x.type))
    if (t.k === 'atomic') return `atomic_store_explicit(&${code}, 0, memory_order_relaxed);`
    if (!atomic(t)) return `${code} = ${name(t)}${t.k === 'array' || t.k === 'struct' ? '{}' : '(0)'};`
    if (t.k === 'array') return `for (uint i${depth} = 0; i${depth} < ${t.n}; i${depth}++) { ${clear(`${code}[i${depth}]`, t.of, depth + 1)} }`
    return (t as Type & { k: 'struct' }).members.map(x => clear(`${code}.${x.name}_`, x.type, depth)).join(' ')
  }
  const resources = [...used.entries()].filter(([, u]) => u.g.attrs.group).map(([n, u]) => ({ n, ...u, group: fixed(u.g.attrs.group[0]), binding: fixed(u.g.attrs.binding[0]) })).sort((a, b) => a.group - b.group || a.binding - b.binding)
  for (const { n, g, t, group, binding } of resources) {
    if (t.k === 'texture') {
      const slot = slots.texture++
      members.push(`${name(t)} ${n}_;`); params.push(`${name(t)} ${n}_ [[texture(${slot})]]`); sets.push(`m.${n}_ = ${n}_;`)
      bindings.push({ group, binding, slot, kind: t.storage ? 'storage-texture' : 'texture', size: 0, texture: { dim: t.dim + (t.array ? '-array' : ''), sample: t.depth ? 'depth' : t.e === 'f32' ? 'float' : t.e === 'u32' ? 'uint' : 'sint', multisampled: t.ms, format: t.format, access: t.storage } })
    } else if (t.k === 'sampler') {
      const slot = slots.sampler++
      members.push(`sampler ${n}_;`); params.push(`sampler ${n}_ [[sampler(${slot})]]`); sets.push(`m.${n}_ = ${n}_;`)
      bindings.push({ group, binding, slot, kind: t.compare ? 'comparison' : 'sampler', size: 0 })
    } else {
      const slot = slots.buffer++, access = g.access || 'read', full = `${where(g.space, access)} ${name(t)}`
      if (slot >= SIZES) fail('too many buffers in one entry point', g.at)
      members.push(`${full}* ${n}_;`); params.push(`${full}* ${n}_ [[buffer(${slot})]]`); sets.push(`m.${n}_ = ${n}_;`)
      if (lengths.has(n)) members.push(`enum { ${n}_at = ${slot} };`)
      bindings.push({ group, binding, slot, kind: g.space === 'uniform' ? 'uniform' : access === 'read' ? 'read-only-storage' : 'storage', size: layout(t)[0] })
    }
  }
  const takeSizes = () => { const p = `constant uint* sizes [[buffer(${SIZES})]]`; if (!params.includes(p)) params.push(p) }
  if (lengths.size) { members.push('constant uint* sizes;'); takeSizes(); sets.push('m.sizes = sizes;') }
  let local_ = 0
  for (const [n, { g, t }] of used) {
    if (g.space === 'private') members.push(`${name(t)} ${n}_ = ${g.init ? to(ex(g.init), t).code('') : name(t) + (t.k === 'array' || t.k === 'struct' ? '{}' : '(0)')};`)
    if (g.space === 'workgroup') {
      members.push(`threadgroup ${name(t)}* ${n}_;`); params.push(`threadgroup ${name(t)}& ${n}_ [[threadgroup(${local_++})]]`); sets.push(`m.${n}_ = &${n}_;`)
      zero += `    ${clear(n + '_', t)}\n`
    }
  }
  if (local_) {
    // Metal would have the app give sizes for threadgroup arguments. Declared inside the function they need none.
    const own = params.filter(p => p.startsWith('threadgroup '))
    for (const p of own) params.splice(params.indexOf(p), 1)
    sets.unshift(...own.map(p => p.replace(/^threadgroup (.*)& (\w+) \[\[.*$/, 'threadgroup $1 $2;')))
  }

  // The entry point
  const builtins: Record<string, [string, string]> = { vertex_index: ['uint', 'vertex_id'], instance_index: ['uint', 'instance_id'], front_facing: ['bool', 'front_facing'], sample_index: ['uint', 'sample_id'], sample_mask: ['uint', 'sample_mask'], primitive_index: ['uint', 'primitive_id'],
    local_invocation_id: ['uint3', 'thread_position_in_threadgroup'], local_invocation_index: ['uint', 'thread_index_in_threadgroup'], global_invocation_id: ['uint3', 'thread_position_in_grid'], workgroup_id: ['uint3', 'threadgroup_position_in_grid'],
    num_workgroups: ['uint3', 'threadgroups_per_grid'], subgroup_size: ['uint', 'threads_per_simdgroup'], subgroup_invocation_id: ['uint', 'thread_index_in_simdgroup'], position: ['float4', 'position'] }
  const word = (a: any): string => a?.name ?? ''
  const inputs: string[] = [], before: string[] = [], pass: string[] = []
  const interpolation = (a: Attrs, t: Type) => {
    const how = word(a.interpolate?.[0]), at = word(a.interpolate?.[1])
    if (how === 'flat' || inner(t) === 'i32' || inner(t) === 'u32') return ', flat'
    if (how === 'linear') return `, ${at === 'centroid' ? 'centroid' : at === 'sample' ? 'sample' : 'center'}_no_perspective`
    return at === 'centroid' ? ', centroid_perspective' : at === 'sample' ? ', sample_perspective' : ''
  }
  const builtin = (b: string) => {
    const k = builtins[b] ?? fail(`no input '${b}'`, entry.at)
    if (!params.some(p => p.endsWith(`[[${k[1]}]]`))) params.push(`${k[0]} b_${b} [[${k[1]}]]`)
    return `b_${b}`
  }
  const fetched = new Set<number>()
  /** Reads an attribute, or zeros when the buffer doesn't hold a single element. */
  const attribute = (n: number, t: Type): string => {
    const i = (options.buffers ?? []).findIndex(b => b?.attributes.some(a => a.location === n)), b = options.buffers?.[i], a = b?.attributes.find(a => a.location === n)
    if (!a || !b) return fail(`no vertex buffer has the attribute ${n}`, entry.at)
    if (!fetched.has(i)) {
      fetched.add(i); takeSizes()
      params.push(`const device uchar* v${i} [[buffer(${30 - i})]]`)
      before.push(`uint e${i} = dm_element(${builtin(b.instance ? 'instance_index' : 'vertex_index')}, ${b.stride}u, ${b.last}u, sizes[${30 - i}]);`)
    }
    const [, kind, bits, count, bgra] = a.format === 'unorm10-10-10-2' ? ['', 'unorm', '10', '4', ''] : vertexFormat.exec(a.format)!, c = +(count ?? 1), el = kind === 'uint' ? 'u32' : kind === 'sint' ? 'i32' : 'f32', k = msl[el]
    if ((inner(t) === 'f16' ? 'f32' : inner(t)) !== el) fail(`the attribute ${n} has another type in the shader than ${a.format}`, entry.at)
    const raw = { 8: 'uchar', 10: 'uint', 16: 'ushort', 32: 'uint' }[+bits]!, of = kind === 'float' ? bits === '16' ? 'half' : 'float' : kind[0] === 's' ? raw.slice(1) : raw
    let x = `*(const device ${c > 1 && bits !== '10' ? `packed_${of}${c}` : of}*)(v${i} + e${i} + ${a.offset})`
    x = bits === '10' ? `unpack_unorm10a2_to_float(${x})` : `${k}${c > 1 ? c : ''}(${c > 1 ? `${of}${c}(${x})` : x})`
    if (bits !== '10' && kind === 'unorm') x = `(${x} / ${2 ** +bits - 1}.0f)`
    if (kind === 'snorm') x = `max(${x} / ${2 ** (+bits - 1) - 1}.0f, -1.0f)`
    x = ['', `${k}4(${x}, 0, 0, 1)`, `${k}4(${x}, 0, 1)`, `${k}4(${x}, 1)`, x][c] + (bgra ? '.zyxw' : '')
    return `e${i} == ~0u ? ${name(t)}(0) : ${name(t)}((${x}).${'xyzw'.slice(0, t.k === 'vec' ? t.n : 1)})`
  }
  const input = (a: Attrs, t: Type, to: string) => {
    if (a.location) {
      const n = fixed(a.location[0])
      if (stage === 'vertex') return `${to} = ${attribute(n, t)};`
      inputs.push(`${name(t)} l${n} [[user(loc${n})${interpolation(a, t)}]];`)
      return `${to} = in.l${n};`
    }
    return `${to} = ${builtin(word(a.builtin?.[0]))};`
  }
  signature(entry).params.forEach((t, i) => {
    const p = entry.params[i]
    before.push(`${name(t)} a${i};`)
    if (t.k === 'struct') for (const x of t.members) before.push(input(x.attrs, x.type, `a${i}.${x.name}_`))
    else before.push(input(p.attrs, t, `a${i}`))
    pass.push(`a${i}`)
  })
  if (zero) {
    if (!params.some(p => p.includes('thread_index_in_threadgroup'))) params.push('uint b_local_invocation_index [[thread_index_in_threadgroup]]')
    before.unshift(`if (b_local_invocation_index == 0) {\n${zero}  }\n  threadgroup_barrier(mem_flags::mem_threadgroup);`)
  }
  const outs: string[] = [], after: string[] = []
  let outputs = 0
  const output = (a: Attrs, t: Type, from: string) => {
    if (a.location) {
      const n = fixed(a.location[0])
      const second = a.blend_src ? `, index(${fixed(a.blend_src[0])})` : '', o = a.blend_src ? `l${n}_${fixed(a.blend_src[0])}` : `l${n}`
      outs.push(`${name(t)} ${o} [[${stage === 'vertex' ? `user(loc${n})` : `color(${n})${second}`}]];`); after.push(`o.${o} = ${from};`)
      if (stage === 'fragment') outputs |= 1 << n
      return
    }
    const b = word(a.builtin?.[0])
    const k = b === 'position' ? `float4 p [[position${a.invariant ? ', invariant' : ''}]]` : b === 'frag_depth' ? 'float p [[depth(any)]]' : b === 'sample_mask' ? 'uint s [[sample_mask]]' : fail(`no output '${b}'`, entry.at)
    outs.push(k + ';'); after.push(`o.${b === 'sample_mask' ? 's' : 'p'} = ${from};`)
  }
  const result = signature(entry).ret
  if (result.k === 'struct') for (const x of result.members) output(x.attrs, x.type, `r.${x.name}_`)
  else if (result.k !== 'void') output(entry.retAttrs, result, 'r')
  if (stage === 'vertex' && options.points) { outs.push('float size [[point_size]];'); after.push('o.size = 1.0f;') }
  if (inputs.length) params.unshift('In in [[stage_in]]')

  let code = prelude + declarations.join('') + [...constants.values()].join('')
  if (inputs.length) code += `struct In {\n  ${inputs.join('\n  ')}\n};\n`
  if (outs.length) code += `struct Out {\n  ${outs.join('\n  ')}\n};\n`
  code += `struct Module {\n${members.map(x => `  ${x}\n`).join('')}${bodies.join('')}};\n`
  code += `${stage === 'compute' ? 'kernel' : stage} ${outs.length ? 'Out' : 'void'} dm_main(${params.join(',\n    ')}) {\n  Module m;\n${[...sets, ...before].map(x => `  ${x}\n`).join('')}`
  code += outs.length ? `  auto r = m.${entry.name}_(${pass.join(', ')});\n  Out o;\n${after.map(x => `  ${x}\n`).join('')}  return o;\n}\n` : `  m.${entry.name}_(${pass.join(', ')});\n}\n`
  const workgroup = (entry.attrs.workgroup_size ?? []).map(e => fixed(e))
  return { name: entry.name, stage, code, bindings, size: [slots.buffer, slots.texture, slots.sampler], workgroup: [workgroup[0] ?? 1, workgroup[1] ?? 1, workgroup[2] ?? 1], outputs }
}
