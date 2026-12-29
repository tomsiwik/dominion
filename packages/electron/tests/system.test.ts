import assert from 'node:assert/strict'
import { api, Core, start, tick } from './harness.ts'

const own = structuredClone

api(`dialog.showOpenDialog, dialog.showSaveDialog, dialog.showMessageBox`, 'dialogs wait for the ready event', async () => {
  const { dialog } = (await new Core().context(0)).electron
  for (const f of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) await assert.rejects(dialog[f]({}), /after app is ready/)
})

api(`shell.openExternal`, 'shell in a window asks the core', async () => {
  const { core, renderer } = await start(1)
  await renderer(0).electron.shell.openExternal('https://example.org')
  assert.deepEqual(core.sent('shell.openExternal'), [{ url: 'https://example.org' }])
  core.answers['shell.openExternal'] = () => { throw new Error('refused') }
  await assert.rejects(renderer(0).electron.shell.openExternal('x:'), { message: 'refused' })
})

api(`nativeTheme.shouldUseDarkColors, nativeTheme 'updated'`, 'theme changes', async () => {
  const { core, nativeTheme } = await start(), seen: boolean[] = []
  nativeTheme.on('updated', () => seen.push(nativeTheme.shouldUseDarkColors))
  assert.equal(nativeTheme.shouldUseDarkColors, false)
  core.event('theme', 0, { dark: true })
  core.event('theme', 0, { dark: true })
  core.event('theme', 0, { dark: false })
  assert.deepEqual(seen, [true, false])
})

api(`new Notification, Notification.isSupported, Notification.show, Notification.title, Notification.body, Notification 'show', Notification 'failed'`, 'notifications', async () => {
  const { core, Notification } = await start(), seen: string[] = []
  assert.equal(Notification.isSupported(), true)
  const n = new Notification({ title: 'A', body: 'B' })
  n.on('show', () => seen.push('show'))
  n.on('failed', (_e: unknown, error: string) => seen.push(error))
  n.show()
  await tick()
  n.title = 'C'
  core.answers['notification.show'] = () => { throw new Error('denied') }
  n.show()
  await tick()
  assert.deepEqual([n.title, n.body], ['C', 'B'])
  assert.deepEqual(core.sent('notification.show'), [{ title: 'A', body: 'B' }, { title: 'C', body: 'B' }])
  assert.deepEqual(seen, ['show', 'denied'])
})
