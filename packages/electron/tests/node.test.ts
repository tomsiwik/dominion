import assert from 'node:assert/strict'
import test from 'node:test'
import nodePath from 'node:path'
import nodeUrl from 'node:url'
import NodeEvents from 'node:events'
import { api, start, tick } from './harness.ts'

test('node:path gives what Node gives', async () => {
  const { main } = await start(), path = await main.load('node/path.ts')
  const parts = ['', '.', '..', '/', '//', 'a', 'a/', '/a', '//a', 'a/b.txt', '/a/../b', '../a', './a/./b//c', '.bashrc', 'a.', 'a.b.c', '...', 'x/..', '/..', 'a/../..', '..a', '/a//b//', 'é b']
  for (const a of parts) {
    for (const f of ['normalize', 'dirname', 'basename', 'extname', 'isAbsolute', 'parse'] as const) {
      // Node's parse finds an extension in '/..' that its extname does not.
      if (f === 'parse' && a === '/..') continue
      assert.deepEqual(structuredClone(path[f](a)), (nodePath.posix as any)[f](a), `${f}(${a})`)
    }
    assert.equal(path.format(nodePath.posix.parse(a)), nodePath.posix.format(nodePath.posix.parse(a)), `format ${a}`)
    for (const b of parts) {
      assert.equal(path.join(a, b), nodePath.posix.join(a, b), `join(${a}, ${b})`)
      assert.equal(path.resolve('/w', a, b), nodePath.posix.resolve('/w', a, b), `resolve(${a}, ${b})`)
      assert.equal(path.relative('/w/' + a, '/w/' + b), nodePath.posix.relative('/w/' + a, '/w/' + b), `relative(${a}, ${b})`)
      // With a suffix that does not match, Node keeps trailing slashes that it drops otherwise.
      if (!a.endsWith('/')) assert.equal(path.basename(a, b), nodePath.posix.basename(a, b), `basename(${a}, ${b})`)
    }
  }
  assert.equal(path.resolve('a'), '/work/a')
  assert.equal(path.default.posix.join, path.join)
  assert.throws(() => path.join('a', undefined), { code: 'ERR_INVALID_ARG_TYPE' })
})

test('node:url file conversions give what Node gives', async () => {
  const { main } = await start(), url = await main.load('node/url.ts')
  for (const p of ['/a/b.txt', '/a b/c#d?e', '/é/%25', '/dir/', '/']) {
    assert.equal(url.pathToFileURL(p).href, nodeUrl.pathToFileURL(p).href)
    assert.equal(url.fileURLToPath(nodeUrl.pathToFileURL(p).href), p)
  }
  assert.throws(() => url.fileURLToPath('https://a/b'), { code: 'ERR_INVALID_URL_SCHEME' })
})

test('node:events behaves like Node', async () => {
  const { main } = await start(), { EventEmitter, once, default: Default } = await main.load('node/events.ts')
  const run = (E: any, error: Error) => {
    const e = new E(), seen: unknown[] = [], f = (...a: unknown[]) => seen.push(['f', ...a])
    e.on('newListener', (n: string) => seen.push(['new', n]))
    e.on('removeListener', (n: string) => seen.push(['removed', n]))
    e.on('x', f).once('x', f).prependListener('x', () => { seen.push('first'); e.off('x', f) })
    seen.push(e.emit('x', 1, 2), e.emit('x'), e.emit('none'), e.listenerCount('x'), e.eventNames(), e.listeners('x').length)
    e.once('y', f)
    seen.push(e.listeners('y')[0] === f, e.rawListeners('y')[0] === f)
    e.removeAllListeners('y')
    try { e.emit('error', error) } catch (err: any) { seen.push(err.message) }
    try { e.on('z', 1) } catch (err: any) { seen.push(err.code) }
    return structuredClone(seen).filter((x: any) => !(x[0] === 'removed' && x[1] === 'y'))
  }
  assert.deepEqual(run(EventEmitter, main.run('new Error("boom")')), run(NodeEvents, new Error('boom')))
  assert.equal(Default, EventEmitter)
  const e = new EventEmitter(), next = once(e, 'go')
  e.emit('go', 5)
  assert.deepEqual([...(await next)], [5])
})

test('node:fs/promises reads and writes text through the core', async () => {
  const { core, main } = await start(), fs = await main.load('node/fs-promises.ts')
  const files: Record<string, string> = { '/a': 'text' }
  core.answers['fs.readText'] = (a: any) => files[a.path] ?? (() => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }) })()
  core.answers['fs.writeText'] = (a: any) => { files[a.path] = a.text }
  core.answers['fs.exists'] = (a: any) => a.path in files
  core.answers['fs.readDir'] = () => ['a']
  assert.equal(await fs.readFile('/a', 'utf8'), 'text')
  await fs.writeFile('/b c', 'more', { encoding: 'utf-8' })
  assert.equal(await fs.readFile(new URL('file:///b%20c'), { encoding: 'utf8' }), 'more')
  assert.deepEqual([...(await fs.readdir('/'))], ['a'])
  await fs.access('/a')
  await assert.rejects(fs.access('/z'), { code: 'ENOENT', message: "ENOENT: no such file or directory, access '/z'" })
  await assert.rejects(fs.readFile('/z', 'utf8'), { code: 'ENOENT' })
  for (const f of [() => fs.readFile('/a'), () => fs.readFile('/a', 'base64'), () => fs.writeFile('/a', new Uint8Array(1)), async () => fs.mkdir('/d')]) {
    await assert.rejects(f, { code: 'ERR_DOMINION_NOT_IMPLEMENTED' })
  }
})

api(`process.type`, 'process', async () => {
  const { core, main, renderer } = await start(1), p = main.global.process, order: number[] = []
  assert.deepEqual([p.type, renderer(0).global.process.type, p.platform, p.arch, p.cwd(), p.versions.electron], ['browser', 'renderer', 'darwin', 'arm64', '/work', '45.8.2'])
  p.nextTick((n: number) => order.push(n), 2)
  order.push(1)
  p.exit(3)
  await tick()
  assert.deepEqual([order, core.exited], [[1, 2], 3])
})
