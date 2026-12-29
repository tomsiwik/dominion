import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compile } from '@tailwindcss/node'
import { generate } from '../scripts/ua-next.ts'
import { El, h, parse } from '../scripts/bench-dom.ts'
import { compileCss } from '../src/next/compile.ts'
import { CSS, CSSStyleDeclaration, CSSStyleSheet, MediaQueryList, type CSSStyleRule } from '../src/next/cssom.ts'
import { animations, easing, interpolate, override, transformList, transitions } from '../src/next/motion.ts'
import { parseSheet } from '../src/next/parse.ts'
import { matrix, resolved } from '../src/next/resolve.ts'
import * as S from '../src/next/runtime.ts'
import { type Computed, createStyler, type Env, type StyleElement, type Styler } from '../src/next/runtime.ts'

const LIGHT: Env = { width: 1100, height: 800, dark: false, hover: true }
type Any = El & { _state?: number }
function all(styler: Styler, root: El): Map<El, Computed> {
  const out = new Map<El, Computed>()
  const visit = (el: El, parent: Computed | null) => { const c = styler.compute(el as StyleElement, parent); out.set(el, c); for (const k of el.children) visit(k, c) }
  visit(root, null)
  return out
}
const pick = (m: Map<El, Computed>, name: string, nth = 0) => [...m].filter(([el]) => el.localName === name || el.classes.has(name))[nth][1]
/** The computed value of one property of `.a` */
const get = (css: string, prop: string, html = '<div class="a"/>', change: Partial<Env> = {}, state = 0) => {
  const root = parse(html), mark = (e: Any) => { if (state && e.classes.has('s')) e._state = state; e.children.forEach(mark) }
  mark(root)
  return resolved(pick(all(createStyler([parseSheet(css)], { ...LIGHT, ...change }), root), 'a'), prop)
}
const styleOf = (css: string, html = '<div class="a"/>') => { const s = createStyler([parseSheet(css)], LIGHT); return s.style(pick(all(s, parse(html)), 'a')) }

test('ua.ts is up to date', () => assert.equal(readFileSync(new URL('../src/next/ua.ts', import.meta.url), 'utf8'), generate()))

test('cascade', () => {
  const bg = (css: string) => get(css, 'color')
  const red = 'rgb(255, 0, 0)', blue = 'rgb(0, 0, 255)'
  assert.equal(bg('.a{color:red} div{color:blue}'), red)
  assert.equal(bg('@layer x,y; @layer y{.a{color:red}} @layer x{div.a{color:blue}}'), red)
  assert.equal(bg('@layer x{.a{color:red!important}} @layer y{.a{color:blue!important}} .a{color:lime!important}'), red)
  assert.equal(bg('@layer x{@layer z{.a{color:red}} .a{color:blue}}'), blue)
  assert.equal(bg('@layer x{.a{color:red}} .a{color:blue} .a{color:revert-layer}'), red)
  assert.equal(get('.a{display:flex} .a{display:revert}', 'display'), 'block')
  assert.equal(bg(':where(.a){color:red} div{color:blue}'), blue)
  assert.equal(bg('.a{color:red;color:foo(1);color:var(--none, blue)}'), blue)
  assert.equal(get('.a{width:1px;width:var(--none)}', 'width'), 'auto')
  assert.equal(get('.a{all:unset}', 'display', '<main><p class="a"/></main>'), 'inline')
})

test('selectors and states', () => {
  const red = 'rgb(255, 0, 0)', html = '<ul class="p"><li class="x"/><li class="a s" data-k="One"><b/></li><li class="y"/></ul>'
  const hit = (sel: string, state = 0) => get(`${sel}{color:red}`, 'color', html, {}, state) === red
  for (const s of ['ul:has(.y) .a', '.a:has(b)', '.a:has(+ .y)', '.a:not(:has(i))', ':nth-child(1 of .a)', 'ul{& > .a', '.a:nth-last-of-type(2)', '[data-k="one" i]', '.x + .a', ':is(.q,li).a']) assert.ok(hit(s.replace('ul{&', 'ul')), s)
  for (const s of ['.a:has(> i)', '.a:has(+ .x)', '.a:hover', '.a:focus-visible', '.a::foo, .a', '.a:nope, .a', '.a:empty > b']) assert.ok(!hit(s), s)
  assert.ok(hit('.a:is(:nope, li)'))
  assert.ok(hit('.a::-webkit-foo, .a'))
  assert.ok(hit('.a:hover', S.HOVER) && hit('.p:has(.a:focus) .a', S.FOCUS) && hit('.a:enabled', 0) === false)
  assert.equal(get('.p{ .a:active{color:red} &:has(li) .a{width:1px} }', 'color', html, {}, S.ACTIVE), red)
  assert.equal(get('.p{ .a:active{color:red} &:has(li) .a{width:1px} }', 'width', html), '1px')
})

test('a state only splits the cache where a rule asks for it', () => {
  const s = createStyler([parseSheet('.a:hover{color:red}')], LIGHT), one: Any = h('p', 'a'), two: Any = h('p', 'b')
  const [x, y] = [s.compute(one as StyleElement, null), s.compute(two as StyleElement, null)]
  one._state = two._state = S.HOVER
  assert.notEqual(s.compute(one as StyleElement, null), x)
  assert.equal(s.compute(two as StyleElement, null), y)
  assert.deepEqual([one, two].map(e => s.watches(e as StyleElement)), [true, false])
})

