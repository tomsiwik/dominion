import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp, type Options } from '../src/testing.ts'

async function setup(html: string, css = '', options: Options = {}) {
  const app = createApp(options), { document } = app.window
  document.head.innerHTML = `<style>${css}</style>`
  document.body.innerHTML = html
  await app.settle()
  const styles = new Map<number, any>()
  const node = (sel: string) => app.nodes.get(document.querySelector(sel)._o.id)!
  const style = (sel: string) => { for (const o of app.ops) if ((o[0] === 'c' || o[0] === 'p') && (o.at(-1) as any).y && (o.at(-1) as any).yi) styles.set((o.at(-1) as any).yi, (o.at(-1) as any).y); const p = node(sel).props; return p.y ?? styles.get(p.yi!) }
  /** The tree as nested lists of kinds and texts */
  const tree = (id: number): any => { const n = app.nodes.get(id)!; return n.kind === 'text' ? n.props.t : n.kids.length ? [n.kind, ...n.kids.map(tree)] : n.kind }
  return { app, document, node, style, tree: (sel: string) => tree(node(sel).id) }
}

test('one node per element, raw text, styles sent once', async () => {
  const { app, tree, node, style, document } = await setup('<p>a <b>b</b>\n c<br>d</p><p>e</p><i hidden>no</i><!-- x -->', 'p { color: red } b { padding: 2px }')
  assert.deepEqual(tree('body'), ['view', ['view', 'a ', ['view', 'b'], '\n c', ['view', '\n'], 'd'], ['view', 'e']])
  assert.equal(style('p').fg, 0xff0000ff); assert.deepEqual(style('b').pad, [2, 2, 2, 2])
  const [a, b] = document.querySelectorAll('p').map((p: any) => app.nodes.get(p._o.id)!.props)
  assert.equal(a.yi, b.yi); assert.equal(b.y, undefined)
  app.clear()
  document.querySelector('b').firstChild.data = 'B'; await app.settle()
  assert.deepEqual(app.clear().map(o => o[0]), ['p'])
  document.querySelector('p').remove(); await app.settle()
  assert.deepEqual(app.leaks(), [])
  assert.ok(node('p'))
})

test('fields, checkbox, select, list markers, pseudo-elements', async () => {
  const { node, tree, app, document } = await setup('<input value="v" placeholder="h" maxlength="3"><textarea>t</textarea><input type="checkbox" checked><select><option>one<option selected>two</select><ol start="3"><li>x</ol><q>y</q><button>go</button>', 'button::after { content: "!" }')
  assert.deepEqual([node('input').kind, node('input').props.value, node('input').props.placeholder, node('input').props.maxLength], ['input', 'v', 'h', 3])
  assert.deepEqual([node('textarea').kind, node('textarea').props.value, node('textarea').kids], ['textarea', 't', []])
  assert.equal(node('[type=checkbox]').props.shapes!.length, 2)
  assert.deepEqual(tree('select'), ['view', 'two ▾'])
  assert.deepEqual(tree('li'), ['view', ['view', '3. '], 'x'])
  assert.deepEqual(tree('button'), ['view', 'go', ['view', '!']])
  document.querySelector('style').sheet.deleteRule(0); await app.settle()
  assert.deepEqual(tree('button'), ['view', 'go'])
  assert.deepEqual(app.leaks(), [])
})

test('sheets: insertRule, adoptedStyleSheets, getComputedStyle, order', async () => {
  const { app, document, style } = await setup('<div></div>', 'div { width: 10px }')
  const { getComputedStyle, CSSStyleSheet } = app.window, div = document.querySelector('div')
  document.querySelector('style').sheet.insertRule('div { width: 20px }', 1)
  assert.equal(getComputedStyle(div).width, '20px')
  const s = new CSSStyleSheet(); s.replaceSync('div { width: 30px; color: rgb(1 2 3) }'); document.adoptedStyleSheets = [s]
  assert.deepEqual([getComputedStyle(div).getPropertyValue('width'), getComputedStyle(div).color], ['30px', 'rgb(1, 2, 3)'])
  div.style.width = '40px'; await app.settle()
  assert.equal(style('div').w, 40)
})

