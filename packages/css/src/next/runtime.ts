import { anchors, read, rootOf, shadowOf, stateOf, test, unstable } from './match.ts'
import { expand, inherits, known, LONGHANDS, longhands, physical, WIDE } from './props.ts'
import { cut, toStyle } from './style.ts'
import { HOVER, type CompiledSheet, type Cond, type Decl, type Display, type Env, type InlineStyle, type Selector, type Simple, type StyleElement, type Tok } from './types.ts'
import ua from './ua.ts'
import { color, type Context, isColorTok, isDim, isFn, isMath, length, measure, plain, substitute, tokenize } from './value.ts'
import type { Style } from '@dominion/protocol'

export * from './types.ts'

export type Vars = Record<string, Tok[]>
type Toks = Record<string, Tok[]>
interface Rule {
  sel: Selector; media: number; decls: Decl[]; important: Decl[]
  layer: number; rank: number; importantRank: number; pe: string; container: number; start: boolean
}
interface Added { key: unknown; sheet: CompiledSheet; order: number }
/** The rules of one list of sheets: the browser's, the document's, or those of every shadow root with the same sheets. */
interface Tree { id: number; buckets: Map<string, Rule[]>; universal: Rule[]; frames: CompiledSheet['frames'] }
/** A rule that matched, and from where: 0 the browser, 1 a shadow tree the element hosts or is slotted into, 2 its own tree */
interface Hit { r: Rule; from: 0 | 1 | 2; root: 'none' | 'own' | 'host' | 'slot' }
interface Block { decls: Decl[]; layer: number }
/** One per key under a parent. `rules` are the ones whose match depends on siblings or descendants. */
interface Entry { c: Computed | null; rules: Hit[] | null; byMatch: Map<string, Computed> | null }
/** What matters about a tag, id and class list: the text for the key, the states and the attributes some selector asks about. */
interface Info { key: string; states: number; attrs: string[] }
export interface Container { names: string[]; inline: boolean; block: boolean; width: number; height: number; vars: Vars; up: Container | null }
export interface Deco { line: string; color: number; style: string; thick: Tok; offset: Tok; fs: number }

/** The computed style of every element with the same key and parent. Shared, so compare it by reference. Opaque apart from the named fields. */
export class Computed {
  display: Display = 'inline'
  /** Text for ::before and ::after. null: no box. A string is text, {url} an image. */
  content: (string | { url: string } | { counter: string; style: string; sep?: string })[] | null = null
  /** Pseudo-elements that some rule styles */
  pseudo: Record<string, Computed> | null = null
  /** @keyframes of the shadow trees that style it. They win over the document's. */
  frames: CompiledSheet['frames'] | null = null
  /** From @starting-style: where transitions begin on the first frame */
  start: Computed | null = null
  fs = 16; rem = 16
  /** Line height in points. 0 also for normal: inh['line-height'] tells them apart */
  lh = 0; rlh = 0
  /** 0xRRGGBBAA */
  fg = 0xff
  rtl = false; dark = false
  /** Font size came from px, not from a keyword: monospace's smaller default does not apply */
  absolute = false; mono = false
  vars: Vars = EMPTY as Vars
  /** Inherited properties that differ from their initial value, computed */
  inh: Toks = EMPTY
  /** The others, as specified, without var() */
  raw: Toks = EMPTY
  decos: Deco[] = NONE as Deco[]
  container: Container | null = null
  /** From ::selection, the parent's where a rule here leaves one out. null: nothing is set, use the system's. */
  selBg: number | null = null; selFg: number | null = null
  tag = ''; root = false; important = false
  kids: Map<string, Entry> | null = null
  styled: Map<string, Computed> | null = null
  out: Style | null = null
  id = 0
  cx: Context | null = null
}
const EMPTY: Toks = Object.freeze(Object.create(null)), NONE: unknown[] = []

const SVG = /^(svg|g|path|circle|ellipse|rect|line|polyline|polygon|text|tspan|use|symbol|stop|marker|mask|clippath|lineargradient|radialgradient|pattern|image)$/i
const SVG_ATTRIBUTES = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'fill-rule', 'clip-rule', 'opacity', 'fill-opacity',
  'stroke-opacity', 'stop-color', 'stop-opacity', 'color', 'display', 'visibility', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'letter-spacing', 'cursor', 'pointer-events']
const SIZED = /^(img|svg|canvas|video|iframe|embed|object|table|td|th|col)$/

export interface Styler {
  /** true: every Computed is stale, recompute from the root. */
  setEnv(partial: Partial<Env>): boolean
  /** The content of every <meta name="color-scheme"> in tree order. The first valid one counts where CSS says `normal`. true: as in setEnv. */
  setSchemes(contents: string[]): boolean
  /** Adds, replaces or, with null, removes a sheet. Lower order goes first. With a shadow root as scope it styles that tree, its host and its slotted elements. */
  setSheet(key: unknown, sheet: CompiledSheet | null, order?: number, scope?: object | null): void
  addSheet(sheet: CompiledSheet): void
  /** el must already be in the tree: ancestors, siblings and, for :has(), descendants are read while matching. */
  compute(el: StyleElement, parent: Computed | null): Computed
  /** The protocol's style. The same Computed gives the same object, whose number is c.id. */
  style(c: Computed): Style
  pseudo(c: Computed, name: string): Computed | null
  /** After el's class, id, attributes, states, inline style or children changed: what to compute again, besides whatever sits below a changed Computed. */
  invalidate(el: StyleElement, children?: boolean): StyleElement[]
  /** After layout, for an element whose Computed has `isContainer`: its content box. true: compute it and its descendants again. */
  setSize(el: StyleElement, width: number, height: number): boolean
  isContainer(c: Computed): boolean
  /** Does any selector react to :hover on this element? Then a pointer change over it needs invalidate. */
  watches(el: StyleElement, state?: number): boolean
  keyframes(name: string): CompiledSheet['frames'][string] | null
  /** Every @font-face in use */
  fonts(): Record<string, string>[]
  /** @property registrations, by name */
  registered: CompiledSheet['props']
  env: Readonly<Env>
}

