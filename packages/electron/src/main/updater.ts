import { available, block, cfn, errno, fileURL, inBackground, objc, type NativeObject } from '@dominion/native'
import { event } from '../event.ts'
import { info } from '../host.ts'
import EventEmitter from '../node/events.ts'
import { app, windows } from './app.ts'
import { bundlePath, exits } from './app-native.ts'
import { download } from './download.ts'
import { nsApp } from './native.ts'
import { Signer, type Identity } from './signature.ts'
import { main } from './stubs.ts'

// How an update stays safe:
// - Everything happens in the app's cache folder, until one renamex_np() exchanges the two bundles. There is no moment without an app.
// - The signature is checked after the download, right before the exchange, and once more where the app then is.
// - The old app stays in the cache folder until the new one has run for 10 seconds or quit normally. If it ends before, a helper
//   exchanges them back, opens the old one, and that version is not tried again.

/** folder/state.json. `at` is the folder of the update, and of the old app after the exchange. */
interface State { version: string; at?: string; app?: string; failed?: boolean; notes?: string; name?: string; date?: string; url?: string }
interface Entry { version?: string; url: string; name?: string; notes?: string; pub_date?: string; size?: number; sha256?: string }
const SECONDS = 10
const files = (): NativeObject => objc.NSFileManager.defaultManager()
const access = cfn('access', 'i*i'), rename = cfn('renamex_np', 'i**I')
const fail = (message: string, code = 'ERR_UPDATE') => Object.assign(new Error(message), { code })
/** Not a link */
const attributes = (path: string): NativeObject | undefined => { try { return files().attributesOfItemAtPath_error(path) } catch { return } }
const isFolder = (path: string): boolean => attributes(path)?.objectForKey('NSFileType') === 'NSFileTypeDirectory'
const parent = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'

/** Versions as in semver. 1.10 is newer than 1.9, and 1.0.0 newer than 1.0.0-beta. */
export function newer(a: string, b: string): boolean {
  const split = (v: string) => { const [n, ...pre] = v.replace(/^v/, '').replace(/\+.*/, '').split('-'); return [n.split('.'), pre.length ? pre.join('-').split('.') : []] }
  const order = (x: string, y: string) => /^\d+$/.test(x) && /^\d+$/.test(y) ? Number(x) - Number(y) : /^\d+$/.test(x) ? -1 : /^\d+$/.test(y) ? 1 : x < y ? -1 : x > y ? 1 : 0
  const [[an, ap], [bn, bp]] = [split(a), split(b)]
  for (let i = 0; i < Math.max(an.length, bn.length); i++) { const d = order(an[i] ?? '0', bn[i] ?? '0'); if (d) return d > 0 }
  if (!ap.length || !bp.length) return !ap.length && bp.length > 0
  for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
    if (ap[i] === undefined || bp[i] === undefined) return bp[i] === undefined
    const d = order(ap[i], bp[i])
    if (d) return d > 0
  }
  return false
}

/** Runs in osascript, which every Mac has: waits until this app is gone, opens the installed one, and watches it if it is new. */
const helper = `
ObjC.import('AppKit')
ObjC.bindFunction('kill', ['int', ['int', 'int']])
ObjC.bindFunction('renamex_np', ['int', ['char *', 'char *', 'unsigned int']])
function run([pid, app, watch, folder, at, old, version, activate, args]) {
  const alive = p => $.kill(p, 0) === 0, files = $.NSFileManager.defaultManager
  const open = path => {
    const o = $.NSMutableDictionary.alloc.init
    o.setObjectForKey($(JSON.parse(args)), 'NSWorkspaceLaunchConfigurationArguments')
    const a = $.NSWorkspace.sharedWorkspace.launchApplicationAtURLOptionsConfigurationError($.NSURL.fileURLWithPath(path), 0x80000 | (activate === '1' ? 0 : 0x200), o, null)
    return a.isNil() ? 0 : a.processIdentifier
  }
  while (alive(+pid)) delay(0.1)
  const now = open(app)
  if (watch !== '1') return
  let ok = false
  for (let i = 0; now > 0 && i < ${SECONDS * 5}; i++) {
    delay(0.2)
    ok = files.fileExistsAtPath(at + '/started')
    if (ok || !alive(now)) break
    ok = i === ${SECONDS * 5 - 1}
  }
  const state = folder + '/state.json'
  if (ok) { files.removeItemAtPathError(state, null); files.removeItemAtPathError(at, null); return }
  const back = $.renamex_np(old, app, 2) === 0
  $(JSON.stringify({ version, failed: true })).writeToFileAtomicallyEncodingError(state, true, 4, null)
  open(back ? app : old)
  if (back) files.removeItemAtPathError(at, null)
}`

