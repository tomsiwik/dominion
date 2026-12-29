import type { CoreEvent, Info } from '@dominion/protocol'

/** The part of packages/runtime this package uses. See its README. */
interface Runtime {
  ctx: number
  info: Info
  call(m: string, a?: Record<string, unknown>): Promise<any>
  post(to: number, d: unknown): void
  on(n: 'post', f: (d: any, from: number) => void): () => void
  on(n: CoreEvent, f: (d: any, w: number) => void): () => void
}

export const rt: Runtime = (globalThis as any).__dominion.rt
export const info = rt.info
export const isMain = rt.ctx === 0

/** Subscribes in the main context only, so main.ts can be loaded in a window without effect. */
export const onMain: Runtime['on'] = isMain ? rt.on.bind(rt) : ((() => () => {}) as any)

/** A command nobody waits for. A failure is logged, not thrown. */
export function run(m: string, a: Record<string, unknown> = {}): void {
  rt.call(m, a).catch(e => console.error(`${m} failed:`, e))
}
