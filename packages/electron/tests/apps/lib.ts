/** For the fixture apps that tests/native.test.ts opens in the real host. */
import { rt } from '../../../runtime/src/index.ts'

export const eq = (got: unknown, want: unknown, what = ''): void => {
  const a = JSON.stringify(got), b = JSON.stringify(want)
  if (a !== b) throw new Error(`${what} is ${a}, not ${b}`)
}
export function fails(f: () => unknown, message: RegExp): void {
  try { f() } catch (e: any) { if (message.test(`${e.code} ${e.message}`)) return; throw new Error(`failed with ${e.code} ${e.message}`) }
  throw new Error(`did not fail with ${message}`)
}
export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
export async function soon(f: () => unknown, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) { if (f()) return; await wait(20) }
  throw new Error(`4 s passed without ${what}`)
}
/** Runs each check in order, prints one JSON line for each, and exits the app. */
export async function checks(all: Record<string, () => unknown>, exit?: () => void): Promise<void> {
  for (const name in all) {
    let error: string | undefined
    try { await Promise.race([all[name](), wait(12_000).then(() => { throw new Error('took over 12 s') })]) } catch (e: any) { error = `${e?.code ?? ''} ${e?.message ?? e}\n${e?.stack ?? ''}` }
    console.log(`CHECK ${JSON.stringify({ name, error })}`)
  }
  console.log('CHECKED')
  if (exit) return exit()
  await rt.call('app.exit', { code: 0 })
}
