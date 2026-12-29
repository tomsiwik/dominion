import type { Box, CompiledSheet, Decl, Display, Env, Media, Native, Selector, Simple, StyleElement, Tok } from './types.ts'
import { read, test, usesHover } from './match.ts'
import { native } from './native.ts'
import { expand, known, longhands } from './props.ts'
import { color, type Context, length, substitute, tokenize } from './value.ts'
import ua from './ua.ts'

export type { Box, CompiledSheet, Display, Env, Native, StyleElement } from './types.ts'

type Vars = Record<string, Tok[]>
interface Rule { sel: Selector; hover: boolean; media: number; decls: Decl[]; important: Decl[]; rank: number; importantRank: number; keys: number[] }
/** One per (tag, class, attributes, style) under a parent. `rules` are the ones whose match depends on siblings. */
interface Entry { c: Computed | null; rules: Rule[] | null; byMatch: Map<string, Computed> | null }

/** Treat as opaque outside this package, apart from `display`. */
export class Computed {
  display: Display = 'inline'
  tag = ''
  // Inherited
  vars!: Vars
  rem = 16; fs = 16; fw = 400; fg = 0x000000ff
  /** A factor of the font size, or points when `lhPoints`. 0 is "normal". */
  lh = 0; lhPoints = false
  /** Letter spacing in points */
  ls = 0
  mono = false; serif = false; ta = ''; transform = ''; ws = ''; list = 'disc'; cursor = ''
  hidden = false; inert = false; underline = false
  /** Longhands that are not inherited, without var() */
  raw: Record<string, Tok[]> = {}
  hover: Computed | null = null
  /** An !important rule matched, so inline style does not always win. */
  important = false
  // Caches
  kids: Map<string, Entry> | null = null
  /** Results for this element with an inline style on top, by its text */
  styled: Map<string, Computed> | null = null
  box: Box | null = null
  out: Native | null = null
  outs: Map<string, Native> | null = null
}

export interface Styler {
  setEnv(partial: Partial<Env>): boolean
  addSheet(sheet: CompiledSheet): void
  compute(el: StyleElement, parent: Computed | null): Computed
  toNative(c: Computed, box: Box): Native
  rootBox(): Box
}

/** Attributes that act as styles. */
const SIZED = /^(img|svg|canvas|video)$/

