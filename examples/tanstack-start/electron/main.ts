/// <reference types="node" />
/// <reference types="@dominion/electron" />
import { app, BrowserWindow } from 'electron'

app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 1200, height: 800, title: 'TanStack Start' })
  window.loadFile('index.html')
})

app.on('window-all-closed', () => app.quit())
