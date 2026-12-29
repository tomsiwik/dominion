import { cfn, constant, type NativeObject } from '@dominion/native'
import { use } from './native.ts'

/** Modifier bits of NSEvent */
export const SHIFT = 1 << 17, CTRL = 1 << 18, ALT = 1 << 19, CMD = 1 << 20
const modifiers: Record<string, number> = {
  command: CMD, cmd: CMD, commandorcontrol: CMD, cmdorctrl: CMD, super: CMD, meta: CMD, control: CTRL, ctrl: CTRL, alt: ALT, option: ALT, altgr: ALT, shift: SHIFT,
}
const f = (n: number) => String.fromCharCode(n)
/** Names to what NSMenuItem.keyEquivalent takes, and the key's code on every Mac keyboard */
const named: Record<string, [string, number]> = {
  space: [' ', 49], tab: ['\t', 48], return: ['\r', 36], enter: ['\r', 36], escape: ['\x1b', 53], esc: ['\x1b', 53], backspace: ['\b', 51], delete: [f(0xf728), 117],
  up: [f(0xf700), 126], down: [f(0xf701), 125], left: [f(0xf702), 123], right: [f(0xf703), 124], home: [f(0xf729), 115], end: [f(0xf72b), 119], pageup: [f(0xf72c), 116], pagedown: [f(0xf72d), 121],
  numdec: ['.', 65], nummult: ['*', 67], numadd: ['+', 69], numdiv: ['/', 75], numsub: ['-', 78],
}
;[122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90].forEach((code, i) => { named[`f${i + 1}`] = [f(0xf704 + i), code] })
;[82, 83, 84, 85, 86, 87, 88, 89, 91, 92].forEach((code, i) => { named[`num${i}`] = [String(i), code] })
/** A US keyboard. Each key's code is its place here. */
const us = 'asdfhgzxcv\0bqweryt123465=97-80]ou[ip\0lj\'k;\\,/nm.\0\0`'
const shifted = ')!@#$%^&*(:+<_>?~{|}"', unshifted = '0123456789;=,-./`[\\]\''

export interface Accelerator { char: string; mods: number; named?: number }

/** Parses "CmdOrCtrl+Shift+K". undefined if it is not valid, as when Electron ignores it. */
export function parse(text: string): Accelerator | undefined {
  // The key itself may be a plus: "Cmd++" or "Cmd+Plus"
  const parts = text.replace(/\+\+$/, '+Plus').split('+').map(p => p.trim().toLowerCase())
  let mods = 0, char = '', code: number | undefined
  for (const p of parts) {
    if (Object.hasOwn(modifiers, p)) mods |= modifiers[p]
    else if (char || !p) return
    else if (p === 'plus') char = '+'
    else if (Object.hasOwn(named, p)) [char, code] = named[p]
    else if (p.length === 1 && p > ' ') char = p
    else return
  }
  return char ? { char, mods, named: code } : undefined
}

/** The code of the key that types `char` on the user's keyboard, and whether it needs shift */
export function keyCode(a: Accelerator): { code: number; shift: boolean } | undefined {
  if (a.named !== undefined) return { code: a.named, shift: false }
  const i = shifted.indexOf(a.char), base = i < 0 ? a.char : unshifted[i]
  const code = layout().get(base) ?? us.indexOf(base)
  return code < 0 ? undefined : { code, shift: i >= 0 }
}
function layout(): Map<string, number> {
  use('Carbon')
  const keys = new Map<string, number>()
  const source: NativeObject | null = cfn('TISCopyCurrentKeyboardLayoutInputSource', '+@')()
  const data = source && cfn('TISGetInputSourceProperty', '@@@')(source, constant('kTISPropertyUnicodeKeyLayoutData'))
  if (!data) return keys
  const translate = cfn('UCKeyTranslate', 'i^vSSIII^vQ^v^v'), type = cfn('LMGetKbdType', 'C')()
  const dead = new Uint32Array(1), n = new BigUint64Array(1), out = new Uint16Array(4), table = data.bytes()
  for (let code = 0; code < 51; code++) {
    dead[0] = 0
    if (translate(table, code, 3 /* display */, 0, type, 1 /* no dead keys */, dead, 4, n, out) === 0 && n[0] === 1n) {
      const c = String.fromCharCode(out[0])
      if (!keys.has(c)) keys.set(c, code)
    }
  }
  return keys
}