export function createStyler(sheets: CompiledSheet[], initial: Env): Styler {
  const env: Env = { ...initial }
  const list: Added[] = []
  for (const s of sheets) list.push({ key: s, sheet: s, order: 0 })
  let uaTree!: Tree, page!: Tree, nextTree = 1, shadows = false
  const scopes = new WeakMap<object, { list: Added[]; tree: Tree | null }>(), shared = new Map<string, Tree>(), sheetIds = new WeakMap<CompiledSheet, number>()
  let nextSheet = 1
  let medias: Cond[] = [], active: boolean[] = [], conds: CompiledSheet['containers'] = []
  let props: CompiledSheet['props'] = {}, frames: CompiledSheet['frames'] = {}, readsParent = new Set<string>(), unsure = 0, direction = false
  let states = new Map<string, number>(), attrs = new Map<string, Set<string>>(), infos = new Map<string, Info>(), names = new Set<string>()
  let roots = new Map<string, Entry>(), dirty = true, nextId = 1
  let sizes = new WeakMap<StyleElement, [number, number]>()
  /** What the page's meta tag supports */
  let pageScheme: Tok[] = ['normal']
  const base: Context = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false }

  const flush = () => { roots = new Map(); base.usedViewport = false }
  const answers = () => medias.map(m => evaluate(m, (name, op, value) => mediaFeature(name, op, value, env, base)))
  function applyEnv(): boolean {
    const flip = base.dark !== env.dark || (base.usedViewport && (base.vw !== env.width || base.vh !== env.height))
    base.vw = env.width; base.vh = env.height; base.dark = env.dark
    const next = answers()
    const stale = flip || next.some((v, i) => v !== active[i])
    active = next
    if (stale) flush()
    return stale
  }

  function index() {
    dirty = false
    medias = []; active = []; conds = []; props = {}; frames = {}; readsParent = new Set(); unsure = 0; direction = false
    states = new Map(); attrs = new Map(); names = new Set()
    const trees = [...shared]
    uaTree = add([{ key: 'ua', sheet: ua as unknown as CompiledSheet, order: 0 }], true)
    page = add(list)
    Object.assign(frames, page.frames)
    // Shadow trees come back when they are asked for.
    for (const [k] of trees) shared.delete(k)
    generation++
    flush()
    applyEnv()
  }
  let generation = 0
  const built = new WeakMap<Tree, number>()

  /** The tree of a shadow root's sheets. Roots with the same sheets share it, so a component's second instance costs nothing. */
  function treeOf(root: object | null): Tree | null {
    const s = root && scopes.get(root)
    if (!s || !s.list.length) return null
    if (s.tree && built.get(s.tree) === generation) return s.tree
    s.list.sort((a, b) => a.order - b.order)
    const key = s.list.map(x => { let id = sheetIds.get(x.sheet); if (!id) sheetIds.set(x.sheet, id = nextSheet++); return id }).join()
    let t = shared.get(key)
    if (!t) {
      if (shared.size > 500) { index(); shared.clear() } // sheets that keep changing
      shared.set(key, t = add(s.list))
      active = answers() // only added conditions, so nothing cached is stale
    }
    return s.tree = t
  }

  /** Indexes one list of sheets. Conditions, states and names join those of the other trees. */
  function add(sheets: Added[], isUa = false): Tree {
    const t: Tree = { id: nextTree++, buckets: new Map(), universal: [], frames: {} }
    built.set(t, isUa || sheets === list ? generation + 1 : generation)
    sheets.sort((a, b) => a.order - b.order)
    const order = layerOrder(sheets.flatMap(s => s.sheet.layers))
    const rules: { r: Rule; spec: number }[] = [], tails = new Map<string, Selector>()
    infos = new Map()
    const file = (r: Rule) => {
      const a = anchors(r.sel.parts[0])
      if (!a) return t.universal.push(r)
      for (const k of a) t.buckets.get(k)?.push(r) ?? t.buckets.set(k, [r])
    }
    for (const { sheet } of sheets) {
      const media0 = medias.length, cond0 = conds.length
      medias.push(...sheet.media)
      conds.push(...sheet.containers)
      Object.assign(props, sheet.props)
      Object.assign(t.frames, sheet.frames)
      for (const b of sheet.blocks) for (const part of [b.n, b.i]) for (const d of part) {
        if (d[1][0] === 'inherit' && d[1].length === 1 || d[2]) for (const l of d[2] ? d[1].includes('inherit') ? longhands(d[0]) : [] : [d[0]]) if (!inherits(l)) readsParent.add(physical(l, false))
        if (d[0] === 'direction' && !isUa) direction = true
        if (d[0] === 'content') for (const x of d[1]) if (isFn(x) && x.f === 'attr') need(attrs, '*', String(x.a[0]).toLowerCase())
      }
      for (const [sel, spec, layer, media, block, extra] of sheet.rules) {
        const b = sheet.blocks[block]
        const r: Rule = { sel, media: media < 0 ? -1 : media + media0, decls: b.n, important: b.i, layer: layer < 0 ? order.size : order.get(sheet.layers[layer])!,
          rank: 0, importantRank: 0, pe: extra?.pe ?? '', container: extra?.c === undefined ? -1 : extra.c + cond0, start: !!extra?.start }
        rules.push({ r, spec })
        file(r)
        note(sel)
        const u = unstable(sel)
        if (u) { unsure |= u; tail(sel, tails) }
      }
    }
    // Array.sort is stable, so rules that tie keep their order.
    rules.sort((a, b) => a.r.layer - b.r.layer || a.spec - b.spec).forEach((x, i) => { x.r.rank = i })
    rules.sort((a, b) => b.r.layer - a.r.layer || a.spec - b.spec).forEach((x, i) => { x.r.importantRank = i })
    for (const sel of tails.values()) file({ sel, media: -1, decls: [], important: [], layer: 0, rank: -1, importantRank: -1, pe: '', container: -1, start: false })
    return t
  }

  /**
   * In `.a:has(x) .b` or `.a:first-child .b`, whether .a matches changes .b without changing .a's own style. Matching the part
   * up to .a as a rule without declarations gives .a a different Computed, and so its descendants too.
   */
  function tail(s: Selector, out: Map<string, Selector>) {
    for (let i = 0; i < s.parts.length; i++) {
      if (i && (s.comb[i - 1] === ' ' || s.comb[i - 1] === '>')) {
        const t = { parts: s.parts.slice(i), comb: s.comb.slice(i) }
        if (unstable(t)) out.set(JSON.stringify(t), t)
      }
      for (const x of s.parts[i]) if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not') for (const n of x[1]) tail(n, out)
    }
  }
  const need = (m: Map<string, Set<string>>, k: string, v: string) => { m.get(k)?.add(v) ?? m.set(k, new Set([v])) }
  /** Records which classes, states and attributes selectors read, and on which elements. */
  function note(s: Selector, outer: string[] | null = null) {
    s.parts.forEach((part, i) => {
      const own = anchors(part) ?? (i === 0 ? outer : null) ?? ['*']
      for (const x of part) {
        if (x[0] === 'class') names.add('.' + x[1])
        else if (x[0] === 'id') names.add('#' + x[1])
        else if (x[0] === 'state') for (const k of own) states.set(k, (states.get(k) ?? 0) | x[1])
        else if (x[0] === 'attr') for (const k of own) need(attrs, k, x[1])
        else if (x[0] === 'lang' || x[0] === 'dir') need(attrs, '*', x[0])
        else if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not') for (const n of x[1]) note(n, own)
        else if (x[0] === 'host') for (const n of x[1] ?? []) note(n, [':host'])
        else if (x[0] === 'has') for (const n of x[1]) note(n)
        else if (x[0] === 'nth') for (const n of x[5] ?? []) note(n, own)
      }
    })
  }

  function info(el: StyleElement): Info {
    const id = el.id && names.has('#' + el.id) ? el.id : '', hosts = shadows && treeOf(shadowOf(el)) !== null, text = el.localName + '\n' + id + '\n' + el.className + (hosts ? '\n^' : '')
    let r = infos.get(text)
    if (!r) {
      const classes = el.className ? [...new Set(el.className.split(/\s+/))].filter(c => names.has('.' + c)) : []
      const keys = ['*', el.localName, ...classes.map(c => '.' + c), ...(id ? ['#' + id] : [])]
      if (el.localName === 'html') keys.push(':root')
      if (hosts) keys.push(':host')
      const wanted = new Set<string>()
      let bits = 0
      for (const k of keys) { bits |= states.get(k) ?? 0; for (const a of attrs.get(k) ?? []) if (a !== 'class' && a !== 'id') wanted.add(a) }
      if (SIZED.test(el.localName)) { wanted.add('width'); wanted.add('height') }
      if (el.localName === 'table') { wanted.add('cellspacing'); wanted.add('cellpadding') } // the padding is for its cells, whose cache hangs below it
      if (SVG.test(el.localName)) for (const a of SVG_ATTRIBUTES) wanted.add(a)
      if (infos.size > 5000) infos.clear()
      infos.set(text, r = { key: el.localName + '\n' + id + '\n' + classes.join(' '), states: bits, attrs: [...wanted] })
    }
    return r
  }

  const slotRoot = (el: StyleElement) => el.assignedSlot ? rootOf(el.assignedSlot) : null
  const rootFor = (el: StyleElement, h: Hit) => h.root === 'own' ? rootOf(el) : h.root === 'host' ? shadowOf(el) : h.root === 'slot' ? slotRoot(el) : null

  function keyOf(el: StyleElement): string {
    const i = info(el)
    let key = i.key
    if (shadows) for (const r of [rootOf(el), shadowOf(el), slotRoot(el)]) key += r ? '\n^' + (treeOf(r)?.id ?? 0) : '\n^'
    if (i.states) { const s = stateOf(el) & i.states; if (s) key += '\n:' + s }
    for (const n of i.attrs) {
      const v = read(el, n)
      if (v !== null && v !== undefined) key += '\n' + n + '=' + v
    }
    const size = conds.length || base.usedViewport ? sizes.get(el) : undefined
    if (size) key += '\n@' + size.join()
    return key
  }

  function compute(el: StyleElement, parent: Computed | null): Computed {
    if (dirty) index()
    if (!shadows && shadowOf(el)) shadows = true // a host comes before what is in its shadow tree
    const text = el.style ? inlineKey(el.style) : ''
    const own = lookup(el, parent, '', null)
    if (!text) return own
    const seen = own.styled?.get(text)
    if (seen) return seen
    const style = inlineOf(el.style!, text), c = withInline(own, style) ?? lookup(el, parent, text, style)
    if (!own.styled || own.styled.size > 5000) own.styled = new Map() // inline styles that never repeat
    own.styled.set(text, c)
    return c
  }

  /**
   * The usual inline style (a size, an offset, a background) changes nothing that children can see.
   * Then the result is a copy with those properties replaced, and it keeps the same children cache.
   */
  function withInline(c: Computed, style: { n: Decl[]; i: Decl[] }): Computed | null {
    if (c.important || style.i.length) return null
    const raw: Toks = {}
    for (const [name, toks, hasVar] of style.n) {
      if (hasVar || name.startsWith('--') || toks.length === 1 && WIDE.has(toks[0] as string)) return null
      const l = physical(name, c.rtl)
      if (inherits(l) || SEEN_BY_CHILDREN.test(l) || readsParent.has(l)) return null
      raw[l] = toks
    }
    c.kids ??= new Map()
    return Object.assign(new Computed(), c, { raw: { ...c.raw, ...raw }, styled: null, out: null, id: 0 })
  }

  function lookup(el: StyleElement, parent: Computed | null, text: string, style: { n: Decl[]; i: Decl[] } | null): Computed {
    const kids = parent ? parent.kids ??= new Map() : roots, key = keyOf(el) + text
    let e = kids.get(key)
    if (e?.c) return e.c
    if (!e) {
      const [sure, maybe] = candidates(el, parent)
      e = { c: null, rules: maybe.length ? maybe : null, byMatch: maybe.length ? new Map() : null }
      if (kids.size > 5000) kids.clear()
      kids.set(key, e)
      if (!e.rules) return e.c = resolve(el, parent, sure, style)
    }
    // The set that matches now picks the result.
    let mask = ''
    for (const h of e.rules!) mask += test(el, h.r.sel, false, rootFor(el, h))
    let c = e.byMatch!.get(mask)
    if (!c) {
      const [sure, maybe] = candidates(el, parent)
      e.byMatch!.set(mask, c = resolve(el, parent, [...sure, ...maybe.filter(h => test(el, h.r.sel, false, rootFor(el, h)))], style))
    }
    return c
  }

  /** Rules that match every element with this key, and rules that depend on siblings or descendants. */
  function candidates(el: StyleElement, parent: Computed | null): [Hit[], Hit[]] {
    const sure: Hit[] = [], maybe: Hit[] = [], seen = new Set<Rule>()
    let from: Hit['from'] = 0, mode: Hit['root'] = 'none', root: object | null = null
    const take = (list: Rule[] | undefined) => {
      if (list) for (const r of list) {
        if (r.media >= 0 && !active[r.media] || seen.has(r)) continue
        seen.add(r)
        if (r.container >= 0 && !contained(conds[r.container], parent)) continue
        if (mode === 'slot' && r.sel.comb[0] !== '/') continue
        const a = test(el, r.sel, true, root)
        if (a === 2) maybe.push({ r, from, root: mode })
        else if (a && r.rank >= 0) sure.push({ r, from, root: mode })
      }
    }
    const all = (t: Tree) => {
      take(t.universal)
      if (mode === 'host') { take(t.buckets.get(':host')); return }
      take(t.buckets.get(el.localName))
      if (!el.parentElement || el.localName === 'html') take(t.buckets.get(':root'))
      if (el.id) take(t.buckets.get('#' + el.id))
      if (el.className) for (const c of el.className.split(/\s+/)) if (c) take(t.buckets.get('.' + c))
    }
    all(uaTree)
    const own = shadows ? rootOf(el) : null
    if (shadows) {
      from = 1
      for (const [m, r] of [['host', shadowOf(el)], ['slot', slotRoot(el)]] as const) { const t = treeOf(r); if (t) { mode = m; root = r; seen.clear(); all(t) } }
    }
    from = 2; mode = 'own'; root = own; seen.clear()
    const t = own ? treeOf(own) : page
    if (t) all(t)
    return [sure, maybe]
  }

  function contained(q: { name: string; if: Cond }, parent: Computed | null): boolean {
    const all = JSON.stringify(q.if), block = /"(height|block-size|aspect-ratio|orientation)"/.test(all), inline = /"(width|inline-size|aspect-ratio|orientation)"/.test(all)
    let c = parent?.container ?? null
    while (c && ((q.name && !c.names.includes(q.name)) || (inline && !c.inline) || (block && !c.block))) c = c.up
    if (!c) return false
    const at = c
    return evaluate(q.if, (name, op, value) => {
      if (name === 'style') { const v = at.vars[op]; return value.length ? JSON.stringify(v) === JSON.stringify(value) : !!v }
      const cx = { ...base, fs: parent!.fs, rem: parent!.rem }
      return feature(name.replace('inline-size', 'width').replace('block-size', 'height'), op, value, { width: at.width, height: at.height }, cx)
    })
  }

  function resolve(el: StyleElement, parent: Computed | null, hits: Hit[], style: { n: Decl[]; i: Decl[] } | null): Computed {
    const rules = hits.filter(h => h.r.rank >= 0), own = rules.filter(({ r }) => !r.pe && !r.start)
    const c = cascade(el, parent, own, style, '')
    if (rules.some(({ r }) => r.start && !r.pe)) c.start = cascade(el, parent, rules.filter(({ r }) => !r.pe), style, '')
    if (shadows) for (const root of [slotRoot(el), shadowOf(el), rootOf(el)]) { const t = treeOf(root); if (t && some(t.frames)) c.frames = { ...c.frames, ...t.frames } }
    let last = ''
    for (const { r } of rules) if (r.pe && r.pe !== last) {
      last = r.pe
      if (c.pseudo && last in c.pseudo) continue
      const mine = rules.filter(x => x.r.pe === last && !x.r.start)
      if (!wanted(last, el, c, mine)) continue
      const p = cascade(el, c, mine, null, last)
      const starts = rules.filter(x => x.r.pe === last && x.r.start)
      if (c.frames) p.frames = c.frames
      if (starts.length) p.start = cascade(el, c, [...mine, ...starts], null, last)
      if ((last === 'before' || last === 'after') && !p.content) continue
      ;(c.pseudo ??= {})[last] = p
    }
    const sel = c.pseudo?.selection, bg = sel?.raw['background-color']
    c.selBg = parent?.selBg ?? null
    c.selFg = parent?.selFg ?? null
    if (sel && bg) { const v = color(bg[0], sel.fg, sel.cx!); if (!Number.isNaN(v)) c.selBg = v }
    if (sel && sel.inh.color !== c.inh.color) c.selFg = sel.fg
    if (c.selFg !== null) c.selBg ??= 0 // a color alone also turns the system's background off
    return c
  }
  /** Preflight styles ::before and others on every element. Only some of them can have a box. */
  function wanted(pe: string, el: StyleElement, c: Computed, rules: Hit[]): boolean {
    if (pe === 'before' || pe === 'after') return rules.some(({ r }) => r.decls.some(d => d[0] === 'content') || r.important.some(d => d[0] === 'content'))
    if (pe === 'marker') return c.display === 'list-item'
    if (pe === 'placeholder') return el.localName === 'input' || el.localName === 'textarea'
    if (pe === 'file-selector-button') return el.localName === 'input' && el.getAttribute('type') === 'file'
    if (pe === 'backdrop') return el.localName === 'dialog' || el.getAttribute('popover') !== null
    return pe === 'selection' || pe === 'first-letter' || pe === 'first-line' || pe === 'details-content' && el.localName === 'details' || pe === '-webkit-scrollbar'
  }

  function cascade(el: StyleElement, parent: Computed | null, rules: Hit[], style: { n: Decl[]; i: Decl[] } | null, pe: string): Computed {
    const blocks: Block[] = []
    // The browser below 0, a tree that el only hosts or is slotted into between 0 and 1, its own tree from 1 up
    const level = (h: Hit) => h.from === 0 ? -1 : h.from === 1 ? h.r.layer / 1e4 : h.r.layer + 1
    rules.sort((a, b) => a.from - b.from || a.r.rank - b.r.rank)
    let i = 0
    for (; i < rules.length && rules[i].from === 0; i++) blocks.push({ decls: rules[i].r.decls, layer: -1 })
    if (!pe) { const h = hints(el); if (h) blocks.push({ decls: h, layer: -0.5 }) }
    for (; i < rules.length; i++) blocks.push({ decls: rules[i].r.decls, layer: level(rules[i]) })
    if (style) blocks.push({ decls: style.n, layer: Infinity })
    // With !important the order of the trees turns around.
    const important = rules.filter(h => h.r.important.length).sort((a, b) => b.from - a.from || a.r.importantRank - b.r.importantRank)
    const mine = important.filter(h => h.from === 2), others = important.filter(h => h.from !== 2)
    for (const h of mine) blocks.push({ decls: h.r.important, layer: level(h) })
    if (style?.i.length) blocks.push({ decls: style.i, layer: Infinity })
    for (const h of others) blocks.push({ decls: h.r.important, layer: level(h) })

    const own: Vars = Object.create(null)
    let some = false
    for (const b of blocks) for (const d of b.decls) if (d[0].charCodeAt(0) === 45 && d[0].charCodeAt(1) === 45) { own[d[0]] = d[1]; some = true }

    const c = new Computed(), inherited = parent?.vars ?? EMPTY
    // Variables, resolved on first use. A variable that needs itself is invalid.
    const done = new Map<string, Tok[] | null>(), busy = new Set<string>(), cyclic = new Set<string>()
    const get = (name: string): Tok[] | null => {
      const seen = done.get(name)
      if (seen !== undefined) return seen
      if (busy.has(name)) { cyclic.add(name); return null }
      const reg = props[name], fallback = reg?.[1] ?? null
      const up = () => (!reg || reg[0]) && inherited[name] || fallback
      const toks = own[name], word = toks?.length === 1 && typeof toks[0] === 'string' ? toks[0] : ''
      let v: Tok[] | null
      if (!toks) v = up()
      else if (word && WIDE.has(word)) v = word === 'initial' ? fallback : word === 'inherit' ? inherited[name] ?? fallback : up()
      else {
        busy.add(name)
        v = substitute(toks, get)
        busy.delete(name)
        if (cyclic.has(name)) v = null
        if (v && reg && reg[2] !== '*') { v = compute_(v, { ...base, fs: parent?.fs ?? 16, rem: parent?.rem ?? 16 }); if (!typed(v, reg[2])) v = null }
        v ??= reg ? up() : null
      }
      done.set(name, v)
      return v
    }

    const raw: Toks = {}
    const put = (at: number, l: string, t: Tok[]) => {
      l = physical(l, c.rtl)
      const w = t.length === 1 ? t[0] : ''
      if (w === 'revert' || w === 'revert-layer') t = before(l, at, w === 'revert') ?? UNSET
      raw[l] = t
    }
    /** The value of a longhand from lower layers, or for `revert` from the browser's sheet. */
    const before = (l: string, at: number, all: boolean): Tok[] | null => {
      let v: Tok[] | null = null
      const limit = all ? 0 : blocks[at].layer
      blocks.forEach((b, i) => {
        if (i < at && b.layer < limit) for (const d of b.decls) {
          if (d[2]) expand(d[0], substitute(d[1], get), (n, t) => { if (physical(n, c.rtl) === l) v = t })
          else if (physical(d[0], c.rtl) === l) v = d[1]
        }
      })
      return v
    }
    const apply = (b: Block, at: number) => {
      for (const d of b.decls) {
        const n = d[0]
        if (d[2]) {
          const toks = substitute(d[1], get)
          if (!toks || !expand(n, toks, (l, t) => put(at, l, t))) expand(n, null, (l, t) => put(at, l, t))
        } else if (n.charCodeAt(0) !== 45 || n.charCodeAt(1) !== 45) {
          const c0 = n.charCodeAt(0), t = d[1]
          if (c0 === 62 || t.length === 1 && (t[0] === 'revert' || t[0] === 'revert-layer')) put(at, n, t)
          else raw[n] = t
        }
      }
    }
    c.rtl = parent?.rtl ?? false
    if (direction || c.rtl || el.getAttribute('dir')) {
      let dir: Tok | undefined
      for (const b of blocks) for (const d of b.decls) if (d[0] === 'direction') dir = d[1][0]
      if (dir === 'rtl' || dir === 'ltr' || dir === 'initial') c.rtl = dir === 'rtl'
    }
    blocks.forEach(apply)

    c.tag = pe ? '::' + pe : el.localName
    c.root = !parent
    c.important = important.length > 0
    c.vars = inherited
    if (some) {
      c.vars = Object.assign(Object.create(null), inherited)
      for (const name in own) {
        const v = get(name)
        if (props[name] && !props[name][0]) continue
        if (v) c.vars[name] = v
        else delete c.vars[name]
      }
    }
    fill(c, raw, parent, el, pe)
    return c
  }

  /** Computes what children inherit. The rest stays as specified until someone asks. */
  function fill(c: Computed, raw: Toks, parent: Computed | null, el: StyleElement, pe: string) {
    const p = parent ?? DEFAULTS, box = p.container
    for (const k in raw) {
      const t = raw[k][0]
      if (raw[k].length === 1 && typeof t === 'string' && WIDE.has(t)) {
        if (inherits(k)) { if (t === 'initial') raw[k] = LONGHANDS.get(k)!.initial; else delete raw[k] }
        else if (t === 'inherit' && p.raw[k]) raw[k] = INHERIT_COMPUTED.test(k) ? compute_(p.raw[k], contextOf(p), p.fg) : p.raw[k]
        else delete raw[k]
      }
    }
    const set = raw['color-scheme'] ?? p.inh['color-scheme'], scheme = set && set[0] !== 'normal' ? set : pageScheme
    c.dark = scheme.includes('dark') && (!scheme.includes('light') || env.dark)
    const cx: Context = { ...base, fs: p.fs, rem: p.rem, pct: NaN, dark: c.dark, lh: p.lh, rlh: p.rlh, cw: box?.inline ? box.width : undefined, ch: box?.block ? box.height : undefined }

    // Font size first: em depends on it.
    const size = raw['font-size']?.[0], family = raw['font-family'] ?? p.inh['font-family']
    c.mono = family?.length === 1 && family[0] === 'monospace'
    c.fs = p.fs; c.absolute = p.absolute
    if (size !== undefined) {
      const word = typeof size === 'string' ? FONT_SIZES[size] : undefined
      if (word) { c.fs = word; c.absolute = false }
      else if (size === 'smaller' || size === 'larger') c.fs = size === 'smaller' ? p.fs / 1.2 : p.fs * 1.2
      else {
        const n = length(size, { ...cx, pct: p.fs })
        if (n >= 0) { c.fs = n; c.absolute = !(isDim(size) && (size[0] === 'em' || size[0] === '%')) || p.absolute }
      }
    }
    if (!c.absolute && c.mono !== (typeof size === 'string' && FONT_SIZES[size] ? false : p.mono)) c.fs *= c.mono ? 13 / 16 : 16 / 13
    c.rem = parent ? p.rem : c.fs
    cx.fs = c.fs; cx.rem = c.rem
    const lh = raw['line-height']
    if (lh) {
      // Chromium cuts a calc() with a percentage to 1/64 px right here, so children inherit it like that.
      const mixed = isFn(lh[0]) && leaf(lh[0].a, /^%$/), at = { ...cx, pct: mixed ? cut(c.fs) : c.fs, lh: p.lh }
      const v = lh[0] === 'normal' ? 0 : mixed ? cut(length(lh[0], at)) : length(lh[0], at)
      const factor = lh[0] !== 'normal' && unitless(lh[0])
      raw['line-height'] = [lh[0] === 'normal' ? 'normal' : factor ? v : ['px', v]]
    }
    const spacing = (raw['line-height'] ?? p.inh['line-height'])?.[0]
    c.lh = typeof spacing === 'number' ? spacing * c.fs : isDim(spacing) ? spacing[1] : 0
    c.rlh = parent ? p.rlh : c.lh
    cx.lh = c.lh; cx.rlh = c.rlh
    const fg = raw.color
    c.fg = p.fg
    if (fg) { const v = color(fg[0], p.fg, cx); if (!Number.isNaN(v)) c.fg = v }

    c.inh = p.inh
    let copied = false
    for (const k in raw) if (inherits(k)) {
      if (!copied) { c.inh = Object.assign(Object.create(null), p.inh); copied = true }
      let v = raw[k]
      delete raw[k]
      if (k === 'color') v = [{ c: c.fg }]
      else if (k === 'font-size') v = [['px', c.fs]]
      else if (k === 'font-weight') v = [weight(v[0], p, cx)]
      // th: centered, unless an ancestor sets an alignment. From the HTML standard.
      else if (k === 'text-align' && v[0] === '-internal-center') { const up = p.inh['text-align']; v = !up || up[0] === 'start' ? ['center'] : up }
      else if (k === 'text-align' && v[0] === 'match-parent') v = [resolveAlign(p.inh['text-align']?.[0], p.rtl)]
      else if (k !== 'line-height' && k !== 'font-family' && k !== 'quotes') v = compute_(v, cx)
      c.inh[k] = v
    }
    if (!raw['font-size'] && c.fs !== p.fs && !size) { if (!copied) c.inh = Object.assign(Object.create(null), p.inh); c.inh['font-size'] = [['px', c.fs]] }
    c.raw = raw
    c.cx = cx

    // Display, changed by position, float and the parent, as in css-display.
    const given = raw.display?.[0]
    let d = (typeof given === 'string' ? DISPLAY[given] ?? given : 'inline') as Display
    const pos = raw.position?.[0], out = pos === 'absolute' || pos === 'fixed'
    if (!parent || out || (raw.float && raw.float[0] !== 'none') || BOXES.has(inside.get(p) ?? p.display) && !/^(first-l|sel|mark|place|back|-w)/.test(pe)) d = BLOCK[d] ?? d
    c.display = d
    if (d === 'contents') inside.set(c, inside.get(p) ?? p.display)

    const line = raw['text-decoration-line']
    c.decos = parent && !out && !(raw.float && raw.float[0] !== 'none') && !/^inline-/.test(d) ? p.decos : NONE as Deco[]
    if (line && line[0] !== 'none') {
      const thick = compute_(raw['text-decoration-thickness'] ?? ['auto'], cx)[0]
      const col = color(raw['text-decoration-color']?.[0] ?? 'currentcolor', c.fg, cx)
      c.decos = [...c.decos, { line: line.join(' '), color: Number.isNaN(col) ? c.fg : col, style: String(raw['text-decoration-style']?.[0] ?? 'solid'), thick, offset: c.inh['text-underline-offset']?.[0] ?? 'auto', fs: c.fs }]
    }

    c.container = box
    const type = String(raw['container-type']?.[0] ?? 'normal')
    if (type === 'size' || type === 'inline-size' || raw['container-name'] || conds.length && some(c.vars)) {
      const at = pe ? undefined : sizes.get(el)
      c.container = { names: (raw['container-name'] ?? []).filter(n => n !== 'none') as string[], inline: type.endsWith('size') && !!at, block: type === 'size' && !!at, width: at?.[0] ?? 0, height: at?.[1] ?? 0, vars: c.vars, up: box }
    }
    if (pe === 'before' || pe === 'after' || pe === 'marker') c.content = content(raw.content, el, c)
    if (cx.usedViewport) base.usedViewport = true
  }
  const inside = new WeakMap<Computed, Display>()

  return {
    compute, env,
    get registered() { return props },
    setEnv(partial) { Object.assign(env, partial); if (dirty) { index(); return true } return applyEnv() },
    setSchemes(contents) {
      const next = contents.map(colorScheme).find(Boolean) ?? ['normal']
      if (next.join() === pageScheme.join()) return false
      pageScheme = next
      flush()
      return true
    },
    setSheet(key, sheet, order = 0, scope = null) {
      let to = list
      if (scope) {
        let s = scopes.get(scope)
        if (!s) scopes.set(scope, s = { list: [], tree: null })
        s.tree = null
        shadows = true
        to = s.list
      } else dirty = true
      const i = to.findIndex(x => x.key === key)
      if (!sheet) { if (i >= 0) to.splice(i, 1) }
      else if (i < 0) to.push({ key, sheet, order })
      else to[i] = { key, sheet, order }
    },
    addSheet(sheet) { list.push({ key: sheet, sheet, order: 0 }); dirty = true },
    style(c) { if (!c.out) { c.out = toStyle(c); c.id = nextId++; if (c.cx!.usedViewport) base.usedViewport = true } return c.out },
    pseudo: (c, name) => c.pseudo?.[name] ?? null,
    invalidate(el, children = false) {
      if (dirty) index()
      const out = [el]
      if (unsure & 5) {
        if (children) for (let i = 0; i < el.children.length; i++) out.push(el.children[i])
        for (let n = el.nextElementSibling; n; n = n.nextElementSibling) out.push(n)
        if (unsure & 4) for (let n = el.previousElementSibling; n; n = n.previousElementSibling) out.push(n)
      }
      if (unsure & 2) for (let p = el.parentElement; p; p = p.parentElement) {
        out.push(p)
        if (unsure & 1) for (let n = p.nextElementSibling; n; n = n.nextElementSibling) out.push(n)
        for (let n = p.previousElementSibling; n; n = n.previousElementSibling) out.push(n)
      }
      return out
    },
    setSize(el, width, height) {
      const old = sizes.get(el)
      if (old && old[0] === width && old[1] === height) return false
      sizes.set(el, [width, height])
      return true
    },
    isContainer: c => c.raw['container-type'] !== undefined && c.raw['container-type'][0] !== 'normal',
    watches(el, state = HOVER) { if (dirty) index(); return (info(el).states & state) !== 0 },
    keyframes(name) { if (dirty) index(); return Object.hasOwn(frames, name) ? frames[name] : null },
    fonts: () => list.flatMap(s => s.sheet.fonts),
  }
}

