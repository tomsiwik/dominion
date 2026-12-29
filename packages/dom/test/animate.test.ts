import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/testing.ts'

/** A page whose clock the test moves. */
function setup() {
  const app = createApp(), { document } = app.window, body = document.body
  let t = 1000
  document._clock.time = () => t
  document._clock.ask = () => {}
  document._compose = null // the compositor's part is in render.test.ts
  const el = document.createElement('div'); body.append(el)
  const go = async (ms: number) => { t += ms; document._clock.tick(); await new Promise(r => setTimeout(r, 0)) }
  return { document, el, go }
}

test('animate: interpolates, finishes, lets go', async () => {
  const { el, go } = setup(), log: unknown[] = []
  const a = el.animate({ opacity: [0, 1], transform: ['translateX(0px)', 'translateX(100px)'] }, { duration: 100 })
  a.onfinish = (e: any) => log.push('finish ' + e.currentTime); a.finished.then((x: any) => log.push(x === a))
  await go(25)
  assert.deepEqual({ ...el._over }, { opacity: '0.25', transform: 'translateX(25px)' })
  assert.deepEqual([a.playState, a.currentTime, el.getAnimations().length], ['running', 25, 1])
  await go(100)
  assert.deepEqual([a.playState, a.currentTime, el._over, el.getAnimations().length], ['finished', 100, null, 0])
  assert.deepEqual(log.sort(), ['finish 100', true])
})

test('animate: fill, commitStyles, cancel', async () => {
  const { el, go } = setup()
  const a = el.animate([{ width: '10px' }, { width: '20px' }], { duration: 100, fill: 'both', delay: 50, easing: 'steps(2)' })
  await go(10); assert.equal(el._over.width, '10px')
  await go(100); assert.equal(el._over.width, '15px')
  await go(500); assert.equal(el._over.width, '20px')
  a.commitStyles(); assert.equal(el.style.width, '20px')
  const done = a.finished; a.cancel(); assert.equal(el._over, null); assert.equal(await done, a)
  const b = el.animate([{ width: '1px' }], 100), gone = b.finished; b.cancel()
  await assert.rejects(gone, { name: 'AbortError' })
})

test('animate: pause, seek, rate, reverse, iterations', async () => {
  const { el, go } = setup()
  const a = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100, iterations: 2, direction: 'alternate', fill: 'both' })
  await go(150); assert.equal(el._over.opacity, '0.5')
  assert.equal(a.effect.getComputedTiming().currentIteration, 1)
  a.pause(); await go(500); assert.deepEqual([a.playState, a.currentTime], ['paused', 150])
  a.currentTime = 20; assert.equal(el._over.opacity, '0.2')
  a.playbackRate = 2; a.play(); await go(20); assert.equal(a.currentTime, 60)
  a.reverse(); await go(10); assert.equal(a.currentTime, 40)
  await go(100); assert.deepEqual([a.playState, a.currentTime], ['finished', 0])
  assert.throws(() => el.animate([], { duration: Infinity, iterations: Infinity }).finish())
})

test('animate: frames without a start, offsets, per-frame easing, add', async () => {
  const { el, go } = setup()
  el.style.opacity = '0.5'
  el.animate({ opacity: 1 }, { duration: 100, fill: 'both' })
  await go(50); assert.equal(el._over.opacity, '0.75')
  const b = el.animate([{ left: '0px' }, { left: '10px', easing: 'step-end' }, { left: '50px' }], { duration: 100 })
  assert.deepEqual(b.effect.getKeyframes().map((k: any) => k.computedOffset), [0, .5, 1])
  await go(25); assert.equal(el._over.left, '5px')
  await go(50); assert.equal(el._over.left, '10px')
  el.style.transform = 'scale(2)'
  el.animate({ transform: ['rotate(0deg)', 'rotate(90deg)'] }, { duration: 100, composite: 'add' })
  await go(50); assert.equal(el._over.transform, 'matrix(2, 0, 0, 2, 0, 0) rotate(45deg)')
})
