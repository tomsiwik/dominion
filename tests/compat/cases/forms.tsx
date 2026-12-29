import { useState } from 'react'
import { log, type Cases } from '../harness/case.ts'

export const cases: Cases = {
  'controlled input': async t => {
    function App() { const [v, s] = useState('a'); log('render', v); return <><input id="i" value={v} onChange={e => { log('change', e.target.value, e.type); s(e.target.value.toUpperCase()) }} onInput={() => log('input')} /><button id="r" onClick={() => s('reset')} /></> }
    t.render(<App />); await t.step('mount'); t.type('i', 'ab'); await t.step('typed'); t.click('r'); await t.step('set from outside')
  },
  'controlled input that refuses changes': async t => {
    t.render(<input id="i" value="fixed" onChange={() => log('change')} />); await t.step('mount'); t.type('i', 'other'); t.snap('sync'); await t.step('restored')
  },
  'uncontrolled input': async t => {
    const App = ({ d }: any) => <input id="i" defaultValue={d} onChange={e => log('change', e.target.value)} />
    t.render(<App d="a" />); await t.step('mount'); t.type('i', 'typed'); await t.step('typed'); t.render(<App d="b" />); await t.step('new default is ignored')
  },
  'change fires once per value': async t => {
    t.render(<input id="i" defaultValue="a" onChange={() => log('change')} />); await t.step('mount'); t.type('i', 'b'); t.fire('i', 'input'); t.fire('i', 'change'); await t.step('one change')
  },
  'checkbox': async t => {
    function App() { const [c, s] = useState(false); return <><input type="checkbox" id="c" checked={c} onChange={e => { log('change', e.target.checked); s(e.target.checked) }} /><input type="checkbox" id="d" defaultChecked onChange={e => log('d', e.target.checked)} /><input type="checkbox" id="f" checked readOnly onClick={() => log('f click')} />{String(c)}</> }
    t.render(<App />); await t.step('mount'); t.click('c'); await t.step('on'); t.click('c'); await t.step('off'); t.click('d'); await t.step('uncontrolled'); t.click('f'); await t.step('fixed')
  },
  'checkbox: preventDefault in onClick': async t => {
    t.render(<input type="checkbox" id="c" onClick={e => { log('click', e.currentTarget.checked); e.preventDefault() }} onChange={() => log('change')} />); await t.step('mount'); t.click('c'); await t.step('click')
  },
  'radio group': async t => {
    function App() { const [v, s] = useState('a'); return <>{['a', 'b', 'c'].map(x => <input key={x} type="radio" name="g" id={x} value={x} checked={v === x} onChange={e => { log('change', e.target.value); s(e.target.value) }} />)}{v}</> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('b'); t.click('b'); await t.step('b again'); t.click('c'); await t.step('c')
  },
  'label activates its input': async t => {
    t.render(<><label id="l"><input type="checkbox" id="c" onChange={e => log('change', e.target.checked)} />x</label><label id="m" htmlFor="d">y</label><input type="checkbox" id="d" onChange={e => log('d', e.target.checked)} /></>)
    await t.step('mount'); t.click('l'); await t.step('wrapping'); t.click('m'); await t.step('htmlFor')
  },
  'select': async t => {
    function App() { const [v, s] = useState('b'); return <><select id="s" value={v} onChange={e => { log('change', e.target.value); s(e.target.value) }}>{['a', 'b', 'c'].map(x => <option key={x} value={x}>{x}!</option>)}</select>{v}</> }
    t.render(<App />); await t.step('mount'); t.select('s', 'c'); await t.step('c')
  },
  'select: default, multiple, refused and late options': async t => {
    const App = ({ more }: any) => <><select id="d" defaultValue="2"><option>1</option><option>2</option></select><select id="m" multiple value={['a', 'c']} onChange={() => log('m')}><option>a</option><optgroup label="g"><option>b</option><option>c</option></optgroup></select><select id="l" value="z" onChange={() => log('l')}><option>y</option>{more && <option>z</option>}</select></>
    t.render(<App />); await t.step('mount'); t.select('m', 'b'); await t.step('refused'); t.render(<App more />); await t.step('late option'); t.select('d', '1'); await t.step('uncontrolled')
  },
  'textarea': async t => {
    function App() { const [v, s] = useState('one\ntwo'); return <><textarea id="t" value={v} onChange={e => { log('change', e.target.value); s(e.target.value) }} /><textarea id="u" defaultValue="d" />{v.length}</> }
    t.render(<App />); await t.step('mount'); t.type('t', 'x'); await t.step('typed'); t.type('u', 'free'); await t.step('uncontrolled')
  },
  'input types and value formats': async t => {
    const App = ({ v }: any) => <><input id="n" type="number" value={v} onChange={() => {}} /><input id="p" type="password" defaultValue="s" /><input id="r" type="range" min="0" max="10" step="any" value={v} readOnly /><input id="e" value={v ?? ''} onChange={() => {}} /><button type="submit" value={v} /></>
    for (const v of [1, 2.5, 0]) { t.render(<App v={v} />); await t.step(String(v)) }
  },
  'switching from uncontrolled to controlled': async t => {
    t.render(<input id="i" onChange={() => {}} />); await t.step('un'); t.type('i', 'mine'); await t.step('typed'); t.render(<input id="i" value="theirs" onChange={() => {}} />); await t.step('controlled'); t.render(<input id="i" value={null as any} onChange={() => {}} />); await t.step('null')
  },
  'form reset and submit events': async t => {
    t.render(<form id="f" onSubmit={e => { e.preventDefault(); log('submit', (e.nativeEvent as any).submitter) }} onReset={() => log('reset')}><input id="i" defaultValue="d" /><button id="s" name="k" value="v">go</button><button id="b" type="button">no</button><button id="r" type="reset">r</button></form>)
    await t.step('mount'); t.type('i', 'x'); t.click('b'); await t.step('button'); t.click('s'); await t.step('submit'); t.click('r'); await t.step('reset')
  },
}
