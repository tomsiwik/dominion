import assert from 'node:assert/strict'
import { api, start, tick } from './harness.ts'

/** Sends a post as the core would deliver it. user: the core saw a click just before. */
const post = async (core: any, from: number, d: object, user?: boolean) => { core.send(0, { k: 'post', from, d: { k: 'dom', ...d }, user }); await tick() }
const opened = (core: any) => core.sent('shell.openExternal').map((a: any) => a.url)

api(`WebContents 'will-navigate'`, 'links open in the browser only after a click, and only http(s)', async () => {
  const { core, windows: [w] } = await start(1)
  await post(core, 1, { t: 'navigate', url: 'https://a.example/x' })
  await post(core, 1, { t: 'navigate', url: 'https://a.example/x', user: true })
  for (const url of ['file:///etc/passwd', 'javascript:1', 'x-apple.systempreferences:', 'smb://h/x', 'no url', 7, null, {}]) await post(core, 1, { t: 'navigate', url }, true)
  assert.deepEqual(opened(core), [])
  await post(core, 1, { t: 'navigate', url: 'https://a.example/x' }, true)
  assert.deepEqual(opened(core), ['https://a.example/x'])
  const seen: any[] = []
  w.webContents.on('will-navigate', (e: any, url: string) => { seen.push(url, e.url); e.preventDefault() })
  await post(core, 1, { t: 'navigate', url: 'https://b.example/' }, true)
  assert.deepEqual(seen, ['https://b.example/', 'https://b.example/'])
  assert.equal(opened(core).length, 1)
})

api(`WebContents.setWindowOpenHandler`, 'the handler of the window that asked decides', async () => {
  const { core, windows: [a, b] } = await start(2), seen: any[] = []
  a.webContents.setWindowOpenHandler((d: any) => { seen.push(['a', d.url, d.frameName]); return { action: 'deny' } })
  b.webContents.setWindowOpenHandler((d: any) => { seen.push(['b', d.url]); return { action: 'allow' } })
  // A page cannot name another window.
  await post(core, 1, { t: 'open', url: 'https://x.example/', name: 'n', from: 2, id: 2, w: 2 }, true)
  await post(core, 2, { t: 'open', url: 'https://y.example/' }, true)
  assert.deepEqual(seen, [['a', 'https://x.example/', 'n'], ['b', 'https://y.example/']])
  assert.deepEqual(opened(core), [])
  a.webContents.setWindowOpenHandler(null)
  await post(core, 1, { t: 'open', url: 'https://x.example/' })
  assert.deepEqual(opened(core), [])
  await post(core, 1, { t: 'open', url: 'https://x.example/' }, true)
  assert.deepEqual(opened(core), ['https://x.example/'])
  await post(core, 9, { t: 'open', url: 'https://z.example/' }, true)
  assert.equal(opened(core).length, 1)
})

api(`Session.setPermissionRequestHandler, session.defaultSession, WebContents.session`, 'a page reads the clipboard after a click, or when the app allows it', async () => {
  const { core, session, windows: [w] } = await start(1)
  core.answers['clipboard.readText'] = () => 'secret'
  const ask = async (user?: boolean) => { core.posts.length = 0; await post(core, 1, { t: 'clipboard.readText', id: 5 }, user); return core.posts.map((p: any) => [p.to, p.d.t, p.d.id, p.d.ok, p.d.v ?? p.d.e.code]) }
  assert.deepEqual(await ask(), [[1, 'reply', 5, false, 'NotAllowedError']])
  assert.equal(core.sent('clipboard.readText').length, 0)
  assert.deepEqual(await ask(true), [[1, 'reply', 5, true, 'secret']])
  const seen: any[] = []
  let answer: unknown = false
  assert.equal(w.webContents.session, session.defaultSession)
  session.defaultSession.setPermissionRequestHandler((c: any, permission: string, done: any) => { seen.push(c.id, permission); done(answer) })
  assert.equal((await ask(true))[0][3], false)
  answer = 'yes'
  assert.equal((await ask(true))[0][3], false)
  answer = true
  assert.deepEqual(await ask(), [[1, 'reply', 5, true, 'secret']])
  assert.deepEqual(seen.slice(0, 2), [1, 'clipboard-read'])
  await post(core, 1, { t: 'clipboard.readText', id: { a: 1 } }, true)
  assert.throws(() => session.defaultSession.setPermissionRequestHandler(1), /null or function/)
})

api(`WebContents 'will-navigate', WebContents.setWindowOpenHandler`, "the app's own address is never opened in a browser", async () => {
  const { core, windows: [w] } = await start(1), asked: string[] = []
  const own = ['https://dominion.invalid/a', 'http://dominion.invalid/', 'https://DOMINION.INVALID/', 'https://dominion.invalid./', 'https://dominion.invalid:8443/', 'https://u:p@dominion.invalid/', 'https://dominion%2Einvalid/', 'https://dominion。invalid/']
  const both = async () => { for (const url of own) for (const t of ['navigate', 'open']) await post(core, 1, { t, url, name: '_blank' }, true) }
  await both()
  assert.deepEqual(opened(core), [])
  w.webContents.on('will-navigate', () => asked.push('navigate'))
  w.webContents.setWindowOpenHandler((d: any) => { asked.push(new URL(d.url).hostname.replace(/\.$/, '')); return { action: 'allow' } })
  await both()
  assert.deepEqual(asked, own.flatMap(() => ['navigate', 'dominion.invalid']))
  assert.deepEqual(opened(core), [])
  w.webContents.setWindowOpenHandler(null)
  await post(core, 1, { t: 'open', url: 'https://dominion.invalid.example/' }, true)
  assert.deepEqual(opened(core), ['https://dominion.invalid.example/'])
})
