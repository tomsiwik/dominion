import { compileDecl, compileRules, isDecl, parseMedia, parseRules, parseSelectors, supports, type RawDecl, type RawRule } from './parse.ts'
import { known, longhands, SHORTHANDS, WIDE } from './props.ts'
import { text } from './resolve.ts'
import { evaluate, mediaFeature, type Env } from './runtime.ts'
import type { CompiledSheet, Decl, InlineStyle } from './types.ts'

const fail = (name: string, message: string): never => { throw typeof DOMException === 'function' ? new DOMException(message, name) : Object.assign(new Error(message), { name }) }
const kebabs = new Map<string, string>()
const kebab = (p: string) => {
  let k = kebabs.get(p)
  if (k === undefined) kebabs.set(p, k = p === 'cssFloat' ? 'float' : p.startsWith('--') || p.includes('-') ? p : p.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).replace(/^(webkit|moz|ms)-/, '-$1-'))
  return k
}

/** el.style and rule.style. Properties read and write as style.color, style['background-color'] and style.setProperty(). */
export class CSSStyleDeclaration implements InlineStyle {
  [name: string]: any
  _map = new Map<string, { value: string; important: boolean; decls: Decl[] }>()
  _changed: () => void
  _rule: CSSRule | null
  _text: string | null = ''
  _lists: { n: Decl[]; i: Decl[] } | null = null
  constructor(css = '', changed: () => void = () => {}, rule: CSSRule | null = null) {
    this._changed = changed; this._rule = rule
    this._load(css)
    return new Proxy(this, HANDLER)
  }
  _load(css: string) { this._map.clear(); for (const d of parseRules(css, true)) if (isDecl(d)) this._put(d); this._drop() }
  _drop() { this._text = null; this._lists = null }
  /** Longhands are stored one by one, so that a later margin-top replaces part of an earlier margin. */
  _put([name, value, important]: RawDecl): boolean {
    const decls: Decl[] = []
    if (!value.trim() && !name.startsWith('--') || !compileDecl([name, value, important], decls) || !decls.length) return false
    const pending = decls[0].length === 3 // var(): not split up before it is known
    for (const d of decls) {
      const names = pending ? longhands(d[0]) : [d[0].replace('>', '')]
      if (pending && names.length > 1) for (const n of names) this._map.delete(n.replace('>', ''))
      const key = pending ? d[0] : names[0]
      // A property keeps its place, unless a var() shorthand around it makes the order matter.
      if (pending || d[0][0] === '>' || [...this._map.values()].some(v => v.decls[0].length === 3)) this._map.delete(key)
      this._map.set(key, { value: d[0].startsWith('--') || pending ? value.trim() : text(d[1]), important, decls: [d] })
    }
    return true
  }
  get _key(): string { return this._map.size ? '\n' + this.cssText : '' }
  _split() {
    if (!this._lists) { this._lists = { n: [], i: [] }; for (const v of this._map.values()) (v.important ? this._lists.i : this._lists.n).push(...v.decls) }
    return this._lists
  }
  get _normal() { return this._split().n }
  get _important() { return this._split().i }

