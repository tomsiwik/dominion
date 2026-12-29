// Size of a packaged .app: bytes in its files, and bytes as a zip, which is what a user downloads.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { dist, exe, type App, type Side } from './build.ts'

const bytes = (path: string): number => {
  const s = lstatSync(path)
  return s.isDirectory() ? readdirSync(path).reduce((n, f) => n + bytes(join(path, f)), 0) : s.size
}

export function sizes(sides: Side[], apps: App[], withZip: boolean) {
  return sides.flatMap((side) => apps.flatMap((app) => {
    const bundle = exe(side, app).replace(/\/Contents\/MacOS\/.*/, '')
    if (!existsSync(bundle)) return []
    let zipped: number | null = null
    if (withZip) {
      const zip = join(dist, 'size.zip')
      rmSync(zip, { force: true })
      execFileSync('ditto', ['-c', '-k', '--keepParent', bundle, zip])
      zipped = statSync(zip).size
      rmSync(zip)
    }
    return [{ side, app, bytes: bytes(bundle), zipped }]
  }))
}
