import { app, BrowserWindow, ipcMain } from 'electron'

ipcMain.handle('greet', (_event, name: string) => `Hello ${name || 'world'}, from the main context.`)

app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 720, height: 480, title: 'Hello Dominion', webPreferences: { preload: 'preload.js' } })
  window.loadFile('index.html')
})

app.on('window-all-closed', () => app.quit())
