import { callback, cfn, fileURL, js, objc, type NativeObject } from '@dominion/native'
import { info, run } from '../host.ts'
import { NativeImage, toImage } from './image.ts'
import type { Menu } from './menu.ts'
import { nsApp } from './native.ts'
import { main } from './stubs.ts'

// The parts of app that ask Cocoa. app.ts adds them to the app object.

/** "--name=value" and "--name". Names are lower case, as in Chromium. */
const switches = new Map<string, string>()
const words: string[] = []
for (const a of info.argv.slice(1)) {
  const m = /^--?([^=]+)(?:=(.*))?$/s.exec(a)
  if (m) switches.set(m[1].toLowerCase(), m[2] ?? '')
  else words.push(a)
}
const commandLine = main.fill({
  hasSwitch: (name: string): boolean => switches.has(name.toLowerCase()),
  getSwitchValue: (name: string): string => switches.get(name.toLowerCase()) ?? '',
  appendSwitch(name: string, value = ''): void { switches.set(name.toLowerCase(), String(value)) },
  removeSwitch(name: string): void { switches.delete(name.toLowerCase()) },
  appendArgument(value: string): void { words.push(value) },
}, 'CommandLine')

let badge = 0
let again: string[][] = []
/** The path of the .app this runs from, or undefined outside of one */
export const bundlePath = (exe = info.exePath): string | undefined => /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe)?.[1]

/** Runs a command once this process is gone. */
export function afterExit(command: string[]): void {
  const task = objc.NSTask.alloc().init()
  task.setExecutableURL(fileURL('/bin/sh'))
  task.setArguments(['-c', 'while /bin/kill -0 "$0" 2>/dev/null; do /bin/sleep 0.1; done; exec "$@"', String(objc.NSProcessInfo.processInfo().processIdentifier()), ...command])
  task.launch()
}
/** What else happens right before the process ends */
export const exits: (() => void)[] = []
/** Called by app.ts right before the process ends. */
export function atExit(): void {
  for (const f of exits) try { f() } catch (e) { console.error(e) }
  const all = again
  again = []
  // Whatever goes wrong here, the app still has to end.
  for (const c of all) try { afterExit(c) } catch (e) { console.error('relaunch failed:', e) }
}

