import assert from 'node:assert/strict'
import test from 'node:test'
import * as React from 'react'
import { createApp } from '@dominion/dom/testing'
import { createRoot, type RootOptions } from '../src/client.ts'
import * as ReactDOM from '../src/index.ts'

const h = React.createElement
const { useState, useEffect, useLayoutEffect, useRef } = React
async function mount(node: React.ReactNode, options?: RootOptions) {
  // The system's menu: the user picks the first item.
  const app = createApp({ onCall: m => m === 'menu.popup' ? 0 : null })
  const div = app.document.createElement('div')
  app.document.body.append(div)
  const root = createRoot(div, options)
  root.render(node)
  await app.settle()
  return { app, div, root, $: (s: string): any => app.document.querySelector(s) }
}

test('state, effects and their order', async () => {
  const log: string[] = []
  function Child({ n }: { n: number }) {
    useLayoutEffect(() => { log.push('layout ' + n); return () => { log.push('unlayout ' + n) } }, [n])
    useEffect(() => { log.push('effect ' + n); return () => { log.push('uneffect ' + n) } }, [n])
    return h('i', null, n)
  }
  function App() { const [n, set] = useState(0); return h('button', { onClick: () => { set(n + 1); set(x => x + 1) } }, h(Child, { n })) }
  const { app, div, root } = await mount(h(App))
  app.click(app.find('0'))
  assert.equal(div.innerHTML, '<button><i>2</i></button>', 'a click commits before it returns')
  await app.settle()
  assert.equal(app.text(), '2')
  root.unmount()
  await app.settle()
  assert.deepEqual(log, ['layout 0', 'effect 0', 'unlayout 0', 'layout 2', 'uneffect 0', 'effect 2', 'unlayout 2', 'uneffect 2'])
  assert.equal(div.innerHTML, '')
  assert.deepEqual(app.leaks(), [])
})

test('Suspense with use(), and a transition that keeps the old screen', async () => {
  const data = new Map<string, { promise: Promise<string>; resolve(v: string): void }>()
  const load = (k: string) => { if (!data.has(k)) data.set(k, Promise.withResolvers<string>()); return data.get(k)! }
  let go!: (k: string) => void
  function Data({ k }: { k: string }) { return h('p', null, React.use(load(k).promise)) }
  function App() {
    const [k, set] = useState('a'), [pending, start] = React.useTransition()
    go = k => start(() => set(k))
    return h('div', null, pending ? 'pending' : 'idle', h(React.Suspense, { fallback: h('p', null, 'loading') }, h(Data, { k })))
  }
  const { app } = await mount(h(App))
  assert.equal(app.text(), 'idle\nloading')
  load('a').resolve('A'); await app.settle(400 / 3)
  assert.equal(app.text(), 'idle\nA')
  go('b'); await app.settle()
  assert.equal(app.text(), 'pending\nA')
  load('b').resolve('B'); await app.settle()
  assert.equal(app.text(), 'idle\nB')
  assert.deepEqual(app.leaks(), [])
})

test('error boundaries and root error callbacks', async () => {
  const caught: string[] = [], uncaught: string[] = []
  class Boundary extends React.Component<{ children?: React.ReactNode }> {
    state = { error: null as Error | null }
    static getDerivedStateFromError(error: Error) { return { error } }
    render() { return this.state.error ? h('p', null, 'caught ' + this.state.error.message) : this.props.children }
  }
  const Bad = () => { throw new Error('boom') }
  const options = { onCaughtError: (e: any) => { caught.push(e.message) }, onUncaughtError: (e: any) => { uncaught.push(e.message) } }
  const { app } = await mount(h(Boundary, null, h(Bad)), options)
  assert.equal(app.text(), 'caught boom')
  const second = await mount(h(Bad), options)
  assert.equal(second.div.innerHTML, '')
  assert.deepEqual([caught, uncaught], [['boom'], ['boom']])
})

test('refs, context, useId, StrictMode, useSyncExternalStore', async () => {
  const log: string[] = [], Theme = React.createContext('light'), listeners = new Set<() => void>()
  let value = 1, renders = 0
  function Inner() {
    renders++
    const n = React.useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => value)
    const id = React.useId()
    return h('p', { id, ref: (el: any) => { log.push('ref ' + el.localName); return () => { log.push('cleanup') } } }, React.use(Theme), n)
  }
  const { app, $, root } = await mount(h(React.StrictMode, null, h(Theme, { value: 'dark' }, h(Inner))))
  assert.equal(app.text(), 'dark1')
  assert.equal(renders, 2)
  assert.match($('p').id, /^_r_\w+_$/)
  assert.deepEqual(log, ['ref p', 'cleanup', 'ref p'])
  value = 2; for (const l of listeners) l()
  await app.settle()
  assert.equal(app.text(), 'dark2')
  root.unmount()
  assert.equal(listeners.size, 0)
  assert.equal(log.at(-1), 'cleanup')
})

