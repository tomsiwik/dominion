import { copyFileSync, existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const packages = join(import.meta.dirname, '../../..')
async function bundle(input: string, file: string): Promise<void> {
  const vite = createRequire(join(packages, 'vite-plugin-vessel/package.json')).resolve('vite/package.json')
  const { rolldown } = await import(pathToFileURL(createRequire(realpathSync(vite)).resolve('rolldown')).href)
  const b = await rolldown({ input, platform: 'neutral', logLevel: 'warn' })
  await b.write({ file, format: 'iife', name: '__app' })
}
/** Makes an app folder from <name>.ts, and <name>.page.js and <name>.preload.ts if there are any. The caller removes the folder. */
export async function build(name: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'dominion-electron-'))
  await bundle(join(packages, 'runtime/src/index.ts'), join(dir, 'runtime.js'))
  await bundle(join(import.meta.dirname, `${name}.ts`), join(dir, 'main.js'))
  const page = join(import.meta.dirname, `${name}.page.js`)
  if (existsSync(page)) copyFileSync(page, join(dir, 'page.js'))
  else writeFileSync(join(dir, 'page.js'), '')
  const preload = join(import.meta.dirname, `${name}.preload.ts`)
  if (existsSync(preload)) await bundle(preload, join(dir, 'preload.js'))
  writeFileSync(join(dir, 'dominion.json'), JSON.stringify({ name: 'Dominion Test', version: '1.2.3', main: 'main.js', runtime: 'runtime.js', pages: { 'index.html': 'page.js' } }))
  return dir
}