export const nativeApp = {
  commandLine,
  focus(o: { steal?: boolean } = {}): void { nsApp().activateIgnoringOtherApps(!!o.steal) },
  hide(): void { nsApp().hide(null) },
  show(): void { nsApp().unhideWithoutActivation() },
  isHidden: (): boolean => nsApp().isHidden(),
  isActive: (): boolean => nsApp().isActive(),
  getLocaleCountryCode: (): string => objc.NSLocale.currentLocale().countryCode() ?? '',
  getSystemLocale: (): string => objc.NSLocale.currentLocale().localeIdentifier().replace('_', '-').replace(/@.*/, ''),
  getPreferredSystemLanguages: (): string[] => js(objc.NSLocale.preferredLanguages()),
  get badgeCount(): number { return badge },
  set badgeCount(n: number) { nativeApp.setBadgeCount(n) },
  getBadgeCount: (): number => badge,
  setBadgeCount(n = 0): boolean { badge = Math.max(0, Math.trunc(n)); dock.setBadge(badge ? String(badge) : ''); return true },
  relaunch(o: { args?: string[]; execPath?: string } = {}): void {
    const args = o.args ?? info.argv.slice(1), bundle = o.execPath ? undefined : bundlePath()
    again.push(bundle ? ['/usr/bin/open', '-n', bundle, '--args', ...args] : [o.execPath ?? info.exePath, ...args])
  },
  addRecentDocument(path: string): void { objc.NSDocumentController.sharedDocumentController().noteNewRecentDocumentURL(fileURL(path)) },
  clearRecentDocuments(): void { objc.NSDocumentController.sharedDocumentController().clearRecentDocuments(null) },
  getRecentDocuments: (): string[] => [...objc.NSDocumentController.sharedDocumentController().recentDocumentURLs() as Iterable<NativeObject>].map(u => u.path()),
  getApplicationNameForProtocol(url: string): string { return bundleFor(url)?.name ?? '' },
  async getApplicationInfoForProtocol(url: string) {
    const b = bundleFor(url)
    if (!b) throw new Error('Unable to retrieve installation path to app')
    return { name: b.name, path: b.path, icon: new NativeImage(objc.NSWorkspace.sharedWorkspace().iconForFile(b.path)) }
  },
  async getFileIcon(path: string, o: { size?: 'small' | 'normal' | 'large' } = {}): Promise<NativeImage> {
    const ns = objc.NSWorkspace.sharedWorkspace().iconForFile(path).copy(), side = o.size === 'small' ? 16 : 32
    ns.setSize({ width: side, height: side })
    return new NativeImage(ns)
  },
  isInApplicationsFolder(): boolean { const b = bundlePath(); return !!b && (b.startsWith('/Applications/') || b.startsWith(`${info.home}/Applications/`)) },
  setActivationPolicy(policy: 'regular' | 'accessory' | 'prohibited'): void {
    const n = ['regular', 'accessory', 'prohibited'].indexOf(policy)
    if (n < 0) throw new Error(`Invalid activation policy: must be one of 'regular', 'accessory', or 'prohibited'`)
    nsApp().setActivationPolicy(n)
  },
  isEmojiPanelSupported: (): boolean => true,
  showEmojiPanel(): void { nsApp().orderFrontCharacterPalette(null) },
  get runningUnderARM64Translation(): boolean { const n = new Int32Array(1); return !cfn('sysctlbyname', 'i*^v^v^vQ')('sysctl.proc_translated', n, new BigUint64Array([4n]), null, 0) && n[0] === 1 },
}
function bundleFor(url: string): { name: string; path: string } | undefined {
  const u = objc.NSURL.URLWithString(url), path = u && objc.NSWorkspace.sharedWorkspace().URLForApplicationToOpenURL(u)?.path()
  return path ? { path, name: objc.NSFileManager.defaultManager().displayNameAtPath(path).replace(/\.app$/, '') } : undefined
}

let dockMenu: Menu | null = null, asks = false
class Dock {
  #badge = ''
  setBadge(text: string): void { run('app.setBadge', { text: (this.#badge = text) }) }
  getBadge(): string { return this.#badge }
  bounce(type: 'critical' | 'informational' = 'informational'): number {
    if (type !== 'critical' && type !== 'informational') throw new TypeError('Invalid bounce type')
    return nsApp().isActive() ? -1 : nsApp().requestUserAttention(type === 'critical' ? 0 : 10)
  }
  cancelBounce(id: number): void { if (id >= 0) nsApp().cancelUserAttentionRequest(id) }
  downloadFinished(path: string): void { objc.NSDistributedNotificationCenter.defaultCenter().postNotificationName_object('com.apple.DownloadFileFinished', path) }
  hide(): void { nsApp().setActivationPolicy(1) }
  async show(): Promise<void> { nsApp().setActivationPolicy(0) }
  isVisible(): boolean { return nsApp().activationPolicy() === 0 }
  setIcon(image: NativeImage | string): void { nsApp().setApplicationIconImage(toImage(image).ns) }
  getMenu(): Menu | null { return dockMenu }
  setMenu(menu: Menu): void {
    dockMenu = menu
    if (asks) return
    asks = true
    // pkg/ui owns the app's delegate, so the method that Cocoa asks for the menu is added to its class.
    const app = nsApp(), d = app.delegate()
    const f = callback('@@:@', () => dockMenu?.native() ?? null)
    cfn('class_addMethod', 'B#:^?*')(cfn('object_getClass', '#@')(d), 'applicationDockMenu:', f, '@@:@')
    app.setDelegate(null)
    app.setDelegate(d)
  }
}
main.fill(Dock.prototype, 'Dock')
export const dock = new Dock()
