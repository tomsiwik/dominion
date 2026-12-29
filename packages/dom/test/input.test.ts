import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/testing.ts'

async function setup(html: string) {
  const app = createApp(), body = app.window.document.body, log: string[] = []
  body.innerHTML = html
  await app.settle()
  const at = (sel: string) => { const el = body.querySelector(sel); return app.nodes.get(el._o.id)! }
  const point = (sel: string, t: string, more: object = {}) => app.ui(at(sel), t, undefined, { x: 5, y: 6, button: 0, buttons: 0, mods: 0, clicks: 1, ...more })
  const key = (sel: string, t: string, k: string, more: object = {}) => app.ui(at(sel), t, undefined, { key: k, code: k, mods: 0, repeat: false, ...more })
  const watch = (sel: string, types: string) => { for (const t of types.split(' ')) body.querySelector(sel).addEventListener(t, (e: any) => { if (e.target === e.currentTarget) log.push(sel + ' ' + t) }) }
  return { app, body, log, point, key, watch, take: () => log.splice(0) }
}

test('a press: order of events, focus and click', async () => {
  const { body, point, watch, take } = await setup('<button>a</button><p tabindex="0">b</p>')
  watch('button', 'pointerover pointerenter mouseover mouseenter pointerdown mousedown focus pointerup mouseup click dblclick')
  point('button', 'pointerdown', { buttons: 1 }); point('button', 'pointerup'); point('button', 'click')
  assert.deepEqual(take().map(s => s.slice(7)), ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click'])
  assert.equal(body.querySelector('button')._state & 31, 1 | 4 | 16) // hover, focus, within; not active and not focus-visible
  point('button', 'click', { clicks: 2 })
  assert.deepEqual(take(), ['button click', 'button dblclick'])
  body.querySelector('p').addEventListener('mousedown', (e: any) => e.preventDefault())
  point('p', 'pointerdown')
  assert.equal(body.ownerDocument.activeElement.localName, 'button')
})

test('enter and leave, and capture', async () => {
  const { app, body, point, watch, take } = await setup('<div><b>x</b></div><i>y</i>')
  body.querySelectorAll('b,i').forEach((e: any) => { e.style.display = 'block' }); await app.settle()
  watch('div', 'pointerenter pointerleave'); watch('b', 'pointerenter pointerleave pointermove'); watch('i', 'pointerenter pointermove')
  point('b', 'pointermove'); point('b', 'pointermove'); point('i', 'pointermove')
  assert.deepEqual(take(), ['div pointerenter', 'b pointerenter', 'b pointermove', 'b pointermove', 'b pointerleave', 'div pointerleave', 'i pointerenter', 'i pointermove'])
  const b = body.querySelector('b')
  b.addEventListener('pointerdown', () => b.setPointerCapture(1), { once: true })
  point('b', 'pointerdown'); take(); point('i', 'pointermove', { buttons: 1 })
  assert.deepEqual(take(), ['b pointermove'])
  point('i', 'pointerup'); point('i', 'pointermove')
  assert.equal(take().at(-1), 'i pointermove')
})

test('keys: buttons, forms, dialogs, cancelling', async () => {
  const { app, body, key, log } = await setup('<form><input name="a"><button type="submit">s</button></form><a href="#x">l</a><dialog><p>d</p></dialog>')
  const [form, input, button, dialog] = ['form', 'input', 'button', 'dialog'].map(s => body.querySelector(s))
  form.addEventListener('submit', (e: any) => { e.preventDefault(); log.push('submit') }); button.addEventListener('click', () => log.push('click'))
  input.focus(); key('input', 'keydown', 'Enter')
  assert.deepEqual(log.splice(0), ['click', 'submit'])
  button.focus()
  assert.equal(button._state & 8, 8)
  key('button', 'keydown', ' '); assert.deepEqual(log, [])
  key('button', 'keyup', ' '); assert.deepEqual(log.splice(0), ['click', 'submit'])
  let cancel: unknown
  const real = app.rt.bridge.onmessage
  app.rt.bridge.onmessage = (j: string) => cancel = real(j)
  input.focus(); key('input', 'keydown', 'x'); assert.ok(!cancel)
  input.addEventListener('keydown', (e: any) => { log.push(e.key + e.keyCode + e.shiftKey); e.preventDefault() })
  key('input', 'keydown', 'X', { mods: 1 }); assert.equal(cancel, true); assert.deepEqual(log.splice(0), ['X88true'])
  button.focus(); dialog.showModal(); await app.settle()
  key('button', 'keydown', 'Escape')
  assert.equal(dialog.open, false)
})

test('a range follows the pointer and the arrow keys, in steps', async () => {
  const box = { x: 0, y: 0, width: 116, height: 16 }
  const { app, body, point, key, watch, take } = await setup('<input type="range" max="1" step="0.1" value="0.2">')
  const el = body.querySelector('input'), thumb = () => app.nodes.get(app.nodes.get(el._o.id)!.kids[2])!.props.y!.inset![3]
  el.getBoundingClientRect = () => box
  watch('input', 'input change')
  assert.deepEqual(thumb(), [-3.2, 20])
  point('input', 'pointerdown', { x: 58, buttons: 1 }); assert.equal(el.value, '0.5')
  point('input', 'pointermove', { x: 81, buttons: 1 }); point('input', 'pointermove', { x: 900, buttons: 1 }); point('input', 'pointerup', { x: 900 }); point('input', 'pointermove', { x: 0 })
  assert.equal(el.value, '1')
  key('input', 'keydown', 'ArrowLeft'); await app.settle()
  assert.equal(el.value, '0.9')
  assert.deepEqual(take().map(s => s.slice(6)), ['input', 'input', 'input', 'change', 'input', 'change'])
  assert.deepEqual(thumb(), [-14.4, 90])
})
