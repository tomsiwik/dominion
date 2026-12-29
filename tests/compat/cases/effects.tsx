import { useState, useEffect, useLayoutEffect, Component, Fragment, Profiler, PureComponent, createElement } from 'react'
import { log, settle, type Cases } from '../harness/case.ts'

const Fx = ({ id, v = 0, children }: any) => {
  useLayoutEffect(() => { log('layout', id, v); return () => log('layout cleanup', id, v) }, [id, v])
  useEffect(() => { log('effect', id, v); return () => log('effect cleanup', id, v) }, [id, v])
  return <div data-id={id}>{children}</div>
}
class Life extends Component<any, any> {
  state = { n: 0 }
  constructor(p: any) { super(p); log('ctor', p.id) }
  static getDerivedStateFromProps(p: any, s: any) { log('gdsfp', p.v, s.n); return null }
  shouldComponentUpdate(p: any, s: any) { log('scu', p.v, s.n); return p.v !== 'skip' }
  getSnapshotBeforeUpdate(p: any) { log('snapshot', p.v); return 'snap' }
  componentDidMount() { log('did mount', this.props.id) }
  componentDidUpdate(p: any, s: any, snap: any) { log('did update', p.v, s.n, snap) }
  componentWillUnmount() { log('will unmount', this.props.id) }
  render() { log('render', this.props.id); return <button id={this.props.id} onClick={() => this.setState((s: any) => ({ n: s.n + 1 }), () => log('set state callback'))}>{this.props.v}{this.state.n}</button> }
}

export const cases: Cases = {
  'order across siblings, parents and removal': async t => {
    const App = ({ v, b = true }: any) => <Fx id="root" v={v}><Fx id="a" v={v}><Fx id="a1" /></Fx>{b && <Fx id="b" v={v}><Fx id="b1" /></Fx>}</Fx>
    t.render(<App v={1} />); await t.step('mount'); t.render(<App v={2} />); await t.step('update')
    t.render(<App v={2} b={false} />); await t.step('remove b'); t.render(<App v={3} />); await t.step('add b and update')
  },
  'dependencies': async t => {
    function App({ a, b }: any) {
      useEffect(() => { log('always'); return () => log('always cleanup') }); useEffect(() => { log('once'); return () => log('once cleanup') }, [])
      useEffect(() => { log('a', a); return () => log('a cleanup', a) }, [a]); useEffect(() => { log('NaN') }, [NaN, -0 * b])
      return null
    }
    t.render(<App a={1} b={1} />); await t.step('mount'); t.render(<App a={1} b={2} />); await t.step('b'); t.render(<App a={2} b={-1} />); await t.step('a and the sign of zero')
  },
  'layout effects see the DOM before passive ones': async t => {
    const App = ({ v }: any) => { useEffect(() => log('passive sees', t.container.textContent)); useLayoutEffect(() => log('layout sees', t.container.textContent)); return <i>{v}</i> }
    t.render(<App v="a" />); await t.step('mount'); t.render(<App v="b" />); await t.step('update')
  },
  'key change remounts': async t => {
    t.render(<Fx key="1" id="x" />); await t.step('mount'); t.render(<Fx key="2" id="x" />); await t.step('new key')
  },
  'type change remounts': async t => {
    const A = () => <Fx id="a"><i /></Fx>, B = () => <Fx id="b"><i /></Fx>
    t.render(<p><A /></p>); await t.step('mount'); t.render(<p><B /></p>); await t.step('other type'); t.render(<div><B /></div>); await t.step('other host parent')
  },
  'class lifecycle': async t => {
    t.render(<Life id="k" v="1" />); await t.step('mount'); t.render(<Life id="k" v="2" />); await t.step('update')
    t.click('k'); await t.step('set state'); t.render(<Life id="k" v="skip" />); await t.step('skipped'); t.render(null); await t.step('unmount')
  },
  'forceUpdate, PureComponent and defaultProps': async t => {
    let k!: Pure
    class Pure extends PureComponent<any> { static defaultProps = { d: 'default' }; n = 0; render() { k = this; log('render'); return <i>{this.props.d}{this.n}</i> } }
    t.render(<Pure a={1} />); await t.step('mount'); t.render(<Pure a={1} />); await t.step('same props'); t.render(<Pure a={2} d="own" />); await t.step('new props')
    k.n = 5; k.forceUpdate(() => log('forced')); await t.step('forceUpdate')
  },
  'passive effects flush before the next render': async t => {
    let set!: (n: number) => void
    const App = () => { const [n, s] = useState(0); set = s; log('render', n); useEffect(() => { log('effect', n); return () => log('cleanup', n) }, [n]); return <i>{n}</i> }
    t.render(<App />); await settle(); set(1); await Promise.resolve(); set(2); await t.step('done')
  },
  'Profiler reports phases': async t => {
    const App = ({ v }: any) => <Profiler id="p" onRender={(id, phase, a, b) => log(id, phase, a >= 0, b >= 0)}><i>{v}</i></Profiler>
    t.render(<App v={1} />); await t.step('mount'); t.render(<App v={2} />); await t.step('update')
  },
  'two roots': async t => {
    const box = t.box('second'), two = t.newRoot(box)
    t.render(<Fx id="one" />); two.render(<Fx id="two" />); await t.step('both'); two.unmount(); t.snap('unmount is sync'); await t.step('one left')
    try { two.render(<i />) } catch (e) { log('threw', e) }
  },
  'root render: replace, null, and existing content': async t => {
    const box = t.box('second'); box.appendChild(document.createElement('hr')); const root = t.newRoot(box)
    t.snap('before'); root.render('text'); await t.step('cleared'); root.render([<i key="1" />, 'x', 5, null, true, undefined]); await t.step('array'); root.render(null); await t.step('null')
    root.unmount()
  },
  'nested unmount cleans up every kind': async t => {
    t.render(<Fx id="o"><Life id="k" v="1" /><Fragment><Fx id="i" /></Fragment><p ref={el => { log('ref', el) }} /></Fx>); await t.step('mount'); t.render(createElement('b')); await t.step('replaced')
  },
}
