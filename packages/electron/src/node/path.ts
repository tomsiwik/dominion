import process from './process.ts'

// POSIX only. Windows paths come with the Windows port.
export const sep = '/'
export const delimiter = ':'

function check(p: unknown, name = 'path'): asserts p is string {
  if (typeof p !== 'string') {
    throw Object.assign(new TypeError(`The "${name}" argument must be of type string. Received ${p === null ? 'null' : typeof p}`), { code: 'ERR_INVALID_ARG_TYPE' })
  }
}
function segments(p: string, absolute: boolean): string {
  const out: string[] = []
  for (const s of p.split('/')) {
    if (s === '' || s === '.') continue
    if (s !== '..') out.push(s)
    else if (out.length && out.at(-1) !== '..') out.pop()
    else if (!absolute) out.push(s)
  }
  return out.join('/')
}

export function isAbsolute(p: string): boolean { check(p); return p[0] === '/' }
export function normalize(p: string): string {
  check(p)
  const abs = p[0] === '/'
  const s = segments(p, abs)
  if (!s) return abs ? '/' : p.endsWith('/') ? './' : '.'
  return (abs ? '/' : '') + s + (p.endsWith('/') ? '/' : '')
}
export function join(...parts: string[]): string {
  for (const p of parts) check(p)
  return normalize(parts.filter(Boolean).join('/'))
}
export function resolve(...parts: string[]): string {
  let p = ''
  for (let i = parts.length - 1; i >= 0 && p[0] !== '/'; i--) {
    check(parts[i], `paths[${i}]`)
    if (parts[i]) p = p ? `${parts[i]}/${p}` : parts[i]
  }
  if (p[0] !== '/') p = `${process.cwd()}/${p}`
  return '/' + segments(p, true)
}
export function dirname(p: string): string {
  check(p)
  const t = p.replace(/\/+$/, '')
  const i = t.lastIndexOf('/')
  if (!t) return p ? '/' : '.'
  if (i < 0) return '.'
  return i === 0 ? '/' : i === 1 && t[0] === '/' ? '//' : t.slice(0, i)
}
export function basename(p: string, suffix = ''): string {
  check(p)
  if (suffix && suffix === p) return ''
  const t = p.replace(/\/+$/, '')
  const b = t.slice(t.lastIndexOf('/') + 1)
  return suffix && b !== suffix && b.endsWith(suffix) ? b.slice(0, -suffix.length) : b
}
export function extname(p: string): string {
  const b = basename(p)
  const i = b.lastIndexOf('.')
  return i <= 0 || b === '..' ? '' : b.slice(i)
}
export function relative(from: string, to: string): string {
  const a = resolve(from).split('/').filter(Boolean), b = resolve(to).split('/').filter(Boolean)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}
export function parse(p: string) {
  const base = basename(p), ext = extname(p), t = p.replace(/\/+$/, ''), i = t.lastIndexOf('/')
  const root = isAbsolute(p) ? '/' : ''
  return { root, dir: i > 0 ? t.slice(0, i) : root, base, ext, name: ext ? base.slice(0, -ext.length) : base }
}
export function format(o: { root?: string; dir?: string; base?: string; ext?: string; name?: string }): string {
  const ext = o.ext ? (o.ext[0] === '.' ? '' : '.') + o.ext : ''
  const base = o.base || (o.name ?? '') + ext, dir = o.dir || o.root
  return !dir ? base : dir === o.root ? dir + base : `${dir}/${base}`
}

const path = { sep, delimiter, isAbsolute, normalize, join, resolve, dirname, basename, extname, relative, parse, format }
export const posix = path
export default Object.assign(path, { posix: path })
