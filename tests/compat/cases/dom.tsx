import { Fragment, useState } from 'react'
import { preload, preconnect } from 'react-dom'
import { log, type Cases } from '../harness/case.ts'

export const cases: Cases = {
  'style updates': async t => {
    const all: any[] = [{ color: 'red', marginTop: 4, lineHeight: 1.5 }, { color: 'blue', marginTop: '1em', opacity: 0 }, { '--x': 3, zIndex: 2, WebkitLineClamp: 2, flexGrow: 1 }, { '--x': '4', color: null, width: undefined, height: false, padding: '' }, undefined, { width: 10 }]
    for (const [i, s] of all.entries()) { t.render(<div style={s} />); await t.step(String(i)) }
  },
  'className and falsy attributes': async t => {
    for (const [i, p] of ([{ className: 'a b' }, { className: '' }, { className: undefined, title: '' }, { className: null, hidden: true, title: 0 }, { hidden: false, tabIndex: -1, dir: 'rtl' }, {}] as any[]).entries()) { t.render(<div {...p} />); await t.step(String(i)) }
  },
  'data, aria and boolean attributes': async t => {
    const App = ({ on }: any) => <><div data-a={on} data-n={5} data-u={undefined} aria-hidden={on} aria-label="l" role="note" contentEditable={on} suppressContentEditableWarning draggable={on} spellCheck={false} /><button disabled={on} /><details open={on} /><video muted controls={on} loop={!on} /><a download={on} href="x" /><input readOnly={on} required={!on} maxLength={5} autoComplete="off" /></>
    t.render(<App on />); await t.step('true'); t.render(<App on={false} />); await t.step('false')
  },
  'renamed, unknown and invalid attributes': async t => {
    const P: any = { htmlFor: 'x', acceptCharset: 'u', httpEquiv: 'h', crossOrigin: '', unknown: 'yes', UPPER: 'x', fn: () => {}, sym: Symbol('s'), obj: { toString: () => 'o' }, bool: true, nan: NaN, 'on-x': 'y', inert: true }
    t.render(<label {...P} />); await t.step('mount'); t.render(<label />); await t.step('removed')
  },
  'dangerouslySetInnerHTML': async t => {
    const App = ({ h }: any) => <div dangerouslySetInnerHTML={h === null ? undefined : { __html: h }} />
    for (const h of ['<b class="x">hi</b> &amp; <i>there</i>', '<br>two', '', null]) { t.render(<App h={h} />); await t.step(String(h)) }
    t.render(<div>children</div>); await t.step('children')
  },
  'innerHTML and children together throw': async t => { t.render(<div dangerouslySetInnerHTML={{ __html: 'x' }}>y</div>); await t.step('mount') },
  'void elements with children throw': async t => { const Br: any = 'br'; t.render(<Br>x</Br>); await t.step('mount') },
  'svg': async t => {
    const App = ({ w }: any) => <svg viewBox="0 0 24 24" strokeWidth={w} className="icon" xmlnsXlink="http://www.w3.org/1999/xlink"><g fillOpacity={0.5} clipPath="url(#c)"><path d="M0 0h1" strokeLinecap="round" /><use xlinkHref="#a" /></g><foreignObject><p>html</p></foreignObject><text textAnchor="middle">t</text></svg>
    t.render(<App w={1} />); await t.step('mount'); t.render(<App w={2} />); await t.step('update')
  },
  'mathml': async t => { t.render(<math><mi>x</mi></math>); await t.step('mount') },
  'metadata hoisting': async t => {
    const App = ({ v, on = true }: any) => <main>{on && <><title>{`Page ${v}`}</title><meta name="description" content={v} /><link rel="canonical" href={'/' + v} /></>}<p>{v}</p></main>
    t.render(<App v="one" />); await t.step('mount'); t.render(<App v="two" />); await t.step('update'); t.render(<App v="two" on={false} />); await t.step('removed')
  },
  'stylesheets, styles and scripts': async t => {
    t.render(<div><style href="s1" precedence="low">{'.a{color:red}'}</style><style href="s2" precedence="high">{'.b{}'}</style><style href="s3" precedence="low">{'.c{}'}</style><style>{'.local{}'}</style><script async src="/x.js" /><p>x</p></div>); await t.step('mount'); t.render(<div />); await t.step('gone')
  },
  'title with several children': async t => { t.render(<title lang="en">a{'b'}</title>); await t.step('mount') },
  'preload and preconnect': async t => { const App = () => { preload('/f.woff2', { as: 'font', type: 'font/woff2' }); preconnect('https://x.test'); return <i /> }; t.render(<App />); await t.step('mount') },
  'rendering the whole document': async t => {
    const App = ({ v }: any) => <html lang={v}><head><title>{v}</title><meta charSet="utf-8" /></head><body className={v}><p id="p">{v}</p></body></html>
    t.root.unmount(); const root = t.newRoot(document); root.render(<App v="en" />); await t.step('mount'); root.render(<App v="de" />); await t.step('update'); root.unmount(); await t.step('unmount')
  },
  'whitespace, entities and special text': async t => { t.render(<pre>{'  a\n\tb  '}&lt;b&gt; &nbsp;{'<i>'}</pre>); await t.step('mount') },
  'tables and nested lists': async t => { t.render(<table><caption>c</caption><colgroup><col span={2} /></colgroup><thead><tr><th scope="col" colSpan={2}>h</th></tr></thead><tbody><tr><td rowSpan={2}>1</td><td>2</td></tr></tbody></table>); await t.step('mount') },
  'images and links': async t => { t.render(<><img src="/a.png" alt="a" srcSet="/b.png 2x" width={10} height="20" loading="lazy" /><img src="" alt="" /><a href="javascript:alert(1)">bad</a><a href="/x" target="_blank" rel="noreferrer">x</a><iframe src="about:blank" title="f" /></>); await t.step('mount') },
  'prop order and removal on update': async t => {
    function App() { const [n, s] = useState(0); return <Fragment><button id="b" onClick={() => s(n + 1)} {...(n % 2 ? { title: 'odd', lang: 'en' } : { lang: 'de', 'data-even': n })}>{n}</button></Fragment> }
    t.render(<App />); await t.step('mount'); t.click('b'); await t.step('1'); t.click('b'); await t.step('2'); log(t.$('b').getAttribute('title'))
  },
}
