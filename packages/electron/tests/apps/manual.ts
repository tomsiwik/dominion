import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeImage, shell, Tray } from '../../src/main.ts'
import { objc } from '../../../native/src/index.ts'

// Each menu item is one manual check of docs/NATIVE.md. What happens is printed in the terminal.
const log = (...a: unknown[]) => console.log('MANUAL', ...a)
const temp = (name: string) => { const p = `${app.getPath('temp')}/${name}`; objc.NSData.dataWithData(new TextEncoder().encode('dominion')).writeToFile_options_error(p, 1); return p }

app.on('window-all-closed', () => app.quit())
for (const n of ['did-become-active', 'did-resign-active'] as any[]) app.on(n, () => log(n))
app.whenReady().then(() => {
  const quiet = app.commandLine.hasSwitch('check')
  const w: any = new BrowserWindow({ show: !quiet, width: 640, height: 420, title: 'Manual checks' })
  for (const n of ['minimize', 'restore', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'resized', 'moved', 'sheet-begin', 'sheet-end']) w.on(n, () => log('window', n))
  w.loadFile('index.html')
  const later = (f: () => void) => () => { log('in 3 seconds, switch to another app'); setTimeout(f, 3000) }
  const filters = [{ name: 'Text', extensions: ['txt', 'md'] }, { name: 'Images', extensions: ['png'] }]
  const box = { message: 'Sure?', detail: 'Details', buttons: ['Yes', 'No', 'Later'], checkboxLabel: 'Do not ask again' }
  const groups: Record<string, Record<string, () => unknown>> = {
    Dialogs: {
      'Open, as a sheet': async () => log(await dialog.showOpenDialog(w, { filters, properties: ['openFile', 'multiSelections'] })),
      'Open a folder': async () => log(await dialog.showOpenDialog({ properties: ['openDirectory'] })),
      'Open, sync': () => log(dialog.showOpenDialogSync({ filters })),
      'Save': async () => log(await dialog.showSaveDialog(w, { defaultPath: 'note.txt', filters })),
      'Message, as a sheet': async () => log(await dialog.showMessageBox(w, box)),
      'Message': async () => log(await dialog.showMessageBox(box)),
      'Message, sync': () => log(dialog.showMessageBoxSync(box)),
      'Message that closes after 3 seconds': async () => { const c = new AbortController(); setTimeout(() => c.abort(), 3000); log(await dialog.showMessageBox(w, { ...box, signal: c.signal })) },
      'Error box': () => dialog.showErrorBox('Title', 'Content'),
    },
    Shell: {
      'Open example.com': () => shell.openExternal('https://example.com/'),
      'Open a text file': async () => log(await shell.openPath(temp('dominion.txt'))),
      'Show it in Finder': () => shell.showItemInFolder(temp('dominion.txt')),
      'Move it to the Trash': async () => { await shell.trashItem(temp('dominion.txt')); log('trashed') },
      'Beep': () => shell.beep(),
    },
    'This window': {
      'Blur': () => w.blur(),
      'Bounce the Dock icon': later(() => { w.flashFrame(true); setTimeout(() => w.flashFrame(false), 4000) }),
      'Critical bounce': later(() => { const id = app.dock!.bounce('critical'); setTimeout(() => app.dock!.cancelBounce(id), 4000) }),
      'Progress bar': () => { w.setProgressBar(0.4); setTimeout(() => w.setProgressBar(-1), 4000) },
      'Second window as a tab': () => { const b: any = new BrowserWindow({ width: 640, height: 420, title: 'Tab' }); b.loadFile('index.html'); b.once('show', () => setTimeout(() => w.addTabbedWindow(b), 300)) },
      'Next tab': () => w.selectNextTab(), 'Previous tab': () => w.selectPreviousTab(), 'All tabs': () => w.showAllTabs(), 'Tab bar': () => w.toggleTabBar(), 'Tab to a new window': () => w.moveTabToNewWindow(), 'Merge windows': () => w.mergeAllWindows(),
    },
    App: {
      'Hide, and show after 3 seconds': () => { app.hide(); setTimeout(() => app.show(), 3000) },
      'Take the focus': later(() => app.focus({ steal: true })),
      'About panel': () => app.showAboutPanel(),
      'Emoji panel': () => app.showEmojiPanel(),
      'Dock icon and menu': () => { app.dock!.setIcon(nativeImage.createFromNamedImage('NSCaution')); app.dock!.setMenu(Menu.buildFromTemplate([{ label: 'From the Dock', click: () => log('Dock menu') }])) },
      'Recent document': () => { app.addRecentDocument(temp('dominion.txt')); log((app as any).getRecentDocuments()); app.clearRecentDocuments(); log((app as any).getRecentDocuments()) },
    },
  }
  const menus = Object.entries(groups).map(([label, items]) => ({ label, submenu: Object.entries(items).map(([label, f]) => ({ label, click: () => { log(label); Promise.resolve().then(f).catch(e => log('failed', e.message)) } })) }))
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, ...menus, { role: 'windowMenu' }] as any))
  if (quiet) { log(`menus ${Menu.getApplicationMenu()!.items.map((i: any) => i.label).join()}`); return app.exit(0) }
  const tray: any = new Tray(nativeImage.createFromNamedImage('NSActionTemplate')), menu = Menu.buildFromTemplate([{ label: 'From the tray', click: () => log('tray menu') }])
  for (const n of ['click', 'right-click', 'double-click']) tray.on(n, () => log('tray', n))
  tray.on('right-click', () => tray.popUpContextMenu(menu))
  log('shortcut', globalShortcut.register('Control+Alt+Command+F9', () => log('hot key')))
})
