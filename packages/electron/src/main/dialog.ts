import { block, delegate, fileURL, objc, type NativeObject } from '@dominion/native'
import { app } from './app.ts'
import { exists } from './files.ts'
import { toImage } from './image.ts'
import { nsApp, nsWindow, use } from './native.ts'
import { main } from './stubs.ts'
import { BaseWindow, type BrowserWindow } from './window.ts'

type Parent = BrowserWindow | undefined
/** Every dialog takes an optional parent window first, which turns it into a sheet. */
function parse<T extends object>(a: unknown, b?: T): [Parent, Partial<T>] {
  if (!app.isReady()) throw new Error('dialog module can only be used after app is ready')
  const isWindow = a instanceof BaseWindow
  return [isWindow ? a as Parent : undefined, (a && !isWindow ? a : b ?? {}) as T]
}
function texts(o: any, names: Record<string, string>): void {
  for (const k in names) if (o[k] !== undefined && typeof o[k] !== 'string') throw new TypeError(`${names[k]} must be a string`)
}
const pathTexts = { title: 'Title', buttonLabel: 'Button label', defaultPath: 'Default path', message: 'Message' }
/** Objects a dialog needs until it closes: Cocoa does not keep them. */
const open = new Set<object>()

/** Limits the panel to a filter, and lets the user pick one if there are several. */
function filter(panel: NativeObject, filters: Electron.FileFilter[] = [], then = () => {}): object[] {
  use('UniformTypeIdentifiers')
  const apply = (f: Electron.FileFilter) => { panel.setAllowedContentTypes(f.extensions.includes('*') ? [] : f.extensions.map(e => objc.UTType.typeWithFilenameExtension(e.replace(/^\./, ''))).filter(Boolean)); then() }
  if (!filters.length) { then(); return [] }
  apply(filters[0])
  if (filters.length === 1) return []
  const list = objc.NSPopUpButton.alloc().initWithFrame_pullsDown({ x: 0, y: 6, width: 260, height: 26 }, false)
  list.addItemsWithTitles(filters.map(f => f.name))
  const target = delegate({ 'pick:': ['v@', () => apply(filters[list.indexOfSelectedItem()])] })
  list.setTarget(target)
  list.setAction('pick:')
  const box = objc.NSView.alloc().initWithFrame({ x: 0, y: 0, width: 260, height: 38 })
  box.addSubview(list)
  panel.setAccessoryView(box)
  return [target]
}
function common(panel: NativeObject, o: Electron.OpenDialogOptions | Electron.SaveDialogOptions): void {
  texts(o, pathTexts)
  if (o.title) panel.setTitle(o.title)
  if (o.message) panel.setMessage(o.message)
  if (o.buttonLabel) panel.setPrompt(o.buttonLabel)
  const p = (o.properties ?? []) as string[]
  if (!Array.isArray(p)) throw new TypeError('Properties must be an array')
  panel.setShowsHiddenFiles(p.includes('showHiddenFiles'))
  panel.setCanCreateDirectories(p.includes('createDirectory') || panel.isKindOfClass(objc.NSOpenPanel) === false)
  panel.setTreatsFilePackagesAsDirectories(p.includes('treatPackageAsDirectory'))
}
const isDirectory = (path: string): boolean => { const u = fileURL(path); return exists(path) && u.hasDirectoryPath() }

export function openPanel(o: Electron.OpenDialogOptions): { panel: NativeObject; keep: object[] } {
  const panel = objc.NSOpenPanel.openPanel(), p = o.properties ?? ['openFile']
  common(panel, o)
  panel.setAllowsMultipleSelection(p.includes('multiSelections'))
  panel.setResolvesAliases(!p.includes('noResolveAliases'))
  if (o.defaultPath) panel.setDirectoryURL(isDirectory(o.defaultPath) ? fileURL(o.defaultPath) : fileURL(o.defaultPath).URLByDeletingLastPathComponent())
  // Setting content types resets what can be chosen, so this comes after, each time.
  const directories = p.includes('openDirectory')
  return { panel, keep: filter(panel, o.filters, () => {
    panel.setCanChooseDirectories(directories)
    panel.setCanChooseFiles(p.includes('openFile') || !directories)
  }) }
}
export function savePanel(o: Electron.SaveDialogOptions): { panel: NativeObject; keep: object[] } {
  const panel = objc.NSSavePanel.savePanel()
  common(panel, o)
  if (o.nameFieldLabel) panel.setNameFieldLabel(o.nameFieldLabel)
  if (o.showsTagField !== undefined) panel.setShowsTagField(o.showsTagField)
  const keep = filter(panel, o.filters)
  if (o.defaultPath) {
    const path = o.defaultPath, folder = isDirectory(path)
    if (path.startsWith('/')) panel.setDirectoryURL(folder ? fileURL(path) : fileURL(path).URLByDeletingLastPathComponent())
    if (!folder) panel.setNameFieldStringValue(path.split('/').at(-1))
  }
  return { panel, keep }
}
/** Shows a panel and gives true if the user confirmed. */
function show(panel: NativeObject, keep: object[], parent: Parent): Promise<boolean> {
  return new Promise(done => {
    for (const k of [panel, ...keep]) open.add(k)
    const end = block('vq', r => { for (const k of [panel, ...keep]) open.delete(k); done(r === 1) })
    const w = parent && nsWindow(parent.id)
    if (w) panel.beginSheetModalForWindow_completionHandler(w, end)
    else { nsApp().activateIgnoringOtherApps(true); panel.beginWithCompletionHandler(end) }
  })
}
const paths = (panel: NativeObject): string[] => [...panel.URLs() as Iterable<NativeObject>].map(u => u.path())

