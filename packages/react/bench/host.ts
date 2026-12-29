import { createRuntime } from '../../runtime/src/core.ts'
import { installWindow } from '../../runtime/src/window.ts'
import { run } from './rows.ts'

export function start(now: () => number, log: (s: string) => void) {
  const sent = { bytes: 0, ops: 0 }
  const info: any = { version: '1', platform: 'darwin', arch: 'arm64', userData: '', locale: 'en', dark: false, width: 1100, height: 800, scale: 2 }
  const bridge: any = { ctx: 1, info, onmessage: null, send(j: string) { sent.bytes += j.length; sent.ops += j.split('],["').length } }
  const window: any = { console, URL: (globalThis as any).URL, performance: { now } }
  bridge.rt = createRuntime(bridge)
  window.__dominion = bridge
  installWindow(window, bridge.rt)
  run(window, bridge.rt, now, log, sent)
}
