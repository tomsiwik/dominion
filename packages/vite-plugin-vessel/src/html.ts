/** Splits an index.html into markup, scripts and styles. The page's script puts them together again. */
export interface Html {
  title?: string
  html: Record<string, string>
  body: Record<string, string>
  /** innerHTML of head and body, without what is listed below */
  markup: { head: string; body: string }
  /** Stylesheets of the project, by path or as text */
  styles: Code[]
  /** Classic scripts, which run before the modules */
  scripts: Code[]
  modules: Code[]
}
export type Code = { src: string } | { text: string }

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
const decode = (s: string) => s.replace(/&(\w+);/g, (all, name) => entities[name] ?? all)
const external = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i
const headOnly = /^(?:base|link|meta|template)$/
const hasUrl = /^(?:img|source|video|audio|track|input|link|image|use|embed)$/

function attributes(source: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const m of source.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g))
    found[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '')
  return found
}

/** `asset` gets every local URL in the markup and returns what to write in its place. */
export function readHtml(source: string, asset: (url: string) => string = url => url): Html {
  const page: Html = { html: {}, body: {}, markup: { head: '', body: '' }, styles: [], scripts: [], modules: [] }
  let part: 'head' | 'body' = 'head'
  const swap = (url: string) => !url || external.test(url) ? url : asset(url)
  const tokens = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|title|noscript)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/\1\s*>|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi
  for (const [all, raw, rawAttrs, text, close, name, attrs] of source.matchAll(tokens)) {
    if (all.startsWith('<!')) continue
    if (raw) {
      const a = attributes(rawAttrs), type = a.type?.toLowerCase() ?? ''
      const code: Code = a.src ? { src: a.src } : { text }
      const tag = raw.toLowerCase()
      if (tag === 'title' && part === 'head') page.title = decode(text.trim())
      else if (tag === 'style') page.styles.push({ text: a.media ? `@media ${a.media} {${text}}` : text })
      else if (tag === 'script' && type === 'module') page.modules.push(code)
      else if (tag === 'script' && /^$|javascript$/.test(type)) 'nomodule' in a || page.scripts.push(code)
      // Shader sources, JSON and templates stay in the page. noscript does not, because scripts run.
      else if (tag !== 'noscript') page.markup[part] += all
      continue
    }
    const tag = name?.toLowerCase()
    if (tag === 'html' || tag === 'head' || tag === 'body') {
      if (tag === 'body' || (tag === 'head' && close)) part = 'body'
      if (!close && tag !== 'head') Object.assign(page[tag], attributes(attrs))
      continue
    }
    if (part === 'head' && (tag ? !headOnly.test(tag) : all.trim())) part = 'body'
    if (tag === 'link' && !close) {
      const a = attributes(attrs)
      if (a.rel === 'modulepreload') continue
      if (a.rel === 'stylesheet' && !external.test(a.href)) { page.styles.push({ src: a.href }); continue }
    }
    page.markup[part] += tag && !close && hasUrl.test(tag)
      ? all.replace(/(\s(?:src|href|xlink:href|poster)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi, (_, start, a, b) => `${start}"${swap(a ?? b)}"`)
        .replace(/(\ssrcset\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi, (_, start, a, b) =>
          `${start}"${(a ?? b).split(',').map((one: string) => one.trim().replace(/^\S+/, swap)).join(', ')}"`)
      : all
  }
  page.markup.head = page.markup.head.trim()
  page.markup.body = page.markup.body.trim()
  return page
}