test('group, peer and has reach other elements', () => {
  const s = createStyler([parseSheet('.g:hover .a{color:red} .q:checked ~ .a{width:1px} .g:has(:checked) .a{height:2px} .g:first-child .z{top:1px}')], LIGHT)
  const q: Any = h('input', 'q'), a = h('p', 'a'), g: Any = h('div', 'g', q, a), root = h('main', '', g), read = (p: string) => resolved(all(s, root).get(a)!, p)
  assert.deepEqual([read('color'), read('width'), read('height')], ['rgb(0, 0, 0)', 'auto', 'auto'])
  g._state = S.HOVER; q._state = S.CHECKED
  assert.deepEqual([read('color'), read('width'), read('height')], ['rgb(255, 0, 0)', '1px', '2px'])
  assert.ok(s.invalidate(q as StyleElement).includes(a as StyleElement) && s.invalidate(q as StyleElement).includes(g as StyleElement))
})

test('variables and @property', () => {
  const c = (css: string, html?: string) => get(css, 'color', html)
  assert.equal(c('.a{--x:var(--y);--y:var(--x);color:var(--x,red)}'), 'rgb(255, 0, 0)')
  assert.equal(c('@property --x{syntax:"<color>";inherits:false;initial-value:red} main{--x:blue} .a{color:var(--x)}', '<main><p class="a"/></main>'), 'rgb(255, 0, 0)')
  assert.equal(c('@property --x{syntax:"<color>";inherits:true;initial-value:red} .a{--x:12px;color:var(--x)}'), 'rgb(255, 0, 0)')
  assert.equal(get('.a{--W: 1px  solid;}', '--W'), '1px solid')
})

test('container queries', () => {
  const s = createStyler([parseSheet('.c{container:side/inline-size} @container side (width >= 300px){.a{color:red}} @container (min-width:20em){.a{top:1cqw}}')], LIGHT)
  const a = h('p', 'a'), c = h('div', 'c', a), read = () => { const m = all(s, c); return [s.isContainer(m.get(c)!), resolved(m.get(a)!, 'color'), resolved(m.get(a)!, 'top')] }
  assert.deepEqual(read(), [true, 'rgb(0, 0, 0)', 'auto'])
  assert.equal(s.setSize(c as StyleElement, 400, 10), true)
  assert.deepEqual(read(), [true, 'rgb(255, 0, 0)', '4px'])
  assert.equal(s.setSize(c as StyleElement, 400, 10), false)
  s.setSize(c as StyleElement, 200, 10)
  assert.deepEqual(read(), [true, 'rgb(0, 0, 0)', 'auto'])
})

test('pseudo-elements', () => {
  const s = createStyler([parseSheet('*::before{--t:1;box-sizing:border-box} .a::before{content:"x" attr(data-k);color:red} .a::after{color:red} input::placeholder{color:blue} li::marker{color:red}')], LIGHT)
  const m = all(s, parse('<main><p class="a" data-k="1"/><input/><li/></main>'))
  assert.deepEqual([s.pseudo(pick(m, 'a'), 'before')?.content, s.pseudo(pick(m, 'a'), 'after'), s.pseudo(pick(m, 'main'), 'before')], [['x', '1'], null, null])
  assert.deepEqual([resolved(s.pseudo(pick(m, 'input'), 'placeholder')!, 'color'), resolved(s.pseudo(pick(m, 'li'), 'marker')!, 'color')], ['rgb(0, 0, 255)', 'rgb(255, 0, 0)'])
})

test('colors', () => {
  const c = (v: string, change = {}) => get(`.a{color:#010203;background:${v};color-scheme:light dark}`, 'background-color', undefined, change)
  assert.equal(c('oklch(62.8% 0.2577 29.23)'), 'rgb(255, 0, 0)')
  assert.equal(c('hsl(120 100% 25%)'), 'rgb(0, 128, 0)')
  assert.equal(c('lab(54.29 80.8 69.89)'), 'rgb(255, 0, 0)')
  assert.equal(c('hwb(0 0% 0%)'), 'rgb(255, 0, 0)')
  assert.equal(c('color(display-p3 0 0 0 / .5)'), 'rgba(0, 0, 0, 0.5)')
  assert.equal(c('currentColor'), 'rgb(1, 2, 3)')
  assert.equal(c('color-mix(in srgb, red, blue)'), 'rgb(128, 0, 128)')
  assert.equal(c('color-mix(in oklab, white 50%, transparent)'), 'rgba(255, 255, 255, 0.5)')
  assert.equal(c('rgb(from red r g b / 40%)'), 'rgba(255, 0, 0, 0.4)')
  assert.deepEqual([c('light-dark(red, blue)'), c('light-dark(red, blue)', { dark: true })], ['rgb(255, 0, 0)', 'rgb(0, 0, 255)'])
})

test('Style for the layout engine', () => {
  const s = styleOf('.a{display:grid;grid-template-columns:[x] repeat(2,minmax(0,1fr)) 20%;gap:1rem 2px;padding:calc(50% - 10px);inset:0 auto;position:absolute;margin:0 auto;width:min(10px,50%);transform:rotate(45deg) translateX(50%);scale:2;box-shadow:0 1px 2px red,inset 0 0 0 1px blue;background:linear-gradient(to top right in oklab,red,blue 50%) no-repeat center/cover}')
  assert.deepEqual([s.disp, s.pos, s.cols, s.gap], ['grid', 'absolute', [{ names: ['x'] }, { min: 0, max: { fr: 1 } }, { min: 0, max: { fr: 1 } }, [0, 20]], [16, 2]])
  assert.deepEqual([s.pad?.[0], s.inset, s.margin, s.w], [[-10, 50], [0, null, 0, null], [0, null, 0, null], ['min', 10, [0, 50]]])
  assert.deepEqual(s.tf, [['scale', 2, 2, 1], ['rotate', 45, 0, 0, 1], ['translate', [0, 50], 0, 0]])
  assert.deepEqual(s.shadow, [{ x: 0, y: 1, blur: 2, color: 0xff0000ff }, { x: 0, y: 0, spread: 1, color: 0xffff, inset: true }])
  assert.deepEqual(s.layers, [{ img: { linear: 'to top right', stops: [[0xff0000ff], [0xffff, [0, 50]]], space: 'oklab' }, size: 'cover', pos: [[0, 50], [0, 50]], repeat: ['no-repeat', 'no-repeat'] }])
})