export class Updater extends EventEmitter {
  #signer: Signer
  #folder?: string
  #feed?: { url: string; headers: Record<string, string>; json: boolean }
  #busy = false
  #installing = false
  constructor(signer = new Signer(), folder?: string) {
    super()
    this.#signer = signer
    this.#folder = folder
  }
  /** Only https, for the feed, the update, and wherever they redirect to */
  protected allowed(url: string): boolean { return /^https:\/\//i.test(url) }

  #where(me: Identity): string { return this.#folder ??= `${info.home}/Library/Caches/${me.id}/updates` }
  #state(folder: string): State | undefined {
    const text = objc.NSData.dataWithContentsOfFile(`${folder}/state.json`)
    if (!text) return
    try {
      const s = JSON.parse(objc.NSString.alloc().initWithData_encoding(text, 4) ?? '')
      // These names become paths.
      return typeof s.version === 'string' && [s.at, s.app].every(n => n === undefined || (typeof n === 'string' && /^[^/]+$/.test(n) && !/^\.\.?$/.test(n))) ? s : undefined
    } catch { return }
  }
  #save(folder: string, s: State): void { objc.NSData.dataWithData(new TextEncoder().encode(JSON.stringify(s))).writeToFile_options_error(`${folder}/state.json`, 1) }
  #remove(path: string): void { try { files().removeItemAtPath_error(path) } catch {} }

