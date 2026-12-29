/** The main script of the app that run.ts opens: what src/index.ts does over the Blood bridge. No window, and nothing outside of this process changes. */
import * as native from '../src/index.ts'
import { checks, eq, fails, soon } from '../../electron/tests/apps/lib.ts'

const { objc, cfn } = native
const buffer = (...n: number[]) => new Int32Array(n)

checks({
  'the main process has native code'() {
    eq(native.available, true)
    eq(native.isNative(objc.NSObject.alloc().init()), true)
    eq([native.isNative({}), native.isNative(1), native.isNative(null)], [false, false, false])
  },
  'classes and messages'() {
    eq(objc.NSNumber.numberWithInt(41), 41) // numbers and strings arrive as JavaScript's own
    const list = objc.NSMutableArray.arrayWithArray(['a', 'c'])
    list.insertObject_atIndex('b', 1)
    eq(list.componentsJoinedByString('-'), 'a-b-c')
    eq(native.send(list, 'containsObject:', 'b'), true)
    eq(`${objc.NSArray.arrayWithObject('x').count()}`, '1')
    eq([native.has('NSString'), native.has('NoSuchClass')], [true, false])
    fails(() => objc.NoSuchClass, /ERR_NATIVE_NO_CLASS/)
  },
  'an object passes through a promise, and prints its description'() {
    const url = objc.NSURL.URLWithString('https://example.com/a')
    eq(String(url), 'https://example.com/a')
    return Promise.resolve(url).then(same => eq(same.path(), '/a'))
  },
  'C functions, constants and frameworks'() {
    eq(Number(cfn('strlen', 'Q*')('héllo')), 6)
    eq(cfn('getpid', 'i')(), objc.NSProcessInfo.processInfo().processIdentifier())
    native.framework('Foundation')
    eq(String(native.constant('NSLocalizedDescriptionKey')), 'NSLocalizedDescription')
    fails(() => native.constant('NoSuchConstant'), /no constant NoSuchConstant/)
    cfn('close', 'ii')(-1)
    eq(native.errno(), 9) // EBADF
  },
  async 'a C function on another thread'() {
    let ticks = 0
    const timer = setInterval(() => ticks++, 5)
    const [result] = await native.inBackground('usleep', 'iI', 100_000)
    clearInterval(timer)
    eq(result, 0)
    eq(ticks > 3, true, 'timers ran meanwhile')
  },
  'memory'() {
    const b = buffer(1, 2, 3)
    eq(native.read(b, 'i', 4), 2)
    native.write(b, 'i', 9, 8)
    eq([...b], [1, 2, 9])
    const data = objc.NSData.dataWithData(new Uint8Array([5, 6, 7]))
    eq([...new Uint8Array(native.bytes(data.bytes(), 3))], [5, 6, 7])
    const p = data.bytes()
    eq(native.address(native.pointer(native.address(p))!) === native.address(p), true)
    eq(native.pointer(0), null)
  },
  'a function pointer that C calls'() {
    const b = buffer(5, 1, 4, 2, 3)
    const compare = native.callback('i^v^v', (x, y) => native.read(x, 'i') - native.read(y, 'i'))
    cfn('qsort', 'v^vQQ^v')(b, 5, 4, compare)
    native.free(compare)
    eq([...b], [1, 2, 3, 4, 5])
  },
  'blocks'() {
    const seen: unknown[] = []
    objc.NSArray.arrayWithArray(['a', 'b', 'c']).enumerateObjectsUsingBlock(native.syncBlock('v@Q^B', (o, i) => { seen.push([String(o), Number(i)]) }))
    eq(seen, [['a', 0], ['b', 1], ['c', 2]])
    eq(native.callBlock(native.block('ii', n => n * 2), 21), 42)
  },
  'a class of our own'() {
    const Counter = native.define('DominionNativeTestCounter', objc.NSObject, [], {
      'plus:': ['ii', function (n: number) { return n + this.hash() * 0 + 1 }],
      description() { return 'a counter' },
    })
    const c = Counter.alloc().init()
    eq(c.plus(4), 5)
    eq(String(c), 'a counter')
    eq(c.isKindOfClass(objc.NSObject), true)
  },
  'delegates with the same methods keep their own functions'() {
    const make = (name: string) => native.delegate({ 'who:': ['@@', (x: unknown) => `${name} ${x}`] })
    const a = make('a'), b = make('b')
    eq([String(a.who('1')), String(b.who('2'))], ['a 1', 'b 2'])
    eq(String(a.class()), String(b.class()))
  },
  async 'observe hears notifications until it is stopped'() {
    const center = objc.NSNotificationCenter.alloc().init(), heard: string[] = []
    const stop = native.observe('DominionNativeTest', n => { heard.push(String(n.name())) }, center)
    center.postNotificationName_object('DominionNativeTest', null)
    await soon(() => heard.length === 1, 'the notification')
    stop()
    center.postNotificationName_object('DominionNativeTest', null)
    eq(heard, ['DominionNativeTest'])
  },
  'js copies collections, all levels deep'() {
    const d = objc.NSMutableDictionary.dictionary()
    d.setObject_forKey(objc.NSArray.arrayWithArray([1, 'two']), 'list')
    d.setObject_forKey(objc.NSDate.dateWithTimeIntervalSince1970(1.5), 'date')
    d.setObject_forKey(objc.NSData.dataWithData(new Uint8Array([1, 2])), 'data')
    d.setObject_forKey(native.fileURL('/tmp/a b'), 'url')
    const v = native.js(d)
    eq([v.list, v.date.getTime(), [...v.data], v.url], [[1, 'two'], 1500, [1, 2], 'file:///tmp/a%20b'])
    eq(native.js(objc.NSData.data()).length, 0)
    eq(native.js('text'), 'text')
  },
})
