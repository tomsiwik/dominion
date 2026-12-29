import { useState, useRef, useEffect, useLayoutEffect, useImperativeHandle, forwardRef, createRef, createContext, useContext, Fragment, Component, StrictMode } from 'react'
import { createPortal } from 'react-dom'
import { log, type Cases } from '../harness/case.ts'

export const cases: Cases = {
  'object refs': async t => {
    const r = createRef<any>(), r2 = createRef<any>()
    const App = ({ k }: any) => { useLayoutEffect(() => { log('layout', r.current, r2.current); return () => log('cleanup', r.current, r2.current) }); return <div>{k !== 'none' && <p id="p" ref={k === 'b' ? r2 : r} />}</div> }
    for (const k of ['a', 'b', 'none', 'a']) { t.render(<App k={k} />); await t.step(k); log(r.current, r2.current) }
  },
  'callback refs and cleanup': async t => {
    const stable = (el: any) => { log('stable', el) }, clean = (el: any) => { log('attach', el); return () => log('detach', el) }
    const App = ({ v }: any) => <><i id="s" ref={stable} title={v} /><i id="c" ref={clean} title={v} /><i id="n" ref={el => { log('new', v, el) }} /></>
    t.render(<App v="1" />); await t.step('mount'); t.render(<App v="2" />); await t.step('update'); t.render(null); await t.step('unmount')
  },
  'ref as a prop and forwardRef': async t => {
    const A = ({ ref, x }: any) => { log('has ref', !!ref); return <i id="a" ref={ref}>{x}</i> }, B = forwardRef<any, any>((p, ref) => <b id="b" ref={ref}>{p.x}</b>)
    const a = createRef<any>(), b = createRef<any>(); t.render(<><A ref={a} x="1" /><B ref={b} x="2" /><A x="3" /></>); await t.step('mount'); log(a.current, b.current); t.render(null); await t.step('unmount'); log(a.current, b.current)
  },
  'class refs': async t => {
    class K extends Component { hello() { return 'hi' } render() { return <i /> } }
    const r = createRef<K>(); t.render(<K ref={r} />); await t.step('mount'); log(r.current!.hello()); t.render(null); await t.step('gone'); log(r.current)
  },
  'useImperativeHandle': async t => {
    const Field = ({ ref, v }: any) => { const i = useRef<any>(null); useImperativeHandle(ref, () => { log('create', v); return { v, el: () => i.current } }, [v]); return <input id="i" ref={i} /> }
    const r = createRef<any>(); const App = ({ v }: any) => { useLayoutEffect(() => log('parent sees', r.current.v, r.current.el())); return <Field ref={r} v={v} /> }
    t.render(<App v={1} />); await t.step('mount'); t.render(<App v={1} />); await t.step('same'); t.render(<App v={2} />); await t.step('changed'); t.render(null); await t.step('gone'); log(r.current)
  },
  'refs are set before effects, across moves': async t => {
    const App = ({ ks }: any) => { useEffect(() => log('effect')); return <ul>{[...ks].map((k: string) => <li key={k} id={k} ref={el => { log(k, el) }} />)}</ul> }
    t.render(<App ks="ab" />); await t.step('mount'); t.render(<App ks="cba" />); await t.step('move')
  },
  'DOM methods on a ref': async t => {
    const r = createRef<any>()
    t.render(<section ref={r} className="one two" data-user-id="7"><p id="p">a<b className="x">b</b></p><input id="i" defaultValue="v" /></section>); await t.step('mount')
    const el = r.current, p = t.$('p')
    log(el.tagName, el.nodeName, el.className, el.id === '', el.textContent, el.children.length, el.firstChild, el.lastChild, p.nextSibling, p.parentNode, p.parentElement)
    log(el.querySelector('.x').textContent, el.querySelectorAll('p, input').length, el.contains(p), p.closest('section') === el, p.matches('section > p'), el.dataset.userId)
    log(el.classList.contains('two'), el.hasAttribute('class'), el.getAttribute('nope'), p.isConnected, p.ownerDocument === document, document.getElementById('p') === p)
    log(document.activeElement); t.$('i').focus(); log(document.activeElement); t.$('i').blur(); log(document.activeElement)
    log(typeof el.getBoundingClientRect().width, typeof el.offsetWidth, typeof el.scrollTop); el.classList.add('three'); el.setAttribute('title', 't'); await t.step('after mutation')
  },
  'fragment refs': async t => {
    const r = createRef<any>(); const App = ({ n }: any) => <div><Fragment ref={r}><i id="a" /><i id="b" />{n && <i id="c" />}</Fragment></div>
    t.render(<App />); await t.step('mount'); log(r.current && typeof r.current.addEventListener, typeof r.current?.focus)
    r.current?.addEventListener('click', (e: any) => log('fragment click', e.target)); t.click('b'); t.render(<App n />); await t.step('added child'); t.click('c'); t.render(null); await t.step('gone'); log(r.current)
  },
  'portal': async t => {
    const box = t.box('modal'), C = createContext('d'); const In = () => { const v = useContext(C); useEffect(() => { log('in'); return () => log('out') }, []); return <i id="in">{v}</i> }
    const App = ({ on, v }: any) => <C value={v}><p>app{on && createPortal(<><In />text</>, box, 'key')}</p></C>
    t.render(<App on v="1" />); await t.step('open'); t.render(<App on v="2" />); await t.step('context'); t.render(<App v="2" />); await t.step('closed')
  },
  'portal event bubbling follows React': async t => {
    const box = t.box('modal'); const on = (id: string) => ({ onClick: (e: any) => log('click', id, e.target, e.currentTarget), onClickCapture: () => log('capture', id), onFocus: () => log('focus', id) })
    t.render(<div {...on('outer')}><section {...on('section')}>{createPortal(<p {...on('p')}><button id="b" {...on('b')}>b</button></p>, box)}</section></div>)
    await t.step('mount'); box.addEventListener('click', () => log('native box')); t.click('b'); t.$('b').focus(); await t.step('events')
  },
  'portal stopPropagation': async t => {
    const box = t.box('modal'); t.render(<div onClick={() => log('outer')}>{createPortal(<p onClick={e => e.stopPropagation()}><button id="b" onClick={() => log('b')} /></p>, box)}<button id="c" onClick={() => log('c')} /></div>)
    await t.step('mount'); t.click('b'); await t.step('b'); t.click('c'); await t.step('c')
  },
  'portal container change, and nested portals': async t => {
    const a = t.box('a'), b = t.box('b'); const S = () => { const [s] = useState(() => { log('new state'); return 1 }); return <i>{s}{createPortal(<u>nested</u>, b)}</i> }
    const App = ({ c }: any) => <>{createPortal(<S />, c)}</>
    t.render(<App c={a} />); await t.step('a'); t.render(<App c={b} />); await t.step('b')
  },
  'portal into document.body': async t => {
    const App = ({ on }: any) => <main>{on && createPortal(<div id="toast">hi</div>, document.body)}</main>
    t.render(<App on />); await t.step('open'); t.render(<App />); await t.step('closed')
  },
  'portal in StrictMode': async t => {
    const box = t.box('m'); const In = () => { useEffect(() => { log('e'); return () => log('c') }, []); return <i /> }
    t.render(<StrictMode>{createPortal(<In />, box)}</StrictMode>); await t.step('mount')
  },
}
