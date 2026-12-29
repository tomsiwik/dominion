/** Selectors for querySelector, matches and closest: tag, id, class, attributes, a few pseudo-classes and combinators. */
import type { Element, Node } from './dom.ts'

type Test = (el: any) => boolean
interface Part { test: Test; comb: string }
const cache = new Map<string, Part[][]>()

const PSEUDO: Record<string, Test> = {
  checked: el => !!el.checked || !!el.selected,
  disabled: el => !!el.disabled,
  enabled: el => !el.disabled,
  focus: el => el.ownerDocument._active === el,
  'focus-visible': el => el.ownerDocument._active === el,
  'focus-within': el => el.contains(el.ownerDocument._active),
  empty: el => !el.firstChild,
  'first-child': el => !el.previousElementSibling,
  'last-child': el => !el.nextElementSibling,
  root: el => el.parentNode?.nodeType === 9,
}

function parse(source: string): Part[][] {
  let i = 0
  const fail = (): never => { throw new DOMException(`'${source}' is not a selector this DOM supports.`, 'SyntaxError') }
  const name = () => {
    let out = ''
    for (; i < source.length; i++) {
      if (source[i] === '\\') { const hex = /^[0-9a-f]{1,6}\s?/i.exec(source.slice(i + 1)); if (hex) { out += String.fromCodePoint(parseInt(hex[0], 16)); i += hex[0].length } else out += source[++i] }
      else if (/[\w-]|[^\x00-\x7f]/.test(source[i])) out += source[i]
      else break
    }
    return out || fail()
  }
  const list = (end: string): Part[][] => {
    const lists: Part[][] = [[]]
    let comb = ' '
    while (i < source.length && source[i] !== end) {
      const space = /^\s*([,>+~]?)\s*/.exec(source.slice(i))!
      i += space[0].length
      if (space[1] === ',') { lists.push([]); comb = ' ' } else if (space[1]) comb = space[1]
      else if (space[0]) comb = ' '
      if (i >= source.length || source[i] === end) break
      const tests: Test[] = []
      for (; i < source.length && !/[\s,>+~)]/.test(source[i]);) {
        const c = source[i]
        if (c === '*') i++
        else if (c === '#') { i++; const id = name(); tests.push(el => el.id === id) }
        else if (c === '.') { i++; const n = name(); tests.push(el => el.classList.contains(n)) }
        else if (c === '[') {
          const m = /^\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\]\s]+))\s*[is]?\s*)?\]/.exec(source.slice(i)) ?? fail()
          i += m[0].length
          const [, attr, op] = m, v = (m[3] ?? m[4] ?? m[5] ?? '').replace(/\\(.)/g, '$1')
          tests.push(el => {
            const a = el.getAttribute(attr)
            if (a === null) return false
            switch (op) {
              case undefined: return true
              case '=': return a === v
              case '^=': return v !== '' && a.startsWith(v)
              case '$=': return v !== '' && a.endsWith(v)
              case '*=': return v !== '' && a.includes(v)
              case '~=': return a.split(/\s+/).includes(v)
              default: return a === v || a.startsWith(v + '-')
            }
          })
        } else if (c === ':') {
          i++
          const p = name()
          if (source[i] === '(') {
            i++
            if (p === 'nth-child') { const end = source.indexOf(')', i), n = nth(source.slice(i, end).trim()); i = end + 1; tests.push(el => n(el.parentElement ? el.parentElement.children.indexOf(el) + 1 : 1)); continue }
            const inner = list(')')
            i++
            if (p === 'not') tests.push(el => !inner.some(s => test(el, s, s.length - 1)))
            else if (p === 'is' || p === 'where') tests.push(el => inner.some(s => test(el, s, s.length - 1)))
            else if (p === 'has') tests.push(el => walk(el, inner, true).length > 0)
            else fail()
          } else tests.push(PSEUDO[p] ?? (p === 'scope' ? el => el === scope : fail()))
        } else { const tag = name(); tests.push(el => el.localName === tag || el.localName === tag.toLowerCase()) }
      }
      lists.at(-1)!.push({ comb, test: tests.length === 1 ? tests[0] : el => tests.every(t => t(el)) })
    }
    if (lists.some(l => !l.length)) fail()
    return lists
  }
  return list('')
}
function nth(text: string): (i: number) => boolean {
  const m = /^(?:(even)|(odd)|(?:([+-]?\d*)n)?\s*([+-]?\s*\d+)?)$/.exec(text)
  if (!m) return () => false
  const a = m[1] || m[2] ? 2 : m[3] === undefined ? 0 : m[3] === '' || m[3] === '+' ? 1 : m[3] === '-' ? -1 : Number(m[3])
  const b = m[2] ? 1 : Number((m[4] ?? '0').replace(/\s/g, ''))
  return i => a === 0 ? i === b : (i - b) % a === 0 && (i - b) / a >= 0
}

let scope: any = null
function compiled(s: string) { let c = cache.get(s); if (!c) cache.set(s, c = parse(s.trim())); return c }
function test(el: any, parts: Part[], i: number): boolean {
  if (!parts[i].test(el)) return false
  if (i === 0) return true
  switch (parts[i].comb) {
    case '>': return !!el.parentElement && test(el.parentElement, parts, i - 1)
    case '+': return !!el.previousElementSibling && test(el.previousElementSibling, parts, i - 1)
    case '~': for (let p = el.previousElementSibling; p; p = p.previousElementSibling) if (test(p, parts, i - 1)) return true; return false
  }
  for (let p = el.parentElement; p; p = p.parentElement) if (test(p, parts, i - 1)) return true
  return false
}
function walk(root: any, lists: Part[][], one: boolean): Element[] {
  const out: Element[] = []
  const visit = (n: any): boolean => {
    for (; n; n = n.nextSibling) {
      if (n.nodeType !== 1) continue
      if (lists.some(l => test(n, l, l.length - 1))) { out.push(n); if (one) return true }
      if (n.firstChild && visit(n.firstChild)) return true
    }
    return false
  }
  visit(root.firstChild)
  return out
}
export function matches(el: Element, s: string): boolean { scope = el; return compiled(s).some(l => test(el, l, l.length - 1)) }
export function select(root: Node, s: string, one: boolean): Element[] { const c = compiled(s); scope = root; return walk(root, c, one) }
