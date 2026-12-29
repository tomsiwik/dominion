import type { Wire } from './clone.ts'

/** What this package posts between contexts. c is the channel, i an invoke's id, and err its failure as text. */
export type FromWindow = { t: 'ipc'; c: string; i?: number; ports?: string[] } & Wire
export type FromMain = { t: 'ipc'; c?: string; i?: number; err?: string; ports?: string[] } & Partial<Wire>
