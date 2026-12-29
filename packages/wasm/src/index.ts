import type { Plugin } from 'vite'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface ZeroModule {
  target?: string
  /** More flags for `zero verify-wasm-leaf`, for example ['--worker-only']. */
  verify?: string[]
}
export interface ZeroOptions {
  /** Default: wasm32-browser */
  target?: string
  /** Settings for single modules, by path from the project root. They win over a contract.json. */
  modules?: Record<string, ZeroModule>
}

/** Imports of zerolang sources. `import init from './x.hex'` gives what Vite's `./x.wasm?init` gives. */
export function zero(options: ZeroOptions = {}): Plugin {
  let root = '', cache = ''
  return {
    name: 'dominion:zero',
    enforce: 'pre',
    configResolved(config) {
      root = config.root
      cache = join(config.cacheDir, 'zero')
    },
    load: {
      filter: { id: /\.hex$/ },
      handler(id) {
        const path = relative(root, id)
        const beside = join(dirname(id), 'contract.json')
        const contract = existsSync(beside) ? JSON.parse(readFileSync(beside, 'utf8')) : undefined
        if (contract) this.addWatchFile(beside)
        const own = options.modules?.[path]
        const target = own?.target ?? contract?.target ?? options.target ?? 'wasm32-browser'
        // A catalog contract states that the caller passes a pointer and a length inside memory.
        const verify = own?.verify ?? (contract?.abi?.entry_preconditions?.len_param === undefined ? [] : ['--assume-leaf-abi'])
        if (target.endsWith('-threads')) this.warn(`${path} is a threads module. It needs shared memory, which Dominion's workers do not have.`)
        try {
          return `export { default } from ${JSON.stringify(check(id, target, verify, cache) + '?init')}`
        } catch (error) {
          this.error(`${path} (${target}): ${(error as Error).message}`)
        }
      },
    },
  }
}

/** Runs every check of zerolang on a .hex file and returns the path of the packed .wasm. */
export function check(file: string, target: string, verify: string[], cache: string): string {
  const key = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12)
  const wasm = join(cache, key, basename(file, '.hex') + '.wasm')
  mkdirSync(dirname(wasm), { recursive: true })
  run('fmt', '--check', '--file', file, '--target', target)
  run('lint', '--file', file, '--target', target)
  run('pack', '--file', file, '--out', wasm)
  run('validate-wasm', '--wasm', wasm, '--target', target)
  // Whole modules are verified in their packed form. With --file, zero expects a single function body.
  run('verify-wasm-leaf', '--wasm', wasm, '--target', target, ...verify)
  return wasm
}

function run(...args: string[]): void {
  const { status, stdout, stderr } = spawnSync(findZero(), args, { encoding: 'utf8' })
  if (status === 0) return
  let said = (stdout + stderr).trim()
  try {
    const { code, message, offset, problems } = JSON.parse(stdout)
    said = `${code}: ${message ?? JSON.stringify(problems)}${offset == null ? '' : ` (offset ${offset})`}`
  } catch {}
  throw new Error(`zero ${args[0]} refused it. ${said}`)
}

let found: string | undefined
/** PATH first, then mise. */
function findZero(): string {
  if (found) return found
  if (spawnSync('zero', ['--version']).status === 0) return found = 'zero'
  const { stdout } = spawnSync('mise', ['which', 'zero'], { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' })
  if (stdout?.trim()) return found = stdout.trim()
  throw new Error('zerolang was not found on PATH or through mise. Run `mise install` in the Dominion repository.')
}