test('right-to-left text swaps inline sides', () => {
  const css = '.a{margin-inline-start:1px;border-start-start-radius:3px;text-align:start}', html = '<main dir="rtl"><p class="a"/></main>'
  assert.deepEqual(['margin-right', 'margin-left', 'border-top-right-radius'].map(p => get(css, p, html)), ['1px', '0px', '3px'])
  assert.equal(styleOf(css, html).ta, 'right')
})

test('transitions', () => {
  const s = createStyler([parseSheet('.a{color:red;transition:color .2s ease-in 50ms,width 1s;width:10px} .b{color:blue;width:auto;height:4px} @starting-style{.a{color:lime}}')], LIGHT)
  const a = s.compute(h('p', 'a') as StyleElement, null), b = s.compute(h('p', 'a b') as StyleElement, null)
  assert.deepEqual(transitions(a, b).map(m => [m.name, m.ms, m.delay, m.easing, m.frames.map(f => f.style.color)]), [['color', 200, 50, 'ease-in', ['rgb(255, 0, 0)', 'rgb(0, 0, 255)']]])
  assert.equal(transitions(a, a).length, 0)
  assert.deepEqual(transitions(a.start, a).map(m => m.frames[0].style.color), ['rgb(0, 255, 0)'])
})

test('@keyframes', () => {
  const s = createStyler([parseSheet('@keyframes k{50%{opacity:var(--o);transform:translateY(1em);animation-timing-function:linear}} .a{--o:.5;font-size:10px;animation:k 2s ease-out .1s infinite alternate both}')], LIGHT)
  const [m, ...rest] = animations(s.compute(h('p', 'a') as StyleElement, null), s.keyframes)
  assert.equal(rest.length, 0)
  assert.deepEqual([m.name, m.ms, m.delay, m.iterations, m.direction, m.fill], ['k', 2000, 100, Infinity, 'alternate', 'both'])
  assert.deepEqual(m.frames, [{ offset: 0, easing: 'ease-out', style: { opacity: '1', transform: 'none' } }, { offset: 0.5, easing: 'linear', style: { opacity: '0.5', transform: 'translateY(10px)' } }, { offset: 1, easing: 'ease-out', style: { opacity: '1', transform: 'none' } }])
})

test('interpolation and easing', () => {
  assert.equal(interpolate('width', '10px', 'calc(50% + 4px)', 0.5), 'calc(25% + 7px)')
  assert.equal(interpolate('transform', 'none', 'translateX(10px) rotate(90deg)', 0.5), 'translateX(5px) rotate(45deg)')
  assert.equal(interpolate('transform', 'matrix(2, 0, 0, 2, 0, 0) rotate(0deg)', 'matrix(2, 0, 0, 2, 0, 0) rotate(360deg)', 0.5), 'matrix(2, 0, 0, 2, 0, 0) rotate(180deg)')
  assert.equal(interpolate('transform', 'matrix(1, 0, 0, 1, 0, 0)', 'matrix(1, 0, 0, 1, 10, 0)', 0.5), 'matrix(1, 0, 0, 1, 5, 0)')
  assert.equal(interpolate('box-shadow', 'none', 'rgba(0, 0, 0, 0.5) 0px 4px 8px 0px', 0.5), 'rgba(0, 0, 0, 0.25) 0px 2px 4px 0px')
  assert.equal(interpolate('display', 'none', 'block', 0.1), 'block')
  assert.ok(Math.abs(easing('ease')(0.5) - 0.8024) < 1e-4)
  assert.equal(easing('steps(4, jump-none)')(0.99), 1)
})

test('a frame replaces properties', () => {
  const s = createStyler([parseSheet('.a{color:red;width:1px;scale:2}')], LIGHT), c = s.compute(h('p', 'a') as StyleElement, null)
  const f = s.style(override(c, { color: 'blue', width: '50%', opacity: '0.5' }))
  assert.deepEqual([f.fg, f.w, f.opacity, s.style(c).w, s.style(c).fg], [0xffff, [0, 50], 0.5, 1, 0xff0000ff])
  assert.deepEqual(transformList(c, { transform: 'translateX(50%)' }), [['scale', 2, 2, 1], ['translate', [0, 50], 0, 0]])
})

test('matrix', () => {
  const s = createStyler([parseSheet('.a{translate:50% 0;transform:rotate(90deg)}')], LIGHT), c = s.compute(h('p', 'a') as StyleElement, null)
  assert.deepEqual(matrix(c, { width: 200, height: 10 }).map(n => Math.round(n)).filter((_, i) => [0, 1, 4, 5, 12, 13].includes(i)), [0, 1, -1, 0, 100, 0])
  assert.equal(resolved(c, 'transform'), 'matrix(0, 1, -1, 0, 0, 0)')
})

