import { resolve } from './path.ts'

export const URL = globalThis.URL
export const URLSearchParams = globalThis.URLSearchParams

export function fileURLToPath(url: string | URL): string {
  const u = new URL(url)
  if (u.protocol !== 'file:') throw Object.assign(new TypeError('The URL must be of scheme file'), { code: 'ERR_INVALID_URL_SCHEME' })
  if (/%2f/i.test(u.pathname)) throw Object.assign(new TypeError('File URL path must not include encoded / characters'), { code: 'ERR_INVALID_FILE_URL_PATH' })
  return decodeURIComponent(u.pathname)
}
export function pathToFileURL(path: string): URL {
  const p = resolve(path) + (path.endsWith('/') && path !== '/' ? '/' : '')
  return new URL('file://' + encodeURI(p).replace(/[?#]/g, encodeURIComponent))
}
export default { URL, URLSearchParams, fileURLToPath, pathToFileURL }
