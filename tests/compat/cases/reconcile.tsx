import { useState, useEffect, Fragment, Children, cloneElement, memo, isValidElement } from 'react'
import { log, type Cases } from '../harness/case.ts'

const Row = ({ k }: { k: string }) => {
  const [born] = useState(() => k + '!')
  useEffect(() => { log('+', k); return () => log('-', k) }, [k])
  return <li id={k}>{born}</li>
}
const List = ({ ks }: { ks: string }) => <ul>{[...ks].map(k => <Row key={k} k={k} />)}</ul>

export const cases: Cases = {
  'keyed moves keep state and elements': async t => {
    t.render(<List ks="abcde" />); await t.step('mount')
    const el = t.$('c')
    for (const ks of ['edcba', 'aebdc', 'cab', 'xcyabz', 'z', '', 'abc', 'bca', 'dabc', 'acd']) { t.render(<List ks={ks} />); await t.step(ks || 'empty'); if (ks.includes('c') && ks < 'e' && el.parentNode) log('same element', el === t.$('c')) }
  },
  'keyed shuffles': async t => {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
    const shuffle = (a: string[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
    for (let i = 0; i < 25; i++) { t.render(<List ks={shuffle([...'abcdefghij'].filter(() => rnd() > .3)).join('')} />); await t.step('shuffle ' + i) }
  },
  'keyed fragments move together': async t => {
    const App = ({ ks }: { ks: string }) => <dl>{[...ks].map(k => <Fragment key={k}><dt id={'t' + k}>{k}</dt><dd>{k + k}</dd></Fragment>)}</dl>
    for (const ks of ['abc', 'cab', 'ca', 'adc']) { t.render(<App ks={ks} />); await t.step(ks) }
  },
  'moves of components with several or no elements': async t => {
    const Many = ({ k, n }: any) => <>{Array.from({ length: n }, (_, i) => <i key={i}>{k}{i}</i>)}</>
    for (const s of ['a0b2c1', 'c1a0b2', 'b3c0a1', 'a2b0c2']) { t.render(<div>{s.match(/../g)!.map(x => <Many key={x[0]} k={x[0]} n={+x[1]} />)}<b /></div>); await t.step(s) }
  },
  'insert before existing siblings': async t => {
    const App = ({ a, b }: any) => <div>{a && <i>a</i>}text{b ? <><b>1</b><b>2</b></> : null}<u>end</u></div>
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]) { t.render(<App a={!!a} b={!!b} />); await t.step(`${a}${b}`) }
  },
  'text nodes': async t => {
    const App = ({ v }: any) => <p>a{v}b{' '}{1}{2}{''}{[v, 'z']}</p>
    for (const v of ['x', 'y', '', null, 0, false, 12n, 'é😀\u00a0']) { t.render(<App v={v} />); await t.step(String(v)) }
  },
  'text swapped with elements': async t => {
    for (const c of ['one', <i key="i">two</i>, 'three', ['a', 'b'], [<b key="b" />, 'c'], 4, null, 'end']) { t.render(<p>{c}</p>); await t.step(JSON.stringify(c) ?? 'none') }
  },
  'implicit keys: fragment, array and single child': async t => {
    const S = () => { useEffect(() => { log('mount'); return () => log('unmount') }, []); return <i /> }
    t.render(<S />); await t.step('single'); t.render(<><S /></>); await t.step('fragment'); t.render([<S key="a" />]); await t.step('array'); t.render(<><S key="a" /></>); await t.step('keyed in fragment'); t.render(<div><><S /></><p /></div>); await t.step('nested')
  },
  'conditional siblings keep position state': async t => {
    const S = ({ n }: any) => { const [s] = useState(n); return <i>{s}</i> }
    t.render(<>{true && <S n="1" />}<S n="2" /></>); await t.step('both'); t.render(<>{false && <S n="1" />}<S n="3" /></>); await t.step('first gone')
  },
  'memo': async t => {
    const A = memo(({ v }: any) => { log('a'); return <i>{v.x}</i> }), B = memo(({ v }: any) => { log('b'); return <i>{v.x}</i> }, (p, n) => { log('compare'); return p.v.x === n.v.x })
    t.render(<><A v={{ x: 1 }} /><B v={{ x: 1 }} /></>); await t.step('mount'); t.render(<><A v={{ x: 1 }} /><B v={{ x: 1 }} /></>); await t.step('equal'); t.render(<><A v={{ x: 2 }} /><B v={{ x: 2 }} /></>); await t.step('changed')
  },
  'same element object bails out': async t => {
    const C = () => { log('child'); return <i /> }, child = <C />
    const App = () => { const [n, s] = useState(0); log('app', n); return <button id="b" onClick={() => s(n + 1)}>{n}{child}</button> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('click')
  },
  'Children and cloneElement': async t => {
    const L = ({ children }: any) => { log(Children.count(children), Children.toArray(children).length); return <ul>{Children.map(children, (c, i) => isValidElement(c) ? cloneElement(c as any, { title: i }) : <b>{c}</b>)}</ul> }
    t.render(<L><li key="x">1</li>text{null}{[<li key="y">2</li>]}</L>); await t.step('mount')
  },
  'iterables and generators as children': async t => {
    t.render(<p>{new Set(['a', 'b'])}{new Map([['k', 1]]).values()}</p>); await t.step('mount')
  },
  'objects as children throw': async t => {
    t.render(<p>{{ a: 1 } as any}</p>); await t.step('mount')
  },
  'invalid element types throw': async t => {
    const X = undefined as any; t.render(<X />); await t.step('mount')
  },
  'large list update': async t => {
    const App = ({ n, on }: any) => <ol>{Array.from({ length: 300 }, (_, i) => <li key={i} className={i === on ? 'on' : undefined}>{i * n}</li>)}</ol>
    t.render(<App n={1} on={3} />); await t.step('mount'); t.render(<App n={1} on={200} />); await t.step('select'); t.render(<App n={2} on={200} />); await t.step('every row'); t.render(<ol />); await t.step('clear')
  },
}
