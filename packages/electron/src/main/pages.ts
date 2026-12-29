import { onMain, rt } from '../host.ts'
import { event } from '../event.ts'
import { main } from './stubs.ts'
import { windows } from './app.ts'
import type { WebContents } from './window.ts'

/**
 * What a page asks of main: links to other sites, window.open and reading the clipboard.
 * Any script in the page can send these, with any content. So the window is the one the core names, never one in the
 * message, and whether the user clicked is for the core to say.
 */
type FromPage = { k: 'dom'; t: string; url?: unknown; name?: unknown; features?: unknown; id?: unknown }

type PermissionHandler = (w: WebContents, permission: string, callback: (granted: boolean) => void, details: object) => void
let permission: PermissionHandler | null = null

/** One session, since there are no partitions. */
class Session extends main.klass('Session', 'session') {
  static defaultSession = new Session()
  setPermissionRequestHandler(f: PermissionHandler | null): void {
    if (f !== null && typeof f !== 'function') throw new TypeError('Must pass null or function')
    permission = f
  }
}
main.fill(Session.prototype, 'Session')
main.fill(Session, 'Session#', 'session')
export const session = Session

const denied = (message: string) => Object.assign(new Error(message), { code: 'NotAllowedError' })

/** Whether an address names the app's own files, whatever its scheme, port or user. No browser can open those. */
export const isOwn = (host: string): boolean => host.toLowerCase().replace(/\.+$/, '') === 'dominion.invalid'

/** Links to other sites go to the user's browser, and only after a click. */
function openLink(url: URL, user: boolean): void {
  if (isOwn(url.hostname)) return console.error(`Blocked a link to ${url.href} from a page: it is inside the app`)
  if (!/^https?:$/.test(url.protocol)) return console.error(`Blocked a link to ${url.protocol} from a page`)
  if (!user) return console.error(`Blocked a link to ${url.origin} that no click or key press caused`)
  rt.call('shell.openExternal', { url: url.href }).catch(e => console.error('Opening a link failed:', e))
}
function address(v: unknown): URL | undefined {
  return typeof v === 'string' && v.length < 65536 && URL.canParse(v) ? new URL(v) : undefined
}

function navigate(sender: WebContents, m: FromPage, user: boolean): void {
  const url = address(m.url)
  if (!url) return
  const e = event({ url: url.href, isSameDocument: false, isMainFrame: true, frame: null, initiator: null })
  sender.emit('will-navigate', e, url.href, false, true, 0, 0)
  if (!e.defaultPrevented) openLink(url, user)
}
function open(sender: WebContents, m: FromPage, user: boolean): void {
  const url = address(m.url)
  if (!url) return
  const text = (v: unknown) => typeof v === 'string' ? v : ''
  if (!sender.windowOpenHandler) return openLink(url, user)
  const answer = sender.windowOpenHandler({ url: url.href, frameName: text(m.name), features: text(m.features), disposition: 'foreground-tab', referrer: { url: '', policy: 'default' } })
  // TODO: a page of the app could open in a new BrowserWindow, once window.open can return something.
  if (answer?.action === 'allow') console.error(`A page cannot open ${url.origin} in a window of the app`)
}
async function readClipboard(sender: WebContents, user: boolean): Promise<string> {
  const handler = permission
  const granted = handler
    ? await new Promise<boolean>(ok => handler(sender, 'clipboard-read', v => ok(v === true), { isMainFrame: true, requestingUrl: '' }))
    : user
  if (!granted) throw denied(handler ? 'The app refused to let the page read the clipboard' : 'Reading the clipboard needs a click or a key press')
  if (sender.isDestroyed()) throw denied('The window is gone')
  return rt.call('clipboard.readText', {})
}

onMain('post', ((m: FromPage, from: number, user?: boolean) => {
  const sender = windows.get(from)?.webContents
  if (m?.k !== 'dom' || !sender) return
  const clicked = user === true
  switch (m.t) {
    case 'navigate': return navigate(sender, m, clicked)
    case 'open': return open(sender, m, clicked)
    case 'clipboard.readText': {
      const { id } = m
      if (typeof id !== 'number' && typeof id !== 'string') return
      const reply = (r: object) => { if (!sender.isDestroyed()) rt.post(from, { k: 'dom', t: 'reply', id, ...r }) }
      readClipboard(sender, clicked).then(v => reply({ ok: true, v }), e => reply({ ok: false, e: { code: e?.code ?? 'Error', message: String(e?.message ?? e) } }))
    }
  }
}) as any)