export function createStyler(sheets: CompiledSheet[], initial: Env): Styler {
  const env = { ...initial }
  const all: CompiledSheet[] = [ua as unknown as CompiledSheet, ...sheets]
  const byId = new Map<string, Rule[]>(), byClass = new Map<string, Rule[]>(), byTag = new Map<string, Rule[]>()
  let universal: Rule[] = []
  /** Properties some rule sets to `inherit` although they do not inherit by themselves */
  const readsParent = new Set<string>()
  let medias: Media[] = [], active: boolean[] = []
  const props: CompiledSheet['props'] = Object.create(null)
  /** Ids and classes that selectors mention. The others make no difference, so they stay out of the cache key. */
  const ids = new Set<string>(), classes = new Set<string>(), classKeys = new Map<string, string>()
  const attrs = new Map<string, Set<string>>() // tag, '*' or ':root' to attribute names
  let roots = new Map<string, Entry>()
  const cx: Context = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false }

  function applyEnv(): boolean {
    const flip = cx.dark !== env.dark || (cx.usedViewport && (cx.vw !== env.width || cx.vh !== env.height))
    cx.vw = env.width; cx.vh = env.height; cx.dark = env.dark
    const next = medias.map(m => evaluate(m, env))
    const stale = flip || next.some((v, i) => v !== active[i])
    active = next
    if (stale) { roots = new Map(); cx.usedViewport = false }
    return stale
  }

  function index() {
    const order = layerOrder(all.slice(1).flatMap(s => s.layers))
    const rules: { r: Rule; layer: number; spec: number; key: Rule[][] }[] = []
    byId.clear(); byClass.clear(); byTag.clear(); attrs.clear()
    ids.clear(); classes.clear(); classKeys.clear()
    universal = []; medias = []; active = []
    const bucket = (m: Map<string, Rule[]>, k: string) => m.get(k) ?? (m.set(k, []), m.get(k)!)
    all.forEach((sheet, n) => {
      const offset = medias.length
      medias.push(...sheet.media)
      Object.assign(props, sheet.props)
      for (const b of sheet.blocks) for (const d of [...b.n, ...b.i]) if (d[1].includes('inherit')) for (const l of longhands(d[0])) readsParent.add(l)
      for (const [sel, spec, layer, media, block] of sheet.rules) {
        const b = sheet.blocks[block]
        const r: Rule = { sel, hover: usesHover(sel), media: media < 0 ? -1 : media + offset, decls: b.n, important: b.i, rank: 0, importantRank: 0, keys: [] }
        rules.push({ r, spec, layer: n === 0 ? -1 : layer < 0 ? order.size : order.get(sheet.layers[layer])!, key: [] })
        const parts = sel.parts[0], find = (k: string) => parts.find(x => x[0] === k)?.[1] as string
        const id = find('id'), cls = find('class'), tag = find('tag')
        ;(id ? bucket(byId, id) : cls ? bucket(byClass, cls) : tag ? bucket(byTag, tag) : universal).push(r)
        collectAttributes(sel, '*')
      }
    })
    // Array.sort is stable, so rules that tie keep their order.
    rules.sort((a, b) => a.layer - b.layer || a.spec - b.spec).forEach((x, i) => { x.r.rank = i })
    rules.sort((a, b) => b.layer - a.layer || a.spec - b.spec).forEach((x, i) => { x.r.importantRank = i })
    roots = new Map()
    applyEnv()
  }

  function collectAttributes(s: Selector, outer: string) {
    for (const part of s.parts) {
      const tag = part.find(x => x[0] === 'tag')?.[1] as string ?? (part.some(x => x[0] === 'root') ? ':root' : part === s.parts[0] ? outer : '*')
      for (const x of part as Simple[]) {
        if (x[0] === 'attr') (attrs.get(tag) ?? attrs.set(tag, new Set()).get(tag)!).add(x[1])
        if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not') for (const inner of x[1]) collectAttributes(inner, tag)
        if (x[0] === 'id') ids.add(x[1])
        if (x[0] === 'class') classes.add(x[1])
      }
    }
  }

  function classKey(name: string): string {
    let k = classKeys.get(name)
    if (k === undefined) {
      if (classKeys.size > 5000) classKeys.clear()
      classKeys.set(name, k = name.split(/\s+/).filter(c => classes.has(c)).join(' '))
    }
    return k
  }

  function keyOf(el: StyleElement, parent: Computed | null): string {
    const tag = el.localName
    let key = tag + '\n' + classKey(el.className)
    if (el.id && ids.has(el.id)) key += '\n#' + el.id
    const add = (names: Iterable<string> | undefined) => {
      if (names) for (const n of names) {
        const v = read(el, n)
        if (v !== null && v !== undefined) key += '\n' + n + '=' + v
      }
    }
    add(attrs.get('*'))
    add(attrs.get(tag))
    if (!parent) add(attrs.get(':root'))
    if (SIZED.test(tag)) add(['width', 'height'])
    return key
  }

  function compute(el: StyleElement, parent: Computed | null): Computed {
    const text = el.style ? inline(el.style) : ''
    if (!text) return lookup(el, parent, '')
    const base = lookup(el, parent, '')
    const seen = base.styled?.get(text)
    if (seen) return seen
    const c = withInline(base, text) ?? lookup(el, parent, text)
    if (!base.styled || base.styled.size > 5000) base.styled = new Map() // inline styles that never repeat
    base.styled.set(text, c)
    return c
  }

  /**
   * The usual inline style (a size, an offset, a background) changes nothing that children can see.
   * Then the result is a copy with those properties replaced, and it keeps the same children cache.
   */
  function withInline(base: Computed, text: string): Computed | null {
    if (base.important || text.includes('var(')) return null
    const raw: Record<string, Tok[]> = {}
    for (const [name, toks] of declarations(text)) {
      if (SEEN_BY_CHILDREN.test(name) || toks.length === 1 && WIDE.test(String(toks[0]))) return null
      expand(name, toks, (l, t) => { raw[l] = t })
    }
    for (const l in raw) if (readsParent.has(l)) return null
    base.kids ??= new Map()
    const copy = (c: Computed) => Object.assign(new Computed(), c, { raw: { ...c.raw, ...raw }, styled: null, box: null, out: null, outs: null })
    const c = copy(base)
    if (base.hover) c.hover = copy(base.hover)
    return c
  }

  function lookup(el: StyleElement, parent: Computed | null, style: string): Computed {
    const kids = parent ? parent.kids ??= new Map() : roots
    const key = keyOf(el, parent) + style
    let e = kids.get(key)
    if (e?.c) return e.c
    if (!e) {
      const [sure, maybe] = candidates(el)
      e = { c: null, rules: maybe.length ? maybe : null, byMatch: maybe.length ? new Map() : null }
      if (kids.size > 5000) kids.clear()
      kids.set(key, e)
      if (!e.rules) return e.c = resolve(el, parent, sure, style)
    }
    // Sibling rules: the set that matches now picks the result.
    let mask = ''
    for (const r of e.rules!) mask += test(el, r.sel, false, false) + (r.hover ? test(el, r.sel, true, false) * 2 : 0)
    let c = e.byMatch!.get(mask)
    if (!c) {
      const [sure, maybe] = candidates(el)
      e.byMatch!.set(mask, c = resolve(el, parent, [...sure, ...maybe.filter(r => test(el, r.sel, false, false) || (r.hover && test(el, r.sel, true, false)))], style))
    }
    return c
  }

  /** Rules that match every element with this key, hovered or not, and rules that depend on siblings. */
  function candidates(el: StyleElement): [Rule[], Rule[]] {
    const sure: Rule[] = [], maybe: Rule[] = []
    const take = (list: Rule[] | undefined) => {
      if (list) for (const r of list) {
        if (r.media >= 0 && !active[r.media]) continue
        const a = test(el, r.sel, false, true), b = r.hover ? test(el, r.sel, true, true) : 0
        if (a === 2 || b === 2) maybe.push(r)
        else if (a || b) sure.push(r)
      }
    }
    take(universal)
    take(byTag.get(el.localName))
    if (el.id) take(byId.get(el.id))
    if (el.className) for (const c of new Set(el.className.split(/\s+/))) take(byClass.get(c))
    return [sure, maybe]
  }

  function resolve(el: StyleElement, parent: Computed | null, rules: Rule[], style: string): Computed {
    const hovers = rules.some(r => r.hover)
    const c = cascade(el, parent, hovers ? rules.filter(r => !r.hover || test(el, r.sel, false, false)) : rules, style)
    if (hovers) c.hover = cascade(el, parent, rules.filter(r => !r.hover || test(el, r.sel, true, false)), style)
    return c
  }

  function cascade(el: StyleElement, parent: Computed | null, rules: Rule[], style: string): Computed {
    const blocks: Decl[][] = []
    if (SIZED.test(el.localName)) {
      const hints: Decl[] = []
      for (const n of ['width', 'height']) {
        const v = el.getAttribute(n)
        if (v && parseFloat(v) >= 0) hints.push([n, tokenize(/%$/.test(v) ? v : parseFloat(v) + 'px')])
      }
      blocks.push(hints)
    }
    for (const r of rules.sort((a, b) => a.rank - b.rank)) blocks.push(r.decls)
    if (style) blocks.push(declarations(style))
    const important = rules.filter(r => r.important.length)
    for (const r of important.sort((a, b) => a.importantRank - b.importantRank)) blocks.push(r.important)

    const own: Vars = Object.create(null)
    let some = false
    for (const b of blocks) for (const d of b) if (d[0].startsWith('--')) { own[d[0]] = d[1]; some = true }

    // Variables, resolved on first use. A variable that needs itself is invalid.
    const done = new Map<string, Tok[] | null>(), busy = new Set<string>()
    const inherited = parent?.vars
    const get = (name: string): Tok[] | null => {
      const seen = done.get(name)
      if (seen !== undefined) return seen
      if (busy.has(name)) { cyclic.add(name); return null }
      const reg = props[name], fallback = reg?.[1] ?? null
      const up = () => (!reg || reg[0]) && inherited?.[name] || fallback
      const toks = own[name]
      let v: Tok[] | null
      if (!toks) v = up()
      else if (toks.length === 1 && typeof toks[0] === 'string' && WIDE.test(toks[0])) v = toks[0] === 'initial' ? fallback : toks[0] === 'inherit' ? inherited?.[name] ?? fallback : up()
      else {
        busy.add(name)
        v = substitute(toks, get)
        busy.delete(name)
        if (cyclic.has(name)) v = null
        v ??= reg ? up() : null
      }
      done.set(name, v)
      return v
    }
    const cyclic = new Set<string>()

    const raw: Record<string, Tok[]> = {}
    const set = (l: string, t: Tok[]) => { raw[l] = t }
    for (const b of blocks) for (const d of b) {
      if (d[2]) expand(d[0], substitute(d[1], get), set)
      else if (!d[0].startsWith('--')) raw[d[0]] = d[1]
    }

    const c = new Computed()
    c.tag = el.localName
    c.important = important.length > 0
    c.vars = inherited ?? Object.create(null)
    if (some) {
      c.vars = Object.create(c.vars)
      for (const name in own) if (!props[name] || props[name][0]) c.vars[name] = get(name) as Tok[]
    }
    fill(c, raw, parent)
    return c
  }

  /** Font, color and the other inherited properties. The rest stays in `raw` until toNative knows the box. */
  function fill(c: Computed, raw: Record<string, Tok[]>, parent: Computed | null) {
    const p = parent ?? DEFAULTS
    // An inherited property's value: undefined to inherit, null for its initial value.
    const own = (name: string): Tok | null | undefined => {
      const t = raw[name]?.[0]
      delete raw[name]
      return t === 'inherit' || t === 'unset' || t === 'revert' || t === 'revert-layer' ? undefined : t === 'initial' ? null : t
    }
    for (const k in raw) {
      const t = raw[k][0]
      if (raw[k].length === 1 && typeof t === 'string' && WIDE.test(t) && !INHERITED.has(k)) {
        if (t === 'inherit' && parent?.raw[k]) raw[k] = parent.raw[k]
        else delete raw[k]
      }
    }
    const pick = <T>(name: string, up: T, first: T, parse: (t: Tok) => T | undefined): T => {
      const t = own(name)
      return t === undefined ? up : t === null ? first : parse(t) ?? up
    }
    cx.fs = p.fs; cx.rem = p.rem; cx.pct = p.fs
    c.fs = pick('font-size', p.fs, 16, t => {
      if (typeof t === 'string') return t === 'smaller' ? p.fs / 1.2 : t === 'larger' ? p.fs * 1.2 : FONT_SIZES[t]
      const n = length(t, cx)
      return n >= 0 ? n : undefined
    })
    c.rem = parent ? p.rem : c.fs
    cx.fs = c.fs; cx.rem = c.rem; cx.pct = c.fs
    c.fw = pick('font-weight', p.fw, 400, t => t === 'bold' ? 700 : t === 'normal' ? 400 : t === 'bolder' ? p.fw < 350 ? 400 : p.fw < 550 ? 700 : 900
      : t === 'lighter' ? p.fw < 550 ? 100 : p.fw < 750 ? 400 : 700 : length(t, cx) || undefined)
    c.fg = pick('color', p.fg, DEFAULTS.fg, t => { const v = color(t, p.fg, cx); return Number.isNaN(v) ? undefined : v })
    c.lhPoints = p.lhPoints
    c.lh = pick('line-height', p.lh, 0, t => {
      const n = t === 'normal' ? 0 : length(t, cx)
      if (Number.isNaN(n)) return undefined
      c.lhPoints = !unitless(t)
      return n
    })
    c.ls = pick('letter-spacing', p.ls, 0, t => t === 'normal' ? 0 : length(t, cx))
    if (Number.isNaN(c.ls)) c.ls = p.ls
    const family = raw['font-family']
    const inherits = own('font-family') === undefined
    c.mono = inherits ? p.mono : /mono|courier|consolas|menlo/i.test(String(family[0]))
    c.serif = inherits ? p.serif : !c.mono && family.some(t => typeof t === 'string' && SERIF.test(t))
    const word = (name: string, up: string, initial: string) => pick(name, up, initial, t => typeof t === 'string' ? t : undefined)
    c.ta = word('text-align', p.ta, '')
    c.transform = word('text-transform', p.transform, 'none')
    c.ws = word('white-space', p.ws, 'normal')
    c.list = word('list-style-type', p.list, 'disc')
    c.cursor = word('cursor', p.cursor, 'auto')
    c.hidden = word('visibility', p.hidden ? 'hidden' : 'visible', 'visible') !== 'visible'
    c.inert = word('pointer-events', p.inert ? 'none' : 'auto', 'auto') === 'none'
    c.raw = raw

    const d = raw.display?.[0]
    let display = (typeof d === 'string' ? DISPLAY[d] ?? d : 'inline') as Display
    const position = raw.position?.[0]
    if (!parent || position === 'absolute' || position === 'fixed' || BOXES.has(parent.display)) display = BLOCK[display] ?? display
    c.display = display
    c.underline = !!raw['text-decoration-line']?.includes('underline') || (display === 'inline' && p.underline)
  }

  index()
  return {
    compute,
    rootBox: () => ({ parentWidth: env.width, parentHeight: env.height, parentDisplay: 'block' }),
    setEnv(partial) { Object.assign(env, partial); return applyEnv() },
    addSheet(sheet) { all.push(sheet); index() },
    toNative(c, box) {
      if (c.box === box) return c.out!
      const key = `${box.parentWidth} ${box.parentHeight} ${box.parentDisplay} ${box.stretch} ${box.cols} ${box.gap}`
      const outs = c.outs ??= new Map()
      let n = outs.get(key)
      if (!n) {
        if (outs.size > 50) outs.clear() // a window being resized
        outs.set(key, n = native(c, box, cx))
      }
      c.box = box
      return c.out = n
    },
  }
}

