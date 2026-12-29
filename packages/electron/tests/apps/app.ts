import { app } from '../../src/main.ts'
import { checks, eq, fails } from './lib.ts'
import { nsApp } from '../../src/main/native.ts'

const A = app as any
app.whenReady().then(() => checks({
  'names, paths and switches'() {
    eq([A.name, A.getName()], ['Dominion Test', 'Dominion Test'])
    A.setName('Other'); eq(A.name, 'Other'); A.name = 'Dominion Test'
    A.setPath('userData', '/x'); eq(A.getPath('userData'), '/x')
    fails(() => A.setPath('userData', 'x'), /absolute/)
    fails(() => A.setPath('nope', '/x'), /Failed to set path/)
    A.setAppLogsPath('/logs'); eq(A.getPath('logs'), '/logs')
    const c = A.commandLine
    c.appendSwitch('Some-Thing', 'v'); c.appendArgument('word')
    eq([c.hasSwitch('some-thing'), c.getSwitchValue('some-thing'), c.getSwitchValue('none')], [true, 'v', ''])
    c.removeSwitch('some-thing'); eq(c.hasSwitch('some-thing'), false)
  },
  async 'the system'() {
    eq([/^[A-Z]{2}$|^$/.test(A.getLocaleCountryCode()), /^[a-z]{2,3}(-|$)/.test(A.getSystemLocale()), A.getPreferredSystemLanguages().length > 0], [true, true, true], A.getSystemLocale())
    eq([A.isHidden(), A.isActive(), A.isEmojiPanelSupported(), A.isInApplicationsFolder(), A.runningUnderARM64Translation], [false, false, true, false, false])
    eq(A.getApplicationNameForProtocol('https://example.com').length > 0, true)
    const i = await A.getApplicationInfoForProtocol('https://example.com')
    eq([/\.app$/.test(i.path), i.icon.isEmpty()], [true, false])
    eq(A.getApplicationNameForProtocol('no-such-scheme-dominion://x'), '')
    eq([(await A.getFileIcon('/bin/sh')).getSize(), (await A.getFileIcon('/bin/sh', { size: 'small' })).getSize()], [{ width: 32, height: 32 }, { width: 16, height: 16 }])
    eq(Array.isArray(A.getRecentDocuments()), true)
  },
  async 'badge and Dock'() {
    eq([A.setBadgeCount(3), A.getBadgeCount(), A.badgeCount, A.dock.getBadge()], [true, 3, 3, '3'])
    A.badgeCount = 0; eq(A.dock.getBadge(), '')
    A.setActivationPolicy('accessory'); eq([nsApp().activationPolicy(), A.dock.isVisible()], [1, false])
    fails(() => A.setActivationPolicy('x'), /Invalid activation policy/)
    fails(() => A.dock.bounce('x'), /Invalid bounce type/)
    eq(A.dock.getMenu(), null)
  },
  'relaunch'() { A.relaunch({ execPath: '/usr/bin/touch', args: [`${app.getAppPath()}/relaunched`] }) },
}, () => app.exit(0)))
