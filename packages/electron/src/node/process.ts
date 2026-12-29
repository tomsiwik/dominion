import { info, isMain, run } from '../host.ts'
import { stubs } from '../stubs.ts'
import { sharedStubs } from '../api.gen.ts'
import EventEmitter from './events.ts'

/** The Electron release whose types and behaviour this package follows. */
export const ELECTRON = '45.8.2'

const process = Object.assign(new EventEmitter(), {
  platform: info.platform,
  arch: info.arch,
  argv: info.argv,
  env: info.env,
  execPath: info.exePath,
  // There is no Node or Chrome here, so neither has a version.
  versions: { electron: ELECTRON } as Record<string, string>,
  type: isMain ? 'browser' : 'renderer',
  cwd: (): string => info.env.PWD ?? '/',
  nextTick: (f: (...a: any[]) => void, ...a: any[]): void => queueMicrotask(() => f(...a)),
  exit: (code = 0): void => run('app.exit', { code }),
})
stubs(sharedStubs).fill(process, 'process')
;(globalThis as any).process ??= process
export default process
export const { platform, arch, argv, env, execPath, versions, cwd, nextTick, exit } = process