  get cssText(): string { return this._text ??= serialize(this) }
  set cssText(css: string) { this._load(String(css)); this._changed() }
  get length() { return this._map.size }
  get parentRule() { return this._rule }
  item(i: number): string { return [...this._map.keys()][i] ?? '' }
  getPropertyValue(name: string): string {
    const k = known(name)
    const own = this._map.get(k)
    if (own) return own.value
    const longs = SHORTHANDS[k]
    if (!longs) return ''
    const v = longs.map(l => this._map.get(l.replace('>', '')))
    return v.every(x => x) && v.every(x => x!.important === v[0]!.important) ? join(k, v.map(x => x!.value)) : ''
  }
  getPropertyPriority(name: string): string {
    const k = known(name), v = [k, ...(SHORTHANDS[k] ?? [])].map(l => this._map.get(l.replace('>', ''))).find(Boolean)
    return v?.important ? 'important' : ''
  }
  setProperty(name: string, value: string | null, priority = '') {
    const v = value === null || value === undefined ? '' : String(value)
    if (!v.trim() && !(name.startsWith('--') && v)) { this.removeProperty(name); return }
    if (priority && priority.toLowerCase() !== 'important') return
    const before = this._text
    if (this._put([name.startsWith('--') ? name : name.toLowerCase(), v, !!priority])) { this._drop(); if (this.cssText !== before) this._changed() }
  }
  removeProperty(name: string): string {
    const old = this.getPropertyValue(name), k = known(name)
    let hit = this._map.delete(k)
    for (const l of longhands(k)) hit = this._map.delete(l.replace('>', '')) || hit
    if (hit) { this._drop(); this._changed() }
    return old
  }
  [Symbol.iterator]() { return this._map.keys() }
}
const HANDLER: ProxyHandler<CSSStyleDeclaration> = {
  get(t, p) {
    if (typeof p === 'symbol' || p in t) return Reflect.get(t, p)
    if (/^\d+$/.test(p)) return t.item(+p) || undefined
    return known(kebab(p)) ? t.getPropertyValue(kebab(p)) : undefined
  },
  set(t, p, v) {
    if (typeof p === 'symbol' || p in t) return Reflect.set(t, p, v)
    if (known(kebab(p)) && !p.startsWith('--')) t.setProperty(kebab(p), v)
    else (t as any)[p] = v
    return true
  },
  has: (t, p) => typeof p === 'string' && !p.startsWith('--') && known(kebab(p)) !== '' || p in t,
  ownKeys: t => [...t._map.keys()].map((_, i) => String(i)),
  getOwnPropertyDescriptor: (t, p) => typeof p === 'string' && /^\d+$/.test(p) && +p < t._map.size ? { value: t.item(+p), enumerable: true, configurable: true } : undefined,
}
/** Four equal sides as one, and the rest side by side. */
function join(name: string, v: string[]): string {
  if (v.every(x => x === v[0]) && (WIDE.has(v[0]) || v.length === 2 || v.length === 4 && /^(margin|padding|inset|border|scroll|overscroll)/.test(name))) return v[0]
  if (v.length === 4 && /^(margin|padding|inset|scroll|border-(width|style|color|radius))/.test(name)) return v[1] !== v[3] ? v.join(' ') : v[0] !== v[2] ? v.slice(0, 3).join(' ') : `${v[0]} ${v[1]}`
  if (v.length === 12) { const g = [0, 4, 8].map(i => v.slice(i, i + 4)); return g.every(x => x.every(y => y === x[0])) ? g.map(x => x[0]).join(' ') : '' }
  return name.startsWith('grid-') ? v.join(' / ') : v.join(' ')
}
const JOINED = ['margin', 'padding', 'inset', 'border', 'border-width', 'border-style', 'border-color', 'border-radius', 'border-top', 'border-right', 'border-bottom', 'border-left', 'overflow', 'gap', 'flex', 'outline']
function serialize(s: CSSStyleDeclaration): string {
  const done = new Set<string>(), out: string[] = []
  for (const [name, v] of s._map) {
    if (done.has(name)) continue
    const short = JOINED.find(j => SHORTHANDS[j].includes(name) && s.getPropertyValue(j) !== '')
    if (short) for (const l of SHORTHANDS[short]) done.add(l)
    out.push(`${short ?? name}: ${short ? s.getPropertyValue(short) : v.value}${v.important ? ' !important' : ''};`)
  }
  return out.join(' ')
}

export class MediaList {
  _text: string; _changed: () => void
  constructor(text: string, changed: () => void) { this._text = text; this._changed = changed }
  get mediaText() { return this._text }
  set mediaText(v: string) { this._text = v; this._changed() }
  get length() { return this._text ? this._text.split(',').length : 0 }
  toString() { return this._text }
}

/** Rules keep what they were written as, and children only where the object model has them. */
export class CSSRule {
  parentStyleSheet: CSSStyleSheet | null = null
  parentRule: CSSRule | null = null
  _raw: RawRule
  constructor(raw: RawRule, sheet: CSSStyleSheet | null, parent: CSSRule | null) { this._raw = raw; this.parentStyleSheet = sheet; this.parentRule = parent }
  get type(): number { return ({ '': 1, import: 3, media: 4, 'font-face': 5, page: 6, keyframes: 7, namespace: 10, supports: 12 } as Record<string, number>)[this._raw.at.replace(/^-\w+-/, '')] ?? 0 }
  get cssText(): string { return print(this._raw) }
  _touch() { this.parentStyleSheet?._change() }
}
class Grouping extends CSSRule {
  _rules: CSSRule[] | null = null
  get cssRules(): CSSRule[] { return this._rules ??= (this._raw.body ?? []).filter(x => !isDecl(x)).map(x => wrap(x as RawRule, this.parentStyleSheet, this)) }
  insertRule(css: string, index = 0): number {
    const rules = this.cssRules
    if (index > rules.length) fail('IndexSizeError', `The index ${index} is larger than the number of rules, ${rules.length}`)
    const r = single(css, true), at = rules[index]
    this._raw.body!.splice(at ? this._raw.body!.indexOf(at._raw) : this._raw.body!.length, 0, r)
    rules.splice(index, 0, wrap(r, this.parentStyleSheet, this))
    this._touch()
    return index
  }
  deleteRule(index: number) {
    const r = this.cssRules[index] ?? fail('IndexSizeError', `There is no rule at index ${index}`)
    this._raw.body!.splice(this._raw.body!.indexOf(r._raw), 1)
    this.cssRules.splice(index, 1)
    this._touch()
  }
}
export class CSSGroupingRule extends Grouping {}
export class CSSConditionRule extends CSSGroupingRule { get conditionText() { return this._raw.prelude } }
export class CSSMediaRule extends CSSConditionRule {
  get media() { return new MediaList(this._raw.prelude, () => {}) }
  get matches() { return true }
}
export class CSSSupportsRule extends CSSConditionRule {}
export class CSSContainerRule extends CSSConditionRule {}
export class CSSLayerBlockRule extends CSSGroupingRule { get name() { return this._raw.prelude } }
export class CSSLayerStatementRule extends CSSRule { get nameList() { return this._raw.prelude.split(',').map(s => s.trim()) } }
export class CSSImportRule extends CSSRule {}
export class CSSPropertyRule extends CSSRule { get name() { return this._raw.prelude } }

