import { Features, transform } from 'lightningcss'
import type { CompiledSheet, Decl, Media, Selector, Simple, Tok } from './types.ts'
import { expand, known } from './props.ts'
import { dimension, hasVar, hsl, oklab, oklch, rgba } from './value.ts'

export type { CompiledSheet } from './types.ts'

/** lightningcss's own AST types are unions too wide to be useful here. */
type Node = any

/** Build time only. The result is plain JSON for createStyler. */
export function compileCss(css: string, filename = 'style.css'): CompiledSheet {
  const flat = transform({ filename, code: Buffer.from(asCustomProperties(css)), include: Features.Nesting, errorRecovery: true }).code.toString()
  const sheet: CompiledSheet = { layers: [], media: [], blocks: [], rules: [], props: {} }
  const mediaIds = new Map<string, number>()
  let anonymous = 0

  const layer = (path: string[]) => {
    for (let i = 1; i <= path.length; i++) {
      const name = path.slice(0, i).join('.')
      if (!sheet.layers.includes(name)) sheet.layers.push(name)
    }
    return sheet.layers.indexOf(path.join('.'))
  }

  const walk = (rules: Node[], path: string[], media: Media[]) => {
    for (const { type, value } of rules) {
      if (type === 'layer-statement') for (const n of value.names) layer([...path, ...n])
      else if (type === 'layer-block') {
        const inner = [...path, ...(value.name ?? [`${filename}#${anonymous++}`])]
        layer(inner)
        walk(value.rules, inner, media)
      } else if (type === 'media') {
        const m = or(value.query.mediaQueries.map(mediaQuery))
        if (m !== false) walk(value.rules, path, m === true ? media : [...media, m])
      } else if (type === 'supports') {
        if (supports(value.condition)) walk(value.rules, path, media)
      } else if (type === 'property') {
        sheet.props[value.name] = [value.inherits, value.initialValue ? tokens(value.initialValue.value) : null]
      } else if (type === 'style') {
        const selectors = value.selectors.map(selector).filter(Boolean) as Selector[]
        const block = { n: declarations(value.declarations.declarations), i: declarations(value.declarations.importantDeclarations) }
        if (!selectors.length || !(block.n.length + block.i.length)) continue
        let m = -1
        if (media.length) {
          const cond: Media = media.length === 1 ? media[0] : ['and', ...media], key = JSON.stringify(cond)
          if (!mediaIds.has(key)) mediaIds.set(key, sheet.media.push(cond) - 1)
          m = mediaIds.get(key)!
        }
        const b = sheet.blocks.push(block) - 1
        for (const s of selectors) sheet.rules.push([s, specificity(s), path.length ? layer(path) : -1, m, b])
      }
    }
  }
  transform({
    filename, code: Buffer.from(flat), errorRecovery: true,
    visitor: { StyleSheet(s: Node) { walk(s.rules, [], []) } },
  })
  return sheet
}

/**
 * lightningcss returns a different AST for every property, and raw tokens when there is a var().
 * Renaming `width` to `--_width` makes it return the same typed tokens for all of them,
 * and keeps it from merging declarations, which loses a `translate` before a `transform`.
 */
function asCustomProperties(css: string): string {
  let out = '', from = 0, depth = 0
  const blocks: string[] = []
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (ch === '\\') i++
    else if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2) + 2
      if (end < 2) break
      css = css.slice(0, i) + ' ' + css.slice(end)
    }
    else if (ch === '"' || ch === "'") { while (css[++i] !== ch) if (css[i] === '\\') i++ }
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && (ch === '{' || ch === ';' || ch === '}')) {
      const text = css.slice(from, i), name = /^\s*(@[\w-]+)?/.exec(text)![1] ?? 'style'
      if (ch === '{') { blocks.push(/^@(media|supports|layer)/.test(name) && blocks.includes('style') ? 'style' : name); out += text }
      else {
        const block = blocks[blocks.length - 1]
        if (block === 'style') out += text.replace(/^(\s*)([a-z-][\w-]*)\s*:/i, (all, space, prop) => prop.startsWith('--') ? all : `${space}--_${prop.toLowerCase()}:`)
        else out += block === '@property' ? text.replace(/^(\s*syntax:).*/s, '$1 "*"') : text
        if (ch === '}') blocks.pop()
      }
      out += ch
      from = i + 1
    }
  }
  return out + css.slice(from)
}

function declarations(list: Node[]): Decl[] {
  const out: Decl[] = []
  for (const { value } of list) {
    const name: string = value.name
    const prop = known(name.startsWith('--_') ? name.slice(3) : name)
    if (!prop) continue
    const toks = tokens(value.value)
    if (prop.startsWith('--')) out.push([prop, toks])
    else if (hasVar(toks)) out.push([prop, toks, 1])
    else expand(prop, toks, (l, t) => out.push([l, t]))
  }
  return out
}

