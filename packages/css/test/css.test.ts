import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { generate } from '../scripts/ua.ts'
import { compileCss } from '../src/compile.ts'
import { createStyler } from '../src/runtime.ts'
import { exampleCss, find, h, LIGHT, parse, style, styleAll, tailwind } from './dom.ts'

const bg = (css: string, html = '<div class="a"/>', change = {}) => style(css, html, change)('a')!.n.s.bg
const hex = (n?: number) => n?.toString(16).padStart(8, '0')

test('ua.ts is up to date with ua.css', () => {
  assert.equal(readFileSync(new URL('../src/ua.ts', import.meta.url), 'utf8'), generate())
})

test('cascade: specificity, order, layers and !important', () => {
  assert.equal(hex(bg('.a{background:red} div{background:blue}')), 'ff0000ff')
  assert.equal(hex(bg('.a{background:red} .a{background:blue}')), '0000ffff')
  assert.equal(hex(bg('@layer x,y; @layer y{.a{background:red}} @layer x{div.a{background:blue}}')), 'ff0000ff')
  assert.equal(hex(bg('.a{background:red} @layer x{div.a{background:blue}}')), 'ff0000ff')
  assert.equal(hex(bg('@layer x{.a{background:red!important}} @layer y{.a{background:blue!important}} .a{background:lime!important}')), 'ff0000ff')
  assert.equal(hex(bg('@layer x{@layer z{.a{background:red}} .a{background:blue}}')), '0000ffff')
  assert.equal(hex(bg(':where(.a){background:red} div{background:blue}')), '0000ffff')
  assert.equal(hex(bg('@layer x{.a{background:red}}@media print{.a{background:blue}}@supports (display:nope(1)) and (foo:bar){.a{background:lime}}')), 'ff0000ff')
})

test('selectors', () => {
  const yes = (sel: string, html: string) => assert.equal(bg(`${sel}{background:red}`, html), 0xff0000ff, sel)
  const no = (sel: string, html: string) => assert.equal(bg(`${sel}{background:red}`, html), undefined, sel)
  const list = '<ul><li class="x"/><li class="a" data-k="One"/><li class="y"/></ul>'
  for (const s of ['ul > .a', 'ul .a', '.x + .a', '.x ~ .a', '[data-k]', '[data-k="one" i]', '[data-k^=O]', '.a:nth-child(2)', '.a:nth-child(even)', '.a:nth-last-child(2)',
    '.a:not(:first-child, .z)', ':is(.q, li).a', ':root .a', '.a:not(:focus)', 'ul{& > .a', '.a:not(:disabled)']) yes(s.startsWith('ul{') ? 'ul > .a' : s, list)
  for (const s of ['.y + .a', '.a:first-child', '.a:last-child', '[data-k=one]', '.a:nth-child(odd)', '.a:focus', '.a::before', '.a:empty > b', '.a:not(li)']) no(s, list)
})

test('nesting is lowered', () => {
  assert.equal(hex(bg('ul { & > li.a { background: red } }', '<ul><li class="a"/></ul>')), 'ff0000ff')
  assert.equal(hex(bg('/* one */ .a { /* { */ color: red; /* two */ background: blue; @supports (color: red) { /* ; */ background: red; } &:not(.b) { width: 1px } }')), 'ff0000ff')
})

test('elements share results, and sibling rules still tell them apart', () => {
  const styler = createStyler([compileCss('.row{color:red} .row:last-child{color:blue} .cell{width:10px}')], LIGHT)
  const root = h('div', '', ...[1, 2, 3].map(() => h('p', 'row', h('i', 'cell'))))
  const all = styleAll(styler, root), row = (i: number) => find(all, 'row', i)!
  assert.equal(row(0).c, row(1).c)
  assert.equal(row(0).n, row(1).n)
  assert.equal(find(all, 'cell', 0)!.c, find(all, 'cell', 1)!.c)
  assert.notEqual(row(1).c, row(2).c)
  assert.equal(hex(row(2).n.s.fg), '0000ffff')
})