test('svg: shapes, strokes, groups, gradients, text, foreignObject', async () => {
  const { node, document, app } = await setup(`<svg viewBox="0 0 100 50" width="200"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="100%" stop-color="blue" stop-opacity=".5"/></linearGradient></defs>
    <g transform="translate(10 5)" opacity=".5" stroke="#00f"><circle cx="5" cy="5" r="5" fill="url(#g)"/><line x2="10" pathLength="1" stroke-dasharray="0.5" stroke-width="2" stroke-linecap="round"/></g>
    <text x="1" y="2" text-anchor="middle">hi <tspan>there</tspan><tspan x="3">you</tspan></text><path class="p" d="M0 0H1"/><foreignObject x="1" y="2" width="30" height="20"><div>in</div></foreignObject></svg>`, '.p { fill: none; stroke: currentColor; transform: rotate(90deg) }')
  const { props, kids } = node('svg'), [circle, line, text, tspan, path] = props.shapes!
  assert.deepEqual([props.box, props.natural], [[0, 0, 100, 50], [200, 100]])
  assert.deepEqual([circle.fill, circle.stroke, circle.opacity, circle.m], [{ linear: [0, 0, 10, 0], stops: [[0xff0000ff, 0], [0x0000ff80, 1]] }, 0x0000ffff, .5, [1, 0, 0, 1, 10, 5]])
  assert.deepEqual([line.strokeW, line.cap, line.dash], [2, 'round', [5, 5]])
  assert.deepEqual([text.text!.t, text.text!.anchor, tspan.text!.t, tspan.text!.x], ['hi there', 'middle', 'you', 3])
  assert.deepEqual([path.fill, path.stroke, path.m!.map(Math.round)], [undefined, 0xff, [0, 1, -1, 0, 0, 0]])
  assert.equal(app.nodes.get(kids[0])!.kids.length, 1)
  document.querySelector('circle').setAttribute('r', '6'); await app.settle()
  assert.match(node('svg').props.shapes![0].d!, /A6 6/)
})