const DEFAULTS = new Computed()
/** A generic family, or a well-known serif in a list without one */
const SERIF = /^((ui-)?serif|"?(georgia|times|times new roman|garamond|cambria|palatino|baskerville))$/i
const WIDE = /^(inherit|initial|unset|revert|revert-layer)$/
const INHERITED = new Set(['font-size', 'font-weight', 'font-family', 'line-height', 'letter-spacing', 'color', 'text-align', 'text-transform', 'white-space', 'list-style-type',
  'cursor', 'visibility', 'pointer-events'])
const SEEN_BY_CHILDREN = /^(--.*|display|position|font.*|line-height|letter-spacing|color|text-.*|white-space|list-style.*|cursor|visibility|pointer-events)$/
const FONT_SIZES: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 }
const DISPLAY: Record<string, string> = { table: 'block', 'flow-root': 'block', 'inline-table': 'inline-block', 'table-row': 'flex', 'table-cell': 'block',
  'table-row-group': 'block', 'table-header-group': 'block', 'table-footer-group': 'block', 'table-caption': 'block', '-webkit-box': 'block' }
const BLOCK: Record<string, Display> = { inline: 'block', 'inline-block': 'block', 'inline-flex': 'flex', 'inline-grid': 'grid' }
const BOXES = new Set<Display>(['flex', 'inline-flex', 'grid', 'inline-grid'])

