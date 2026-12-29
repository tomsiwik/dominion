import { rt } from '../../src/host.ts'
import { app, BrowserWindow, ipcMain } from '../../src/main.ts'
import { checks, eq, soon } from './lib.ts'

const got: string[] = [], said: string[] = []
app.on('window-all-closed', () => {})
rt.on('post', (d: any) => { if (d?.t === 'test') said.push(d.r) })
ipcMain.on('secret', () => got.push('secret'))
ipcMain.handle('ask', () => { got.push('ask') })
app.whenReady().then(() => checks({
  async 'a page without a preload script cannot send IPC'() {
    const w = new (BrowserWindow as any)({ show: false })
    await w.loadFile('index.html')
    await soon(() => said.length, 'an answer')
    eq([got, said], [[], ['Error: Only a preload script can use IPC']])
    w.destroy()
  },
}))