test('Activity hides and shows with its state', async () => {
  let set!: (mode: 'visible' | 'hidden') => void
  function Counter() { const [n, inc] = useState(0); return h('button', { onClick: () => inc(n + 1) }, 'n=' + n) }
  function App() { const [mode, m] = useState<'visible' | 'hidden'>('visible'); set = m; return h(React.Activity, { mode }, h(Counter)) }
  const { app } = await mount(h(App))
  app.click(app.find('n=0')); await app.settle()
  set('hidden'); await app.settle()
  assert.equal(app.text(), '')
  assert.deepEqual(app.leaks(), [])
  set('visible'); await app.settle()
  assert.equal(app.text(), 'n=1')
})

test('portals bubble through React, events have order, currentTarget and stopPropagation', async () => {
  const log: string[] = []
  const on = (name: string) => ({ onClick: (e: any) => { log.push(`${name} ${e.currentTarget.id}<${e.target.id}`) }, onClickCapture: () => { log.push(name + ' capture') } })
  const app = createApp(), body = app.document.body
  const a = app.document.createElement('div'), b = app.document.createElement('div')
  body.append(a, b)
  body.addEventListener('click', () => log.push('native body'))
  createRoot(a).render(h('div', { id: 'outer', ...on('outer') },
    ReactDOM.createPortal(h('button', { id: 'in', ...on('inner') }, 'Portal'), b),
    h('button', { id: 'stop', onClick: (e: any) => { log.push('stop'); e.stopPropagation() } }, 'Stop')))
  await app.settle()
  assert.equal(app.text(), 'Stop\nPortal')
  app.click(app.find('Portal'))
  assert.deepEqual(log.splice(0), ['outer capture', 'inner capture', 'inner in<in', 'outer outer<in', 'native body'])
  app.click(app.find('Stop'))
  assert.deepEqual(log, ['outer capture', 'stop'])
})

test('a throwing handler does not stop the next one', async t => {
  const errors = t.mock.method(console, 'error', () => {})
  const log: string[] = []
  const { app } = await mount(h('div', { onClick: () => { log.push('outer') } }, h('button', { onClick: () => { throw new Error('x') } }, 'Go')))
  app.click(app.find('Go'))
  assert.deepEqual(log, ['outer'])
  assert.equal(errors.mock.callCount(), 1)
})

test('controlled inputs', async () => {
  let refuse = false
  const values: string[] = []
  function Field() {
    const [v, set] = useState('a')
    return h('div', null, h('input', { value: v, onChange: (e: any) => { values.push(e.target.value); if (!refuse) set(e.target.value.toUpperCase()) } }), h('p', null, 'v=' + v))
  }
  const { app, $ } = await mount(h(Field))
  const input = () => app.all(n => n.kind === 'input')[0]
  app.clear()
  app.ui(input(), 'focus'); app.ui(input(), 'input', 'aB'); await app.settle()
  assert.equal(input().props.value, 'AB')
  assert.equal(app.text(), 'AB\nv=AB')
  app.clear()
  app.ui(input(), 'input', 'ABC'); await app.settle()
  assert.deepEqual(app.clear().map(o => o[0]), ['p'], 'only the paragraph: the core already shows ABC')
  refuse = true
  app.ui(input(), 'input', 'ABCD'); await app.settle()
  assert.equal($('input').value, 'ABC')
  assert.equal(app.clear().length, 1, 'the core is told to go back')
  assert.deepEqual(values, ['aB', 'ABC', 'ABCD'])
})

test('uncontrolled inputs, checkbox, radio, select, label', async () => {
  const log: unknown[] = []
  const change = (e: any) => { log.push([e.target.name, e.target.type === 'checkbox' || e.target.type === 'radio' ? e.target.checked : e.target.value]) }
  const { app, $ } = await mount(h('form', { onChange: change },
    h('input', { name: 'text', defaultValue: 'x' }), h('label', null, h('input', { name: 'box', type: 'checkbox' }), ' Box label'),
    h('input', { name: 'r', type: 'radio', value: '1', defaultChecked: true }), h('input', { name: 'r', type: 'radio', value: '2' }),
    h('select', { name: 's', defaultValue: 'b' }, h('option', { value: 'a' }, 'One'), h('option', { value: 'b' }, 'Two')),
    h('input', { name: 'locked', type: 'checkbox', checked: false, onChange: change })))
  app.ui(app.all(n => n.kind === 'input')[0], 'input', 'xy')
  app.click(app.find('Box label'))
  $('input[value="2"]').click()
  app.click(app.find('Two')); await app.settle()
  $('[name=locked]').click()
  assert.deepEqual(log.slice(0, 4), [['text', 'xy'], ['box', true], ['r', true], ['s', 'a']])
  assert.deepEqual([$('[name=box]').checked, $('input[value="1"]').checked, $('select').value, $('[name=locked]').checked], [true, false, 'a', false])
  await app.settle()
  assert.ok(app.find('One ▾'))
})