/** A line-height without a unit is inherited as a factor. */
const unitless = (t: Tok): boolean => typeof t === 'number' || (typeof t === 'object' && 'f' in t && t.a.every(x => typeof x === 'string' || unitless(x)))

/** Layers in the order they win, later over earlier. A layer's own rules beat those of its sublayers. */
function layerOrder(names: string[]): Map<string, number> {
  const seen = [...new Set(names)], order = new Map<string, number>()
  const visit = (prefix: string) => {
    for (const n of seen) if (n.startsWith(prefix) && !n.slice(prefix.length).includes('.')) {
      visit(n + '.')
      order.set(n, order.size)
    }
  }
  visit('')
  return order
}

function evaluate(m: Media, env: Env): boolean {
  if (typeof m === 'boolean') return m
  switch (m[0]) {
    case 'and': return m.slice(1).every(x => evaluate(x as Media, env))
    case 'or': return m.slice(1).some(x => evaluate(x as Media, env))
    case 'not': return !evaluate(m[1], env)
    case 'dark': case 'hover': return env[m[0]]
    case 'portrait': return env.height >= env.width
  }
  const v = env[m[0]], n = m[2]
  return m[1] === '<' ? v < n : m[1] === '<=' ? v <= n : m[1] === '>' ? v > n : m[1] === '>=' ? v >= n : v === n
}

// ---- React's style object ----

const names = new Map<string, string>()
const UNITLESS = /^(opacity|z-index|order|flex|flex-grow|font-weight|line-height)$/

/** As CSS text, with only what matters here. It is part of the cache key. */
function inline(style: Record<string, string | number>): string {
  let out = ''
  for (const k in style) {
    let name = names.get(k)
    if (name === undefined) names.set(k, name = known(k.startsWith('--') ? k : k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())))
    const v = style[k]
    if (!name || v === null || v === undefined || v === '' || typeof v === 'boolean') continue
    out += '\n' + name + ':' + (typeof v === 'number' && v !== 0 && !UNITLESS.test(name) && !name.startsWith('--') ? v + 'px' : v)
  }
  return out
}
function declarations(text: string): Decl[] {
  const out: Decl[] = []
  for (const line of text.split('\n')) {
    const at = line.indexOf(':')
    if (at < 0) continue
    const name = line.slice(0, at), toks = tokenize(line.slice(at + 1))
    out.push(name.startsWith('--') ? [name, toks] : [name, toks, 1])
  }
  return out
}