test('animation: the compositor runs transform and opacity, JavaScript the rest', async () => {
  const { app, document } = await setup('<div></div><p></p>', 'div { transition: opacity .03s ease-out } .on { opacity: 0 } @keyframes k { to { height: 9px } } p.k { animation: k .03s } p.s { animation: s .02s infinite } @keyframes s { to { transform: rotate(360deg) } }')
  const div = document.querySelector('div'), p = document.querySelector('p'), log: string[] = [], id = div._o.id
  for (const t of ['transitionrun', 'transitionend', 'animationstart', 'animationend', 'animationiteration']) document.addEventListener(t, (e: any) => log.push(t + ' ' + (e.propertyName ?? e.animationName)))
  const take = (kind: string) => app.clear().filter(o => o[0] === kind) as any[]
  app.clear()
  div.className = 'on'; await app.settle(30)
  let ops = app.clear() as any[]
  assert.deepEqual(ops.filter(o => o[0] === 'f'), [])
  const a = ops.find(o => o[0] === 'a')
  assert.equal(a[1], id)
  assert.deepEqual(a[3].frames, [{ offset: 0, ease: [0, 0, .58, 1], opacity: 1 }, { offset: 1, ease: [0, 0, .58, 1], opacity: 0 }])
  assert.deepEqual([a[3].ms, a[3].iterations, a[3].fill], [30, 1, 'backwards'])
  assert.deepEqual(ops.filter(o => o[0] === 'x'), [['x', id, a[2]]])
  assert.deepEqual(log.splice(0), ['transitionrun opacity', 'transitionend opacity'])

  p.className = 'k'; await app.settle(30)
  assert.ok(take('p').some(o => o[2].y?.h !== undefined))
  assert.deepEqual(log.splice(0), ['animationstart k', 'animationend k'])

  p.className = 's'; await app.settle(30)
  ops = app.clear() as any[]
  assert.equal(ops.filter(o => o[0] === 'a').length, 1)
  assert.deepEqual(ops.find(o => o[0] === 'a')[3].frames.map((f: any) => f.tf), [[['rotate', 0, 0, 0, 1]], [['rotate', 360, 0, 0, 1]]])
  assert.ok(log.filter(l => l === 'animationiteration s').length > 1)
  p.className = ''; await app.settle()
  assert.equal(take('x').length, 1)

  // Held at the end, read while it runs, then taken over by a pause and a seek.
  const b = div.animate({ transform: ['none', 'translateX(100px)'] }, { duration: 1000, fill: 'both' }); await app.settle()
  assert.equal(take('a').length, 1)
  const x = Number(/, ([\d.]+), 0\)$/.exec(app.window.getComputedStyle(div).transform)![1])
  assert.ok(x > 0 && x < 50, String(x))
  b.pause(); b.currentTime = 500; await app.settle()
  ops = app.clear() as any[]
  assert.equal(ops.filter(o => o[0] === 'x').length, 1)
  assert.deepEqual(ops.filter(o => o[0] === 'f').at(-1)[2].tf, [['translate', 50, 0, 0]])
  b.play(); await app.settle()
  ops = app.clear() as any[]
  assert.ok(ops.find(o => o[0] === 'a')[3].delay <= -500)
  // Two on one property, and an easing the compositor lacks, stay here.
  div.animate({ scale: [1, 2] }, 1000); div.animate({ opacity: [0, 1] }, { duration: 1000, easing: 'steps(3)' }); await app.settle()
  ops = app.clear() as any[]
  assert.deepEqual([ops.filter(o => o[0] === 'a').length, ops.some(o => o[0] === 'x'), ops.some(o => o[0] === 'f')], [0, true, true])
  for (const y of div.getAnimations()) y.cancel()
  div.remove(); await app.settle()
  assert.deepEqual(app.leaks(), [])
})

test('layout is read with the pending ops, once', async () => {
  const asked: any[] = []
  const { app, document } = await setup('<div style="padding:5px"></div>', '', { onSync: m => { asked.push([m.q, m.ops.length]); return m.q === 'scroll' ? [1, 2, 300, 400, 100, 50] : m.ids.map(() => [10, 20, 100, 50]) } })
  const div = document.querySelector('div'), seen: number[] = []
  asked.length = 0
  div.append('x')
  assert.equal(div.getBoundingClientRect().right, 110); assert.equal(div.getBoundingClientRect().top, 20)
  assert.deepEqual(asked, [['rects', 2]])
  assert.deepEqual([div.scrollTop, div.scrollHeight, div.clientWidth], [2, 400, 100])
  new app.window.ResizeObserver((l: any[]) => seen.push(l[0].contentRect.width)).observe(div); await app.settle(10)
  assert.deepEqual(seen, [90])
})

test('hover and focus restyle, modal dialogs sit on top', async () => {
  const { app, document, node, style } = await setup('<div><button>a</button><dialog>d</dialog></div>', 'button:hover { opacity: .5 } button:focus-visible { color: red }')
  app.ui(node('button'), 'pointermove', undefined, { x: 1, y: 1, mods: 0, buttons: 0 }); await app.settle()
  assert.equal(style('button').opacity, .5)
  document.querySelector('button').focus(); await app.settle()
  assert.ok(app.ops.some(o => o[0] === 'focus' && o[1] === node('button').id))
  document.querySelector('dialog').showModal(); await app.settle()
  assert.equal(app.root.kids.at(-1), node('dialog').id)
  document.querySelector('dialog').close(); await app.settle()
  assert.equal(app.root.kids.length, 1)
  assert.deepEqual(app.leaks(), [])
})