test('CSSStyleSheet', () => {
  let changes = 0
  const sheet = new CSSStyleSheet()
  sheet._listen(() => { changes++ })
  sheet.replaceSync('.a{color:red} @media (min-width:1px){.a{width:1px}}')
  assert.equal(sheet.insertRule('.b:hover{margin:0 1px;color:blue!important}', 1), 1)
  assert.deepEqual([sheet.cssRules.length, sheet.cssRules[1].cssText, changes], [3, '.b:hover { margin: 0 1px; color: blue !important; }', 2])
  const rule = sheet.cssRules[0] as CSSStyleRule
  rule.style.color = 'lime'
  assert.equal(resolved(createStyler([sheet._sheet()!], LIGHT).compute(h('p', 'a') as StyleElement, null), 'color'), 'rgb(0, 255, 0)')
  sheet.deleteRule(0)
  assert.equal(sheet.cssRules.length, 2)
  assert.throws(() => sheet.insertRule('.a::nope{color:red}'), { name: 'SyntaxError' })
  assert.throws(() => sheet.insertRule('.a{}', 9), { name: 'IndexSizeError' })
})

test('CSSStyleDeclaration', () => {
  let n = 0
  const s = new CSSStyleDeclaration('margin: 1px; COLOR: Red; --Ab: x', () => { n++ })
  s.marginTop = '2px'
  s.setProperty('width', '5px', 'important')
  s.height = 'nonsense'
  s.color = 'red'
  assert.equal(n, 2)
  assert.deepEqual([s.margin, s.marginLeft, s['color'], s.getPropertyPriority('width'), s.height, s.getPropertyValue('--Ab')], ['2px 1px 1px', '1px', 'red', 'important', '', 'x'])
  s.color = ''
  assert.equal(s.cssText, 'margin: 2px 1px 1px; --Ab: x; width: 5px !important;')
  assert.ok('webkitTransform' in s && 'color' in s && !('nope' in s))
})

test('CSS.supports, escape and matchMedia', () => {
  assert.deepEqual([CSS.supports('display', 'grid'), CSS.supports('display: nope'), CSS.supports('(gap: 1px) and selector(:has(a))'), CSS.supports('--a', 'x')], [true, false, true, true])
  assert.equal(CSS.escape('1a/b:c'), '\\31 a\\/b\\:c')
  const env = { ...LIGHT }, m = new MediaQueryList('(max-width: 640px)', () => env), seen: boolean[] = []
  m.addEventListener('change', (e: any) => seen.push(e.matches))
  env.width = 600; m._update(); m._update()
  assert.deepEqual([m.matches, seen], [true, [true]])
})

test('an inline style gives the same as the full computation', () => {
  const css = '.a{padding:1em;color:red}.a>i{width:2px}'
  const run = (text: string) => { const s = createStyler([parseSheet(text)], LIGHT), a = h('div', 'a', h('i')); a.style = { width: 40, margin: '1px 2em', background: 'red' }; return [...all(s, a).values()].map(c => s.style(c)) }
  assert.deepEqual(run(css), run(css + '.zz{width:inherit}'))
})

test('Tailwind', async () => {
  const words = 'group-hover:underline peer-checked:p-1 space-y-2 divide-x ring-2 bg-linear-to-r from-red-500 to-blue-500 @container @sm:p-3 size-4 -translate-x-1/2 blur-sm animate-spin before:content-["x"] inset-ring line-clamp-2 dark:bg-white p-[calc(1rem+2px)]'
  const tw = await compile('@import "tailwindcss";', { base: new URL('..', import.meta.url).pathname, onDependency() {} })
  const warnings: string[] = [], s = createStyler([compileCss(tw.build(words.split(' ')), 'tw.css', w => warnings.push(w))], LIGHT)
  const one = (cls: string) => s.style(s.compute(h('p', cls) as StyleElement, null))
  assert.deepEqual([one('size-4').w, one('-translate-x-1/2').tf, one('blur-sm').filter, one('line-clamp-2').clamp, one('p-[calc(1rem+2px)]').pad?.[0]], [16, [['translate', [0, -50], 0, 0]], [['blur', 8]], 2, 18])
  assert.deepEqual(one('ring-2').shadow, [{ x: 0, y: 0, spread: 2, color: 0xff }])
  assert.equal(animations(s.compute(h('p', 'animate-spin') as StyleElement, null), s.keyframes)[0].frames[1].style.transform, 'rotate(360deg)')
  assert.deepEqual(s.pseudo(s.compute(h('p', 'before:content-["x"]') as StyleElement, null), 'before')?.content, ['x'])
  assert.deepEqual(warnings, [])
})

/** A host element whose shadow tree holds `inside`. Light children go to `slot`. */
function shadow(host: El, inside: El[], slot?: El) {
  const root = { host }
  Object.assign(host, { _shadow: root })
  const visit = (el: El) => { Object.assign(el, { getRootNode: () => root }); el.children.forEach(visit) }
  inside.forEach(visit)
  if (slot) for (const k of host.children) Object.assign(k, { assignedSlot: slot })
  return root
}

