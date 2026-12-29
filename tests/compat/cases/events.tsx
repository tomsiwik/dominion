import { useState, useEffect, useRef } from 'react'
import { log, settle, type Cases } from '../harness/case.ts'

const both = (id: string, stop?: string) => ({
  onClick: (e: any) => { log('bubble', id, e.eventPhase, e.target, e.currentTarget); if (stop === 'bubble') e.stopPropagation() },
  onClickCapture: (e: any) => { log('capture', id, e.eventPhase); if (stop === 'capture') e.stopPropagation() },
})
const Nest = ({ stopAt, how }: any) => <div {...both('a', stopAt === 'a' ? how : '')}><div {...both('b', stopAt === 'b' ? how : '')}><button id="t" {...both('t', stopAt === 't' ? how : '')}>t</button></div></div>

export const cases: Cases = {
  'capture and bubble order': async t => { t.render(<Nest />); await t.step('mount'); t.click('t'); await t.step('click') },
  'stopPropagation while bubbling': async t => {
    t.render(<Nest stopAt="t" how="bubble" />); await t.step('mount'); t.click('t'); await t.step('t'); t.render(<Nest stopAt="b" how="bubble" />); await t.step('update'); t.click('t'); await t.step('b')
  },
  'stopPropagation while capturing': async t => { t.render(<Nest stopAt="b" how="capture" />); await t.step('mount'); t.click('t'); await t.step('click') },
  'React and native listeners': async t => {
    function App() {
      const r = useRef<any>(null)
      useEffect(() => { const el = r.current, f = (e: any) => log('native parent', e.type), g = () => log('document'); el.addEventListener('click', f); document.addEventListener('click', g); return () => { el.removeEventListener('click', f); document.removeEventListener('click', g) } }, [])
      return <div ref={r} onClick={() => log('react parent')}><button id="b" onClick={e => { log('react'); e.nativeEvent.stopImmediatePropagation() }} /></div>
    }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('click'); t.render(null); await t.step('gone')
  },
  'preventDefault': async t => {
    t.render(<><a id="a" href="#x" onClick={e => { log(e.defaultPrevented, e.isDefaultPrevented()); e.preventDefault(); log(e.defaultPrevented, e.isDefaultPrevented()) }}>x</a><a id="b" href="#y" onClick={() => {}}>y</a></>)
    await t.step('mount'); log(t.click('a')); log(t.click('b')); await t.step('clicks')
  },
  'listeners added, replaced and removed': async t => {
    const App = ({ f }: any) => <button id="b" onClick={f} />
    for (const f of [undefined, () => log('one'), () => log('two'), null]) { t.render(<App f={f} />); await t.step(String(f)); t.click('b') }
    await t.step('done')
  },
  'event object': async t => {
    t.render(<div onClick={e => log('div', e.target, e.currentTarget)}><button id="b" onClick={e => {
      log(e.type, e.button, e.clientX, e.shiftKey, e.bubbles, e.cancelable, typeof e.timeStamp, e.nativeEvent.type, typeof e.persist, e.detail); setTimeout(() => log('later', e.currentTarget, e.target)) }} /></div>)
    await t.step('mount'); t.click('b', { clientX: 5, shiftKey: true, detail: 1 }); await t.step('click')
  },
  'keyboard': async t => {
    t.render(<div onKeyDown={e => log('down', e.key, e.target)}><input id="i" onKeyDown={e => { log('input', e.key, e.ctrlKey); if (e.key === 'Escape') e.stopPropagation() }} onKeyUp={e => log('up', e.key)} /></div>)
    await t.step('mount'); t.key('i', 'a'); t.key('i', 'Enter'); t.key('i', 'Escape'); t.key('i', 'a', 'keyup'); await t.step('keys')
  },
  'focus and blur bubble in React': async t => {
    t.render(<div onFocus={e => log('focus in', e.target, e.type)} onBlur={e => log('blur in', e.target, e.type)}><input id="a" onFocus={() => log('a')} /><input id="b" onBlur={() => log('b')} /></div>)
    await t.step('mount'); t.$('a').focus(); await t.step('a'); t.$('b').focus(); await t.step('b'); t.$('b').blur(); await t.step('none')
  },
  'autoFocus': async t => {
    t.render(<><input id="a" onFocus={() => log('focus a')} /><input id="b" autoFocus onFocus={() => log('focus b')} /></>); await t.step('mount'); log(document.activeElement); await t.step('active')
  },
  'disabled buttons ignore clicks': async t => {
    t.render(<div onClick={() => log('parent')}><button id="b" disabled onClick={() => log('b')}><i id="i">x</i></button><button id="c" onClick={() => log('c')} /></div>)
    await t.step('mount'); t.$('b').click(); await t.step('disabled'); t.click('i'); await t.step('child of disabled'); t.click('c'); await t.step('enabled')
  },
  'pointer, mouse and other events': async t => {
    const names = ['onMouseDown', 'onMouseUp', 'onMouseMove', 'onMouseOver', 'onDoubleClick', 'onContextMenu', 'onPointerDown', 'onPointerUp', 'onWheel', 'onScroll', 'onTouchStart', 'onDragStart', 'onDrop', 'onPaste', 'onAnimationEnd', 'onTransitionEnd', 'onLoad', 'onToggle']
    const props = Object.fromEntries(names.map(n => [n, (e: any) => log(n, e.type)])); t.render(<div {...props}><b id="x" {...props} /></div>); await t.step('mount')
    for (const e of ['mousedown', 'mouseup', 'mousemove', 'mouseover', 'dblclick', 'contextmenu', 'pointerdown', 'pointerup', 'wheel', 'scroll', 'touchstart', 'dragstart', 'drop', 'paste', 'animationend', 'transitionend', 'load', 'toggle']) t.fire('x', e, 'Event', { bubbles: !['scroll', 'load', 'toggle'].includes(e) })
    await t.step('events')
  },
  'mouseenter and mouseleave': async t => {
    const on = (id: string) => ({ onMouseEnter: () => log('enter', id), onMouseLeave: () => log('leave', id), onPointerEnter: () => log('pointer enter', id) })
    t.render(<div id="a" {...on('a')}><div id="b" {...on('b')}><i id="c" {...on('c')} /></div><i id="d" {...on('d')} /></div>); await t.step('mount')
    const move = (from: string, to: string) => { const f = t.$(from), g = t.$(to); f.dispatchEvent(new (window as any).MouseEvent('mouseout', { bubbles: true, relatedTarget: g })); g.dispatchEvent(new (window as any).MouseEvent('mouseover', { bubbles: true, relatedTarget: f })) }
    move('root', 'c'); await t.step('into c'); move('c', 'd'); await t.step('c to d'); move('d', 'root'); await t.step('out')
  },
  'handler sees state of its render': async t => {
    function App() { const [n, s] = useState(0); return <button id="b" onClick={() => { s(n + 1); log('n', n); setTimeout(() => log('later n', n)) }}>{n}</button> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('1'); t.click('b'); await t.step('2')
  },
  'removing the target while handling': async t => {
    function App() { const [on, s] = useState(true); return <div onClick={() => log('parent')}>{on && <button id="b" onClick={() => { log('b'); s(false) }} />}</div> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('click')
  },
  'clicks from the core': async t => {
    function App() { const [n, s] = useState(0); return <div onClick={e => log('parent', e.target)} onClickCapture={() => log('capture')}><button id="b" onClick={e => { log(e.type, e.target, e.currentTarget); s(x => x + 1) }}>count {n}</button><a id="l" href="/x" onClick={e => { e.preventDefault(); log('link') }}>link</a></div> }
    t.render(<App />); await t.step('mount'); t.tap('b'); await t.step('one'); t.tap('b'); await settle(); t.tap('b'); await t.step('three'); t.tap('l'); await t.step('link')
  },
  'custom elements': async t => {
    const App = ({ v }: any) => { const P: any = 'my-el'; return <P id="e" class="c" prop={v} data-x={v} onthing={() => log('thing', v)}>in</P> }
    t.render(<App v="1" />); await t.step('mount'); t.fire('e', 'thing'); t.render(<App v="2" />); await t.step('update'); t.fire('e', 'thing'); await t.step('done')
  },
}
