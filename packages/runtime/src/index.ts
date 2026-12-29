/** Entry of runtime.js: evaluated first in every context. See README.md. */
import type { Bridge } from '@dominion/protocol'
import { createRuntime, type Runtime } from './core.ts'
import { globals, ORIGIN } from './globals.ts'
import { installWindow } from './window.ts'
import { installWorker } from './net.ts'
import { installPage, installPreload } from './isolate.ts'

export type { Runtime } from './core.ts'

declare global { var __dominion: Bridge & { rt?: Runtime } }

function install(): Runtime {
  const g = globalThis as any, bridge = g.__dominion as Bridge & { rt?: Runtime }
  if (!bridge) throw new Error('runtime.js needs the __dominion bridge, which the Dominion core installs.')
  if (bridge.rt) return bridge.rt
  const rt = bridge.rt = createRuntime(bridge)
  const all = globals(rt)
  // JavaScriptCore has an empty console of its own for the inspector, so that one is replaced.
  for (const k in all) if (g[k] === undefined || k === 'console') Object.defineProperty(g, k, { value: all[k], configurable: true, writable: true, enumerable: false })
  if (bridge.world === 'preload') { rt.base = () => ORIGIN + '/'; installPreload(g, rt) }
  else if (rt.ctx > 0) { installWindow(g, rt); installPage(g, rt) }
  else if (rt.ctx === undefined) { rt.base = () => ORIGIN + '/'; installWorker(g, bridge, ORIGIN) }
  return rt
}
export const rt: Runtime = install()
