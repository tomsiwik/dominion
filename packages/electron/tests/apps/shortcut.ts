import { cfn, pointer } from '@dominion/native'
import { app, globalShortcut as g } from '../../src/main.ts'
import { keyCode, parse } from '../../src/main/accelerator.ts'
import { checks, eq } from './lib.ts'

const four = (s: string) => [...s].reduce((n, c) => n * 256 + c.charCodeAt(0), 0)
/** Plays the event macOS sends to this app for its hot key `id`. No key is pressed. */
function fire(id: number) {
  const out = new BigUint64Array(1)
  cfn('CreateEvent', 'i^vIIdI^v')(null, four('keyb'), 5, 0, 0, out)
  const e = pointer(out[0])
  cfn('SetEventParameter', 'i^vIIQ^v')(e, four('----'), four('hkid'), 8, new Uint32Array([four('dmnn'), id]))
  cfn('SendEventToEventTarget', 'i^v^v')(e, cfn('GetEventDispatcherTarget', '^v')())
}
const A = 'Ctrl+Alt+Shift+Cmd+F19', B = 'Ctrl+Alt+Shift+Cmd+F18'

app.whenReady().then(() => checks({
  'accelerators'() {
    const p = (s: string) => { const a = parse(s); return a && [a.char, a.mods >> 17] }
    eq([p('CmdOrCtrl+Shift+Z'), p('Alt+Plus'), p('Cmd++'), p('F1'), p('Command+Q+W'), p('Cmd'), p('Foo+A'), p('')], [['z', 9], ['+', 4], ['+', 8], ['\uf704', 0], undefined, undefined, undefined, undefined])
    eq([keyCode(parse('Space')!), keyCode(parse('num5')!)], [{ code: 49, shift: false }, { code: 87, shift: false }])
    eq(typeof keyCode(parse('Cmd+A')!)?.code, 'number')
  },
  'register, press, unregister'() {
    let n = 0
    eq([g.register(A, () => { n++ }), g.register(A, () => {}), g.isRegistered(A), g.isRegistered(B)], [true, false, true, false])
    fire(1); fire(99)
    eq(n, 1)
    g.setSuspended(true)
    eq([g.isSuspended(), g.isRegistered(A)], [true, true])
    g.setSuspended(false)
    g.unregister(A)
    eq([g.isRegistered(A), g.register('Foo+A', () => {})], [false, false])
    g.registerAll([A, B], () => { n += 10 })
    eq([g.isRegistered(A), g.isRegistered(B)], [true, true])
    fire(3)
    eq(n, 11)
    g.unregisterAll()
    eq([g.isRegistered(A), g.isRegistered(B)], [false, false])
    fire(3)
    eq(n, 11)
  },
}))
