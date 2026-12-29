import { objc } from '@dominion/native'
import { app, nativeImage } from '../../src/main.ts'
import { checks, eq, fails } from './lib.ts'

const N = nativeImage as any
/** Two by two: red, green, blue, half transparent white. BGRA, premultiplied. */
const pixels = new Uint8Array([0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 128, 128, 128, 128])
const at = (i: any, n: number) => [...i.toBitmap().subarray(n * 4, n * 4 + 4)]

app.whenReady().then(() => checks({
  'bitmap to PNG and back keeps every pixel'() {
    const a = N.createFromBitmap(pixels, { width: 2, height: 2 })
    eq([...a.toBitmap()], [...pixels])
    const png = a.toPNG()
    eq([...png.subarray(1, 4)], [80, 78, 71])
    eq([...N.createFromBuffer(png).toBitmap()], [...pixels])
    eq([...N.createFromDataURL(a.toDataURL()).getBitmap()], [...pixels])
    eq([...a.toJPEG(90).subarray(0, 2)], [255, 216])
    fails(() => N.createFromBitmap(pixels, { width: 3, height: 2 }), /invalid buffer size/)
  },
  'crop and resize'() {
    const a = N.createFromBitmap(pixels, { width: 2, height: 2 })
    eq([at(a.crop({ x: 1, y: 0, width: 1, height: 1 }), 0), at(a.crop({ x: 0, y: 1, width: 1, height: 1 }), 0)], [[0, 255, 0, 255], [255, 0, 0, 255]])
    eq([a.resize({ width: 10 }).getSize(), a.resize({ height: 4 }).getSize(), a.crop({ x: 5, y: 5, width: 1, height: 1 }).isEmpty()], [{ width: 10, height: 10 }, { width: 4, height: 4 }, true])
    eq(a.getAspectRatio(), 1)
  },
  'files with @2x and Template names'() {
    const tmp = `${app.getPath('temp')}/dominion-image-${objc.NSProcessInfo.processInfo().processIdentifier()}`
    const save = (name: string, w: number) => objc.NSData.dataWithData(N.createFromBitmap(new Uint8Array(w * w * 4).fill(255), { width: w, height: w }).toPNG()).writeToFile_atomically(tmp + name, false)
    save('Template.png', 4); save('Template@2x.png', 8)
    const i = N.createFromPath(tmp + 'Template.png')
    eq([i.getSize(), i.getScaleFactors(), i.isTemplateImage(), i.toBitmap().length, i.toBitmap({ scaleFactor: 2 }).length], [{ width: 4, height: 4 }, [1, 2], true, 64, 256])
    i.setTemplateImage(false)
    eq(i.isMacTemplateImage, false)
    for (const n of ['Template.png', 'Template@2x.png']) objc.NSFileManager.defaultManager().removeItemAtPath_error(tmp + n)
  },
  'empty and named'() {
    eq([N.createEmpty().isEmpty(), N.createFromPath('/no/such').isEmpty(), N.createFromDataURL('x').isEmpty(), N.createEmpty().toPNG().length, N.createEmpty().getSize()], [true, true, true, 0, { width: 0, height: 0 }])
    eq(N.createFromNamedImage('NSCaution').isEmpty(), false)
    const e = N.createEmpty()
    e.addRepresentation({ scaleFactor: 1, buffer: N.createFromBitmap(pixels, { width: 2, height: 2 }).toPNG() })
    eq(e.getSize(), { width: 2, height: 2 })
  },
}))
