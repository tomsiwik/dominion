/** innerHTML in both directions. Enough for dangerouslySetInnerHTML with generated markup, not an HTML5 parser. */
import { link, type DocumentFragment, type Element, type Node } from './dom.ts'

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const RAW = /^(script|style|textarea|title)$/
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', times: '×', middot: '·', bull: '•', larr: '←', rarr: '→', trade: '™' }
const decode = (s: string) => s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : NAMED[name] ?? all) : s

/** What a start tag ends that was left open. */
const BLOCK = 'address article aside blockquote details div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul'.split(' ')
const ENDS: Record<string, string[]> = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option'], optgroup: ['option', 'optgroup'], tr: ['td', 'th', 'tr'], td: ['td', 'th'], th: ['td', 'th'], tbody: ['td', 'th', 'tr', 'thead', 'tbody'], tfoot: ['td', 'th', 'tr', 'thead', 'tbody'], thead: ['caption', 'colgroup'] }
for (const t of BLOCK) (ENDS[t] ??= []).push('p')
/** Closing stops at these. */
const WALL = /^(ul|ol|dl|select|table|template|button|div|section)$/

/** context: the element the markup is for. */
export function parseInto(top: DocumentFragment, html: string, context: Element | null) {
  const doc = top.ownerDocument
  let at: any = top
  const up = (n: any) => n._parent ?? n._template
  const token = /<!--([\s\S]*?)(?:-->|$)|<[!?]([^>]*)>|<\/([a-zA-Z][^\s>]*)\s*>|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g
  let last = 0
  const text = (s: string) => { if (s) link(at, doc.createTextNode(decode(s))) }
  for (let m; (m = token.exec(html));) {
    text(html.slice(last, m.index))
    last = token.lastIndex
    if (m[1] !== undefined) link(at, doc.createComment(m[1]))
    else if (m[2] !== undefined) { if (m[0][1] === '?') link(at, doc.createComment('?' + m[2])) }
    else if (m[3]) { for (let n = at; n && n !== top; n = up(n)) if (n.localName?.toLowerCase() === m[3].toLowerCase()) { at = up(n); break } }
    else if (m[4]) {
      const near: any = at === top ? context ?? at : at
      const ns = m[4] === 'svg' || (near.namespaceURI?.endsWith('svg') && near.localName !== 'foreignObject') ? 'http://www.w3.org/2000/svg'
        : m[4] === 'math' || near.namespaceURI?.endsWith('MathML') ? 'http://www.w3.org/1998/Math/MathML' : null
      const tag = ns ? m[4] : m[4].toLowerCase(), svg = ns !== null
      const ends = svg ? undefined : ENDS[tag]
      if (ends) for (let n = at; n && n !== top && n.localName && !(WALL.test(n.localName) && !ends.includes(n.localName)); n = up(n)) if (ends.includes(n.localName)) at = up(n)
      if (tag === 'tr' && at.localName === 'table') { const body = doc._plain('tbody'); link(at, body); at = body }
      const el = svg ? doc.createElementNS(ns, tag) : doc._plain(tag)
      for (const a of m[5].matchAll(/([^\s=/][^\s=/]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g)) if (!/[<]/.test(a[1])) el.setAttribute(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ''))
      link(at, el)
      if (RAW.test(el.localName)) {
        const end = html.toLowerCase().indexOf('</' + el.localName, last), stop = end < 0 ? html.length : end
        const raw = html.slice(last, stop)
        if (raw) link(el, doc.createTextNode(/^(script|style)$/.test(el.localName) ? raw : decode(raw)))
        last = end < 0 ? html.length : html.indexOf('>', end) + 1
        token.lastIndex = last
      } else if (!VOID.has(el.localName) && !(svg && /(^|[\s"'])\/$/.test(m[5]))) {
        at = el
        if (tag === 'template') { at = (el as any).content; at._template = el._parent }
      }
    }
  }
  text(html.slice(last))
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const quote = (s: string) => s.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/"/g, '&quot;')
export function serialize(node: Node, outer: boolean): string {
  if (node.nodeType === 3) return /^(script|style|noscript|iframe)$/.test((node.parentNode as any)?.localName) ? node.nodeValue! : escape(node.nodeValue!)
  if (node.nodeType === 8) return `<!--${node.nodeValue}-->`
  let inside = ''
  for (let n = ((node as any).localName === 'template' ? (node as any).content : node).firstChild; n; n = n.nextSibling) inside += serialize(n, true)
  if (!outer || node.nodeType !== 1) return inside
  const el = node as Element
  let s = '<' + el.localName
  for (const { name, value } of el.attributes) s += ` ${name}="${quote(value)}"`
  return s + '>' + (VOID.has(el.localName) ? '' : inside + `</${el.localName}>`)
}
