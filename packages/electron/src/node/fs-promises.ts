import { rt } from '../host.ts'
import { notImplemented } from '../stubs.ts'
import { fileURLToPath } from './url.ts'

const text = (p: string | URL): string => (typeof p === 'string' ? p : fileURLToPath(p))
type Encoding = string | { encoding?: string | null } | null

function utf8(api: string, e?: Encoding): void {
  const encoding = typeof e === 'object' ? e?.encoding : e
  if (encoding && !/^utf-?8$/i.test(encoding)) notImplemented(`fs.${api} with encoding ${encoding}`)
}
/** Text only: the core has no binary read, so an encoding is required. */
export async function readFile(path: string | URL, options?: Encoding): Promise<string> {
  utf8('readFile', options)
  if (!(typeof options === 'object' ? options?.encoding : options)) notImplemented('fs.readFile without an encoding')
  return rt.call('fs.readText', { path: text(path) })
}
export async function writeFile(path: string | URL, data: string, options?: Encoding): Promise<void> {
  utf8('writeFile', options)
  if (typeof data !== 'string') notImplemented('fs.writeFile with binary data')
  if (options && typeof options === 'object' && Object.keys(options).some(k => k !== 'encoding')) notImplemented('fs.writeFile with options')
  await rt.call('fs.writeText', { path: text(path), text: data })
}
export async function readdir(path: string | URL, options?: Encoding): Promise<string[]> {
  utf8('readdir', options)
  if (options && typeof options === 'object' && Object.keys(options).some(k => k !== 'encoding')) notImplemented('fs.readdir with options')
  return rt.call('fs.readDir', { path: text(path) })
}
/** Checks that the path exists. The core cannot check a mode. */
export async function access(path: string | URL, mode = 0): Promise<void> {
  if (mode) notImplemented('fs.access with a mode')
  const p = text(path)
  if (!(await rt.call('fs.exists', { path: p }))) {
    throw Object.assign(new Error(`ENOENT: no such file or directory, access '${p}'`), { code: 'ENOENT', syscall: 'access', path: p })
  }
}

const missing = (name: string) => (..._: unknown[]): never => notImplemented(`fs.${name}`)
export const appendFile = missing('appendFile'), copyFile = missing('copyFile'), cp = missing('cp'), lstat = missing('lstat'),
  mkdir = missing('mkdir'), mkdtemp = missing('mkdtemp'), open = missing('open'), realpath = missing('realpath'),
  rename = missing('rename'), rm = missing('rm'), rmdir = missing('rmdir'), stat = missing('stat'), unlink = missing('unlink'), watch = missing('watch')
export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 }

export default { readFile, writeFile, readdir, access, appendFile, copyFile, cp, lstat, mkdir, mkdtemp, open, realpath, rename, rm, rmdir, stat, unlink, watch, constants }