const styles: Record<string, number> = { none: 1, info: 1, question: 1, warning: 0, error: 2 }
/** An alert and the numbers of the buttons for Enter and Escape */
export function alert(o: Partial<Electron.MessageBoxOptions>): { alert: NativeObject; cancel: number } {
  const { type = 'none', title, message = '', detail, buttons = [], defaultId = -1, checkboxLabel, checkboxChecked = false, icon, textWidth } = o
  if (!Object.hasOwn(styles, type)) throw new TypeError('Invalid message box type')
  if (!Array.isArray(buttons)) throw new TypeError('Buttons must be an array')
  texts({ title, message, detail, checkboxLabel }, { title: 'Title', message: 'Message', detail: 'Detail', checkboxLabel: 'checkboxLabel' })
  if (checkboxChecked && !checkboxLabel) throw new Error('checkboxChecked requires that checkboxLabel also be passed')
  const all = buttons.length ? buttons : ['OK'], no = all.findIndex(b => /^(cancel|no)$/i.test(b))
  const cancel = o.cancelId ?? (no >= 0 ? no : defaultId === 0 && all.length > 1 ? 1 : 0)
  const a = objc.NSAlert.alloc().init()
  a.setAlertStyle(styles[type])
  a.setMessageText(message)
  if (detail) a.setInformativeText(detail)
  if (title) a.window().setTitle(title)
  if (icon) a.setIcon(toImage(icon).ns)
  all.forEach((text, i) => {
    const b = a.addButtonWithTitle(text)
    b.setTag(i) // what the alert returns
    b.setKeyEquivalent(i === defaultId || (defaultId < 0 && i === 0) ? '\r' : i === cancel ? '\x1b' : '')
  })
  if (checkboxLabel) {
    a.setShowsSuppressionButton(true)
    a.suppressionButton().setTitle(checkboxLabel)
    a.suppressionButton().setState(checkboxChecked ? 1 : 0)
  }
  if (textWidth) a.setAccessoryView(objc.NSView.alloc().initWithFrame({ x: 0, y: 0, width: textWidth, height: 0 }))
  return { alert: a, cancel }
}
const checked = (a: NativeObject) => !!a.suppressionButton()?.state()
const answer = (a: NativeObject, r: number, cancel: number) => ({ response: r < 0 ? cancel : r, checkboxChecked: checked(a) })

export const dialog = main.fill({
  async showOpenDialog(a?: unknown, b?: Electron.OpenDialogOptions) {
    const [parent, o] = parse(a, b), { panel, keep } = openPanel(o)
    const ok = await show(panel, keep, parent)
    return { canceled: !ok, filePaths: ok ? paths(panel) : [] }
  },
  showOpenDialogSync(a?: unknown, b?: Electron.OpenDialogOptions): string[] | undefined {
    const { panel } = openPanel(parse(a, b)[1])
    return panel.runModal() === 1 ? paths(panel) : undefined
  },
  async showSaveDialog(a?: unknown, b?: Electron.SaveDialogOptions) {
    const [parent, o] = parse(a, b), { panel, keep } = savePanel(o)
    const ok = await show(panel, keep, parent)
    return { canceled: !ok, filePath: ok ? panel.URL().path() : '' }
  },
  showSaveDialogSync(a?: unknown, b?: Electron.SaveDialogOptions): string | undefined {
    const { panel } = savePanel(parse(a, b)[1])
    return panel.runModal() === 1 ? panel.URL().path() : undefined
  },
  async showMessageBox(a?: unknown, b?: Electron.MessageBoxOptions) {
    const [parent, o] = parse(a, b), { alert: box, cancel } = alert(o)
    if (o.signal?.aborted) return { response: cancel, checkboxChecked: o.checkboxChecked ?? false }
    const w = parent && nsWindow(parent.id)
    return new Promise(done => {
      const stop = () => w ? w.endSheet_returnCode(box.window(), cancel) : nsApp().abortModal()
      o.signal?.addEventListener('abort', stop, { once: true })
      const end = (r: number) => { o.signal?.removeEventListener('abort', stop); open.delete(box); done(answer(box, r, cancel)) }
      open.add(box)
      if (w) box.beginSheetModalForWindow_completionHandler(w, block('vq', end))
      // Cocoa has no alert that is neither a sheet nor modal. The promise comes first, then the alert.
      else setTimeout(() => { nsApp().activateIgnoringOtherApps(true); end(box.runModal()) }, 0)
    })
  },
  showMessageBoxSync(a?: unknown, b?: Electron.MessageBoxOptions): number {
    const { alert: box, cancel } = alert(parse(a, b)[1])
    nsApp().activateIgnoringOtherApps(true)
    return answer(box, box.runModal(), cancel).response
  },
  showErrorBox(title: string, content: string): void {
    const { alert: box } = alert({ type: 'error', message: title, detail: content })
    nsApp().activateIgnoringOtherApps(true)
    box.runModal()
  },
}, 'dialog')