  /** The app's own bundle. Throws if it cannot be exchanged. */
  #bundle(folder: string): string {
    const app = bundlePath()
    if (!app) throw fail('Only an app bundle can update itself')
    if (!isFolder(app)) throw fail(`${app} is a link. Open the app itself to update it`)
    if (access(app, 2) || access(parent(app), 2)) throw fail(`No permission to change ${app}. Move the app to the Applications folder`, 'ERR_UPDATE_NOT_WRITABLE')
    files().createDirectoryAtPath_withIntermediateDirectories_attributes_error(folder, true, null)
    if (!isFolder(folder)) throw fail(`${folder} is not a folder`)
    const disk = (p: string) => attributes(p)?.objectForKey('NSFileSystemNumber')
    if (disk(app) !== disk(folder)) throw fail(`The app is on another disk than ${folder}, so it cannot be replaced in one step`, 'ERR_UPDATE_OTHER_DISK')
    return app
  }

  setFeedURL(o: Electron.FeedURLOptions | string, headers?: Record<string, string>): void {
    const { url, headers: h = headers ?? {}, serverType = 'default' } = typeof o === 'string' ? { url: o } as Electron.FeedURLOptions : o ?? {}
    if (typeof url !== 'string') throw new TypeError("Expected options object to contain a 'url' string property in setFeedUrl call")
    if (serverType !== 'default' && serverType !== 'json') throw new TypeError("Expected serverType to be 'default' or 'json'")
    if (!URL.canParse(url) || !this.allowed(url)) throw new TypeError("Expected 'url' to be a valid https URL")
    this.#feed = { url, headers: { ...h }, json: serverType === 'json' }
  }
  getFeedURL(): string { return this.#feed?.url ?? '' }

  checkForUpdates(): void {
    if (this.#busy) return
    this.#busy = true
    this.#check().catch(e => { this.#busy = false; this.emit('error', e, e.message) }).finally(() => { this.#busy = false })
  }
  async #check(): Promise<void> {
    if (!this.#feed) throw fail('Call setFeedURL before checkForUpdates')
    this.emit('checking-for-update')
    const me = this.#signer.running(), folder = this.#where(me)
    this.#bundle(folder)
    let state = this.#state(folder)
    // The version before is still needed until this one counts as started.
    while (state?.at && state.version === me.version) { await new Promise(r => setTimeout(r, 1000)); state = this.#state(folder) }
    const entry = await this.#ask(me, folder)
    if (!entry || (entry.version !== undefined && !newer(entry.version, me.version))) { this.emit('update-not-available'); return }
    if (state?.failed && entry.version === state.version) throw fail(`Version ${state.version} did not start and was taken back`, 'ERR_UPDATE_FAILED_BEFORE')
    this.emit('update-available')
    if (!(state?.at && entry.version === state.version && await this.#still(folder, state, me))) state = await this.#fetch(entry, me, folder, state)
    this.emit('update-downloaded', event(), state.notes ?? '', state.name ?? '', new Date(state.date ?? 0), state.url ?? '')
  }
  async #still(folder: string, s: State, me: Identity): Promise<boolean> {
    try { return (await this.#signer.verifyInBackground(`${folder}/${s.at}/${s.app}`, me)).version === s.version } catch { return false }
  }
  /** What the feed offers. A default server answers 204 or one entry, a static file lists all releases. */
  async #ask(me: Identity, folder: string): Promise<Entry | undefined> {
    const { url, headers, json } = this.#feed!, file = `${folder}/feed-${unique()}.json`
    try {
      const status = await download({ url, headers: { Accept: 'application/json', ...headers }, file, max: 1 << 20, allowed: u => this.allowed(u) })
      if (status === 204 && !json) return
      if (status !== 200) throw fail(`The update feed answered ${status}`)
      let d: any
      try { d = JSON.parse(objc.NSString.stringWithContentsOfFile_encoding_error(file, 4)) } catch { throw fail('The update feed is not JSON') }
      let e = d
      if (json) {
        if (typeof d?.currentRelease !== 'string') throw fail('The update feed has no currentRelease')
        if (!newer(d.currentRelease, me.version)) return
        e = d.releases?.find?.((r: any) => r?.version === d.currentRelease)?.updateTo
        if (e) e = { ...e, version: d.currentRelease }
      }
      if (typeof e?.url !== 'string' || (e.version !== undefined && typeof e.version !== 'string')) throw fail('The update feed has no url for the update')
      if (e.sha256 !== undefined && typeof e.sha256 !== 'string' || e.size !== undefined && !Number.isSafeInteger(e.size)) throw fail('The update feed has a wrong sha256 or size')
      return e
    } finally { this.#remove(file) }
  }
  /** Downloads, unpacks and checks. Only then does state.json name it, so nothing half done is ever installed. */
  async #fetch(e: Entry, me: Identity, folder: string, before?: State): Promise<State> {
    const at = `new-${unique()}`, dir = `${folder}/${at}`
    files().createDirectoryAtPath_withIntermediateDirectories_attributes_error(dir, false, null)
    try {
      const zip = `${dir}/update.zip`, host = (u: string) => new URL(u).host
      const status = await download({ url: e.url, headers: host(e.url) === host(this.#feed!.url) ? this.#feed!.headers : {}, file: zip, max: 4 * 2 ** 30, size: e.size, sha256: e.sha256, allowed: u => this.allowed(u) })
      if (status !== 200) throw fail(`The update answered ${status}`, 'ERR_UPDATE_DOWNLOAD')
      await unpack(zip, dir)
      this.#remove(zip)
      const apps = [...files().contentsOfDirectoryAtPath_error(dir) as Iterable<string>].map(String).filter(n => n.endsWith('.app') && isFolder(`${dir}/${n}`))
      if (apps.length !== 1) throw fail(`The update holds ${apps.length} apps, not 1`)
      const it = await this.#signer.verifyInBackground(`${dir}/${apps[0]}`, me)
      if (!newer(it.version, me.version)) throw fail(`The update is version ${it.version}, which is not newer than ${me.version}`, 'ERR_UPDATE_OLDER')
      if (e.version !== undefined && it.version !== e.version) throw fail(`The update is version ${it.version}, not ${e.version}`)
      await inBackground('sync', 'v')
      const state = { version: it.version, at, app: apps[0], notes: e.notes, name: e.name, date: e.pub_date, url: e.url }
      this.#save(folder, state)
      if (before?.at) this.#remove(`${folder}/${before.at}`)
      return state
    } catch (x) { this.#remove(dir); throw x }
  }

  quitAndInstall(): void {
    let state: State | undefined
    try { const me = this.#signer.running(); state = this.#state(this.#where(me)); if (state?.version === me.version) state = undefined } catch {}
    if (!state?.at) { const e = fail("No update available, can't quit and install"); this.emit('error', e, e.message); return }
    this.emit('before-quit-for-update')
    // Windows first, then before-quit, as Electron does. A window that stays open keeps the app running.
    const quit = () => { if (!windows.size) { this.#installing = true; try { app.quit() } finally { this.#installing = false } } }
    if (!windows.size) return quit()
    for (const w of [...windows.values()]) { w.once('closed', () => Promise.resolve().then(quit)); w.close() }
  }
  /** Runs right before the process ends. The app opens again whatever happens here. */
  atExit(): void {
    if (!this.#installing) return
    try { this.#install() } catch (e) {
      console.error('The update was not installed:', e)
      const bundle = bundlePath()
      if (bundle) this.#help(bundle)
    }
  }
  /** Exchanges the app for the update, and starts the helper. Throws with the old app in place. */
  #install(): void {
    const me = this.#signer.running(), folder = this.#where(me), s = this.#state(folder)
    if (!s?.at || !s.app) throw fail('There is no update')
    const update = `${folder}/${s.at}/${s.app}`
    try {
      const bundle = this.#bundle(folder), pid = objc.NSProcessInfo.processInfo().processIdentifier()
      const others = [...objc.NSRunningApplication.runningApplicationsWithBundleIdentifier(me.id) as Iterable<NativeObject>].filter(a => a.processIdentifier() !== pid && a.bundleURL()?.path() === fileURL(bundle).path())
      if (others.length) throw fail('The app is open a second time', 'ERR_UPDATE_BUSY')
      if (!isFolder(update) || !newer(this.#signer.verify(update, me).version, me.version)) throw fail('The update is not newer than the app')
      if (rename(update, bundle, 2)) throw fail(`The app could not be replaced (error ${errno()})`)
      try { this.#signer.verify(bundle, me); this.#help(bundle, { folder, at: `${folder}/${s.at}`, old: update, version: s.version }) } catch (e) { rename(update, bundle, 2); throw e }
    } catch (e: any) {
      // Fetched again at the next check, except when only the moment was wrong.
      if (e.code !== 'ERR_UPDATE_BUSY') { this.#remove(`${folder}/state.json`); this.#remove(`${folder}/${s.at}`) }
      throw e
    }
  }
  #help(bundle: string, w?: { folder: string; at: string; old: string; version: string }): void {
    const task = objc.NSTask.alloc().init(), none = objc.NSFileHandle.fileHandleWithNullDevice()
    task.setExecutableURL(fileURL('/usr/bin/osascript'))
    for (const f of ['setStandardInput', 'setStandardOutput', 'setStandardError']) task[f](none)
    task.setCurrentDirectoryURL(fileURL('/'))
    task.setArguments(['-l', 'JavaScript', '-e', helper, String(objc.NSProcessInfo.processInfo().processIdentifier()), bundle, w ? '1' : '0', w?.folder ?? '', w?.at ?? '', w?.old ?? '', w?.version ?? '', nsApp().isActive() ? '1' : '0', JSON.stringify(info.argv.slice(1))])
    task.launch()
  }

  /** At the start of the app: installs a waiting update, or tells the helper that this new version runs. */
  start(): void {
    if (!available || !bundlePath()) return
    let folder = this.#folder ?? `${info.home}/Library/Caches/${objc.NSBundle.mainBundle().bundleIdentifier()}/updates`
    const s = this.#state(folder)
    if (!s?.at) return
    try {
      const me = this.#signer.running()
      if (s.version === me.version) {
        const at = `${folder}/${s.at}`
        app.once('quit', (_e: unknown, code: number) => { if (code === 0) files().createFileAtPath_contents_attributes(`${at}/started`, null, null) })
        // The helper does this, unless something ended it.
        setTimeout(() => { if (this.#state(folder)?.at === s.at) { this.#remove(`${folder}/state.json`); this.#remove(at) } }, (SECONDS + 10) * 1000)
      } else if (newer(s.version, me.version)) { this.#install(); app.exit(0) }
      else { this.#remove(`${folder}/state.json`); this.#remove(`${folder}/${s.at}`) }
    } catch (e) { console.error('The update was not installed:', e) }
  }
}
let last = 0
const unique = (): string => `${objc.NSProcessInfo.processInfo().processIdentifier()}-${Date.now()}-${++last}`

/** bsdtar reads zip, and refuses paths with .. and through links. */
function unpack(zip: string, dir: string): Promise<void> {
  return new Promise((done, failed) => {
    const task = objc.NSTask.alloc().init()
    task.setExecutableURL(fileURL('/usr/bin/tar'))
    task.setArguments(['-xf', zip, '-C', dir])
    const none = objc.NSFileHandle.fileHandleWithNullDevice()
    task.setStandardOutput(none); task.setStandardError(none)
    task.setTerminationHandler(block('v@', t => { t.terminationStatus() ? failed(fail('The update could not be unpacked. The file is damaged or the disk is full', 'ERR_UPDATE_UNPACK')) : done() }))
    task.launch()
  })
}

const updater = new Updater()
/** Nothing calls this while autoUpdater is off. Loading this file does no work. */
export function enable(): void {
  exits.push(() => updater.atExit())
  updater.start()
}
export const autoUpdater = main.fill(updater, 'autoUpdater')
