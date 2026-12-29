import type { Selector, Simple, StyleElement } from './types.ts'

/** Unknown: depends on the element's siblings. Only `test` with probe on returns it. */
export type Answer = 0 | 1 | 2
let probe = false, hovered = false

/**
 * Does the selector match? With `asProbe`, everything about siblings counts as unknown,
 * which tells the caller whether the answer holds for every element with the same class, tag, attributes and parent.
 */
export function test(el: StyleElement, s: Selector, hover: boolean, asProbe: boolean): Answer {
  probe = asProbe
  hovered = hover
  return from(el, s, 0, true)
}

const and = (a: Answer, b: Answer): Answer => a === 0 || b === 0 ? 0 : a === 2 || b === 2 ? 2 : 1

function from(el: StyleElement, s: Selector, i: number, subject: boolean): Answer {
  let r: Answer = 1
  for (const x of s.parts[i]) if ((r = and(r, simple(el, x, subject))) === 0) return 0
  if (i === s.comb.length) return r
  const comb = s.comb[i]
  if (comb === '>' || comb === ' ') {
    let best: Answer = 0
    for (let p = el.parentElement; p; p = comb === '>' ? null : p.parentElement) {
      const a = from(p, s, i + 1, false)
      if (a === 1) return r
      if (a === 2) best = 2
    }
    return and(r, best)
  }
  if (probe) return 2
  for (let p = el.previousElementSibling; p; p = comb === '+' ? null : p.previousElementSibling) if (from(p, s, i + 1, false)) return r
  return 0
}

function any(el: StyleElement, list: Selector[], subject: boolean): Answer {
  let best: Answer = 0
  for (const s of list) {
    const a = from(el, s, 0, subject)
    if (a === 1) return 1
    if (a === 2) best = 2
  }
  return best
}

function simple(el: StyleElement, x: Simple, subject: boolean): Answer {
  switch (x[0]) {
    case 'tag': return el.localName === x[1] ? 1 : 0
    case 'class': return el.classList.contains(x[1]) ? 1 : 0
    case 'id': return el.id === x[1] ? 1 : 0
    case 'attr': return attribute(read(el, x[1]), x[2], x[3], x[4]) ? 1 : 0
    case 'is': case 'where': return any(el, x[1], subject)
    case 'not': { const a = any(el, x[1], subject); return a === 2 ? 2 : a ? 0 : 1 }
    case 'hover': return subject && hovered ? 1 : 0
    case 'root': return el.parentElement === null || el.localName === 'html' ? 1 : 0
    case 'empty': return probe ? 2 : el.children.length ? 0 : 1
    case 'nth': return probe ? 2 : nth(el, x[1], x[2], x[3], x[4]) ? 1 : 0
  }
  return 0
}

export const read = (el: StyleElement, name: string) => name === 'class' ? el.className : name === 'id' ? el.id : el.getAttribute(name)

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

function nth(el: StyleElement, a: number, b: number, last: boolean, ofType: boolean): boolean {
  let n = 1
  for (let p = last ? el.nextElementSibling : el.previousElementSibling; p; p = last ? p.nextElementSibling : p.previousElementSibling) {
    if (ofType && p.localName !== el.localName) continue
    n++
    if (a === 0 && n > b) return false
  }
  return a === 0 ? n === b : (n - b) / a >= 0 && (n - b) % a === 0
}

/** Does the selector read the subject's own :hover? */
export const usesHover = (s: Selector): boolean => s.parts[0].some(x =>
  x[0] === 'hover' || ((x[0] === 'is' || x[0] === 'where' || x[0] === 'not') && x[1].some(usesHover)))
