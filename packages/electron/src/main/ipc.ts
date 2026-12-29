import { onMain, rt } from '../host.ts'
import { decode, encode } from '../clone.ts'
import { event } from '../event.ts'
import EventEmitter from '../node/events.ts'
import type { FromMain, FromWindow } from '../wire.ts'
import { windows } from './app.ts'
import { fromWindow } from './ports.ts'
import { toRenderer } from './window.ts'

type Handler = (event: any, ...args: any[]) => unknown

export class IpcMain extends EventEmitter {
  handlers = new Map<string, Handler>()
  constructor() {
    super()
    // A channel named "error" must not throw for want of a listener.
    this.on('error', () => {})
  }
  handle(channel: string, f: Handler): void {
    if (this.handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`)
    if (typeof f !== 'function') throw new TypeError(`Expected handler to be a function, but found type '${typeof f}'`)
    this.handlers.set(channel, f)
  }
  handleOnce(channel: string, f: Handler): void {
    this.handle(channel, (e, ...args) => {
      this.removeHandler(channel)
      return f(e, ...args)
    })
  }
  removeHandler(channel: string): void { this.handlers.delete(channel) }
}
export const ipcMain = new IpcMain()

const refused = new WeakSet<object>()
onMain('post', ((d: FromWindow, from: number, _user?: true, world?: 'preload') => {
  const window = windows.get(from), sender = window?.webContents
  if (d?.t !== 'ipc' || !sender) return
  const { c: channel, i } = d
  // As in Electron, only a preload script has ipcRenderer. A page can post by itself, so it is refused. `world` is the core's word, not the message's.
  if (window.isolated ? world !== 'preload' : !window.hasPreload) {
    if (!refused.has(window)) console.error(`IPC from the page of window ${from} was refused: only a preload script can use it`)
    refused.add(window)
    if (i !== undefined) rt.post(from, { t: 'ipc', i, err: 'Error: Only a preload script can use IPC' } satisfies FromMain)
    return
  }
  const args: unknown[] = decode(d), ports = fromWindow(from, world, d.ports)
  if (!ports) return console.error(`A message from window ${from} was dropped: it names a MessagePort that the window does not have`)
  const base = { type: 'frame', sender, senderFrame: null, frameId: 1, processId: from }

  if (i === undefined) {
    const e = event({ ...base, ports, reply: (c: string, ...a: unknown[]) => sender.send(c, ...a) })
    sender.emit('ipc-message', e, channel, ...args)
    sender.ipc.emit(channel, e, ...args)
    ipcMain.emit(channel, e, ...args)
    return
  }
  const reply = (m: object) => { if (windows.get(from) === window) toRenderer(window, { t: 'ipc', i, ...m }) }
  const fail = (error: any) => {
    console.error(`Error occurred in handler for '${channel}':`, error)
    let err = 'Error'
    try { err = typeof error === 'object' && error ? String(error.toString()) : String(error) } catch {}
    reply({ err })
  }
  const target = [sender.ipc, ipcMain].find(t => t.handlers.has(channel))
  if (!target) return fail(new Error(`No handler registered for '${channel}'`))
  // The executor turns a synchronous throw into a rejection. A result that cannot be cloned fails like one.
  new Promise(r => r(target.handlers.get(channel)!(event(base), ...args))).then(v => reply(encode(v))).catch(fail)
}) as Parameters<typeof onMain>[1])
