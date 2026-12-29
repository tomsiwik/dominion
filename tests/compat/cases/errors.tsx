import { useState, useEffect, useLayoutEffect, Component, createContext, use } from 'react'
import { flushSync } from 'react-dom'
import { log, type Cases } from '../harness/case.ts'

class Boundary extends Component<any, any> {
  state = { e: null as any }
  static getDerivedStateFromError(e: Error) { log('derive', e); return { e } }
  componentDidCatch(e: Error, info: any) { log('didCatch', this.props.id ?? '', e, typeof info.componentStack) }
  render() { return this.state.e ? <button id={this.props.id ?? 'retry'} onClick={() => this.setState({ e: null })}>caught {this.state.e.message}</button> : this.props.children }
}
const Fx = ({ id }: any) => { useLayoutEffect(() => { log('layout', id); return () => log('layout cleanup', id) }); useEffect(() => { log('effect', id); return () => log('effect cleanup', id) }); return <i>{id}</i> }

export const cases: Cases = {
  'render error, then retry': async t => {
    let bad = true; const Bomb = () => { log('bomb'); if (bad) throw new Error('boom'); return <i>fine</i> }
    t.render(<Boundary><Fx id="sib" /><Bomb /></Boundary>); await t.step('caught'); bad = false; t.click('retry'); await t.step('retried')
  },
  'error on update removes mounted children': async t => {
    const Bomb = ({ on }: any) => { if (on) throw new Error('later'); return <i>ok</i> }
    const App = ({ on }: any) => <main><Boundary><Fx id="sib" /><Bomb on={on} /></Boundary><Fx id="outside" /></main>
    t.render(<App />); await t.step('mount'); t.render(<App on />); await t.step('caught')
  },
  'nearest boundary, and rethrow to the outer one': async t => {
    const Bomb = () => { throw new Error('inner') }
    class Rethrow extends Component<any> { static getDerivedStateFromError(e: Error) { throw new Error('re-' + e.message) } render() { return this.props.children } }
    t.render(<Boundary id="o"><Boundary id="i"><Bomb /></Boundary></Boundary>); await t.step('inner'); t.render(<Boundary key="2" id="o"><Rethrow><Bomb /></Rethrow></Boundary>); await t.step('outer')
  },
  'no boundary unmounts the root': async t => {
    const Bomb = ({ on }: any) => { if (on) throw new Error('fatal'); return <i>ok</i> }
    t.render(<><Fx id="a" /><Bomb /></>); await t.step('mount'); t.render(<><Fx id="a" /><Bomb on /></>); await t.step('gone'); t.render(<b>again</b>); await t.step('root still works')
  },
  'effect errors': async t => {
    const E = ({ k }: any) => { useEffect(() => { if (k === 'e') throw new Error('in effect'); return () => { if (k === 'c') throw new Error('in cleanup') } }, [k]); useLayoutEffect(() => { if (k === 'l') throw new Error('in layout') }, [k]); return <i>{k}</i> }
    for (const k of ['e', 'l', 'c']) { t.render(<Boundary key={k}><E k={k} /><Fx id="s" /></Boundary>); await t.step(k) }
    t.render(<Boundary key="z"><i /></Boundary>); await t.step('cleanup error on unmount')
  },
  'event handler errors are reported, not caught': async t => {
    function App() { const [n, s] = useState(0); return <div onClick={() => log('parent still runs')}><button id="b" onClick={() => { s(n + 1); throw new Error('in handler') }}>{n}</button></div> }
    t.render(<Boundary><App /></Boundary>); await t.step('mount'); t.click('b'); await t.step('click')
  },
  'thrown non-errors': async t => {
    const Bomb = ({ v }: any) => { throw v }
    class B extends Component<any, any> { state = { e: undefined as any, on: false }; static getDerivedStateFromError(e: any) { return { e, on: true } } render() { return this.state.on ? <i>{String(this.state.e)}</i> : this.props.children } }
    for (const v of ['str', null, 7]) { t.render(<B key={String(v)}><Bomb v={v} /></B>); await t.step(String(v)) }
  },
  'ref callback and lifecycle errors': async t => {
    class K extends Component { componentDidMount() { throw new Error('did mount') } render() { return <i /> } }
    t.render(<Boundary key="1"><p ref={() => { throw new Error('ref') }} /></Boundary>); await t.step('ref'); t.render(<Boundary key="2"><K /></Boundary>); await t.step('did mount')
  },
  'flushSync rethrows nothing but reports': async t => {
    const Bomb = () => { throw new Error('sync') }
    try { flushSync(() => t.render(<Bomb />)); log('returned') } catch (e) { log('threw', e) }
    await t.step('after')
  },
  'boundary without getDerivedStateFromError': async t => {
    class B extends Component<any, any> { state = { m: '' }; componentDidCatch(e: Error) { this.setState({ m: e.message }) } render() { log('b', this.state.m); return this.state.m ? <i>{this.state.m}</i> : this.props.children } }
    const Bomb = () => { throw new Error('old style') }
    t.render(<B><Bomb /></B>); await t.step('caught')
  },
  'context is right again after an error': async t => {
    const C = createContext('out'); const Bomb = () => { throw new Error('x') }; const Read = () => <u>{use(C)}</u>
    t.render(<><Boundary><C value="in"><Bomb /></C></Boundary><Read /></>); await t.step('mount')
  },
}
