import { app, Menu, nativeImage, Tray } from '../../src/main.ts'
import { checks, eq, fails, wait } from './lib.ts'

app.whenReady().then(() => checks({
  async 'an item in the menu bar'() {
    const T = Tray as any, image = nativeImage.createFromNamedImage('NSActionTemplate')
    const t = new T(image)
    t.setTitle('hi'); t.setToolTip('tip')
    eq([t.getTitle(), t.isDestroyed(), t.getGUID()], ['hi', false, null])
    await wait(100)
    const b = t.getBounds()
    eq([b.width > 10, b.height > 10], [true, true], JSON.stringify(b))
    const got: string[] = []
    t.on('click', (e: any, bounds: any, at: any) => got.push(`click ${typeof e.altKey} ${bounds.width > 0} ${typeof at.x}`))
    const button = t.native().button()
    eq([button.title(), button.toolTip(), !!button.image()], ['hi', 'tip', true])
    button.performClick(null)
    eq(got, ['click boolean true number'])
    t.setPressedImage(image); t.setImage(image); t.setIgnoreDoubleClickEvents(true); t.setContextMenu(Menu.buildFromTemplate([{ label: 'x' }]))
    eq(t.getIgnoreDoubleClickEvents(), true)
    t.closeContextMenu(); t.destroy(); t.destroy()
    eq(t.isDestroyed(), true)
    fails(() => t.setTitle('x'), /destroyed/)
    fails(() => new T('/no/such.png'), /Failed to load image/)
    fails(() => new T(image, 'x'), /Invalid GUID/)
  },
}))
