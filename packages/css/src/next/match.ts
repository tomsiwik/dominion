import { CHECKED, OPEN, type Selector, type Simple, type StyleElement } from './types.ts'

/** Unknown: depends on siblings or descendants. Only `test` with probe on returns it. */
export type Answer = 0 | 1 | 2
let probe = false
let scope: StyleElement | null = null
/** The shadow root whose sheet is being matched, or null for the document's */
let tree: object | null = null

const hostOf = (root: object | null) => (root as { host?: StyleElement } | null)?.host ?? null
export const shadowOf = (el: StyleElement): object | null => el._shadow ?? el.shadowRoot ?? null
/** The shadow root el is in, or null. */
export const rootOf = (el: StyleElement): object | null => { const r = el.getRootNode?.() ?? null; return hostOf(r) ? r : null }
/** Combinators see the host above a shadow tree, and nothing beyond it. */
const up = (el: StyleElement): StyleElement | null => tree && el === hostOf(tree) ? null : el.parentElement ?? hostOf(tree)

/**
 * Does the selector match? With `asProbe`, everything about siblings and descendants counts as unknown,
 * which tells whether the answer holds for every element with the same key and parent.
 */
export function test(el: StyleElement, s: Selector, asProbe: boolean, root: object | null = null): Answer {
  probe = asProbe
  tree = root
  const r = from(el, s, 0)
  tree = null
  return r
}
export function matches(el: StyleElement, list: Selector[], root: StyleElement | null = null): boolean {
  probe = false
  scope = root
  const r = list.some(s => from(el, s, 0))
  scope = null
  return r
}

const and = (a: Answer, b: Answer): Answer => a === 0 || b === 0 ? 0 : a === 2 || b === 2 ? 2 : 1

function from(el: StyleElement, s: Selector, i: number): Answer {
  let r: Answer = 1
  // Seen from inside, the host has no class or tag. Only :host finds it.
  if (tree && el === hostOf(tree) && !s.parts[i].some(asHost)) return 0
  for (const x of s.parts[i]) if ((r = and(r, simple(el, x))) === 0) return 0
  if (i === s.comb.length) return r
  const comb = s.comb[i]
  if (comb === '/') { const slot = el.assignedSlot; return slot && rootOf(slot) === tree ? and(r, from(slot, s, i + 1)) : 0 }
  if (comb === '>' || comb === ' ') {
    let best: Answer = 0
    for (let p = up(el); p; p = comb === '>' ? null : up(p)) {
      const a = from(p, s, i + 1)
      if (a === 1) return r
      if (a === 2) best = 2
    }
    return and(r, best)
  }
  if (tree && el === hostOf(tree)) return 0
  if (probe) return 2
  for (let p = el.previousElementSibling; p; p = comb === '+' ? null : p.previousElementSibling) if (from(p, s, i + 1)) return r
  return 0
}

const asHost = (x: Simple): boolean => x[0] === 'host' || (x[0] === 'is' || x[0] === 'where') && x[1].some(s => s.parts[0].some(asHost))

function any(el: StyleElement, list: Selector[]): Answer {
  let best: Answer = 0
  for (const s of list) {
    const a = from(el, s, 0)
    if (a === 1) return 1
    if (a === 2) best = 2
  }
  return best
}

export function stateOf(el: StyleElement): number {
  return el._state ?? (el.getAttribute('checked') !== null || el.getAttribute('selected') !== null ? CHECKED : 0) | (el.getAttribute('open') !== null ? OPEN : 0)
}

