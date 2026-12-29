#!/usr/bin/env node
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, watch } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { bundle } from './bundle.ts'
import { host } from './host.ts'

const root = process.cwd()
const appDir = join(root, 'dist', 'dominion')

/** Runs the project's own Vite, or Vite+ where that takes its name. */
async function build(): Promise<void> {
  const vite = createRequire(join(root, 'package.json')).resolve('vite')
  const { createBuilder } = await import(pathToFileURL(vite).href)
  await (await createBuilder({ root, logLevel: 'warn' })).buildApp()
}

const open = (binary: string): ChildProcess => spawn(binary, [appDir], { stdio: 'inherit' })

function start(): void {
  if (!existsSync(join(appDir, 'dominion.json'))) throw new Error('Nothing is built yet. Run `dominion build` first.')
  const app = open(host())
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.kill(signal))
  app.on('exit', code => process.exit(code ?? 0))
}

/** Builds and restarts the app after every change. State is lost: there is no hot replacement yet. */
async function dev(): Promise<void> {
  const binary = host()
  let app: ChildProcess | undefined, timer: NodeJS.Timeout | undefined, busy = false, again = false
  async function restart() {
    if (busy) { again = true; return }
    busy = true
    do {
      again = false
      try {
        await build()
        app?.kill()
        app = open(binary)
      } catch (error) { console.error(error instanceof Error ? error.message : error) }
    } while (again)
    busy = false
  }
  await restart()
  watch(root, { recursive: true }, (_event, file) => {
    if (!file || /(^|\/)(node_modules|dist|\.[^/]+)(\/|$)|routeTree\.gen\.ts|\.timestamp-/.test(file)) return
    clearTimeout(timer)
    timer = setTimeout(restart, 100)
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { app?.kill(); process.exit() })
}

const commands: Record<string, () => void | Promise<void>> = {
  build, start, dev,
  bundle: async () => { await build(); console.log(bundle(appDir, host(), join(root, 'dist'))) },
}
const command = commands[process.argv[2]]
if (!command) {
  console.error('usage: dominion build | start | dev | bundle')
  process.exit(1)
}
try { await command() } catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
