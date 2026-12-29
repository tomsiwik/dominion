import { rt } from '../../src/host.ts'
import { app, BrowserWindow, session } from '../../src/main.ts'
import { checks, eq, soon } from './lib.ts'

// Records what would reach the system, and stops it.
const asked: string[] = [], said: string[] = [], real = rt.call.bind(rt)
rt.call = (m, a) => /^(shell|clipboard)\./.test(m) ? (asked.push(m), Promise.resolve('')) : real(m, a)
rt.on('post', (d: any) => { if (d?.t === 'test') said.push(d.r) })
app.on('window-all-closed', () => {})
const open = async (before?: (w: any) => void) => { asked.length = said.length = 0; const w = new (BrowserWindow as any)({ show: false }); before?.(w); await w.loadFile('index.html'); await soon(() => said.length === 5, `answers, but ${said}`); w.destroy() }

app.whenReady().then(() => checks({
  async 'without a click a page opens nothing, reads nothing and cannot pretend'() {
    await open()
    eq(asked, [])
    eq([...said].sort(), ['NotAllowedError', 'clipboard.readText ERR_ACCESS_DENIED', 'fs.readText ERR_ACCESS_DENIED', 'native undefined', 'shell.openExternal ERR_ACCESS_DENIED'])
  },
  async 'the app decides, for the window that asked'() {
    const seen: string[] = []
    ;(session as any).defaultSession.setPermissionRequestHandler((c: any, p: string, done: (v: boolean) => void) => { seen.push(`${p} ${c.id}`); done(true) })
    let id = 0
    await open(w => {
      id = w.id
      w.webContents.on('will-navigate', (e: any, url: string) => { seen.push(url); e.preventDefault() })
      w.webContents.setWindowOpenHandler((d: any) => { seen.push(`open ${d.url}`); return { action: 'deny' } })
    })
    eq([...seen].sort(), [`clipboard-read ${id}`, `clipboard-read ${id}`, 'https://forged.example/', 'https://link.example/', 'open https://forged.example/', 'open https://opened.example/'])
    eq([asked, said.includes('read')], [['clipboard.readText', 'clipboard.readText'], true])
  },
}))