test('variables: fallback, cycles, inheritance and @property', () => {
  assert.equal(hex(bg('.a{--x:var(--none,red);background:var(--x)}')), 'ff0000ff')
  assert.equal(bg('.a{--x:var(--y);--y:var(--x);background:var(--x)}'), undefined)
  assert.equal(hex(bg('.a{--x:var(--y);--y:var(--x);background:var(--x,red)}')), 'ff0000ff')
  assert.equal(hex(bg('main{--x:red}.a{background:var(--x)}', '<main><p class="a"/></main>')), 'ff0000ff')
  assert.equal(bg('@property --x{syntax:"*";inherits:false}main{--x:red}.a{background:var(--x)}', '<main><p class="a"/></main>'), undefined)
  assert.equal(hex(bg('@property --x{syntax:"<color>";inherits:false;initial-value:red}.a{background:var(--x)}')), 'ff0000ff')
})

test('lengths', () => {
  const w = (v: string) => style(`.a{box-sizing:border-box;font-size:20px;width:${v}}`, '<html><div class="a"/></html>')('a')!.n.s.w
  assert.deepEqual(['2rem', '2em', '50%', '10vw', '10vh', '100%', 'calc(100% - 2rem * 2)', 'min(600px, 50%)', 'max(1em, 3px)', 'clamp(10px, 5vw, 40px)', 'calc((1px + 2px) * 3)', 'fit-content', 'calc(10px - -5px)'].map(w),
    [32, 40, 550, 110, 80, 'fill', 1036, 550, 20, 40, 9, 'hug', 15])
  assert.equal(style('.a{width:100px;padding:10px;border:1px solid red}', '<div class="a"/>')('a')!.n.s.w, 122)
})

test('colors', () => {
  const c = (v: string) => hex(bg(`.a{color:#010203;background:${v}}`))
  assert.equal(c('hsl(120 100% 25%)'), '008000ff')
  assert.equal(c('oklch(62.8% 0.2577 29.23)'), 'ff0000ff')
  assert.equal(c('rgb(1 2 3 / 50%)'), '01020380')
  assert.equal(c('currentColor'), '010203ff')
  assert.equal(c('color-mix(in srgb, red, blue)'), '800080ff')
  assert.equal(c('color-mix(in oklab, var(--q, white) 50%, transparent)'), 'ffffff80')
  // Without var() lightningcss does the mixing, so it checks ours.
  for (const m of ['in oklab, red 40%, blue', 'in oklab, #12345680 82%, white 18%', 'in oklab, lime 20%, red 30%', 'in oklch, red, blue', 'in srgb, #ff000080 30%, blue'])
    assert.equal(c(`color-mix(${m.replace(/(red|white|lime)/g, 'var(--q, $1)')})`), c(`color-mix(${m})`), m)
  assert.equal(c('rgb(1 2 3 / var(--q, 50%))'), '01020380')
})

test('hover becomes hover fields', () => {
  const css = '.a{color:red;background:red;border:1px solid red}@media(hover:hover){.a:hover{--c:blue;color:var(--c);background:lime;border-color:blue}} main:hover .a{background:black}'
  const s = style(css, '<main><p class="a"/></main>')('a')!.n.s
  assert.deepEqual([s.fg, s.hoverFg, s.bg, s.hoverBg, s.border, s.hoverBorder].map(hex), ['ff0000ff', '0000ffff', 'ff0000ff', '00ff00ff', 'ff0000ff', '0000ffff'])
  assert.equal(style(css, '<p class="a"/>', { hover: false })('a')!.n.s.hoverBg, undefined)
})

test('border sides', () => {
  const s = (css: string) => style(`.a{box-sizing:border-box;width:100px;padding:5px;${css}}`, '<div class="a"/>')('a')!.n
  const same = s('border-style:solid;border-color:red;border-width:1px 2px 3px 0')
  assert.deepEqual([same.s.borderSides, same.s.border, same.s.borderW, same.s.pad, same.box.parentWidth], [[1, 2, 3, 0], 0xff0000ff, undefined, [5, 5, 5, 5], 88])
  // The protocol has one border color, so several colors stay in `sides`, with the widths in the padding.
  const mixed = s('border-left:2px solid red;border-right:2px solid blue')
  assert.deepEqual([mixed.s.borderSides, mixed.sides?.w, mixed.s.pad, mixed.box.parentWidth], [undefined, [0, 2, 0, 2], [5, 7, 5, 7], 86])
  const hover = style('.a{border-bottom:1px solid red}.a:hover{border-color:blue}', '<div class="a"/>')('a')!.n.s
  assert.equal(hover.hoverBorder, 0x0000ffff)
})

