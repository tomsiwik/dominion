import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { notarize, release, sign } from '../src/release.ts'

// Only ad-hoc signatures. No identity, keychain or Apple service is used.
const dir = mkdtempSync(join(tmpdir(), 'release-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))

/** An app with a library and a nested helper app */
function app(name: string): string {
  const root = join(dir, name, 'My App.app'), make = (path: string, id: string) => {
    mkdirSync(join(path, 'Contents/MacOS'), { recursive: true })
    execFileSync('cc', ['-x', 'c', '-', '-o', join(path, 'Contents/MacOS/run')], { input: 'int main(void) { return 0; }' })
    writeFileSync(join(path, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>run</string>
      <key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleShortVersionString</key><string>1.2.0</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`)
  }
  make(root, 'dev.dominion.test')
  make(join(root, 'Contents/Helpers/Helper.app'), 'dev.dominion.test.helper')
  mkdirSync(join(root, 'Contents/Resources/app'), { recursive: true })
  execFileSync('cc', ['-dynamiclib', '-x', 'c', '-', '-o', join(root, 'Contents/Resources/app/lib.node')], { input: 'int one(void) { return 1; }' })
  writeFileSync(join(root, 'Contents/Resources/app/main.js'), '1')
  return root
}
const show = (path: string) => { const { stdout, stderr } = spawnSync('codesign', ['-d', '--verbose=2', '--entitlements', '-', '--xml', path], { encoding: 'utf8' }); return stdout + stderr }

test('signs nested code first, with the hardened runtime, and only the app gets the JIT', () => {
  const path = app('sign')
  sign(path, { identity: '-' })
  for (const part of ['', 'Contents/Helpers/Helper.app', 'Contents/Resources/app/lib.node']) {
    const text = show(join(path, part))
    assert.match(text, /flags=0x10002\(adhoc,runtime\)/, part)
    assert.equal(/allow-jit/.test(text), part === '', part)
  }
  writeFileSync(join(path, 'Contents/Resources/app/main.js'), '2')
  assert.notEqual(spawnSync('codesign', ['--verify', '--strict', path]).status, 0)
})

test('writes a zip and a feed that autoUpdater can read', async () => {
  const path = app('zip'), out = join(dir, 'out')
  sign(path, { identity: '-' })
  const made = await release(path, { url: 'https://example.com/get', out, notes: 'text', date: new Date(0), allowAdHoc: true })
  assert.deepEqual([made.version, made.id, readdirSync(out).sort()], ['1.2.0', 'dev.dominion.test', ['My App-1.2.0.zip', 'feed.json']])
  const zip = readFileSync(made.zip)
  assert.deepEqual(JSON.parse(readFileSync(made.feed, 'utf8')), { currentRelease: '1.2.0', releases: [{ version: '1.2.0', updateTo: {
    version: '1.2.0', url: 'https://example.com/get/My%20App-1.2.0.zip', name: '1.2.0', notes: 'text', pub_date: '1970-01-01T00:00:00.000Z',
    sha256: createHash('sha256').update(zip).digest('hex'), size: zip.length } }] })
  // The updater unpacks with tar.
  const back = join(dir, 'back')
  mkdirSync(back)
  execFileSync('tar', ['-xf', made.zip, '-C', back])
  assert.deepEqual(readdirSync(back).filter(name => name.endsWith('.app')), ['My App.app'])
  execFileSync('codesign', ['--verify', '--deep', '--strict', join(back, 'My App.app')], { stdio: 'pipe' })
})

test('refuses what an installed app would refuse', async () => {
  const path = app('refuse'), out = join(dir, 'none')
  sign(path, { identity: '-' })
  await assert.rejects(release(path, { url: 'https://example.com', out }), /ad-hoc signature/)
  await assert.rejects(release(path, { url: 'http://example.com', out, allowAdHoc: true }), /https/)
  assert.throws(() => notarize(path, { profile: 'none' }), /ad-hoc signature/)
  assert.throws(() => sign(path, { identity: '' }), /identity/)
  execFileSync('codesign', ['--force', '--sign', '-', '--identifier', 'dev.other', path], { stdio: 'pipe' })
  await assert.rejects(release(path, { url: 'https://example.com', out, allowAdHoc: true }), /signed as dev\.other/)
  writeFileSync(join(path, 'Contents/Resources/app/main.js'), 'changed')
  await assert.rejects(release(path, { url: 'https://example.com', out, allowAdHoc: true }), /codesign --verify failed/)
  assert.equal(existsSync(out), false)
})
