// The same window as electron/main.cjs. Copied into each app as electron/main.ts.
import { app, BrowserWindow } from 'electron'

app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 1000, height: 800, x: 200, y: 120, alwaysOnTop: true, frame: false })
  window.loadFile('index.html')
})
app.on('window-all-closed', () => app.quit())