/** A <color-scheme> value: normal, or names with at most one `only` at either end. null when it is something else. */
function colorScheme(text: string): Tok[] | null {
  const toks = tokenize(text).map(t => typeof t === 'string' ? t.toLowerCase() : t)
  if (toks.length === 1 && toks[0] === 'normal') return toks
  const only = toks.indexOf('only'), names = toks.filter(t => t !== 'only')
  const ok = names.length > 0 && names.every(t => typeof t === 'string' && /^-?[a-z_\u0080-\uffff]/.test(t) && t !== 'normal' && t !== 'default' && !WIDE.has(t))
  return ok && toks.length - names.length <= 1 && (only <= 0 || only === toks.length - 1) ? toks : null
}
const some = (o: object) => { for (const _ in o) return true; return false }
const UNSET: Tok[] = ['unset']
const DEFAULTS = new Computed()
/** Relative to the parent they came from, not to the element that inherits them */
const INHERIT_COMPUTED = /./
/** Properties outside the inherited ones that decide how children compute */
const SEEN_BY_CHILDREN = /^(display|position|float|direction|text-decoration-.*|container-.*|content)$/
const FONT_SIZES: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 }
const DISPLAY: Record<string, string> = { '-webkit-box': 'flow-root', '-webkit-inline-box': 'inline-block', flow: 'block', ruby: 'inline', math: 'inline' }
const BLOCK: Record<string, Display> = { inline: 'block', 'inline-block': 'block', 'inline-flex': 'flex', 'inline-grid': 'grid', 'inline-table': 'table',
  'table-row-group': 'block', 'table-header-group': 'block', 'table-footer-group': 'block', 'table-row': 'block', 'table-cell': 'block', 'table-caption': 'block', 'table-column': 'block', 'table-column-group': 'block' }