test('shadow trees: scoped sheets, slots, host states, shared and removed sheets', async () => {
  const { app, document } = await setup('<x-a><b slot="t">1</b><i>2</i></x-a><x-a></x-a><p>p</p>', 'p { color: red } x-a.on { opacity: .5 }')
  const { getComputedStyle: css, CSSStyleSheet } = app.window, shared = new CSSStyleSheet(), [one, two] = document.querySelectorAll('x-a')
  shared.replaceSync(':host { display: block } :host([big]) p { width: 9px } p { color: blue } ::slotted(b) { color: lime }')
  for (const h of [one, two]) { h.attachShadow({ mode: 'open' }).innerHTML = '<p>in</p><slot name="t"></slot><slot></slot>'; h.shadowRoot.adoptedStyleSheets = [shared] }
  one.shadowRoot.append(Object.assign(document.createElement('style'), { textContent: 'p { height: 7px }' }))
  await app.settle()
  const p1 = one.shadowRoot.querySelector('p'), p2 = two.shadowRoot.querySelector('p'), p = document.querySelector('p')
  assert.deepEqual([css(p).color, css(p1).color, css(p2).color], ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(0, 0, 255)'])
  assert.deepEqual([css(p1).height, css(p2).height, css(p).height], ['7px', 'auto', 'auto'])
  assert.deepEqual([css(one).display, css(one.querySelector('b')).color, css(one.querySelector('i')).color], ['block', 'rgb(0, 255, 0)', 'rgb(0, 0, 0)'])
  one.setAttribute('big', ''); one.className = 'on'
  assert.deepEqual([css(p1).width, css(p2).width, css(one).opacity], ['9px', 'auto', '0.5'])
  shared.insertRule('p { height: 3px }', 0)
  assert.equal(css(p2).height, '3px')
  one.shadowRoot.querySelector('style').remove()
  assert.equal(css(p1).height, '3px')
  two.remove(); await app.settle(); document.body.append(two); await app.settle()
  assert.equal(css(p2).color, 'rgb(0, 0, 255)')
  assert.deepEqual(app.leaks(), [])
})

test('roles, values and labels for a screen reader', async () => {
  const { app, document, node } = await setup('<h2>T</h2><a href="#">l</a><a>n</a><button role="tab">b</button><label for="n">Your <b>name</b></label><input id="n"><input id="c" type="checkbox"><label for="c">Agree</label><select><option>One</option><option>Two</option></select><progress value="3" max="9"></progress><h3 role="presentation">x</h3>', '')
  const a = (s: string) => { const { role, label, aria } = node(s).props; return [role, label, aria] }
  assert.deepEqual([a('h2'), a('a'), a('a:not([href])')], [['heading', undefined, { level: '2' }], ['link', undefined, undefined], [undefined, undefined, undefined]])
  assert.deepEqual([a('button')[0], a('h3'), a('progress')], ['tab', ['presentation', undefined, undefined], ['progressbar', undefined, { valuenow: '3' }]])
  assert.deepEqual([a('#n'), a('#c')], [[undefined, 'Your name', undefined], ['checkbox', 'Agree', { checked: 'false' }]])
  assert.deepEqual(a('select')[2], { valuetext: 'One' })
  document.querySelector('select').selectedIndex = 1; document.querySelector('[for=c]').textContent = 'Yes'; await app.settle()
  assert.deepEqual([a('select')[2], a('#c')[1]], [{ valuetext: 'Two' }, 'Yes'])
})

test('text-transform changes the text that is sent, not the DOM', async () => {
  const { app, document } = await setup('<p class="u">Straße <b>b</b></p><p class="c">don\'t be a well-known one</p><svg><text class="u">s</text></svg>', '.u { text-transform: uppercase } .c { text-transform: capitalize } .l { text-transform: lowercase }')
  assert.equal(app.text(), "STRASSE B\nDon't Be A Well-Known One")
  assert.equal(app.all(n => n.kind === 'svg')[0].props.shapes![0].text!.t, 'S')
  assert.equal(document.querySelector('p').textContent, 'Straße b')
  document.querySelector('p').className = 'l'; await app.settle()
  assert.equal(app.text(), "straße b\nDon't Be A Well-Known One")
})

test('selection: from the core, to the core, copy', async () => {
  const { app, document, node } = await setup('<p id="a">one</p><p id="b">Maße <b>two</b></p><ul><li>x</li></ul>', '#b { text-transform: uppercase }')
  const sel = document.getSelection(), log: string[] = [], text = (s: string) => document.querySelector(s).firstChild, id = (s: string) => text(s)._o.id
  document.addEventListener('selectionchange', () => log.push(sel.type + ' ' + sel.direction + ' ' + sel))
  const picks = () => (app.clear() as any[]).filter(o => o[0] === 'pick')
  app.receive({ k: 'select', a: [id('#b'), 4], b: [id('#a'), 1] }); await app.settle() // MASS|E
  assert.deepEqual([sel.anchorNode === text('#b'), sel.anchorOffset, sel.focusNode === text('#a'), sel.focusOffset, log.splice(0)], [true, 3, true, 1, ['Range backward neMaß']])
  app.receive({ k: 'select' }); await app.settle()
  assert.deepEqual([sel.rangeCount, log.splice(0), picks()], [0, ['None none '], []])
  sel.selectAllChildren(document.body); await app.settle()
  assert.deepEqual(picks(), [['pick', id('#a'), 0, id('li'), 1]])
  sel.setBaseAndExtent(text('#b'), 4, text('#a'), 0); await app.settle()
  assert.deepEqual(picks(), [['pick', id('#b'), 5, id('#a'), 0]])
  sel.removeAllRanges(); await app.settle()
  assert.deepEqual(picks(), [['pick']])
  assert.equal(app.ui(app.root, 'copy'), false)
  document.addEventListener('copy', (e: any) => { e.clipboardData.setData('text', 'mine'); e.preventDefault() })
  assert.equal(app.ui(app.root, 'copy'), true)
  assert.deepEqual(app.calls.at(-1), { m: 'clipboard.writeText', a: { text: 'mine' } })
  assert.equal(app.all(n => n.style.noSelect === true).length > 0, true)
  document.body.innerHTML = '<table><colgroup span="2"></colgroup><tr><td colspan="2" rowspan="3">c</td><td colspan="1"></td></tr></table>'; await app.settle()
  const p = node('td').props
  assert.deepEqual([p.colSpan, p.rowSpan, node('colgroup')?.props.span, node('td + td').props.colSpan], [2, 3, 2, undefined])
  document.querySelector('td').setAttribute('rowspan', '0'); document.querySelector('td').colSpan = 0; await app.settle()
  assert.deepEqual([node('td').props.rowSpan, node('td').props.colSpan], [0, undefined]) // 0: to the end of the row group
})

test('cut and paste: one event each, preventable, then beforeinput and input', async () => {
  const { app, document, node } = await setup('<input value="ab"><p>text</p>')
  const el = document.querySelector('input'), log: any[] = []
  let stop = '', data: any
  for (const t of ['copy', 'cut', 'paste', 'beforeinput', 'input']) document.addEventListener(t, (e: any) => {
    log.push([t, e.isTrusted, e.clipboardData ? e.clipboardData.getData('text') : e.inputType + ' ' + e.data])
    if (e.clipboardData) { data = e.clipboardData; data.setData('text/plain', 'mine') }
    if (stop === t) e.preventDefault()
  })
  const writes = () => app.calls.filter((c: any) => c.m === 'clipboard.writeText').length
  assert.equal(app.ui(node('input'), 'paste', 'new'), false)
  assert.equal(data.getData('text'), '') // not readable after the event
  assert.equal(app.ui(node('input'), 'beforeinput', 'new', { how: 'insertFromPaste' }), false)
  app.ui(node('input'), 'input', 'abnew', { start: 5, end: 5, how: 'insertFromPaste' })
  assert.deepEqual(log.splice(0), [['paste', true, 'new'], ['beforeinput', true, 'insertFromPaste new'], ['input', true, 'insertFromPaste new']])
  assert.equal(el.value, 'abnew')
  assert.equal(app.ui(node('input'), 'cut'), false)
  assert.equal(app.ui(node('input'), 'beforeinput', '', { how: 'deleteByCut' }), false)
  app.ui(node('input'), 'input', 'ab', { start: 2, end: 2, how: 'deleteByCut' })
  assert.deepEqual(log.splice(0), [['cut', true, ''], ['beforeinput', true, 'deleteByCut null'], ['input', true, 'deleteByCut null']])
  app.ui(node('input'), 'input', 'abc')
  assert.deepEqual(log.splice(0), [['input', true, 'insertText null']])
  stop = 'beforeinput'; assert.equal(app.ui(node('input'), 'beforeinput', 'x', { how: 'insertFromPaste' }), true)
  stop = 'paste'; assert.equal(app.ui(app.root, 'paste', 'x'), true)
  assert.equal(writes(), 0) // a paste never writes the clipboard
  stop = 'cut'; assert.equal(app.ui(node('input'), 'cut'), true)
  assert.equal(writes(), 1)
  log.length = 0; stop = ''
  // A script can't cause one
  const calls = app.calls.length
  for (const c of ['paste', 'cut', 'copy']) assert.equal((document as any).execCommand(c), false)
  assert.deepEqual([log, app.calls.length, el.value], [[], calls, 'abc'])
})

test('meta color-scheme: added, changed, before another, removed', async () => {
  const { app, document } = await setup('<p>a</p><i>b</i>', 'p { background: light-dark(white, black) } i { color-scheme: light; background: light-dark(white, black) }', { info: { dark: true } })
  const bg = async () => { await app.settle(); return ['p', 'i'].map(s => document.defaultView.getComputedStyle(document.querySelector(s)).backgroundColor === 'rgb(0, 0, 0)' ? 'dark' : 'light').join(' ') }
  assert.equal(await bg(), 'light light')
  document.head.insertAdjacentHTML('beforeend', '<meta name="Color-Scheme" content="light dark">'); assert.equal(await bg(), 'dark light')
  const first = document.createElement('meta'); first.name = 'color-scheme'
  document.head.prepend(first); assert.equal(await bg(), 'dark light')
  first.content = 'light'; assert.equal(await bg(), 'light light')
  first.setAttribute('name', 'other'); assert.equal(await bg(), 'dark light')
  document.querySelector('[name=Color-Scheme]').remove(); assert.equal(await bg(), 'light light')
  document.head.innerHTML += '<meta name="color-scheme" content="dark">'; assert.equal(await bg(), 'dark light')
})

test('the window gets html\'s scheme and scrollbar', async () => {
  const { app, document } = await setup('<p>a</p>', '.d { color-scheme: dark; scrollbar-width: none }')
  const root = () => { const { dark, noBar } = app.nodes.get(app.root.id)!.style; return [!!dark, !!noBar] }
  assert.deepEqual(root(), [false, false])
  document.documentElement.className = 'd'; await app.settle()
  assert.deepEqual(root(), [true, true])
  const bars = () => { const { scrollbarWidth, scrollbarColor } = app.nodes.get(app.root.id)!.style; return [scrollbarWidth, scrollbarColor] }
  assert.deepEqual(bars(), [undefined, undefined])
  document.documentElement.style.cssText = 'scrollbar-width: thin; scrollbar-color: red blue'; await app.settle()
  assert.deepEqual(bars(), ['thin', [0xff0000ff, 0x0000ffff]])
  document.documentElement.style.cssText = ''; document.documentElement.className = ''; await app.settle()
  assert.deepEqual([bars(), root()], [[undefined, undefined], [false, false]])
})

test('a block button is as wide as its label, except in flex and grid', async () => {
  const { document, app, style } = await setup('<div class="p"><button class="b">a</button><input type="submit" class="f"><select class="b"></select><button id="i">c</button><button class="b w">d</button><button class="b abs">e</button><p class="b">p</p></div>', '.b { display: block } .f { display: flex } .w { width: 100% } .abs { position: absolute } .flex { display: flex; flex-direction: column }')
  const widths = () => ['button', 'input', 'select', '#i', '.w', '.abs', 'p.b'].map(s => app.nodes.get(document.querySelector(s)._o.id)!.style.w ?? 'auto')
  assert.deepEqual(widths(), ['fit-content', 'fit-content', 'fit-content', 'auto', [0, 100], 'auto', 'auto'])
  document.querySelector('div').className = 'flex'; await app.settle()
  assert.deepEqual(widths(), ['auto', 'auto', 'auto', 'auto', [0, 100], 'auto', 'auto'])
})

test('cellpadding and cellspacing, and a change of cellpadding', async () => {
  const { app, document, style } = await setup('<table cellpadding="4" cellspacing="6"><tr><td>a</td><th>b</th><td class="own">c</td></tr></table>', '.own { padding: 1px }')
  const pads = () => ['td', 'th', '.own'].map(s => document.defaultView.getComputedStyle(document.querySelector(s)).paddingLeft)
  assert.deepEqual(pads(), ['4px', '4px', '1px'])
  assert.match(document.defaultView.getComputedStyle(document.querySelector('table')).getPropertyValue('border-spacing'), /^6px/)
  document.querySelector('table').cellPadding = '9'; await app.settle()
  assert.deepEqual([pads(), style('td').pad], [['9px', '9px', '1px'], [9, 9, 9, 9]])
})

test('cols and rows of a textarea', async () => {
  const { app, document, node } = await setup('<textarea></textarea><input cols="5">')
  const el = document.querySelector('textarea'), size = async (set: () => void) => { set(); await app.settle(); const { cols, rows } = node('textarea').props; return [cols, rows] }
  assert.deepEqual(await size(() => {}), [undefined, undefined])
  assert.deepEqual(await size(() => { el.setAttribute('cols', '30'); el.rows = 6 }), [30, 6])
  assert.deepEqual(await size(() => { el.cols = 20; el.setAttribute('rows', '-3') }), [undefined, undefined])
  assert.deepEqual(await size(() => { el.setAttribute('cols', '0'); el.setAttribute('rows', '4') }), [undefined, 4])
  app.ui(node('textarea'), 'input', 'typed'); assert.deepEqual(await size(() => {}), [undefined, 4])
  assert.deepEqual(await size(() => el.removeAttribute('rows')), [undefined, undefined])
  // An input has cols from its size, if its type shows text.
  const input = document.querySelector('input'), cols = async (type: string | null, size: string | null) => {
    for (const [k, v] of Object.entries({ type, size })) if (v === null) input.removeAttribute(k); else input.setAttribute(k, v)
    await app.settle(); return node('input').props.cols
  }
  assert.equal(node('input').props.cols, undefined)
  for (const type of [null, 'text', 'search', 'url', 'tel', 'EMAIL', 'password', 'nonsense']) assert.equal(await cols(type, '5'), 5, String(type))
  for (const type of ['number', 'date', 'time', 'button', 'checkbox', 'range', 'file']) assert.equal(await cols(type, '5'), undefined, type)
  for (const size of [null, '20', '0', '-1', 'x']) assert.equal(await cols('text', size), undefined, String(size))
})
