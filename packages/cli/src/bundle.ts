import type { AppManifest } from '@dominion/protocol'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

/** Makes <out>/<name>.app from a built app directory. */
export function bundle(appDir: string, binary: string, out: string): string {
  const { name, version }: AppManifest = JSON.parse(readFileSync(join(appDir, 'dominion.json'), 'utf8'))
  const file = name.replace(/[/:]/g, '-')
  const app = join(out, `${file}.app`), contents = join(app, 'Contents')
  rmSync(app, { recursive: true, force: true })
  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  copyFileSync(binary, join(contents, 'MacOS', file))
  cpSync(appDir, join(contents, 'Resources', 'app'), { recursive: true })
  const values: Record<string, string> = {
    CFBundleName: name, CFBundleExecutable: file, CFBundlePackageType: 'APPL',
    CFBundleIdentifier: `dev.dominion.${name.replace(/[^A-Za-z0-9.-]+/g, '-')}`,
    CFBundleShortVersionString: version, CFBundleVersion: version, LSMinimumSystemVersion: '13.0',
  }
  writeFileSync(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries(values).map(([k, v]) => `  <key>${k}</key><string>${escape(v)}</string>`).join('\n')}
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
`)
  // Ad hoc: runs on this machine. Another machine needs a Developer ID signature.
  execFileSync('codesign', ['--force', '--sign', '-', app], { stdio: 'pipe' })
  return app
}
