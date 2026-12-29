/** Turns GLSL ES 1.00 and 3.00 into desktop GLSL 4.10. Lines keep their numbers, so errors point to the right place. */

/** Names desktop GLSL took that ES leaves free. Shaders use them for variables and functions. */
const taken = new Set('sample patch subroutine noperspective buffer shared active filter common partition input output half fixed unsigned superp precise resource atomic_uint double dvec2 dvec3 dvec4 dmat2 dmat3 dmat4 sampler1D sampler1DShadow sampler1DArray sampler2DRect samplerBuffer sampler2DMS samplerCubeArray image1D image2D image3D imageCube fma textureGather textureQueryLod textureQueryLevels interpolateAtCentroid interpolateAtSample interpolateAtOffset bitCount bitfieldExtract findLSB findMSB ldexp frexp'.split(' '))
/** The same for ES 1.00 only: words and functions that came with 3.00. */
const taken100 = new Set('texture textureProj textureLod textureGrad textureSize texelFetch textureOffset flat smooth centroid layout uint uvec2 uvec3 uvec4 round roundEven trunc sinh cosh tanh asinh acosh atanh modf isnan isinf inverse transpose determinant outerProduct case switch default in out'.split(' '))
const renamed = (name: string) => name + '_es'

const es100: Record<string, string> = {
  texture2D: 'texture', textureCube: 'texture', texture2DProj: 'textureProj', texture2DLod: 'textureLod', texture2DProjLod: 'textureProjLod', textureCubeLod: 'textureLod',
  texture2DLodEXT: 'textureLod', texture2DProjLodEXT: 'textureProjLod', textureCubeLodEXT: 'textureLod', texture2DGradEXT: 'textureGrad',
  texture2DProjGradEXT: 'textureProjGrad', textureCubeGradEXT: 'textureGrad', gl_FragDepthEXT: 'gl_FragDepth', gl_FragColor: 'dm_FragColor', gl_FragData: 'dm_FragData',
}
const macros = /^GL_(ES|FRAGMENT_PRECISION_HIGH|OES_\w+|EXT_\w+|WEBGL_\w+|ARB_\w+|ANGLE_\w+)$/

export interface Translated { code: string; /** Changed names, to desktop's. For uniforms, attributes and varyings. */ names: Map<string, string> }

export function translate(source: string, vertex: boolean, webgl2: boolean): Translated {
  // Comments go, but their line breaks stay.
  const src = source.replace(/\/\/(?:\\\n|[^\n])*|\/\*[\s\S]*?\*\//g, c => c[1] === '/' ? '' : ' ' + '\n'.repeat(c.split('\n').length - 1))
  const v300 = /^\s*#\s*version\s+300\s+es\b/.test(src)
  if (v300 && !webgl2) return { code: '#error unsupported shader version 300 es in WebGL 1\n', names: new Map() }
  const names = new Map<string, string>()
  let color = false, data = false
  /** Words whose own names clash, unless ES means the same as desktop there. */
  const word = (w: string, before: string, after: string): string => {
    if (macros.test(w)) return 'DM_' + w.slice(3)
    if (w === '__VERSION__') return v300 ? '300' : '100'
    if (!v300) {
      if (w === 'attribute') return 'in'
      if (w === 'varying') return vertex ? 'out' : 'in'
      if (Object.hasOwn(es100, w)) {
        if (w === 'gl_FragColor') color = true
        if (w === 'gl_FragData') data = true
        return es100[w]
      }
    }
    const parameter = !v300 && (w === 'in' || w === 'out') // of a function
    if (!parameter && (taken.has(w) || !v300 && taken100.has(w)) && !/\.\s*$/.test(before)) { names.set(w, renamed(w)); return renamed(w) }
    return w
  }
  const defined: string[] = []
  const lines = src.split('\n').map(line => {
    const directive = /^\s*#\s*(\w+)/.exec(line)?.[1]
    if (directive === 'version') return ''
    if (directive === 'extension') {
      const m = /extension\s+(\w+)\s*:\s*(\w+)/.exec(line)
      if (m && m[2] !== 'disable') defined.push(m[1])
      return ''
    }
    if (directive === 'pragma') return ''
    let out = '', at = 0
    for (const m of line.matchAll(/[A-Za-z_]\w*/g)) {
      // Not the exponent or suffix of a number.
      if (m.index && /[\d.]/.test(line[m.index - 1]) && /(^|[^\w])(\d+\.?\d*|\.\d+)$/.test(line.slice(0, m.index))) continue
      out += line.slice(at, m.index) + word(m[0], line.slice(0, m.index), line.slice(m.index + m[0].length))
      at = m.index + m[0].length
    }
    return out + line.slice(at)
  })
  let code = lines.join('\n')
  // Precision means nothing on desktop, and 4.10 takes the statement only for some types.
  code = code.replace(/\bprecision\s+(?:lowp|mediump|highp)\s+\w+\s*;/g, s => '\n'.repeat(s.split('\n').length - 1)).replace(/\b(?:lowp|mediump|highp)\b/g, '')
  // "invariant varying" became "invariant out", which is right for a vertex shader. A fragment shader's inputs can't be invariant.
  if (!vertex) code = code.replace(/\binvariant\s+(in\b)/g, '$1').replace(/\binvariant\s+[\w\s,]+;/g, s => '\n'.repeat(s.split('\n').length - 1))
  const known = new Set(['ES', 'FRAGMENT_PRECISION_HIGH', ...defined.map(d => d.slice(3)),
    ...(v300 ? [] : ['OES_standard_derivatives', 'EXT_shader_texture_lod', 'EXT_frag_depth', 'EXT_draw_buffers'])])
  const head = ['#version 410', ...[...known].map(k => `#define DM_${k} 1`)]
  if (color) head.push('layout(location = 0) out vec4 dm_FragColor;')
  if (data) head.push('layout(location = 0) out vec4 dm_FragData[8];')
  return { code: head.join('\n') + `\n#line ${1}\n` + code, names }
}
