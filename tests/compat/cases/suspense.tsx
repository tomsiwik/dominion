import * as React from 'react'
import { useState, useEffect, useLayoutEffect, Suspense, lazy, use, Activity, Component, useTransition, useDeferredValue, startTransition } from 'react'
import { log, deferred, type Cases } from '../harness/case.ts'

const Fx = ({ id, children }: any) => {
  useLayoutEffect(() => { log('layout', id); return () => log('layout cleanup', id) }, [id]); useEffect(() => { log('effect', id); return () => log('effect cleanup', id) }, [id])
  return <div id={id} ref={el => { log('ref', id, el) }}>{children}</div>
}
class Boundary extends Component<any, any> { state = { e: null as any }; static getDerivedStateFromError(e: Error) { return { e } } render() { return this.state.e ? <b>caught {this.state.e.message}</b> : this.props.children } }
/** Reveals of suspended content are throttled by React to one per 300 ms. */
const REVEAL = 700

export const cases: Cases = {
  'use(promise)': async t => {
    const d = deferred<string>()
    const Read = () => { log('read'); const v = use(d.promise); log('got', v); return <Fx id="in">{v}</Fx> }
    t.render(<Suspense fallback={<Fx id="fb">wait</Fx>}><Fx id="sib">sibling</Fx><Read /></Suspense>); await t.step('fallback')
    d.resolve('data'); await t.step('content', REVEAL)
  },
  'use(promise): rejection reaches the boundary': async t => {
    const d = deferred<string>(); const Read = () => <i>{use(d.promise)}</i>
    t.render(<Boundary><Suspense fallback="wait"><Read /></Suspense></Boundary>); await t.step('fallback'); d.reject(new Error('no')); await t.step('caught', REVEAL)
  },
  'use(promise) already resolved': async t => {
    const p = Promise.resolve('now'); await p; const Read = () => <i>{use(p)}</i>
    t.render(<Suspense fallback={<Fx id="fb" />}><Read /></Suspense>); await t.step('content', REVEAL)
  },
  'lazy': async t => {
    const d = deferred<any>(); const L = lazy(() => { log('import'); return d.promise })
    const App = ({ v }: any) => <Suspense fallback={<i>loading</i>}><L v={v} /></Suspense>
    t.render(<App v={1} />); await t.step('fallback'); t.render(<App v={2} />); await t.step('still')
    d.resolve({ default: ({ v }: any) => <p>loaded {v}</p> }); await t.step('content', REVEAL); t.render(<App v={3} />); await t.step('update')
  },
  'lazy: failed import': async t => {
    const L = lazy(() => Promise.reject(new Error('404')))
    t.render(<Boundary><Suspense fallback="loading"><L /></Suspense></Boundary>); await t.step('caught', REVEAL)
  },
  'suspending again hides content and keeps its state': async t => {
    const ds: any = { a: Promise.resolve('A') }; let b = deferred<string>(); ds.b = b.promise
    const Read = ({ k }: any) => <i id="r">{use<string>(ds[k])}</i>
    const Count = () => { const [n, s] = useState(0); return <button id="c" onClick={() => s(n + 1)} style={{ display: 'flex', color: 'red' }}>{n}</button> }
    const App = ({ k }: any) => <Suspense fallback={<em>wait</em>}><Fx id="fx" />text<Count /><Read k={k} /></Suspense>
    t.render(<App k="a" />); await t.step('mount', REVEAL); t.click('c'); await t.step('count')
    t.render(<App k="b" />); await t.step('hidden'); b.resolve('B'); await t.step('back', REVEAL)
  },
  'transition keeps old content': async t => {
    const b = deferred<string>(), ds: any = { a: Promise.resolve('A'), b: b.promise }
    const Read = ({ k }: any) => <i>{use<string>(ds[k])}</i>
    function App() { const [k, s] = useState('a'), [p, start] = useTransition(); return <><button id="go" onClick={() => start(() => s('b'))}>{p ? 'pending' : 'idle'}</button><Suspense fallback="wait"><Read k={k} /></Suspense></> }
    t.render(<App />); await t.step('mount', REVEAL); t.click('go'); await t.step('old content, pending'); b.resolve('B'); await t.step('new', REVEAL)
  },
  'deferred value keeps old content': async t => {
    const b = deferred<string>(), ds: any = { a: Promise.resolve('A'), b: b.promise }
    const Read = React.memo(({ k }: any) => <i>{use<string>(ds[k])}</i>)
    const App = ({ k }: any) => { const d = useDeferredValue(k); return <div className={d !== k ? 'stale' : ''}><Suspense fallback="wait"><Read k={d} /></Suspense></div> }
    t.render(<App k="a" />); await t.step('mount', REVEAL); t.render(<App k="b" />); await t.step('stale'); b.resolve('B'); await t.step('new', REVEAL)
  },
  'nested boundaries reveal from the outside in': async t => {
    const o = deferred<string>(), i = deferred<string>(); const Read = ({ p }: any) => <b>{use<string>(p)}</b>
    t.render(<Suspense fallback="outer"><Read p={o.promise} /><Suspense fallback="inner"><Read p={i.promise} /></Suspense></Suspense>); await t.step('outer')
    o.resolve('O'); await t.step('inner', REVEAL); i.resolve('I'); await t.step('all', REVEAL)
  },
  'siblings that suspend are both started': async t => {
    const d1 = deferred<string>(), d2 = deferred<string>(); const Read = ({ id, p }: any) => { log('start', id); return <b>{use<string>(p)}</b> }
    t.render(<Suspense fallback="w"><Read id="1" p={d1.promise} /><Read id="2" p={d2.promise} /></Suspense>); await t.step('both'); d2.resolve('2'); await t.step('one ready', REVEAL); d1.resolve('1'); await t.step('done', REVEAL)
  },
  'no boundary at the root': async t => {
    const d = deferred<string>(); const Read = () => <i>{use(d.promise)}</i>
    t.render(<Read />); await t.step('nothing'); d.resolve('x'); await t.step('content', REVEAL)
  },
  'removing a suspended boundary': async t => {
    const d = deferred<string>(); const Read = () => <i>{use(d.promise)}</i>
    t.render(<div><Suspense fallback={<Fx id="fb" />}><Fx id="s" /><Read /></Suspense></div>); await t.step('fallback'); t.render(<div />); await t.step('removed'); d.resolve('late'); await t.step('late', REVEAL)
  },
  'Activity': async t => {
    const C = () => { const [n, s] = useState(0); return <Fx id="a"><button id="c" onClick={() => s(n + 1)}>{n}</button></Fx> }
    const App = ({ m }: any) => <><Activity mode={m}><C />loose text<p style={{ display: 'grid' }}>p</p></Activity><hr /></>
    t.render(<App m="visible" />); await t.step('visible'); t.click('c'); await t.step('click'); t.render(<App m="hidden" />); await t.step('hidden'); t.click('c'); await t.step('update while hidden'); t.render(<App m="visible" />); await t.step('state kept')
  },
  'Activity: starts hidden': async t => {
    const App = ({ m }: any) => <Activity mode={m}><Fx id="a">x</Fx></Activity>
    t.render(<App m="hidden" />); await t.step('prerendered, no effects'); t.render(<App m="visible" />); await t.step('shown'); t.render(null); await t.step('gone')
  },
  'thrown promise (legacy protocol)': async t => {
    let v = ''; const d = deferred(); const Read = () => { if (!v) throw d.promise; return <i>{v}</i> }
    t.render(<Suspense fallback="w"><Read /></Suspense>); await t.step('fallback'); v = 'ok'; d.resolve(); await t.step('content', REVEAL)
  },
  'startTransition on the root': async t => {
    const d = deferred<string>(); const Read = () => <i>{use(d.promise)}</i>
    t.render(<Suspense fallback="w"><p>old</p></Suspense>); await t.step('mount'); startTransition(() => t.render(<Suspense fallback="w"><Read /></Suspense>)); await t.step('kept'); d.resolve('new'); await t.step('new', REVEAL)
  },
}
