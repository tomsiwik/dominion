import * as React from 'react'
import { useState, useReducer, useEffect, useLayoutEffect, useInsertionEffect, useMemo, useCallback, useRef, useContext, createContext,
  useId, useSyncExternalStore, useDebugValue, useEffectEvent, useTransition, useDeferredValue, StrictMode, memo, Component } from 'react'
import { flushSync } from 'react-dom'
import { log, settle, deferred, type Cases } from '../harness/case.ts'

export const cases: Cases = {
  'useState': async t => {
    function App() {
      const [n, set] = useState(() => { log('init'); return 1 })
      log('render', n)
      return <><b id="n">{n}</b>
        <button id="inc" onClick={() => { set(n + 1); set(n + 1) }}>+1</button>
        <button id="fn" onClick={() => { set(x => x + 1); set(x => x + 1) }}>+2</button>
        <button id="same" onClick={() => set(n)}>same</button></>
    }
    t.render(<App />); await t.step('mount')
    t.click('inc'); await t.step('value updates collapse')
    t.click('fn'); await t.step('function updates add up')
    t.click('same'); await t.step('same value bails out')
    t.click('same'); await t.step('same value again')
  },
  'useState: update during render': async t => {
    function App({ v }: { v: number }) {
      const [prev, setPrev] = useState(v), [dir, setDir] = useState('none')
      log('render', v, prev, dir)
      if (v !== prev) { setPrev(v); setDir(v > prev ? 'up' : 'down') }
      return <i>{dir}</i>
    }
    t.render(<App v={1} />); await t.step('mount')
    t.render(<App v={2} />); await t.step('up')
    t.render(<App v={0} />); await t.step('down')
  },
  'useState: too many renders throws': async t => {
    function App() { const [n, set] = useState(0); set(n + 1); return <i>{n}</i> }
    t.render(<App />); await t.step('mount')
  },
  'useReducer': async t => {
    const reducer = (s: number[], a: { t: string; v?: number }) => { log('reduce', a); return a.t === 'add' ? [...s, a.v!] : a.t === 'pop' ? s.slice(0, -1) : s }
    function App() {
      const [s, send] = useReducer(reducer, 2, n => { log('init', n); return Array.from({ length: n }, (_, i) => i) })
      log('render', s)
      return <><ul>{s.map(x => <li key={x}>{x}</li>)}</ul>
        <button id="add" onClick={() => { send({ t: 'add', v: 7 }); send({ t: 'add', v: 8 }) }} />
        <button id="pop" onClick={() => send({ t: 'pop' })} /><button id="nop" onClick={() => send({ t: 'nop' })} /></>
    }
    t.render(<App />); await t.step('mount')
    t.click('add'); await t.step('add'); t.click('pop'); await t.step('pop'); t.click('nop'); await t.step('nop')
  },
  'useMemo and useCallback': async t => {
    const seen = new Set<unknown>()
    const Child = memo(({ f, v }: { f: () => void; v: object }) => { log('child', seen.has(f), seen.has(v)); seen.add(f); seen.add(v); return <button id="c" onClick={f}>c</button> })
    function App({ a, b }: { a: number; b: number }) {
      const v = useMemo(() => { log('compute', a); return { a } }, [a])
      const f = useCallback(() => log('called with', a), [a])
      return <div title={String(b)}><Child f={f} v={v} />{b}</div>
    }
    t.render(<App a={1} b={1} />); await t.step('mount')
    t.render(<App a={1} b={2} />); await t.step('unrelated prop'); t.click('c')
    t.render(<App a={2} b={2} />); await t.step('dependency'); t.click('c'); await t.step('click')
  },
  'useRef keeps its object': async t => {
    let first: unknown
    function App({ v }: { v: number }) { const r = useRef(0); first ??= r; r.current++; log(first === r, r.current); return <i>{v}</i> }
    t.render(<App v={1} />); await t.step('mount'); t.render(<App v={2} />); await t.step('update')
  },
  'useContext': async t => {
    const C = createContext('default')
    const Leaf = memo(({ id }: { id: string }) => { const v = useContext(C); log('leaf', id, v); return <i id={id}>{v}</i> })
    const Wall = memo(({ children }: any) => { log('wall'); return <p>{children}</p> })
    const Use = ({ on }: { on: boolean }) => <em>{on ? React.use(C) : 'off'}</em>
    const tree = <Wall><Leaf id="a" /><C value="inner"><Leaf id="b" /></C></Wall>
    const App = ({ v }: { v: string }) => <><Leaf id="c" /><C.Provider value={v}>{tree}<Use on={v !== 'one'} /><C.Consumer>{x => <u>{x}</u>}</C.Consumer></C.Provider></>
    t.render(<App v="one" />); await t.step('mount')
    t.render(<App v="two" />); await t.step('changed value passes memo')
    t.render(<App v="two" />); await t.step('same value')
  },
  'class contextType': async t => {
    const C = createContext('d')
    class K extends Component { static contextType = C; declare context: string; render() { log('k', this.context); return <i>{this.context}</i> } }
    t.render(<C value="1"><K /></C>); await t.step('mount'); t.render(<C value="2"><K /></C>); await t.step('update')
  },
  'useId': async t => {
    const Field = ({ l }: { l: string }) => { const id = useId(), second = useId(); log(id === second); return <><label htmlFor={id}>{l}</label><input id={id} aria-describedby={second} /></> }
    t.render(<><Field l="a" /><div><Field l="b" /></div></>); await t.step('mount')
    t.render(<><Field l="a" /><div><Field l="b" /></div><Field l="c" /></>); await t.step('stable, and unique for new ones')
  },
  'useId: identifierPrefix': async t => {
    const F = () => <i id={useId()} />
    const box = t.box('two'), root = t.newRoot(box, { identifierPrefix: 'app-' })
    root.render(<F />); await t.step('mount'); root.unmount(); await t.step('unmount')
  },
  'useInsertionEffect, useLayoutEffect, useEffect order': async t => {
    function C({ id, v, children }: any) {
      useInsertionEffect(() => { log('insertion', id, v); return () => log('insertion cleanup', id, v) }, [v])
      useLayoutEffect(() => { log('layout', id, v, t.container.textContent); return () => log('layout cleanup', id, v) }, [v])
      useEffect(() => { log('effect', id, v); return () => log('effect cleanup', id, v) }, [v])
      log('render', id, v)
      return <div>{v}{children}</div>
    }
    const App = ({ v }: { v: number }) => <C id="parent" v={v}><C id="a" v={v} /><C id="b" v={0} /></C>
    t.render(<App v={1} />); await t.step('mount'); t.render(<App v={2} />); await t.step('update'); t.render(null); await t.step('unmount')
  },
  'useEffectEvent': async t => {
    function App({ room, theme }: { room: string; theme: string }) {
      const onConnect = useEffectEvent((r: string) => log('connected', r, theme))
      useEffect(() => { onConnect(room); return () => log('disconnect', room) }, [room])
      return <i>{room}{theme}</i>
    }
    t.render(<App room="a" theme="dark" />); await t.step('mount')
    t.render(<App room="a" theme="light" />); await t.step('theme does not reconnect')
    t.render(<App room="b" theme="light" />); await t.step('room does')
  },
  'useDebugValue': async t => {
    const useX = () => { const [x] = useState(1); useDebugValue(x, v => 'x' + v); return x }
    const App = () => <i>{useX()}</i>
    t.render(<App />); await t.step('mount')
  },
  'useSyncExternalStore': async t => {
    let v = 0; const subs = new Set<() => void>()
    const store = { set(n: number) { v = n; subs.forEach(f => f()) }, sub(f: () => void) { log('subscribe'); subs.add(f); return () => { log('unsubscribe'); subs.delete(f) } } }
    const App = ({ k }: { k: string }) => { const x = useSyncExternalStore(store.sub, () => v); log('render', k, x); return <i>{x}</i> }
    t.render(<App k="1" />); await t.step('mount')
    store.set(1); t.snap('store updates are sync only after a microtask'); await t.step('update')
    store.set(1); await t.step('same snapshot')
    t.render(<App k="2" />); await t.step('rerender keeps the subscription')
    t.render(null); await t.step('unmount'); log('left', subs.size)
  },
  'useSyncExternalStore: no tearing in a transition': async t => {
    let v = 0; const subs = new Set<() => void>()
    const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
    const Read = ({ id }: { id: string }) => {
      const x = useSyncExternalStore(sub, () => v); log('read', id, x)
      const end = performance.now() + 12; while (performance.now() < end);
      return <i id={id}>{x}</i>
    }
    function App() {
      const [on, set] = useState(false), [, start] = useTransition()
      useLayoutEffect(() => { if (on) log('committed', t.container.textContent) })
      return <><button id="go" onClick={() => start(() => set(true))} />{on && ['a', 'b', 'c', 'd'].map(k => <Read key={k} id={k} />)}</>
    }
    t.render(<App />); await t.step('mount')
    t.click('go'); await new Promise(r => setTimeout(r, 0)); v = 1; subs.forEach(f => f())
    await settle(100); const ids = ['a', 'b', 'c', 'd'].map(k => t.$(k).textContent); host(() => log('all equal', new Set(ids).size === 1, ids))
    function host(f: () => void) { while (LOG().some(l => l.startsWith('read'))) LOG().splice(LOG().findIndex(l => l.startsWith('read')), 1); f() }
    await t.step('settled')
  },
  'useTransition': async t => {
    function App() {
      const [tab, set] = useState('a'), [pending, start] = useTransition()
      log('render', tab, pending)
      return <><button id="go" onClick={() => { start(() => { log('action'); set('b') }); log('after start') }}>{pending ? 'pending' : 'idle'}</button><i>{tab}</i></>
    }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('done')
  },
  'useTransition: async action': async t => {
    const d = deferred()
    function App() {
      const [v, set] = useState(0), [pending, start] = useTransition()
      log('render', v, pending)
      return <><button id="go" onClick={() => start(async () => { set(1); await d.promise; start(() => set(2)) })}>{String(pending)}</button>{v}</>
    }
    t.render(<App />); await t.step('mount'); t.click('go'); await t.step('waiting'); d.resolve(); await t.step('done')
  },
  'urgent update interrupts a transition': async t => {
    const Slow = memo(({ v }: { v: number }) => { const end = performance.now() + 8; while (performance.now() < end); return <li>{v}</li> })
    const shown: string[] = []
    function App() {
      const [text, setText] = useState(''), [list, setList] = useState(0), [, start] = useTransition()
      useLayoutEffect(() => { const s = `${text}/${list}`; if (shown.at(-1) !== s) shown.push(s) })
      return <><button id="a" onClick={() => { setText('a'); start(() => setList(1)) }} /><button id="b" onClick={() => { setText('ab'); start(() => setList(2)) }} />{text}<ul>{Array.from({ length: 6 }, (_, i) => <Slow key={i} v={list} />)}</ul></>
    }
    t.render(<App />); await settle(80); await t.step('mount')
    t.click('a'); await new Promise(r => setTimeout(r, 0)); t.click('b'); await settle(200); log(shown); await t.step('committed states')
  },
  'useDeferredValue': async t => {
    const List = memo(({ q }: { q: string }) => { log('list', q); return <p>{q}</p> })
    function App() { const [q, set] = useState(''), d = useDeferredValue(q); log('render', q, d); return <><button id="go" onClick={() => set('x')} /><List q={d} />{q !== d ? 'stale' : 'fresh'}</> }
    t.render(<App />); await t.step('mount'); t.click('go'); t.snap('right after'); await t.step('caught up')
  },
  'useDeferredValue: initial value': async t => {
    const App = () => { const d = useDeferredValue('final', 'first'); log('render', d); return <i>{d}</i> }
    t.render(<App />); await t.step('mount')
  },
  'startTransition outside components': async t => {
    let set!: (n: number) => void
    const App = () => { const [n, s] = useState(0); set = s; log('render', n); return <i>{n}</i> }
    t.render(<App />); await t.step('mount'); React.startTransition(() => set(1)); t.snap('not yet'); await t.step('done')
  },
  'React.cache and use(context) in a loop': async t => {
    const C = createContext(1)
    const f = React.cache((x: number) => { log('cache miss', x); return { x } })
    const App = () => { let s = 0; for (let i = 0; i < 2; i++) s += React.use(C); log(f(1) === f(1)); return <i>{s}</i> }
    t.render(<App />); await t.step('mount')
  },
  'hooks in a different order throw': async t => {
    function App({ on }: { on: boolean }) { if (on) useState(0); useEffect(() => {}); return <i /> }
    t.render(<App on={false} />); await t.step('mount'); t.render(<App on />); await t.step('changed')
  },
  'batching: event handler, timer, promise': async t => {
    function App() {
      const [a, setA] = useState(0), [b, setB] = useState(0); log('render', a, b)
      const both = () => { setA(x => x + 1); log('between'); setB(x => x + 1); log('text', t.$('out').textContent) }
      return <><i id="out">{a},{b}</i><button id="ev" onClick={both} /><button id="timer" onClick={() => setTimeout(both)} /><button id="promise" onClick={() => Promise.resolve().then(both)} /></>
    }
    t.render(<App />); await t.step('mount')
    for (const k of ['ev', 'timer', 'promise']) { t.click(k); t.snap(k + ' sync'); await t.step(k) }
  },
  'discrete events flush before the next microtask checkpoint ends': async t => {
    function App() { const [n, s] = useState(0); return <button id="b" onClick={() => s(n + 1)}>{n}</button> }
    t.render(<App />); await t.step('mount')
    t.click('b'); t.snap('sync'); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); t.snap('after microtasks')
    t.click('b'); t.click('b'); await t.step('two clicks')
  },
  'flushSync': async t => {
    function App() {
      const [n, set] = useState(0)
      useLayoutEffect(() => { log('layout', n) }); useEffect(() => { log('effect', n) })
      return <button id="b" onClick={() => { log('returned', flushSync(() => { set(1); set(2); return 'v' })); log(t.$('b').textContent); set(3); log(t.$('b').textContent) }}>{n}</button>
    }
    t.render(<App />); await t.step('mount'); t.click('b'); t.snap('sync'); await t.step('after')
    flushSync(() => t.render(<b>root</b>)); t.snap('flushSync render on the root')
  },
  'flushSync inside an effect': async t => {
    function App() { const [n, s] = useState(0); useLayoutEffect(() => { if (n === 0) { flushSync(() => s(1)); log('still', t.container.textContent) } }, [n]); return <i>{n}</i> }
    t.render(<App />); await t.step('mount')
  },
  'updates in effects': async t => {
    function App() {
      const [n, set] = useState(0); log('render', n)
      useLayoutEffect(() => { if (n === 0) set(1); log('layout', n) }, [n]); useEffect(() => { if (n === 1) set(2); log('effect', n) }, [n])
      return <i>{n}</i>
    }
    t.render(<App />); await t.step('mount')
  },
  'endless layout updates throw': async t => {
    function App() { const [n, s] = useState(0); useLayoutEffect(() => { s(n + 1) }); return <i>x</i> }
    t.render(<App />); await t.step('mount')
  },
  'set state after unmount is ignored': async t => {
    let set!: (n: number) => void
    const App = () => { const [n, s] = useState(0); set = s; log('render'); return <i>{n}</i> }
    t.render(<App />); await t.step('mount'); t.render(null); await t.step('gone'); set(1); await t.step('after')
  },
  'StrictMode': async t => {
    function C({ v }: { v: number }) {
      const [s] = useState(() => { log('init'); return 0 }); useMemo(() => log('memo', v), [v]); const r = useRef(0); r.current++
      useReducer((x: number) => x, 0, () => { log('reducer init'); return 0 })
      useInsertionEffect(() => { log('insertion'); return () => log('insertion cleanup') }, [])
      useLayoutEffect(() => { log('layout', v); return () => log('layout cleanup', v) }, [v])
      useEffect(() => { log('effect', v); return () => log('effect cleanup', v) }, [v])
      log('render', v, r.current)
      return <i ref={el => { log('ref', el); return () => log('ref cleanup') }}>{v}{s}</i>
    }
    class K extends Component { constructor(p: object) { super(p); log('ctor') } componentDidMount() { log('did mount') } componentWillUnmount() { log('will unmount') } render() { log('class render'); return null } }
    const App = ({ v, more }: { v: number; more?: boolean }) => <StrictMode><C v={v} /><K />{more && <C v={9} />}</StrictMode>
    t.render(<App v={1} />); await t.step('mount'); t.render(<App v={2} />); await t.step('update')
    t.render(<App v={2} more />); await t.step('late child'); t.render(null); await t.step('unmount')
  },
  'StrictMode: updater functions run twice': async t => {
    function App() { const [n, s] = useState(0); return <button id="b" onClick={() => s(x => { log('updater', x); return x + 1 })}>{n}</button> }
    t.render(<StrictMode><App /></StrictMode>); await t.step('mount'); t.click('b'); await t.step('click')
  },
}
const LOG = () => (globalThis as any).__compat.log as string[]
