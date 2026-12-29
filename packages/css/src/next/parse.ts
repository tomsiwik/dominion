import { expand, known } from './props.ts'
import * as S from './types.ts'
import type { CompiledSheet, Cond, Decl, Selector, Simple, Tok } from './types.ts'
import { hasVar, isFn, split, tokenize, unescape } from './value.ts'

/** A rule as written. at is '' for a style rule. body holds declarations and nested rules in order. */
export interface RawRule { at: string; prelude: string; body: (RawRule | RawDecl)[] | null }
export type RawDecl = [name: string, value: string, important: boolean]
export const isDecl = (x: RawRule | RawDecl): x is RawDecl => Array.isArray(x)

const SKIP = /[^{};"'()[\]\\/]+/y
/** Splits CSS into rules and declarations. Never throws: what it can't read is skipped, as in a browser. */
export function parseRules(css: string, inStyle = false): (RawRule | RawDecl)[] {
  const top: (RawRule | RawDecl)[] = [], stack: { list: (RawRule | RawDecl)[]; style: boolean }[] = [{ list: top, style: inStyle }]
  let from = 0, depth = 0, i = 0, text = ''
  const take = (end: number) => { const t = (text + css.slice(from, end)).trim(); text = ''; from = end + 1; depth = 0; return t }
  for (; i < css.length; i++) {
    SKIP.lastIndex = i
    if (SKIP.test(css)) i = SKIP.lastIndex
    const ch = css[i], now = stack[stack.length - 1]
    if (ch === undefined) break
    if (ch === '\\') i++
    else if (ch === '/') {
      if (css[i + 1] !== '*') continue
      text += css.slice(from, i) + ' '
      i = css.indexOf('*/', i + 2) + 1
      if (i === 0) i = css.length
      from = i + 1
    } else if (ch === '"' || ch === "'") { while (++i < css.length && css[i] !== ch) if (css[i] === '\\') i++ }
    else if (ch === '(' && /url$/i.test(css.slice(i - 3, i)) && !/["']/.test(/\s*(.)/.exec(css.slice(i + 1, i + 9))?.[1] ?? '')) i = Math.max(i, css.indexOf(')', i))
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    else if (ch === '{') {
      // A custom property may hold braces.
      if (now.style && /^\s*--[\w-]+\s*:/.test(text + css.slice(from, i))) {
        for (let n = 1; n && ++i < css.length;) n += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0
        continue
      }
      if (depth) continue
      const prelude = take(i), at = /^@([\w-]+)/.exec(prelude), name = at ? at[1].toLowerCase() : ''
      const rule: RawRule = { at: name, prelude: at ? prelude.slice(at[0].length).trim() : prelude, body: [] }
      now.list.push(rule)
      stack.push({ list: rule.body!, style: name ? now.style || !/^(media|supports|layer|container|scope|starting-style|(-\w+-)?keyframes)$/.test(name) : true })
    } else if (ch === ';' && !depth || ch === '}') {
      statement(take(i), now)
      if (ch === '}' && stack.length > 1) stack.pop()
    }
  }
  statement(take(css.length), stack[stack.length - 1])
  return top
}
function statement(text: string, to: { list: (RawRule | RawDecl)[]; style: boolean }) {
  if (!text) return
  const at = /^@([\w-]+)/.exec(text)
  if (at) to.list.push({ at: at[1].toLowerCase(), prelude: text.slice(at[0].length).trim(), body: null })
  else if (to.style) { const d = parseDecl(text); if (d) to.list.push(d) }
}
export function parseDecl(text: string): RawDecl | null {
  const colon = text.indexOf(':'), name = text.slice(0, colon).trim()
  if (colon < 1 || !/^[-\w\\\u0080-\uffff]+$/.test(name)) return null
  const value = text.slice(colon + 1).trim(), bang = /\s*!\s*important$/i.exec(value)
  return [name.startsWith('--') ? unescape(name) : name.toLowerCase(), bang ? value.slice(0, bang.index) : value, !!bang]
}

/** null when the browser would drop the declaration. */
export function compileDecl([name, value]: RawDecl, out: Decl[]): boolean {
  const prop = known(name)
  if (!prop) return false
  const toks = tokenize(value)
  if (prop.startsWith('--')) out.push([prop, toks])
  else if (hasVar(toks)) out.push([prop, toks, 1])
  else return expand(prop, toks, (l, t) => out.push([l, t]))
  return true
}

export const parseSheet = (css: string): CompiledSheet => compileRules(parseRules(css))
export const emptySheet = (): CompiledSheet => ({ layers: [], media: [], containers: [], blocks: [], rules: [], props: {}, frames: {}, fonts: [], imports: [] })

interface Scope { path: string[]; media: Cond[]; container: number; parent: Selector[] | null; start: boolean }
let anonymous = 0

export function compileRules(raw: (RawRule | RawDecl)[], sheet = emptySheet()): CompiledSheet {
  const conds = new Map<string, number>()
  const layer = (path: string[]) => {
    for (let i = 1; i <= path.length; i++) {
      const name = path.slice(0, i).join('.')
      if (!sheet.layers.includes(name)) sheet.layers.push(name)
    }
    return sheet.layers.indexOf(path.join('.'))
  }
  const block = (decls: RawDecl[], sels: Parsed[], at: Scope) => {
    const b: { n: Decl[]; i: Decl[] } = { n: [], i: [] }
    for (const d of decls) compileDecl(d, d[2] ? b.i : b.n)
    if (!b.n.length && !b.i.length) return
    let m = -1
    if (at.media.length) {
      const c: Cond = at.media.length === 1 ? at.media[0] : ['and', ...at.media], key = JSON.stringify(c)
      m = conds.get(key) ?? -1
      if (m < 0) conds.set(key, m = sheet.media.push(c) - 1)
    }
    const n = sheet.blocks.push(b) - 1, l = at.path.length ? layer(at.path) : -1
    for (const { sel, pe } of sels) {
      const extra: S.RuleExtra = {}
      if (pe) extra.pe = pe
      if (at.container >= 0) extra.c = at.container
      if (at.start) extra.start = 1
      sheet.rules.push(pe || at.container >= 0 || at.start ? [sel, specificity(sel) + (pe ? 1 : 0), l, m, n, extra] : [sel, specificity(sel), l, m, n])
    }
  }
  /** sels: the style rule we are inside, whose own declarations may be spread between nested rules. */
  const walk = (list: (RawRule | RawDecl)[], at: Scope, sels: Parsed[] | null) => {
    let decls: RawDecl[] = []
    const flush = () => { if (decls.length && sels) block(decls, sels, at); decls = [] }
    for (const x of list) {
      if (isDecl(x)) { decls.push(x); continue }
      flush()
      const { prelude, body } = x, name = x.at.replace(/^-\w+-/, '')
      if (!name) {
        const own = parseSelectors(prelude, at.parent)
        if (own?.length) walk(body!, { ...at, parent: own.filter(p => !p.pe).map(p => p.sel) }, own)
      } else if (name === 'media') { const m = parseMedia(prelude); if (m !== false && body) walk(body, m === true ? at : { ...at, media: [...at.media, m] }, sels) }
      else if (name === 'supports') { if (body && supports(prelude)) walk(body, at, sels) }
      else if (name === 'layer') {
        const names = prelude ? prelude.split(',').map(n => n.trim().split('.')) : [[`#${anonymous++}`]]
        if (!body) for (const n of names) layer([...at.path, ...n])
        else { const path = [...at.path, ...names[0]]; layer(path); walk(body, { ...at, path }, sels) }
      } else if (name === 'container' && body) {
        const [, own = '', rest] = /^(?!not\b|style\b|scroll-state\b)([-\w\\\u0080-\uffff]+(?=\s|$))?\s*([^]*)$/.exec(prelude) ?? [, '', prelude]
        const cond = rest ? condition(tokenize(rest)) : true
        // Nested container queries both have to hold; the outer one is folded in by name.
        const outer = at.container >= 0 ? sheet.containers[at.container] : null
        walk(body, { ...at, container: sheet.containers.push({ name: unescape(own), if: outer && outer.name === unescape(own) ? ['and', outer.if, cond] : cond }) - 1 }, sels)
      } else if (name === 'starting-style' && body) walk(body, { ...at, start: true }, sels)
      else if (name === 'scope' && body) {
        const root = parseSelectors(/\(([^]*?)\)\s*(to\s*\(|$)/.exec(prelude)?.[1] ?? ':root', at.parent)?.map(p => p.sel) ?? []
        walk(body, { ...at, parent: root.length ? [{ parts: [[['where', root]]], comb: [] }] : at.parent }, sels)
      } else if (name === 'keyframes' && body) sheet.frames[unescape(prelude.replace(/^["']|["']$/g, ''))] = keyframes(body)
      else if (name === 'property' && body) {
        const d = descriptors(body), syntax = (d.syntax ?? '"*"').replace(/^["']|["']$/g, '')
        sheet.props[prelude] = [d.inherits !== 'false', d['initial-value'] === undefined ? null : tokenize(d['initial-value']), syntax]
      } else if (name === 'font-face' && body) sheet.fonts.push(descriptors(body))
      else if (name === 'import') sheet.imports.push(prelude)
    }
    flush()
  }
  walk(raw, { path: [], media: [], container: -1, parent: null, start: false }, null)
  return sheet
}
const descriptors = (body: (RawRule | RawDecl)[]) => Object.fromEntries(body.filter(isDecl).map(d => [d[0], d[1]]))

export function keyframes(body: (RawRule | RawDecl)[]): [number, Decl[]][] {
  const out: [number, Decl[]][] = []
  for (const r of body) if (!isDecl(r) && r.body) {
    const decls: Decl[] = []
    for (const d of r.body) if (isDecl(d) && !d[2]) compileDecl(d, decls)
    for (const k of r.prelude.split(',')) {
      const t = k.trim().toLowerCase(), n = t === 'from' ? 0 : t === 'to' ? 100 : parseFloat(t)
      if (n >= 0 && n <= 100) out.push([n / 100, decls])
    }
  }
  return out.sort((a, b) => a[0] - b[0])
}

// ---- selectors ----

export interface Parsed { sel: Selector; pe: string }

/** null when any of them is invalid, which drops the whole rule. */
export function parseSelectors(text: string, parent: Selector[] | null = null): Parsed[] | null {
  const out: Parsed[] = []
  for (const part of splitTop(text)) {
    const p = parseSelector(part, parent, parent ? 'nested' : '')
    if (!p) return null
    out.push(p)
  }
  return out
}
function splitTop(text: string): string[] {
  const out: string[] = []
  let depth = 0, from = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === '"' || c === "'") { while (++i < text.length && text[i] !== c) if (text[i] === '\\') i++ }
    else if (c === ',' && !depth) { out.push(text.slice(from, i)); from = i + 1 }
  }
  out.push(text.slice(from))
  return out.map(s => s.trim())
}

const NAME = /(?:[-\w\u0080-\uffff]|\\[\da-f]{1,6}\s?|\\[^])+/iy
const PSEUDO_ELEMENT = /^(before|after|first-line|first-letter|placeholder|marker|selection|backdrop|file-selector-button|cue|part|slotted|details-content|view-transition.*|highlight|target-text|spelling-error|grammar-error|picker.*|checkmark|scroll-.*|column|-webkit-.*)$/
const STATES: Record<string, number> = {
  hover: S.HOVER, active: S.ACTIVE, focus: S.FOCUS, 'focus-visible': S.FOCUS_VISIBLE, 'focus-within': S.FOCUS_WITHIN, checked: S.CHECKED, indeterminate: S.INDETERMINATE,
  'placeholder-shown': S.PLACEHOLDER_SHOWN, invalid: S.INVALID, 'user-invalid': S.INVALID, 'out-of-range': S.INVALID, open: S.OPEN, 'popover-open': S.OPEN, modal: S.OPEN, target: S.TARGET,
}
const NEVER = /^(visited|host-context|autofill|-webkit-autofill|fullscreen|state|future|past|playing|paused|picture-in-picture|blank|-webkit-.*|active-view-transition|has-slotted|target-within|current)$/
const one = (...simple: Simple[]): Selector => ({ parts: [simple], comb: [] })
const attr = (name: string): Simple => ['attr', name, '', '', false]
const FIELDS: Simple = ['is', ['input', 'select', 'textarea', 'button', 'fieldset', 'option', 'optgroup'].map(t => one(['tag', t]))]
const INPUTS: Simple = ['is', ['input', 'select', 'textarea'].map(t => one(['tag', t]))]

/** mode 'nested' puts the parent in front unless `&` is there. 'relative' allows a leading combinator, for :has(). */
function parseSelector(text: string, parent: Selector[] | null, mode: '' | 'nested' | 'relative' | 'inner'): Parsed | null {
  let i = 0, pe = '', amp = false
  const parts: Simple[][] = [[]], comb: string[] = []
  const name = () => { NAME.lastIndex = i; const m = NAME.exec(text); if (!m) return ''; i = NAME.lastIndex; return unescape(m[0]) }
  const parens = () => {
    let depth = 0
    const from = i + 1
    for (; i < text.length; i++) {
      const c = text[i]
      if (c === '\\') i++
      else if (c === '"' || c === "'") { while (++i < text.length && text[i] !== c) if (text[i] === '\\') i++ }
      else if (c === '(') depth++
      else if (c === ')' && !--depth) return text.slice(from, i++)
    }
    return text.slice(from)
  }
  /** Drops what can't be parsed, as :is() and :where() do. */
  const list = (t: string, m: 'inner' | 'relative') => splitTop(t).map(s => parseSelector(s, parent, m)).filter(p => p && !p.pe).map(p => p!.sel)
  let started = false
  while (i < text.length) {
    const now = parts[0], c = text[i]
    const gap = /^\s*([>+~]|\|\|)?\s*/.exec(text.slice(i))![0]
    if (gap) {
      i += gap.length
      if (i >= text.length) { if (gap.trim()) return null; break }
      const k = gap.trim() || ' '
      if (!started && !now.length) {
        if (k === ' ') continue
        if (mode === 'relative') now.push(['scope'])
        else if (mode === 'nested') { now.push(...ref(parent!)); amp = true } else return null
      }
      parts.unshift([]); comb.unshift(k)
      started = true
      continue
    }
    if (pe && c !== ':') return null
    started = true
    if (c === '*') { i++; if (text[i] === '|') i++; else now.push(['any']) }
    else if (c === '|') i++
    else if (c === '&') { i++; amp = true; now.push(...(parent ? ref(parent) : [['root'] as Simple])) }
    else if (c === '.' || c === '#') { i++; const n = name(); if (!n) return null; now.push([c === '.' ? 'class' : 'id', n]) }
    else if (c === '[') {
      const m = /^\[\s*(?:[\w*-]*\|)?((?:[-\w\u0080-\uffff:]|\\[^])+)\s*(?:([~|^$*]?=)\s*("(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|(?:[^\s\]\\]|\\[^])+)\s*([is])?\s*)?\]/i.exec(text.slice(i))
      if (!m) return null
      i += m[0].length
      const value = m[3] ? unescape(m[3].replace(/^(["'])([^]*)\1$/, '$2')) : ''
      now.push(['attr', unescape(m[1]).toLowerCase(), m[2] ?? '', value, m[4]?.toLowerCase() === 'i' || (m[1].toLowerCase() === 'type' && !m[4])])
    } else if (c === ':') {
      const element = text[i + 1] === ':'
      i += element ? 2 : 1
      const n = name().toLowerCase(), arg = text[i] === '(' ? parens() : null
      if (!n) return null
      if (element && n === 'slotted') {
        const inner = arg === null || pe ? null : parseSelector(arg.trim(), null, 'inner')
        if (!inner || inner.pe || inner.sel.comb.length) return null
        if (!now.length) now.push(['any'])
        parts.unshift([...inner.sel.parts[0], ['slotted']]); comb.unshift('/')
        continue
      }
      if (element || /^(before|after|first-line|first-letter)$/.test(n)) {
        if (!PSEUDO_ELEMENT.test(n) || pe) return null
        pe = n === '-webkit-input-placeholder' ? 'placeholder' : n === '-webkit-file-upload-button' ? 'file-selector-button' : n
        continue
      }
      if (pe) { now.push(['never']); continue }
      if (n === 'is' || n === 'where' || n === 'not' || n === 'has' || n === 'matches' || n === '-webkit-any') {
        const inner = list(arg ?? '', n === 'has' ? 'relative' : 'inner')
        if (arg?.includes('&')) amp = true
        if (!inner.length && (n === 'not' || n === 'has')) return null
        // A single plain compound needs no wrapper, unless its weight differs.
        if (n === 'is' && inner.length === 1 && inner[0].parts.length === 1) now.push(...inner[0].parts[0])
        else now.push([n === 'matches' || n === '-webkit-any' ? 'is' : n as 'is', inner])
      } else if (/^nth-/.test(n)) {
        const [, ab, of] = /^\s*(.*?)(?:\s+of\s+([^]*))?$/s.exec(arg ?? '')!, v = anPlusB(ab)
        if (!v) return null
        now.push(['nth', v[0], v[1], n.includes('last'), n.endsWith('of-type'), ...(of ? [list(of, 'inner')] as [Selector[]] : [] as [])])
      } else if (/^(first|last|only)-(child|of-type)$/.test(n)) {
        const type = n.endsWith('type')
        if (!n.startsWith('last')) now.push(['nth', 0, 1, false, type])
        if (!n.startsWith('first')) now.push(['nth', 0, 1, true, type])
      } else if (n === 'host') {
        const inner = arg === null ? null : list(arg, 'inner')
        if (inner && !inner.length) return null
        now.push(inner ? ['host', inner] : ['host'])
      } else if (n in STATES) now.push(['state', STATES[n]])
      else if (n === 'root' || n === 'empty' || n === 'scope') now.push(n === 'scope' && parent ? ref(parent)[0] : [n === 'scope' && mode !== 'relative' ? 'root' : n])
      else if (n === 'disabled') now.push(FIELDS, attr('disabled'))
      else if (n === 'enabled') now.push(FIELDS, ['not', [one(attr('disabled'))]])
      else if (n === 'required') now.push(attr('required'))
      else if (n === 'optional') now.push(INPUTS, ['not', [one(attr('required'))]])
      else if (n === 'read-only') now.push(['not', [one(INPUTS, ['not', [one(attr('readonly'))]], ['not', [one(attr('disabled'))]]), one(attr('contenteditable'))]])
      else if (n === 'read-write') now.push(['is', [one(INPUTS, ['not', [one(attr('readonly'))]], ['not', [one(attr('disabled'))]]), one(attr('contenteditable'))]])
      else if (n === 'valid' || n === 'user-valid' || n === 'in-range') now.push(INPUTS, n === 'user-valid' ? ['never'] : ['not', [one(['state', S.INVALID])]])
      else if (n === 'default') now.push(['is', [one(attr('checked')), one(attr('selected'))]])
      else if (n === 'link' || n === 'any-link') now.push(['is', [one(['tag', 'a']), one(['tag', 'area'])]], attr('href'))
      else if (n === 'lang' || n === 'dir') now.push([n, (arg ?? '').replace(/["'\s]/g, '').toLowerCase()])
      else if (n === 'defined') now.push(['any'])
      else if (NEVER.test(n)) now.push(['never'])
      else return null
    } else {
      const n = name()
      if (!n) return null
      if (text[i] === '|') { i++; continue }
      now.push(['tag', n.toLowerCase()])
    }
  }
  if (!parts[0].length && !pe || parts.some((p, k) => k > 0 && !p.length)) return null
  if (mode === 'nested' && !amp) { parts.push(ref(parent!)); comb.push(' ') }
  if (mode === 'relative' && !parts[parts.length - 1].some(s => s[0] === 'scope')) { parts.push([['scope']]); comb.push(' ') }
  const last = parts[parts.length - 1], up = last[0]
  // `&` for a single parent selector: splice it in, so that the index still sees its classes.
  if (up?.[0] === 'is' && (up as any).amp && up[1].length === 1) {
    parts[parts.length - 1] = [...up[1][0].parts[0], ...last.slice(1)]
    parts.push(...up[1][0].parts.slice(1))
    comb.push(...up[1][0].comb)
  }
  return { sel: { parts: parts.map(p => p.length > 1 ? p.filter(s => s[0] !== 'any') : p), comb }, pe }
}
function ref(parent: Selector[]): Simple[] { return [Object.defineProperty(['is', parent], 'amp', { value: true }) as Simple] }

function anPlusB(text: string): [number, number] | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '')
  if (t === 'odd') return [2, 1]
  if (t === 'even') return [2, 0]
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(t)
  if (m) return [m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : +m[1], +(m[2] ?? 0)]
  return /^[+-]?\d+$/.test(t) ? [0, +t] : null
}

export function specificity(s: Selector): number { return s.parts.reduce((sum, p) => sum + p.reduce((n, x) => n + weigh(x), 0), 0) }
function weigh(x: Simple): number {
  switch (x[0]) {
    case 'id': return 1e6
    case 'tag': return x === FIELDS ? 0 : 1
    case 'slotted': return 1
    case 'host': return 1e3 + Math.max(0, ...(x[1] ?? []).map(specificity))
    case 'where': case 'any': case 'scope': return 0
    case 'is': case 'not': case 'has': return x === FIELDS || x === INPUTS ? 0 : Math.max(0, ...x[1].map(specificity))
    case 'nth': return 1e3 + Math.max(0, ...(x[5] ?? []).map(specificity))
    default: return 1e3
  }
}

// ---- conditions ----

const or = (list: Cond[]): Cond => list.includes(true) ? true : (list = list.filter(m => m !== false)).length ? list.length === 1 ? list[0] : ['or', ...list] : false

export function parseMedia(text: string): Cond {
  if (!text.trim()) return true
  return or(split(tokenize(text)).map(q => {
    q = q.map(t => typeof t === 'string' ? t.toLowerCase() : t)
    let not = false
    if (typeof q[0] === 'string' && !(q[0] === 'not' && isFn(q[1]))) {
      if (q[0] === 'not') { not = true; q = q.slice(1) } else if (q[0] === 'only') q = q.slice(1)
      const m: Cond = q[0] === 'all' || q[0] === 'screen' ? q.length > 2 ? condition(q.slice(2)) : true : false
      return not ? typeof m === 'boolean' ? !m : ['not', m] : m
    }
    return condition(q)
  }))
}

/** Parenthesized features joined with and, or, not. Something unknown is false. */
function condition(toks: Tok[]): Cond {
  if (toks[0] === 'not') { const c = condition(toks.slice(1)); return typeof c === 'boolean' ? !c : ['not', c] }
  const op = toks.find(t => t === 'and' || t === 'or') as 'and' | 'or' | undefined
  if (op) {
    const list = split(toks, op).map(condition)
    if (op === 'or') return or(list)
    const rest = list.filter(c => c !== true)
    return rest.includes(false) ? false : rest.length ? rest.length === 1 ? rest[0] : ['and', ...rest] : true
  }
  const t = toks[0]
  if (!isFn(t) || toks.length !== 1) return false
  if (t.f === 'not' || t.f === 'and' || t.f === 'or') return t.f === 'not' ? ['not', condition(t.a)] : condition(t.a)
  if (t.f === 'style') { const [n, v] = split(t.a, ':'); return ['if', 'style', String(n[0]), v ?? []] }
  if (t.f !== '') return false
  if (isFn(t.a[0]) || t.a[0] === 'not') return condition(t.a)
  const colon = t.a.indexOf(':')
  if (colon > 0) {
    const name = String(t.a[0]).toLowerCase(), m = /^(-webkit-)?(min|max)-(.*)$/.exec(name)
    return ['if', m ? (m[1] ?? '') + m[3] : name, m ? m[2] === 'min' ? '>=' : '<=' : '=', t.a.slice(colon + 1)]
  }
  // width >= 40rem, 40rem <= width < 60rem
  const parts: Tok[][] = [[]], ops: string[] = []
  for (const x of t.a) {
    if (x === '<' || x === '>') { ops.push(x); parts.push([]) }
    else if (x === '=' && ops.length && !parts[parts.length - 1].length) ops[ops.length - 1] += '='
    else if (x === '=') { ops.push(x); parts.push([]) }
    else parts[parts.length - 1].push(x)
  }
  const isName = (p: Tok[]) => p.length === 1 && typeof p[0] === 'string'
  if (!ops.length) return isName(parts[0]) ? ['if', String(parts[0][0]).toLowerCase(), '', []] : false
  const flip = (o: string) => o.replace(/[<>]/, s => s === '<' ? '>' : '<')
  if (ops.length === 1) return isName(parts[0]) ? ['if', String(parts[0][0]), ops[0], parts[1]] : isName(parts[1]) ? ['if', String(parts[1][0]), flip(ops[0]), parts[0]] : false
  return isName(parts[1]) ? ['and', ['if', String(parts[1][0]), flip(ops[0]), parts[0]], ['if', String(parts[1][0]), ops[1], parts[2]]] : false
}

/** @supports conditions and CSS.supports(). */
export function supports(text: string): boolean {
  text = text.trim()
  // Split at the top level by and, or.
  const words: string[] = []
  for (let i = 0; i < text.length;) {
    const m = /^\s+/.exec(text.slice(i))
    if (m) { i += m[0].length; continue }
    const from = i
    let depth = 0
    for (; i < text.length; i++) {
      const c = text[i]
      if (c === '"' || c === "'") { while (++i < text.length && text[i] !== c) if (text[i] === '\\') i++ }
      else if (c === '(') depth++
      else if (c === ')') { if (!--depth) { i++; break } }
      else if (!depth && /\s/.test(c)) break
    }
    words.push(text.slice(from, i))
  }
  if (words[0]?.toLowerCase() === 'not') return !supports(words.slice(1).join(' '))
  if (words.length > 1) { const list = words.filter((_, i) => i % 2 === 0); return words[1].toLowerCase() === 'or' ? list.some(supports) : list.every(supports) }
  const fn = /^([\w-]*)\(([^]*)\)$/.exec(text)
  if (!fn) return false
  if (fn[1].toLowerCase() === 'selector') return parseSelectors(fn[2]) !== null
  if (fn[1]) return false
  const d = parseDecl(fn[2])
  if (d && !/^\s*\(/.test(fn[2])) return compileDecl(d, [])
  return supports(fn[2])
}