const BOXES = new Set<Display>(['flex', 'inline-flex', 'grid', 'inline-grid'])

export function contextOf(c: Computed): Context { return c.cx ?? { fs: c.fs, rem: c.rem, vw: 0, vh: 0, pct: NaN, dark: c.dark, usedViewport: false } }

/** A line-height without a unit is inherited as a factor. */
const unitless = (t: Tok): boolean => typeof t === 'number' || (isFn(t) && t.a.every(x => typeof x === 'string' || unitless(x)))

function weight(t: Tok, p: Computed, cx: Context): number {
  const up = p.inh['font-weight']?.[0] as number ?? 400
  return t === 'bold' ? 700 : t === 'normal' ? 400 : t === 'bolder' ? up < 350 ? 400 : up < 550 ? 700 : 900 : t === 'lighter' ? up < 550 ? 100 : up < 750 ? 400 : 700 : length(t, cx) || 400
}
const resolveAlign = (t: Tok | undefined, rtl: boolean): Tok => t === undefined || t === 'start' ? rtl ? 'right' : 'left' : t === 'end' ? rtl ? 'left' : 'right' : t

/** Computed values: lengths in px, colors as numbers. Percentages stay, and so does currentcolor unless `current` is given. */
export function compute_(toks: Tok[], cx: Context, current = NaN): Tok[] {
  let out: Tok[] | null = null
  toks.forEach((t, i) => {
    const n = one(t, cx, current)
    if (n !== t) (out ??= toks.slice())[i] = n
  })
  return out ?? toks
}
function one(t: Tok, cx: Context, current: number): Tok {
  if (typeof t === 'number') return t
  if (typeof t === 'string') {
    if (t === 'transparent') return { c: 0 }
    if (t[0] === '"' || t === ',' || t === 'none' || t === 'auto' || t === 'normal') return t
    const c = color(t, current, cx)
    return Number.isNaN(c) ? t : { c }
  }
  if (isDim(t)) {
    if (/^(px|%|deg|ms|fr)$/.test(t[0])) return t
    const v = measure(t, cx)
    return v === null ? t : plain(v) ? ['px', v] : t
  }
  if (isColorTok(t) || !isFn(t)) return t
  if (isMath(t) || t.f === 'env') {
    const v = measure(t, cx)
    if (v === null) return t
    if (plain(v)) return numeric(t.a) ? v : angular(t.a) ? ['deg', v] : timed(t.a) ? ['ms', v] : ['px', v]
    return typeof v[0] === 'number' && v[0] === 0 ? ['%', v[1] as number] : { f: 'calc', a: [lenToTok(v)] }
  }
  const c = color(t, current, cx)
  if (!Number.isNaN(c)) return { c }
  const a = compute_(t.a, cx, current)
  return a === t.a ? t : { f: t.f, a }
}
const leaf = (a: Tok[], u: RegExp): boolean => a.some(t => isDim(t) ? u.test(t[0]) : isFn(t) && leaf(t.a, u))
const numeric = (a: Tok[]) => !leaf(a, /./)
const angular = (a: Tok[]) => leaf(a, /^deg$/), timed = (a: Tok[]) => leaf(a, /^ms$/)
type Lens = NonNullable<ReturnType<typeof measure>>
export function lenToTok(v: Lens): Tok {
  if (plain(v)) return ['px', v]
  if (typeof v[0] === 'string') return { f: v[0], a: (v.slice(1) as Lens[]).flatMap((x, i) => i ? [',', lenToTok(x)] : [lenToTok(x)]) }
  const [px, pct] = v as [number, number]
  return px === 0 ? ['%', pct] : { f: 'calc', a: [['%', pct], px < 0 ? '-' : '+', ['px', Math.abs(px)]] }
}

