// Builds and packages every app for both sides into bench/dist. Run through run.ts, or alone: node build.ts [electron|dominion]
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { build as vite } from 'vite'

const here = import.meta.dirname
export const dist = join(here, 'dist')
const example = join(here, '../examples/tanstack-start')
export type App = 'hello' | 'rows' | 'start'
export type Side = 'electron' | 'dominion'

export const exe = (side: Side, app: App) => side === 'electron'
  ? join(dist, 'electron', `${app}.app/Contents/MacOS/Electron`)
  : join(dist, 'dominion', `${app}.app/Contents/MacOS/${app}`)

export function buildProbe() {
  mkdirSync(dist, { recursive: true })
  execFileSync('blood', ['build', 'probe.main', '-o', join(dist, 'probe')], { cwd: join(here, '..'), stdio: ['ignore', 'ignore', 'inherit'] })
}

export async function buildElectron(app: App) {
  const web = join(dist, 'web', app)
  if (app === 'start') buildStart(web)
  else await vite({ configFile: false, root: join(here, 'apps', app), base: './', logLevel: 'warn', plugins: [react()], build: { outDir: web, emptyOutDir: true } })

  const bundle = join(dist, 'electron', `${app}.app`)
  rmSync(bundle, { recursive: true, force: true })
  mkdirSync(join(dist, 'electron'), { recursive: true })
  execFileSync('cp', ['-Rc', join(here, 'node_modules/electron/dist/Electron.app'), bundle]) // -c: APFS clone, uses no extra disk
  const resources = join(bundle, 'Contents/Resources')
  rmSync(join(resources, 'default_app.asar'))
  cpSync(web, join(resources, 'app'), { recursive: true })
  cpSync(join(here, 'electron/main.cjs'), join(resources, 'app/main.cjs'))
  writeFileSync(join(resources, 'app/package.json'), JSON.stringify({ name: `bench-${app}`, version: '0.0.0', main: 'main.cjs' }))
  execFileSync('plutil', ['-remove', 'ElectronAsarIntegrity', join(bundle, 'Contents/Info.plist')])
  finish(bundle, app)
}

/** The same Info.plist changes on both sides. LSUIElement keeps the app from taking focus, and keeps tiling window
 *  managers from resizing its frameless window. */
function finish(bundle: string, app: App) {
  const plist = join(bundle, 'Contents/Info.plist')
  execFileSync('plutil', ['-replace', 'LSUIElement', '-bool', 'YES', plist])
  execFileSync('plutil', ['-replace', 'CFBundleIdentifier', '-string', `dev.dominion.bench.${app}`, plist])
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'ignore' })
}

/** TanStack Start in its own SPA mode: the client bundle and a prerendered shell, from a copy of the example's src. */
function buildStart(out: string) {
  const work = join(dist, 'start-src')
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  for (const f of ['.gitignore', 'src', 'package.json', 'tsconfig.json', 'tsr.config.json']) cpSync(join(example, f), join(work, f), { recursive: true })
  symlinkSync(join(example, 'node_modules'), join(work, 'node_modules'))
  cpSync(join(here, 'electron/start.vite.config.ts'), join(work, 'vite.config.ts'))
  execFileSync(join(example, 'node_modules/.bin/vite'), ['build', '--logLevel', 'warn'], { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] })
  rmSync(out, { recursive: true, force: true })
  cpSync(join(work, 'dist/client'), out, { recursive: true })
  const shell = join(out, '_shell.html')
  if (!existsSync(shell)) throw new Error('TanStack Start wrote no _shell.html')
  cpSync(shell, join(out, 'index.html'))
}

/** Runs `dominion bundle` in a copy of the app, so the sources stay clean. */
export function buildDominion(app: App) {
  const work = join(dist, 'dominion-src', app)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(join(work, 'electron'), { recursive: true })
  if (app === 'start') {
    for (const f of ['.gitignore', 'src', 'tsconfig.json', 'tsr.config.json', 'vite.config.ts']) cpSync(join(example, f), join(work, f), { recursive: true })
    symlinkSync(join(example, 'node_modules'), join(work, 'node_modules'))
  } else {
    cpSync(join(here, 'apps', app), work, { recursive: true })
    cpSync(join(here, 'dominion/vite.config.ts'), join(work, 'vite.config.ts'))
  }
  cpSync(join(here, 'dominion/main.ts'), join(work, 'electron/main.ts'))
  const { imports } = JSON.parse(readFileSync(join(example, 'package.json'), 'utf8'))
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: app, version: '0.0.0', type: 'module', imports }))
  execFileSync(process.execPath, [join(here, 'node_modules/@dominion/cli/src/main.ts'), 'bundle'], { cwd: work, stdio: 'inherit' })
  const bundle = join(dist, 'dominion', `${app}.app`)
  rmSync(bundle, { recursive: true, force: true })
  cpSync(join(work, 'dist', `${app}.app`), bundle, { recursive: true })
  finish(bundle, app)
}

if (import.meta.main) {
  buildProbe()
  for (const side of process.argv[2] ? [process.argv[2] as Side] : ['electron', 'dominion'] as Side[])
    for (const app of ['hello', 'rows', 'start'] as App[]) {
      if (side === 'electron') await buildElectron(app)
      else buildDominion(app)
      console.log('built', side, app)
    }
}