test('shadow trees', () => {
  const light = h('p', 'a'), slot = h('slot', 's'), inner = h('p', 'a'), box = h('div', 'box', inner, slot), host = h('x-one', { class: 'h', kind: 'big' }, light), page = h('main', '', host)
  const root = shadow(host, [box], slot), s = createStyler([parseSheet('.a{color:red;width:1px} p{height:1px} .h{top:1px} main .box{left:9px} :root{--r:1}')], LIGHT)
  const sheet = parseSheet(`.a{color:blue} :host{top:2px;right:2px;bottom:3px!important;animation:k 1s} :host([kind=big]) .box{left:3px} :host(.no) .box{left:4px} :host > .box{right:7px} .h .box{left:5px}
    ::slotted(.a){width:2px;height:2px;left:8px} .s::slotted(p){bottom:6px} ::slotted(b){left:0} :root{left:77px} @keyframes k{to{opacity:0}}`)
  s.setSheet('one', sheet, 0, root)
  const run = () => {
    const m = s.compute(page as StyleElement, null), hc = s.compute(host as StyleElement, m), b = s.compute(box as StyleElement, hc), sl = s.compute(slot as StyleElement, b)
    return { h: hc, box: b, inner: s.compute(inner as StyleElement, b), light: s.compute(light as StyleElement, sl) }
  }
  const r = run(), v = (c: Computed, ...p: string[]) => p.map(x => resolved(c, x))
  assert.deepEqual(v(r.inner, 'color', 'width', 'height', 'display'), ['rgb(0, 0, 255)', 'auto', 'auto', 'block']) // the page's rules stay out, the browser's apply
  assert.deepEqual(v(r.h, 'top', 'right', 'bottom'), ['1px', '2px', '3px']) // the page wins over :host
  assert.deepEqual(v(r.box, 'left', 'right'), ['3px', '7px'])
  assert.deepEqual(v(r.light, 'color', 'width', 'height', 'left', 'bottom'), ['rgb(255, 0, 0)', '1px', '1px', '8px', '6px'])
  assert.deepEqual([animations(r.h, s.keyframes).length, s.keyframes('k')], [1, null])
  // !important turns the order around, and an attribute of the host reaches its tree.
  host.attrs.kind = 'small'
  assert.deepEqual(v(run().box, 'left'), ['auto'])
  host.attrs.kind = 'big'
  s.setSheet('two', parseSheet(':host{top:5px!important}'), 1, root)
  assert.deepEqual(v(run().h, 'top', 'right'), ['5px', '2px'])
  s.setSheet('two', null, 0, root)
  assert.equal(run().h, r.h)
  // The page's sheets can change without losing the shadow tree's.
  s.setSheet('page', parseSheet('.h{right:4px}'))
  assert.deepEqual(v(run().h, 'top', 'right', 'bottom'), ['1px', '4px', '3px'])
  assert.deepEqual(v(run().inner, 'color'), ['rgb(0, 0, 255)'])
})

