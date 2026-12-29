import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { build } from 'vite'
import { zero, type ZeroOptions } from '../src/index.ts'

const fixture = join(import.meta.dirname, 'fixture')

async function bundle(options: ZeroOptions, change = (hex: string) => hex, keepContract = true): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'zero-'))
  cpSync(join(fixture, 'crc32.hex'), join(root, 'crc32.hex'))
  if (keepContract) cpSync(join(fixture, 'contract.json'), join(root, 'contract.json'))
  writeFileSync(join(root, 'crc32.hex'), change(readFileSync(join(root, 'crc32.hex'), 'utf8')))
  writeFileSync(join(root, 'entry.js'), `export { default } from './crc32.hex'`)
  await build({
    root, configFile: false, logLevel: 'silent', plugins: [zero(options)],
    build: { lib: { entry: join(root, 'entry.js'), formats: ['es'], fileName: 'entry' }, assetsInlineLimit: 100_000 },
  })
  return join(root, 'dist/entry.mjs')
}

test('a catalog module runs', async () => {
  const { default: init } = await import(await bundle({}))
  const { memory, crc32 } = (await init()).exports
  const text = new TextEncoder().encode('123456789')
  new Uint8Array(memory.buffer).set(text)
  assert.equal(crc32(0, text.length, 0) >>> 0, 0xcbf43926)
})

test("zero's refusals fail the build", async () => {
  // The contract is what states the bounds of the pointer.
  await assert.rejects(bundle({}, undefined, false), /crc32\.hex \(wasm32-browser\): zero verify-wasm-leaf refused it\. memory-out-of-bounds/)
  await assert.rejects(bundle({}, hex => hex.replace('01 00 00 00', '01  00 00 00')), /zero fmt refused it/)
  await assert.rejects(bundle({}, hex => hex.replace('02 40 ', '02 7f ')), /zero \S+ refused it/)
  await assert.rejects(bundle({ modules: { 'crc32.hex': { target: 'nonsense' } } }), /crc32\.hex \(nonsense\): zero/)
})
