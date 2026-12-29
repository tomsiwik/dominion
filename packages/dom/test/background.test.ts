import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/testing.ts'

/** The window node takes the background of html, or else body's, also while that is animated. */
for (const who of ['body', 'documentElement']) test(`an animated background of ${who} reaches the window node, and leaves it`, async () => {
  const app = createApp(), { document } = app.window
  let t = 1000
  document._clock.time = () => t
  document._clock.ask = () => {}
  const el = document[who], go = async (ms: number) => { t += ms; document._clock.tick(); await app.settle(); await new Promise(r => setTimeout(r, 0)) }
  el.style.backgroundColor = 'rgb(255, 0, 0)'
  await app.settle()
  const bg = () => app.root.style.bg
  assert.equal(bg(), 0xff0000ff)
  el.animate([{ backgroundColor: 'rgb(255, 0, 0)' }, { backgroundColor: 'rgb(0, 0, 255)' }], { duration: 100 })
  await go(0); await go(50)
  assert.equal(bg(), 0x800080ff)
  assert.equal((app.ops.filter(o => o[0] === 'f').at(-1) as any)[2].bg, 0, 'the element itself does not paint it too')
  await go(100)
  assert.equal(bg(), 0xff0000ff)
})