function tokens(list: Node[]): Tok[] {
  const stack: Tok[][] = [[]]
  for (const { type, value: v } of list) {
    const out = stack[stack.length - 1]
    if (type === 'length') out.push(dimension(v.unit, round(v.value)))
    else if (type === 'angle') out.push(dimension(v.type, round(v.value)))
    else if (type === 'color') out.push(typedColor(v))
    else if (type === 'unresolved-color') {
      out.push(v.type === 'light-dark' ? { f: 'light-dark', a: [...tokens(v.light), ',', ...tokens(v.dark)] }
        : v.type === 'hsl' ? { f: 'hsl', a: [v.h, ['%', v.s * 100], ['%', v.l * 100], '/', ...tokens(v.alpha)] }
        : { f: 'rgb', a: [v.r, v.g, v.b, '/', ...tokens(v.alpha)] })
    } else if (type === 'var') out.push(v.fallback ? { v: v.name.ident, d: tokens(v.fallback) } : { v: v.name.ident })
    else if (type === 'env') out.push(['px', 0])
    else if (type === 'function') out.push({ f: v.name.toLowerCase(), a: tokens(v.arguments) })
    else if (type === 'url') out.push({ f: 'url', a: [] })
    else if (type === 'dashed-ident') out.push(v)
    else if (type === 'token') {
      if (v.type === 'number') out.push(round(v.value))
      else if (v.type === 'percentage') out.push(['%', round(v.value * 100)])
      else if (v.type === 'dimension') out.push(dimension(v.unit, round(v.value)))
      else if (v.type === 'ident') out.push(v.value.toLowerCase())
      else if (v.type === 'string') out.push('"' + v.value)
      else if (v.type === 'comma') out.push(',')
      else if (v.type === 'delim') out.push(v.value)
      else if (v.type === 'parenthesis-block') { const a: Tok[] = []; out.push({ f: '', a }); stack.push(a) }
      else if (v.type === 'close-parenthesis' && stack.length > 1) stack.pop()
    }
  }
  return stack[0]
}
/** lightningcss stores numbers as 32-bit floats */
const round = (n: number) => +n.toPrecision(7)

function typedColor(v: Node): Tok {
  const n = (x: number) => Number.isNaN(x) || x == null ? 0 : x
  switch (v.type) {
    case 'currentcolor': return 'currentcolor'
    case 'rgb': return { c: rgba(v.r, v.g, v.b, v.alpha) }
    case 'srgb': return { c: rgba(n(v.r) * 255, n(v.g) * 255, n(v.b) * 255, v.alpha) }
    case 'hsl': return { c: hsl(n(v.h), n(v.s), n(v.l), v.alpha) }
    case 'oklab': return { c: oklab(n(v.l), n(v.a), n(v.b), v.alpha) }
    case 'oklch': return { c: oklch(n(v.l), n(v.c), n(v.h), v.alpha) }
    case 'light-dark': return { f: 'light-dark', a: [typedColor(v.light), ',', typedColor(v.dark)] }
  }
  return { f: v.type, a: [] } // lab, lch, color(): not supported, so invalid
}

// ---- selectors ----

const NTH: Record<string, [number, number, boolean, boolean][]> = {
  'first-child': [[0, 1, false, false]], 'last-child': [[0, 1, true, false]], 'only-child': [[0, 1, false, false], [0, 1, true, false]],
  'first-of-type': [[0, 1, false, true]], 'last-of-type': [[0, 1, true, true]], 'only-of-type': [[0, 1, false, true], [0, 1, true, true]],
}
const OPERATORS: Record<string, string> = { equal: '=', includes: '~=', 'dash-match': '|=', prefix: '^=', substring: '*=', suffix: '$=' }

/** null for ::before, ::selection and the like, which have no element to style. */
function selector(parts: Node[]): Selector | null {
  const out: Selector = { parts: [[]], comb: [] }
  for (const p of parts) {
    const now = out.parts[0]
    if (p.type === 'combinator') {
      const c = ({ child: '>', descendant: ' ', 'next-sibling': '+', 'later-sibling': '~' } as Record<string, string>)[p.value]
      if (!c) return null
      out.parts.unshift([])
      out.comb.unshift(c)
    } else if (p.type === 'pseudo-element') return null
    else if (p.type === 'type') now.push(['tag', p.name.toLowerCase()])
    else if (p.type === 'class' || p.type === 'id') now.push([p.type, p.name])
    else if (p.type === 'attribute') {
      const o = p.operation
      now.push(['attr', p.name, o ? OPERATORS[o.operator] : '', o?.value ?? '', /insensitive/.test(o?.caseSensitivity ?? '') && !/^html/.test(o.caseSensitivity) || p.name === 'type'])
    } else if (p.type === 'pseudo-class') now.push(...pseudo(p))
    else if (p.type !== 'universal') now.push(['never'])
  }
  return out
}