test('forms: submit by button and Enter, preventDefault, actions with useFormStatus and useActionState', async () => {
  let submits = 0
  const first = await mount(h('form', { onSubmit: (e: any) => { e.preventDefault(); submits++ } }, h('input', { name: 'q' }), h('button', null, 'Go')))
  first.app.click(first.app.find('Go'))
  first.app.ui(first.app.all(n => n.kind === 'input')[0], 'keydown', 'Enter')
  assert.equal(submits, 2)

  const wait = Promise.withResolvers<void>()
  function Status() { const s = ReactDOM.useFormStatus(); return h('p', null, s.pending ? 'sending ' + s.data.get('q') : 'ready') }
  function Form() {
    const [state, action] = React.useActionState(async (_: string, data: any) => { await wait.promise; return 'got ' + data.get('q') }, 'none')
    return h('form', { action }, h('input', { name: 'q', defaultValue: '' }), h('button', null, 'Send'), h(Status), h('p', null, state))
  }
  const { app, $ } = await mount(h(Form))
  app.ui(app.all(n => n.kind === 'input')[0], 'input', 'hello')
  app.click(app.find('Send')); await app.settle()
  assert.match(app.text(), /sending hello\nnone/)
  wait.resolve(); await app.settle()
  assert.match(app.text(), /ready\ngot hello/)
  assert.equal($('input').value, '', 'React resets the form after its action')
})

test('links: a route change, an external URL, preventDefault', async () => {
  const { app } = await mount(h('div', null, h('a', { href: '/about' }, 'In'), h('a', { href: 'https://example.com/' }, 'Out'), h('a', { href: 'https://example.com/', onClick: (e: any) => e.preventDefault() }, 'No')))
  app.click(app.find('In')); app.click(app.find('Out')); app.click(app.find('No'))
  assert.equal(app.window.location.pathname, '/about')
  assert.deepEqual(app.sent.filter((m: any) => m.k === 'post').map((m: any) => m.d), [{ k: 'dom', t: 'navigate', url: 'https://example.com/' }])
})

test('flushSync, focus events, keyboard, autoFocus', async () => {
  const log: string[] = []
  let set!: (n: number) => void
  function App() {
    const [n, s] = useState(0); set = s
    return h('div', { onFocus: (e: any) => { log.push('focus ' + e.target.id) }, onBlur: (e: any) => { log.push('blur ' + e.target.id) }, onKeyDown: (e: any) => { log.push('key ' + e.key) } },
      h('input', { id: 'a', autoFocus: true }), h('input', { id: 'b' }), n)
  }
  const { app, $ } = await mount(h(App))
  assert.equal(app.document.activeElement.id, 'a')
  $('#b').focus()
  app.ui(app.all(n => n.kind === 'input')[1], 'keydown', 'x')
  assert.deepEqual(log, ['focus a', 'blur a', 'focus b', 'key x'])
  ReactDOM.flushSync(() => set(5))
  assert.equal($('div > div').textContent, '5')
})

test('a whole document, its title and its head', async () => {
  const app = createApp()
  let set!: (t: string) => void
  function App() { const [t, s] = useState('One'); set = s; return h('html', { lang: 'en' }, h('head', null, h('title', null, t), h('script', { dangerouslySetInnerHTML: { __html: 'globalThis.ran = true' } }), h('link', { rel: 'stylesheet', href: 'x.css' })), h('body', { className: 'x' }, h('main', null, 'Hi'))) }
  createRoot(app.document).render(h(App))
  await app.settle()
  assert.equal(app.text(), 'Hi')
  assert.equal(app.document.body.className, 'x')
  set('Two'); await app.settle()
  assert.deepEqual(app.calls, [{ m: 'window.setTitle', a: { id: 1, title: 'One' } }, { m: 'window.setTitle', a: { id: 1, title: 'Two' } }])
  assert.equal((globalThis as any).ran, undefined, 'scripts never run')
  assert.deepEqual(app.leaks(), [])
})