test('align-self', () => {
  const self = (dir: string, v: string) => style(`main{display:flex;flex-direction:${dir}}.a{align-self:${v}}`, '<main><p class="a"/></main>')('a')!.n
  assert.deepEqual(['flex-start', 'center', 'end', 'stretch', 'auto', 'baseline'].map(v => self('row', v).s.alignSelf), ['start', 'center', 'end', 'stretch', undefined, undefined])
  assert.deepEqual([self('column', 'center').s.w, self('column', 'stretch').box.parentWidth, self('row', 'stretch').box.parentHeight], ['hug', 1100, 'fill'])
})

test('grid column span', () => {
  const span = (v: string) => { const n = style(`main{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;width:460px}.a{grid-column:${v}}`, '<main><p class="a"/></main>')('a')!.n; return [n.s.span, n.box.parentWidth] }
  assert.deepEqual(['auto', 'span 2', 'span 2 / span 2', '1 / 4', '2 / -1', '1 / -1', 'span 9', '3'].map(span),
    [[undefined, 100], [2, 220], [2, 220], [3, 340], [3, 340], [4, 460], [4, 460], [undefined, 100]])
})

test('letter spacing and serif are inherited, in points', () => {
  const g = style('main{font-size:20px;letter-spacing:.1em;font-family:"Fraunces",Georgia,serif}p{font-size:10px}b{letter-spacing:normal;font-family:Inter,ui-sans-serif,sans-serif}code{font-family:monospace,serif}',
    '<main><p/><b/><code/><button/></main>')
  assert.deepEqual(['main', 'p', 'b', 'code', 'button'].map(n => [g(n)!.n.s.ls, g(n)!.n.s.serif]), [[2, true], [2, true], [undefined, undefined], [2, undefined], [undefined, undefined]])
})

test('translate and transform become shift and hoverShift', () => {
  const s = (css: string) => { const x = style(css, '<div class="a"/>')('a')!.n.s; return [x.shift, x.hoverShift] }
  assert.deepEqual(s('.a{translate:1px 2px;transform:translate(3px,4px) translateX(1em) translateY(-1px)}'), [[20, 5], undefined])
  assert.deepEqual(s('.a{width:200px;height:50px;translate:-50% -50%}'), [[-100, -25], undefined])
  assert.deepEqual(s('.a{translate:-50% -50%}'), [[-550, 0], undefined])
  assert.deepEqual(s('.a{translate:0 1px}.a:hover{translate:none}'), [[0, 1], [0, 0]])
  assert.deepEqual(s('.a{translate:0 1px}.a:hover{color:red}'), [[0, 1], undefined])
})

test('inline style wins, numbers are px, unknown keys do not split the cache', () => {
  const styler = createStyler([compileCss('.a{width:1px;opacity:.5}')], LIGHT)
  const el = h('div', 'a')
  el.style = { width: 40, opacity: 1, marginTop: '1rem', '--x': 'red', backgroundColor: 'var(--x)' }
  const s = styler.toNative(styler.compute(el, null), styler.rootBox()).s
  assert.deepEqual([s.w, s.opacity, s.margin, hex(s.bg)], [40, undefined, [16, 0, 0, 0], 'ff0000ff'])
  // The copy made for an inline style equals the full computation, which an unrelated `inherit` forces.
  const css = '.a{padding:1em;color:red}.a:hover{background:lime}.a>i{width:2px}'
  const both = [css, css + '.zz{width:inherit}'].map(text => {
    const st = createStyler([compileCss(text)], LIGHT), a = h('div', 'a', h('i')), b = h('div', 'a', h('i'))
    a.style = { width: 40, margin: '1px 2em', background: 'red' }
    b.style = { width: 41, margin: '1px 2em', background: 'red' }
    return [a, b].map(e => [...styleAll(st, e).values()])
  })
  assert.deepEqual(both[0].flat().map(x => x.n), both[1].flat().map(x => x.n))
  assert.equal(both[0][0][1].c, both[0][1][1].c)
  assert.notEqual(both[1][0][1].c, both[1][1][1].c)
  const strong = createStyler([compileCss('.a{width:1px!important}')], LIGHT), e = h('div', 'a')
  e.style = { width: 5 }
  assert.equal(strong.toNative(strong.compute(e, null), strong.rootBox()).s.w, 1)
  const one = h('div', 'a'), two = h('div', 'a')
  one.style = { animationDelay: '1ms' }
  two.style = { animationDelay: '2ms' }
  assert.equal(styler.compute(one, null), styler.compute(two, null))
})