test('shadow roots with the same sheets share results, others do not', () => {
  const s = createStyler([], LIGHT), a = parseSheet('.x{color:red}'), b = parseSheet('.x{color:blue}'), top = s.compute(h('main') as StyleElement, null)
  const make = (sheet: ReturnType<typeof parseSheet> | null) => {
    const x = h('i', 'x'), host = h('x-y'), root = shadow(host, [x])
    if (sheet) s.setSheet(sheet, sheet, 0, root)
    return s.compute(x as StyleElement, s.compute(host as StyleElement, top))
  }
  const [one, two, three, none] = [make(a), make(a), make(b), make(null)]
  assert.equal(one, two)
  assert.deepEqual([one, three, none].map(c => resolved(c, 'color')), ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(0, 0, 0)'])
})

test('font smoothing is inherited', () => {
  const thin = (css: string) => styleOf(css, '<main><p class="a"/></main>').thin
  assert.deepEqual(['main{-webkit-font-smoothing:antialiased}', 'main{-moz-osx-font-smoothing:grayscale}', 'main{-webkit-font-smoothing:antialiased}.a{-webkit-font-smoothing:auto}', ''].map(thin), [true, undefined, undefined, undefined])
})

test('!important in an inline style', () => {
  const s = createStyler([parseSheet('.a{display:flex!important;width:1px!important;color:red!important;height:1px}')], LIGHT), a = h('p', 'a')
  a.style = { display: 'none !important', width: '5px', '--c': 'blue !important', color: 'var(--c) !important', height: '2px' }
  const c = s.compute(a as StyleElement, null)
  assert.deepEqual(['display', 'width', 'color', 'height'].map(p => resolved(c, p)), ['none', '1px', 'rgb(0, 0, 255)', '2px'])
})

test('::selection reaches descendants', () => {
  const s = createStyler([parseSheet('p::selection{background:red;color:blue} b::selection{background:lime} i::selection{color:red} u{color:lime} u::selection{background:currentcolor}')], LIGHT)
  const m = all(s, parse('<main><p><b/><q/></p><i/><u/></main>')), sel = (n: string) => { const x = s.style(pick(m, n)); return [x.selBg, x.selFg] }
  assert.deepEqual(['main', 'p', 'q', 'b', 'i', 'u'].map(sel), [[undefined, undefined], [0xff0000ff, 0xffff], [0xff0000ff, 0xffff], [0x00ff00ff, 0xffff], [0, 0xff0000ff], [0x00ff00ff, undefined]])
})

test('table fields go only where they are used', () => {
  const html = '<main><table class="t"><caption/><tr><td><p/></td></tr></table></main>'
  const fields = (css: string) => {
    const s = createStyler([parseSheet(css)], LIGHT), m = all(s, parse(html))
    return ['main', 'table', 'caption', 'tr', 'td', 'p'].map(n => { const { borderSpacing: a, borderCollapse: b, tableLayout: c, captionSide: d, emptyCells: e } = s.style(pick(m, n)); return [a, b, c, d, e].filter(x => x !== undefined) })
  }
  assert.deepEqual(fields(''), [[], [[2, 2]], [], [], [], []])
  assert.deepEqual(fields('main{caption-side:bottom;empty-cells:hide} .t{border-spacing:3px 1em;border-collapse:collapse;table-layout:fixed}'), [[], [[3, 16], 'collapse', 'fixed'], ['bottom'], [], ['hide'], []])
  assert.deepEqual(fields('.t{border-spacing:0}')[1], [])
})

test('th is centered unless an ancestor aligns its text', () => {
  const th = (css: string) => { const s = createStyler([parseSheet(css)], LIGHT); return resolved(pick(all(s, parse('<table><tr><th/></tr></table>')), 'th'), 'text-align') }
  assert.deepEqual(['', 'tr{text-align:right}', 'table{text-align:left}', 'tr{text-align:right} th{text-align:end}'].map(th), ['center', 'right', 'left', 'end'])
})

test('dark is sent where there can be a scroll bar', () => {
  const dark = (css: string, sys: boolean) => {
    const s = createStyler([parseSheet('.s{overflow-y:auto} .h{overflow:hidden}' + css)], { ...LIGHT, dark: sys }), m = all(s, parse('<html><body><p/><p class="s"/><p class="h"/><i class="s l"/></body></html>'))
    return [...m.values()].map(c => s.style(c).dark ?? false)
  }
  assert.deepEqual(dark('html{color-scheme:dark} .l{color-scheme:light}', false), [true, true, false, true, false, false])
  assert.deepEqual(dark('html{color-scheme:light dark}', true), [true, true, false, true, false, true])
  for (const [css, sys] of [['', true], ['html{color-scheme:light dark}', false]] as const) assert.ok(!dark(css, sys).includes(true))
})

test('<meta name="color-scheme">', () => {
  const s = createStyler([parseSheet('.a{color:light-dark(red,blue);background:canvas} .l{color-scheme:light} .d{color-scheme:dark} .n{color-scheme:normal}')], LIGHT)
  const look = (cls = '') => { const page = h('html', '', h('p', 'a ' + cls)), c = s.compute(page.children[0] as StyleElement, s.compute(page as StyleElement, null)); return [c.dark, resolved(c, 'color'), resolved(c, 'background-color')] }
  const light = [false, 'rgb(255, 0, 0)', 'rgb(255, 255, 255)'], dark = [true, 'rgb(0, 0, 255)', 'rgb(18, 18, 18)']
  const root = () => s.style(s.compute(h('html') as StyleElement, null)).dark
  assert.deepEqual([look(), root()], [light, undefined])
  // The tag alone. A dark system counts only when the page supports both.
  assert.equal(s.setSchemes(['dark']), true)
  assert.deepEqual([look(), root()], [dark, true])
  assert.equal(s.setSchemes(['dark']), false)
  s.setSchemes(['light dark'])
  assert.deepEqual(look(), light)
  s.setEnv({ dark: true })
  assert.deepEqual(look(), dark)
  s.setSchemes(['only light'])
  assert.deepEqual([look(), root()], [light, undefined])
  // CSS on an element wins, except `normal`, which means the page's.
  assert.deepEqual(look('d'), dark)
  s.setSchemes(['dark'])
  assert.deepEqual([look('l'), look('n')], [light, dark])
  // Removed; and the first valid of several
  assert.equal(s.setSchemes([]), true)
  assert.deepEqual(look(), light)
  for (const bad of ['', 'only', 'dark, light', 'normal dark', 'dark only light', 'inherit', '1px']) assert.equal(s.setSchemes([bad]), false, bad)
  assert.equal(s.setSchemes(['nope!', 'DARK', 'light']), true)
  assert.deepEqual(look(), dark)
})

test('default form colors follow the scheme', () => {
  const s = createStyler([], LIGHT), at = (tag: string, attrs: Record<string, string>, ...p: string[]) => { const c = s.compute(h(tag, attrs) as StyleElement, null); return p.map(x => resolved(c, x)) }
  const all4 = () => [at('input', {}, 'color', 'background-color', 'border-top-color'), at('input', { disabled: '' }, 'color', 'background-color'), at('button', { disabled: '' }, 'color')]
  assert.deepEqual(all4(), [['rgb(0, 0, 0)', 'rgb(255, 255, 255)', 'rgb(118, 118, 118)'], ['rgb(84, 84, 84)', 'rgba(239, 239, 239, 0.3)'], ['rgba(16, 16, 16, 0.3)']])
  s.setSchemes(['dark'])
  assert.deepEqual(all4(), [['rgb(255, 255, 255)', 'rgb(59, 59, 59)', 'rgb(133, 133, 133)'], ['rgb(170, 170, 170)', 'rgba(59, 59, 59, 0.3)'], ['rgba(255, 255, 255, 0.3)']])
})

test('hidden borders reach table boxes without a width', () => {
  const s = createStyler([parseSheet('td,tr,p{border:3px hidden red} .m{border:2px dashed red;border-left-style:hidden}')], LIGHT)
  const m = all(s, parse('<main><p/><table><tr><td/><td class="m"/></tr></table></main>')), at = (n: string, i = 0) => { const x = s.style(pick(m, n, i)); return [x.bw, x.bs] }
  const hidden = ['hidden', 'hidden', 'hidden', 'hidden']
  assert.deepEqual([at('tr'), at('td'), at('p')], [[undefined, hidden], [undefined, hidden], [undefined, undefined]])
  assert.deepEqual(at('m'), [[2, 2, 2, 0], ['dashed', 'dashed', 'dashed', 'hidden']])
})

/** The rule is in Chromium's ComputedStyle::ComputedLineHeightAsFixed. The numbers are worked out from it by hand. */
test('used line heights are in steps of 1/64 px', () => {
  const lh = (css: string) => styleOf(`.a{${css}}`).lh
  // A number: the font size to the nearest step, the product cut. 13.3333 → 853/64, × 1.5 = 1279.5/64
  assert.equal(lh('font-size:13.3333px;line-height:1.5'), 1279 / 64)
  assert.equal(lh('font-size:14.4px;line-height:1.5'), 1383 / 64) // 921.6 → 922, × 1.5
  assert.deepEqual(['font-size:14px;line-height:calc(1.25/.875)', 'font-size:18px;line-height:calc(1.75/1.125)', 'font-size:12px;line-height:calc(1/.75)', 'line-height:1.5'].map(lh), [20, 28, 16, 24])
  // Lengths and percentages: to the nearest step
  assert.equal(lh('font-size:13.3333px;line-height:150%'), 20)
  assert.equal(lh('font-size:13.3333px;line-height:1.5em'), 20)
  assert.equal(lh('line-height:20.01px'), 1281 / 64)
  assert.equal(lh('line-height:20.005px'), 20)
  // calc() with a percentage: cut. 853/64 × 1.5 = 1279.5/64
  assert.equal(lh('font-size:13.3333px;line-height:calc(150% + 0px)'), 1279 / 64)
  assert.deepEqual([lh('line-height:normal'), lh('')], [undefined, undefined])
  assert.equal(get('.a{font-size:14.4px;line-height:1.5}', 'line-height'), '21.6px') // getComputedStyle does not round
})

test('a line height of 0 is not normal', () => {
  assert.equal(styleOf('.a{line-height:0}').lh, 0)
  assert.equal(get('.a{line-height:0}', 'line-height'), '0px')
  assert.equal(styleOf('main{line-height:0}', '<main><p class="a"/></main>').lh, 0)
})

test('cellspacing and cellpadding', () => {
  const at = (css: string, attrs: string, inner = '<tr><td/></tr>') => { const s = createStyler([parseSheet(css)], LIGHT), m = all(s, parse(`<table ${attrs}>${inner}</table>`)); return [s.style(pick(m, 'table')).borderSpacing, s.style(pick(m, 'td')).pad] }
  assert.deepEqual(at('', 'cellspacing="5" cellpadding="7"'), [[5, 5], [7, 7, 7, 7]])
  assert.deepEqual(at('', 'cellspacing="0" cellpadding="0"'), [undefined, undefined])
  assert.deepEqual(at('', 'cellspacing="x" cellpadding=""'), [[2, 2], [1, 1, 1, 1]])
  assert.deepEqual(at('', 'cellpadding="x"')[1], undefined)
  assert.deepEqual(at('table{border-spacing:1px}td{padding:3px}', 'cellspacing="5" cellpadding="7"'), [[1, 1], [3, 3, 3, 3]])
  assert.deepEqual(at('', 'cellpadding="7"', '<tr><th><table><tr><td/></tr></table></th></tr>')[1], [1, 1, 1, 1]) // only the nearest table counts
  // Two tables that differ only in the attribute don't share their cells, and a change is seen.
  const s = createStyler([], LIGHT), cell = h('td'), table = h('table', { cellpadding: '2' }, cell), pad = () => s.style(s.compute(cell as StyleElement, s.compute(table as StyleElement, null))).pad
  assert.deepEqual(pad(), [2, 2, 2, 2])
  table.attrs.cellpadding = '4'
  assert.deepEqual(pad(), [4, 4, 4, 4])
})

/** Grammar: https://drafts.csswg.org/css-color-5/ */
test('malformed colors lose to an earlier declaration, valid ones win', () => {
  const taken = (v: string) => get(`.a{background-color:#010203;background-color:${v}}`, 'background-color') !== 'rgb(1, 2, 3)'
  const good = ['rgb(9,8,7)', 'rgb(9,8,7,.5)', 'rgba(10%,20%,30%,40%)', 'rgb(9 8 7)', 'rgb(9 20% none / 50%)', 'rgb(9 8 7 / none)', 'RGB(9 8 7)', 'rgb(calc(1 + 8) 8 7)', 'rgb(calc(50% * 2) 8 7)', 'rgb(calc(9px / 1px) 8 7)', 'rgb(from red r calc(g + 9) b / alpha)', 'rgb(from red 10% g none)',
    'hsl(120,100%,25%)', 'hsla(120deg,100%,25%,30%)', 'hsl(.5turn 100% 25%)', 'hsl(120 100 25 / .4)', 'hsl(none 0% 50%)', 'hsl(from red calc(h + 90deg / 1deg) s l)',
    'hwb(90 10% 20%)', 'hwb(90deg 10 20 / .5)', 'lab(50 20 -30)', 'lab(50% 20% none / .4)', 'lch(50 30 90deg)', 'lch(50% 30% 1rad)', 'oklab(.5 .1 -.1)', 'oklch(.6 .2 29 / 80%)',
    'color(srgb 1 .5 0)', 'color(srgb 100% 50% none / 10%)', 'color(display-p3 1 0 0)', 'color(xyz-d65 .1 .2 .3)', 'color(from red srgb r .5 b)',
    'color-mix(in srgb, red, blue)', 'color-mix(in oklab, 40% red, blue 20%)', 'color-mix(in oklch longer hue, red, blue)', 'color-mix(in srgb, red calc(10% + 20%), blue)', 'light-dark(red, blue)']
  const bad = [
    // How many, and what separates them
    'rgb(1,2,3,4,5)', 'rgb(1,2)', 'rgb()', 'rgb(1 2)', 'rgb(1 2 3 4)', 'rgb(1 2 3 / 4 5)', 'rgb(1 2 3 /)', 'rgb(1 / 2 3)', 'rgb(1,2,3,)', 'rgb(,1,2,3)', 'rgb(1,,2,3)', 'rgb(1,2 3)', 'rgb(1 2,3)', 'rgb(1,2,3 / 4)', 'rgb(1 2 3, 4)', 'rgb(1 2 3 / .5 / .5)',
    // Units, and numbers next to percentages with commas
    'rgb(1px,2,3)', 'rgb(1 2deg 3)', 'rgb(1 2 3 / 4px)', 'rgb(1,2,3,4deg)', 'rgb(1,2%,3)', 'rgb(10%,20%,3)', 'rgb(none,2,3)', 'rgb(1,2,3,none)', 'rgb(red 2 3)', 'rgb(calc(1px) 2 3)', 'rgb(calc(1 + 2%) 2 3)', 'rgb(calc(1 2) 2 3)', 'rgb(r g b)', 'rgb(from red r g)', 'rgb(from red r, g, b)', 'rgb(from red h g b)', 'rgb(from nope r g b)', 'rgb(from r g b)',
    'hsl(120,100,25)', 'hsl(120,100%,25)', 'hsl(10%,100%,25%)', 'hsl(120 100% 25deg)', 'hsl(50% 100% 25%)', 'hsl(120 100%)', 'hsl(1px 100% 25%)', 'hsl(none,100%,25%)',
    'hwb(90,10%,20%)', 'hwb(90 10%)', 'hwb(90 10px 20%)', 'lab(50,20,30)', 'lab(50 20deg 30)', 'lab(50 20)', 'lch(50 30 90%)', 'lch(50,30,90)', 'lch(50deg 30 90)', 'oklab(.5 .1 .1 .1)', 'oklab(.5px .1 .1)', 'oklch(.6 .2 29%)', 'oklch(.6, .2, 29)', 'oklch(.6 .2 29 .5)',
    'color(srgb 1 .5)', 'color(srgb 1 .5 0 1)', 'color(srgb 1, .5, 0)', 'color(srgb 1px 0 0)', 'color(1 .5 0)', 'color(nope 1 0 0)', 'color(rgb 1 0 0)', 'color(hsl 1 0 0)', 'color(srgb 1 0 0 / 1deg)', 'color(red srgb 1 0 0)', 'srgb(1 0 0)', 'xyz(1 0 0)',
    'color-mix(red, blue)', 'color-mix(in srgb, red)', 'color-mix(in srgb red, blue)', 'color-mix(in srgb, red, blue, lime)', 'color-mix(in nope, red, blue)', 'color-mix(srgb, red, blue)', 'color-mix(in rgb, red, blue)', 'color-mix(in srgb longer hue, red, blue)', 'color-mix(in hsl longer, red, blue)', 'color-mix(in hsl hue, red, blue)',
    'color-mix(in srgb, red 120%, blue)', 'color-mix(in srgb, red -1%, blue)', 'color-mix(in srgb, red 0%, blue 0%)', 'color-mix(in srgb, red 20, blue)', 'color-mix(in srgb, red 10% 20%, blue)', 'color-mix(in srgb, 10%, blue)', 'color-mix(in srgb, rgb(1,2,3,4,5), blue)',
    'light-dark(red)', 'light-dark(red, blue, lime)', 'light-dark(red, rgb(1 2))', '#12', '#12345', '#1234567', '#12g']
  assert.deepEqual(good.filter(v => !taken(v)), [])
  assert.deepEqual(bad.filter(taken), [])
})

test('a malformed color inside another function drops the declaration', () => {
  const image = (v: string) => get(`.a{background-image:url(x);background-image:${v}}`, 'background-image').startsWith('url')
  assert.deepEqual(['linear-gradient(rgb(1,2,3,4,5), red)', 'linear-gradient(color-mix(in srgb, red), red)', 'linear-gradient(rgb(1 2 3), red)', 'linear-gradient(color(rec2020 1 0 0), red)'].map(image), [true, true, false, false])
  assert.equal(get('.a{box-shadow:0 0 1px red;box-shadow:0 0 1px rgb(1px,2,3)}', 'box-shadow'), 'rgb(255, 0, 0) 0px 0px 1px 0px')
  assert.equal(CSS.supports('color', 'rgb(1,2,3,4,5)'), false)
})

test('scroll bar width and color go to what can scroll, and to the root', () => {
  const bars = (css: string) => {
    const s = createStyler([parseSheet('.s{overflow:auto}' + css)], LIGHT), m = all(s, parse('<html><body><p/><p class="s"/></body></html>'))
    return [...m.values()].map(c => { const x = s.style(c); return [x.scrollbarWidth, x.scrollbarColor, x.noBar] })
  }
  const none = [undefined, undefined, undefined], red = 0xff0000ff, clear = 0
  assert.deepEqual(bars('html{scrollbar-color:red transparent;scrollbar-width:thin}'), [['thin', [red, clear], undefined], none, none, [undefined, [red, clear], undefined]])
  assert.deepEqual(bars('p{scrollbar-width:thin;color:red;scrollbar-color:currentcolor blue}'), [none, none, none, ['thin', [red, 0xffff], undefined]])
  assert.deepEqual(bars('html{scrollbar-color:red blue}.s{scrollbar-color:auto;scrollbar-width:none}')[3], [undefined, undefined, true])
  for (const bad of ['red', 'red blue lime', 'auto red', 'red auto', 'red, blue']) assert.deepEqual(bars(`.s{scrollbar-color:${bad}}`)[3], none, bad)
})