const styled = (r: CSSRule): CSSStyleDeclaration => {
  const s: CSSStyleDeclaration = new CSSStyleDeclaration((r._raw.body ?? []).filter(isDecl).map(printDecl).join(' '), () => {
    r._raw.body = [...parseRules(s.cssText, true), ...r._raw.body!.filter(x => !isDecl(x))]
    r._touch()
  }, r)
  return s
}
export class CSSStyleRule extends Grouping {
  _style: CSSStyleDeclaration | null = null
  get selectorText() { return this._raw.prelude }
  set selectorText(v: string) { if (parseSelectors(v)) { this._raw.prelude = v; this._touch() } }
  get style(): CSSStyleDeclaration { return this._style ??= styled(this) }
  set style(v: any) { this.style.cssText = v }
}
export class CSSFontFaceRule extends CSSRule {
  get style() { return { getPropertyValue: (n: string) => (this._raw.body!.find(d => isDecl(d) && d[0] === n) as RawDecl | undefined)?.[1] ?? '' } }
}
export class CSSKeyframeRule extends CSSRule {
  _style: CSSStyleDeclaration | null = null
  get keyText() { return this._raw.prelude }
  get style() { return this._style ??= styled(this) }
}
export class CSSKeyframesRule extends CSSRule {
  _rules: CSSRule[] | null = null
  get name() { return this._raw.prelude }
  set name(v: string) { this._raw.prelude = v; this._touch() }
  get cssRules() { return this._rules ??= (this._raw.body ?? []).filter(x => !isDecl(x)).map(x => new CSSKeyframeRule(x as RawRule, this.parentStyleSheet, this)) }
  appendRule(css: string) { this._raw.body!.push(...parseRules(`@keyframes x{${css}}`).flatMap(r => (r as RawRule).body!)); this._rules = null; this._touch() }
  findRule(key: string) { return this.cssRules.findLast(r => (r as CSSKeyframeRule).keyText === key) ?? null }
}

const CLASSES: Record<string, typeof CSSRule> = { '': CSSStyleRule, media: CSSMediaRule, supports: CSSSupportsRule, container: CSSContainerRule, layer: CSSLayerBlockRule, 'font-face': CSSFontFaceRule, keyframes: CSSKeyframesRule, import: CSSImportRule, property: CSSPropertyRule }
function wrap(raw: RawRule, sheet: CSSStyleSheet | null, parent: CSSRule | null): CSSRule {
  const name = raw.at.replace(/^-\w+-/, '')
  return new (name === 'layer' && !raw.body ? CSSLayerStatementRule : CLASSES[name] ?? CSSGroupingRule)(raw, sheet, parent)
}
const printDecl = (d: RawDecl) => `${d[0]}: ${d[1]}${d[2] ? ' !important' : ''};`
function print(r: RawRule): string {
  const head = r.at ? `@${r.at}${r.prelude ? ' ' + r.prelude : ''}` : r.prelude
  if (!r.body) return head + ';'
  const flat = r.body.every(isDecl)
  return flat ? `${head} { ${r.body.map(d => printDecl(d as RawDecl) + ' ').join('')}}` : `${head} {\n${r.body.map(x => '  ' + (isDecl(x) ? printDecl(x) : print(x))).join('\n')}\n}`
}
/** The one rule in a text, or a SyntaxError as browsers throw it. */
function single(css: string, nested = false): RawRule {
  const rules = parseRules(css).filter(x => !isDecl(x)) as RawRule[], r = rules[0]
  if (rules.length !== 1 || !r.at && !parseSelectors(r.prelude, nested ? [{ parts: [[['any']]], comb: [] }] : null)) fail('SyntaxError', `Failed to parse the rule '${css.slice(0, 200)}'`)
  return r
}

