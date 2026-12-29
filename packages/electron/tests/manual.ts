// node tests/manual.ts <host binary>: opens the app for the manual checks in docs/NATIVE.md. It takes the focus.
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { build } from './apps/build.ts'

const dir = await build('manual')
try { process.exitCode = spawnSync(process.argv[2], [dir, ...process.argv.slice(3)], { stdio: 'inherit' }).status ?? 1 } finally { rmSync(dir, { recursive: true, force: true }) }
