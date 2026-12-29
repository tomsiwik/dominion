/** Turns a DOM, happy-dom's or Dominion's, into comparable lines. */
const HTML = 'http://www.w3.org/1999/xhtml'

/** Whitespace between declarations isn't React behaviour. Order and values are. */
const style = (s: string) => s.split(';').map(d => d.trim()).filter(Boolean).map(d => d.replace(/\s*:\s*/, ': ')).join('; ')

export function tree(n: any, depth = 0, out: string[] = []): string[] {
  if (!n) return ['no document element']
  const pad = '  '.repeat(depth)
  if (n.nodeType === 3) { out.push(pad + JSON.stringify(n.data)); return out }
  if (n.nodeType === 8) { out.push(`${pad}<!--${n.data}-->`); return out }
  if (n.nodeType !== 1) { out.push(`${pad}node type ${n.nodeType}`); return out }
  const names: string[] = [...n.getAttributeNames()].sort()
  const attrs = names.map(a => ` ${a}=${JSON.stringify(a === 'style' ? style(n.getAttribute(a)) : n.getAttribute(a))}`)
  const ns = n.namespaceURI && n.namespaceURI !== HTML ? ` {${n.namespaceURI}}` : ''
  const tag = n.localName, props: string[] = []
  if (['input', 'textarea', 'select'].includes(tag)) props.push(` .value=${JSON.stringify(n.value)}`)
  if (tag === 'input' && ['checkbox', 'radio'].includes(n.getAttribute('type'))) props.push(` .checked=${n.checked}`)
  if (tag === 'option') props.push(` .selected=${n.selected}`)
  out.push(`${pad}<${tag}${attrs.join('')}>${ns}${props.join('')}`)
  for (const c of [...n.childNodes]) tree(c, depth + 1, out)
  return out
}

const kids = (n: any): any[] => [...n.childNodes]
const options = (n: any): any[] => kids(n).flatMap(c => c.localName === 'option' ? [c] : c.nodeType === 1 ? options(c) : [])
const squash = (s: string) => s.replace(/\s+/g, '')

/** The text a user would see, in order and without spaces, with the marks a browser draws for lists, ticks and menus.
 *  Taken from react-dom's tree, it is what the core should be showing. */
export function visible(n: any, lists = 0): string {
  if (!n) return ''
  if (n.nodeType === 3) return squash(n.data)
  if (n.nodeType !== 1) return ''
  const tag = n.localName, type = n.getAttribute('type')
  if (['script', 'style', 'title', 'head', 'template', 'meta', 'link', 'noscript'].includes(tag)) return ''
  if (n.getAttribute('hidden') !== null || /display:\s*none/.test(n.getAttribute('style') ?? '')) return ''
  if (tag === 'input') return type === 'hidden' ? '' : type === 'checkbox' ? (n.checked ? '✓' : '') : type === 'radio' ? (n.checked ? '●' : '') : `[${squash(n.value)}]`
  if (tag === 'textarea') return `[${squash(n.value)}]`
  if (tag === 'select') { const o = options(n).find(o => o.selected); return (o ? squash(o.textContent) : '') + '▾' }
  if (tag === 'img') return squash(n.getAttribute('alt') ?? '') // pictures aren't drawn yet, their text is
  let mark = ''
  if (tag === 'li') mark = n.parentNode.localName === 'ol' ? kids(n.parentNode).filter(c => c.localName === 'li').indexOf(n) + 1 + '.' : lists > 2 ? '▪' : lists > 1 ? '◦' : '•'
  return mark + kids(n).map(c => visible(c, lists + (tag === 'ul' ? 1 : 0))).join('')
}
