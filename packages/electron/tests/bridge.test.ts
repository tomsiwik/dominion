import assert from 'node:assert/strict'
import { api, start } from './harness.ts'

api(`contextBridge.exposeInMainWorld`, 'copies, freezes and wraps as Electron does', async () => {
  const { renderer } = await start(1), { global, run, electron: { contextBridge } } = renderer(0)
  global.bridge = contextBridge
  run(`
    class Custom extends TypeError { code = 'E1' }
    const f = function () { return this === api ? 'bound' : 'lost' }
    var api = {
      n: 1, list: [1, { deep: true }], f, map: new Map([[1, { a: 1 }]]), date: new Date(5), nested: { twice: x => x * 2 },
      fail() { throw new Custom('bad') }, failText() { throw 'text' }, failAsync: async () => { throw new Custom('later') },
      take(o) { o.changed = true; return o }, back: g => g, call: g => g({ from: 'preload' }), weak: () => new WeakMap(), later: async () => ({ ok: () => 'yes' }),
      sym: Symbol.iterator, undef: undefined, error: new Custom('kept'),
    }
    bridge.exposeInMainWorld('demo', api)
  `)
  const demo = global.demo, t = (code: string) => run(`(() => { try { ${code} } catch (e) { return [e.constructor.name, e.message, e.code] } })()`)
  assert.equal(run('demo !== api && demo.list !== api.list && demo.f !== api.f && demo.map !== api.map'), true)
  assert.equal(run('Object.isFrozen(demo) && Object.isFrozen(demo.list[1]) && Object.isFrozen(demo.nested)'), true)
  assert.equal(run('demo.n = 2; demo = 3; demo.n'), 1)
  assert.deepEqual([demo.f(), demo.nested.twice(4), demo.map.get(1).a, +demo.date, demo.undef, demo.sym], ['bound', 8, 1, 5, undefined, run('Symbol.iterator')])
  assert.deepEqual([demo.error.constructor.name, demo.error.message], ['Error', 'kept'])
  assert.deepEqual([...t('demo.fail()')], ['Error', 'bad', undefined])
  assert.match(t('demo.failText()')[1], /^An unknown exception occurred in the isolated context/)
  assert.deepEqual([...t('demo.weak()')], ['Error', 'Uncaught Error: An object could not be cloned.', undefined])
  assert.deepEqual(await run('demo.failAsync().catch(e => e.constructor.name + e.message + e.code)'), 'Errorlaterundefined')
  assert.equal(await run('demo.later().then(x => x.ok())'), 'yes')
  assert.equal(run('(() => { const o = {}; const r = demo.take(o); return r.changed && !("changed" in o) && r !== o })()'), true)
  assert.equal(run('(() => { const g = () => 1; return demo.back(g) === g })()'), true)
  assert.equal(run('demo.call(x => x.from)'), 'preload')
  assert.match(t('bridge.exposeInMainWorld("demo", 1)')[1], /^Cannot bind an API on top of an existing property on the window object$/)
  assert.match(t('let o = {}; for (let i = 0; i < 1001; i++) o = { o }; bridge.exposeInMainWorld("deep", o)')[1], /recursion depth exceeded/)
  assert.equal(run('var ring = {}; ring.me = ring; bridge.exposeInMainWorld("loop", ring); loop.me === loop'), true)
  run('bridge.exposeInMainWorld("fn", () => 5)')
  assert.equal(run('fn()'), 5)
})
