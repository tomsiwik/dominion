import { app, clipboard, ClipboardItem, dialog, nativeImage, nativeTheme, screen, shell } from '../../src/main.ts'
import { objc } from '../../../native/src/index.ts'
import { useBoard } from '../../src/main/clipboard.ts'
import { alert, openPanel, savePanel } from '../../src/main/dialog.ts'
import { checks, eq, fails, wait } from './lib.ts'

async function rejects(p: Promise<unknown>, message: RegExp): Promise<void> {
  const e: any = await p.then(() => undefined, e => e)
  if (!e || !message.test(`${e.name} ${e.message}`)) throw new Error(`gave ${e?.name} ${e?.message}, not ${message}`)
}
const D = dialog as any, C = clipboard as any, Item = ClipboardItem as any, S = screen as any
app.whenReady().then(() => checks({
  'screen'() {
    const all = S.getAllDisplays(), p = S.getPrimaryDisplay()
    eq([all.length > 0, p.bounds.x, p.bounds.y, p.scaleFactor >= 1, p.workArea.height <= p.bounds.height, p.workArea.y >= 0, p.size, p.id > 0], [true, 0, 0, true, true, true, { width: p.bounds.width, height: p.bounds.height }, true], JSON.stringify(p))
    const c = S.getCursorScreenPoint()
    eq([Number.isInteger(c.x), all.some((d: any) => d.id === S.getDisplayNearestPoint(c).id)], [true, true])
    eq([S.getDisplayNearestPoint({ x: 5, y: 5 }).id, S.getDisplayMatching({ x: 10, y: 10, width: 50, height: 50 }).id, S.getDisplayMatching({ x: -1e6, y: 0, width: 1, height: 1 }).id > 0], [p.id, p.id, true])
    const seen: unknown[] = []
    for (const n of ['display-added', 'display-removed']) S.on(n, (_e: unknown, d: any) => seen.push([n, d.id]))
    S.on('display-metrics-changed', (_e: unknown, d: any, what: string[]) => seen.push([d.id, what]))
    const extra = { ...p, id: 999 }
    S.changed([...all, extra]); S.changed([...all, { ...extra, scaleFactor: 9 }]); S.changed(all)
    eq(seen, [['display-added', 999], [999, ['scaleFactor']], ['display-removed', 999]])
  },
  async 'theme'() {
    const T = nativeTheme as any, seen: boolean[] = []
    const first = T.shouldUseDarkColors
    T.on('updated', () => seen.push(T.shouldUseDarkColors))
    eq(T.themeSource, 'system')
    T.themeSource = first ? 'light' : 'dark'
    await wait(100)
    eq([T.shouldUseDarkColors, seen], [!first, [!first]])
    T.themeSource = 'system'
    await wait(100)
    eq([T.shouldUseDarkColors, seen], [first, [!first, first]])
    fails(() => { T.themeSource = 'x' }, /Invalid themeSource/)
    for (const k of ['shouldUseHighContrastColors', 'shouldUseInvertedColorScheme', 'prefersReducedTransparency', 'shouldDifferentiateWithoutColor', 'inForcedColorsMode', 'shouldUseDarkColorsForSystemIntegratedUI']) eq(typeof T[k], 'boolean', k)
  },
  async 'clipboard, on a pasteboard of its own'() {
    const own = objc.NSPasteboard.pasteboardWithUniqueName()
    useBoard(own)
    try {
      await C.writeText('héllo')
      eq([await C.readText(), await C.has('text/plain'), await C.has('image/png'), await C.has('text/html')], ['héllo', true, false, false])
      const png = (nativeImage as any).createFromBitmap(new Uint8Array(16).fill(255), { width: 2, height: 2 }).toPNG()
      await C.write([new Item({ 'text/plain': 'a', 'text/html': '<b>a</b>', 'image/png': new Blob([png]), 'x/y': Promise.resolve('z'), 'web a/b': 'w', 'electron application/osclipboard;format="com.example.raw"': 'r', 'electron application/bookmark': { title: 'T', url: 'https://example.com/' } })])
      const [item] = await C.read(), text = async (t: string) => (await item.getType(t)).text()
      eq([await text('text/plain'), await text('text/html'), await text('x/y'), await text('web a/b'), await text('electron application/osclipboard;format="com.example.raw"'), (await item.getType('image/png')).size, await item.getType('electron application/bookmark')], ['a', '<b>a</b>', 'z', 'w', 'r', png.length, { title: 'T', url: 'https://example.com/' }])
      eq([await C.has('image/png'), await C.has('x/y') && await C.has('web a/b') && !await C.has('web a/c'), await C.has('electron application/bookmark')], [true, true, true])
      await rejects(item.getType('no/no'), /NotFoundError/)
      await rejects(C.write([new Item({ 'text/plain': Promise.reject(new Error('late')) })]), /late/)
      eq(await C.readText(), 'a', 'after a failed write')
      await rejects(C.writeText(1), /must be a string/)
      await C.write([new Item({ 'text/uri-list': 'file:///etc/hosts\r\nfile:///bin/sh' })])
      const files = await C.read()
      eq([own.pasteboardItems().count(), files.length, await (await files[0].getType('text/uri-list')).text()], [2, 1, 'file:///etc/hosts\r\nfile:///bin/sh'])
      C.clear()
      eq([await C.readText(), (await C.read()).length], ['', 0])
    } finally { useBoard(undefined); own.releaseGlobally() }
  },
  async 'dialogs, built and not shown'() {
    const filters = [{ name: 'Text', extensions: ['txt', '.md'] }, { name: 'All', extensions: ['*'] }]
    const o = openPanel({ title: 'T', message: 'M', buttonLabel: 'Pick', filters, defaultPath: '/usr/bin', properties: ['openDirectory', 'multiSelections', 'showHiddenFiles'] }).panel
    eq([o.canChooseFiles(), o.canChooseDirectories(), o.allowsMultipleSelection(), o.showsHiddenFiles(), o.message(), o.prompt(), o.allowedContentTypes().count(), !!o.accessoryView()], [false, true, true, true, 'M', 'Pick', 2, true])
    eq(openPanel({}).panel.canChooseFiles(), true)
    const s = savePanel({ defaultPath: '/usr/bin/new.txt', nameFieldLabel: 'As:', showsTagField: false, filters: [filters[0]] }).panel
    eq([s.nameFieldStringValue(), s.nameFieldLabel(), s.showsTagField(), s.directoryURL().path()], ['new.txt', 'As:', false, '/usr/bin'])
    const { alert: a, cancel } = alert({ type: 'question', message: 'Sure?', detail: 'D', buttons: ['Yes', 'No', 'Later'], checkboxLabel: 'Again', checkboxChecked: true })
    const b = [...a.buttons()] as any[]
    eq([a.messageText(), a.informativeText(), cancel, b.map(x => x.title()), b.map(x => x.keyEquivalent()), a.suppressionButton().title(), a.suppressionButton().state()], ['Sure?', 'D', 1, ['Yes', 'No', 'Later'], ['\r', '\x1b', ''], 'Again', 1])
    eq([alert({ message: 'x' }).cancel, alert({ message: 'x', buttons: ['A', 'B'], defaultId: 0 }).cancel, alert({ message: 'x', buttons: ['A', 'B'], cancelId: 0 }).cancel], [0, 1, 0])
    fails(() => alert({ type: 'odd' as any }), /Invalid message box type/)
    fails(() => alert({ checkboxChecked: true }), /requires that checkboxLabel/)
    await rejects(D.showOpenDialog({ title: 1 }), /Title must be a string/)
    const gone = new AbortController(); gone.abort()
    eq(await D.showMessageBox({ message: 'x', buttons: ['A', 'Cancel'], signal: gone.signal }), { response: 1, checkboxChecked: false })
  },
  async 'shell refuses what is not there'() {
    eq(await shell.openPath('/no/such'), 'Failed to open path')
    await rejects(shell.openExternal('no scheme'), /Invalid URL/)
    for (const host of ['dominion.invalid', 'DOMINION.invalid.', 'u:p@dominion.invalid:8443', 'dominion%2Einvalid']) await rejects(shell.openExternal(`no-such-scheme-dominion://${host}/`), /inside the app/)
    await rejects((shell as any).trashItem('/no/such'), /Failed to move item to trash/)
  },
}))
