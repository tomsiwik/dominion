import test from 'node:test'
import assert from 'node:assert/strict'
import { FormData } from '@dominion/dom'
import { createApp } from '../src/testing.ts'

const setup = () => { const app = createApp(), { window } = app, { document } = window; return { app, window, document, body: document.body } }
const tick = () => new Promise(r => setTimeout(r, 5))

test('custom elements: upgrade in document order, reactions, whenDefined', async () => {
  const { window, document, body } = setup(), log: unknown[] = []
  window.customElements.whenDefined('x-a').then(() => log.push('defined'))
  body.innerHTML = '<x-a k="1"><x-a k="2"></x-a></x-a>'
  class A extends window.HTMLElement {
    static observedAttributes = ['k']
    connectedCallback() { log.push('in ' + (this as any).getAttribute('k')) }
    disconnectedCallback() { log.push('out ' + (this as any).getAttribute('k')) }
    attributeChangedCallback(name: string, old: string | null, value: string | null) { log.push([name, old, value]) }
  }
  window.customElements.define('x-a', A)
  assert.deepEqual(log.splice(0), [['k', null, '1'], 'in 1', ['k', null, '2'], 'in 2'])
  await tick()
  assert.deepEqual(log.splice(0), ['defined'])
  const first = body.firstChild
  first.setAttribute('k', '3'); first.setAttribute('other', 'x'); first.remove()
  assert.deepEqual(log.splice(0), [['k', '1', '3'], 'out 3', 'out 2'])
  assert.ok(document.createElement('x-a') instanceof A)
  assert.equal((new A() as any).localName, 'x-a')
  assert.throws(() => window.customElements.define('x-a', class extends window.HTMLElement {}))
})

test('template: content is separate, cloneNode copies it deeply', () => {
  const { document } = setup(), t = document.createElement('template')
  t.innerHTML = '<tr><td>a</td></tr><!--m--><p>b'
  assert.equal(t.childNodes.length, 0)
  assert.equal(t.innerHTML, '<tr><td>a</td></tr><!--m--><p>b</p>')
  const copy = document.importNode(t.content, true)
  assert.deepEqual([...copy.childNodes].map((n: any) => n.nodeName), ['TR', '#comment', 'P'])
  assert.notEqual(copy.firstChild, t.content.firstChild)
})

test('shadow DOM: slots, retargeting, composedPath, slotchange', async () => {
  const { document, body } = setup(), log: unknown[] = []
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' })
  root.innerHTML = '<button>in</button><slot name="t">none</slot><slot></slot>'
  host.innerHTML = '<i slot="t">T</i><u>body</u>'
  root.addEventListener('slotchange', (e: any) => log.push('slot ' + e.target.name))
  body.append(host)
  await tick(); log.length = 0
  const named = root.querySelector('slot[name=t]')
  assert.deepEqual(named.assignedNodes().map((n: any) => n.localName), ['i'])
  assert.equal(host.querySelector('u').assignedSlot, root.querySelectorAll('slot')[1])
  body.addEventListener('click', (e: any) => log.push(e.target === host, e.composedPath()[0].localName))
  root.querySelector('button').click()
  assert.deepEqual(log.splice(0), [true, 'button'])
  host.firstChild.remove(); await tick()
  assert.deepEqual(log, ['slot t'])
  assert.deepEqual([named.assignedNodes().length, named.assignedNodes({ flatten: true })[0].data], [0, 'none'])
  assert.equal(document.querySelector('button'), null)
})

test('events: capture, bubble, once, passive, stop, handleEvent', () => {
  const { window, document, body } = setup(), log: string[] = []
  body.innerHTML = '<div><b></b></div>'
  const div = body.firstChild, b = div.firstChild
  div.addEventListener('x', () => log.push('div capture'), true)
  div.addEventListener('x', { handleEvent() { log.push('div bubble') } })
  body.addEventListener('x', () => log.push('body once'), { once: true })
  b.addEventListener('x', (e: any) => { e.preventDefault(); log.push('b ' + e.eventPhase) }, { passive: true })
  const send = () => b.dispatchEvent(new window.Event('x', { bubbles: true, cancelable: true }))
  assert.equal(send(), true)
  assert.deepEqual(log.splice(0), ['div capture', 'b 2', 'div bubble', 'body once'])
  b.addEventListener('x', (e: any) => e.stopPropagation()); send()
  assert.deepEqual(log, ['div capture', 'b 2'])
  assert.equal(document.createEvent('Event').type, '')
})

