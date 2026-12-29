import assert from 'node:assert/strict'
import test from 'node:test'
import * as React from 'react'
import { compileCss } from '../../css/src/next/compile.ts'
import { createApp, type TestNode } from '@dominion/dom/testing'
import { createRoot } from '../src/client.ts'
import { addStyleSheet } from '../src/index.ts'

const h = React.createElement
addStyleSheet(compileCss(`
  .row { display: flex; gap: 4px } .grid { display: grid } .second { order: 2 } .first { order: 1 }
  .pin { position: fixed; top: 0; left: 0 } .over { position: absolute; top: 0 } .sr { position: absolute; clip-path: inset(50%) }
  .up { text-transform: uppercase } .nowrap { white-space: nowrap } .red { color: red } .red .child { color: blue }
  li:last-child { color: lime } .pad { padding: 10px }
  @media (min-width: 1000px) { .wide { color: red } } @media (prefers-color-scheme: dark) { .wide { background: black } }
  .none { display: none } [data-on] { color: red }
`, 'test.css'))

async function mount(node: React.ReactNode) {
  const app = createApp(), div = app.document.createElement('div')
  app.document.body.append(div)
  const root = createRoot(div)
  root.render(node)
  await app.settle()
  return { app, div, root, $: (s: string): any => app.document.querySelector(s), render: async (n: React.ReactNode) => { app.clear(); root.render(n); await app.settle(); assert.deepEqual(app.leaks(), []); return app.clear() } }
}
/** The node of the element that shows this text */
const box = (app: any, text: string): TestNode => app.all((n: TestNode) => n.kids.some(k => app.nodes.get(k)!.props.t === text))[0]

test('text stays as written, one node per element', async () => {
  let clicks = 0
  const { app } = await mount(h('p', { className: 'nowrap' }, ' Read\n ', h('a', { onClick: () => clicks++ }, 'the docs'), ', now.', h('br')))
  const p = box(app, ' Read\n ')
  assert.deepEqual(p.kids.map(k => app.nodes.get(k)!.props.t ?? app.nodes.get(app.nodes.get(k)!.kids[0])!.props.t), [' Read\n ', 'the docs', ', now.', '\n'])
  assert.equal(p.style.nowrap, true)
  assert.equal(app.click(app.find(', now.')), false); app.click(app.find('the docs'))
  assert.equal(clicks, 1)
})

test('only what changed is sent', async () => {
  const list = (items: string[], cls = '') => h('ul', { className: cls }, items.map(t => h('li', { key: t }, t)))
  const { app, render } = await mount(list(['a', 'b', 'c']))
  assert.deepEqual(await render(list(['a', 'b', 'c'])), [])
  const moved = await render(list(['c', 'b', 'a']))
  assert.deepEqual(moved.map(o => o[0]).sort(), ['k', 'p', 'p', 'p', 'p', 'p', 'p'], 'one new order, and the color of two items, their markers and dots')
  assert.equal(box(app, 'a').style.fg, 0x00ff00ff)
  const { app: big, $ } = await mount(h('div', { className: 'pad' }, h('p', null, 'one'), h('p', null, h('span', null, h('i', null, 'deep')))))
  big.clear()
  $('i').firstChild.data = 'changed'; await big.settle()
  assert.deepEqual(big.clear().map(o => o[0]), ['p'])
  $('p').title = 'x'; await big.settle()
  assert.deepEqual(big.clear(), [])
})

test('a class change restyles its descendants, and moving a node changes what it inherits', async () => {
  const { app, $, render } = await mount(h('div', { className: 'pad' }, h('p', { className: 'child' }, 'x')))
  await render(h('div', { className: 'pad red' }, h('p', { className: 'child' }, 'x')))
  assert.equal(box(app, 'x').style.fg, 0x0000ffff)
  $('p').setAttribute('data-on', ''); $('p').className = ''; await app.settle()
  assert.equal(box(app, 'x').style.fg, 0xff0000ff)
  const other = app.document.createElement('section')
  app.document.body.append(other)
  $('p').removeAttribute('data-on'); other.append($('p')); await app.settle()
  assert.equal(box(app, 'x').style.fg, 0x000000ff)
  assert.deepEqual(app.leaks(), [])
})

test('resize and theme restyle', async () => {
  const { app } = await mount(h('p', { className: 'wide' }, 'x'))
  assert.equal(box(app, 'x').style.fg, 0xff0000ff)
  app.receive({ k: 'ev', n: 'window:resize', w: 1, d: { width: 500, height: 500, scale: 2 } }); await app.settle()
  assert.equal(box(app, 'x').style.fg, 0x000000ff)
  app.receive({ k: 'ev', n: 'theme', w: 0, d: { dark: true } }); await app.settle()
  assert.equal(box(app, 'x').style.bg, 0x000000ff)
})

test('elements can switch between box, inline and hidden without leaking nodes', async () => {
  const { app, render } = await mount(h('div', null, h('span', null, 'a'), h('p', null, 'b')))
  await render(h('div', null, h('span', { style: { display: 'block' } }, 'a'), h('p', { style: { display: 'inline' } }, 'b')))
  assert.equal(app.text(), 'a\nb')
  await render(h('div', null, h('span', { style: { display: 'none' } }, 'a'), h('p', null, 'b', h('button', null, 'c'))))
  assert.equal(app.text(), 'bc')
  await render(h('div', null, h('span', null, 'a'), h('p', null, h('a', { href: '#' }, h('svg', null), 'c'))))
  assert.equal(app.text(), 'a\nc')
  await render(null)
  assert.equal(app.text(), '')
})

test('onPaste, onCut and onBeforeInput', async () => {
  const log: string[] = []
  const { app, $ } = await mount(h('div', { onPaste: (e: any) => log.push('paste ' + e.clipboardData.getData('text/plain')), onCut: () => log.push('cut') },
    h('input', { defaultValue: 'a', onBeforeInput: (e: any) => { log.push('before ' + e.data); e.preventDefault() } })))
  const n = app.nodes.get($('input')._o.id)!
  assert.equal(app.ui(n, 'paste', 'x'), false)
  assert.equal(app.ui(n, 'beforeinput', 'x', { how: 'insertFromPaste' }), true)
  assert.equal(app.ui(n, 'cut'), false)
  assert.equal(app.ui(n, 'beforeinput', '', { how: 'deleteByCut' }), false) // React has no event for this one
  assert.deepEqual(log, ['paste x', 'before x', 'cut'])
})

test('a color-scheme meta in head: added, changed, removed', async () => {
  const Page = ({ scheme }: { scheme?: string }) => h(React.Fragment, null, scheme && h('meta', { name: 'color-scheme', content: scheme }), h('p', { style: { color: 'light-dark(red, blue)' } }, 'a'))
  const { app, $, render } = await mount(h(Page)), color = () => app.window.getComputedStyle($('p')).color, seen = [color()]
  for (const scheme of ['dark', 'only light', 'dark', undefined]) { await render(h(Page, { scheme })); seen.push(color()) }
  assert.deepEqual(seen, ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(255, 0, 0)'])
})
