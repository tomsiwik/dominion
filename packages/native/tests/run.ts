// node tests/run.ts [host]: opens bridge.app.ts in the real program, without a window. Without a host it builds one, for which `blood` has to be on the PATH.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { build } from '../../electron/tests/apps/build.ts'
import * as native from '../src/index.ts'

test('outside of the main process every call throws', () => {
  assert.equal(native.available, false)
  for (const call of [() => native.objc.NSObject, () => native.cfn('getpid', 'i')(), () => native.read(new ArrayBuffer(4), 'i'), () => native.isNative({}), () => native.framework('AppKit')]) {
    assert.throws(call, { code: 'ERR_NATIVE_UNAVAILABLE' })
  }
})

test('in the main process', { timeout: 300_000 }, async t => {
  const tmp = mkdtempSync(join(tmpdir(), 'dominion-native-'))
  let app: string | undefined
  try {
    let host = process.argv[2]
    if (!host) {
      host = join(tmp, 'host')
      execFileSync('blood', ['build', 'ui_program.main', '-o', host, '--db', join(tmp, 'db')], { cwd: join(import.meta.dirname, '../../../package'), stdio: 'pipe' })
    }
    app = await build('../../../native/tests/bridge.app')
    const { stdout, stderr, status } = spawnSync(host, [app], { encoding: 'utf8', timeout: 60_000, env: { HOME: homedir(), TMPDIR: tmpdir() } })
    const out = stdout + stderr
    const results = [...out.matchAll(/CHECK (\{.*\})$/gm)].map(m => JSON.parse(m[1]!) as { name: string; error?: string })
    for (const { name, error } of results) await t.test(name, () => { if (error) assert.fail(error) })
    assert.match(out, /CHECKED$/m, out)
    assert.ok(results.length > 0)
    assert.equal(status, 0, out)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    if (app) rmSync(app, { recursive: true, force: true })
  }
})