function simple(el: StyleElement, x: Simple): Answer {
  switch (x[0]) {
    case 'any': case 'slotted': return 1
    case 'host': {
      if (!tree || el !== hostOf(tree)) return 0
      if (!x[1]) return 1
      const now = tree
      tree = null
      const a = any(el, x[1])
      tree = now
      return a
    }
    case 'tag': return el.localName === x[1] || el.localName.toLowerCase() === x[1] ? 1 : 0
    case 'class': return el.classList.contains(x[1]) ? 1 : 0
    case 'id': return el.id === x[1] ? 1 : 0
    case 'attr': return attribute(read(el, x[1]), x[2], x[3], x[4]) ? 1 : 0
    case 'is': case 'where': return any(el, x[1])
    case 'not': { const a = any(el, x[1]); return a === 2 ? 2 : a ? 0 : 1 }
    case 'state': return stateOf(el) & x[1] ? 1 : 0
    case 'root': return el.localName === 'html' || el.parentElement === null && !rootOf(el) ? 1 : 0
    case 'scope': return el === scope ? 1 : 0
    case 'empty': return probe ? 2 : el.children.length || (el as { textContent?: string }).textContent ? 0 : 1
    case 'nth': return probe ? 2 : (!x[5] || any(el, x[5])) && nth(el, x[1], x[2], x[3], x[4], x[5]) ? 1 : 0
    case 'has': return probe ? 2 : x[1].some(s => has(el, s)) ? 1 : 0
    case 'lang': {
      for (let p: StyleElement | null = el; p; p = p.parentElement ?? hostOf(rootOf(p))) { const v = p.getAttribute('lang'); if (v) return attribute(v, '|=', x[1], true) ? 1 : 0 }
      return 0
    }
    case 'dir': {
      for (let p: StyleElement | null = el; p; p = p.parentElement ?? hostOf(rootOf(p))) { const v = p.getAttribute('dir'); if (v) return v === x[1] ? 1 : 0 }
      return x[1] === 'ltr' ? 1 : 0
    }
  }
  return 0
}

/** The leftmost compound is :scope, so the first combinator says where to look. */
function has(el: StyleElement, s: Selector): boolean {
  const before = scope, first = s.comb[s.comb.length - 1]
  scope = el
  let hit = false
  const visit = (e: StyleElement): boolean => {
    if (from(e, s, 0)) return true
    for (let i = 0; i < e.children.length; i++) if (visit(e.children[i])) return true
    return false
  }
  if (first === '+' || first === '~') { for (let n = el.nextElementSibling; n && !hit; n = n.nextElementSibling) hit = visit(n) }
  else for (let i = 0; i < el.children.length && !hit; i++) hit = visit(el.children[i])
  scope = before
  return hit
}

export const read = (el: StyleElement, name: string) => name === 'class' ? el.className : name === 'id' ? el.id || null : el.getAttribute(name)

function attribute(v: string | null, op: string, want: string, ignoreCase: boolean): boolean {
  if (v === null || v === undefined) return false
  if (!op) return true
  v = String(v)
  if (ignoreCase) { v = v.toLowerCase(); want = want.toLowerCase() }
  switch (op) {
    case '=': return v === want
    case '~=': return want !== '' && v.split(/\s+/).includes(want)
    case '|=': return v === want || v.startsWith(want + '-')
    case '^=': return want !== '' && v.startsWith(want)
    case '$=': return want !== '' && v.endsWith(want)
  }
  return want !== '' && v.includes(want)
}

function nth(el: StyleElement, a: number, b: number, last: boolean, ofType: boolean, of?: Selector[]): boolean {
  let n = 1
  for (let p = last ? el.nextElementSibling : el.previousElementSibling; p; p = last ? p.nextElementSibling : p.previousElementSibling) {
    if (ofType && p.localName !== el.localName || of && !any(p, of)) continue
    n++
    if (a === 0 && n > b) return false
  }
  return a === 0 ? n === b : (n - b) / a >= 0 && (n - b) % a === 0
}

/** Does it depend on siblings or descendants anywhere? 1 siblings, 2 :has(), 4 position among siblings or emptiness. */
export function unstable(s: Selector): number {
  let r = s.comb.some(c => c === '+' || c === '~') ? 1 : 0
  for (const p of s.parts) for (const x of p) {
    if (x[0] === 'nth' || x[0] === 'empty') r |= 4
    else if (x[0] === 'has') r |= 2
    else if (x[0] === 'host') for (const i of x[1] ?? []) r |= unstable(i)
    else if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not') for (const i of x[1]) r |= unstable(i)
  }
  return r
}

/** Classes, ids and tags of which a matching element must have one, as `.a`, `#b`, `c`. null when there is no such list. */
export function anchors(part: Simple[]): string[] | null {
  let tag: string[] | null = null, best: string[] | null = null
  for (const x of part) {
    if (x[0] === 'id') return ['#' + x[1]]
    if (x[0] === 'class') best ??= ['.' + x[1]]
    else if (x[0] === 'tag') tag ??= [x[1]]
    else if (x[0] === 'root') tag ??= [':root']
    else if (x[0] === 'host') return [':host']
    else if ((x[0] === 'is' || x[0] === 'where') && !best) {
      const all = x[1].map(s => anchors(s.parts[0]))
      if (all.length && all.length < 60 && all.every(Boolean)) best = [...new Set(all.flat() as string[])]
    }
  }
  return best ?? tag
}