test('MutationObserver: records and old values', async () => {
  const { window, document, body } = setup(), seen: any[] = []
  const o = new window.MutationObserver((l: any[]) => { for (const r of l) seen.push([r.type, r.attributeName ?? null, r.oldValue ?? null, r.addedNodes.length, r.removedNodes.length]) })
  o.observe(body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterDataOldValue: true })
  const p = document.createElement('p'); p.append('a'); body.append(p); p.id = 'x'; p.id = 'y'; p.firstChild.data = 'b'; p.firstChild.remove()
  await tick()
  assert.deepEqual(seen, [['childList', null, null, 1, 0], ['attributes', 'id', null, 0, 0], ['attributes', 'id', 'x', 0, 0], ['characterData', null, 'a', 0, 0], ['childList', null, null, 0, 1]])
  o.disconnect(); p.id = 'z'; await tick()
  assert.equal(seen.length, 5)
})

test('Range and TreeWalker', () => {
  const { window, document, body } = setup()
  body.innerHTML = '<p>one <b>two</b> three</p>'
  const p = body.firstChild, r = document.createRange()
  r.setStart(p.firstChild, 2); r.setEnd(p.lastChild, 3)
  assert.equal(r.toString(), 'e two th')
  assert.equal(r.commonAncestorContainer, p)
  const w = document.createTreeWalker(p, window.NodeFilter.SHOW_TEXT), words: string[] = []
  while (w.nextNode()) words.push(w.currentNode.data)
  assert.deepEqual(words, ['one ', 'two', ' three'])
  r.deleteContents()
  assert.equal(p.innerHTML, 'on' + 'ree')
  assert.equal(r.collapsed, true)
  p.append(r.createContextualFragment('<i>x</i>'))
  assert.equal(p.lastChild.localName, 'i')
})

test('parser: implied end tags, void, entities, svg names', () => {
  const { body } = setup()
  body.innerHTML = '<ul><li>a<li>b</ul><p>x<div>y</div><br>&amp;&lt;&nbsp;<svg viewBox="0 0 1 1"><linearGradient/></svg>'
  assert.equal(body.innerHTML, '<ul><li>a</li><li>b</li></ul><p>x</p><div>y</div><br>&amp;&lt;&nbsp;<svg viewBox="0 0 1 1"><linearGradient></linearGradient></svg>')
  assert.equal(body.lastChild.firstChild.localName, 'linearGradient')
  assert.equal(body.lastChild.namespaceURI, 'http://www.w3.org/2000/svg')
})

test('forms: validity, FormData, submit, reset, radio groups', () => {
  const { body } = setup(), log: string[] = []
  body.innerHTML = '<form><input name="a" required><input type="radio" name="r" value="1" checked><input type="radio" name="r" value="2"><textarea name="t">hi</textarea><select name="s"><option>x<option selected>y</select><button name="go" value="1">Go</button></form>'
  const form = body.firstChild, [a, r1, r2] = form.querySelectorAll('input')
  form.addEventListener('submit', (e: any) => { e.preventDefault(); log.push('submit ' + e.submitter?.name) })
  a.addEventListener('invalid', () => log.push('invalid'))
  form.querySelector('button').click()
  assert.deepEqual(log.splice(0), ['invalid'])
  assert.equal(a.validity.valueMissing, true)
  a.value = 'v'; r2.click()
  assert.equal(r1.checked, false)
  assert.deepEqual([...new FormData(form)], [['a', 'v'], ['r', '2'], ['t', 'hi'], ['s', 'y']])
  form.querySelector('button').click()
  assert.deepEqual(log, ['submit go'])
  form.reset()
  assert.deepEqual([a.value, r1.checked, r2.checked], ['', true, false])
})

test('details, dialog and focus', async () => {
  const { document, body } = setup(), log: string[] = []
  body.innerHTML = '<details><summary>s</summary>t</details><button id="b"></button><dialog><input></dialog>'
  const d = body.querySelector('details'), dialog = body.querySelector('dialog'), b = document.getElementById('b')
  d.addEventListener('toggle', () => log.push('toggle')); d.firstChild.click(); await tick()
  assert.deepEqual([d.open, log], [true, ['toggle']])
  b.focus(); assert.equal(document.activeElement, b)
  dialog.showModal()
  assert.equal(document.activeElement, dialog.firstChild)
  dialog.close('r')
  assert.deepEqual([dialog.open, dialog.returnValue, document.activeElement], [false, 'r', b])
})

test('SVG geometry', () => {
  const { body } = setup()
  body.innerHTML = '<svg><path d="M0 0H10V10"/><circle r="5"/></svg>'
  const [path, circle] = body.firstChild.children
  assert.ok(Math.abs(path.getTotalLength() - 20) < .01)
  const at = path.getPointAtLength(15)
  assert.deepEqual([at.x, at.y].map(n => Math.round(n)), [10, 5])
  assert.ok(Math.abs(circle.getTotalLength() - 2 * Math.PI * 5) < .05)
})