function pseudo(p: Node): Simple[] {
  const k: string = p.kind
  if (NTH[k]) return NTH[k].map(n => ['nth', ...n])
  if (/^nth-/.test(k) && !p.of) return [['nth', p.a, p.b, k.includes('last'), k.endsWith('of-type')]]
  if (k === 'is' || k === 'where' || k === 'not' || k === 'any') {
    const list = p.selectors.map(selector).filter(Boolean) as Selector[]
    return [[k === 'any' ? 'is' : k, list]]
  }
  if (k === 'hover' || k === 'root' || k === 'empty') return [[k]]
  if (k === 'disabled' || k === 'checked') return [['attr', k, '', '', false]]
  if (k === 'enabled') return [['not', [{ parts: [[['attr', 'disabled', '', '', false]]], comb: [] }]]]
  if (k === 'link' || k === 'any-link') return [['attr', 'href', '', '', false]]
  return [['never']] // :focus, :active, :visited, :host, vendor states
}

function specificity(s: Selector): number { return s.parts.flat().reduce((sum, x) => sum + weigh(x), 0) }
function weigh(x: Simple): number {
  switch (x[0]) {
    case 'id': return 1e6
    case 'tag': return 1
    case 'where': return 0
    case 'is': case 'not': return Math.max(0, ...x[1].map(specificity))
    default: return 1e3
  }
}

// ---- conditions ----

const or = (list: Media[]): Media => list.some(m => m === true) ? true
  : (list = list.filter(m => m !== false)).length ? list.length === 1 ? list[0] : ['or', ...list] : false

function mediaQuery(q: Node): Media {
  const type = q.mediaType === 'all' || q.mediaType === 'screen'
  const m: Media = !type ? false : q.condition ? mediaCondition(q.condition) : true
  return q.qualifier === 'not' ? typeof m === 'boolean' ? !m : ['not', m] : m
}
function mediaCondition(c: Node): Media {
  if (c.type === 'not') return ['not', mediaCondition(c.value)]
  if (c.type === 'operation') return [c.operator, ...c.conditions.map(mediaCondition)] as Media
  if (c.type !== 'feature') return false
  const f = c.value
  const px = (v: Node) => v.type === 'length' ? (([u, n]) => u === 'px' ? n : n * 16)(dimension(v.value.value.unit, v.value.value.value) as [string, number]) : v.value
  const compare = (op: string, v: Node, flip = false): Media => {
    const sign = ({ equal: '=', 'greater-than': '>', 'greater-than-equal': '>=', 'less-than': '<', 'less-than-equal': '<=' } as Record<string, string>)[op]
    return [f.name, flip ? sign.replace(/[<>]/, s => s === '<' ? '>' : '<') : sign, px(v)] as Media
  }
  if (f.name === 'width' || f.name === 'height') {
    if (f.type === 'range') return compare(f.operator, f.value)
    if (f.type === 'plain') return compare('equal', f.value)
    if (f.type === 'interval') return ['and', compare(f.startOperator, f.start, true), compare(f.endOperator, f.end)]
    return true
  }
  const v = f.value?.value
  if (f.name === 'prefers-color-scheme') return v === 'dark' ? ['dark'] : ['not', ['dark']]
  if (f.name === 'hover' || f.name === 'any-hover') return v === 'none' ? ['not', ['hover']] : ['hover']
  if (f.name === 'orientation') return v === 'portrait' ? ['portrait'] : ['not', ['portrait']]
  if (f.name === 'pointer' || f.name === 'any-pointer') return v === 'fine' || f.type === 'boolean'
  return v === 'no-preference' // prefers-reduced-motion and the like
}

function supports(c: Node): boolean {
  if (c.type === 'and') return c.value.every(supports)
  if (c.type === 'or') return c.value.some(supports)
  if (c.type === 'not') return !supports(c.value)
  if (c.type !== 'declaration') return false
  const name = typeof c.propertyId === 'string' ? c.propertyId : c.propertyId.property
  const prefixed = c.propertyId.vendorPrefix?.length && !c.propertyId.vendorPrefix.includes('none')
  return !prefixed && known(name === 'custom' ? c.propertyId.name ?? '' : name) !== '' && !/\bfrom\b/.test(c.value)
}
