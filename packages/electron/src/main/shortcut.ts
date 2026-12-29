import { callback, cfn, pointer } from '@dominion/native'
import { ALT, CMD, CTRL, keyCode, parse, SHIFT } from './accelerator.ts'
import { app } from './app.ts'
import { use } from './native.ts'
import { main } from './stubs.ts'

// Carbon's hot keys: the only ones that need no accessibility permission.
const four = (s: string) => [...s].reduce((n, c) => n * 256 + c.charCodeAt(0), 0)
const target = cfn('GetEventDispatcherTarget', '^v')
const register = cfn('RegisterEventHotKey', 'iII{EventHotKeyID=II}^vI^v')
const unregister = cfn('UnregisterEventHotKey', 'i^v')

interface Key { ref: any; f: () => void; code: number; mods: number }
const byName = new Map<string, Key>(), byId = new Map<number, Key>()
let lastId = 0, suspended = false, listening = false

function listen(): void {
  if (listening) return
  listening = true
  use('Carbon')
  const pressed = callback('i^v^v^v', (_next, event) => {
    const id = new Uint32Array(2)
    if (cfn('GetEventParameter', 'i^vII^vQ^v^v')(event, four('----'), four('hkid'), null, 8, null, id)) return 0
    byId.get(id[1])?.f()
    return 0
  })
  cfn('InstallEventHandler', 'i^v^?Q^v^v^v')(target(), pressed, 1, new Uint32Array([four('keyb'), 5 /* hot key pressed */]), null, null)
}
function resolve(accelerator: string): { name: string; code: number; mods: number } | undefined {
  if (!app.isReady()) throw new Error('globalShortcut cannot be used before the app is ready')
  if (typeof accelerator !== 'string') throw new TypeError('The accelerator must be a string')
  const a = parse(accelerator), key = a && keyCode(a)
  if (!a || !key) return
  const m = a.mods | (key.shift ? SHIFT : 0)
  const mods = (m & CMD ? 256 : 0) | (m & SHIFT ? 512 : 0) | (m & ALT ? 2048 : 0) | (m & CTRL ? 4096 : 0)
  return { name: `${mods}+${key.code}`, code: key.code, mods }
}
function claim(id: number, k: Key): boolean {
  const out = new BigUint64Array(1)
  if (register(k.code, k.mods, [four('dmnn'), id], target(), 0, out)) return false
  k.ref = pointer(out[0])
  return true
}

export const globalShortcut = main.fill({
  register(accelerator: string, f: () => void): boolean {
    const a = resolve(accelerator)
    if (typeof f !== 'function') throw new TypeError('The callback must be a function')
    if (!a || byName.has(a.name)) return false
    listen()
    const id = ++lastId, k: Key = { ref: null, f, code: a.code, mods: a.mods }
    if (!suspended && !claim(id, k)) return false
    byName.set(a.name, k)
    byId.set(id, k)
    return true
  },
  registerAll(accelerators: string[], f: () => void): void { for (const a of accelerators) globalShortcut.register(a, f) },
  isRegistered(accelerator: string): boolean { const a = resolve(accelerator); return !!a && byName.has(a.name) },
  unregister(accelerator: string): void {
    const a = resolve(accelerator), k = a && byName.get(a.name)
    if (!k) return
    if (k.ref) unregister(k.ref)
    byName.delete(a.name)
    for (const [id, x] of byId) if (x === k) byId.delete(id)
  },
  unregisterAll(): void {
    if (!app.isReady()) throw new Error('globalShortcut cannot be used before the app is ready')
    for (const k of byName.values()) if (k.ref) unregister(k.ref)
    byName.clear()
    byId.clear()
  },
  setSuspended(on: boolean): void {
    if (on === suspended) return
    suspended = on
    for (const [id, k] of byId) if (on) { if (k.ref) unregister(k.ref); k.ref = null } else claim(id, k)
  },
  isSuspended: (): boolean => suspended,
}, 'globalShortcut')
