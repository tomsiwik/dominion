import type { Box, Computed, Env, Native, StyleElement, Styler } from '../src/runtime.ts'

/** The smallest element the styler accepts. */
export class El implements StyleElement {
  localName: string
  attrs: Record<string, string>
  children: El[] = []
  parentElement: El | null = null
  previousElementSibling: El | null = null
  nextElementSibling: El | null = null
  style?: Record<string, string | number>
  classes: Set<string>
  classList: { contains(name: string): boolean }
  id: string
  className: string
  constructor(localName: string, attrs: Record<string, string>) {
    this.localName = localName
    this.attrs = attrs
    this.id = attrs.id ?? ''
    this.className = attrs.class ?? ''
    this.classes = new Set(this.className.split(/\s+/))
    this.classList = { contains: n => this.classes.has(n) }
  }
  getAttribute(n: string) { return this.attrs[n] ?? null }
  append(...kids: El[]) {
    for (const k of kids) {
      const last = this.children[this.children.length - 1]
      k.parentElement = this
      if (last) { last.nextElementSibling = k; k.previousElementSibling = last }
      this.children.push(k)
    }
    return this
  }
}
export const h = (tag: string, attrs: string | Record<string, string> = {}, ...kids: El[]) =>
  new El(tag, typeof attrs === 'string' ? { class: attrs } : attrs).append(...kids)

/** Elements only, text is skipped. Enough for test markup. */
export function parse(html: string): El {
  const root = new El('root', {}), stack = [root]
  for (const m of html.matchAll(/<(\/)?([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/)?>/g)) {
    if (m[1]) { stack.pop(); continue }
    const el = new El(m[2], Object.fromEntries([...m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(a => [a[1], a[2] ?? ''])))
    stack[stack.length - 1].append(el)
    if (!m[4]) stack.push(el)
  }
  const top = root.children[0]
  top.parentElement = null
  return top
}

export const LIGHT: Env = { width: 1100, height: 800, dark: false, hover: true }
export type Styled = Map<El, { c: Computed; n: Native }>
export function styleAll(styler: Styler, root: El): Styled {
  const out: Styled = new Map()
  const visit = (el: El, parent: Computed | null, box: Box) => {
    const c = styler.compute(el, parent), n = styler.toNative(c, box)
    out.set(el, { c, n })
    if (n.display !== 'none') for (const k of el.children) visit(k, c, n.box)
  }
  visit(root, null, styler.rootBox())
  return out
}

/** The nth element with this class or tag. */
export function find(all: Styled, name: string, nth = 0) {
  return [...all].filter(([el]) => el.localName === name || el.classes.has(name))[nth]?.[1]
}
