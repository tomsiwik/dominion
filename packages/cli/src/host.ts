import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '../../..')
const crates = join(repo, 'crates')

/** PATH first, then mise. */
function findBlood(): string {
  const works = (bin: string) => spawnSync(bin, ['--version'], { cwd: repo, stdio: 'ignore' }).status === 0
  if (works('blood')) return 'blood'
  const found = spawnSync('mise', ['which', 'blood'], { cwd: repo, encoding: 'utf8' })
  const path = found.stdout?.trim()
  if (found.status === 0 && path) return path
  throw new Error('Blood was not found on PATH or through mise. Run `mise install` in the Dominion repository.')
}

/** The host binary. Built once for each version of the sources in crates/. */
export function host(): string {
  const hash = createHash('sha256')
  for (const file of (readdirSync(crates, { recursive: true }) as string[]).sort())
    if (/\.(blood|c|h|m|lock)$/.test(file)) hash.update(file).update(readFileSync(join(crates, file)))
  const dir = join(repo, '.dominion', 'host', hash.digest('hex').slice(0, 16))
  const binary = join(dir, 'dominion')
  if (existsSync(binary)) return binary
  mkdirSync(dir, { recursive: true })
  console.log('Building the Dominion host...')
  const partial = `${binary}.${process.pid}`
  execFileSync(findBlood(), ['--db', join(repo, '.dominion', 'blood'), 'build', '--release', '-o', partial],
    { cwd: join(crates, 'dominion'), stdio: 'inherit' })
  renameSync(partial, binary)
  return binary
}
