import { app, BrowserWindow } from 'electron'

app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 720, height: 480, title: 'CRC-32 in zerolang' })
  window.loadFile('index.html')
})

app.on('window-all-closed', () => app.quit())