test('setEnv says when results are stale', () => {
  const styler = createStyler([compileCss('@media (min-width:640px){.a{width:1px}}')], LIGHT)
  const c = styler.compute(h('div', 'a'), null)
  assert.equal(styler.setEnv({ width: 1000 }), false)
  assert.equal(styler.compute(h('div', 'a'), null), c)
  assert.equal(styler.setEnv({ width: 600 }), true)
  assert.equal(styler.toNative(styler.compute(h('div', 'a'), null), styler.rootBox()).s.w, 'fill')
  styler.addSheet(compileCss('.a{width:7px}'))
  assert.equal(styler.toNative(styler.compute(h('div', 'a'), null), styler.rootBox()).s.w, 7)
  const vw = createStyler([compileCss('.a{padding:1vw}')], LIGHT)
  vw.toNative(vw.compute(h('div', 'a'), null), vw.rootBox())
  assert.equal(vw.setEnv({ width: 1000 }), true)
})

test('Tailwind utilities', async () => {
  const classes = 'flex flex-1 bg-linear-to-r from-red-500 to-blue-500 shadow-lg space-y-2 bg-black/50 dark:bg-white grid grid-cols-[100px_1fr] col gap-2 self-center border-b w-1/2 ring-2 truncate odd:bg-red-500 rounded-full'
  const sheet = await tailwind(classes)
  const get = (html: string) => { const all = styleAll(createStyler([sheet], LIGHT), parse(html)); return (n: string, i = 0) => find(all, n, i)!.n }
  const g = get('<div class="flex"><p class="flex-1"/><p class="self-center"/></div>')
  assert.deepEqual([g('flex-1').s.w, g('flex-1').s.grow], ['fill', 1])
  assert.deepEqual([g('p', 1).s.alignSelf, g('p', 1).s.margin], ['center', undefined])
  const grad = get('<p class="bg-linear-to-r from-red-500 to-blue-500"/>')('p').s.grad!
  assert.deepEqual([grad[0], hex(grad[1]), hex(grad[2])], [90, 'fb2c36ff', '2b7fffff'])
  assert.deepEqual(get('<p class="shadow-lg"/>')('p').s.shadow, [10, 15, 0x0000001a])
  const space = get('<div class="space-y-2"><p/><p/></div>')
  assert.deepEqual([space('p', 0).s.margin, space('p', 1).s.margin], [[0, 0, 8, 0], undefined])
  assert.equal(hex(get('<p class="bg-black/50"/>')('p').s.bg), '00000080')
  assert.deepEqual(get('<div class="grid grid-cols-[100px_1fr] gap-2"/>')('div').s, { ...get('<div class="grid"/>')('div').s, cols: [100, -1], gap: 8, crossGap: 8 })
  const border = get('<p class="border-b"/>')('p')
  assert.deepEqual([border.s.borderSides, border.s.border, border.s.borderW, border.s.pad, border.sides], [[0, 0, 1, 0], 255, undefined, undefined, undefined])
  const t = get('<p class="truncate rounded-full"/>')('p')
  assert.deepEqual([t.ws, t.s.clip, t.s.radius], ['nowrap', true, 9999])
})

