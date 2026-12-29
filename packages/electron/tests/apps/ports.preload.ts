import { contextBridge, ipcRenderer } from '../../src/index.ts'

// Electron's documented patterns
ipcRenderer.on('begin relay', e => { window.postMessage('begin relay', '*', e.ports as any) })
ipcRenderer.on('main-world-port', e => { window.postMessage('main-world-port', '*', e.ports as any) })
ipcRenderer.on('keep', e => {
  const [port] = e.ports as any[]
  port.onmessage = (m: any) => port.postMessage(['preload got', m.data, m.ports.length])
  port.addEventListener('close', () => ipcRenderer.send('heard', 'preload: close'))
})
// Takes some messages of a port and hands it on in the middle of them
const relay = (port: any, n: number, on: () => void) => { const took: unknown[] = []; port.onmessage = (m: any) => { took.push(m.data); m.ports[0]?.postMessage('used by the preload script'); if (took.length === n) { on(); ipcRenderer.send('took', 'preload', took) } } }
window.addEventListener('message', e => { if (e.data === 'relay' && e.ports[0]) { const [port] = e.ports; relay(port, 20, () => ipcRenderer.postMessage('relayed', 0, [port] as any)) } })
ipcRenderer.on('relay', e => { const [port] = e.ports as any[]; relay(port, 20, () => ipcRenderer.postMessage('relayed', 0, [port])) })
// Never started, so what comes waits in main
ipcRenderer.on('hold', () => {})
contextBridge.exposeInMainWorld('api', {
  channel: () => {
    const { port1, port2 } = new MessageChannel()
    port2.onmessage = m => port2.postMessage(['echo', m.data])
    port2.postMessage('sent before the transfer')
    ipcRenderer.postMessage('from-preload', { n: 1 }, [port1] as any)
    const threw = [[port1], [port2, port2], [{}]].map(list => { try { ipcRenderer.postMessage('from-preload', 'bad', list as any); return 'sent' } catch (e: any) { return e.name } })
    return threw
  },
  many: () => {
    const { port1, port2 } = new MessageChannel(), took: unknown[] = []
    port2.onmessage = m => { took.push(m.data); if (m.data === 'end') ipcRenderer.send('many', took.length, took[0], took[1499]) }
    for (let i = 0; i < 1500; i++) port1.postMessage(i)
    ipcRenderer.postMessage('many port', 0, [port1] as any)
  },
  order: () => { const c = new MessageChannel(); window.postMessage('1', '*'); window.postMessage('2', '*', [c.port1]); window.postMessage('3', '*') },
})
