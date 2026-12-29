/**
 * From a finished .app to a release: sign, notarize, then zip and feed. Each step throws if it fails.
 * Signing with a Developer ID and notarizing are untested: they need an Apple account.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, mkdirSync, mkdtempSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

/** All that the hardened runtime needs to allow: JavaScriptCore's JIT. System libffi makes callbacks without an entitlement. */
const entitlements = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.cs.allow-jit</key><true/>
</dict></plist>
`

function run(command: string, ...args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (status !== 0) throw new Error(`${command} ${args[0]} failed. ${error?.message ?? (stderr + stdout).trim()}`)
  return stdout + stderr
}
function temporary<T>(use: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'dominion-release-'))
  try { return use(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

export interface SignOptions {
  /** The name of a Developer ID Application certificate, or its SHA-1. "-" signs ad hoc, for tests. */
  identity: string
  /** An entitlements file, for an app that needs more than the JIT */
  entitlements?: string
}

/** Signs nested code first and the app last, with the hardened runtime. codesign's --deep would give all of it the app's entitlements. */
export function sign(app: string, options: SignOptions): void {
  app = resolve(app)
  if (!options.identity) throw new Error('Name the identity to sign with.')
  const flags = ['--force', '--options', 'runtime', options.identity === '-' ? '--timestamp=none' : '--timestamp', '--sign', options.identity]
  const main = join(app, 'Contents/MacOS', plist(app, 'CFBundleExecutable'))
  for (const path of nested(join(app, 'Contents'))) if (path !== main) run('codesign', ...flags, '--preserve-metadata=entitlements', path)
  temporary(dir => {
    const file = options.entitlements ?? join(dir, 'entitlements.plist')
    if (!options.entitlements) writeFileSync(file, entitlements)
    run('codesign', ...flags, '--entitlements', file, app)
  })
  run('codesign', '--verify', '--deep', '--strict', app)
}

/** Nested bundles and Mach-O files, the innermost first. Links are left out, because their targets are in the list. */
function nested(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return [...nested(path), ...(/\.(?:app|appex|bundle|framework|plugin|xpc)$/.test(entry.name) ? [path] : [])]
    return entry.isFile() && isMachO(path) ? [path] : []
  })
}
function isMachO(path: string): boolean {
  const head = Buffer.alloc(8), file = openSync(path, 'r')
  try { if (readSync(file, head, 0, 8, 0) < 8) return false } finally { closeSync(file) }
  // A Java class starts like a universal binary. Its next number is a version of 45 or more, not a count of architectures.
  return ['cffaedfe', 'cefaedfe'].includes(head.toString('hex', 0, 4)) || (head.readUInt32BE(0) === 0xcafebabe && head.readUInt32BE(4) < 40)
}

/** Has Apple check the signed app and attaches the ticket. `profile` is a name made with `xcrun notarytool store-credentials`. */
export function notarize(app: string, { profile }: { profile: string }): void {
  if (!profile) throw new Error('Name the keychain profile for notarytool.')
  if (signature(app).adHoc) throw new Error('Apple does not notarize an app with an ad-hoc signature.')
  temporary(dir => {
    const file = join(dir, 'app.zip')
    compress(app, file)
    // stdout only, because notarytool writes its progress to stderr.
    const { id, status } = JSON.parse(execFileSync('xcrun', ['notarytool', 'submit', file, '--keychain-profile', profile, '--wait', '--output-format', 'json'], { encoding: 'utf8' }))
    if (status !== 'Accepted') throw new Error(`Apple answered "${status}". ${run('xcrun', 'notarytool', 'log', id, '--keychain-profile', profile)}`)
  })
  run('xcrun', 'stapler', 'staple', app)
}

export interface ReleaseOptions {
  /** Where the zip will be served from, over https */
  url: string
  /** Folder for the zip and feed.json */
  out: string
  name?: string
  notes?: string
  date?: Date
  /** For tests. An installed app refuses an ad-hoc signed update. */
  allowAdHoc?: boolean
}
export interface Release { zip: string; feed: string; version: string; /** Must stay the same in all versions, or installed apps refuse the update */ id: string }

/** Zips the app and writes the feed for autoUpdater's `serverType: 'json'`. Notarize first: the ticket has to be in the zip. */
export async function release(app: string, options: ReleaseOptions): Promise<Release> {
  const base = new URL(options.url.replace(/\/?$/, '/'))
  if (base.protocol !== 'https:') throw new Error('autoUpdater only reads https URLs.')
  run('codesign', '--verify', '--deep', '--strict', app)
  const { adHoc, id } = signature(app), version = plist(app, 'CFBundleShortVersionString')
  if (adHoc && !options.allowAdHoc) throw new Error('The app has an ad-hoc signature, so no installed app would accept it as an update. Sign it with a Developer ID.')
  if (id !== plist(app, 'CFBundleIdentifier')) throw new Error(`The app is signed as ${id}, but its bundle id is ${plist(app, 'CFBundleIdentifier')}.`)

  mkdirSync(options.out, { recursive: true })
  const name = `${basename(resolve(app), '.app')}-${version}.zip`, zip = join(options.out, name), feed = join(options.out, 'feed.json')
  compress(app, zip)
  const hash = createHash('sha256')
  for await (const part of createReadStream(zip)) hash.update(part)
  const update = {
    version, url: new URL(encodeURIComponent(name), base).href, name: options.name ?? version, notes: options.notes ?? '',
    pub_date: (options.date ?? new Date()).toISOString(), sha256: hash.digest('hex'), size: statSync(zip).size,
  }
  writeFileSync(feed, JSON.stringify({ currentRelease: version, releases: [{ version, updateTo: update }] }, null, 2) + '\n')
  return { zip, feed, version, id }
}

function compress(app: string, zip: string): void {
  // Under another name until it is complete, so a stopped run leaves no half zip.
  run('ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', resolve(app), zip + '.part')
  renameSync(zip + '.part', zip)
}
const plist = (app: string, key: string): string => run('plutil', '-extract', key, 'raw', '-o', '-', join(app, 'Contents/Info.plist')).trim()

function signature(app: string): { adHoc: boolean; id: string } {
  const text = run('codesign', '--display', '--verbose=2', app)
  const id = text.match(/^Identifier=(.+)$/m)?.[1], team = text.match(/^TeamIdentifier=(.+)$/m)?.[1]
  if (!id) throw new Error(`codesign says nothing about ${app}.`)
  // A certificate without a team is as useless for updates as no certificate.
  return { id, adHoc: /^Signature=adhoc$/m.test(text) || !team || team === 'not set' }
}