/** Expected values were checked against Chromium's getComputedStyle for the same markup. */
test('TanStack starter in light and dark at 1100 and 600', async () => {
  const sheet = JSON.parse(JSON.stringify(compileCss(await exampleCss())))
  const page = readFileSync(new URL('starter.html', import.meta.url), 'utf8')
  const at = (width: number, dark: boolean) => {
    const all = styleAll(createStyler([sheet], Object.assign({}, LIGHT, { width, dark })), parse(page))
    return (n: string, i = 0) => find(all, n, i)!.n
  }
  const wide = at(1100, false), narrow = at(600, false), night = at(1100, true)
  // Header
  assert.deepEqual([wide, night].map(p => hex(p('header').s.bg)), ['fbfff8d6', '0a1418cc'])
  assert.deepEqual([wide('header').s.borderSides, hex(wide('header').s.border), wide('header').sides], [[0, 0, 1, 0], '173a4024', undefined])
  assert.deepEqual([wide('footer').s.borderSides, wide('footer').s.pad], [[1, 0, 0, 0], [40, 16, 56, 16]])
  assert.deepEqual([wide, narrow].map(p => p('nav').s.pad), [[16, 0, 16, 0], [12, 0, 12, 0]])
  assert.deepEqual([wide('nav').s.w, narrow('nav').s.w, wide('nav').s.margin], [1036, 536, [0, null, 0, null]])
  assert.deepEqual([wide('order-3').s.w, wide('order-3').order, narrow('order-3').s.w, narrow('order-3').order], [undefined, undefined, 536, 3])
  assert.deepEqual([wide, narrow].map(p => p('hidden').display), ['block', 'none'])
  assert.deepEqual([wide, night].map(p => hex(p('is-active').s.fg)), ['173a40ff', 'd7ece8ff'])
  // Hero
  const hero = wide('island-shell')
  assert.deepEqual([hero.s.pad, narrow('island-shell').s.pad, hero.s.radius, hero.s.borderW, hero.s.clip], [[56, 40, 56, 40], [40, 24, 40, 24], 32, 1, true])
  assert.deepEqual([hero.s.grad![0], hex(hero.s.grad![1]), hex(hero.s.grad![2]), hero.s.shadow![0], hero.s.shadow![1]], [165, 'ffffffe6', 'ffffffbd', 22, 44])
  assert.deepEqual([wide, narrow].map(p => { const s = p('h1').s; return [s.fs, s.lh, s.fw, s.maxW] }), [[60, 61.2, 700, 768], [36, 36.72, 700, 768]])
  assert.deepEqual(wide('pointer-events-none').s.abs, [-96, null, null, -80])
  assert.deepEqual([wide('h1').s.serif, wide('h1').s.ls, narrow('h1').s.ls], [true, -1.5, -0.9])
  assert.deepEqual([wide('island-kicker').transform, wide('island-kicker').s.ls, wide('island-kicker').s.serif], ['uppercase', 1.77, undefined])
  // Buttons
  const about = wide('text-lagoon-deep')
  assert.deepEqual([about.s.bg, about.s.hoverBg, about.s.fg, about.s.hoverFg].map(hex), ['4fb8b224', '4fb8b23d', '328f97ff', '246f76ff'])
  assert.deepEqual([about.s.pad, about.s.cursor, about.run.underline], [[10, 20, 10, 20], 'pointer', undefined])
  assert.deepEqual([wide('button').s.bg, night('button').s.bg, night('button').s.border].map(hex), ['ffffffcc', '0d1c20e6', '8de5db3d'])
  assert.deepEqual([about.s.shift, about.s.hoverShift, wide('button').s.hoverShift], [undefined, [0, -2], [0, -2]])
  // Cards
  assert.deepEqual(wide('feature-card').s.hoverShift, [0, -2])
  const cards = (p: typeof wide) => p('grid').s.cols
  assert.deepEqual([cards(wide), cards(at(700, false)), cards(narrow)], [[-1, -1, -1, -1], [-1, -1], [-1]])
  assert.deepEqual([wide('feature-card').s.pad, wide('feature-card').box.parentWidth], [[20, 20, 20, 20], 205])
  assert.deepEqual([wide, night].map(p => hex(p('feature-card').s.grad![2])), ['ffffffbd', '101e22cc'])
  assert.deepEqual([hex(wide('feature-card').s.border), wide('feature-card').s.hoverBorder !== undefined], ['173a4024', true])
  // List
  assert.deepEqual([wide('li', 0).list, wide('li', 0).s.margin, wide('li', 2).s.margin, wide('code').run.mono, wide('code').run.fs], ['disc', [0, 0, 8, 0], undefined, true, 12.6])
  // The toggle's attribute beats the system theme
  const forced = styleAll(createStyler([sheet], Object.assign({}, LIGHT, { dark: true })), parse(page.replace('<html', '<html data-theme="light"')))
  assert.equal(hex(find(forced, 'header')!.n.s.bg), 'fbfff8d6')
})
