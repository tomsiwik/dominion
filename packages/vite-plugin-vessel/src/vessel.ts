/** The parts of vessel-react's compiler that apply to a native app. Its package exports hide them, so they load by path. */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const VESSEL = '0.2.0-alpha.24'
const require = createRequire(import.meta.url)
const manifest = require.resolve('vessel-react/package.json')
const version = JSON.parse(readFileSync(manifest, 'utf8')).version
if (version !== VESSEL) throw new Error(`vessel() reads private files of vessel-react ${VESSEL}, but ${version} is installed.`)

const src = join(dirname(manifest), 'src')
const load = (file: string) => import(pathToFileURL(join(src, file)).href)
const { serverOnly, refreshSource } = await load('compile-plugins.mjs')
const { splitPage, parsePage, buildModeDefines } = await load('split.mjs')
export { parsePage }
export const isServerOnly: (path: string) => boolean = serverOnly
export const defines: (dev: boolean) => Record<string, string> = buildModeDefines
/** The esbuild version Vessel pins, and Vessel's own settings for it (build.mjs, options()) */
const esbuild = createRequire(manifest)('esbuild')

/** Vessel calls app/**\/page.tsx a page. Only there do load, action and the other reserved exports belong to the server. */
const page = /(?:^|\/)page\.[jt]sx$/

export async function compile(code: string, file: string, dev: boolean, refresh: boolean): Promise<{ code: string; map: string }> {
  if (page.test(file)) code = splitPage(code, file).code
  if (refresh) code = refreshSource(code, file)
  return esbuild.transform(code, {
    sourcefile: basename(file), loader: file.match(/\.[cm]?([jt]sx?)$/)![1],
    jsx: 'automatic', jsxDev: dev, target: 'es2022', sourcemap: 'external', sourcesContent: false, legalComments: 'none',
    // Never let an app's tsconfig pick another JSX runtime.
    tsconfigRaw: { compilerOptions: { useDefineForClassFields: true } },
  })
}

/** Vessel's Fast Refresh runtime as one ES module. react-dom stays an import, so Vite gives it the app's copy. */
export async function refreshRuntime(): Promise<string> {
  const out = await esbuild.build({
    entryPoints: [join(src, 'refresh.mjs')], bundle: true, write: false, format: 'esm',
    external: ['react-dom'], define: defines(true), logLevel: 'silent',
  })
  return out.outputFiles[0].text
}

/** The same script with non-ASCII characters escaped, except in regular expressions and tagged templates, where that could show. JavaScriptCore stores a script in one byte per character only if all are below 256. */
export async function ascii(code: string): Promise<string> {
  return (await esbuild.transform(code, { charset: 'ascii', minify: true, target: 'esnext', legalComments: 'none' })).code
}
