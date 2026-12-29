import type { Tok } from './types.ts'
import { split } from './value.ts'

const SIDES = ['top', 'right', 'bottom', 'left']
const LONGHANDS = new Set([
  'display', 'position', ...SIDES, 'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height', 'box-sizing',
  ...SIDES.flatMap(s => [`margin-${s}`, `padding-${s}`, `border-${s}-width`, `border-${s}-style`, `border-${s}-color`]),
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
  'flex-direction', 'flex-wrap', 'flex-grow', 'flex-basis', 'order', 'align-items', 'align-self', 'justify-content',
  'row-gap', 'column-gap', 'grid-template-columns', 'grid-column-start', 'grid-column-end', 'transform', 'translate', 'overflow-x', 'overflow-y', 'z-index', 'opacity', 'visibility',
  'color', 'background-color', 'background-image', 'box-shadow', 'clip-path', 'pointer-events', 'cursor',
  'font-size', 'font-weight', 'font-family', 'line-height', 'letter-spacing', 'text-align', 'text-decoration-line', 'text-transform', 'white-space', 'list-style-type',
])

/** Left-to-right, top-to-bottom writing only. */
const LOGICAL: Record<string, string> = {
  'inline-start': 'left', 'inline-end': 'right', 'block-start': 'top', 'block-end': 'bottom',
}
const physical = (p: string) => p
  .replace(/^inset-(?=inline-|block-)/, '')
  .replace(/(inline|block)-(start|end)(?!-radius)/, m => LOGICAL[m])
  .replace(/^(min-|max-|)inline-size$/, '$1width').replace(/^(min-|max-|)block-size$/, '$1height')

/** The longhands each shorthand sets. Also the list of shorthands we know. */
const SHORTHANDS: Record<string, string[]> = {
  background: ['background-color', 'background-image'],
  flex: ['flex-grow', 'flex-basis'], 'flex-flow': ['flex-direction', 'flex-wrap'],
  gap: ['row-gap', 'column-gap'], 'grid-gap': ['row-gap', 'column-gap'], overflow: ['overflow-x', 'overflow-y'],
  'grid-column': ['grid-column-start', 'grid-column-end'], 'place-items': ['align-items'], 'place-self': ['align-self'], 'place-content': ['justify-content'],
  'text-decoration': ['text-decoration-line'], 'list-style': ['list-style-type'],
  font: ['font-size', 'font-weight', 'line-height', 'font-family'],
  'border-radius': ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'],
}
const PAIRS: Record<string, string[]> = { '': SIDES, '-inline': ['left', 'right'], '-block': ['top', 'bottom'] }
for (const [axis, sides] of Object.entries(PAIRS)) {
  SHORTHANDS['margin' + axis] = sides.map(s => `margin-${s}`)
  SHORTHANDS['padding' + axis] = sides.map(s => `padding-${s}`)
  SHORTHANDS['inset' + axis] = sides
  for (const k of ['width', 'style', 'color']) SHORTHANDS[`border${axis}-${k}`] = sides.map(s => `border-${s}-${k}`)
  SHORTHANDS['border' + axis] = sides.flatMap(s => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`])
}
for (const s of SIDES) SHORTHANDS['border-' + s] = [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`]

/** The name to store a property under, or '' when nothing here uses it. */
export function known(prop: string): string {
  if (prop.startsWith('--')) return prop
  prop = physical(prop)
  return LONGHANDS.has(prop) || prop in SHORTHANDS ? prop : ''
}

const LINE = new Set(['none', 'hidden', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset'])
const isLength = (t: Tok) => typeof t === 'number' || Array.isArray(t) || t === 'thin' || t === 'medium' || t === 'thick' ||
  (typeof t === 'object' && 'f' in t && /^(calc|min|max|clamp)$/.test(t.f))
const WIDE = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer'])
const UNSET: Tok[] = ['unset']

/** Splits a var-free declaration into longhands. `toks` null means invalid, which CSS treats as unset. */
export function expand(prop: string, toks: Tok[] | null, set: (longhand: string, toks: Tok[]) => void): void {
  const longs = SHORTHANDS[prop]
  if (!longs) return set(prop, toks?.length ? toks : UNSET)
  const all = (t: Tok[]) => { for (const l of longs) set(l, t) }
  if (!toks?.length) return all(UNSET)
  const first = toks[0]
  if (toks.length === 1 && WIDE.has(first as string)) return all(toks)

  if (prop === 'background') {
    const layers = split(toks), last = layers[layers.length - 1]
    set('background-image', toks)
    const c = last.find(t => typeof t === 'object' ? 'c' in t || ('f' in t && !/gradient|url|^calc$/.test(t.f)) : typeof t === 'string' && !POSITION.has(t))
    return set('background-color', [c ?? 'transparent'])
  }
  if (prop === 'flex') {
    const nums = toks.filter(t => typeof t === 'number'), basis = toks.find(t => typeof t !== 'number')
    const keyword = basis === 'none' || basis === 'auto'
    set('flex-grow', [nums[0] ?? (basis === 'none' ? 0 : 1)])
    return set('flex-basis', [keyword ? 'auto' : basis ?? ['px', 0]])
  }
  if (prop === 'flex-flow') {
    set('flex-direction', [toks.find(t => /^(row|column)/.test(t as string)) ?? 'row'])
    return set('flex-wrap', [toks.find(t => /wrap$/.test(t as string)) ?? 'nowrap'])
  }
  if (prop === 'grid-column') {
    const [start, end] = split(toks, '/')
    set(longs[0], start)
    return set(longs[1], end ?? ['auto'])
  }
  if (prop === 'text-decoration') return set(longs[0], toks.filter(t => /^(none|underline|overline|line-through)$/.test(t as string)).concat('none'))
  if (prop === 'list-style') return set(longs[0], [toks.find(t => typeof t === 'string' && t !== 'inside' && t !== 'outside') ?? 'disc'])
  if (prop.startsWith('place-')) return set(longs[0], [toks[prop === 'place-content' && toks.length > 1 ? 1 : 0]])
  if (prop === 'font') {
    const at = toks.findIndex(t => isLength(t) && !(typeof t === 'number'))
    if (at < 0) return
    const slash = toks[at + 1] === '/'
    set('font-size', [toks[at]])
    set('font-weight', [toks.slice(0, at).find(t => typeof t === 'number' || t === 'bold') ?? 400])
    set('line-height', [slash ? toks[at + 2] : 'normal'])
    return set('font-family', toks.slice(at + (slash ? 3 : 1)))
  }
  if (/^border(-(inline|block|top|right|bottom|left))?$/.test(prop)) {
    const style = toks.find(t => LINE.has(t as string)), width = toks.find(isLength)
    const c = toks.find(t => t !== style && t !== width)
    for (const l of longs) set(l, [l.endsWith('width') ? width ?? 'medium' : l.endsWith('style') ? style ?? 'none' : c ?? 'currentcolor'])
    return
  }
  // One to four values, for box sides, corners and pairs. A radius after a slash is dropped.
  const v = split(toks, '/')[0]
  longs.forEach((l, i) => set(l, [longs.length === 4 ? v[i] ?? v[i - 2] ?? first : v[i] ?? first]))
}
const POSITION = new Set(['none', 'center', 'top', 'right', 'bottom', 'left', 'repeat', 'no-repeat', 'repeat-x', 'repeat-y', 'space', 'round',
  'cover', 'contain', 'auto', 'fixed', 'local', 'scroll', 'border-box', 'padding-box', 'content-box', 'text', '/', '*', '+', '-'])
export const longhands = (prop: string) => SHORTHANDS[prop] ?? [prop]
