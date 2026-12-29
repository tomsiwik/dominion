import { block, cfn, fileURL, objc, type NativeObject } from '@dominion/native'
import { exists } from './files.ts'
import { use } from './native.ts'
import { isOwn } from './pages.ts'
import { main } from './stubs.ts'

function open(url: NativeObject, activate = true): Promise<string> {
  const c = objc.NSWorkspaceOpenConfiguration.configuration()
  c.setActivates(activate)
  c.setPromptsUserIfNeeded(true)
  return new Promise(done => objc.NSWorkspace.sharedWorkspace().openURL_configuration_completionHandler(url, c, block('v@@', (_app, error) => done(error ? error.localizedDescription() : ''))))
}
export const shell = main.fill({
  async openExternal(address: string, o: Electron.OpenExternalOptions = {}): Promise<void> {
    if (typeof address !== 'string') throw new TypeError('url must be a string')
    const url = objc.NSURL.URLWithString(address)
    if (!url?.scheme()) throw new Error('Invalid URL')
    // Apps often pass every address from setWindowOpenHandler on to here.
    if (isOwn(String(url.host() ?? ''))) throw new Error('This address is inside the app, so no browser can open it')
    const error = await open(url, o.activate)
    if (error) throw new Error(`Failed to open: ${error}`)
  },
  /** An empty text, or what went wrong */
  async openPath(path: string): Promise<string> { return exists(path) ? open(fileURL(path)) : 'Failed to open path' },
  showItemInFolder(path: string): void { objc.NSWorkspace.sharedWorkspace().activateFileViewerSelectingURLs([fileURL(path)]) },
  async trashItem(path: string): Promise<void> {
    try { objc.NSFileManager.defaultManager().trashItemAtURL_resultingItemURL_error(fileURL(path), null) } catch (e: any) { throw new Error(`Failed to move item to trash: ${e.message}`) }
  },
  beep(): void { use('AppKit'); cfn('NSBeep', 'v')() },
}, 'shell')