/** A sheet of a <style>, of new CSSStyleSheet(), or of adoptedStyleSheets. */
export class CSSStyleSheet {
  type = 'text/css'; href: string | null = null; title: string | null = null; parentStyleSheet = null; ownerRule = null
  ownerNode: any = null
  media: MediaList
  _raw: RawRule[] = []; _rules: CSSRule[] | null = null; _off = false
  _compiled: CompiledSheet | null = null
  _listeners = new Set<(s: CSSStyleSheet) => void>()
  constructor(options: { media?: string | MediaList; disabled?: boolean } = {}) {
    this.media = new MediaList(String(options.media ?? ''), () => this._change())
    this._off = !!options.disabled
  }
  /** Calls back after each change, once for each edit. The DOM batches. */
  _listen(f: (s: CSSStyleSheet) => void) { this._listeners.add(f); return () => { this._listeners.delete(f) } }
  _change() { this._compiled = null; for (const f of this._listeners) f(this) }
  /** What styler.setSheet takes, or null when it does not apply. */
  _sheet(): CompiledSheet | null {
    if (this._off || !this._raw.length) return null
    return this._compiled ??= compileRules(this.media._text ? [{ at: 'media', prelude: this.media._text, body: this._raw }] : this._raw)
  }
  get disabled() { return this._off }
  set disabled(v: boolean) { if (this._off !== !!v) { this._off = !!v; this._change() } }
  get cssRules(): CSSRule[] { return this._rules ??= this._raw.map(r => wrap(r, this, null)) }
  get rules() { return this.cssRules }
  insertRule(css: string, index = 0): number {
    if (index > this._raw.length) fail('IndexSizeError', `The index ${index} is larger than the number of rules, ${this._raw.length}`)
    const r = single(css)
    this._raw.splice(index, 0, r)
    this._rules?.splice(index, 0, wrap(r, this, null))
    this._change()
    return index
  }
  deleteRule(index: number) {
    if (index < 0 || index >= this._raw.length) fail('IndexSizeError', `There is no rule at index ${index}`)
    this._raw.splice(index, 1)
    this._rules?.splice(index, 1)
    this._change()
  }
  addRule(selector: string, block: string, index = this._raw.length) { this.insertRule(`${selector}{${block}}`, index); return -1 }
  removeRule(index = 0) { this.deleteRule(index) }
  replaceSync(css: string) { this._raw = parseRules(css).filter(r => !isDecl(r)) as RawRule[]; this._rules = null; this._change() }
  replace(css: string): Promise<this> { this.replaceSync(css); return Promise.resolve(this) }
}

/** matchMedia. Call _update() when the window changes: it tells listeners when the answer did. */
export class MediaQueryList {
  media: string; onchange: ((e: any) => void) | null = null
  _env: () => Env; _was: boolean; _handlers = new Set<any>()
  constructor(query: string, env: () => Env) { this.media = query.trim(); this._env = env; this._was = this.matches }
  get matches(): boolean {
    const env = this._env(), cx = { fs: 16, rem: 16, vw: env.width, vh: env.height, pct: NaN, dark: env.dark, usedViewport: false }
    return evaluate(parseMedia(this.media), (n, op, v) => mediaFeature(n, op, v, env, cx))
  }
  addEventListener(type: string, f: any) { if (type === 'change' && f) this._handlers.add(f) }
  removeEventListener(_: string, f: any) { this._handlers.delete(f) }
  addListener(f: any) { this.addEventListener('change', f) }
  removeListener(f: any) { this._handlers.delete(f) }
  _update() {
    const now = this.matches
    if (now === this._was) return
    this._was = now
    const e = { type: 'change', matches: now, media: this.media, target: this, currentTarget: this }
    this.onchange?.(e)
    for (const f of [...this._handlers]) typeof f === 'function' ? f.call(this, e) : f.handleEvent(e)
  }
}

export const CSS = {
  supports(a: string, value?: string): boolean {
    if (value === undefined) return supports(a) || supports(`(${a})`)
    return !/!\s*important/i.test(value) && compileDecl([a.startsWith('--') ? a : a.toLowerCase(), value, false], [])
  },
  /** https://drafts.csswg.org/cssom/#serialize-an-identifier */
  escape(s: string): string {
    s = String(s)
    return [...s].map((c, i) => {
      const n = c.codePointAt(0)!
      if (n === 0) return '\ufffd'
      if (n < 32 || n === 127 || /\d/.test(c) && (i === 0 || i === 1 && s[0] === '-')) return `\\${n.toString(16)} `
      if (n >= 128 || /[\w-]/.test(c) && !(c === '-' && s.length === 1)) return c
      return '\\' + c
    }).join('')
  },
}