/** Does a value fit an @property syntax? */
function typed(v: Tok[], syntax: string): boolean {
  return syntax.split('|').some(s => {
    s = s.trim()
    const many = /[+#]$/.test(s), kind = s.replace(/[+#]$/, '')
    const items = many ? v.filter(t => t !== ',') : v
    if (!items.length || (!many && items.length > 1 && !/transform/.test(kind))) return false
    return items.every(t => {
      switch (kind) {
        case '<length>': return isDim(t) && t[0] === 'px' || t === 0
        case '<percentage>': return isDim(t) && t[0] === '%'
        case '<length-percentage>': return isDim(t) && /^(px|%)$/.test(t[0]) || t === 0 || isMath(t)
        case '<number>': case '<integer>': return typeof t === 'number'
        case '<angle>': return isDim(t) && t[0] === 'deg'
        case '<time>': return isDim(t) && t[0] === 'ms'
        case '<color>': return isColorTok(t) || t === 'currentcolor' || isFn(t)
        case '<image>': case '<url>': case '<transform-function>': case '<transform-list>': return isFn(t)
        case '<string>': return typeof t === 'string' && t[0] === '"'
        case '<custom-ident>': return typeof t === 'string'
        case '*': return true
      }
      return t === kind
    })
  })
}

function content(toks: Tok[] | undefined, el: StyleElement, c: Computed): Computed['content'] {
  if (!toks || toks[0] === 'none' || toks[0] === 'normal') return null
  const out: NonNullable<Computed['content']> = [], quotes = c.inh.quotes
  for (const t of toks) {
    if (t === '/') break // the alternative text
    if (typeof t === 'string') {
      if (t[0] === '"') out.push(t.slice(1))
      else if (t === 'open-quote') out.push(quotes && quotes.length > 1 ? String(quotes[0]).slice(1) : '\u201c')
      else if (t === 'close-quote') out.push(quotes && quotes.length > 1 ? String(quotes[1]).slice(1) : '\u201d')
    } else if (isFn(t)) {
      if (t.f === 'attr') out.push(el.getAttribute(String(t.a[0])) ?? (typeof t.a[2] === 'string' ? t.a[2].replace(/^"/, '') : ''))
      else if (t.f === 'url') out.push({ url: String(t.a[0]).slice(1) })
      else if (t.f === 'counter') out.push({ counter: String(t.a[0]), style: String(t.a[2] ?? 'decimal') })
      else if (t.f === 'counters') out.push({ counter: String(t.a[0]), sep: String(t.a[2]).slice(1), style: String(t.a[4] ?? 'decimal') })
    }
  }
  return out
}

/** A number at the start of an attribute, not below 0. null: none there. */
const whole = (v: string | null) => { const n = v === null ? NaN : parseInt(v); return Number.isNaN(n) ? null : Math.max(0, n) }
function hints(el: StyleElement): Decl[] | null {
  const svg = SVG.test(el.localName)
  if (!svg && !SIZED.test(el.localName)) return null
  const out: Decl[] = []
  for (const n of ['width', 'height']) {
    const v = el.getAttribute(n), x = v === null ? NaN : parseFloat(v)
    if (x >= 0) out.push([n, [[/%\s*$/.test(v!) ? '%' : 'px', x]]])
  }
  if (el.localName === 'table') { const n = whole(el.getAttribute('cellspacing')); if (n !== null) out.push(['border-spacing', [['px', n]]]) }
  if (el.localName === 'td' || el.localName === 'th') {
    let t = el.parentElement
    while (t && t.localName !== 'table') t = t.parentElement
    const v = t?.getAttribute('cellpadding'), n = v ? whole(v) ?? 0 : null // as in Chromium, text that is no number means 0
    if (n !== null) for (const side of ['top', 'right', 'bottom', 'left']) out.push(['padding-' + side, [['px', n]]])
  }
  if (el.localName === 'img' || el.localName === 'video' || el.localName === 'canvas') {
    const w = parseFloat(el.getAttribute('width') ?? ''), h = parseFloat(el.getAttribute('height') ?? '')
    if (w > 0 && h > 0) out.push(['aspect-ratio', ['auto', w, '/', h]])
  }
  if (svg) for (const n of SVG_ATTRIBUTES) {
    const v = el.getAttribute(n)
    if (v !== null) {
      const toks = tokenize(v)
      // A bare number is a length here.
      expand(n, toks.map(t => typeof t === 'number' && /^(font-size|letter-spacing|stroke-width)$/.test(n) ? ['px', t] as Tok : t), (l, t) => out.push([l, t]))
    }
  }
  return out.length ? out : null
}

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

export function evaluate(m: Cond, ask: (name: string, op: string, value: Tok[]) => boolean): boolean {
  if (typeof m === 'boolean') return m
  switch (m[0]) {
    case 'and': return (m.slice(1) as Cond[]).every(x => evaluate(x, ask))
    case 'or': return (m.slice(1) as Cond[]).some(x => evaluate(x, ask))
    case 'not': return !evaluate(m[1], ask)
    case 'if': return ask(m[1], m[2], m[3])
  }
}
function feature(name: string, op: string, value: Tok[], box: { width: number; height: number }, cx: Context): boolean {
  if (name === 'orientation') return !op || value[0] === (box.height >= box.width ? 'portrait' : 'landscape')
  let have: number
  if (name === 'width') have = box.width
  else if (name === 'height') have = box.height
  else if (name === 'aspect-ratio') have = box.width / box.height
  else return false
  if (!op) return have > 0
  const slash = value.indexOf('/'), want = slash > 0 ? length(value[0], cx) / length(value[slash + 1], cx) : length(value[0], cx)
  return compare(have, op, want)
}
const compare = (a: number, op: string, b: number) => op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : op === '>=' ? a >= b : Math.abs(a - b) < 1e-3

export function mediaFeature(name: string, op: string, value: Tok[], env: Env, base: Context): boolean {
  const v = value[0], cx = { ...base, fs: 16, rem: 16 }
  switch (name) {
    case 'width': case 'height': case 'aspect-ratio': case 'orientation': case 'device-width': case 'device-height': return feature(name.replace('device-', ''), op, value, env, cx)
    case 'prefers-color-scheme': return !op || v === (env.dark ? 'dark' : 'light')
    case 'hover': case 'any-hover': return op ? v === (env.hover ? 'hover' : 'none') : env.hover
    case 'pointer': case 'any-pointer': return !op || v === 'fine'
    case 'prefers-reduced-motion': return op ? v === (env.reducedMotion ? 'reduce' : 'no-preference') : !!env.reducedMotion
    case 'resolution': return !op || compare(env.scale ?? 2, op, length(v, cx))
    case '-webkit-device-pixel-ratio': return !op || compare(env.scale ?? 2, op, length(v, cx))
    case 'prefers-contrast': case 'prefers-reduced-transparency': case 'prefers-reduced-data': return v === 'no-preference'
    case 'forced-colors': case 'inverted-colors': return v === 'none'
    case 'color': return !op || compare(8, op, length(v, cx))
    case 'color-gamut': return !op || v === 'srgb' || v === 'p3'
    case 'dynamic-range': case 'video-dynamic-range': return !op || v === 'standard'
    case 'scripting': return !op || v === 'enabled'
    case 'update': return !op || v === 'fast'
    case 'display-mode': return !op || v === 'browser'
    case 'overflow-block': case 'overflow-inline': return !op || v === 'scroll'
    case 'grid': case 'monochrome': return !!op && v === 0
  }
  return false
}

// ---- inline styles ----

const UNITLESS = /^(opacity|z-index|order|flex|flex-grow|flex-shrink|font-weight|line-height|aspect-ratio|column-count|columns|scale|zoom|tab-size|orphans|widows|grid-.*|animation-iteration-count|-webkit-line-clamp|fill-opacity|stroke-opacity|stop-opacity|stroke-width|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|border-image-slice|border-image-width|border-image-outset)$/
const kebab = new Map<string, string>()
const isDecls = (s: object): s is InlineStyle => '_key' in s

/** The part of an inline style that matters here, as CSS text. It is part of the cache key. */
function inlineKey(style: Record<string, string | number> | InlineStyle): string {
  if (isDecls(style)) return style._key
  let out = ''
  for (const k in style) {
    let name = kebab.get(k)
    if (name === undefined) kebab.set(k, name = known(k.startsWith('--') ? k : k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()).replace(/^ms-/, '-ms-')))
    const v = style[k]
    if (!name || v === null || v === undefined || v === '' || typeof v === 'boolean') continue
    out += '\n' + name + ':' + (typeof v === 'number' && v !== 0 && !UNITLESS.test(name) && !name.startsWith('--') ? v + 'px' : v)
  }
  return out
}
function inlineOf(style: Record<string, string | number> | InlineStyle, text: string): { n: Decl[]; i: Decl[] } {
  if (isDecls(style)) return { n: style._normal, i: style._important }
  const n: Decl[] = [], i: Decl[] = []
  for (const line of text.split('\n')) {
    const at = line.indexOf(':')
    if (at < 0) continue
    // The DOM keeps the priority of setProperty(name, value, 'important') in the value.
    const bang = /\s*!\s*important\s*$/i.exec(line), out = bang ? i : n
    const name = line.slice(0, at), toks = tokenize(line.slice(at + 1, bang?.index))
    if (name.startsWith('--')) out.push([name, toks])
    else if (/var\(/.test(line)) out.push([name, toks, 1])
    else expand(name, toks, (l, t) => out.push([l, t]))
  }
  return { n, i }
}
