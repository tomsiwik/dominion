// Made by build.mjs from page.js and packages/{dom,css,runtime}. Do not edit.
// @ts-nocheck
const modules: any = {"page.js": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.openPage = openPage;
exports.forget = forget;
exports.flush = flush;
const render_ts_1 = require("dom/src/render.ts");
const core_ts_1 = require("runtime/src/core.ts");
const window_ts_1 = require("runtime/src/window.ts");
function openPage(bridge) {
    const window = {};
    for (const k of ["console", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "queueMicrotask", "performance", "URL", "URLSearchParams", "AbortController"])
        window[k] = globalThis[k];
    window.__dominion = bridge;
    bridge.rt = (0, core_ts_1.createRuntime)(bridge);
    (0, window_ts_1.installWindow)(window, bridge.rt);
    return window;
}
function forget(document) {
    const at = render_ts_1.renderers.findIndex((r) => r.doc === document);
    if (at >= 0)
        render_ts_1.renderers.splice(at, 1);
}
function flush(document) {
    const r = render_ts_1.renderers.find((r) => r.doc === document);
    r?.flush();
    r?.send();
}
},
"dom/src/render.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.Renderer = exports.renderers = void 0;
exports.addStyleSheet = addStyleSheet;
exports.attach = attach;
const next_1 = require("css/src/next/runtime.ts");
const motion_1 = require("css/src/next/motion.ts");
const cssom_1 = require("css/src/next/cssom.ts");
const resolve_1 = require("css/src/next/resolve.ts");
const dom_ts_1 = require("dom/src/dom.ts");
const animate_ts_1 = require("dom/src/animate.ts");
const events_ts_1 = require("dom/src/events.ts");
const range_ts_1 = require("dom/src/range.ts");
const forms_ts_1 = require("dom/src/forms.ts");
const input_ts_1 = require("dom/src/input.ts");
const observe_ts_1 = require("dom/src/observe.ts");
const shapes_ts_1 = require("dom/src/shapes.ts");
const NONE = [], FAST = /^(transform|translate|rotate|scale|opacity|background-color)$/;
const FIELD = /^(checkbox|radio|submit|button|reset|image|hidden|range|color|file)$/;
const ROLES = { button: 'button', summary: 'button', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', select: 'combobox', progress: 'progressbar' };
const INPUT_ROLES = { checkbox: 'checkbox', radio: 'radio', range: 'slider', submit: 'button', button: 'button', reset: 'button' };
const roleOf = (el) => el.localName === 'a' ? el.hasAttribute('href') ? 'link' : undefined : el instanceof forms_ts_1.HTMLInputElement ? INPUT_ROLES[el.type] : ROLES[el.localName];
const sheets = [];
exports.renderers = [];
function addStyleSheet(sheet) {
    sheets.push(sheet);
    for (const r of exports.renderers) {
        r.styler.addSheet(sheet);
        r.restyleAll();
    }
}
function attach(doc) {
    const rt = doc.defaultView?.__dominion?.rt;
    if (!rt || doc._wake)
        return;
    exports.renderers.push(new Renderer(doc, rt));
    events_ts_1.EventTarget._wheelWanted = () => { for (const r of exports.renderers)
        r.wake(); };
}
class Renderer {
    doc;
    rt;
    styler;
    user;
    nodes = new Map();
    ops = [];
    gone = [];
    nextId = 1;
    scheduled = false;
    all = true;
    html = null;
    view;
    title = null;
    numbers = new WeakMap();
    nextStyle = 1;
    fonts = new Map();
    labelOf = new WeakMap();
    derived = new WeakMap();
    top = [];
    rects = new Map();
    scrolls = new Map();
    boxes = new Map();
    asked = false;
    quiet = false;
    constructor(doc, rt) {
        this.doc = doc;
        this.rt = rt;
        this.user = new input_ts_1.Input(doc);
        const { width, height, dark } = rt.info;
        this.styler = (0, next_1.createStyler)(sheets.slice(), { width, height, dark, hover: true });
        this.view = this.put(null, 'view', '{}');
        this.ops.push(`["r",${this.view.id}]`);
        doc._wake = () => this.wake();
        doc._focusChanged = el => { this.user.focus(el); if (!this.quiet) {
            this.flush();
            this.ops.push(`["focus",${el?._o?.id ?? 0}]`);
            this.wake();
        } };
        doc._selected = el => { if (el._o) {
            this.ops.push(`["sel",${el._o.id},${el.selectionStart},${el.selectionEnd}]`);
            this.wake();
        } };
        doc._value = (el, prop) => { this.flush(); return el._c ? (0, resolve_1.resolved)(el._c, prop, this.used(el)) : ''; };
        doc._moved = el => this.moved(el);
        doc._compose = el => this.compose(el);
        doc._layout = this.layout();
        doc._sheet = (el, text) => this.sheet(el, text);
        doc._sheetsChanged = (root) => { if (root === doc || root.host._c) {
            this.adopt(root);
            this.changed(root);
        } };
        doc._metaChanged = () => { this.metas = true; this.wake(); };
        doc._computed = (el, pe) => this.computed(el, pe);
        const env = (e) => { if (this.styler.setEnv(e))
            this.all = true; this.forget(); this.wake(); this.observe(); };
        rt.on('window:resize', (d) => env({ width: d.width, height: d.height }));
        rt.on('theme', (d) => env({ dark: d.dark }));
        rt.on('select', (a, b) => this.select(a, b));
        doc._picked = () => this.pick();
        rt.on('ui', (id, t, v, m) => this.input(id, t, v, m));
        this.wake();
    }
    sheets = new Map();
    sheet(el, text) {
        const was = this.sheets.get(el);
        if (was) {
            was.stop();
            this.sheets.delete(el);
            this.styler.setSheet(el, null, 0, this.scope(was.root));
            this.changed(was.root);
        }
        if (text === null)
            return null;
        const sheet = new cssom_1.CSSStyleSheet({ media: el.getAttribute('media') ?? '' }), root = el.getRootNode();
        sheet.replaceSync(text);
        sheet.ownerNode = el;
        sheet._text = text;
        this.sheets.set(el, { sheet, root, stop: sheet._listen(() => this.order(root)) });
        this.order(root);
        return sheet;
    }
    scope(root) { return root === this.doc ? undefined : root; }
    changed(root) { if (root === this.doc)
        this.restyleAll();
    else if (root.host._c) {
        root.host._f |= dom_ts_1.DEEP;
        (0, dom_ts_1.markStyle)(root.host);
    } }
    order(root) {
        let i = 1;
        for (const el of root.querySelectorAll('style,link')) {
            const s = this.sheets.get(el);
            if (s)
                this.styler.setSheet(el, s.sheet._sheet(), i++, this.scope(root));
        }
        this.changed(root);
    }
    adopted = new Map();
    adopt(root) {
        this.unadopt(root);
        const list = root._sheets.map((sheet, i) => { const set = () => this.styler.setSheet(sheet, sheet._sheet(), 1e6 + i, this.scope(root)); set(); return { sheet, stop: sheet._listen(() => { set(); this.changed(root); }) }; });
        if (list.length)
            this.adopted.set(root, list);
    }
    unadopt(root) {
        for (const a of this.adopted.get(root) ?? []) {
            a.stop();
            this.styler.setSheet(a.sheet, null, 0, this.scope(root));
        }
        this.adopted.delete(root);
    }
    computed(el, pe) {
        const get = (name) => {
            this.flush();
            let c = el._c;
            if (c && pe)
                c = this.styler.pseudo(c, pe.replace(/^::?/, ''));
            if (!c)
                return '';
            if (el._anims && !pe)
                c = (0, motion_1.override)(c, (0, animate_ts_1.overlay)(el));
            const box = !pe && c.display !== 'none' && /^(width|height|padding|transform|perspective|top|right|bottom|left|inset|margin)/.test(name) ? this.used(el) : undefined;
            return (0, resolve_1.resolved)(c, name, box);
        };
        return new Proxy({ getPropertyValue: get, getPropertyPriority: () => '', length: 0 }, { get: (o, k) => typeof k !== 'string' || k in o ? o[k] : k === 'cssText' ? '' : get(k === 'cssFloat' ? 'float' : (0, dom_ts_1.hyphen)(k)) });
    }
    metas = true;
    restyleAll() { this.all = true; this.wake(); }
    wake() { if (!this.scheduled) {
        this.scheduled = true;
        queueMicrotask(() => { if (this.scheduled)
            this.flush(); this.send(); });
    } }
    send() { if (this.ops.length) {
        this.rt.sendJson(`{"k":"ops","o":[${this.ops.join(',')}]}`);
        this.ops = [];
        this.observe();
    } }
    forget() { this.rects.clear(); this.scrolls.clear(); this.boxes.clear(); }
    observe() {
        if (this.asked || !(0, observe_ts_1.measuring)())
            return;
        this.asked = true;
        this.doc.defaultView.requestAnimationFrame(() => { this.asked = false; (0, observe_ts_1.measure)(); });
    }
    flush() {
        const doc = this.doc;
        if (doc._flushing)
            return;
        this.scheduled = false;
        const had = this.ops.length;
        doc._flushing = true;
        try {
            for (const n of doc._removed)
                if (!n.isConnected)
                    this.release(n);
            doc._removed = [];
            const html = doc.documentElement;
            if (this.metas) {
                this.metas = false;
                if (this.styler.setSchemes(doc.querySelectorAll('meta[content]').filter((m) => /^color-scheme$/i.test(m.name)).map((m) => m.content)))
                    this.all = true;
            }
            if (doc._rootChanged || html !== this.html) {
                doc._rootChanged = false;
                doc._titleChanged = true;
                this.html = html;
            }
            const { _dirtyStyle: style, _dirtyKids: kids } = doc;
            doc._dirtyStyle = [];
            doc._dirtyKids = [];
            if (html) {
                if (this.all || !html._c) {
                    this.all = false;
                    this.restyle(html, null, true);
                }
                for (const el of style)
                    if (el._f & dom_ts_1.STYLE) {
                        el._f &= ~dom_ts_1.STYLE;
                        this.again(el, false);
                    }
                for (const el of kids)
                    if (el._f & dom_ts_1.KIDS) {
                        el._f &= ~dom_ts_1.KIDS;
                        if (el.localName === 'head')
                            doc._titleChanged = true;
                        if (!el._c)
                            continue;
                        this.mark(el);
                        this.again(el, true);
                        each(el, c => { if (c.nodeType === 1 && (!c._c || c._f & dom_ts_1.DEEP))
                            this.restyle(c, el, false); });
                    }
            }
            const lower = doc._dirtyLower;
            for (let i = 0; i < lower.length; i++) {
                const el = lower[i];
                if (!(el._f & dom_ts_1.LOWER))
                    continue;
                el._f &= ~dom_ts_1.LOWER;
                if (el.localName === 'title')
                    doc._titleChanged = true;
                if (el.localName === 'option') {
                    const s = el.closest('select');
                    if (s?._o)
                        this.lower(s);
                    continue;
                }
                if (!el._c)
                    continue;
                const svg = this.svgOf(el);
                if (svg && svg !== el)
                    this.mark(svg);
                else if (el._o || el === html)
                    this.lower(el);
            }
            doc._dirtyLower = [];
            this.root();
        }
        finally {
            doc._flushing = false;
        }
        if (this.gone.length) {
            for (const id of this.gone)
                this.ops.push(`["d",${id}]`);
            this.gone = [];
        }
        if (this.ops.length !== had)
            this.forget();
    }
    again(el, children) {
        for (const e of this.styler.invalidate(el, children)) {
            const p = (0, dom_ts_1.shownParent)(e);
            if (e.isConnected && (!p || p._c))
                this.restyle(e, p, false);
        }
    }
    restyle(el, parent, deep) {
        const old = el._c;
        if (el._f & dom_ts_1.DEEP) {
            el._f &= ~dom_ts_1.DEEP;
            deep = true;
        }
        if (!old && el._shadow?._sheets.length)
            this.adopt(el._shadow);
        const c = this.styler.compute(el, parent?._c ?? null);
        if (c === old && !deep)
            return;
        el._c = c;
        if (c !== old) {
            if (old || c.start || c.raw['animation-name'])
                this.doc._clock.style(el, old, c, n => this.styler.keyframes(n));
            this.mark(el);
            if (old && /flex|grid/.test(old.display) !== /flex|grid/.test(c.display))
                each(el, k => { if (k.nodeType === 1)
                    this.mark(k); });
            if (parent && (!old || (old.display === 'none') !== (c.display === 'none') || el.localName === 'br'))
                this.mark(parent);
        }
        if (c.display === 'none') {
            if (old && old.display !== 'none')
                each(el, k => this.drop(k));
            return;
        }
        each(el, k => { if (k.nodeType === 1)
            this.restyle(k, el, false); });
    }
    mark(el) { if (!(el._f & dom_ts_1.LOWER)) {
        el._f |= dom_ts_1.LOWER;
        this.doc._dirtyLower.push(el);
    } }
    svgOf(el) {
        let top = null;
        for (let e = el; e && e.namespaceURI.endsWith('svg'); e = (0, dom_ts_1.shownParent)(e)) {
            if (e.localName === 'foreignObject')
                break;
            if (e.localName === 'svg')
                top = e;
        }
        return top;
    }
    root() {
        const { doc, html } = this;
        if (!html?._c)
            return;
        if (!html._o)
            this.lower(html);
        const own = (el) => el?._c ? el._over?.['background-color'] === undefined ? this.styler.style(el._c) : { ...this.styler.style(el._c), bg: this.ground(el) } : null;
        const h = own(html), b = own(doc.body), from = h.bg || h.layers ? h : b, over = h.ox || h.oy ? h : b;
        const style = { disp: 'block', w: [0, 100], h: [0, 100], ox: over?.ox ?? 'auto', oy: over?.oy ?? 'auto', bg: from?.bg, layers: from?.layers, dark: h.dark, noBar: h.noBar, scrollbarWidth: h.scrollbarWidth, scrollbarColor: h.scrollbarColor };
        const ev = ['click', 'pointerdown', 'pointerup', 'pointermove', 'contextmenu', 'keydown', 'keyup', 'scroll'];
        if (events_ts_1.EventTarget._wheel)
            ev.push('wheel');
        this.view = this.put(this.view, 'view', `{${this.style(style, true)},"ev":${JSON.stringify(ev)}}`);
        this.nodes.set(this.view.id, html);
        const kids = [html._o.id];
        for (const el of this.top)
            if (el._o) {
                const back = this.extra(el, 'backdrop');
                if (back)
                    kids.push(back);
                kids.push(el._o.id);
            }
        this.kids(this.view, kids);
        if (doc._titleChanged) {
            doc._titleChanged = false;
            const title = doc.title;
            if (title && title !== this.title) {
                this.title = title;
                this.rt.call('window.setTitle', { id: this.rt.ctx, title }).catch((e) => console.warn(e.message));
            }
        }
    }
    unsent = new Map();
    first(props) {
        if (!this.unsent.size || !props.startsWith('{"yi":'))
            return props;
        const n = parseInt(props.slice(6)), s = this.unsent.get(n);
        if (!s)
            return props;
        this.unsent.delete(n);
        return `{"yi":${n},"y":${JSON.stringify(s)}${props.slice(6 + String(n).length)}`;
    }
    put(o, kind, props) {
        if (o && o.kind === kind) {
            if (o.props !== props) {
                o.props = props;
                this.ops.push(`["p",${o.id},${this.first(props)}]`);
            }
            return o;
        }
        if (o) {
            this.gone.push(o.id);
            this.nodes.delete(o.id);
        }
        const id = this.nextId++;
        this.ops.push(`["c",${id},"${kind}",${this.first(props)}]`);
        return { id, kind, props, kids: NONE, extra: o?.extra ?? null };
    }
    kids(o, ids) {
        if (o.kids.length === ids.length && o.kids.every((id, i) => id === ids[i]))
            return;
        o.kids = ids;
        this.ops.push(`["k",${o.id},[${ids}]]`);
    }
    style(s, once = false) {
        if (once)
            return `"y":${JSON.stringify(s)}`;
        const n = this.numbers.get(s);
        if (n !== undefined)
            return `"yi":${n}`;
        this.numbers.set(s, this.nextStyle);
        this.unsent.set(this.nextStyle, s);
        return `"yi":${this.nextStyle++}`;
    }
    with(s, name, more) {
        let m = this.derived.get(s);
        if (!m)
            this.derived.set(s, m = new Map());
        let v = m.get(name);
        if (!v)
            m.set(name, v = { ...s, ...more });
        return v;
    }
    drop(n) {
        this.dropOne(n);
        if (n.nodeType === 1)
            each(n, k => this.drop(k));
    }
    dropOne(n) {
        const o = n._o ?? null;
        if (o) {
            this.gone.push(o.id);
            this.nodes.delete(o.id);
            for (const e of o.extra?.values() ?? [])
                this.dropExtra(e);
            n._o = null;
            const at = this.top.indexOf(n);
            if (at >= 0)
                this.top.splice(at, 1);
        }
    }
    dropExtra(e) { this.gone.push(e.id); this.nodes.delete(e.id); for (const k of e.extra?.values() ?? [])
        this.dropExtra(k); }
    release(n) {
        this.dropOne(n);
        if (n.nodeType !== 1)
            return;
        const el = n;
        if (el._anims)
            this.doc._ticker?.gone(el);
        el._c = null;
        el._f = 0;
        if (el._id) {
            this.nodes.delete(el._id);
            el._id = 0;
        }
        for (let k = el._first; k; k = k._next)
            this.release(k);
        if (el._shadow)
            this.unadopt(el._shadow);
        for (let k = el._shadow?._first ?? null; k; k = k._next)
            this.release(k);
    }
    anon(host, key, kind, props, kids = NONE, el = null) {
        host.extra ??= new Map();
        const o = this.put(host.extra.get(key) ?? null, kind, props);
        host.extra.set(key, o);
        this.kids(o, kids);
        if (el)
            this.nodes.set(o.id, el);
        return o;
    }
    slider(o, el, s) {
        const at = el._fraction, blue = el.disabled ? 0xd1d1d1ff : s.accent ?? 0x0075ffff;
        const part = (key, w, h, x, y, r, bg) => this.anon(o, key, 'view', `{"y":${JSON.stringify({ disp: 'block', pos: 'absolute', inset: [[-y, 50], null, null, x], w, h, rad: [r, r, r, r], bg })}}`, NONE, el).id;
        return [part('track', [0, 100], 6, 0, 3, 3, 0xd8d8d8ff), part('fill', [8 - 16 * at, 100 * at], 6, 0, 3, 3, blue), part('thumb', 16, 16, [-16 * at, 100 * at], 8, 8, blue)];
    }
    extra(el, name) {
        const c = this.styler.pseudo(el._c, name), o = el._o;
        if (!c || c.display === 'none' || name !== 'backdrop' && !c.content)
            return null;
        const ids = [], box = this.anon(o, name, 'view', `{${this.style(this.with(this.styler.style(c), 'made', { noSelect: true }))}}`, o.extra?.get(name)?.kids ?? NONE, el);
        c.content?.forEach((part, i) => {
            if (typeof part === 'string')
                ids.push(this.anon(box, 't' + i, 'text', `{"t":${JSON.stringify((0, shapes_ts_1.cased)(part, c.inh['text-transform']?.[0]))}}`).id);
            else if ('url' in part) {
                const src = this.file(part.url);
                if (src)
                    ids.push(this.anon(box, 't' + i, 'image', `{${this.style({}, false)},"src":${JSON.stringify(src)}}`).id);
            }
        });
        this.kids(box, ids);
        return box.id;
    }
    file(url) {
        try {
            url = new URL(url, this.doc.baseURI).href;
        }
        catch {
            return null;
        }
        if (url.startsWith('data:'))
            return url;
        if (/^blob:/.test(url) || new URL(url).origin !== new URL(this.doc.baseURI).origin)
            return /^https?:/.test(url) ? url : null;
        return this.rt.info.appPath + decodeURIComponent(new URL(url).pathname);
    }
    children(parent) {
        const ids = [];
        each(parent, n => {
            if (n instanceof dom_ts_1.Text) {
                const id = this.text(n, parent._c);
                if (id)
                    ids.push(id);
                return;
            }
            const el = n;
            if (n.nodeType !== 1 || !el._c || el._c.display === 'none') {
                if (n.nodeType === 1 && el._o)
                    this.drop(el);
                return;
            }
            if (!el._o || el._f & dom_ts_1.LOWER) {
                el._f &= ~dom_ts_1.LOWER;
                this.lower(el);
            }
            const top = el._modal || el.hasAttribute('popover');
            if (top) {
                if (!this.top.includes(el))
                    this.top.push(el);
            }
            else
                ids.push(el._o.id);
        });
        return ids;
    }
    text(n, c) {
        if (!n._data) {
            if (n._o)
                this.drop(n);
            return 0;
        }
        return (n._o = this.put(n._o ?? null, 'text', `{"t":${JSON.stringify((0, shapes_ts_1.cased)(n._data, c.inh['text-transform']?.[0]))}}`)).id;
    }
    lower(el) {
        const c = el._c;
        if (c.display === 'none') {
            this.drop(el);
            return;
        }
        const old = el._o, name = el.localName, base = this.styler.style(c);
        let kind = 'view', s = base, once = false, more = '', own = null;
        if (el === this.html || el === this.doc.body) {
            const h = this.html, taken = el === h || !(this.styler.style(h._c).bg || this.styler.style(h._c).layers), flows = el === h || !(this.styler.style(h._c).ox || this.styler.style(h._c).oy);
            s = this.with(base, 'root' + taken + flows, { ...taken && { bg: undefined, layers: undefined }, ...flows && { ox: undefined, oy: undefined } });
        }
        if (el._over && !Object.keys(el._over).every(k => FAST.test(k))) {
            s = this.styler.style((0, motion_1.override)(c, el._over));
            once = true;
        }
        if (name === 'br') {
            s = this.with(s, 'br', { ws: 'preserve-breaks' });
            own = o => [this.anon(o, 'br', 'text', '{"t":"\\n"}').id];
        }
        else if (name === 'textarea' || el instanceof forms_ts_1.HTMLInputElement && !FIELD.test(el.type)) {
            kind = name === 'textarea' ? 'textarea' : 'input';
            more = this.field(el);
            own = () => NONE;
        }
        else if (el instanceof forms_ts_1.HTMLInputElement) {
            if (el._checkable && c.raw.appearance?.[0] !== 'none') {
                kind = 'svg';
                more = check(el, s);
                own = () => NONE;
            }
            else if (el.type === 'range' && c.raw.appearance?.[0] !== 'none') {
                if (!s.pos)
                    s = this.with(s, 'range', { pos: 'relative' });
                own = o => this.slider(o, el, s);
            }
            else {
                const t = /^(submit|button|reset)$/.test(el.type) ? el.getAttribute('value') ?? (el.type === 'reset' ? 'Reset' : el.type === 'submit' ? 'Submit' : '') : '';
                own = o => t ? [this.anon(o, 't', 'text', `{"t":${JSON.stringify((0, shapes_ts_1.cased)(t, c.inh['text-transform']?.[0]))}}`).id] : NONE;
            }
        }
        else if (el instanceof forms_ts_1.HTMLSelectElement) {
            const t = (el.selectedOptions[0]?.text ?? '') + (c.raw.appearance?.[0] === 'none' ? '' : ' ▾');
            own = o => [this.anon(o, 't', 'text', `{"t":${JSON.stringify((0, shapes_ts_1.cased)(t, c.inh['text-transform']?.[0]))}}`).id];
        }
        else if (name === 'img') {
            const src = el.src && this.file(el.src);
            kind = 'image';
            if (src)
                more = `,"src":${JSON.stringify(src)}`;
            own = () => NONE;
        }
        else if (name === 'canvas') {
            kind = 'canvas';
            const e = el;
            more = `,"natural":[${e.width},${e.height}]${e._host ? `,"canvas":${e._host.id}` : ''}`;
            own = () => NONE;
        }
        else if (name === 'svg') {
            kind = 'svg';
            const box = (0, shapes_ts_1.viewBox)(el), inside = (0, shapes_ts_1.foreign)(el), aspect = el.getAttribute('preserveAspectRatio');
            more = `,"shapes":${JSON.stringify((0, shapes_ts_1.shapesOf)(el, (e, d) => this.shape(e, d)))}${box ? `,"box":[${box}]` : ''}${aspect ? `,"aspect":${JSON.stringify(aspect)}` : ''}`;
            const w = parseFloat(el.getAttribute('width') ?? ''), h = parseFloat(el.getAttribute('height') ?? '');
            more += `,"natural":[${w > 0 ? w : box && h > 0 ? h * box[2] / box[3] : 300},${h > 0 ? h : box && w > 0 ? w * box[3] / box[2] : 150}]`;
            own = () => inside.map(f => {
                const num = (k) => parseFloat(f.getAttribute(k) ?? '') || 0;
                f._o = this.put(f._o, 'view', `{${this.style({ ...this.styler.style(f._c), disp: 'block', pos: 'absolute', inset: [num('y'), null, null, num('x')], w: num('width'), h: num('height') }, true)}}`);
                this.nodes.set(f._o.id, f);
                this.kids(f._o, this.children(f));
                return f._o.id;
            });
        }
        if (name === 'button' || el instanceof forms_ts_1.HTMLInputElement && kind === 'view' || name === 'select') {
            const fit = /^(block|flex|grid|flow-root)$/.test(c.display) && (s.w ?? 'auto') === 'auto' && s.pos !== 'absolute' && s.pos !== 'fixed' && !stretches((0, dom_ts_1.shownParent)(el));
            s = this.with(s, 'label' + fit, { noSelect: true, ...fit && { w: 'fit-content' } });
        }
        let props = `{${this.style(s, once)}${more}`;
        if (name === 'td' || name === 'th' || name === 'col' || name === 'colgroup')
            for (const k of name[0] === 't' ? ['colSpan', 'rowSpan'] : ['span']) {
                const n = parseInt(el.getAttribute(k) ?? '');
                if (n > 1 || n === 0 && k === 'rowSpan')
                    props += `,"${k}":${n}`;
            }
        const ev = this.events(el, kind);
        if (ev.length)
            props += `,"ev":${JSON.stringify(ev)}`;
        if (el.hasAttribute('tabindex') || el.tabIndex >= 0)
            props += `,"tabIndex":${el.disabled ? -1 : el.tabIndex}`;
        props += this.access(el);
        const o = el._o = this.put(old, kind, props + '}');
        this.nodes.set(o.id, el);
        if (name === 'label')
            this.labels(el);
        if (old && o !== old) {
            const p = (0, dom_ts_1.shownParent)(el);
            if (p)
                this.mark(p);
        }
        if (own) {
            this.kids(o, own(o));
        }
        else {
            const ids = this.children(el);
            const marker = c.display === 'list-item' ? this.marker(el, c, o) : null, before = this.extra(el, 'before'), after = this.extra(el, 'after');
            if (before)
                ids.unshift(before);
            if (marker)
                ids.unshift(marker);
            if (after)
                ids.push(after);
            this.kids(o, ids);
            if (o.extra)
                for (const [k, e] of o.extra)
                    if (k !== 'backdrop' && !ids.includes(e.id)) {
                        this.dropExtra(e);
                        o.extra.delete(k);
                    }
        }
        if (el._anims)
            this.doc._clock.show(el);
        if (el._over && !once)
            this.fast(el);
    }
    events(el, kind) {
        if (el.disabled)
            return [];
        let b = el._ev;
        if (el._ls)
            for (const t in el._ls)
                if (el._ls[t].length)
                    b |= dom_ts_1.listenBits[t] ?? 0;
        if (/^(button|label|summary|select)$/.test(el.localName) || el.localName === 'a' && el.hasAttribute('href') || kind === 'svg' && el.localName === 'input')
            b |= dom_ts_1.CLICK;
        const ev = [];
        if (b & dom_ts_1.CLICK)
            ev.push('click');
        if (kind === 'input' || kind === 'textarea' || b & dom_ts_1.INPUT && el.localName === 'input')
            ev.push('input');
        if (el.tabIndex >= 0 || el.hasAttribute('tabindex'))
            ev.push('focus', 'blur');
        const s = this.styler.style(el._c);
        if (s.ox || s.oy)
            ev.push('scroll');
        if (kind === 'image')
            ev.push('load', 'error');
        return ev;
    }
    labels(label) {
        const el = label.control;
        if (!el)
            return;
        this.labelOf.set(el, label);
        if (el._o)
            this.lower(el);
    }
    access(el) {
        let out = '';
        const label = el.getAttribute('aria-label') ?? (el.localName === 'img' ? el.getAttribute('alt') : this.label(el)), role = el.getAttribute('role') ?? roleOf(el);
        if (label)
            out += `,"label":${JSON.stringify(label)}`;
        if (role)
            out += `,"role":${JSON.stringify(role)}`;
        const aria = {};
        let some = false;
        const value = role === 'heading' ? ['level', el.localName[1]] : role === 'combobox' && el instanceof forms_ts_1.HTMLSelectElement ? ['valuetext', el.selectedOptions[0]?.text ?? '']
            : role === 'slider' && el instanceof forms_ts_1.HTMLInputElement || role === 'progressbar' && el.localName === 'progress' && el.hasAttribute('value') ? ['valuenow', String(el.value)] : null;
        if (value && /^(h[1-6]|select|input|progress)$/.test(el.localName)) {
            aria[value[0]] = value[1];
            some = true;
        }
        for (const k of el.getAttributeNames())
            if (k.startsWith('aria-') && k !== 'aria-label') {
                aria[k.slice(5)] = el.getAttribute(k);
                some = true;
            }
        if (el instanceof forms_ts_1.HTMLInputElement && el._checkable) {
            aria.checked = String(el.checked);
            some = true;
        }
        return some ? out + `,"aria":${JSON.stringify(aria)}` : out;
    }
    label(el) {
        const l = this.labelOf.get(el);
        return l?.isConnected && l.control === el ? l.textContent.replace(/\s+/g, ' ').trim() : null;
    }
    field(el) {
        let j = `,"value":${JSON.stringify(el.value)}`;
        const hint = el.getAttribute('placeholder'), max = parseInt(el.getAttribute('maxlength') ?? '');
        if (hint) {
            j += `,"placeholder":${JSON.stringify(hint)}`;
            const p = this.styler.pseudo(el._c, 'placeholder');
            if (p)
                j += `,"placeholderFg":${p.fg}`;
        }
        if (el.disabled)
            j += ',"disabled":true';
        if (el.readOnly)
            j += ',"readOnly":true';
        if (max >= 0)
            j += `,"maxLength":${max}`;
        if (el.localName === 'textarea') {
            const { cols, rows } = el;
            if (cols !== 20)
                j += `,"cols":${cols}`;
            if (rows !== 2)
                j += `,"rows":${rows}`;
        }
        else if (/^(text|search|url|tel|email|password)$/.test(el.type) && el.size !== 20)
            j += `,"cols":${el.size}`;
        if (el.type === 'password')
            j += ',"password":true';
        return j;
    }
    font({ ff, fs = 16, fw }) {
        const key = `${ff}/${fs}/${fw}`;
        let v = this.fonts.get(key);
        if (!v) {
            const sync = this.rt.bridge.sync, r = sync?.(JSON.stringify({ q: 'text', ops: [], text: 'x', style: { ff, fs, fw } })), [, up, down] = (typeof r === 'string' ? JSON.parse(r) : r) ?? [0, fs * .905, fs * .212];
            this.fonts.set(key, v = [Math.ceil(up), Math.round(down)]);
        }
        return v;
    }
    marker(el, c, o) {
        const type = String(c.inh['list-style-type']?.[0] ?? 'disc'), p = this.styler.pseudo(c, 'marker');
        if (type === 'none' && !p?.content)
            return null;
        let t = { disc: '•', circle: '◦', square: '▪', 'disclosure-open': '▾', 'disclosure-closed': '▸' }[type] ?? '';
        if (!t) {
            let i = Number(el.getAttribute('value') ?? NaN);
            if (Number.isNaN(i)) {
                i = Number(el.parentElement?.getAttribute('start') ?? 1);
                for (let e = el.previousElementSibling; e; e = e.previousElementSibling)
                    if (e.localName === 'li')
                        i++;
            }
            t = type[0] === '"' ? type.slice(1) : ordinal(i, type) + '. ';
        }
        else
            t += ' ';
        const given = p?.content?.filter(x => typeof x === 'string').join('');
        const inside = c.inh['list-style-position']?.[0] === 'inside', s = this.styler.style(p ?? c), text = { noSelect: true, fg: s.fg, ff: s.ff, fs: s.fs, fw: s.fw, lh: s.lh, ws: 'preserve', nowrap: true };
        const drawn = !inside && !given && /^(disc|circle|square)$/.test(type);
        if (drawn)
            text.fg = 0;
        const box = this.anon(o, 'marker', 'view', `{${this.style(this.with(s, inside ? 'in' : drawn ? 'dot' : 'out', { ...Object.fromEntries(Object.keys(s).map(k => [k, undefined])), ...text, ...inside ? {} : { disp: 'block', pos: 'absolute', tf: [['translate', [0, -100], 0, 0]] } }))}}`, o.extra?.get('marker')?.kids ?? NONE, el);
        const ids = [this.anon(box, 't', 'text', `{"t":${JSON.stringify(given || t)}}`).id];
        if (drawn) {
            const [up, down] = this.font(s), big = Math.floor(up * 2 / 3), ring = type === 'circle' ? .5 : 0, w = Math.floor((big + 1) / 2) + 2 * ring, fg = s.fg ?? 255;
            const look = ring ? { bw: [1, 1, 1, 1], bs: ['solid', 'solid', 'solid', 'solid'], bc: [fg, fg, fg, fg], bb: true } : { bg: fg };
            ids.push(this.anon(box, 'dot', 'view', `{"y":${JSON.stringify({ disp: 'block', pos: 'absolute', inset: [[Math.floor((up - big) * 1.5) - Math.ceil((up + down) / 2) - ring, 50], big + 7 - w + ring, null, null], w, h: w, ...look, ...type === 'square' ? {} : { rad: [w / 2, w / 2, w / 2, w / 2] } })}}`).id);
        }
        else {
            const e = box.extra?.get('dot');
            if (e) {
                this.dropExtra(e);
                box.extra.delete('dot');
            }
        }
        this.kids(box, ids);
        return box.id;
    }
    shape(el, d) {
        let c = el._c;
        if (!c)
            return null;
        if (el._over)
            c = (0, motion_1.override)(c, el._over);
        if (!el._id) {
            el._id = this.nextId++;
            this.nodes.set(el._id, el);
        }
        const get = (p) => (0, resolve_1.resolved)(c, p, d ?? undefined);
        return { id: el._id, get, fg: c.fg, none: c.display === 'none', origin: !!c.raw['transform-origin'], matrix: c.raw.transform || c.raw.translate || c.raw.rotate || c.raw.scale ? (0, resolve_1.matrix)(c, d ?? { width: 0, height: 0 }) : null };
    }
    moved(el) {
        const svg = this.svgOf(el);
        if (!el._c)
            return;
        if (svg && svg !== el) {
            this.mark(svg);
            this.wake();
            return;
        }
        const fast = el._o && (!el._over || Object.keys(el._over).every(k => FAST.test(k)));
        if (!fast || el._slow) {
            el._slow = !!el._over && !fast;
            this.mark(el);
            this.wake();
            return;
        }
        this.fast(el);
        this.forget();
        this.wake();
    }
    running = new WeakMap();
    compose(el) {
        const list = (el._anims ?? []), id = el._o?.id ?? 0, had = this.running.get(el), now = [];
        if (!had && !list.length)
            return;
        const parts = list.map(a => new Set(a._live ? a.effect._frames.flatMap(f => Object.keys(f.style)).map(k => /^(transform|translate|rotate|scale)$/.test(k) ? 'transform' : k) : []));
        list.forEach((a, i) => {
            const alone = id > 0 && !parts.some((p, k) => k !== i && [...parts[i]].some(x => p.has(x))), name = `${a._order}.${a._turn}`;
            if (alone && a._native?.id === id && a._native.name === name && a._live) {
                now.push(a);
                return;
            }
            const spec = alone && a.playState === 'running' ? this.program(el, a) : null;
            if (a._native)
                this.halt(a);
            if (!spec)
                return;
            a._native = { id, name };
            now.push(a);
            this.ops.push(`["a",${id},"${name}",${JSON.stringify(spec)}]`);
            this.wake();
        });
        for (const a of had ?? [])
            if (a._native && !now.includes(a))
                this.halt(a);
        if (now.length)
            this.running.set(el, now);
        else
            this.running.delete(el);
    }
    halt(a) {
        const n = a._native;
        a._native = null;
        if (this.nodes.has(n.id)) {
            this.ops.push(`["x",${n.id},"${n.name}"]`);
            this.wake();
        }
    }
    program(el, a) {
        const e = a.effect, t = e._timing, c = el._c;
        if (a._rate !== 1 || t.iterationStart || t.endDelay || !e._duration || a.timeline !== this.doc.timeline || e.composite !== 'replace')
            return null;
        const props = [...new Set(e._frames.flatMap(f => Object.keys(f.style)))];
        if (!props.length || !props.every(p => /^(transform|translate|rotate|scale|opacity)$/.test(p)))
            return null;
        const list = e._frames.map(f => ({ at: f.at, easing: f.easing, style: f.style })), base = () => Object.fromEntries(props.map(p => [p, (0, resolve_1.resolved)(c, p, this.used(el)) || 'none']));
        if (list[0].at > 0)
            list.unshift({ at: 0, easing: 'linear', style: base() });
        if (list.at(-1).at < 1)
            list.push({ at: 1, easing: 'linear', style: base() });
        const whole = t.easing !== 'linear';
        if (whole && (list.length > 2 || list[0].easing !== 'linear'))
            return null;
        const moves = props.some(p => p !== 'opacity'), frames = [];
        for (const f of list) {
            const ease = curve(whole ? t.easing : f.easing), o = f.style.opacity;
            if (!ease || !props.every(p => p in f.style) || e._frames.some(f => !/^(auto|replace)$/.test(f.composite)))
                return null;
            frames.push({ offset: f.at, ease, ...(moves ? { tf: (0, motion_1.transformList)(c, f.style) } : {}), ...(o !== undefined ? { opacity: parseFloat(o) / (o.endsWith('%') ? 100 : 1) } : {}) });
        }
        const like = frames.find(f => f.tf?.length)?.tf;
        if (like)
            for (const f of frames) {
                if (!f.tf.length)
                    f.tf = like.map((x) => x[0] === 'translate' ? ['translate', 0, 0, 0] : x[0] === 'scale' ? ['scale', 1, 1, 1] : x[0] === 'rotate' ? ['rotate', 0, x[2], x[3], x[4]] : x[0] === 'skew' ? ['skew', 0, 0] : x);
                if (f.tf.length !== like.length || f.tf.some((x, i) => x[0] !== like[i][0] || /^(matrix|perspective)$/.test(x[0]) || x[0] === 'rotate' && x.slice(2).join() !== like[i].slice(2).join()))
                    return null;
            }
        return { frames, ms: e._duration, delay: t.delay - a.currentTime, iterations: t.iterations === Infinity ? 'infinite' : t.iterations, direction: t.direction, fill: t.fill === 'auto' ? 'none' : t.fill };
    }
    ground(el) {
        const c = el._c, over = el._over?.['background-color'];
        return this.styler.style(over === undefined ? c : (0, motion_1.override)(c, { 'background-color': over })).bg ?? 0;
    }
    fast(el) {
        const c = el._c, over = el._over ?? {}, s = this.styler.style(c), h = this.html, up = el === h ? null : this.styler.style(h._c);
        const bg = el === h || el === this.doc.body && !up.bg && !up.layers ? 0 : this.ground(el);
        this.ops.push(`["f",${el._o.id},${JSON.stringify({ tf: (0, motion_1.transformList)(c, over), opacity: over.opacity === undefined ? s.opacity ?? 1 : Number(over.opacity), bg })}]`);
    }
    ask(q, more) {
        this.flush();
        const sync = this.rt.bridge.sync;
        if (!sync)
            return null;
        const ops = this.ops;
        this.ops = [];
        const r = sync(`{"q":"${q}","ops":[${ops.join(',')}],${JSON.stringify(more).slice(1)}`);
        if (ops.length)
            this.observe();
        return typeof r === 'string' ? JSON.parse(r) : r;
    }
    read(cache, q, id) {
        this.flush();
        if (!cache.has(id))
            cache.set(id, (q === 'scroll' ? this.ask(q, { id }) : this.ask(q, { ids: [id] })?.[0]) ?? null);
        return cache.get(id);
    }
    id(el) { this.flush(); return el === this.html ? this.view.id : el._o?.id ?? el._id; }
    layout() {
        const rect = (el) => { this.flush(); const id = el._o?.id ?? el._id; return id ? this.read(this.rects, 'rects', id) : null; };
        return {
            rect,
            box: el => {
                const own = (e) => { this.flush(); return e._o ? this.read(this.boxes, 'boxes', e._o.id) ?? rect(e) : null; }, a = own(el);
                if (!a)
                    return [0, 0, 0, 0];
                const p = el.offsetParent, b = p ? own(p) : null, bw = p?._c ? this.styler.style(p._c).bw : null, s = p ? this.layout().scroll(p) : null;
                return [a[0] - (b?.[0] ?? 0) - (bw?.[3] ?? 0) + (s?.[0] ?? 0), a[1] - (b?.[1] ?? 0) - (bw?.[0] ?? 0) + (s?.[1] ?? 0), a[2], a[3]];
            },
            scroll: el => { const id = this.id(el); return id ? this.read(this.scrolls, 'scroll', id) : null; },
            scrollTo: (el, left, top) => { const id = this.id(el); if (id) {
                this.ops.push(`["s",${id},${left},${top}]`);
                this.forget();
                this.wake();
            } },
            content: el => {
                const r = rect(el), c = el._c;
                if (!r || !c)
                    return null;
                const px = (p) => parseFloat((0, resolve_1.resolved)(c, p, { width: r[2], height: r[3] })) || 0;
                return [Math.max(0, r[2] - px('padding-left') - px('padding-right') - px('border-left-width') - px('border-right-width')), Math.max(0, r[3] - px('padding-top') - px('padding-bottom') - px('border-top-width') - px('border-bottom-width'))];
            },
            hit: (x, y) => { const id = this.ask('hit', { x, y }); return id ? this.nodes.get(id) ?? this.html : null; },
            clips: el => { this.flush(); if (!el._c)
                return false; const s = this.styler.style(el._c); return !!(s.ox || s.oy); },
            positioned: el => { this.flush(); if (!el._c)
                return false; const s = this.styler.style(el._c); return !!(s.pos || s.tf); },
        };
    }
    used(el) { this.flush(); const r = el._o && this.read(this.boxes, 'boxes', el._o.id) || this.doc._layout.rect(el); return r ? { width: r[2], height: r[3] } : undefined; }
    select(a, b) {
        const sel = this.doc._selection, found = new Map();
        if (!a || !b) {
            if (sel._range)
                sel._set(null, false, true);
            return;
        }
        const look = (el) => each(el, n => { if (n instanceof dom_ts_1.Text) {
            if (n._o && (n._o.id === a[0] || n._o.id === b[0]))
                found.set(n._o.id, n);
        }
        else if (n.nodeType === 1 && found.size < 2)
            look(n); });
        if (this.html)
            look(this.html);
        const point = ([id, at]) => {
            const n = found.get(id), how = n && (0, dom_ts_1.shownParent)(n)?._c?.inh['text-transform']?.[0];
            if (!n)
                return null;
            let i = Math.min(at, n._data.length);
            if (how)
                for (i = 0; i < n._data.length && (0, shapes_ts_1.cased)(n._data.slice(0, i), how).length < at;)
                    i++;
            return [n, i];
        };
        const p = point(a), q = point(b);
        if (p && q)
            sel.setBaseAndExtent(...p, ...q, true);
    }
    pick() {
        this.flush();
        const sel = this.doc._selection, p = sel._points(), at = (x) => x && [x[0]._o.id, (0, shapes_ts_1.cased)(x[0]._data.slice(0, x[1]), (0, dom_ts_1.shownParent)(x[0])?._c?.inh['text-transform']?.[0]).length];
        const a = p && at((0, range_ts_1.shownText)(p[0], sel._back)), b = p && at((0, range_ts_1.shownText)(p[1], !sel._back));
        this.ops.push(a && b ? `["pick",${a},${b}]` : '["pick"]');
        this.wake();
    }
    clipboard(el, t, pasted) {
        const from = this.doc._selection.anchorNode, at = el !== this.html ? el : from instanceof dom_ts_1.Element ? from : from?._parent ?? this.doc.body ?? el;
        const held = new Map(), name = (t) => /^text$/i.test(t) ? 'text/plain' : t.toLowerCase(), paste = t === 'paste';
        if (pasted)
            held.set('text/plain', pasted);
        const clipboardData = {
            get types() { return [...held.keys()]; }, items: [], files: [], getData: (t) => held.get(name(t)) ?? '',
            setData: (t, v) => { if (!paste)
                held.set(name(t), String(v)); },
            clearData: (t) => { if (paste)
                return; if (t)
                held.delete(name(t));
            else
                held.clear(); },
        };
        const stop = !(0, events_ts_1.dispatch)(at, new events_ts_1.ClipboardEvent(t, { bubbles: true, cancelable: true, composed: true, isTrusted: true, clipboardData }));
        const text = held.get('text/plain');
        held.clear();
        if (stop && !paste && text !== undefined)
            this.rt.call('clipboard.writeText', { text }).catch((e) => console.warn(e.message));
        return stop;
    }
    adding = null;
    input(id, t, v, m) {
        const el = this.nodes.get(id);
        if (!el)
            return false;
        let stop = false;
        if (t === 'scroll') {
            this.scrolls.delete(id);
            this.rects.clear();
            this.boxes.clear();
            this.observe();
        }
        if (t === 'input' && el instanceof forms_ts_1.HTMLInputElement) {
            const had = this.field(el);
            (0, forms_ts_1.userInput)(el, v ?? '', () => { if (el._o)
                el._o.props = el._o.props.replace(had, () => this.field(el)); }, m.how, m.how ? this.adding : null);
            this.adding = null;
            if (m.start !== undefined) {
                el.selectionStart = m.start;
                el.selectionEnd = m.end;
            }
        }
        else if (t === 'focus' || t === 'blur') {
            this.quiet = true;
            try {
                if (t === 'focus')
                    el.focus();
                else
                    el.blur();
            }
            finally {
                this.quiet = false;
            }
        }
        else if (t === 'copy' || t === 'cut' || t === 'paste')
            stop = this.clipboard(el, t, v);
        else if (t === 'beforeinput') {
            this.adding = v || null;
            stop = !(0, events_ts_1.dispatch)(el, new events_ts_1.InputEvent(t, { bubbles: true, cancelable: true, composed: true, isTrusted: true, inputType: m.how, data: this.adding }));
        }
        else
            stop = this.user.handle(el, t, v, m);
        this.doc._settle?.();
        return stop;
    }
}
exports.Renderer = Renderer;
function stretches(el) { while (el?._c?.display === 'contents')
    el = (0, dom_ts_1.shownParent)(el); return /flex|grid/.test(el?._c?.display ?? ''); }
function each(el, fn) {
    if (el._shadow || el.localName === 'slot') {
        for (const n of (0, dom_ts_1.shown)(el))
            fn(n);
        return;
    }
    for (let n = el._first; n;) {
        const next = n._next;
        fn(n);
        n = next;
    }
}
const CURVES = { ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] };
function curve(css) {
    if (css === 'linear' || css in CURVES)
        return CURVES[css] ?? 'linear';
    const n = /^cubic-bezier\(([^()]*)\)$/.exec(css)?.[1].split(',').map(Number);
    return n?.length === 4 && n.every(Number.isFinite) ? n : null;
}
const ALPHA = 'abcdefghijklmnopqrstuvwxyz', ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function ordinal(i, type) {
    let s = '';
    if (i > 0 && /(alpha|latin)$/.test(type))
        for (let n = i; n > 0; n = Math.floor((n - 1) / 26))
            s = ALPHA[(n - 1) % 26] + s;
    else if (i > 0 && /roman$/.test(type)) {
        for (const [n, r] of ROMAN)
            while (i >= n) {
                s += r;
                i -= n;
            }
    }
    else
        return type === 'decimal-leading-zero' && i >= 0 && i < 10 ? '0' + i : String(i);
    return type.startsWith('upper') ? s.toUpperCase() : s;
}
function check(el, s) {
    const on = el.checked, blue = el.disabled ? 0xd1d1d1ff : s.accent ?? 0x0075ffff, line = el.disabled ? 0xd1d1d1ff : 0x767676ff;
    const round = el.type === 'radio', edge = round ? 'M13 6.5A6.5 6.5 0 1 1 0 6.5A6.5 6.5 0 1 1 13 6.5Z' : 'M2 0H11A2 2 0 0 1 13 2V11A2 2 0 0 1 11 13H2A2 2 0 0 1 0 11V2A2 2 0 0 1 2 0Z';
    const inner = round ? 'M12 6.5A5.5 5.5 0 1 1 1 6.5A5.5 5.5 0 1 1 12 6.5Z' : 'M2.5 1H10.5A1.5 1.5 0 0 1 12 2.5V10.5A1.5 1.5 0 0 1 10.5 12H2.5A1.5 1.5 0 0 1 1 10.5V2.5A1.5 1.5 0 0 1 2.5 1Z';
    const mixed = !round && el.indeterminate;
    const shapes = round || !(on || mixed) ? [{ d: edge, fill: on ? blue : line }, { d: inner, fill: 0xffffffff }] : [{ d: edge, fill: blue }];
    if (round && on)
        shapes.push({ d: 'M10 6.5A3.5 3.5 0 1 1 3 6.5A3.5 3.5 0 1 1 10 6.5Z', fill: blue });
    else if (mixed)
        shapes.push({ d: 'M3 5.5H10V7.5H3Z', fill: 0xffffffff });
    else if (on)
        shapes.push({ d: 'M2.8 6.8L5.3 9.3L10.2 3.7', stroke: 0xffffffff, strokeW: 1.8 });
    return `,"shapes":${JSON.stringify(shapes)},"box":[0,0,13,13],"natural":[13,13]`;
}
},
"css/src/next/runtime.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Computed = void 0;
exports.createStyler = createStyler;
exports.contextOf = contextOf;
exports.compute_ = compute_;
exports.lenToTok = lenToTok;
exports.evaluate = evaluate;
exports.mediaFeature = mediaFeature;
const match_ts_1 = require("css/src/next/match.ts");
const props_ts_1 = require("css/src/next/props.ts");
const style_ts_1 = require("css/src/next/style.ts");
const types_ts_1 = require("css/src/next/types.ts");
const ua_ts_1 = __importDefault(require("css/src/next/ua.ts"));
const value_ts_1 = require("css/src/next/value.ts");
__exportStar(require("css/src/next/types.ts"), exports);
class Computed {
    display = 'inline';
    content = null;
    pseudo = null;
    frames = null;
    start = null;
    fs = 16;
    rem = 16;
    lh = 0;
    rlh = 0;
    fg = 0xff;
    rtl = false;
    dark = false;
    absolute = false;
    mono = false;
    vars = EMPTY;
    inh = EMPTY;
    raw = EMPTY;
    decos = NONE;
    container = null;
    selBg = null;
    selFg = null;
    tag = '';
    root = false;
    important = false;
    kids = null;
    styled = null;
    out = null;
    id = 0;
    cx = null;
}
exports.Computed = Computed;
const EMPTY = Object.freeze(Object.create(null)), NONE = [];
const SVG = /^(svg|g|path|circle|ellipse|rect|line|polyline|polygon|text|tspan|use|symbol|stop|marker|mask|clippath|lineargradient|radialgradient|pattern|image)$/i;
const SVG_ATTRIBUTES = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'fill-rule', 'clip-rule', 'opacity', 'fill-opacity',
    'stroke-opacity', 'stop-color', 'stop-opacity', 'color', 'display', 'visibility', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'letter-spacing', 'cursor', 'pointer-events'];
const SIZED = /^(img|svg|canvas|video|iframe|embed|object|table|td|th|col)$/;
function createStyler(sheets, initial) {
    const env = { ...initial };
    const list = [];
    for (const s of sheets)
        list.push({ key: s, sheet: s, order: 0 });
    let uaTree, page, nextTree = 1, shadows = false;
    const scopes = new WeakMap(), shared = new Map(), sheetIds = new WeakMap();
    let nextSheet = 1;
    let medias = [], active = [], conds = [];
    let props = {}, frames = {}, readsParent = new Set(), unsure = 0, direction = false;
    let states = new Map(), attrs = new Map(), infos = new Map(), names = new Set();
    let roots = new Map(), dirty = true, nextId = 1;
    let sizes = new WeakMap();
    let pageScheme = ['normal'];
    const base = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false };
    const flush = () => { roots = new Map(); base.usedViewport = false; };
    const answers = () => medias.map(m => evaluate(m, (name, op, value) => mediaFeature(name, op, value, env, base)));
    function applyEnv() {
        const flip = base.dark !== env.dark || (base.usedViewport && (base.vw !== env.width || base.vh !== env.height));
        base.vw = env.width;
        base.vh = env.height;
        base.dark = env.dark;
        const next = answers();
        const stale = flip || next.some((v, i) => v !== active[i]);
        active = next;
        if (stale)
            flush();
        return stale;
    }
    function index() {
        dirty = false;
        medias = [];
        active = [];
        conds = [];
        props = {};
        frames = {};
        readsParent = new Set();
        unsure = 0;
        direction = false;
        states = new Map();
        attrs = new Map();
        names = new Set();
        const trees = [...shared];
        uaTree = add([{ key: 'ua', sheet: ua_ts_1.default, order: 0 }], true);
        page = add(list);
        Object.assign(frames, page.frames);
        for (const [k] of trees)
            shared.delete(k);
        generation++;
        flush();
        applyEnv();
    }
    let generation = 0;
    const built = new WeakMap();
    function treeOf(root) {
        const s = root && scopes.get(root);
        if (!s || !s.list.length)
            return null;
        if (s.tree && built.get(s.tree) === generation)
            return s.tree;
        s.list.sort((a, b) => a.order - b.order);
        const key = s.list.map(x => { let id = sheetIds.get(x.sheet); if (!id)
            sheetIds.set(x.sheet, id = nextSheet++); return id; }).join();
        let t = shared.get(key);
        if (!t) {
            if (shared.size > 500) {
                index();
                shared.clear();
            }
            shared.set(key, t = add(s.list));
            active = answers();
        }
        return s.tree = t;
    }
    function add(sheets, isUa = false) {
        const t = { id: nextTree++, buckets: new Map(), universal: [], frames: {} };
        built.set(t, isUa || sheets === list ? generation + 1 : generation);
        sheets.sort((a, b) => a.order - b.order);
        const order = layerOrder(sheets.flatMap(s => s.sheet.layers));
        const rules = [], tails = new Map();
        infos = new Map();
        const file = (r) => {
            const a = (0, match_ts_1.anchors)(r.sel.parts[0]);
            if (!a)
                return t.universal.push(r);
            for (const k of a)
                t.buckets.get(k)?.push(r) ?? t.buckets.set(k, [r]);
        };
        for (const { sheet } of sheets) {
            const media0 = medias.length, cond0 = conds.length;
            medias.push(...sheet.media);
            conds.push(...sheet.containers);
            Object.assign(props, sheet.props);
            Object.assign(t.frames, sheet.frames);
            for (const b of sheet.blocks)
                for (const part of [b.n, b.i])
                    for (const d of part) {
                        if (d[1][0] === 'inherit' && d[1].length === 1 || d[2])
                            for (const l of d[2] ? d[1].includes('inherit') ? (0, props_ts_1.longhands)(d[0]) : [] : [d[0]])
                                if (!(0, props_ts_1.inherits)(l))
                                    readsParent.add((0, props_ts_1.physical)(l, false));
                        if (d[0] === 'direction' && !isUa)
                            direction = true;
                        if (d[0] === 'content')
                            for (const x of d[1])
                                if ((0, value_ts_1.isFn)(x) && x.f === 'attr')
                                    need(attrs, '*', String(x.a[0]).toLowerCase());
                    }
            for (const [sel, spec, layer, media, block, extra] of sheet.rules) {
                const b = sheet.blocks[block];
                const r = { sel, media: media < 0 ? -1 : media + media0, decls: b.n, important: b.i, layer: layer < 0 ? order.size : order.get(sheet.layers[layer]),
                    rank: 0, importantRank: 0, pe: extra?.pe ?? '', container: extra?.c === undefined ? -1 : extra.c + cond0, start: !!extra?.start };
                rules.push({ r, spec });
                file(r);
                note(sel);
                const u = (0, match_ts_1.unstable)(sel);
                if (u) {
                    unsure |= u;
                    tail(sel, tails);
                }
            }
        }
        rules.sort((a, b) => a.r.layer - b.r.layer || a.spec - b.spec).forEach((x, i) => { x.r.rank = i; });
        rules.sort((a, b) => b.r.layer - a.r.layer || a.spec - b.spec).forEach((x, i) => { x.r.importantRank = i; });
        for (const sel of tails.values())
            file({ sel, media: -1, decls: [], important: [], layer: 0, rank: -1, importantRank: -1, pe: '', container: -1, start: false });
        return t;
    }
    function tail(s, out) {
        for (let i = 0; i < s.parts.length; i++) {
            if (i && (s.comb[i - 1] === ' ' || s.comb[i - 1] === '>')) {
                const t = { parts: s.parts.slice(i), comb: s.comb.slice(i) };
                if ((0, match_ts_1.unstable)(t))
                    out.set(JSON.stringify(t), t);
            }
            for (const x of s.parts[i])
                if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not')
                    for (const n of x[1])
                        tail(n, out);
        }
    }
    const need = (m, k, v) => { m.get(k)?.add(v) ?? m.set(k, new Set([v])); };
    function note(s, outer = null) {
        s.parts.forEach((part, i) => {
            const own = (0, match_ts_1.anchors)(part) ?? (i === 0 ? outer : null) ?? ['*'];
            for (const x of part) {
                if (x[0] === 'class')
                    names.add('.' + x[1]);
                else if (x[0] === 'id')
                    names.add('#' + x[1]);
                else if (x[0] === 'state')
                    for (const k of own)
                        states.set(k, (states.get(k) ?? 0) | x[1]);
                else if (x[0] === 'attr')
                    for (const k of own)
                        need(attrs, k, x[1]);
                else if (x[0] === 'lang' || x[0] === 'dir')
                    need(attrs, '*', x[0]);
                else if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not')
                    for (const n of x[1])
                        note(n, own);
                else if (x[0] === 'host')
                    for (const n of x[1] ?? [])
                        note(n, [':host']);
                else if (x[0] === 'has')
                    for (const n of x[1])
                        note(n);
                else if (x[0] === 'nth')
                    for (const n of x[5] ?? [])
                        note(n, own);
            }
        });
    }
    function info(el) {
        const id = el.id && names.has('#' + el.id) ? el.id : '', hosts = shadows && treeOf((0, match_ts_1.shadowOf)(el)) !== null, text = el.localName + '\n' + id + '\n' + el.className + (hosts ? '\n^' : '');
        let r = infos.get(text);
        if (!r) {
            const classes = el.className ? [...new Set(el.className.split(/\s+/))].filter(c => names.has('.' + c)) : [];
            const keys = ['*', el.localName, ...classes.map(c => '.' + c), ...(id ? ['#' + id] : [])];
            if (el.localName === 'html')
                keys.push(':root');
            if (hosts)
                keys.push(':host');
            const wanted = new Set();
            let bits = 0;
            for (const k of keys) {
                bits |= states.get(k) ?? 0;
                for (const a of attrs.get(k) ?? [])
                    if (a !== 'class' && a !== 'id')
                        wanted.add(a);
            }
            if (SIZED.test(el.localName)) {
                wanted.add('width');
                wanted.add('height');
            }
            if (el.localName === 'table') {
                wanted.add('cellspacing');
                wanted.add('cellpadding');
            }
            if (SVG.test(el.localName))
                for (const a of SVG_ATTRIBUTES)
                    wanted.add(a);
            if (infos.size > 5000)
                infos.clear();
            infos.set(text, r = { key: el.localName + '\n' + id + '\n' + classes.join(' '), states: bits, attrs: [...wanted] });
        }
        return r;
    }
    const slotRoot = (el) => el.assignedSlot ? (0, match_ts_1.rootOf)(el.assignedSlot) : null;
    const rootFor = (el, h) => h.root === 'own' ? (0, match_ts_1.rootOf)(el) : h.root === 'host' ? (0, match_ts_1.shadowOf)(el) : h.root === 'slot' ? slotRoot(el) : null;
    function keyOf(el) {
        const i = info(el);
        let key = i.key;
        if (shadows)
            for (const r of [(0, match_ts_1.rootOf)(el), (0, match_ts_1.shadowOf)(el), slotRoot(el)])
                key += r ? '\n^' + (treeOf(r)?.id ?? 0) : '\n^';
        if (i.states) {
            const s = (0, match_ts_1.stateOf)(el) & i.states;
            if (s)
                key += '\n:' + s;
        }
        for (const n of i.attrs) {
            const v = (0, match_ts_1.read)(el, n);
            if (v !== null && v !== undefined)
                key += '\n' + n + '=' + v;
        }
        const size = conds.length || base.usedViewport ? sizes.get(el) : undefined;
        if (size)
            key += '\n@' + size.join();
        return key;
    }
    function compute(el, parent) {
        if (dirty)
            index();
        if (!shadows && (0, match_ts_1.shadowOf)(el))
            shadows = true;
        const text = el.style ? inlineKey(el.style) : '';
        const own = lookup(el, parent, '', null);
        if (!text)
            return own;
        const seen = own.styled?.get(text);
        if (seen)
            return seen;
        const style = inlineOf(el.style, text), c = withInline(own, style) ?? lookup(el, parent, text, style);
        if (!own.styled || own.styled.size > 5000)
            own.styled = new Map();
        own.styled.set(text, c);
        return c;
    }
    function withInline(c, style) {
        if (c.important || style.i.length)
            return null;
        const raw = {};
        for (const [name, toks, hasVar] of style.n) {
            if (hasVar || name.startsWith('--') || toks.length === 1 && props_ts_1.WIDE.has(toks[0]))
                return null;
            const l = (0, props_ts_1.physical)(name, c.rtl);
            if ((0, props_ts_1.inherits)(l) || SEEN_BY_CHILDREN.test(l) || readsParent.has(l))
                return null;
            raw[l] = toks;
        }
        c.kids ??= new Map();
        return Object.assign(new Computed(), c, { raw: { ...c.raw, ...raw }, styled: null, out: null, id: 0 });
    }
    function lookup(el, parent, text, style) {
        const kids = parent ? parent.kids ??= new Map() : roots, key = keyOf(el) + text;
        let e = kids.get(key);
        if (e?.c)
            return e.c;
        if (!e) {
            const [sure, maybe] = candidates(el, parent);
            e = { c: null, rules: maybe.length ? maybe : null, byMatch: maybe.length ? new Map() : null };
            if (kids.size > 5000)
                kids.clear();
            kids.set(key, e);
            if (!e.rules)
                return e.c = resolve(el, parent, sure, style);
        }
        let mask = '';
        for (const h of e.rules)
            mask += (0, match_ts_1.test)(el, h.r.sel, false, rootFor(el, h));
        let c = e.byMatch.get(mask);
        if (!c) {
            const [sure, maybe] = candidates(el, parent);
            e.byMatch.set(mask, c = resolve(el, parent, [...sure, ...maybe.filter(h => (0, match_ts_1.test)(el, h.r.sel, false, rootFor(el, h)))], style));
        }
        return c;
    }
    function candidates(el, parent) {
        const sure = [], maybe = [], seen = new Set();
        let from = 0, mode = 'none', root = null;
        const take = (list) => {
            if (list)
                for (const r of list) {
                    if (r.media >= 0 && !active[r.media] || seen.has(r))
                        continue;
                    seen.add(r);
                    if (r.container >= 0 && !contained(conds[r.container], parent))
                        continue;
                    if (mode === 'slot' && r.sel.comb[0] !== '/')
                        continue;
                    const a = (0, match_ts_1.test)(el, r.sel, true, root);
                    if (a === 2)
                        maybe.push({ r, from, root: mode });
                    else if (a && r.rank >= 0)
                        sure.push({ r, from, root: mode });
                }
        };
        const all = (t) => {
            take(t.universal);
            if (mode === 'host') {
                take(t.buckets.get(':host'));
                return;
            }
            take(t.buckets.get(el.localName));
            if (!el.parentElement || el.localName === 'html')
                take(t.buckets.get(':root'));
            if (el.id)
                take(t.buckets.get('#' + el.id));
            if (el.className)
                for (const c of el.className.split(/\s+/))
                    if (c)
                        take(t.buckets.get('.' + c));
        };
        all(uaTree);
        const own = shadows ? (0, match_ts_1.rootOf)(el) : null;
        if (shadows) {
            from = 1;
            for (const [m, r] of [['host', (0, match_ts_1.shadowOf)(el)], ['slot', slotRoot(el)]]) {
                const t = treeOf(r);
                if (t) {
                    mode = m;
                    root = r;
                    seen.clear();
                    all(t);
                }
            }
        }
        from = 2;
        mode = 'own';
        root = own;
        seen.clear();
        const t = own ? treeOf(own) : page;
        if (t)
            all(t);
        return [sure, maybe];
    }
    function contained(q, parent) {
        const all = JSON.stringify(q.if), block = /"(height|block-size|aspect-ratio|orientation)"/.test(all), inline = /"(width|inline-size|aspect-ratio|orientation)"/.test(all);
        let c = parent?.container ?? null;
        while (c && ((q.name && !c.names.includes(q.name)) || (inline && !c.inline) || (block && !c.block)))
            c = c.up;
        if (!c)
            return false;
        const at = c;
        return evaluate(q.if, (name, op, value) => {
            if (name === 'style') {
                const v = at.vars[op];
                return value.length ? JSON.stringify(v) === JSON.stringify(value) : !!v;
            }
            const cx = { ...base, fs: parent.fs, rem: parent.rem };
            return feature(name.replace('inline-size', 'width').replace('block-size', 'height'), op, value, { width: at.width, height: at.height }, cx);
        });
    }
    function resolve(el, parent, hits, style) {
        const rules = hits.filter(h => h.r.rank >= 0), own = rules.filter(({ r }) => !r.pe && !r.start);
        const c = cascade(el, parent, own, style, '');
        if (rules.some(({ r }) => r.start && !r.pe))
            c.start = cascade(el, parent, rules.filter(({ r }) => !r.pe), style, '');
        if (shadows)
            for (const root of [slotRoot(el), (0, match_ts_1.shadowOf)(el), (0, match_ts_1.rootOf)(el)]) {
                const t = treeOf(root);
                if (t && some(t.frames))
                    c.frames = { ...c.frames, ...t.frames };
            }
        let last = '';
        for (const { r } of rules)
            if (r.pe && r.pe !== last) {
                last = r.pe;
                if (c.pseudo && last in c.pseudo)
                    continue;
                const mine = rules.filter(x => x.r.pe === last && !x.r.start);
                if (!wanted(last, el, c, mine))
                    continue;
                const p = cascade(el, c, mine, null, last);
                const starts = rules.filter(x => x.r.pe === last && x.r.start);
                if (c.frames)
                    p.frames = c.frames;
                if (starts.length)
                    p.start = cascade(el, c, [...mine, ...starts], null, last);
                if ((last === 'before' || last === 'after') && !p.content)
                    continue;
                (c.pseudo ??= {})[last] = p;
            }
        const sel = c.pseudo?.selection, bg = sel?.raw['background-color'];
        c.selBg = parent?.selBg ?? null;
        c.selFg = parent?.selFg ?? null;
        if (sel && bg) {
            const v = (0, value_ts_1.color)(bg[0], sel.fg, sel.cx);
            if (!Number.isNaN(v))
                c.selBg = v;
        }
        if (sel && sel.inh.color !== c.inh.color)
            c.selFg = sel.fg;
        if (c.selFg !== null)
            c.selBg ??= 0;
        return c;
    }
    function wanted(pe, el, c, rules) {
        if (pe === 'before' || pe === 'after')
            return rules.some(({ r }) => r.decls.some(d => d[0] === 'content') || r.important.some(d => d[0] === 'content'));
        if (pe === 'marker')
            return c.display === 'list-item';
        if (pe === 'placeholder')
            return el.localName === 'input' || el.localName === 'textarea';
        if (pe === 'file-selector-button')
            return el.localName === 'input' && el.getAttribute('type') === 'file';
        if (pe === 'backdrop')
            return el.localName === 'dialog' || el.getAttribute('popover') !== null;
        return pe === 'selection' || pe === 'first-letter' || pe === 'first-line' || pe === 'details-content' && el.localName === 'details' || pe === '-webkit-scrollbar';
    }
    function cascade(el, parent, rules, style, pe) {
        const blocks = [];
        const level = (h) => h.from === 0 ? -1 : h.from === 1 ? h.r.layer / 1e4 : h.r.layer + 1;
        rules.sort((a, b) => a.from - b.from || a.r.rank - b.r.rank);
        let i = 0;
        for (; i < rules.length && rules[i].from === 0; i++)
            blocks.push({ decls: rules[i].r.decls, layer: -1 });
        if (!pe) {
            const h = hints(el);
            if (h)
                blocks.push({ decls: h, layer: -0.5 });
        }
        for (; i < rules.length; i++)
            blocks.push({ decls: rules[i].r.decls, layer: level(rules[i]) });
        if (style)
            blocks.push({ decls: style.n, layer: Infinity });
        const important = rules.filter(h => h.r.important.length).sort((a, b) => b.from - a.from || a.r.importantRank - b.r.importantRank);
        const mine = important.filter(h => h.from === 2), others = important.filter(h => h.from !== 2);
        for (const h of mine)
            blocks.push({ decls: h.r.important, layer: level(h) });
        if (style?.i.length)
            blocks.push({ decls: style.i, layer: Infinity });
        for (const h of others)
            blocks.push({ decls: h.r.important, layer: level(h) });
        const own = Object.create(null);
        let some = false;
        for (const b of blocks)
            for (const d of b.decls)
                if (d[0].charCodeAt(0) === 45 && d[0].charCodeAt(1) === 45) {
                    own[d[0]] = d[1];
                    some = true;
                }
        const c = new Computed(), inherited = parent?.vars ?? EMPTY;
        const done = new Map(), busy = new Set(), cyclic = new Set();
        const get = (name) => {
            const seen = done.get(name);
            if (seen !== undefined)
                return seen;
            if (busy.has(name)) {
                cyclic.add(name);
                return null;
            }
            const reg = props[name], fallback = reg?.[1] ?? null;
            const up = () => (!reg || reg[0]) && inherited[name] || fallback;
            const toks = own[name], word = toks?.length === 1 && typeof toks[0] === 'string' ? toks[0] : '';
            let v;
            if (!toks)
                v = up();
            else if (word && props_ts_1.WIDE.has(word))
                v = word === 'initial' ? fallback : word === 'inherit' ? inherited[name] ?? fallback : up();
            else {
                busy.add(name);
                v = (0, value_ts_1.substitute)(toks, get);
                busy.delete(name);
                if (cyclic.has(name))
                    v = null;
                if (v && reg && reg[2] !== '*') {
                    v = compute_(v, { ...base, fs: parent?.fs ?? 16, rem: parent?.rem ?? 16 });
                    if (!typed(v, reg[2]))
                        v = null;
                }
                v ??= reg ? up() : null;
            }
            done.set(name, v);
            return v;
        };
        const raw = {};
        const put = (at, l, t) => {
            l = (0, props_ts_1.physical)(l, c.rtl);
            const w = t.length === 1 ? t[0] : '';
            if (w === 'revert' || w === 'revert-layer')
                t = before(l, at, w === 'revert') ?? UNSET;
            raw[l] = t;
        };
        const before = (l, at, all) => {
            let v = null;
            const limit = all ? 0 : blocks[at].layer;
            blocks.forEach((b, i) => {
                if (i < at && b.layer < limit)
                    for (const d of b.decls) {
                        if (d[2])
                            (0, props_ts_1.expand)(d[0], (0, value_ts_1.substitute)(d[1], get), (n, t) => { if ((0, props_ts_1.physical)(n, c.rtl) === l)
                                v = t; });
                        else if ((0, props_ts_1.physical)(d[0], c.rtl) === l)
                            v = d[1];
                    }
            });
            return v;
        };
        const apply = (b, at) => {
            for (const d of b.decls) {
                const n = d[0];
                if (d[2]) {
                    const toks = (0, value_ts_1.substitute)(d[1], get);
                    if (!toks || !(0, props_ts_1.expand)(n, toks, (l, t) => put(at, l, t)))
                        (0, props_ts_1.expand)(n, null, (l, t) => put(at, l, t));
                }
                else if (n.charCodeAt(0) !== 45 || n.charCodeAt(1) !== 45) {
                    const c0 = n.charCodeAt(0), t = d[1];
                    if (c0 === 62 || t.length === 1 && (t[0] === 'revert' || t[0] === 'revert-layer'))
                        put(at, n, t);
                    else
                        raw[n] = t;
                }
            }
        };
        c.rtl = parent?.rtl ?? false;
        if (direction || c.rtl || el.getAttribute('dir')) {
            let dir;
            for (const b of blocks)
                for (const d of b.decls)
                    if (d[0] === 'direction')
                        dir = d[1][0];
            if (dir === 'rtl' || dir === 'ltr' || dir === 'initial')
                c.rtl = dir === 'rtl';
        }
        blocks.forEach(apply);
        c.tag = pe ? '::' + pe : el.localName;
        c.root = !parent;
        c.important = important.length > 0;
        c.vars = inherited;
        if (some) {
            c.vars = Object.assign(Object.create(null), inherited);
            for (const name in own) {
                const v = get(name);
                if (props[name] && !props[name][0])
                    continue;
                if (v)
                    c.vars[name] = v;
                else
                    delete c.vars[name];
            }
        }
        fill(c, raw, parent, el, pe);
        return c;
    }
    function fill(c, raw, parent, el, pe) {
        const p = parent ?? DEFAULTS, box = p.container;
        for (const k in raw) {
            const t = raw[k][0];
            if (raw[k].length === 1 && typeof t === 'string' && props_ts_1.WIDE.has(t)) {
                if ((0, props_ts_1.inherits)(k)) {
                    if (t === 'initial')
                        raw[k] = props_ts_1.LONGHANDS.get(k).initial;
                    else
                        delete raw[k];
                }
                else if (t === 'inherit' && p.raw[k])
                    raw[k] = INHERIT_COMPUTED.test(k) ? compute_(p.raw[k], contextOf(p), p.fg) : p.raw[k];
                else
                    delete raw[k];
            }
        }
        const set = raw['color-scheme'] ?? p.inh['color-scheme'], scheme = set && set[0] !== 'normal' ? set : pageScheme;
        c.dark = scheme.includes('dark') && (!scheme.includes('light') || env.dark);
        const cx = { ...base, fs: p.fs, rem: p.rem, pct: NaN, dark: c.dark, lh: p.lh, rlh: p.rlh, cw: box?.inline ? box.width : undefined, ch: box?.block ? box.height : undefined };
        const size = raw['font-size']?.[0], family = raw['font-family'] ?? p.inh['font-family'];
        c.mono = family?.length === 1 && family[0] === 'monospace';
        c.fs = p.fs;
        c.absolute = p.absolute;
        if (size !== undefined) {
            const word = typeof size === 'string' ? FONT_SIZES[size] : undefined;
            if (word) {
                c.fs = word;
                c.absolute = false;
            }
            else if (size === 'smaller' || size === 'larger')
                c.fs = size === 'smaller' ? p.fs / 1.2 : p.fs * 1.2;
            else {
                const n = (0, value_ts_1.length)(size, { ...cx, pct: p.fs });
                if (n >= 0) {
                    c.fs = n;
                    c.absolute = !((0, value_ts_1.isDim)(size) && (size[0] === 'em' || size[0] === '%')) || p.absolute;
                }
            }
        }
        if (!c.absolute && c.mono !== (typeof size === 'string' && FONT_SIZES[size] ? false : p.mono))
            c.fs *= c.mono ? 13 / 16 : 16 / 13;
        c.rem = parent ? p.rem : c.fs;
        cx.fs = c.fs;
        cx.rem = c.rem;
        const lh = raw['line-height'];
        if (lh) {
            const mixed = (0, value_ts_1.isFn)(lh[0]) && leaf(lh[0].a, /^%$/), at = { ...cx, pct: mixed ? (0, style_ts_1.cut)(c.fs) : c.fs, lh: p.lh };
            const v = lh[0] === 'normal' ? 0 : mixed ? (0, style_ts_1.cut)((0, value_ts_1.length)(lh[0], at)) : (0, value_ts_1.length)(lh[0], at);
            const factor = lh[0] !== 'normal' && unitless(lh[0]);
            raw['line-height'] = [lh[0] === 'normal' ? 'normal' : factor ? v : ['px', v]];
        }
        const spacing = (raw['line-height'] ?? p.inh['line-height'])?.[0];
        c.lh = typeof spacing === 'number' ? spacing * c.fs : (0, value_ts_1.isDim)(spacing) ? spacing[1] : 0;
        c.rlh = parent ? p.rlh : c.lh;
        cx.lh = c.lh;
        cx.rlh = c.rlh;
        const fg = raw.color;
        c.fg = p.fg;
        if (fg) {
            const v = (0, value_ts_1.color)(fg[0], p.fg, cx);
            if (!Number.isNaN(v))
                c.fg = v;
        }
        c.inh = p.inh;
        let copied = false;
        for (const k in raw)
            if ((0, props_ts_1.inherits)(k)) {
                if (!copied) {
                    c.inh = Object.assign(Object.create(null), p.inh);
                    copied = true;
                }
                let v = raw[k];
                delete raw[k];
                if (k === 'color')
                    v = [{ c: c.fg }];
                else if (k === 'font-size')
                    v = [['px', c.fs]];
                else if (k === 'font-weight')
                    v = [weight(v[0], p, cx)];
                else if (k === 'text-align' && v[0] === '-internal-center') {
                    const up = p.inh['text-align'];
                    v = !up || up[0] === 'start' ? ['center'] : up;
                }
                else if (k === 'text-align' && v[0] === 'match-parent')
                    v = [resolveAlign(p.inh['text-align']?.[0], p.rtl)];
                else if (k !== 'line-height' && k !== 'font-family' && k !== 'quotes')
                    v = compute_(v, cx);
                c.inh[k] = v;
            }
        if (!raw['font-size'] && c.fs !== p.fs && !size) {
            if (!copied)
                c.inh = Object.assign(Object.create(null), p.inh);
            c.inh['font-size'] = [['px', c.fs]];
        }
        c.raw = raw;
        c.cx = cx;
        const given = raw.display?.[0];
        let d = (typeof given === 'string' ? DISPLAY[given] ?? given : 'inline');
        const pos = raw.position?.[0], out = pos === 'absolute' || pos === 'fixed';
        if (!parent || out || (raw.float && raw.float[0] !== 'none') || BOXES.has(inside.get(p) ?? p.display) && !/^(first-l|sel|mark|place|back|-w)/.test(pe))
            d = BLOCK[d] ?? d;
        c.display = d;
        if (d === 'contents')
            inside.set(c, inside.get(p) ?? p.display);
        const line = raw['text-decoration-line'];
        c.decos = parent && !out && !(raw.float && raw.float[0] !== 'none') && !/^inline-/.test(d) ? p.decos : NONE;
        if (line && line[0] !== 'none') {
            const thick = compute_(raw['text-decoration-thickness'] ?? ['auto'], cx)[0];
            const col = (0, value_ts_1.color)(raw['text-decoration-color']?.[0] ?? 'currentcolor', c.fg, cx);
            c.decos = [...c.decos, { line: line.join(' '), color: Number.isNaN(col) ? c.fg : col, style: String(raw['text-decoration-style']?.[0] ?? 'solid'), thick, offset: c.inh['text-underline-offset']?.[0] ?? 'auto', fs: c.fs }];
        }
        c.container = box;
        const type = String(raw['container-type']?.[0] ?? 'normal');
        if (type === 'size' || type === 'inline-size' || raw['container-name'] || conds.length && some(c.vars)) {
            const at = pe ? undefined : sizes.get(el);
            c.container = { names: (raw['container-name'] ?? []).filter(n => n !== 'none'), inline: type.endsWith('size') && !!at, block: type === 'size' && !!at, width: at?.[0] ?? 0, height: at?.[1] ?? 0, vars: c.vars, up: box };
        }
        if (pe === 'before' || pe === 'after' || pe === 'marker')
            c.content = content(raw.content, el, c);
        if (cx.usedViewport)
            base.usedViewport = true;
    }
    const inside = new WeakMap();
    return {
        compute, env,
        get registered() { return props; },
        setEnv(partial) { Object.assign(env, partial); if (dirty) {
            index();
            return true;
        } return applyEnv(); },
        setSchemes(contents) {
            const next = contents.map(colorScheme).find(Boolean) ?? ['normal'];
            if (next.join() === pageScheme.join())
                return false;
            pageScheme = next;
            flush();
            return true;
        },
        setSheet(key, sheet, order = 0, scope = null) {
            let to = list;
            if (scope) {
                let s = scopes.get(scope);
                if (!s)
                    scopes.set(scope, s = { list: [], tree: null });
                s.tree = null;
                shadows = true;
                to = s.list;
            }
            else
                dirty = true;
            const i = to.findIndex(x => x.key === key);
            if (!sheet) {
                if (i >= 0)
                    to.splice(i, 1);
            }
            else if (i < 0)
                to.push({ key, sheet, order });
            else
                to[i] = { key, sheet, order };
        },
        addSheet(sheet) { list.push({ key: sheet, sheet, order: 0 }); dirty = true; },
        style(c) { if (!c.out) {
            c.out = (0, style_ts_1.toStyle)(c);
            c.id = nextId++;
            if (c.cx.usedViewport)
                base.usedViewport = true;
        } return c.out; },
        pseudo: (c, name) => c.pseudo?.[name] ?? null,
        invalidate(el, children = false) {
            if (dirty)
                index();
            const out = [el];
            if (unsure & 5) {
                if (children)
                    for (let i = 0; i < el.children.length; i++)
                        out.push(el.children[i]);
                for (let n = el.nextElementSibling; n; n = n.nextElementSibling)
                    out.push(n);
                if (unsure & 4)
                    for (let n = el.previousElementSibling; n; n = n.previousElementSibling)
                        out.push(n);
            }
            if (unsure & 2)
                for (let p = el.parentElement; p; p = p.parentElement) {
                    out.push(p);
                    if (unsure & 1)
                        for (let n = p.nextElementSibling; n; n = n.nextElementSibling)
                            out.push(n);
                    for (let n = p.previousElementSibling; n; n = n.previousElementSibling)
                        out.push(n);
                }
            return out;
        },
        setSize(el, width, height) {
            const old = sizes.get(el);
            if (old && old[0] === width && old[1] === height)
                return false;
            sizes.set(el, [width, height]);
            return true;
        },
        isContainer: c => c.raw['container-type'] !== undefined && c.raw['container-type'][0] !== 'normal',
        watches(el, state = types_ts_1.HOVER) { if (dirty)
            index(); return (info(el).states & state) !== 0; },
        keyframes(name) { if (dirty)
            index(); return Object.hasOwn(frames, name) ? frames[name] : null; },
        fonts: () => list.flatMap(s => s.sheet.fonts),
    };
}
function colorScheme(text) {
    const toks = (0, value_ts_1.tokenize)(text).map(t => typeof t === 'string' ? t.toLowerCase() : t);
    if (toks.length === 1 && toks[0] === 'normal')
        return toks;
    const only = toks.indexOf('only'), names = toks.filter(t => t !== 'only');
    const ok = names.length > 0 && names.every(t => typeof t === 'string' && /^-?[a-z_\u0080-\uffff]/.test(t) && t !== 'normal' && t !== 'default' && !props_ts_1.WIDE.has(t));
    return ok && toks.length - names.length <= 1 && (only <= 0 || only === toks.length - 1) ? toks : null;
}
const some = (o) => { for (const _ in o)
    return true; return false; };
const UNSET = ['unset'];
const DEFAULTS = new Computed();
const INHERIT_COMPUTED = /./;
const SEEN_BY_CHILDREN = /^(display|position|float|direction|text-decoration-.*|container-.*|content)$/;
const FONT_SIZES = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 };
const DISPLAY = { '-webkit-box': 'flow-root', '-webkit-inline-box': 'inline-block', flow: 'block', ruby: 'inline', math: 'inline' };
const BLOCK = { inline: 'block', 'inline-block': 'block', 'inline-flex': 'flex', 'inline-grid': 'grid', 'inline-table': 'table',
    'table-row-group': 'block', 'table-header-group': 'block', 'table-footer-group': 'block', 'table-row': 'block', 'table-cell': 'block', 'table-caption': 'block', 'table-column': 'block', 'table-column-group': 'block' };
const BOXES = new Set(['flex', 'inline-flex', 'grid', 'inline-grid']);
function contextOf(c) { return c.cx ?? { fs: c.fs, rem: c.rem, vw: 0, vh: 0, pct: NaN, dark: c.dark, usedViewport: false }; }
const unitless = (t) => typeof t === 'number' || ((0, value_ts_1.isFn)(t) && t.a.every(x => typeof x === 'string' || unitless(x)));
function weight(t, p, cx) {
    const up = p.inh['font-weight']?.[0] ?? 400;
    return t === 'bold' ? 700 : t === 'normal' ? 400 : t === 'bolder' ? up < 350 ? 400 : up < 550 ? 700 : 900 : t === 'lighter' ? up < 550 ? 100 : up < 750 ? 400 : 700 : (0, value_ts_1.length)(t, cx) || 400;
}
const resolveAlign = (t, rtl) => t === undefined || t === 'start' ? rtl ? 'right' : 'left' : t === 'end' ? rtl ? 'left' : 'right' : t;
function compute_(toks, cx, current = NaN) {
    let out = null;
    toks.forEach((t, i) => {
        const n = one(t, cx, current);
        if (n !== t)
            (out ??= toks.slice())[i] = n;
    });
    return out ?? toks;
}
function one(t, cx, current) {
    if (typeof t === 'number')
        return t;
    if (typeof t === 'string') {
        if (t === 'transparent')
            return { c: 0 };
        if (t[0] === '"' || t === ',' || t === 'none' || t === 'auto' || t === 'normal')
            return t;
        const c = (0, value_ts_1.color)(t, current, cx);
        return Number.isNaN(c) ? t : { c };
    }
    if ((0, value_ts_1.isDim)(t)) {
        if (/^(px|%|deg|ms|fr)$/.test(t[0]))
            return t;
        const v = (0, value_ts_1.measure)(t, cx);
        return v === null ? t : (0, value_ts_1.plain)(v) ? ['px', v] : t;
    }
    if ((0, value_ts_1.isColorTok)(t) || !(0, value_ts_1.isFn)(t))
        return t;
    if ((0, value_ts_1.isMath)(t) || t.f === 'env') {
        const v = (0, value_ts_1.measure)(t, cx);
        if (v === null)
            return t;
        if ((0, value_ts_1.plain)(v))
            return numeric(t.a) ? v : angular(t.a) ? ['deg', v] : timed(t.a) ? ['ms', v] : ['px', v];
        return typeof v[0] === 'number' && v[0] === 0 ? ['%', v[1]] : { f: 'calc', a: [lenToTok(v)] };
    }
    const c = (0, value_ts_1.color)(t, current, cx);
    if (!Number.isNaN(c))
        return { c };
    const a = compute_(t.a, cx, current);
    return a === t.a ? t : { f: t.f, a };
}
const leaf = (a, u) => a.some(t => (0, value_ts_1.isDim)(t) ? u.test(t[0]) : (0, value_ts_1.isFn)(t) && leaf(t.a, u));
const numeric = (a) => !leaf(a, /./);
const angular = (a) => leaf(a, /^deg$/), timed = (a) => leaf(a, /^ms$/);
function lenToTok(v) {
    if ((0, value_ts_1.plain)(v))
        return ['px', v];
    if (typeof v[0] === 'string')
        return { f: v[0], a: v.slice(1).flatMap((x, i) => i ? [',', lenToTok(x)] : [lenToTok(x)]) };
    const [px, pct] = v;
    return px === 0 ? ['%', pct] : { f: 'calc', a: [['%', pct], px < 0 ? '-' : '+', ['px', Math.abs(px)]] };
}
function typed(v, syntax) {
    return syntax.split('|').some(s => {
        s = s.trim();
        const many = /[+#]$/.test(s), kind = s.replace(/[+#]$/, '');
        const items = many ? v.filter(t => t !== ',') : v;
        if (!items.length || (!many && items.length > 1 && !/transform/.test(kind)))
            return false;
        return items.every(t => {
            switch (kind) {
                case '<length>': return (0, value_ts_1.isDim)(t) && t[0] === 'px' || t === 0;
                case '<percentage>': return (0, value_ts_1.isDim)(t) && t[0] === '%';
                case '<length-percentage>': return (0, value_ts_1.isDim)(t) && /^(px|%)$/.test(t[0]) || t === 0 || (0, value_ts_1.isMath)(t);
                case '<number>':
                case '<integer>': return typeof t === 'number';
                case '<angle>': return (0, value_ts_1.isDim)(t) && t[0] === 'deg';
                case '<time>': return (0, value_ts_1.isDim)(t) && t[0] === 'ms';
                case '<color>': return (0, value_ts_1.isColorTok)(t) || t === 'currentcolor' || (0, value_ts_1.isFn)(t);
                case '<image>':
                case '<url>':
                case '<transform-function>':
                case '<transform-list>': return (0, value_ts_1.isFn)(t);
                case '<string>': return typeof t === 'string' && t[0] === '"';
                case '<custom-ident>': return typeof t === 'string';
                case '*': return true;
            }
            return t === kind;
        });
    });
}
function content(toks, el, c) {
    if (!toks || toks[0] === 'none' || toks[0] === 'normal')
        return null;
    const out = [], quotes = c.inh.quotes;
    for (const t of toks) {
        if (t === '/')
            break;
        if (typeof t === 'string') {
            if (t[0] === '"')
                out.push(t.slice(1));
            else if (t === 'open-quote')
                out.push(quotes && quotes.length > 1 ? String(quotes[0]).slice(1) : '\u201c');
            else if (t === 'close-quote')
                out.push(quotes && quotes.length > 1 ? String(quotes[1]).slice(1) : '\u201d');
        }
        else if ((0, value_ts_1.isFn)(t)) {
            if (t.f === 'attr')
                out.push(el.getAttribute(String(t.a[0])) ?? (typeof t.a[2] === 'string' ? t.a[2].replace(/^"/, '') : ''));
            else if (t.f === 'url')
                out.push({ url: String(t.a[0]).slice(1) });
            else if (t.f === 'counter')
                out.push({ counter: String(t.a[0]), style: String(t.a[2] ?? 'decimal') });
            else if (t.f === 'counters')
                out.push({ counter: String(t.a[0]), sep: String(t.a[2]).slice(1), style: String(t.a[4] ?? 'decimal') });
        }
    }
    return out;
}
const whole = (v) => { const n = v === null ? NaN : parseInt(v); return Number.isNaN(n) ? null : Math.max(0, n); };
function hints(el) {
    const svg = SVG.test(el.localName);
    if (!svg && !SIZED.test(el.localName))
        return null;
    const out = [];
    for (const n of ['width', 'height']) {
        const v = el.getAttribute(n), x = v === null ? NaN : parseFloat(v);
        if (x >= 0)
            out.push([n, [[/%\s*$/.test(v) ? '%' : 'px', x]]]);
    }
    if (el.localName === 'table') {
        const n = whole(el.getAttribute('cellspacing'));
        if (n !== null)
            out.push(['border-spacing', [['px', n]]]);
    }
    if (el.localName === 'td' || el.localName === 'th') {
        let t = el.parentElement;
        while (t && t.localName !== 'table')
            t = t.parentElement;
        const v = t?.getAttribute('cellpadding'), n = v ? whole(v) ?? 0 : null;
        if (n !== null)
            for (const side of ['top', 'right', 'bottom', 'left'])
                out.push(['padding-' + side, [['px', n]]]);
    }
    if (el.localName === 'img' || el.localName === 'video' || el.localName === 'canvas') {
        const w = parseFloat(el.getAttribute('width') ?? ''), h = parseFloat(el.getAttribute('height') ?? '');
        if (w > 0 && h > 0)
            out.push(['aspect-ratio', ['auto', w, '/', h]]);
    }
    if (svg)
        for (const n of SVG_ATTRIBUTES) {
            const v = el.getAttribute(n);
            if (v !== null) {
                const toks = (0, value_ts_1.tokenize)(v);
                (0, props_ts_1.expand)(n, toks.map(t => typeof t === 'number' && /^(font-size|letter-spacing|stroke-width)$/.test(n) ? ['px', t] : t), (l, t) => out.push([l, t]));
            }
        }
    return out.length ? out : null;
}
function layerOrder(names) {
    const seen = [...new Set(names)], order = new Map();
    const visit = (prefix) => {
        for (const n of seen)
            if (n.startsWith(prefix) && !n.slice(prefix.length).includes('.')) {
                visit(n + '.');
                order.set(n, order.size);
            }
    };
    visit('');
    return order;
}
function evaluate(m, ask) {
    if (typeof m === 'boolean')
        return m;
    switch (m[0]) {
        case 'and': return m.slice(1).every(x => evaluate(x, ask));
        case 'or': return m.slice(1).some(x => evaluate(x, ask));
        case 'not': return !evaluate(m[1], ask);
        case 'if': return ask(m[1], m[2], m[3]);
    }
}
function feature(name, op, value, box, cx) {
    if (name === 'orientation')
        return !op || value[0] === (box.height >= box.width ? 'portrait' : 'landscape');
    let have;
    if (name === 'width')
        have = box.width;
    else if (name === 'height')
        have = box.height;
    else if (name === 'aspect-ratio')
        have = box.width / box.height;
    else
        return false;
    if (!op)
        return have > 0;
    const slash = value.indexOf('/'), want = slash > 0 ? (0, value_ts_1.length)(value[0], cx) / (0, value_ts_1.length)(value[slash + 1], cx) : (0, value_ts_1.length)(value[0], cx);
    return compare(have, op, want);
}
const compare = (a, op, b) => op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : op === '>=' ? a >= b : Math.abs(a - b) < 1e-3;
function mediaFeature(name, op, value, env, base) {
    const v = value[0], cx = { ...base, fs: 16, rem: 16 };
    switch (name) {
        case 'width':
        case 'height':
        case 'aspect-ratio':
        case 'orientation':
        case 'device-width':
        case 'device-height': return feature(name.replace('device-', ''), op, value, env, cx);
        case 'prefers-color-scheme': return !op || v === (env.dark ? 'dark' : 'light');
        case 'hover':
        case 'any-hover': return op ? v === (env.hover ? 'hover' : 'none') : env.hover;
        case 'pointer':
        case 'any-pointer': return !op || v === 'fine';
        case 'prefers-reduced-motion': return op ? v === (env.reducedMotion ? 'reduce' : 'no-preference') : !!env.reducedMotion;
        case 'resolution': return !op || compare(env.scale ?? 2, op, (0, value_ts_1.length)(v, cx));
        case '-webkit-device-pixel-ratio': return !op || compare(env.scale ?? 2, op, (0, value_ts_1.length)(v, cx));
        case 'prefers-contrast':
        case 'prefers-reduced-transparency':
        case 'prefers-reduced-data': return v === 'no-preference';
        case 'forced-colors':
        case 'inverted-colors': return v === 'none';
        case 'color': return !op || compare(8, op, (0, value_ts_1.length)(v, cx));
        case 'color-gamut': return !op || v === 'srgb' || v === 'p3';
        case 'dynamic-range':
        case 'video-dynamic-range': return !op || v === 'standard';
        case 'scripting': return !op || v === 'enabled';
        case 'update': return !op || v === 'fast';
        case 'display-mode': return !op || v === 'browser';
        case 'overflow-block':
        case 'overflow-inline': return !op || v === 'scroll';
        case 'grid':
        case 'monochrome': return !!op && v === 0;
    }
    return false;
}
const UNITLESS = /^(opacity|z-index|order|flex|flex-grow|flex-shrink|font-weight|line-height|aspect-ratio|column-count|columns|scale|zoom|tab-size|orphans|widows|grid-.*|animation-iteration-count|-webkit-line-clamp|fill-opacity|stroke-opacity|stop-opacity|stroke-width|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|border-image-slice|border-image-width|border-image-outset)$/;
const kebab = new Map();
const isDecls = (s) => '_key' in s;
function inlineKey(style) {
    if (isDecls(style))
        return style._key;
    let out = '';
    for (const k in style) {
        let name = kebab.get(k);
        if (name === undefined)
            kebab.set(k, name = (0, props_ts_1.known)(k.startsWith('--') ? k : k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()).replace(/^ms-/, '-ms-')));
        const v = style[k];
        if (!name || v === null || v === undefined || v === '' || typeof v === 'boolean')
            continue;
        out += '\n' + name + ':' + (typeof v === 'number' && v !== 0 && !UNITLESS.test(name) && !name.startsWith('--') ? v + 'px' : v);
    }
    return out;
}
function inlineOf(style, text) {
    if (isDecls(style))
        return { n: style._normal, i: style._important };
    const n = [], i = [];
    for (const line of text.split('\n')) {
        const at = line.indexOf(':');
        if (at < 0)
            continue;
        const bang = /\s*!\s*important\s*$/i.exec(line), out = bang ? i : n;
        const name = line.slice(0, at), toks = (0, value_ts_1.tokenize)(line.slice(at + 1, bang?.index));
        if (name.startsWith('--'))
            out.push([name, toks]);
        else if (/var\(/.test(line))
            out.push([name, toks, 1]);
        else
            (0, props_ts_1.expand)(name, toks, (l, t) => out.push([l, t]));
    }
    return { n, i };
}
},
"css/src/next/match.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.read = exports.rootOf = exports.shadowOf = void 0;
exports.test = test;
exports.matches = matches;
exports.stateOf = stateOf;
exports.unstable = unstable;
exports.anchors = anchors;
const types_ts_1 = require("css/src/next/types.ts");
let probe = false;
let scope = null;
let tree = null;
const hostOf = (root) => root?.host ?? null;
const shadowOf = (el) => el._shadow ?? el.shadowRoot ?? null;
exports.shadowOf = shadowOf;
const rootOf = (el) => { const r = el.getRootNode?.() ?? null; return hostOf(r) ? r : null; };
exports.rootOf = rootOf;
const up = (el) => tree && el === hostOf(tree) ? null : el.parentElement ?? hostOf(tree);
function test(el, s, asProbe, root = null) {
    probe = asProbe;
    tree = root;
    const r = from(el, s, 0);
    tree = null;
    return r;
}
function matches(el, list, root = null) {
    probe = false;
    scope = root;
    const r = list.some(s => from(el, s, 0));
    scope = null;
    return r;
}
const and = (a, b) => a === 0 || b === 0 ? 0 : a === 2 || b === 2 ? 2 : 1;
function from(el, s, i) {
    let r = 1;
    if (tree && el === hostOf(tree) && !s.parts[i].some(asHost))
        return 0;
    for (const x of s.parts[i])
        if ((r = and(r, simple(el, x))) === 0)
            return 0;
    if (i === s.comb.length)
        return r;
    const comb = s.comb[i];
    if (comb === '/') {
        const slot = el.assignedSlot;
        return slot && (0, exports.rootOf)(slot) === tree ? and(r, from(slot, s, i + 1)) : 0;
    }
    if (comb === '>' || comb === ' ') {
        let best = 0;
        for (let p = up(el); p; p = comb === '>' ? null : up(p)) {
            const a = from(p, s, i + 1);
            if (a === 1)
                return r;
            if (a === 2)
                best = 2;
        }
        return and(r, best);
    }
    if (tree && el === hostOf(tree))
        return 0;
    if (probe)
        return 2;
    for (let p = el.previousElementSibling; p; p = comb === '+' ? null : p.previousElementSibling)
        if (from(p, s, i + 1))
            return r;
    return 0;
}
const asHost = (x) => x[0] === 'host' || (x[0] === 'is' || x[0] === 'where') && x[1].some(s => s.parts[0].some(asHost));
function any(el, list) {
    let best = 0;
    for (const s of list) {
        const a = from(el, s, 0);
        if (a === 1)
            return 1;
        if (a === 2)
            best = 2;
    }
    return best;
}
function stateOf(el) {
    return el._state ?? (el.getAttribute('checked') !== null || el.getAttribute('selected') !== null ? types_ts_1.CHECKED : 0) | (el.getAttribute('open') !== null ? types_ts_1.OPEN : 0);
}
function simple(el, x) {
    switch (x[0]) {
        case 'any':
        case 'slotted': return 1;
        case 'host': {
            if (!tree || el !== hostOf(tree))
                return 0;
            if (!x[1])
                return 1;
            const now = tree;
            tree = null;
            const a = any(el, x[1]);
            tree = now;
            return a;
        }
        case 'tag': return el.localName === x[1] || el.localName.toLowerCase() === x[1] ? 1 : 0;
        case 'class': return el.classList.contains(x[1]) ? 1 : 0;
        case 'id': return el.id === x[1] ? 1 : 0;
        case 'attr': return attribute((0, exports.read)(el, x[1]), x[2], x[3], x[4]) ? 1 : 0;
        case 'is':
        case 'where': return any(el, x[1]);
        case 'not': {
            const a = any(el, x[1]);
            return a === 2 ? 2 : a ? 0 : 1;
        }
        case 'state': return stateOf(el) & x[1] ? 1 : 0;
        case 'root': return el.localName === 'html' || el.parentElement === null && !(0, exports.rootOf)(el) ? 1 : 0;
        case 'scope': return el === scope ? 1 : 0;
        case 'empty': return probe ? 2 : el.children.length || el.textContent ? 0 : 1;
        case 'nth': return probe ? 2 : (!x[5] || any(el, x[5])) && nth(el, x[1], x[2], x[3], x[4], x[5]) ? 1 : 0;
        case 'has': return probe ? 2 : x[1].some(s => has(el, s)) ? 1 : 0;
        case 'lang': {
            for (let p = el; p; p = p.parentElement ?? hostOf((0, exports.rootOf)(p))) {
                const v = p.getAttribute('lang');
                if (v)
                    return attribute(v, '|=', x[1], true) ? 1 : 0;
            }
            return 0;
        }
        case 'dir': {
            for (let p = el; p; p = p.parentElement ?? hostOf((0, exports.rootOf)(p))) {
                const v = p.getAttribute('dir');
                if (v)
                    return v === x[1] ? 1 : 0;
            }
            return x[1] === 'ltr' ? 1 : 0;
        }
    }
    return 0;
}
function has(el, s) {
    const before = scope, first = s.comb[s.comb.length - 1];
    scope = el;
    let hit = false;
    const visit = (e) => {
        if (from(e, s, 0))
            return true;
        for (let i = 0; i < e.children.length; i++)
            if (visit(e.children[i]))
                return true;
        return false;
    };
    if (first === '+' || first === '~') {
        for (let n = el.nextElementSibling; n && !hit; n = n.nextElementSibling)
            hit = visit(n);
    }
    else
        for (let i = 0; i < el.children.length && !hit; i++)
            hit = visit(el.children[i]);
    scope = before;
    return hit;
}
const read = (el, name) => name === 'class' ? el.className : name === 'id' ? el.id || null : el.getAttribute(name);
exports.read = read;
function attribute(v, op, want, ignoreCase) {
    if (v === null || v === undefined)
        return false;
    if (!op)
        return true;
    v = String(v);
    if (ignoreCase) {
        v = v.toLowerCase();
        want = want.toLowerCase();
    }
    switch (op) {
        case '=': return v === want;
        case '~=': return want !== '' && v.split(/\s+/).includes(want);
        case '|=': return v === want || v.startsWith(want + '-');
        case '^=': return want !== '' && v.startsWith(want);
        case '$=': return want !== '' && v.endsWith(want);
    }
    return want !== '' && v.includes(want);
}
function nth(el, a, b, last, ofType, of) {
    let n = 1;
    for (let p = last ? el.nextElementSibling : el.previousElementSibling; p; p = last ? p.nextElementSibling : p.previousElementSibling) {
        if (ofType && p.localName !== el.localName || of && !any(p, of))
            continue;
        n++;
        if (a === 0 && n > b)
            return false;
    }
    return a === 0 ? n === b : (n - b) / a >= 0 && (n - b) % a === 0;
}
function unstable(s) {
    let r = s.comb.some(c => c === '+' || c === '~') ? 1 : 0;
    for (const p of s.parts)
        for (const x of p) {
            if (x[0] === 'nth' || x[0] === 'empty')
                r |= 4;
            else if (x[0] === 'has')
                r |= 2;
            else if (x[0] === 'host')
                for (const i of x[1] ?? [])
                    r |= unstable(i);
            else if (x[0] === 'is' || x[0] === 'where' || x[0] === 'not')
                for (const i of x[1])
                    r |= unstable(i);
        }
    return r;
}
function anchors(part) {
    let tag = null, best = null;
    for (const x of part) {
        if (x[0] === 'id')
            return ['#' + x[1]];
        if (x[0] === 'class')
            best ??= ['.' + x[1]];
        else if (x[0] === 'tag')
            tag ??= [x[1]];
        else if (x[0] === 'root')
            tag ??= [':root'];
        else if (x[0] === 'host')
            return [':host'];
        else if ((x[0] === 'is' || x[0] === 'where') && !best) {
            const all = x[1].map(s => anchors(s.parts[0]));
            if (all.length && all.length < 60 && all.every(Boolean))
                best = [...new Set(all.flat())];
        }
    }
    return best ?? tag;
}
},
"css/src/next/types.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.TARGET = exports.OPEN = exports.INVALID = exports.PLACEHOLDER_SHOWN = exports.INDETERMINATE = exports.CHECKED = exports.FOCUS_WITHIN = exports.FOCUS_VISIBLE = exports.FOCUS = exports.ACTIVE = exports.HOVER = void 0;
exports.HOVER = 1, exports.ACTIVE = 2, exports.FOCUS = 4, exports.FOCUS_VISIBLE = 8, exports.FOCUS_WITHIN = 16, exports.CHECKED = 32, exports.INDETERMINATE = 64, exports.PLACEHOLDER_SHOWN = 128, exports.INVALID = 256, exports.OPEN = 512, exports.TARGET = 1024;
},
"css/src/next/props.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.WIDE = exports.longhands = exports.SHORTHANDS = exports.inherits = exports.LONGHANDS = void 0;
exports.physical = physical;
exports.known = known;
exports.valid = valid;
exports.expand = expand;
const value_ts_1 = require("css/src/next/value.ts");
const TABLE = `
display = inline : none contents inline block flow-root list-item inline-block flex inline-flex grid inline-grid table inline-table table-row-group table-header-group table-footer-group table-row table-cell table-caption table-column table-column-group -webkit-box -webkit-inline-box flow ruby math
position = static : static relative absolute fixed sticky -webkit-sticky
top right bottom left = auto : L auto *
width height = auto : L auto min-content max-content fit-content stretch -webkit-fill-available -webkit-fit-content -webkit-max-content -webkit-min-content -moz-available -moz-fit-content fit-content() calc-size()
min-width min-height = auto : L auto min-content max-content fit-content stretch -webkit-fill-available fit-content()
max-width max-height = none : L none min-content max-content fit-content stretch -webkit-fill-available fit-content()
box-sizing = content-box : content-box border-box
aspect-ratio = auto : auto N /
margin-top margin-right margin-bottom margin-left = 0px : L auto
padding-top padding-right padding-bottom padding-left = 0px : L
float = none : none left right inline-start inline-end
clear = none : none left right both inline-start inline-end
overflow-x overflow-y = visible : visible hidden clip scroll auto overlay
overflow-clip-margin = 0px : *
z-index = auto : auto N
isolation = auto : auto isolate
order = 0 : N
flex-direction = row : row row-reverse column column-reverse
flex-wrap = nowrap : nowrap wrap wrap-reverse
flex-grow = 0 : N
flex-shrink = 1 : N
flex-basis = auto : L auto content min-content max-content fit-content stretch
align-items align-content align-self justify-content justify-items justify-self = normal : normal auto stretch center start end flex-start flex-end self-start self-end left right baseline first last space-between space-around space-evenly safe unsafe legacy anchor-center
row-gap column-gap = normal : L normal
grid-template-columns grid-template-rows grid-template-areas = none : *
grid-auto-columns grid-auto-rows = auto : *
grid-auto-flow = row : row column dense
grid-column-start grid-column-end grid-row-start grid-row-end = auto : *
column-count = auto : auto N
column-width = auto : auto L
column-span = none : none all
column-fill = balance : balance auto
column-rule-width = medium : L thin medium thick
column-rule-style = none : none hidden solid dashed dotted double groove ridge inset outset
column-rule-color = currentcolor : C
break-before break-after break-inside = auto : *
~color = canvastext : C
~font-family = system-ui : *
~font-size = 16px : L xx-small x-small small medium large x-large xx-large xxx-large smaller larger math
~font-weight = 400 : N normal bold bolder lighter
~font-style = normal : normal italic oblique A
~font-stretch = 100% : L normal ultra-condensed extra-condensed condensed semi-condensed semi-expanded expanded extra-expanded ultra-expanded
~font-variant-caps font-variant-numeric font-variant-ligatures font-variant-east-asian font-variant-position font-variant-alternates font-feature-settings font-variation-settings font-kerning font-optical-sizing font-size-adjust font-synthesis = normal : *
~line-height = normal : L N normal
~letter-spacing word-spacing = normal : L normal
~text-align = start : start end left right center justify match-parent -webkit-center -webkit-match-parent -webkit-left -webkit-right -internal-center
~text-align-last text-justify = auto : *
~text-indent = 0px : L hanging each-line
~text-transform = none : none uppercase lowercase capitalize full-width full-size-kana
~white-space-collapse = collapse : collapse preserve preserve-breaks preserve-spaces break-spaces
~text-wrap-mode = wrap : wrap nowrap
~text-wrap-style = auto : auto balance pretty stable
~word-break = normal : normal break-all keep-all break-word auto-phrase
~overflow-wrap = normal : normal break-word anywhere
~hyphens = manual : none manual auto
~line-break = auto : *
~hyphenate-character = auto : *
~tab-size = 8 : N L
~direction = ltr : ltr rtl
unicode-bidi = normal : *
~writing-mode = horizontal-tb : *
~text-orientation = mixed : *
vertical-align = baseline : L baseline sub super top text-top middle bottom text-bottom
text-overflow = clip : clip ellipsis *
-webkit-line-clamp = none : none N
-webkit-box-orient = horizontal : horizontal vertical inline-axis block-axis
text-decoration-line = none : none underline overline line-through blink spelling-error grammar-error
text-decoration-color = currentcolor : C
text-decoration-style = solid : solid double dotted dashed wavy
text-decoration-thickness = auto : L auto from-font
~text-underline-offset = auto : L auto
~text-underline-position = auto : *
~text-decoration-skip-ink = auto : *
~text-shadow = none : L C none ,
~text-emphasis-style text-emphasis-color text-emphasis-position = none : *
~list-style-type = disc : *
~list-style-position = outside : inside outside
~list-style-image = none : none url()
~caret-color accent-color = auto : C auto
~color-scheme = normal : *
~cursor = auto : *
~pointer-events = auto : auto none all visiblepainted visiblefill visiblestroke visible painted fill stroke bounding-box
~visibility = visible : visible hidden collapse
~quotes = auto : *
~orphans widows = 2 : N
~border-collapse = separate : separate collapse
~border-spacing = 0px : L
~caption-side = top : top bottom
~empty-cells = show : show hide
table-layout = auto : auto fixed
~fill = black : *
~stroke = none : *
~stroke-width = 1px : L N
~stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset fill-rule clip-rule paint-order text-anchor image-rendering shape-rendering text-rendering = auto : *
~stroke-opacity fill-opacity = 1 : N L
stop-color flood-color = black : C
stop-opacity = 1 : N L
vector-effect = none : *
~-webkit-text-fill-color -webkit-text-stroke-color = currentcolor : C
~-webkit-text-stroke-width = 0px : L thin medium thick
~-webkit-font-smoothing = auto : auto none antialiased subpixel-antialiased
~-webkit-tap-highlight-color = #0000002e : C
~-webkit-text-size-adjust = auto : *
user-select = auto : auto none text all contain
resize = none : none both horizontal vertical block inline
appearance = none : *
touch-action will-change = auto : *
content = normal : *
counter-reset counter-increment counter-set = none : *
background-color = transparent : C
background-image mask-image = none : none , url() image-set() -webkit-image-set() linear-gradient() radial-gradient() conic-gradient() repeating-linear-gradient() repeating-radial-gradient() repeating-conic-gradient() -webkit-linear-gradient() -webkit-radial-gradient() cross-fade()
background-position mask-position = 0% 0% : L left right top bottom center ,
background-size mask-size = auto : L auto cover contain ,
background-repeat mask-repeat = repeat : repeat no-repeat repeat-x repeat-y space round ,
background-attachment = scroll : scroll fixed local ,
background-origin = padding-box : border-box padding-box content-box ,
background-clip = border-box : border-box padding-box content-box text ,
background-blend-mode = normal : * ,
mask-origin = border-box : *
mask-clip = border-box : *
mask-composite = add : *
mask-mode = match-source : *
mask-type = luminance : *
border-top-width border-right-width border-bottom-width border-left-width = medium : L thin medium thick
border-top-style border-right-style border-bottom-style border-left-style = none : none hidden solid dashed dotted double groove ridge inset outset
border-top-color border-right-color border-bottom-color border-left-color = currentcolor : C
border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius = 0px : L
border-image-source border-image-slice border-image-width border-image-outset border-image-repeat = none : *
outline-width = medium : L thin medium thick
outline-style = none : none auto solid dashed dotted double groove ridge inset outset
outline-color = currentcolor : C auto invert
outline-offset = 0px : L
box-shadow = none : L C none inset ,
opacity = 1 : N L
mix-blend-mode = normal : *
filter backdrop-filter = none : none blur() brightness() contrast() grayscale() hue-rotate() invert() opacity() saturate() sepia() drop-shadow() url()
clip-path = none : *
clip = auto : *
object-fit = fill : fill contain cover none scale-down
object-position = 50% 50% : L left right top bottom center
transform = none : none matrix() matrix3d() translate() translatex() translatey() translatez() translate3d() rotate() rotatex() rotatey() rotatez() rotate3d() scale() scalex() scaley() scalez() scale3d() skew() skewx() skewy() perspective()
translate = none : L none
rotate = none : A N none x y z
scale = none : N L none
transform-origin = 50% 50% : L left right top bottom center
transform-box = view-box : *
transform-style = flat : flat preserve-3d
perspective = none : L none
perspective-origin = 50% 50% : L left right top bottom center
backface-visibility = visible : visible hidden
transition-property = all : *
transition-duration transition-delay animation-delay = 0s : T ,
animation-duration = 0s : T auto ,
transition-timing-function animation-timing-function = ease : ease linear ease-in ease-out ease-in-out step-start step-end cubic-bezier() steps() linear() ,
transition-behavior = normal : normal allow-discrete ,
animation-name = none : *
animation-iteration-count = 1 : N infinite ,
animation-direction = normal : normal reverse alternate alternate-reverse ,
animation-fill-mode = none : none forwards backwards both ,
animation-play-state = running : running paused ,
animation-composition animation-timeline = auto : *
animation-range-start animation-range-end = normal : *
container-type = normal : normal size inline-size scroll-state
container-name = none : *
contain = none : *
box-decoration-break = slice : slice clone
content-visibility = visible : visible auto hidden
contain-intrinsic-width contain-intrinsic-height = none : *
scroll-behavior = auto : auto smooth
scroll-snap-type scroll-snap-align = none : *
scroll-snap-stop = normal : normal always
scroll-margin-top scroll-margin-right scroll-margin-bottom scroll-margin-left = 0px : L
scroll-padding-top scroll-padding-right scroll-padding-bottom scroll-padding-left = auto : L auto
overscroll-behavior-x overscroll-behavior-y = auto : auto contain none
scrollbar-width = auto : auto thin none
scrollbar-gutter = auto : *
~scrollbar-color = auto : C auto
forced-color-adjust print-color-adjust = auto : *
field-sizing = content : fixed content
offset-path offset-distance offset-rotate = none : *
zoom = 1 : N L normal
view-transition-name anchor-name position-anchor position-area = none : *
interactivity = auto : *
interpolate-size = numeric-only : numeric-only allow-keywords`;
exports.LONGHANDS = new Map();
for (const line of TABLE.trim().split('\n')) {
    const [, tilde, names, initial, types] = /^(~?)(.*?) = (.*?) : (.*)$/.exec(line);
    for (const n of names.split(' '))
        exports.LONGHANDS.set(n, { inherits: tilde === '~', initial: (0, value_ts_1.tokenize)(initial), types: new Set(types.split(' ')) });
}
exports.LONGHANDS.get('field-sizing').initial = ['fixed'];
const inherits = (p) => exports.LONGHANDS.get(p)?.inherits ?? false;
exports.inherits = inherits;
const SIDES = ['top', 'right', 'bottom', 'left'];
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(c => `border-${c}-radius`);
const LINE_PARTS = ['width', 'style', 'color'];
exports.SHORTHANDS = {
    background: ['image', 'position', 'size', 'repeat', 'attachment', 'origin', 'clip', 'color'].map(x => 'background-' + x),
    mask: ['image', 'position', 'size', 'repeat', 'origin', 'clip', 'composite', 'mode'].map(x => 'mask-' + x),
    outline: LINE_PARTS.map(x => 'outline-' + x), 'column-rule': LINE_PARTS.map(x => 'column-rule-' + x),
    flex: ['flex-grow', 'flex-shrink', 'flex-basis'], 'flex-flow': ['flex-direction', 'flex-wrap'],
    gap: ['row-gap', 'column-gap'], overflow: ['overflow-x', 'overflow-y'], 'overscroll-behavior': ['overscroll-behavior-x', 'overscroll-behavior-y'],
    'place-items': ['align-items', 'justify-items'], 'place-self': ['align-self', 'justify-self'], 'place-content': ['align-content', 'justify-content'],
    'grid-column': ['grid-column-start', 'grid-column-end'], 'grid-row': ['grid-row-start', 'grid-row-end'],
    'grid-area': ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end'],
    'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'],
    grid: ['grid-template-rows', 'grid-template-columns', 'grid-template-areas', 'grid-auto-flow', 'grid-auto-rows', 'grid-auto-columns'],
    'text-decoration': ['line', 'style', 'color', 'thickness'].map(x => 'text-decoration-' + x),
    'list-style': ['type', 'position', 'image'].map(x => 'list-style-' + x),
    font: ['font-style', 'font-variant-caps', 'font-weight', 'font-stretch', 'font-size', 'line-height', 'font-family', 'font-variant-numeric', 'font-variant-ligatures', 'font-feature-settings', 'font-variation-settings'],
    'font-variant': ['font-variant-caps', 'font-variant-numeric', 'font-variant-ligatures', 'font-variant-east-asian', 'font-variant-position'],
    columns: ['column-width', 'column-count'],
    transition: ['property', 'duration', 'timing-function', 'delay', 'behavior'].map(x => 'transition-' + x),
    animation: ['name', 'duration', 'timing-function', 'delay', 'iteration-count', 'direction', 'fill-mode', 'play-state'].map(x => 'animation-' + x),
    'white-space': ['white-space-collapse', 'text-wrap-mode'], 'text-wrap': ['text-wrap-mode', 'text-wrap-style'],
    container: ['container-name', 'container-type'], 'border-radius': CORNERS,
    '-webkit-text-stroke': ['-webkit-text-stroke-width', '-webkit-text-stroke-color'],
    'border-image': ['border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat'],
    'text-emphasis': ['text-emphasis-style', 'text-emphasis-color'], 'contain-intrinsic-size': ['contain-intrinsic-width', 'contain-intrinsic-height'],
    'animation-range': ['animation-range-start', 'animation-range-end'], all: [],
};
const LOGICAL = '>';
for (const [axis, sides] of [['', SIDES], ['-inline', ['left', 'right']], ['-block', ['top', 'bottom']], ['-inline-start', ['left']], ['-inline-end', ['right']], ['-block-start', ['top']], ['-block-end', ['bottom']],
    ...SIDES.map(s => ['-' + s, [s]])]) {
    const mark = axis.startsWith('-inline') ? LOGICAL : '';
    for (const k of ['margin', 'padding', 'scroll-margin', 'scroll-padding'])
        if (!exports.LONGHANDS.has(k + axis))
            exports.SHORTHANDS[k + axis] = sides.map(s => `${mark}${k}-${s}`);
    if (!exports.LONGHANDS.has(axis.slice(1)))
        exports.SHORTHANDS['inset' + axis] = sides.map(s => mark + s);
    for (const k of LINE_PARTS)
        if (!exports.LONGHANDS.has(`border${axis}-${k}`))
            exports.SHORTHANDS[`border${axis}-${k}`] = sides.map(s => `${mark}border-${s}-${k}`);
    exports.SHORTHANDS['border' + axis] = LINE_PARTS.flatMap(k => sides.map(s => `${mark}border-${s}-${k}`));
}
for (const [a, b] of [['start', 'top'], ['end', 'bottom']])
    for (const [c, d] of [['start', 'left'], ['end', 'right']])
        exports.SHORTHANDS[`border-${a}-${c}-radius`] = [`>border-${b}-${d}-radius`];
for (const [k, v] of [['inline', 'width'], ['block', 'height']])
    for (const m of ['', 'min-', 'max-'])
        exports.SHORTHANDS[`${m}${k}-size`] = [m + v];
for (const k of ['overflow', 'overscroll-behavior']) {
    exports.SHORTHANDS[k + '-inline'] = [k + '-x'];
    exports.SHORTHANDS[k + '-block'] = [k + '-y'];
}
const flips = new Map();
function physical(name, rtl) {
    if (name[0] !== LOGICAL)
        return name;
    let f = flips.get(name);
    if (!f) {
        const ltr = name.slice(1);
        flips.set(name, f = [ltr, ltr.replace(/left|right/, s => s === 'left' ? 'right' : 'left')]);
    }
    return f[rtl ? 1 : 0];
}
const ALIAS = {
    'word-wrap': 'overflow-wrap', 'grid-gap': 'gap', 'grid-row-gap': 'row-gap', 'grid-column-gap': 'column-gap', 'color-adjust': 'print-color-adjust',
    'page-break-inside': 'break-inside', 'page-break-before': 'break-before', 'page-break-after': 'break-after',
    '-webkit-margin-start': 'margin-inline-start', '-webkit-margin-end': 'margin-inline-end', '-webkit-padding-start': 'padding-inline-start', '-webkit-padding-end': 'padding-inline-end',
    '-webkit-text-decoration': 'text-decoration', 'line-clamp': '-webkit-line-clamp',
};
const known_ = new Map();
function known(prop) {
    if (prop.startsWith('--'))
        return prop;
    let k = known_.get(prop);
    if (k === undefined) {
        k = prop.toLowerCase();
        k = ALIAS[k] ?? k;
        const has = (p) => exports.LONGHANDS.has(p) || Object.hasOwn(exports.SHORTHANDS, p);
        if (!has(k) && k !== '-webkit-hyphens') {
            k = k.replace(/^-(webkit)-/, '');
        }
        if (!has(k))
            k = '';
        known_.set(prop, k);
    }
    return k;
}
const longhands = (prop) => prop === 'all' ? [...exports.LONGHANDS.keys()].filter(k => k !== 'direction' && k !== 'unicode-bidi') : exports.SHORTHANDS[prop] ?? [prop];
exports.longhands = longhands;
exports.WIDE = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const UNSET = ['unset'];
const NAMES = /^(animation-name|font-family|grid-(template|row|column)|container-name|content|counter|quotes|list-style-type|will-change|view-transition|anchor|position-a|transition-property|text-overflow|hyphenate)/;
const SCRATCH = { fs: 16, rem: 16, vw: 0, vh: 0, pct: 0, dark: false, usedViewport: false };
function valid(name, toks) {
    const def = exports.LONGHANDS.get(name[0] === LOGICAL ? name.slice(1) : name);
    if (!def || !toks.length)
        return false;
    const { types } = def;
    if (types.has('*'))
        return true;
    if (name === 'scrollbar-color' && toks.length !== (toks.some(t => t === 'auto' || exports.WIDE.has(t)) ? 1 : 2))
        return false;
    if (toks.length === 1 && exports.WIDE.has(toks[0]))
        return true;
    return toks.every(t => {
        if (typeof t === 'string')
            return types.has(t) || (types.has('C') && !Number.isNaN((0, value_ts_1.color)(t, 0, SCRATCH)));
        if (typeof t === 'number')
            return types.has('N') || (types.has('L') && t === 0);
        if ((0, value_ts_1.isDim)(t))
            return types.has(t[0] === 'ms' ? 'T' : t[0] === 'deg' ? 'A' : 'L');
        if ((0, value_ts_1.isFn)(t))
            return types.has(t.f + '()') ? !(0, value_ts_1.malformed)(t, SCRATCH) : ((0, value_ts_1.isMath)(t) || t.f === 'env' ? types.has('L') || types.has('N') || types.has('T') || types.has('A') : types.has('C') && !Number.isNaN((0, value_ts_1.color)(t, 0, SCRATCH)));
        return types.has('C');
    });
}
const lower = (toks) => toks.some(t => typeof t === 'string' && t[0] !== '"' && /[A-Z]/.test(t)) ? toks.map(t => typeof t === 'string' && t[0] !== '"' ? t.toLowerCase() : t) : toks;
function expand(prop, toks, set) {
    if (!toks) {
        for (const l of (0, exports.longhands)(prop))
            set(l, UNSET);
        return true;
    }
    if (!toks.length)
        return false;
    if (toks.length === 1 && typeof toks[0] === 'string' && exports.WIDE.has(toks[0].toLowerCase())) {
        const t = lower(toks);
        for (const l of (0, exports.longhands)(prop))
            set(l, t);
        return true;
    }
    const longs = exports.SHORTHANDS[prop];
    if (!longs) {
        if (!NAMES.test(prop))
            toks = lower(toks);
        if (!valid(prop, toks))
            return false;
        set(prop, toks);
        return true;
    }
    const out = [];
    if (!shorthand(prop, longs, toks, (l, t) => { out.push([l, t]); }))
        return false;
    if (!out.every(([l, t]) => valid(l, t)))
        return false;
    for (const [l, t] of out)
        set(l, t);
    return true;
}
const LINE = exports.LONGHANDS.get('border-top-style').types;
const isSize = (t) => typeof t === 'number' || ((0, value_ts_1.isDim)(t) && t[0] !== 'ms') || t === 'thin' || t === 'medium' || t === 'thick' || (0, value_ts_1.isMath)(t) || ((0, value_ts_1.isFn)(t) && t.f === 'env');
const isColor = (t) => !Number.isNaN((0, value_ts_1.color)(t, 0, SCRATCH));
const isTime = (t) => (0, value_ts_1.isDim)(t) && t[0] === 'ms' || (0, value_ts_1.isMath)(t);
const isEasing = (t) => (0, value_ts_1.isFn)(t) ? /^(cubic-bezier|steps|linear)$/.test(t.f) : exports.LONGHANDS.get('transition-timing-function').types.has(t) && t !== ',';
const isImage = (t) => (0, value_ts_1.isFn)(t) && exports.LONGHANDS.get('background-image').types.has(t.f + '()');
const join = (list) => list.flatMap((x, i) => i ? [',', ...x] : x);
function shorthand(prop, longs, toks, set) {
    if (!/^(font|animation|container|grid|list-style|will|transition)/.test(prop))
        toks = lower(toks);
    const only = (allowed) => toks.length <= allowed;
    const initial = (l) => exports.LONGHANDS.get(l).initial;
    const deal = (list, tests, use = set) => {
        const got = new Map();
        for (const t of list) {
            const hit = tests.find(([l, f]) => !got.has(l) && f(t));
            if (!hit)
                return false;
            got.set(hit[0], t);
        }
        for (const [l] of tests)
            use(l, got.has(l) ? [got.get(l)] : initial(l));
        return true;
    };
    const is = (l) => (t) => valid(l, [t]);
    if (prop === 'background' || prop === 'mask')
        return layers(prop, toks, set);
    if (/^(border(-(inline|block)(-(start|end))?|-(top|right|bottom|left))?|outline|column-rule)$/.test(prop)) {
        const got = new Map();
        if (!deal(toks, [['border-top-width', isSize], ['border-top-style', t => LINE.has(t) || t === 'auto' && prop === 'outline'], ['border-top-color', isColor]], (l, t) => got.set(l.slice(11), t)))
            return false;
        for (const l of longs)
            set(l, got.get(/[a-z]+$/.exec(l)[0]));
        return true;
    }
    if (prop === 'border-radius') {
        const [h, v] = (0, value_ts_1.split)(toks, '/');
        if (!h.length || h.length > 4)
            return false;
        longs.forEach((l, i) => { const x = h[i] ?? h[i - 2] ?? h[0]; set(l, v ? [x, v[i] ?? v[i - 2] ?? v[0]] : [x]); });
        return true;
    }
    if (/-radius$/.test(prop)) {
        set(longs[0], toks);
        return true;
    }
    if (prop === 'flex') {
        if (toks.length === 1 && toks[0] === 'none') {
            set(longs[0], [0]);
            set(longs[1], [0]);
            set(longs[2], ['auto']);
            return true;
        }
        const nums = toks.filter(t => typeof t === 'number' || (0, value_ts_1.isMath)(t) && !hasUnit(t)), basis = toks.filter(t => !nums.includes(t));
        if (basis.length > 1 || nums.length > 3)
            return false;
        set(longs[0], [nums[0] ?? 1]);
        set(longs[1], [nums[1] ?? 1]);
        set(longs[2], [basis[0] ?? (nums.length === 3 ? ['px', 0] : ['%', 0])]);
        return true;
    }
    if (prop === 'flex-flow')
        return deal(toks, [[longs[0], is(longs[0])], [longs[1], is(longs[1])]]);
    if (prop === 'text-decoration') {
        const lines = toks.filter(t => typeof t === 'string' && exports.LONGHANDS.get(longs[0]).types.has(t));
        return deal(toks.filter(t => !lines.includes(t)), [[longs[1], is(longs[1])], [longs[2], isColor], [longs[3], is(longs[3])]]) && (set(longs[0], lines.length ? lines : ['none']), true);
    }
    if (prop === 'list-style') {
        const none = toks.filter(t => t === 'none').length, rest = toks.filter(t => t !== 'none');
        const ok = deal(rest, [[longs[1], is(longs[1])], [longs[2], isImage], [longs[0], t => typeof t === 'string' || (0, value_ts_1.isFn)(t)]]);
        if (none && !rest.some(t => typeof t === 'string' && t !== 'inside' && t !== 'outside'))
            set(longs[0], ['none']);
        return ok;
    }
    if (/^place-/.test(prop)) {
        const at = toks.findIndex((t, i) => i > 0 && !/^(baseline|center|start|end|flex-start|flex-end)$/.test(t) === false && !/^(first|last|safe|unsafe)$/.test(toks[i - 1]));
        const cut = at > 0 ? at : toks.length > 1 && !/^(first|last|safe|unsafe)$/.test(toks[0]) ? 1 : toks.length;
        set(longs[0], toks.slice(0, cut));
        set(longs[1], cut < toks.length ? toks.slice(cut) : toks);
        return true;
    }
    if (/^grid-(row|column|area)$/.test(prop)) {
        const v = (0, value_ts_1.split)(toks, '/'), named = (t) => t && t.length === 1 && typeof t[0] === 'string' && t[0] !== 'auto' ? t : ['auto'];
        if (v.length > longs.length)
            return false;
        const get = (i) => v[i] ?? (longs.length === 2 ? named(v[0]) : i === 3 ? named(v[1] ?? v[0]) : named(v[0]));
        longs.forEach((l, i) => set(l, get(i)));
        return true;
    }
    if (prop === 'grid-template' || prop === 'grid') {
        for (const l of longs)
            set(l, initial(l));
        const [rows, cols] = (0, value_ts_1.split)(toks, '/'), flow = [rows, cols].findIndex(x => x?.includes('auto-flow'));
        if (prop === 'grid' && flow >= 0) {
            const auto = [rows, cols][flow].filter(t => t !== 'auto-flow' && t !== 'dense'), dense = [rows, cols][flow].includes('dense');
            set('grid-auto-flow', [flow ? 'column' : 'row', ...(dense ? ['dense'] : [])]);
            if (auto.length)
                set(flow ? 'grid-auto-columns' : 'grid-auto-rows', auto);
            set(flow ? 'grid-template-rows' : 'grid-template-columns', (flow ? rows : cols) ?? ['none']);
            return true;
        }
        const text = rows.filter(t => typeof t === 'string' && t[0] === '"');
        if (text.length) {
            set('grid-template-areas', text);
            const sizes = [];
            rows.forEach((t, i) => { if (text.includes(t)) {
                const n = rows[i + 1];
                if (n === undefined || text.includes(n) || n === '[')
                    sizes.push('auto');
            }
            else
                sizes.push(t); });
            set('grid-template-rows', sizes);
        }
        else
            set('grid-template-rows', rows);
        if (cols)
            set('grid-template-columns', cols);
        return true;
    }
    if (prop === 'font')
        return font(toks, set);
    if (prop === 'font-variant') {
        for (const l of longs)
            set(l, ['normal']);
        const v = lower(toks), pick = (l, re) => { const x = v.filter(t => re.test(t)); if (x.length)
            set(l, x); };
        pick('font-variant-caps', /caps$|unicase/);
        pick('font-variant-numeric', /nums$|fractions$|ordinal|slashed-zero/);
        pick('font-variant-ligatures', /ligatures$|contextual|^none$/);
        return true;
    }
    if (prop === 'transition' || prop === 'animation') {
        const lists = new Map(longs.map(l => [l, []]));
        for (const item of (0, value_ts_1.split)(toks)) {
            const rest = prop === 'transition'
                ? [[longs[1], isTime], [longs[2], isEasing], [longs[3], isTime], [longs[4], t => t === 'normal' || t === 'allow-discrete'], [longs[0], t => typeof t === 'string']]
                : [[longs[1], isTime], [longs[2], isEasing], [longs[3], isTime], [longs[4], is(longs[4])], [longs[5], is(longs[5])], [longs[6], is(longs[6])], [longs[7], is(longs[7])], [longs[0], t => typeof t === 'string']];
            if (!deal(item, rest, (l, t) => lists.get(l).push(t)))
                return false;
        }
        for (const [l, v] of lists)
            set(l, join(v));
        return true;
    }
    if (prop === 'white-space') {
        const w = { normal: 'collapse wrap', nowrap: 'collapse nowrap', pre: 'preserve nowrap', 'pre-wrap': 'preserve wrap', 'pre-line': 'preserve-breaks wrap', 'break-spaces': 'break-spaces wrap' }[toks[0]]?.split(' ');
        if (w && only(1)) {
            set(longs[0], [w[0]]);
            set(longs[1], [w[1]]);
            return true;
        }
        return deal(toks, [[longs[0], is(longs[0])], [longs[1], is(longs[1])]]);
    }
    if (prop === 'text-wrap')
        return deal(toks, [[longs[0], is(longs[0])], [longs[1], is(longs[1])]]);
    if (prop === 'columns')
        return deal(toks.filter(t => t !== 'auto'), [[longs[1], t => typeof t === 'number'], [longs[0], isSize]]);
    if (prop === 'container') {
        const [name, type] = (0, value_ts_1.split)(toks, '/');
        set(longs[0], name);
        set(longs[1], type ? lower(type) : ['normal']);
        return true;
    }
    if (prop === '-webkit-text-stroke')
        return deal(toks, [[longs[0], isSize], [longs[1], isColor]]);
    if (prop === 'border-image') {
        for (const l of longs)
            set(l, initial(l));
        set(longs[0], [toks.find(isImage) ?? 'none']);
        return true;
    }
    if (prop === 'text-emphasis') {
        set(longs[1], [toks.find(isColor) ?? 'currentcolor']);
        set(longs[0], toks.filter(t => !isColor(t)));
        return true;
    }
    if (prop === 'animation-range') {
        set(longs[0], toks);
        set(longs[1], ['normal']);
        return true;
    }
    if (prop === 'all')
        return false;
    if (toks.length > Math.min(4, longs.length))
        return false;
    longs.forEach((l, i) => set(l, [longs.length === 4 ? toks[i] ?? toks[i - 2] ?? toks[0] : toks[i] ?? toks[0]]));
    return true;
}
const hasUnit = (t) => (0, value_ts_1.isDim)(t) || ((0, value_ts_1.isFn)(t) && t.a.some(hasUnit));
function font(toks, set) {
    if (toks.length === 1)
        return false;
    for (const l of exports.SHORTHANDS.font)
        set(l, exports.LONGHANDS.get(l).initial);
    const sizes = exports.LONGHANDS.get('font-size').types;
    const at = toks.findIndex(t => ((0, value_ts_1.isDim)(t) && t[0] !== 'deg') || (0, value_ts_1.isMath)(t) || (typeof t === 'string' && t !== 'normal' && sizes.has(t.toLowerCase())));
    if (at < 0)
        return false;
    for (const t of lower(toks.slice(0, at))) {
        if (t === 'normal')
            continue;
        const l = ['font-style', 'font-weight', 'font-stretch'].find(x => valid(x, [t])) ?? (t === 'small-caps' ? 'font-variant-caps' : '');
        if (!l)
            return false;
        set(l, [t]);
    }
    set('font-size', lower([toks[at]]));
    const slash = toks[at + 1] === '/', family = toks.slice(at + (slash ? 3 : 1));
    if (slash)
        set('line-height', lower([toks[at + 2]]));
    if (!family.length)
        return false;
    set('font-family', family);
    return true;
}
function layers(kind, toks, set) {
    const parts = ['image', 'position', 'size', 'repeat', 'attachment', 'origin', 'clip', 'composite', 'mode'].filter(p => exports.SHORTHANDS[kind].includes(`${kind}-${p}`));
    const lists = Object.fromEntries(parts.map(p => [p, []])), all = (0, value_ts_1.split)(toks);
    let last = 'transparent';
    for (const [i, layer] of all.entries()) {
        const got = {};
        let slash = false;
        for (const t of layer) {
            const put = (p) => (got[p] ??= []).push(t);
            if (t === '/')
                slash = true;
            else if (t === 'none' || isImage(t))
                put('image');
            else if (slash && (isSize(t) || /^(auto|cover|contain)$/.test(t)) && (got.size?.length ?? 0) < 2)
                put('size');
            else if (isSize(t) || /^(left|right|top|bottom|center)$/.test(t))
                put('position');
            else if (/^(repeat|no-repeat|repeat-x|repeat-y|space|round)$/.test(t))
                put('repeat');
            else if (/^(fixed|local|scroll)$/.test(t) && kind === 'background')
                put('attachment');
            else if (/^((border|padding|content|fill|stroke|view)-box|text|no-clip)$/.test(t)) {
                if (got.origin || t === 'text' || t === 'no-clip')
                    (got.clip = [t]);
                else {
                    put('origin');
                    got.clip = [t];
                }
            }
            else if (/^(add|subtract|intersect|exclude)$/.test(t) && kind === 'mask')
                put('composite');
            else if (/^(alpha|luminance|match-source)$/.test(t) && kind === 'mask')
                put('mode');
            else if (kind === 'background' && i === all.length - 1 && last === 'transparent' && isColor(t))
                last = t;
            else
                return false;
        }
        for (const p of parts)
            lists[p].push(got[p] ?? exports.LONGHANDS.get(`${kind}-${p}`).initial);
    }
    for (const p of parts)
        set(`${kind}-${p}`, join(lists[p]));
    if (kind === 'background')
        set('background-color', [last]);
    return true;
}
},
"css/src/next/value.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.malformed = exports.channels = exports.rgba = exports.isMath = exports.plain = exports.hasVar = exports.unescape = exports.isColorTok = exports.isDim = exports.isFn = exports.isUnit = void 0;
exports.dimension = dimension;
exports.tokenize = tokenize;
exports.substitute = substitute;
exports.split = split;
exports.add = add;
exports.scale = scale;
exports.resolve = resolve;
exports.measure = measure;
exports.length = length;
exports.blend = blend;
exports.color = color;
const PX = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 };
const DEG = { deg: 1, rad: 180 / Math.PI, grad: 0.9, turn: 360 };
const RELATIVE = /^(r?em|r?ex|r?ch|r?cap|r?ic|r?lh|[sdl]?v([whib]|min|max)|cq([whib]|min|max)|fr|dppx|dpi|dpcm|x|hz|khz|%)$/;
function dimension(unit, n) {
    unit = unit.toLowerCase();
    return unit in PX ? ['px', n * PX[unit]] : unit in DEG ? ['deg', n * DEG[unit]] : unit === 's' ? ['ms', n * 1000] : [unit, n];
}
const isUnit = (u) => u in PX || u in DEG || u === 'ms' || RELATIVE.test(u);
exports.isUnit = isUnit;
const isFn = (t) => typeof t === 'object' && !Array.isArray(t) && 'f' in t;
exports.isFn = isFn;
const isDim = (t) => Array.isArray(t);
exports.isDim = isDim;
const isColorTok = (t) => typeof t === 'object' && !Array.isArray(t) && 'c' in t;
exports.isColorTok = isColorTok;
const TOKEN = /\s+|\/\*[^]*?(?:\*\/|$)|"((?:[^"\\]|\\[^])*)"?|'((?:[^'\\]|\\[^])*)'?|url\(\s*([^"')\s][^)]*?)\s*\)|#([\w-]+)|([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(%|[a-z]+)?|(--(?:[\w\u0080-\uffff-]|\\[^])*)|(-?(?:[a-z_\u0080-\uffff]|\\[^])(?:[\w\u0080-\uffff-]|\\[^])*)(\()?|[^]/gi;
function tokenize(text) {
    const stack = [[]];
    for (const m of text.matchAll(TOKEN)) {
        const out = stack[stack.length - 1], all = m[0], ch = all[0];
        if (m[1] !== undefined || m[2] !== undefined)
            out.push('"' + (0, exports.unescape)(m[1] ?? m[2]));
        else if (m[3] !== undefined)
            out.push({ f: 'url', a: ['"' + (0, exports.unescape)(m[3])] });
        else if (m[4] !== undefined)
            out.push(/^([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(m[4]) ? { c: hex(m[4]) } : all);
        else if (m[5] !== undefined)
            out.push(m[6] ? dimension(m[6], +m[5]) : +m[5]);
        else if (m[7] !== undefined)
            out.push((0, exports.unescape)(m[7]));
        else if (m[9] || ch === '(') {
            const a = [];
            out.push({ f: (m[8] ?? '').toLowerCase(), a });
            stack.push(a);
        }
        else if (ch === ')') {
            if (stack.length === 1)
                continue;
            stack.pop();
            const parent = stack[stack.length - 1], fn = parent[parent.length - 1];
            if (fn.f === 'var')
                parent[parent.length - 1] = fn.a.length > 1 ? { v: fn.a[0], d: fn.a.slice(2) } : { v: fn.a[0] };
        }
        else if (m[8] !== undefined)
            out.push((0, exports.unescape)(m[8]));
        else if (/[^\s]/.test(ch) && !all.startsWith('/*'))
            out.push(ch);
    }
    return stack[0];
}
const unescape = (s) => s.includes('\\')
    ? s.replace(/\\(?:([\da-f]{1,6})\s?|\n|([^]))/gi, (_, h, c) => h ? String.fromCodePoint(parseInt(h, 16) || 0xfffd) : c ?? '') : s;
exports.unescape = unescape;
const hasVar = (toks) => toks.some(t => typeof t === 'object' && !Array.isArray(t) && ('v' in t || ('f' in t && (0, exports.hasVar)(t.a))));
exports.hasVar = hasVar;
function substitute(toks, get) {
    let out = null;
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        let r;
        if (typeof t === 'object' && !Array.isArray(t)) {
            if ('v' in t)
                r = get(t.v) ?? (t.d ? substitute(t.d, get) : null);
            else if ('f' in t) {
                const a = substitute(t.a, get);
                r = a && (a === t.a ? undefined : [{ f: t.f, a }]);
            }
        }
        if (r === null)
            return null;
        if (r)
            (out ??= toks.slice(0, i)).push(...r);
        else
            out?.push(t);
    }
    return out ?? toks;
}
function split(toks, by = ',') {
    const out = [[]];
    for (const t of toks)
        t === by ? out.push([]) : out[out.length - 1].push(t);
    return out;
}
const BIG = 33554400;
const plain = (v) => typeof v === 'number';
exports.plain = plain;
const nested = (v) => Array.isArray(v) && typeof v[0] === 'string';
function add(a, b) {
    if ((0, exports.plain)(a) && (0, exports.plain)(b))
        return a + b;
    if (nested(a))
        return [a[0], ...a.slice(1).map(x => add(x, b))];
    if (nested(b))
        return add(b, a);
    const [p, q] = (0, exports.plain)(a) ? [a, 0] : a, [r, s] = (0, exports.plain)(b) ? [b, 0] : b;
    return q + s === 0 ? p + r : [p + r, q + s];
}
function scale(a, n) {
    if ((0, exports.plain)(a))
        return a * n;
    if (nested(a))
        return [n < 0 ? a[0] === 'min' ? 'max' : 'min' : a[0], ...a.slice(1).map(x => scale(x, n))];
    return [a[0] * n, a[1] * n];
}
function extreme(which, list) {
    if (list.every(exports.plain))
        return Math[which](...list);
    return [which, ...list.flatMap(x => nested(x) && x[0] === which ? x.slice(1) : [x])];
}
function resolve(v, full) {
    return (0, exports.plain)(v) ? v : nested(v) ? Math[v[0]](...v.slice(1).map(x => resolve(x, full))) : v[0] + v[1] / 100 * full;
}
const bad = (v) => (0, exports.plain)(v) ? Number.isNaN(v) : v.some(x => typeof x !== 'string' && bad(x));
function measure(t, cx) {
    const v = value(t, cx);
    return bad(v) ? null : (0, exports.plain)(v) && Math.abs(v) > BIG ? Math.sign(v) * BIG : v;
}
function length(t, cx) {
    return resolve(value(t, cx), cx.pct);
}
function value(t, cx) {
    if (typeof t === 'number')
        return t;
    if (typeof t === 'string')
        return t === 'infinity' ? Infinity : t === '-infinity' ? -Infinity : t === 'pi' ? Math.PI : t === 'e' ? Math.E : NaN;
    if ((0, exports.isDim)(t))
        return unit(t[0], t[1], cx);
    if (!(0, exports.isFn)(t))
        return NaN;
    const f = t.f.replace(/^-(webkit|moz)-/, '');
    if (f === 'env')
        return t.a.length > 2 && !String(t.a[0]).startsWith('safe-area') ? sum(t.a.slice(2), cx) : 0;
    if (f === 'calc' || f === '')
        return sum(t.a, cx);
    if (!MATH.test(f))
        return NaN;
    const parts = split(t.a);
    let how = 'nearest';
    if (f === 'round' && typeof parts[0][0] === 'string')
        how = parts.shift()[0];
    const args = parts.map(a => a.length === 1 && a[0] === 'none' ? null : sum(a, cx));
    if (f === 'min' || f === 'max')
        return extreme(f, args);
    if (f === 'clamp') {
        const [lo, mid, hi] = args;
        const upper = hi === null ? mid : extreme('min', [mid, hi]);
        return lo === null ? upper : extreme('max', [lo, upper]);
    }
    if (!args.every(x => typeof x === 'number'))
        return NaN;
    const [a, b = 1] = args, rad = Math.PI / 180;
    switch (f) {
        case 'abs': return Math.abs(a);
        case 'sign': return Math.sign(a);
        case 'mod': return a - b * Math.floor(a / b);
        case 'rem': return a % b;
        case 'round': return (how === 'up' ? Math.ceil : how === 'down' ? Math.floor : how === 'to-zero' ? Math.trunc : Math.round)(a / b) * b;
        case 'pow': return a ** b;
        case 'sqrt': return Math.sqrt(a);
        case 'exp': return Math.exp(a);
        case 'log': return args.length > 1 ? Math.log(a) / Math.log(b) : Math.log(a);
        case 'hypot': return Math.hypot(...args);
        case 'sin':
        case 'cos':
        case 'tan': return Math[f](hasAngle(t.a) ? a * rad : a);
        case 'asin':
        case 'acos':
        case 'atan': return Math[f](a) / rad;
        case 'atan2': return Math.atan2(a, b) / rad;
    }
    return NaN;
}
const MATH = /^(min|max|clamp|abs|sign|mod|rem|round|pow|sqrt|exp|log|hypot|a?(sin|cos|tan)|atan2)$/;
const isMath = (t) => (0, exports.isFn)(t) && (t.f === '' || /^(-webkit-|-moz-)?calc$/.test(t.f) || MATH.test(t.f));
exports.isMath = isMath;
const hasAngle = (a) => a.some(t => (0, exports.isDim)(t) ? t[0] === 'deg' : (0, exports.isFn)(t) && (/^(asin|acos|atan2?)$/.test(t.f) || hasAngle(t.a)));
function unit(u, n, cx) {
    switch (u) {
        case 'px':
        case 'deg':
        case 'ms': return n;
        case 'rem': return n * cx.rem;
        case 'em': return n * cx.fs;
        case '%': return n === 0 ? [0, 0] : [0, n];
        case 'ch':
        case 'ex': return n * cx.fs / 2;
        case 'rch':
        case 'rex': return n * cx.rem / 2;
        case 'ic': return n * cx.fs;
        case 'cap': return n * cx.fs * 0.7;
        case 'lh': return n * (cx.lh || cx.fs * 1.2);
        case 'rlh': return n * (cx.rlh || cx.rem * 1.2);
        case 'dppx':
        case 'x': return n;
        case 'dpi': return n / 96;
    }
    const cq = /^cq(w|h|i|b|min|max)$/.exec(u), vp = cq ?? /^[sdl]?v(w|h|i|b|min|max)$/.exec(u);
    if (!vp)
        return NaN;
    if (!cq || cx.cw === undefined)
        cx.usedViewport = true;
    const w = cq && cx.cw !== undefined ? cx.cw : cx.vw, h = cq && cx.ch !== undefined ? cx.ch : cx.vh, k = vp[1];
    return n / 100 * (k === 'min' ? Math.min(w, h) : k === 'max' ? Math.max(w, h) : k === 'w' || k === 'i' ? w : h);
}
function sum(toks, cx) {
    let total = 0, sign = 1, product = NaN, op = '';
    for (const t of toks) {
        if (t === '+' || t === '-') {
            total = add(total, scale(product, sign));
            sign = t === '+' ? 1 : -1;
            op = '';
            product = NaN;
        }
        else if (t === '*' || t === '/')
            op = t;
        else {
            const n = value(t, cx);
            if (op === '*')
                product = (0, exports.plain)(n) ? scale(product, n) : (0, exports.plain)(product) ? scale(n, product) : NaN;
            else if (op === '/')
                product = (0, exports.plain)(n) ? scale(product, 1 / n) : NaN;
            else if (typeof product === 'number' && Number.isNaN(product))
                product = n;
            else {
                total = add(total, scale(product, sign));
                sign = 1;
                product = n;
            }
            op = '';
        }
    }
    return add(total, scale(product, sign));
}
const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));
const rgba = (r, g, b, a) => (byte(r) << 24 | byte(g) << 16 | byte(b) << 8 | byte(a * 255)) >>> 0;
exports.rgba = rgba;
const channels = (c) => [c >>> 24, c >>> 16 & 255, c >>> 8 & 255, (c & 255) / 255];
exports.channels = channels;
function hex(h) {
    if (h.length < 5)
        h = h.replace(/./g, '$&$&');
    return parseInt(h.length === 6 ? h + 'ff' : h, 16);
}
const toLinear = (v) => Math.abs(v) <= 0.04045 ? v / 12.92 : Math.sign(v) * ((Math.abs(v) + 0.055) / 1.055) ** 2.4;
const fromLinear = (v) => Math.abs(v) <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * Math.abs(v) ** (1 / 2.4) - 0.055);
const times = (m, [a, b, c]) => [0, 3, 6].map(i => m[i] * a + m[i + 1] * b + m[i + 2] * c);
const cos = (deg) => Math.cos(deg * Math.PI / 180), sin = (deg) => Math.sin(deg * Math.PI / 180);
const polar = ([l, a, b]) => [l, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360];
const flat = ([l, c, h]) => [l, c * cos(h), c * sin(h)];
const LMS = [0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005];
const UNLMS = [4.0767416621, -3.3077115913, 0.2309699292, -1.2684380046, 2.6097574011, -0.3413193965, -0.0041960863, -0.7034186147, 1.707614701];
const LAB = [0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099, 0.0259040371, 0.7827717662, -0.808675766];
const UNLAB = [1, 0.3963377774, 0.2158037573, 1, -0.1055613458, -0.0638541728, 1, -0.0894841775, -1.291485548];
const D50 = [0.4360657, 0.3851515, 0.1430784, 0.2224932, 0.7168870, 0.0606169, 0.0139239, 0.0970814, 0.7140994];
const UND50 = [3.1341359, -1.6173863, -0.4906619, -0.9787955, 1.9162544, 0.0334427, 0.0719554, -0.2289768, 1.4053860];
const UND65 = [3.2409699, -1.5373832, -0.4986108, -0.9692436, 1.8759675, 0.0415551, 0.0556301, -0.2039770, 1.0569715];
const P3 = [1.2249402, -0.2249402, 0, -0.0420570, 1.0420570, 0, -0.0196376, -0.0786361, 1.0982736];
const WHITE = [0.9642956, 1, 0.8251046];
const SPACES = {
    rgb: { to: c => c.map(v => v * 255), from: c => c.map(v => v / 255), names: 'rgb', full: [255, 255, 255] },
    srgb: { to: c => c, from: c => c, names: 'rgb', full: [1, 1, 1] },
    'srgb-linear': { to: c => c.map(toLinear), from: c => c.map(fromLinear), names: 'rgb', full: [1, 1, 1] },
    'display-p3': { to: c => c, from: c => times(P3, c.map(toLinear)).map(fromLinear), names: 'rgb', full: [1, 1, 1] },
    xyz: { to: c => c, from: c => times(UND65, c).map(fromLinear), names: 'xyz', full: [1, 1, 1] },
    hsl: {
        names: 'hsl', full: [360, 100, 100],
        to: ([r, g, b]) => {
            const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
            const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
            return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l * 100];
        },
        from: ([h, s, l]) => {
            s = Math.max(0, s) / 100;
            l /= 100;
            return [0, 8, 4].map(n => {
                const k = (n + (h % 360 + 360) % 360 / 30) % 12;
                return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
            });
        },
    },
    hwb: {
        names: 'hwb', full: [360, 100, 100],
        to: c => [SPACES.hsl.to(c)[0], Math.min(...c) * 100, 100 - Math.max(...c) * 100],
        from: ([h, w, b]) => {
            w /= 100;
            b /= 100;
            return w + b >= 1 ? [w / (w + b), w / (w + b), w / (w + b)] : SPACES.hsl.from([h, 100, 50]).map(v => v * (1 - w - b) + w);
        },
    },
    oklab: {
        names: 'lab', full: [1, 0.4, 0.4],
        to: c => times(LAB, times(LMS, c.map(toLinear)).map(Math.cbrt)),
        from: c => times(UNLMS, times(UNLAB, c).map(v => v ** 3)).map(fromLinear),
    },
    oklch: { names: 'lch', full: [1, 0.4, 360], to: c => polar(SPACES.oklab.to(c)), from: c => SPACES.oklab.from(flat(c)) },
    lab: {
        names: 'lab', full: [100, 125, 125],
        to: c => {
            const [x, y, z] = times(D50, c.map(toLinear)).map((v, i) => (v /= WHITE[i]) > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
            return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
        },
        from: ([l, a, b]) => {
            const y = (l + 16) / 116;
            return times(UND50, [y + a / 500, y, y - b / 200].map((v, i) => WHITE[i] * (v ** 3 > 216 / 24389 ? v ** 3 : (116 * v - 16) / (24389 / 27)))).map(fromLinear);
        },
    },
    lch: { names: 'lch', full: [100, 150, 360], to: c => polar(SPACES.lab.to(c)), from: c => SPACES.lab.from(flat(c)) },
};
const ALIAS = { rgba: 'rgb', hsla: 'hsl', 'xyz-d65': 'xyz' };
const unpack = (c) => (0, exports.channels)(c).slice(0, 3).map(v => v / 255);
const pack = ([r, g, b], alpha) => Number.isNaN(r + g + b + alpha) ? NaN : (0, exports.rgba)(r * 255, g * 255, b * 255, alpha);
function blend(x, y, p, space = 'srgb', hue = 'shorter', alphaScale = 1) {
    const s = SPACES[ALIAS[space] ?? space] ?? SPACES.oklab, q = 1 - p;
    const xa = (x & 255) / 255, ya = (y & 255) / 255, alpha = xa * p + ya * q;
    if (!alpha)
        return 0;
    const a = s.to(unpack(x)), b = s.to(unpack(y)), h = s.names.indexOf('h');
    const out = a.map((v, i) => (v * xa * p + b[i] * ya * q) / alpha);
    if (h >= 0) {
        const dull = (c) => s.names === 'lch' ? c[1] < 1e-4 * s.full[1] * 10 : c[1] < 0.01;
        let ha = a[h], hb = b[h];
        if (!xa || dull(a))
            ha = hb;
        if (!ya || dull(b))
            hb = ha;
        let d = ((hb - ha) % 360 + 360) % 360;
        if (hue === 'shorter' ? d > 180 : hue === 'longer' ? d < 180 && d > 0 : hue === 'decreasing')
            d -= 360;
        out[h] = ha + d * q;
    }
    return pack(s.from(out), alpha * alphaScale);
}
function kind(t, names = '') {
    if (typeof t === 'number')
        return '#';
    if (typeof t === 'string')
        return /^(-?infinity|pi|e)$/.test(t) || names && (t === 'alpha' || t.length === 1 && names.includes(t)) ? '#' : '';
    if ((0, exports.isDim)(t))
        return UNITS.test(t[0]) ? 'px' : t[0];
    if (!(0, exports.isMath)(t))
        return (0, exports.isFn)(t) && t.f === 'env' ? '#' : '';
    const { f, a } = t, parts = split(a);
    if (f === '' || /calc$/.test(f))
        return parts.length === 1 ? sumKind(a, names) : '';
    if (f === 'round' && /^(nearest|up|down|to-zero)$/.test(String(parts[0][0])))
        parts.shift();
    const kinds = parts.filter(p => !(f === 'clamp' && p.length === 1 && p[0] === 'none')).map(p => sumKind(p, names)), k = kinds[0];
    if (!k || kinds.some(x => x !== k))
        return '';
    if (/^(sin|cos|tan)$/.test(f))
        return k === '#' || k === 'deg' ? '#' : '';
    if (/^(asin|acos|atan|pow|sqrt|log|exp)$/.test(f) && k !== '#')
        return '';
    return /^a(sin|cos|tan2?)$/.test(f) ? 'deg' : f === 'sign' ? '#' : k;
}
const UNITS = /^(?!%$|deg$|ms$|fr$|dppx$|dpi$|x$)/;
function sumKind(toks, names) {
    let all = '', now = '', op = '';
    for (const t of toks) {
        if (t === '+' || t === '-' || t === '*' || t === '/') {
            if (op || !now)
                return '';
            if (t === '+' || t === '-') {
                if (all && all !== now)
                    return '';
                all = now;
                now = '';
            }
            op = t;
            continue;
        }
        const k = kind(t, names);
        if (!k || now && !op)
            return '';
        if (op === '*') {
            if (now !== '#' && k !== '#')
                return '';
            now = now === '#' ? k : now;
        }
        else if (op === '/') {
            if (k !== '#' && k !== now)
                return '';
            now = k === '#' ? now : '#';
        }
        else
            now = k;
        op = '';
    }
    return op || !now || all && all !== now ? '' : now;
}
const HUE = /^(hsl|hwb|lch|oklch)$/, PREDEFINED = /^(srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65)$/;
function wellFormed(name, args, names) {
    const relative = args[0] === 'from', hue = HUE.test(name) ? names.indexOf('h') : -1;
    if (relative)
        args = args.slice(2);
    if (name === 'color') {
        if (!PREDEFINED.test(String(args[0])))
            return false;
        args = args.slice(1);
    }
    const keywords = relative ? names : '';
    if (args.includes(',')) {
        if (relative || name !== 'rgb' && name !== 'hsl')
            return false;
        const parts = split(args);
        if (parts.length < 3 || parts.length > 4 || parts.some(p => p.length !== 1))
            return false;
        const [a, b, c, alpha = '#'] = parts.map(p => kind(p[0]));
        return (alpha === '#' || alpha === '%') && (name === 'rgb' ? (a === '#' || a === '%') && b === a && c === a : (a === '#' || a === 'deg') && b === '%' && c === '%');
    }
    if (args.length !== 3 && !(args.length === 5 && args[3] === '/'))
        return false;
    return args.every((t, i) => {
        if (i === 3 || t === 'none')
            return true;
        const k = kind(t, keywords);
        return k === '#' || k === (i === hue ? 'deg' : '%');
    });
}
const lowered = (toks) => toks.map(t => typeof t === 'string' ? t.toLowerCase() : t);
function mix(args, current, cx) {
    const [how, ...rest] = split(args).map(lowered), hues = /^(hsl|hwb|lch|oklch)$/.test(String(how[1]));
    if (how[0] !== 'in' || !(PREDEFINED.test(String(how[1])) || /^(ok)?lab$/.test(String(how[1])) || hues))
        return NaN;
    if (how.length !== 2 && !(hues && how.length === 4 && /^(shorter|longer|increasing|decreasing)$/.test(String(how[2])) && how[3] === 'hue'))
        return NaN;
    if (!rest.every(p => p.length === 1 || p.length === 2 && p.filter(t => kind(t) === '%' && !((0, exports.isDim)(t) && (t[1] < 0 || t[1] > 100))).length === 1))
        return NaN;
    const parts = rest.map(p => {
        const pct = p.find(t => (0, exports.isDim)(t) && t[0] === '%' || (0, exports.isMath)(t)), c = p.find(t => t !== pct), v = pct === undefined ? null : measure(pct, cx);
        return { c: color(c, current, cx), p: v === null ? undefined : ((0, exports.plain)(v) ? v : v[1]) / 100 };
    });
    if (parts.length !== 2)
        return NaN;
    const [x, y] = parts, p = x.p ?? 1 - (y.p ?? 0.5), q = y.p ?? 1 - p, total = p + q;
    if (!(total > 0) || Number.isNaN(x.c + y.c))
        return NaN;
    return blend(x.c, y.c, p / total, how[1], how[2], Math.min(1, total));
}
function color(t, current, cx) {
    if (typeof t === 'string') {
        t = t.toLowerCase();
        return t === 'currentcolor' ? current : t === 'transparent' ? 0 : named().get(t) ?? SYSTEM[t]?.[cx.dark ? 1 : 0] ?? NaN;
    }
    if (typeof t !== 'object' || Array.isArray(t))
        return NaN;
    if ('c' in t)
        return t.c;
    if (!('f' in t))
        return NaN;
    if (t.f === 'color-mix')
        return mix(t.a, current, cx);
    if (t.f === 'light-dark') {
        const both = split(t.a), found = both.map(c => c.length === 1 ? color(c[0], current, cx) : NaN);
        return both.length === 2 && !found.some(Number.isNaN) ? found[cx.dark ? 1 : 0] : NaN;
    }
    const written = lowered(t.a);
    let args = written.filter(a => a !== ',' && a !== '/'), base = null, space = ALIAS[t.f] ?? t.f, alpha = 1;
    if (args[0] === 'from') {
        const c = color(args[1], current, cx);
        if (Number.isNaN(c))
            return NaN;
        base = unpack(c);
        alpha = (c & 255) / 255;
        args = args.slice(2);
    }
    if (t.f === 'color') {
        const name = args.shift();
        space = ALIAS[name] ?? name;
    }
    const s = Object.hasOwn(SPACES, space) ? SPACES[space] : null;
    if (!s || t.f !== 'color' && PREDEFINED.test(space) || !wellFormed(t.f === 'color' ? 'color' : space, written, s.names))
        return NaN;
    if (base) {
        const own = s.to(base), bind = (list) => list.map(a => typeof a === 'string' ? a === 'alpha' ? alpha : s.names.includes(a) ? own[s.names.indexOf(a)] : a : (0, exports.isFn)(a) ? { f: a.f, a: bind(a.a) } : a);
        args = bind(args);
    }
    else
        alpha = 1;
    const n = (i, full) => args[i] === 'none' ? 0 : length(args[i], { ...cx, pct: full });
    if (args[3] !== undefined)
        alpha = n(3, 1);
    return pack(s.from(s.full.map((full, i) => n(i, full))), Math.max(0, Math.min(1, alpha)));
}
const COLOR = /^(rgba?|hsla?|hwb|(ok)?lab|(ok)?lch|color|color-mix|light-dark)$/, LACKING = /a98-rgb|prophoto-rgb|rec2020|xyz-d50/;
const malformed = (t, cx) => (0, exports.isFn)(t) && (COLOR.test(t.f) ? Number.isNaN(color(t, 0, cx)) && !LACKING.test(JSON.stringify(t)) : t.a.some(x => (0, exports.malformed)(x, cx)));
exports.malformed = malformed;
const SYSTEM = {
    canvas: [0xffffffff, 0x121212ff], canvastext: [0xff, 0xffffffff], linktext: [0x0000eeff, 0x9e9effff], buttonface: [0xefefefff, 0x6b6b6bff], buttontext: [0xff, 0xffffffff],
    buttonborder: [0xff, 0xffffffff], field: [0xffffffff, 0x3b3b3bff], fieldtext: [0xff, 0xffffffff], highlight: [0xb3d7ffff, 0x3f638bff], highlighttext: [0xff, 0xffffffff],
    graytext: [0x808080ff, 0x808080ff], threedface: [0xc0c0c0ff, 0xc0c0c0ff], mark: [0xffff00ff, 0xffff00ff], marktext: [0xff, 0xff], accentcolor: [0x0075ffff, 0x99c8ffff], accentcolortext: [0xffffffff, 0xff],
};
let names = null;
const named = () => names ??= new Map('aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32'.split(' ').map(s => {
    const [name, v] = s.split(':');
    return [name, hex(v)];
}));
},
"css/src/next/style.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.cut = void 0;
exports.toStyle = toStyle;
exports.usedLineHeight = usedLineHeight;
exports.overflow = overflow;
exports.lineWidth = lineWidth;
exports.transforms = transforms;
const value_ts_1 = require("css/src/next/value.ts");
const props_ts_1 = require("css/src/next/props.ts");
const SIDES = ['top', 'right', 'bottom', 'left'];
const at = (f) => SIDES.map(f);
const MARGIN = at(s => 'margin-' + s), PADDING = at(s => 'padding-' + s), BW = at(s => `border-${s}-width`), BS = at(s => `border-${s}-style`), BC = at(s => `border-${s}-color`);
const RADIUS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(c => `border-${c}-radius`);
const EXTENT = { 'min-content': 'min-content', 'max-content': 'max-content', 'fit-content': 'fit-content', stretch: 'stretch', '-webkit-fill-available': 'stretch', '-moz-available': 'stretch',
    '-webkit-fit-content': 'fit-content', '-moz-fit-content': 'fit-content', '-webkit-max-content': 'max-content', '-webkit-min-content': 'min-content' };
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|-apple-system|blinkmacsystemfont)$/i;
const short = (n) => Math.round(n * 1e3) / 1e3;
const tidy = (v) => (0, value_ts_1.plain)(v) ? short(v) : v.map(x => typeof x === 'number' ? short(x) : typeof x === 'string' ? x : tidy(x));
function toStyle(c) {
    const { raw, inh } = c, cx = c.cx, s = {};
    const own = (k) => raw[k]?.[0];
    const len = (t) => { const v = (0, value_ts_1.measure)(t, cx); return v === null ? null : tidy(v); };
    const num = (t, percent = 1) => (0, value_ts_1.length)(t, { ...cx, pct: percent });
    const col = (t, none = 0) => { const v = (0, value_ts_1.color)(t, c.fg, cx); return Number.isNaN(v) ? none : v; };
    const word = (k, normal) => { const t = own(k); return typeof t === 'string' && t !== normal ? t : undefined; };
    const set = (k, v) => { if (v !== undefined && v !== null)
        s[k] = v; };
    if (c.display !== 'inline')
        s.disp = c.display;
    if (c.display === 'none')
        return s;
    s.fg = c.fg;
    s.fs = short(c.fs);
    if (inh['font-family'])
        s.ff = (0, value_ts_1.split)(inh['font-family']).map(f => f.length === 1 && typeof f[0] === 'string' && GENERIC.test(f[0]) ? '~' + f[0].toLowerCase() : f.map(x => String(x).replace(/^"/, '')).join(' '));
    const weight = inh['font-weight']?.[0];
    if (weight !== undefined && weight !== 400)
        s.fw = weight;
    const slant = inh['font-style']?.[0];
    if (slant && slant !== 'normal')
        s.italic = true;
    const width = inh['font-stretch']?.[0];
    if (width) {
        const n = (0, value_ts_1.isDim)(width) ? width[1] : STRETCH[width];
        if (n && n !== 100)
            s.stretch = n;
    }
    const lh = usedLineHeight(c);
    if (lh !== null)
        s.lh = lh;
    const ls = num(inh['letter-spacing']?.[0]), ws = num(inh['word-spacing']?.[0]);
    if (ls)
        s.ls = short(ls);
    if (ws)
        s.wordSpace = short(ws);
    const ta = String(inh['text-align']?.[0] ?? 'start').replace('-webkit-', '');
    const side = ta === 'start' ? c.rtl ? 'right' : 'left' : ta === 'end' ? c.rtl ? 'left' : 'right' : ta;
    if (side !== 'left')
        s.ta = side;
    const wsc = inh['white-space-collapse']?.[0];
    if (wsc && wsc !== 'collapse')
        s.ws = (wsc === 'preserve-spaces' ? 'preserve' : wsc);
    if (inh['text-wrap-mode']?.[0] === 'nowrap')
        s.nowrap = true;
    if (inh['text-wrap-style']?.[0] === 'balance')
        s.balance = true;
    if (inh['-webkit-font-smoothing']?.[0] === 'antialiased')
        s.thin = true;
    if (c.selBg !== null)
        s.selBg = c.selBg;
    if (c.selFg !== null)
        s.selFg = c.selFg;
    const wb = inh['word-break']?.[0], ow = inh['overflow-wrap']?.[0];
    if (wb === 'break-all' || wb === 'keep-all')
        s.wb = wb;
    if (ow === 'break-word' || ow === 'anywhere')
        s.ow = ow;
    if (wb === 'break-word')
        s.ow = 'anywhere';
    const indent = len(inh['text-indent']?.[0]);
    if (indent)
        s.indent = indent;
    const tab = inh['tab-size']?.[0];
    if (tab !== undefined && tab !== 8)
        s.tab = num(tab);
    if (c.rtl)
        s.rtl = true;
    if (inh.visibility && inh.visibility[0] !== 'visible')
        s.hidden = true;
    const cursor = inh.cursor?.[inh.cursor.length - 1];
    if (typeof cursor === 'string' && cursor !== 'auto')
        s.cursor = cursor;
    if (inh['pointer-events']?.[0] === 'none')
        s.inert = true;
    if (c.decos.length)
        s.deco = c.decos.map(d => ({
            line: d.line.split(' ').map(x => ({ underline: 'under', overline: 'over', 'line-through': 'through' }[x])).filter(Boolean), color: d.color,
            ...(d.style !== 'solid' ? { style: d.style } : {}),
            ...(typeof d.thick !== 'string' ? { thick: short((0, value_ts_1.length)(d.thick, { ...cx, fs: d.fs, pct: d.fs })) } : {}), ...(typeof d.offset !== 'string' ? { offset: short((0, value_ts_1.length)(d.offset, { ...cx, pct: d.fs })) } : {}),
        }));
    const feat = {};
    for (const w of [...(inh['font-variant-numeric'] ?? []), ...(inh['font-variant-ligatures'] ?? []), ...(inh['font-variant-caps'] ?? []), ...(inh['font-variant-position'] ?? [])])
        for (const [k, v] of FEATURES[w] ?? [])
            feat[k] = v;
    if (inh['font-kerning']?.[0] === 'none')
        feat.kern = 0;
    tags(inh['font-feature-settings'], feat, 1);
    if (some(feat))
        s.feat = feat;
    const axes = tags(inh['font-variation-settings'], {}, 0);
    if (some(axes))
        s.axes = axes;
    const ts = shadows(inh['text-shadow'], col, num);
    if (ts)
        s.textShadow = ts;
    const caret = inh['caret-color']?.[0], accent = own('accent-color');
    if (caret && caret !== 'auto')
        s.caret = col(caret);
    if (accent && accent !== 'auto')
        s.accent = col(accent);
    const fill = inh['-webkit-text-fill-color']?.[0];
    if (fill && fill !== 'currentcolor')
        s.fg = col(fill, c.fg);
    if (c.display === 'table' || c.display === 'inline-table') {
        const sp = inh['border-spacing'];
        if (sp) {
            const x = num(sp[0]), y = sp[1] === undefined ? x : num(sp[1]);
            if (x || y)
                s.borderSpacing = [short(x), short(y)];
        }
        if (inh['border-collapse']?.[0] === 'collapse')
            s.borderCollapse = 'collapse';
        if (own('table-layout') === 'fixed')
            s.tableLayout = 'fixed';
    }
    if (c.display === 'table-caption' && inh['caption-side']?.[0] === 'bottom')
        s.captionSide = 'bottom';
    if (c.display === 'table-cell' && inh['empty-cells']?.[0] === 'hide')
        s.emptyCells = 'hide';
    const pos = word('position', 'static')?.replace('-webkit-', '');
    set('pos', pos);
    const quad = (names) => names.map(n => raw[n] ? len(own(n)) : null);
    if (pos) {
        const v = quad(SIDES);
        if (v.some(x => x !== null))
            s.inset = v;
    }
    const extent = (k) => {
        const t = own(k);
        if (t === undefined || t === 'auto' || t === 'none')
            return undefined;
        if (typeof t === 'string')
            return EXTENT[t];
        if ((0, value_ts_1.isFn)(t) && t.f === 'fit-content')
            return 'fit-content';
        return len(t) ?? undefined;
    };
    set('w', extent('width'));
    set('h', extent('height'));
    const minW = extent('min-width'), minH = extent('min-height');
    if (minW !== undefined)
        s.minW = minW;
    if (minH !== undefined)
        s.minH = minH;
    set('maxW', extent('max-width'));
    set('maxH', extent('max-height'));
    if (own('box-sizing') === 'border-box')
        s.bb = true;
    if (raw['aspect-ratio']) {
        const n = raw['aspect-ratio'].filter(t => typeof t !== 'string').map(t => num(t));
        if (n[0] > 0) {
            s.ratio = short(n[0] / (n[1] ?? 1) * 1e3) / 1e3;
            if (raw['aspect-ratio'].includes('auto'))
                s.autoRatio = true;
        }
    }
    const margin = MARGIN.map(n => own(n) === 'auto' ? null : len(own(n)) ?? 0);
    if (margin.some(x => x !== 0))
        s.margin = margin;
    const pad = PADDING.map(n => len(own(n)) ?? 0);
    if (pad.some(x => x !== 0))
        s.pad = pad;
    const float = word('float', 'none'), clear = word('clear', 'none');
    if (float)
        s.float = float.replace('inline-start', c.rtl ? 'right' : 'left').replace('inline-end', c.rtl ? 'left' : 'right');
    if (clear)
        s.clear = clear.replace('inline-start', c.rtl ? 'right' : 'left').replace('inline-end', c.rtl ? 'left' : 'right');
    const [ox, oy] = overflow(raw);
    if (ox !== 'visible')
        s.ox = ox;
    if (oy !== 'visible')
        s.oy = oy;
    const scrolls = /auto|scroll/.test(ox + oy), page = c.root || c.tag === 'html';
    if (c.dark && (page || c.tag === 'body' || scrolls))
        s.dark = true;
    if (page || scrolls) {
        if (own('scrollbar-width') === 'thin')
            s.scrollbarWidth = 'thin';
        const bar = inh['scrollbar-color'];
        if (bar && bar[0] !== 'auto')
            s.scrollbarColor = [col(bar[0]), col(bar[1])];
    }
    if (raw['z-index'] && own('z-index') !== 'auto')
        s.z = num(own('z-index'));
    if (own('isolation') === 'isolate' || /paint|layout|strict|content/.test(String(raw.contain ?? '')) || c.container?.vars === c.vars && raw['container-type'] && own('container-type') !== 'normal')
        s.isolate = true;
    const order = num(own('order'));
    if (order)
        s.order = order;
    if (raw['-webkit-line-clamp'] && own('-webkit-line-clamp') !== 'none')
        s.clamp = num(own('-webkit-line-clamp'));
    set('dir', word('flex-direction', 'row'));
    set('wrap', word('flex-wrap', 'nowrap'));
    const grow = num(own('flex-grow')), shrink = num(own('flex-shrink'));
    if (grow)
        s.grow = grow;
    if (raw['flex-shrink'] && shrink !== 1)
        s.shrink = shrink;
    if (own('flex-basis') === 'content')
        s.basis = 'content';
    else {
        const b = extent('flex-basis');
        if (b !== undefined)
            s.basis = b;
    }
    for (const [k, n] of ALIGNMENT)
        if (raw[n]) {
            const v = raw[n].filter(t => t !== 'safe' && t !== 'unsafe' && t !== 'first' && t !== 'legacy').join(' ').replace('self-', '') || 'normal';
            if (v !== 'normal' && v !== 'auto')
                s[k] = v;
        }
    const gap = [len(own('row-gap')) ?? 0, len(own('column-gap')) ?? 0];
    if (gap[0] !== 0 || gap[1] !== 0)
        s.gap = gap;
    for (const [k, n] of TRACKS)
        if (raw[n] && own(n) !== 'none' && own(n) !== 'auto')
            s[k] = tracks(raw[n], t => len(t));
    const flow = raw['grid-auto-flow'];
    if (flow) {
        const v = (flow.includes('column') ? 'column' : 'row') + (flow.includes('dense') ? ' dense' : '');
        if (v !== 'row')
            s.flow = v;
    }
    if (raw['grid-template-areas'] && own('grid-template-areas') !== 'none')
        s.areas = raw['grid-template-areas'].map(r => String(r).slice(1).trim().split(/\s+/).map(a => /^\.+$/.test(a) ? null : a));
    const line = (n) => {
        const t = raw[n];
        if (!t || t[0] === 'auto')
            return null;
        const words = t.map(x => typeof x === 'object' ? num(x) : x);
        if (words.includes('span'))
            return { span: words.find(x => typeof x === 'number') ?? 1 };
        return words.length > 1 ? words.join(' ') : words[0];
    };
    const gc = [line('grid-column-start'), line('grid-column-end')], gr = [line('grid-row-start'), line('grid-row-end')];
    if (gc.some(x => x !== null))
        s.gridCol = gc;
    if (gr.some(x => x !== null))
        s.gridRow = gr;
    const va = own('vertical-align');
    if (va !== undefined && va !== 'baseline') {
        if (typeof va === 'string')
            s.va = va;
        else {
            const v = (0, value_ts_1.measure)(va, cx);
            if (v !== null)
                s.va = short((0, value_ts_1.length)(va, { ...cx, pct: c.lh || c.fs * 1.2 }));
        }
    }
    if (own('text-overflow') === 'ellipsis' || own('text-overflow') === '"\u2026')
        s.ellipsis = true;
    const bg = col(own('background-color'));
    if (bg & 255)
        s.bg = bg;
    const ly = layersOf('background', raw, cx, col);
    if (ly)
        s.layers = ly;
    const bc = raw['background-clip'];
    if (bc) {
        const v = CLIP[bc[bc.length - 1]];
        if (v)
            s.bgClip = v;
    }
    const widths = SIDES.map((_, i) => { const st = own(BS[i]); return !st || st === 'none' || st === 'hidden' ? 0 : lineWidth(own(BW[i]), num); });
    if (widths.some(Boolean)) {
        s.bw = widths;
        const colors = BC.map(n => col(own(n) ?? 'currentcolor', c.fg));
        if (!colors.every(x => x === c.fg))
            s.bc = colors;
        const styles = BS.map((n, i) => widths[i] ? own(n) : 'solid');
        if (!styles.every(x => x === 'solid'))
            s.bs = styles;
    }
    if (/table/.test(c.display) && BS.some(n => own(n) === 'hidden'))
        s.bs = BS.map((n, i) => own(n) === 'hidden' ? 'hidden' : widths[i] ? own(n) : 'solid');
    const rad = RADIUS.map(n => radius(raw[n], len));
    if (rad.some(x => x !== 0))
        s.rad = rad;
    const os = own('outline-style');
    if (os && os !== 'none') {
        const w = lineWidth(own('outline-width'), num), oc = own('outline-color');
        if (w)
            s.outline = { w, color: oc === 'auto' || oc === undefined && os === 'auto' ? 0x0075ffff : col(oc ?? 'currentcolor', c.fg), style: os === 'auto' ? 'solid' : os, ...(num(own('outline-offset')) ? { offset: num(own('outline-offset')) } : {}) };
    }
    const sh = shadows(raw['box-shadow'], col, num);
    if (sh)
        s.shadow = sh;
    if (raw.opacity) {
        const o = Math.max(0, Math.min(1, num(own('opacity'))));
        if (o < 1)
            s.opacity = o;
    }
    set('blend', word('mix-blend-mode', 'normal'));
    const f = filters(raw.filter, col, num), b = filters(raw['backdrop-filter'], col, num);
    if (f)
        s.filter = f;
    if (b)
        s.backdrop = b;
    const cp = clipShape(raw['clip-path'], len);
    if (cp)
        s.clip = cp;
    else if (raw.clip && (0, value_ts_1.isFn)(own('clip')) && pos && /absolute|fixed/.test(pos)) {
        const r = own('clip').a.filter(t => t !== ',').map(t => num(t));
        if (r.length === 4 && r.every(x => !Number.isNaN(x)))
            s.clip = { polygon: [[r[3], r[0]], [r[1], r[0]], [r[1], r[2]], [r[3], r[2]]] };
    }
    const mask = layersOf('mask', raw, cx, col);
    if (mask)
        s.mask = mask;
    set('fit', word('object-fit', 'fill'));
    if (raw['object-position'])
        s.fitPos = place(raw['object-position'], len);
    const tf = transforms(raw, len, num);
    if (tf.length)
        s.tf = tf;
    if (raw['transform-origin']) {
        const o = raw['transform-origin'], p = place(o.slice(0, 2), len), z = o[2] === undefined ? 0 : num(o[2]);
        if (JSON.stringify([p, z]) !== '[[[0,50],[0,50]],0]')
            s.org = [...p, z];
    }
    if (raw.perspective && own('perspective') !== 'none')
        s.persp = num(own('perspective'));
    if (raw['perspective-origin'])
        s.perspOrg = place(raw['perspective-origin'], len);
    if (own('transform-style') === 'preserve-3d')
        s.preserve3d = true;
    if (own('backface-visibility') === 'hidden')
        s.hideBack = true;
    const select = own('user-select');
    if (select === 'none')
        s.noSelect = true;
    if (raw['scroll-snap-type'] && own('scroll-snap-type') !== 'none')
        s.snap = raw['scroll-snap-type'].join(' ');
    if (raw['scroll-snap-align'] && own('scroll-snap-align') !== 'none') {
        const a = raw['scroll-snap-align'];
        s.snapAlign = [a[0], a[1] ?? a[0]];
    }
    const bar = c.pseudo?.['-webkit-scrollbar'];
    if (own('scrollbar-width') === 'none' || bar && (bar.display === 'none' || (0, value_ts_1.length)(bar.raw.width?.[0], cx) === 0))
        s.noBar = true;
    return s;
}
const f = Math.fround;
const nearest = (n) => Math.sign(n) * Math.floor(f(Math.abs(n)) * 64 + 0.5) / 64;
const cut = (n) => Math.trunc(f(n) * 64) / 64;
exports.cut = cut;
function usedLineHeight(c) {
    const v = c.inh['line-height']?.[0];
    if (v === undefined || v === 'normal')
        return null;
    return typeof v === 'number' ? (0, exports.cut)(f(f(nearest(c.fs) * f(v * 100)) / 100)) : nearest(c.lh);
}
const some = (o) => { for (const _ in o)
    return true; return false; };
const STRETCH = { 'ultra-condensed': 50, 'extra-condensed': 62.5, condensed: 75, 'semi-condensed': 87.5, 'semi-expanded': 112.5, expanded: 125, 'extra-expanded': 150, 'ultra-expanded': 200 };
const FEATURES = {
    'lining-nums': [['lnum', 1]], 'oldstyle-nums': [['onum', 1]], 'proportional-nums': [['pnum', 1]], 'tabular-nums': [['tnum', 1]], 'diagonal-fractions': [['frac', 1]], 'stacked-fractions': [['afrc', 1]],
    ordinal: [['ordn', 1]], 'slashed-zero': [['zero', 1]], 'small-caps': [['smcp', 1]], 'all-small-caps': [['smcp', 1], ['c2sc', 1]], sub: [['subs', 1]], super: [['sups', 1]],
    'common-ligatures': [['liga', 1], ['clig', 1]], 'no-common-ligatures': [['liga', 0], ['clig', 0]], 'discretionary-ligatures': [['dlig', 1]], 'no-contextual': [['calt', 0]], none: [['liga', 0], ['clig', 0], ['calt', 0]],
};
const ALIGNMENT = [['ai', 'align-items'], ['as', 'align-self'], ['ac', 'align-content'], ['ji', 'justify-items'], ['js', 'justify-self'], ['jc', 'justify-content']];
const TRACKS = [['cols', 'grid-template-columns'], ['rows', 'grid-template-rows'], ['autoCols', 'grid-auto-columns'], ['autoRows', 'grid-auto-rows']];
const CLIP = { 'padding-box': 'padding', 'content-box': 'content', text: 'text' };
function tags(toks, out, on) {
    if (toks && toks[0] !== 'normal')
        for (const [name, v] of (0, value_ts_1.split)(toks))
            out[String(name).replace(/^"/, '')] = v === 'off' ? 0 : typeof v === 'number' ? v : on;
    return out;
}
function overflow(raw) {
    let x = String(raw['overflow-x']?.[0] ?? 'visible').replace('overlay', 'auto'), y = String(raw['overflow-y']?.[0] ?? 'visible').replace('overlay', 'auto');
    const loose = (v) => v === 'visible' || v === 'clip', fix = (v) => v === 'visible' ? 'auto' : 'hidden';
    if (loose(x) && !loose(y))
        x = fix(x);
    else if (loose(y) && !loose(x))
        y = fix(y);
    return [x, y];
}
function lineWidth(t, num) {
    const v = t === undefined || t === 'medium' ? 3 : t === 'thin' ? 1 : t === 'thick' ? 5 : num(t);
    return v > 0 ? v < 1 ? v < 0.5 ? 0.5 : Math.floor(v * 2) / 2 : Math.floor(v * 2) / 2 : 0;
}
function radius(toks, len) {
    if (!toks)
        return 0;
    const x = len(toks[0]) ?? 0, y = toks.length > 1 ? len(toks[1]) ?? 0 : x;
    return JSON.stringify(x) === JSON.stringify(y) ? x : { x, y };
}
function shadows(toks, col, num) {
    if (!toks || toks[0] === 'none')
        return;
    const out = [];
    for (const layer of (0, value_ts_1.split)(toks)) {
        const n = [];
        let c = 'currentcolor', inset = false;
        for (const t of layer) {
            const v = num(t);
            if (t === 'inset')
                inset = true;
            else if (!Number.isNaN(v))
                n.push(short(v));
            else
                c = t;
        }
        const [x = 0, y = 0, blur = 0, spread = 0] = n, rgb = col(c);
        if (!(rgb & 255) || !(x || y || blur || spread))
            continue;
        out.push({ x, y, ...(blur ? { blur } : {}), ...(spread ? { spread } : {}), color: rgb, ...(inset ? { inset } : {}) });
    }
    return out.length ? out : undefined;
}
function filters(toks, col, num) {
    if (!toks || toks[0] === 'none')
        return;
    const out = [];
    for (const t of toks)
        if ((0, value_ts_1.isFn)(t) && t.f !== 'url') {
            if (t.f === 'drop-shadow') {
                const s = shadows(t.a, col, num);
                if (s)
                    out.push(['drop-shadow', s[0]]);
            }
            else
                out.push([t.f, t.a.length ? num(t.a[0], 1) : t.f === 'blur' || t.f === 'hue-rotate' ? 0 : 1]);
        }
    return out.length ? out : undefined;
}
const PLACE = { left: 0, top: 0, center: 50, right: 100, bottom: 100 };
function place(toks, len) {
    let x = null, y = null;
    if (toks.length > 2) {
        for (let i = 0; i < toks.length; i++) {
            const k = toks[i], n = toks[i + 1], off = n !== undefined && !(typeof n === 'string') ? (i++, len(n)) : 0;
            const far = k === 'right' || k === 'bottom', v = !far ? k === 'center' ? [0, 50] : off ?? 0 : (0, value_ts_1.plain)(off ?? 0) ? [-off, 100] : [-off[0], 100 - off[1]];
            if (k === 'left' || k === 'right' || k === 'center' && x === null)
                x = v;
            else
                y = v;
        }
        return [x ?? [0, 50], y ?? [0, 50]];
    }
    const [a, b = 'center'] = toks, swap = a === 'top' || a === 'bottom' || b === 'left' || b === 'right';
    const v = (t) => typeof t === 'string' ? t === 'center' || PLACE[t] ? [0, PLACE[t]] : 0 : len(t) ?? 0;
    const zero = (l) => !(0, value_ts_1.plain)(l) && l[0] === 0 && l[1] === 0 ? 0 : l;
    return swap ? [zero(v(b)), zero(v(a))] : [zero(v(a)), zero(v(b))];
}
function layersOf(kind, raw, cx, col) {
    const images = raw[kind + '-image'];
    if (!images || images[0] === 'none' && images.length === 1)
        return;
    const lists = {};
    for (const p of ['position', 'size', 'repeat', 'origin', 'clip', 'attachment', 'blend-mode'])
        lists[p] = (0, value_ts_1.split)(raw[`${kind}-${p}`] ?? props_ts_1.LONGHANDS.get(`${kind}-${p}`)?.initial ?? ['auto']);
    const len = (t) => { const v = (0, value_ts_1.measure)(t, cx); return v === null ? null : tidy(v); };
    const out = [];
    (0, value_ts_1.split)(images).forEach((toks, i) => {
        const img = image(toks[0], cx, col);
        if (!img)
            return;
        const get = (p) => lists[p][i % lists[p].length], layer = { img };
        const size = get('size');
        if (size[0] === 'cover' || size[0] === 'contain')
            layer.size = size[0];
        else if (size[0] !== 'auto' || size[1] !== undefined && size[1] !== 'auto')
            layer.size = [size[0] === 'auto' ? 'auto' : len(size[0]) ?? 'auto', size[1] === undefined || size[1] === 'auto' ? 'auto' : len(size[1]) ?? 'auto'];
        const pos = place(get('position'), len);
        if (pos[0] !== 0 || pos[1] !== 0)
            layer.pos = pos;
        const [r, r2] = get('repeat');
        const pair = r === 'repeat-x' ? ['repeat', 'no-repeat'] : r === 'repeat-y' ? ['no-repeat', 'repeat'] : [r, r2 ?? r];
        if (pair[0] !== 'repeat' || pair[1] !== 'repeat')
            layer.repeat = pair;
        const origin = get('origin')[0], clip = CLIP[get('clip')[0]];
        if (origin === 'border-box' && kind === 'background')
            layer.origin = 'border';
        else if (origin === 'content-box')
            layer.origin = 'content';
        if (clip)
            layer.clip = clip;
        if (get('attachment')[0] === 'fixed')
            layer.fixed = true;
        const blend = get('blend-mode')[0];
        if (kind === 'background' && blend !== 'normal' && blend !== 'auto')
            layer.blend = blend;
        out.push(layer);
    });
    return out.length ? out : undefined;
}
function image(t, cx, col) {
    if (!(0, value_ts_1.isFn)(t))
        return null;
    if (t.f === 'url')
        return { url: String(t.a[0]).replace(/^"/, '') };
    if (/image-set$/.test(t.f)) {
        const all = (0, value_ts_1.split)(t.a), pick = all.reduce((a, b) => ((0, value_ts_1.length)(b[1], cx) || 1) > ((0, value_ts_1.length)(a[1], cx) || 1) ? b : a);
        return typeof pick[0] === 'string' ? { url: pick[0].replace(/^"/, '') } : image(pick[0], cx, col);
    }
    const kind = /(linear|radial|conic)-gradient$/.exec(t.f)?.[1];
    if (!kind)
        return null;
    const len = (x) => { const v = (0, value_ts_1.measure)(x, cx); return v === null ? null : tidy(v); };
    const args = (0, value_ts_1.split)(t.a), head = args[0], repeat = t.f.includes('repeating') ? { repeat: true } : {};
    const isStop = !Number.isNaN((0, value_ts_1.color)(head[0], 0xff, cx)) || head.length === 1 && head[0] !== 'in' && !(0, value_ts_1.isDim)(head[0]) && !(0, value_ts_1.isMath)(head[0]) && typeof head[0] !== 'string';
    const how = isStop ? [] : head.slice(), inAt = how.indexOf('in'), space = inAt >= 0 ? { space: how.splice(inAt, 2 + (how[inAt + 3] === 'hue' ? 2 : 0)).slice(1).join(' ') } : {};
    const stops = [];
    for (const st of isStop ? args : args.slice(1)) {
        if (!st.length)
            continue;
        const c = (0, value_ts_1.color)(st[0], 0xff, cx), isCol = !Number.isNaN(c);
        const pos = (isCol ? st.slice(1) : st).map(len);
        if (!isCol) {
            if (pos[0] !== null)
                stops.push([null, pos[0]]);
        }
        else if (!pos.length)
            stops.push([col(st[0])]);
        else
            for (const p of pos)
                stops.push(p === null ? [col(st[0])] : [col(st[0]), p]);
    }
    if (stops.length < 2)
        return stops.length ? { linear: 180, stops: [stops[0], stops[0]] } : null;
    const atI = how.indexOf('at'), where = atI >= 0 ? place(how.splice(atI).slice(1), len) : [[0, 50], [0, 50]];
    if (kind === 'linear') {
        let angle = 180;
        if (how[0] === 'to' || t.f.startsWith('-webkit')) {
            const w = how.filter(x => x !== 'to');
            if (w.length === 2)
                angle = 'to ' + (/left|right/.test(w[0]) ? [w[1], w[0]] : w).join(' ');
            else if (typeof w[0] === 'string') {
                angle = { top: 0, right: 90, bottom: 180, left: 270 }[w[0]] ?? 180;
                if (t.f.startsWith('-webkit'))
                    angle = (angle + 180) % 360;
            }
        }
        else if (how.length)
            angle = short((0, value_ts_1.length)(how[0], cx));
        return { linear: angle, stops, ...repeat, ...space };
    }
    if (kind === 'conic')
        return { conic: how[0] === 'from' ? short((0, value_ts_1.length)(how[1], cx)) : 0, at: where, stops, ...repeat, ...space };
    const sizes = how.filter(x => typeof x !== 'string').map(x => len(x) ?? 0), word = how.find(x => typeof x === 'string' && /^(closest|farthest)-/.test(x));
    const circle = how.includes('circle') || sizes.length === 1;
    return { radial: circle ? 'circle' : 'ellipse', size: sizes.length ? [sizes[0], sizes[1] ?? sizes[0]] : word ?? 'farthest-corner', at: where, stops, ...repeat, ...space };
}
function tracks(toks, len) {
    const out = [];
    let names = null;
    for (const t of toks) {
        if (t === '[')
            names = [];
        else if (t === ']') {
            if (names)
                out.push({ names });
            names = null;
        }
        else if (names)
            names.push(String(t));
        else if ((0, value_ts_1.isFn)(t) && t.f === 'repeat') {
            const [count, ...rest] = (0, value_ts_1.split)(t.a), body = tracks(rest.flatMap((x, i) => i ? [',', ...x] : x), len), n = count[0];
            if (n === 'auto-fill' || n === 'auto-fit')
                out.push({ repeat: n, tracks: body });
            else {
                const k = (0, value_ts_1.measure)(n, SCRATCH);
                for (let i = 0; i < (typeof k === 'number' ? Math.min(k, 1000) : 1); i++)
                    out.push(...body);
            }
        }
        else {
            const x = track(t, len);
            if (x !== null)
                out.push(x);
        }
    }
    return out;
}
const SCRATCH = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false };
function track(t, len) {
    if (t === 'auto' || t === 'min-content' || t === 'max-content')
        return t;
    if ((0, value_ts_1.isDim)(t) && t[0] === 'fr')
        return { fr: t[1] };
    if ((0, value_ts_1.isFn)(t) && t.f === 'minmax') {
        const [a, b] = (0, value_ts_1.split)(t.a);
        return { min: track(a[0], len) ?? 'auto', max: track(b[0], len) ?? 'auto' };
    }
    if ((0, value_ts_1.isFn)(t) && t.f === 'fit-content')
        return { fit: len(t.a[0]) ?? 0 };
    return len(t);
}
function transforms(raw, len, num) {
    const out = [];
    const t = raw.translate;
    if (t && t[0] !== 'none') {
        const v = [len(t[0]) ?? 0, t[1] === undefined ? 0 : len(t[1]) ?? 0, t[2] === undefined ? 0 : num(t[2])];
        if (v.some(x => x !== 0 && JSON.stringify(x) !== '[0,0]'))
            out.push(['translate', ...v]);
    }
    const r = raw.rotate;
    if (r && r[0] !== 'none') {
        const angle = r.find(value_ts_1.isDim), axis = r.filter(x => typeof x === 'number'), w = r.find(x => typeof x === 'string'), a = angle ? angle[1] : r.length === 1 ? num(r[0]) : 0;
        const v = w === 'x' ? [1, 0, 0] : w === 'y' ? [0, 1, 0] : axis.length === 3 ? axis : [0, 0, 1];
        if (a)
            out.push(['rotate', a, v[0], v[1], v[2]]);
    }
    const sc = raw.scale;
    if (sc && sc[0] !== 'none') {
        const x = num(sc[0]), y = sc[1] === undefined ? x : num(sc[1]), z = sc[2] === undefined ? 1 : num(sc[2]);
        if (x !== 1 || y !== 1 || z !== 1)
            out.push(['scale', x, y, z]);
    }
    for (const f of raw.transform ?? [])
        if ((0, value_ts_1.isFn)(f)) {
            const a = (0, value_ts_1.split)(f.a).map(x => x[0]), n = a.map(x => num(x)), l = (i) => a[i] === undefined ? 0 : len(a[i]) ?? 0;
            switch (f.f) {
                case 'translate':
                    out.push(['translate', l(0), l(1), 0]);
                    break;
                case 'translatex':
                    out.push(['translate', l(0), 0, 0]);
                    break;
                case 'translatey':
                    out.push(['translate', 0, l(0), 0]);
                    break;
                case 'translatez':
                    out.push(['translate', 0, 0, n[0]]);
                    break;
                case 'translate3d':
                    out.push(['translate', l(0), l(1), n[2]]);
                    break;
                case 'rotate':
                case 'rotatez':
                    out.push(['rotate', n[0], 0, 0, 1]);
                    break;
                case 'rotatex':
                    out.push(['rotate', n[0], 1, 0, 0]);
                    break;
                case 'rotatey':
                    out.push(['rotate', n[0], 0, 1, 0]);
                    break;
                case 'rotate3d':
                    out.push(['rotate', n[3], n[0], n[1], n[2]]);
                    break;
                case 'scale':
                    out.push(['scale', n[0], n[1] ?? n[0], 1]);
                    break;
                case 'scalex':
                    out.push(['scale', n[0], 1, 1]);
                    break;
                case 'scaley':
                    out.push(['scale', 1, n[0], 1]);
                    break;
                case 'scalez':
                    out.push(['scale', 1, 1, n[0]]);
                    break;
                case 'scale3d':
                    out.push(['scale', n[0], n[1], n[2]]);
                    break;
                case 'skew':
                    out.push(['skew', n[0], n[1] ?? 0]);
                    break;
                case 'skewx':
                    out.push(['skew', n[0], 0]);
                    break;
                case 'skewy':
                    out.push(['skew', 0, n[0]]);
                    break;
                case 'matrix':
                case 'matrix3d':
                    out.push(['matrix', ...n]);
                    break;
                case 'perspective': if (a[0] !== 'none')
                    out.push(['perspective', n[0]]);
            }
        }
    return out;
}
function clipShape(toks, len) {
    const t = toks?.find(value_ts_1.isFn);
    if (!t)
        return;
    const v = (x) => x === undefined ? 0 : len(x) ?? 0;
    if (t.f === 'inset' || t.f === 'rect' || t.f === 'xywh') {
        const i = t.a.indexOf('round'), a = (i < 0 ? t.a : t.a.slice(0, i)).map(v), r = i < 0 ? [] : (0, value_ts_1.split)(t.a.slice(i + 1), '/');
        const four = (x) => [x[0], x[1] ?? x[0], x[2] ?? x[0], x[3] ?? x[1] ?? x[0]];
        const sides = t.f === 'inset' ? four(a) : t.f === 'xywh' ? [a[1], from100(sum(a[0], a[2])), from100(sum(a[1], a[3])), a[0]] : [a[0], from100(a[1]), from100(a[2]), a[3]];
        if (!r.length)
            return { inset: sides };
        const h = four(r[0].map(v)), w = r[1] ? four(r[1].map(v)) : h;
        return { inset: sides, rad: h.map((x, k) => JSON.stringify(x) === JSON.stringify(w[k]) ? x : { x, y: w[k] }) };
    }
    if (t.f === 'circle' || t.f === 'ellipse') {
        const i = t.a.indexOf('at'), size = (i < 0 ? t.a : t.a.slice(0, i)).map(x => typeof x === 'string' ? x : v(x)), where = i < 0 ? [[0, 50], [0, 50]] : place(t.a.slice(i + 1), len);
        return t.f === 'circle' ? { circle: size[0] ?? 'closest-side', at: where } : { ellipse: [size[0] ?? 'closest-side', size[1] ?? 'closest-side'], at: where };
    }
    if (t.f === 'polygon') {
        const parts = (0, value_ts_1.split)(t.a), odd = parts[0][0] === 'evenodd';
        if (typeof parts[0][0] === 'string')
            parts.shift();
        return { polygon: parts.map(p => [v(p[0]), v(p[1])]), ...(odd ? { evenodd: true } : {}) };
    }
    if (t.f === 'path')
        return { path: String(t.a.find(x => typeof x === 'string' && x[0] === '"')).slice(1), ...(t.a[0] === 'evenodd' ? { evenodd: true } : {}) };
}
const parts = (v) => (0, value_ts_1.plain)(v) ? [v, 0] : v;
const sum = (a, b) => { const [p, q] = parts(a), [r, s] = parts(b); return [p + r, q + s]; };
const from100 = (v) => { const [p, q] = parts(v); return q === 100 ? -p : [-p, 100 - q]; };
},
"css/src/next/ua.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = { "layers": [], "media": [], "containers": [], "blocks": [{ "n": [["color", ["canvastext"]]], "i": [] }, { "n": [["display", ["block"]]], "i": [] }, { "n": [["display", ["none"]]], "i": [] }, { "n": [], "i": [["display", ["none"]]] }, { "n": [["margin-top", [["px", 8]]], ["margin-right", [["px", 8]]], ["margin-bottom", [["px", 8]]], ["margin-left", [["px", 8]]]], "i": [] }, { "n": [["margin-top", [["em", 1]]], ["margin-bottom", [["em", 1]]]], "i": [] }, { "n": [["margin-top", [["em", 1]]], ["margin-right", [["px", 40]]], ["margin-bottom", [["em", 1]]], ["margin-left", [["px", 40]]]], "i": [] }, { "n": [[">margin-left", [["px", 40]]]], "i": [] }, { "n": [["font-size", [["em", 2]]], ["margin-top", [["em", 0.67]]], ["margin-bottom", [["em", 0.67]]], ["font-weight", ["bold"]]], "i": [] }, { "n": [["font-size", [["em", 1.5]]], ["margin-top", [["em", 0.83]]], ["margin-bottom", [["em", 0.83]]], ["font-weight", ["bold"]]], "i": [] }, { "n": [["font-size", [["em", 1.17]]], ["margin-top", [["em", 1]]], ["margin-bottom", [["em", 1]]], ["font-weight", ["bold"]]], "i": [] }, { "n": [["margin-top", [["em", 1.33]]], ["margin-bottom", [["em", 1.33]]], ["font-weight", ["bold"]]], "i": [] }, { "n": [["font-size", [["em", 0.83]]], ["margin-top", [["em", 1.67]]], ["margin-bottom", [["em", 1.67]]], ["font-weight", ["bold"]]], "i": [] }, { "n": [["font-size", [["em", 0.67]]], ["margin-top", [["em", 2.33]]], ["margin-bottom", [["em", 2.33]]], ["font-weight", ["bold"]]], "i": [] }, { "n": [["font-weight", ["bolder"]]], "i": [] }, { "n": [["font-style", ["italic"]]], "i": [] }, { "n": [["text-decoration-style", ["solid"]], ["text-decoration-color", ["currentcolor"]], ["text-decoration-thickness", ["auto"]], ["text-decoration-line", ["underline"]]], "i": [] }, { "n": [["text-decoration-style", ["solid"]], ["text-decoration-color", ["currentcolor"]], ["text-decoration-thickness", ["auto"]], ["text-decoration-line", ["line-through"]]], "i": [] }, { "n": [["text-decoration-style", ["dotted"]], ["text-decoration-color", ["currentcolor"]], ["text-decoration-thickness", ["auto"]], ["text-decoration-line", ["underline"]]], "i": [] }, { "n": [["font-family", ["monospace"]]], "i": [] }, { "n": [["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["nowrap"]]], "i": [] }, { "n": [["font-size", ["larger"]]], "i": [] }, { "n": [["font-size", ["smaller"]]], "i": [] }, { "n": [["vertical-align", ["sub"]]], "i": [] }, { "n": [["vertical-align", ["super"]]], "i": [] }, { "n": [["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["mark"]], ["color", ["marktext"]]], "i": [] }, { "n": [["content", ["open-quote"]]], "i": [] }, { "n": [["content", ["close-quote"]]], "i": [] }, { "n": [["white-space-collapse", ["collapse"]], ["text-wrap-mode", ["nowrap"]]], "i": [] }, { "n": [["text-align", ["-webkit-center"]]], "i": [] }, { "n": [["list-style-type", ["disc"]], [">padding-left", [["px", 40]]]], "i": [] }, { "n": [["list-style-type", ["decimal"]], [">padding-left", [["px", 40]]]], "i": [] }, { "n": [["display", ["list-item"]], ["text-align", ["match-parent"]]], "i": [] }, { "n": [["list-style-type", ["circle"]]], "i": [] }, { "n": [["list-style-type", ["square"]]], "i": [] }, { "n": [["margin-top", [0]], ["margin-bottom", [0]]], "i": [] }, { "n": [["list-style-type", ["decimal"]]], "i": [] }, { "n": [["list-style-type", ["lower-alpha"]]], "i": [] }, { "n": [["list-style-type", ["upper-alpha"]]], "i": [] }, { "n": [["list-style-type", ["lower-roman"]]], "i": [] }, { "n": [["list-style-type", ["upper-roman"]]], "i": [] }, { "n": [["font-variant-numeric", ["tabular-nums"]], ["text-transform", ["none"]], ["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["nowrap"]]], "i": [] }, { "n": [["color", ["linktext"]], ["text-decoration-style", ["solid"]], ["text-decoration-color", ["currentcolor"]], ["text-decoration-thickness", ["auto"]], ["text-decoration-line", ["underline"]], ["cursor", ["pointer"]]], "i": [] }, { "n": [["outline-width", [["px", 1]]], ["outline-style", ["auto"]], ["outline-color", ["accentcolor"]]], "i": [] }, { "n": [["color", ["gray"]], ["border-top-width", [["px", 1]]], ["border-right-width", [["px", 1]]], ["border-bottom-width", [["px", 1]]], ["border-left-width", [["px", 1]]], ["border-top-style", ["inset"]], ["border-right-style", ["inset"]], ["border-bottom-style", ["inset"]], ["border-left-style", ["inset"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["margin-top", [["em", 0.5]]], ["margin-right", ["auto"]], ["margin-bottom", [["em", 0.5]]], ["margin-left", ["auto"]], ["overflow-x", ["hidden"]], ["overflow-y", ["hidden"]]], "i": [] }, { "n": [["display", ["table"]], ["border-spacing", [["px", 2]]], ["border-collapse", ["separate"]], ["box-sizing", ["border-box"]], ["text-indent", [0]]], "i": [] }, { "n": [["display", ["table-caption"]], ["text-align", ["-webkit-center"]]], "i": [] }, { "n": [["display", ["table-column-group"]]], "i": [] }, { "n": [["display", ["table-column"]]], "i": [] }, { "n": [["display", ["table-header-group"]], ["vertical-align", ["middle"]]], "i": [] }, { "n": [["display", ["table-row-group"]], ["vertical-align", ["middle"]]], "i": [] }, { "n": [["display", ["table-footer-group"]], ["vertical-align", ["middle"]]], "i": [] }, { "n": [["display", ["table-row"]], ["vertical-align", ["inherit"]]], "i": [] }, { "n": [["display", ["table-cell"]], ["vertical-align", ["inherit"]], ["padding-top", [["px", 1]]], ["padding-right", [["px", 1]]], ["padding-bottom", [["px", 1]]], ["padding-left", [["px", 1]]]], "i": [] }, { "n": [["font-weight", ["bold"]], ["text-align", ["-internal-center"]]], "i": [] }, { "n": [[">margin-left", [["px", 2]]], [">margin-right", [["px", 2]]], ["border-top-width", [["px", 2]]], ["border-right-width", [["px", 2]]], ["border-bottom-width", [["px", 2]]], ["border-left-width", [["px", 2]]], ["border-top-style", ["groove"]], ["border-right-style", ["groove"]], ["border-bottom-style", ["groove"]], ["border-left-style", ["groove"]], ["border-top-color", ["threedface"]], ["border-right-color", ["threedface"]], ["border-bottom-color", ["threedface"]], ["border-left-color", ["threedface"]], ["padding-top", [["em", 0.35]]], ["padding-right", [["em", 0.75]]], ["padding-bottom", [["em", 0.625]]], ["padding-left", [["em", 0.75]]], ["min-width", ["min-content"]]], "i": [] }, { "n": [[">padding-left", [["px", 2]]], [">padding-right", [["px", 2]]]], "i": [] }, { "n": [["display", ["list-item"]], ["list-style-position", ["inside"]], ["list-style-image", ["none"]], ["list-style-type", ["disclosure-closed"]]], "i": [] }, { "n": [["list-style-type", ["disclosure-open"]]], "i": [] }, { "n": [["display", ["none"]]], "i": [] }, { "n": [["position", ["absolute"]], [">left", [0]], [">right", [0]], ["width", ["fit-content"]], ["height", ["fit-content"]], ["margin-top", ["auto"]], ["margin-right", ["auto"]], ["margin-bottom", ["auto"]], ["margin-left", ["auto"]], ["border-top-width", ["medium"]], ["border-right-width", ["medium"]], ["border-bottom-width", ["medium"]], ["border-left-width", ["medium"]], ["border-top-style", ["solid"]], ["border-right-style", ["solid"]], ["border-bottom-style", ["solid"]], ["border-left-style", ["solid"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["padding-top", [["em", 1]]], ["padding-right", [["em", 1]]], ["padding-bottom", [["em", 1]]], ["padding-left", [["em", 1]]], ["color", ["canvastext"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["canvas"]]], "i": [] }, { "n": [["display", ["none"]]], "i": [] }, { "n": [["position", ["fixed"]], ["overflow-x", ["auto"]], ["overflow-y", ["auto"]], ["top", [0]], ["bottom", [0]], ["max-width", [{ "f": "calc", "a": [["%", 100], "-", ["px", 6], "-", ["em", 2]] }]], ["max-height", [{ "f": "calc", "a": [["%", 100], "-", ["px", 6], "-", ["em", 2]] }]]], "i": [] }, { "n": [["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", [{ "c": 26 }]]], "i": [] }, { "n": [["display", ["none"]]], "i": [] }, { "n": [["position", ["fixed"]], ["top", [0]], ["right", [0]], ["bottom", [0]], ["left", [0]], ["width", ["fit-content"]], ["height", ["fit-content"]], ["margin-top", ["auto"]], ["margin-right", ["auto"]], ["margin-bottom", ["auto"]], ["margin-left", ["auto"]], ["border-top-width", ["medium"]], ["border-right-width", ["medium"]], ["border-bottom-width", ["medium"]], ["border-left-width", ["medium"]], ["border-top-style", ["solid"]], ["border-right-style", ["solid"]], ["border-bottom-style", ["solid"]], ["border-left-style", ["solid"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["padding-top", [["em", 0.25]]], ["padding-right", [["em", 0.25]]], ["padding-bottom", [["em", 0.25]]], ["padding-left", [["em", 0.25]]], ["overflow-x", ["auto"]], ["overflow-y", ["auto"]], ["color", ["canvastext"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["canvas"]]], "i": [] }, { "n": [["display", ["inline"]]], "i": [] }, { "n": [["overflow-x", ["clip"]], ["overflow-y", ["clip"]]], "i": [] }, { "n": [["border-top-width", [["px", 2]]], ["border-right-width", [["px", 2]]], ["border-bottom-width", [["px", 2]]], ["border-left-width", [["px", 2]]], ["border-top-style", ["inset"]], ["border-right-style", ["inset"]], ["border-bottom-style", ["inset"]], ["border-left-style", ["inset"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]]], "i": [] }, { "n": [["display", ["inline-block"]], ["margin-top", [0]], ["margin-right", [0]], ["margin-bottom", [0]], ["margin-left", [0]], ["font-style", ["normal"]], ["font-variant-caps", ["normal"]], ["font-weight", [400]], ["font-stretch", [["%", 100]]], ["font-size", [["px", 16]]], ["line-height", ["normal"]], ["font-family", ["system-ui"]], ["font-variant-numeric", ["normal"]], ["font-variant-ligatures", ["normal"]], ["font-feature-settings", ["normal"]], ["font-variation-settings", ["normal"]], ["font-size", [["px", 13.3333]]], ["font-family", ["Arial"]], ["color", ["fieldtext"]], ["letter-spacing", ["normal"]], ["word-spacing", ["normal"]], ["line-height", ["normal"]], ["text-transform", ["none"]], ["text-indent", [0]], ["text-shadow", ["none"]], ["text-align", ["start"]]], "i": [] }, { "n": [["padding-top", [["px", 1]]], ["padding-right", [["px", 2]]], ["padding-bottom", [["px", 1]]], ["padding-left", [["px", 2]]], ["border-top-width", [["px", 2]]], ["border-right-width", [["px", 2]]], ["border-bottom-width", [["px", 2]]], ["border-left-width", [["px", 2]]], ["border-top-style", ["inset"]], ["border-right-style", ["inset"]], ["border-bottom-style", ["inset"]], ["border-left-style", ["inset"]], ["border-top-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-right-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-bottom-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-left-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["field"]], ["cursor", ["text"]]], "i": [] }, { "n": [["padding-top", [["px", 2]]], ["padding-right", [["px", 2]]], ["padding-bottom", [["px", 2]]], ["padding-left", [["px", 2]]], ["border-top-width", [["px", 1]]], ["border-right-width", [["px", 1]]], ["border-bottom-width", [["px", 1]]], ["border-left-width", [["px", 1]]], ["border-top-style", ["solid"]], ["border-right-style", ["solid"]], ["border-bottom-style", ["solid"]], ["border-left-style", ["solid"]], ["border-top-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-right-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-bottom-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-left-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["field"]], ["font-family", ["monospace"]], ["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["wrap"]], ["overflow-wrap", ["break-word"]], ["resize", ["both"]], ["overflow-x", ["auto"]], ["overflow-y", ["auto"]], ["cursor", ["text"]]], "i": [] }, { "n": [["color", [{ "c": 1970632191 }]], ["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["nowrap"]], ["overflow-x", ["hidden"]], ["overflow-y", ["hidden"]]], "i": [] }, { "n": [["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["wrap"]]], "i": [] }, { "n": [["border-top-width", [["px", 1]]], ["border-right-width", [["px", 1]]], ["border-bottom-width", [["px", 1]]], ["border-left-width", [["px", 1]]], ["border-top-style", ["solid"]], ["border-right-style", ["solid"]], ["border-bottom-style", ["solid"]], ["border-left-style", ["solid"]], ["border-top-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-right-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-bottom-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-left-color", [{ "f": "light-dark", "a": [{ "c": 1987475199 }, ",", { "c": 2240120319 }] }]], ["border-top-left-radius", [0]], ["border-top-right-radius", [0]], ["border-bottom-right-radius", [0]], ["border-bottom-left-radius", [0]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["field"]], ["box-sizing", ["border-box"]], ["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["nowrap"]], ["cursor", ["default"]], ["align-items", ["center"]]], "i": [] }, { "n": [["padding-top", [["px", 1]]], ["padding-right", [["px", 6]]], ["padding-bottom", [["px", 1]]], ["padding-left", [["px", 6]]], ["border-top-width", [["px", 2]]], ["border-right-width", [["px", 2]]], ["border-bottom-width", [["px", 2]]], ["border-left-width", [["px", 2]]], ["border-top-style", ["outset"]], ["border-right-style", ["outset"]], ["border-bottom-style", ["outset"]], ["border-left-style", ["outset"]], ["border-top-color", ["buttonborder"]], ["border-right-color", ["buttonborder"]], ["border-bottom-color", ["buttonborder"]], ["border-left-color", ["buttonborder"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["buttonface"]], ["color", ["buttontext"]], ["text-align", ["center"]], ["box-sizing", ["border-box"]], ["cursor", ["default"]], ["align-items", ["flex-start"]]], "i": [] }, { "n": [["margin-top", [["px", 3]]], ["margin-right", [["px", 3]]], ["margin-bottom", [["px", 3]]], ["margin-left", [["px", 4]]], ["padding-top", [0]], ["padding-right", [0]], ["padding-bottom", [0]], ["padding-left", [0]], ["border-top-width", [0]], ["border-right-width", [0]], ["border-bottom-width", [0]], ["border-left-width", [0]], ["border-top-style", ["none"]], ["border-right-style", ["none"]], ["border-bottom-style", ["none"]], ["border-left-style", ["none"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["box-sizing", ["border-box"]], ["cursor", ["default"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["transparent"]], ["width", [["px", 13]]], ["height", [["px", 13]]]], "i": [] }, { "n": [["margin-top", [["px", 3]]], ["margin-right", [["px", 3]]], ["margin-bottom", [0]], ["margin-left", [["px", 5]]]], "i": [] }, { "n": [["margin-top", [["px", 2]]], ["margin-right", [["px", 2]]], ["margin-bottom", [["px", 2]]], ["margin-left", [["px", 2]]], ["padding-top", [0]], ["padding-right", [0]], ["padding-bottom", [0]], ["padding-left", [0]], ["border-top-width", [0]], ["border-right-width", [0]], ["border-bottom-width", [0]], ["border-left-width", [0]], ["border-top-style", ["none"]], ["border-right-style", ["none"]], ["border-bottom-style", ["none"]], ["border-left-style", ["none"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["transparent"]], ["cursor", ["default"]], ["width", [["px", 129]]], ["height", [["px", 16]]], ["color", [{ "c": 2643889919 }]]], "i": [] }, { "n": [["width", [["px", 50]]], ["height", [["px", 27]]], ["padding-top", [["px", 1]]], ["padding-right", [["px", 2]]], ["padding-bottom", [["px", 1]]], ["padding-left", [["px", 2]]], ["border-top-width", [["px", 1]]], ["border-right-width", [["px", 1]]], ["border-bottom-width", [["px", 1]]], ["border-left-width", [["px", 1]]], ["border-top-style", ["solid"]], ["border-right-style", ["solid"]], ["border-bottom-style", ["solid"]], ["border-left-style", ["solid"]], ["border-top-color", ["buttonborder"]], ["border-right-color", ["buttonborder"]], ["border-bottom-color", ["buttonborder"]], ["border-left-color", ["buttonborder"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["buttonface"]], ["box-sizing", ["border-box"]], ["cursor", ["default"]]], "i": [] }, { "n": [["padding-top", [0]], ["padding-right", [0]], ["padding-bottom", [0]], ["padding-left", [0]], ["border-top-width", [0]], ["border-right-width", [0]], ["border-bottom-width", [0]], ["border-left-width", [0]], ["border-top-style", ["none"]], ["border-right-style", ["none"]], ["border-bottom-style", ["none"]], ["border-left-style", ["none"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["transparent"]], ["cursor", ["default"]], ["text-align", ["start"]]], "i": [] }, { "n": [["box-sizing", ["border-box"]]], "i": [] }, { "n": [["padding-top", [0]], ["padding-right", [0]], ["padding-bottom", [0]], ["padding-left", [0]], ["border-top-width", [0]], ["border-right-width", [0]], ["border-bottom-width", [0]], ["border-left-width", [0]], ["border-top-style", ["none"]], ["border-right-style", ["none"]], ["border-bottom-style", ["none"]], ["border-left-style", ["none"]], ["border-top-color", ["currentcolor"]], ["border-right-color", ["currentcolor"]], ["border-bottom-color", ["currentcolor"]], ["border-left-color", ["currentcolor"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["transparent"]], ["cursor", ["pointer"]]], "i": [] }, { "n": [["font-style", ["normal"]], ["font-variant-caps", ["normal"]], ["font-weight", [400]], ["font-stretch", [["%", 100]]], ["font-size", [["px", 16]]], ["line-height", ["normal"]], ["font-family", ["system-ui"]], ["font-variant-numeric", ["normal"]], ["font-variant-ligatures", ["normal"]], ["font-feature-settings", ["normal"]], ["font-variation-settings", ["normal"]], ["font-size", [["px", 13.3333]]], ["font-family", ["Arial"]], ["padding-top", [["px", 1]]], ["padding-right", [["px", 6]]], ["padding-bottom", [["px", 1]]], ["padding-left", [["px", 6]]], ["border-top-width", [["px", 2]]], ["border-right-width", [["px", 2]]], ["border-bottom-width", [["px", 2]]], ["border-left-width", [["px", 2]]], ["border-top-style", ["outset"]], ["border-right-style", ["outset"]], ["border-bottom-style", ["outset"]], ["border-left-style", ["outset"]], ["border-top-color", ["buttonborder"]], ["border-right-color", ["buttonborder"]], ["border-bottom-color", ["buttonborder"]], ["border-left-color", ["buttonborder"]], ["background-image", ["none"]], ["background-position", [["%", 0], ["%", 0]]], ["background-size", ["auto"]], ["background-repeat", ["repeat"]], ["background-attachment", ["scroll"]], ["background-origin", ["padding-box"]], ["background-clip", ["border-box"]], ["background-color", ["buttonface"]], ["color", ["buttontext"]]], "i": [] }, { "n": [["color", [{ "f": "light-dark", "a": [{ "c": 1414812927 }, ",", { "c": 2863311615 }] }]], ["background-color", [{ "f": "light-dark", "a": [{ "c": 4025478989 }, ",", { "c": 993737549 }] }]], ["border-top-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["border-right-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["border-bottom-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["border-left-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["cursor", ["default"]]], "i": [] }, { "n": [["color", [{ "f": "light-dark", "a": [{ "c": 269488205 }, ",", { "c": 4294967117 }] }]], ["background-color", [{ "f": "light-dark", "a": [{ "c": 4025478989 }, ",", { "c": 318832973 }] }]], ["border-top-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["border-right-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["border-bottom-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]], ["border-left-color", [{ "f": "light-dark", "a": [{ "c": 1987475021 }, ",", { "c": 3284386637 }] }]]], "i": [] }, { "n": [["color", ["graytext"]]], "i": [] }, { "n": [["cursor", ["default"]]], "i": [] }, { "n": [["display", ["inline"]], ["unicode-bidi", ["isolate"]]], "i": [] }, { "n": [["display", ["inline-block"]], ["box-sizing", ["border-box"]], ["width", [["em", 10]]], ["height", [["em", 1]]], ["vertical-align", [["em", -0.2]]], ["appearance", ["auto"]]], "i": [] }, { "n": [["display", ["inline-block"]], ["box-sizing", ["border-box"]], ["width", [["em", 5]]], ["height", [["em", 1]]], ["vertical-align", [["em", -0.2]]]], "i": [] }, { "n": [["overflow-wrap", ["break-word"]], ["white-space-collapse", ["preserve"]], ["text-wrap-mode", ["wrap"]]], "i": [] }, { "n": [["display", ["inline"]]], "i": [] }, { "n": [["font-size", [["%", 50]]], ["text-align", ["start"]]], "i": [] }, { "n": [["direction", ["rtl"]]], "i": [] }, { "n": [["direction", ["ltr"]]], "i": [] }], "rules": [[{ "parts": [[["tag", "html"]]], "comb": [] }, 1, -1, -1, 0], [{ "parts": [[["tag", "address"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "blockquote"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "center"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "dialog"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "div"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "figure"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "figcaption"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "footer"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "form"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "header"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "hr"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "legend"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "listing"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "main"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "p"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "plaintext"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "pre"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "search"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "xmp"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "article"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "aside"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "h1"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "h2"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "h3"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "h4"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "h5"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "h6"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "hgroup"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "nav"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "section"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "dir"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "dd"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "dl"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "dt"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "menu"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "ol"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "ul"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "details"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "summary"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "optgroup"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "option"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "fieldset"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "html"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "body"]]], "comb": [] }, 1, -1, -1, 1], [{ "parts": [[["tag", "area"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "base"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "basefont"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "datalist"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "head"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "link"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "meta"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "noembed"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "noframes"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "param"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "rp"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "script"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "style"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "template"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["tag", "title"]]], "comb": [] }, 1, -1, -1, 2], [{ "parts": [[["attr", "hidden", "", "", false], ["not", [{ "parts": [[["attr", "hidden", "=", "until-found", true]]], "comb": [] }]]]], "comb": [] }, 2000, -1, -1, 2], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "hidden", true]]], "comb": [] }, 1001, -1, -1, 3], [{ "parts": [[["tag", "body"]]], "comb": [] }, 1, -1, -1, 4], [{ "parts": [[["tag", "p"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "dl"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "listing"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "plaintext"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "pre"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "xmp"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "ul"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "ol"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "menu"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "dir"]]], "comb": [] }, 1, -1, -1, 5], [{ "parts": [[["tag", "blockquote"]]], "comb": [] }, 1, -1, -1, 6], [{ "parts": [[["tag", "figure"]]], "comb": [] }, 1, -1, -1, 6], [{ "parts": [[["tag", "dd"]]], "comb": [] }, 1, -1, -1, 7], [{ "parts": [[["tag", "h1"]]], "comb": [] }, 1, -1, -1, 8], [{ "parts": [[["tag", "h2"]]], "comb": [] }, 1, -1, -1, 9], [{ "parts": [[["tag", "h3"]]], "comb": [] }, 1, -1, -1, 10], [{ "parts": [[["tag", "h4"]]], "comb": [] }, 1, -1, -1, 11], [{ "parts": [[["tag", "h5"]]], "comb": [] }, 1, -1, -1, 12], [{ "parts": [[["tag", "h6"]]], "comb": [] }, 1, -1, -1, 13], [{ "parts": [[["tag", "strong"]]], "comb": [] }, 1, -1, -1, 14], [{ "parts": [[["tag", "b"]]], "comb": [] }, 1, -1, -1, 14], [{ "parts": [[["tag", "i"]]], "comb": [] }, 1, -1, -1, 15], [{ "parts": [[["tag", "cite"]]], "comb": [] }, 1, -1, -1, 15], [{ "parts": [[["tag", "em"]]], "comb": [] }, 1, -1, -1, 15], [{ "parts": [[["tag", "var"]]], "comb": [] }, 1, -1, -1, 15], [{ "parts": [[["tag", "dfn"]]], "comb": [] }, 1, -1, -1, 15], [{ "parts": [[["tag", "address"]]], "comb": [] }, 1, -1, -1, 15], [{ "parts": [[["tag", "u"]]], "comb": [] }, 1, -1, -1, 16], [{ "parts": [[["tag", "ins"]]], "comb": [] }, 1, -1, -1, 16], [{ "parts": [[["tag", "s"]]], "comb": [] }, 1, -1, -1, 17], [{ "parts": [[["tag", "strike"]]], "comb": [] }, 1, -1, -1, 17], [{ "parts": [[["tag", "del"]]], "comb": [] }, 1, -1, -1, 17], [{ "parts": [[["tag", "abbr"], ["attr", "title", "", "", false]]], "comb": [] }, 1001, -1, -1, 18], [{ "parts": [[["tag", "acronym"], ["attr", "title", "", "", false]]], "comb": [] }, 1001, -1, -1, 18], [{ "parts": [[["tag", "tt"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "code"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "kbd"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "samp"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "pre"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "xmp"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "listing"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "plaintext"]]], "comb": [] }, 1, -1, -1, 19], [{ "parts": [[["tag", "pre"]]], "comb": [] }, 1, -1, -1, 20], [{ "parts": [[["tag", "xmp"]]], "comb": [] }, 1, -1, -1, 20], [{ "parts": [[["tag", "listing"]]], "comb": [] }, 1, -1, -1, 20], [{ "parts": [[["tag", "plaintext"]]], "comb": [] }, 1, -1, -1, 20], [{ "parts": [[["tag", "big"]]], "comb": [] }, 1, -1, -1, 21], [{ "parts": [[["tag", "small"]]], "comb": [] }, 1, -1, -1, 22], [{ "parts": [[["tag", "sub"]]], "comb": [] }, 1, -1, -1, 22], [{ "parts": [[["tag", "sup"]]], "comb": [] }, 1, -1, -1, 22], [{ "parts": [[["tag", "sub"]]], "comb": [] }, 1, -1, -1, 23], [{ "parts": [[["tag", "sup"]]], "comb": [] }, 1, -1, -1, 24], [{ "parts": [[["tag", "mark"]]], "comb": [] }, 1, -1, -1, 25], [{ "parts": [[["tag", "q"]]], "comb": [] }, 2, -1, -1, 26, { "pe": "before" }], [{ "parts": [[["tag", "q"]]], "comb": [] }, 2, -1, -1, 27, { "pe": "after" }], [{ "parts": [[["tag", "nobr"]]], "comb": [] }, 1, -1, -1, 28], [{ "parts": [[["tag", "center"]]], "comb": [] }, 1, -1, -1, 29], [{ "parts": [[["tag", "ul"]]], "comb": [] }, 1, -1, -1, 30], [{ "parts": [[["tag", "menu"]]], "comb": [] }, 1, -1, -1, 30], [{ "parts": [[["tag", "dir"]]], "comb": [] }, 1, -1, -1, 30], [{ "parts": [[["tag", "ol"]]], "comb": [] }, 1, -1, -1, 31], [{ "parts": [[["tag", "li"]]], "comb": [] }, 1, -1, -1, 32], [{ "parts": [[["tag", "ul"]], [["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "ol"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }, { "parts": [[["tag", "dir"]]], "comb": [] }]]]], "comb": [" "] }, 2, -1, -1, 33], [{ "parts": [[["tag", "menu"]], [["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "ol"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }, { "parts": [[["tag", "dir"]]], "comb": [] }]]]], "comb": [" "] }, 2, -1, -1, 33], [{ "parts": [[["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }]]], [["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "ol"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }, { "parts": [[["tag", "dir"]]], "comb": [] }]]], [["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "ol"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }, { "parts": [[["tag", "dir"]]], "comb": [] }]]]], "comb": [" ", " "] }, 3, -1, -1, 34], [{ "parts": [[["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "ol"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }, { "parts": [[["tag", "dir"]]], "comb": [] }, { "parts": [[["tag", "dl"]]], "comb": [] }]]], [["is", [{ "parts": [[["tag", "ul"]]], "comb": [] }, { "parts": [[["tag", "ol"]]], "comb": [] }, { "parts": [[["tag", "menu"]]], "comb": [] }, { "parts": [[["tag", "dir"]]], "comb": [] }, { "parts": [[["tag", "dl"]]], "comb": [] }]]]], "comb": [" "] }, 2, -1, -1, 35], [{ "parts": [[["tag", "ol"], ["attr", "type", "=", "1", true]]], "comb": [] }, 1001, -1, -1, 36], [{ "parts": [[["tag", "li"], ["attr", "type", "=", "1", true]]], "comb": [] }, 1001, -1, -1, 36], [{ "parts": [[["tag", "ol"], ["attr", "type", "=", "a", false]]], "comb": [] }, 1001, -1, -1, 37], [{ "parts": [[["tag", "li"], ["attr", "type", "=", "a", false]]], "comb": [] }, 1001, -1, -1, 37], [{ "parts": [[["tag", "ol"], ["attr", "type", "=", "A", false]]], "comb": [] }, 1001, -1, -1, 38], [{ "parts": [[["tag", "li"], ["attr", "type", "=", "A", false]]], "comb": [] }, 1001, -1, -1, 38], [{ "parts": [[["tag", "ol"], ["attr", "type", "=", "i", false]]], "comb": [] }, 1001, -1, -1, 39], [{ "parts": [[["tag", "li"], ["attr", "type", "=", "i", false]]], "comb": [] }, 1001, -1, -1, 39], [{ "parts": [[["tag", "ol"], ["attr", "type", "=", "I", false]]], "comb": [] }, 1001, -1, -1, 40], [{ "parts": [[["tag", "li"], ["attr", "type", "=", "I", false]]], "comb": [] }, 1001, -1, -1, 40], [{ "parts": [[]], "comb": [] }, 1, -1, -1, 41, { "pe": "marker" }], [{ "parts": [[["tag", "a"], ["is", [{ "parts": [[["tag", "a"]]], "comb": [] }, { "parts": [[["tag", "area"]]], "comb": [] }]], ["attr", "href", "", "", false]]], "comb": [] }, 1002, -1, -1, 42], [{ "parts": [[["tag", "area"], ["is", [{ "parts": [[["tag", "a"]]], "comb": [] }, { "parts": [[["tag", "area"]]], "comb": [] }]], ["attr", "href", "", "", false]]], "comb": [] }, 1002, -1, -1, 42], [{ "parts": [[["state", 8]]], "comb": [] }, 1000, -1, -1, 43], [{ "parts": [[["tag", "hr"]]], "comb": [] }, 1, -1, -1, 44], [{ "parts": [[["tag", "table"]]], "comb": [] }, 1, -1, -1, 45], [{ "parts": [[["tag", "caption"]]], "comb": [] }, 1, -1, -1, 46], [{ "parts": [[["tag", "colgroup"]]], "comb": [] }, 1, -1, -1, 47], [{ "parts": [[["tag", "col"]]], "comb": [] }, 1, -1, -1, 48], [{ "parts": [[["tag", "thead"]]], "comb": [] }, 1, -1, -1, 49], [{ "parts": [[["tag", "tbody"]]], "comb": [] }, 1, -1, -1, 50], [{ "parts": [[["tag", "tfoot"]]], "comb": [] }, 1, -1, -1, 51], [{ "parts": [[["tag", "tr"]]], "comb": [] }, 1, -1, -1, 52], [{ "parts": [[["tag", "td"]]], "comb": [] }, 1, -1, -1, 53], [{ "parts": [[["tag", "th"]]], "comb": [] }, 1, -1, -1, 53], [{ "parts": [[["tag", "th"]]], "comb": [] }, 1, -1, -1, 54], [{ "parts": [[["tag", "fieldset"]]], "comb": [] }, 1, -1, -1, 55], [{ "parts": [[["tag", "legend"]]], "comb": [] }, 1, -1, -1, 56], [{ "parts": [[["tag", "summary"]]], "comb": [] }, 1, -1, -1, 57], [{ "parts": [[["tag", "summary"]], [["tag", "details"], ["attr", "open", "", "", false]]], "comb": [">"] }, 1002, -1, -1, 58], [{ "parts": [[["not", [{ "parts": [[["tag", "summary"]]], "comb": [] }]]], [["tag", "details"], ["not", [{ "parts": [[["attr", "open", "", "", false]]], "comb": [] }]]]], "comb": [">"] }, 1002, -1, -1, 59], [{ "parts": [[["tag", "dialog"]]], "comb": [] }, 1, -1, -1, 60], [{ "parts": [[["tag", "dialog"], ["not", [{ "parts": [[["attr", "open", "", "", false]]], "comb": [] }]]]], "comb": [] }, 1001, -1, -1, 61], [{ "parts": [[["tag", "dialog"], ["state", 512]]], "comb": [] }, 1001, -1, -1, 62], [{ "parts": [[["tag", "dialog"]]], "comb": [] }, 2, -1, -1, 63, { "pe": "backdrop" }], [{ "parts": [[["attr", "popover", "", "", false], ["not", [{ "parts": [[["state", 512]]], "comb": [] }]]]], "comb": [] }, 2000, -1, -1, 64], [{ "parts": [[["attr", "popover", "", "", false]]], "comb": [] }, 1000, -1, -1, 65], [{ "parts": [[["tag", "img"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "video"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "canvas"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "audio"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "iframe"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "embed"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "object"]]], "comb": [] }, 1, -1, -1, 66], [{ "parts": [[["tag", "svg"], ["not", [{ "parts": [[["root"]]], "comb": [] }]]]], "comb": [] }, 1001, -1, -1, 67], [{ "parts": [[["tag", "iframe"]]], "comb": [] }, 1, -1, -1, 67], [{ "parts": [[["tag", "embed"]]], "comb": [] }, 1, -1, -1, 67], [{ "parts": [[["tag", "object"]]], "comb": [] }, 1, -1, -1, 67], [{ "parts": [[["tag", "video"]]], "comb": [] }, 1, -1, -1, 67], [{ "parts": [[["tag", "iframe"]]], "comb": [] }, 1, -1, -1, 68], [{ "parts": [[["tag", "input"]]], "comb": [] }, 1, -1, -1, 69], [{ "parts": [[["tag", "textarea"]]], "comb": [] }, 1, -1, -1, 69], [{ "parts": [[["tag", "select"]]], "comb": [] }, 1, -1, -1, 69], [{ "parts": [[["tag", "button"]]], "comb": [] }, 1, -1, -1, 69], [{ "parts": [[["tag", "input"]]], "comb": [] }, 1, -1, -1, 70], [{ "parts": [[["tag", "textarea"]]], "comb": [] }, 1, -1, -1, 71], [{ "parts": [[["tag", "input"]]], "comb": [] }, 2, -1, -1, 72, { "pe": "placeholder" }], [{ "parts": [[["tag", "textarea"]]], "comb": [] }, 2, -1, -1, 72, { "pe": "placeholder" }], [{ "parts": [[["tag", "textarea"]]], "comb": [] }, 2, -1, -1, 73, { "pe": "placeholder" }], [{ "parts": [[["tag", "select"]]], "comb": [] }, 1, -1, -1, 74], [{ "parts": [[["tag", "button"]]], "comb": [] }, 1, -1, -1, 75], [{ "parts": [[["tag", "input"], ["is", [{ "parts": [[["attr", "type", "=", "button", true]]], "comb": [] }, { "parts": [[["attr", "type", "=", "submit", true]]], "comb": [] }, { "parts": [[["attr", "type", "=", "reset", true]]], "comb": [] }]]]], "comb": [] }, 1001, -1, -1, 75], [{ "parts": [[["tag", "input"], ["is", [{ "parts": [[["attr", "type", "=", "checkbox", true]]], "comb": [] }, { "parts": [[["attr", "type", "=", "radio", true]]], "comb": [] }]]]], "comb": [] }, 1001, -1, -1, 76], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "radio", true]]], "comb": [] }, 1001, -1, -1, 77], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "range", true]]], "comb": [] }, 1001, -1, -1, 78], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "color", true]]], "comb": [] }, 1001, -1, -1, 79], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "file", true]]], "comb": [] }, 1001, -1, -1, 80], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "search", true]]], "comb": [] }, 1001, -1, -1, 81], [{ "parts": [[["tag", "input"], ["attr", "type", "=", "image", true]]], "comb": [] }, 1001, -1, -1, 82], [{ "parts": [[]], "comb": [] }, 1, -1, -1, 83, { "pe": "file-selector-button" }], [{ "parts": [[["tag", "input"], ["is", [{ "parts": [[["tag", "input"]]], "comb": [] }, { "parts": [[["tag", "select"]]], "comb": [] }, { "parts": [[["tag", "textarea"]]], "comb": [] }, { "parts": [[["tag", "button"]]], "comb": [] }, { "parts": [[["tag", "fieldset"]]], "comb": [] }, { "parts": [[["tag", "option"]]], "comb": [] }, { "parts": [[["tag", "optgroup"]]], "comb": [] }]], ["attr", "disabled", "", "", false]]], "comb": [] }, 1001, -1, -1, 84], [{ "parts": [[["tag", "textarea"], ["is", [{ "parts": [[["tag", "input"]]], "comb": [] }, { "parts": [[["tag", "select"]]], "comb": [] }, { "parts": [[["tag", "textarea"]]], "comb": [] }, { "parts": [[["tag", "button"]]], "comb": [] }, { "parts": [[["tag", "fieldset"]]], "comb": [] }, { "parts": [[["tag", "option"]]], "comb": [] }, { "parts": [[["tag", "optgroup"]]], "comb": [] }]], ["attr", "disabled", "", "", false]]], "comb": [] }, 1001, -1, -1, 84], [{ "parts": [[["tag", "select"], ["is", [{ "parts": [[["tag", "input"]]], "comb": [] }, { "parts": [[["tag", "select"]]], "comb": [] }, { "parts": [[["tag", "textarea"]]], "comb": [] }, { "parts": [[["tag", "button"]]], "comb": [] }, { "parts": [[["tag", "fieldset"]]], "comb": [] }, { "parts": [[["tag", "option"]]], "comb": [] }, { "parts": [[["tag", "optgroup"]]], "comb": [] }]], ["attr", "disabled", "", "", false]]], "comb": [] }, 1001, -1, -1, 84], [{ "parts": [[["tag", "button"], ["is", [{ "parts": [[["tag", "input"]]], "comb": [] }, { "parts": [[["tag", "select"]]], "comb": [] }, { "parts": [[["tag", "textarea"]]], "comb": [] }, { "parts": [[["tag", "button"]]], "comb": [] }, { "parts": [[["tag", "fieldset"]]], "comb": [] }, { "parts": [[["tag", "option"]]], "comb": [] }, { "parts": [[["tag", "optgroup"]]], "comb": [] }]], ["attr", "disabled", "", "", false]]], "comb": [] }, 1001, -1, -1, 85], [{ "parts": [[["tag", "input"], ["is", [{ "parts": [[["attr", "type", "=", "button", true]]], "comb": [] }, { "parts": [[["attr", "type", "=", "submit", true]]], "comb": [] }, { "parts": [[["attr", "type", "=", "reset", true]]], "comb": [] }]], ["is", [{ "parts": [[["tag", "input"]]], "comb": [] }, { "parts": [[["tag", "select"]]], "comb": [] }, { "parts": [[["tag", "textarea"]]], "comb": [] }, { "parts": [[["tag", "button"]]], "comb": [] }, { "parts": [[["tag", "fieldset"]]], "comb": [] }, { "parts": [[["tag", "option"]]], "comb": [] }, { "parts": [[["tag", "optgroup"]]], "comb": [] }]], ["attr", "disabled", "", "", false]]], "comb": [] }, 2001, -1, -1, 85], [{ "parts": [[["tag", "option"], ["is", [{ "parts": [[["tag", "input"]]], "comb": [] }, { "parts": [[["tag", "select"]]], "comb": [] }, { "parts": [[["tag", "textarea"]]], "comb": [] }, { "parts": [[["tag", "button"]]], "comb": [] }, { "parts": [[["tag", "fieldset"]]], "comb": [] }, { "parts": [[["tag", "option"]]], "comb": [] }, { "parts": [[["tag", "optgroup"]]], "comb": [] }]], ["attr", "disabled", "", "", false]]], "comb": [] }, 1001, -1, -1, 86], [{ "parts": [[["tag", "label"]]], "comb": [] }, 1, -1, -1, 87], [{ "parts": [[["tag", "output"]]], "comb": [] }, 1, -1, -1, 88], [{ "parts": [[["tag", "progress"]]], "comb": [] }, 1, -1, -1, 89], [{ "parts": [[["tag", "meter"]]], "comb": [] }, 1, -1, -1, 90], [{ "parts": [[["attr", "contenteditable", "", "", false], ["not", [{ "parts": [[["attr", "contenteditable", "=", "false", true]]], "comb": [] }]]]], "comb": [] }, 2000, -1, -1, 91], [{ "parts": [[["tag", "ruby"]]], "comb": [] }, 1, -1, -1, 92], [{ "parts": [[["tag", "rt"]]], "comb": [] }, 1, -1, -1, 93], [{ "parts": [[["attr", "dir", "=", "rtl", true]]], "comb": [] }, 1000, -1, -1, 94], [{ "parts": [[["attr", "dir", "=", "ltr", true]]], "comb": [] }, 1000, -1, -1, 95]], "props": {}, "frames": {}, "fonts": [], "imports": [] };
},
"css/src/next/motion.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.transitions = transitions;
exports.animations = animations;
exports.interpolate = interpolate;
exports.easing = easing;
exports.override = override;
exports.transformList = transformList;
const runtime_ts_1 = require("css/src/next/runtime.ts");
const props_ts_1 = require("css/src/next/props.ts");
const resolve_ts_1 = require("css/src/next/resolve.ts");
const style_ts_1 = require("css/src/next/style.ts");
const value_ts_1 = require("css/src/next/value.ts");
const time = (t, cx) => (0, value_ts_1.length)(t, cx) || 0;
const lists = (c, kind, names) => names.map(n => (0, value_ts_1.split)((0, resolve_ts_1.value)(c, `${kind}-${n}`)));
function transitions(old, next) {
    if (!old || old === next || old.display === 'none' && !next.raw['transition-behavior'])
        return [];
    const [names, durations, easings, delays, behaviors] = lists(next, 'transition', ['property', 'duration', 'timing-function', 'delay', 'behavior']);
    const cx = (0, runtime_ts_1.contextOf)(next), out = new Map();
    names.forEach((n, i) => {
        const at = (l) => l[i % l.length], ms = time(at(durations)[0], cx), delay = time(at(delays)[0], cx), prop = String(n[0]);
        const list = prop === 'all' ? changed(old, next) : prop === 'none' ? [] : prop.startsWith('--') ? [prop] : (0, props_ts_1.longhands)((0, props_ts_1.known)(prop)).map(l => (0, props_ts_1.physical)(l, next.rtl));
        for (const p of list) {
            out.delete(p);
            if (ms + delay <= 0 || STATIC.test(p))
                continue;
            const a = read(old, p), b = read(next, p);
            if (!a || !b || a === b)
                continue;
            if (!smooth(a, b) && at(behaviors)[0] !== 'allow-discrete')
                continue;
            out.set(p, { kind: 'transition', name: p, frames: [{ offset: 0, easing: 'linear', style: { [p]: a } }, { offset: 1, easing: 'linear', style: { [p]: b } }],
                ms, delay, iterations: 1, direction: 'normal', fill: 'backwards', easing: (0, resolve_ts_1.text)(at(easings)) });
        }
    });
    return [...out.values()];
}
const STATIC = /^(transition|animation)-/;
function changed(a, b) {
    const keys = new Set([...Object.keys(a.raw), ...Object.keys(b.raw), ...Object.keys(a.inh), ...Object.keys(b.inh)]);
    if (a.fg !== b.fg)
        for (const k of props_ts_1.LONGHANDS.keys())
            if (/color$/.test(k))
                keys.add(k);
    return [...keys];
}
function read(c, p) {
    if (p.startsWith('--'))
        return c.vars[p] ? (0, resolve_ts_1.text)(c.vars[p]) : '';
    if (p === 'color')
        return (0, resolve_ts_1.text)([{ c: c.fg }]);
    if (p === 'font-size')
        return c.fs + 'px';
    if (p === 'line-height')
        return !c.inh['line-height'] || c.inh['line-height'][0] === 'normal' ? 'normal' : c.lh + 'px';
    return (0, resolve_ts_1.text)((0, resolve_ts_1.value)(c, p));
}
function animations(c, find) {
    if (!c.raw['animation-name'] || c.raw['animation-name'][0] === 'none')
        return [];
    const [names, durations, easings, delays, counts, directions, fills, plays] = lists(c, 'animation', ['name', 'duration', 'timing-function', 'delay', 'iteration-count', 'direction', 'fill-mode', 'play-state']);
    const cx = (0, runtime_ts_1.contextOf)(c), out = [];
    names.forEach((n, i) => {
        const at = (l) => l[i % l.length], name = String(n[0]).replace(/^"/, ''), frames = name === 'none' ? null : c.frames && Object.hasOwn(c.frames, name) ? c.frames[name] : find(name);
        if (!frames)
            return;
        const easing = (0, resolve_ts_1.text)(at(easings));
        out.push({ kind: 'animation', name, frames: resolveFrames(c, frames, easing), ms: time(at(durations)[0], cx), delay: time(at(delays)[0], cx),
            iterations: at(counts)[0] === 'infinite' ? Infinity : (0, value_ts_1.length)(at(counts)[0], cx), direction: String(at(directions)[0]), fill: String(at(fills)[0]), easing: 'linear',
            ...(at(plays)[0] === 'paused' ? { paused: true } : {}) });
    });
    return out;
}
function resolveFrames(c, list, easing) {
    const cx = (0, runtime_ts_1.contextOf)(c), frames = new Map(), all = new Set();
    const frame = (offset) => { let f = frames.get(offset); if (!f)
        frames.set(offset, f = { offset, easing, style: {} }); return f; };
    for (const [offset, decls] of list) {
        const f = frame(offset), own = {};
        for (const d of decls)
            if (d[0].startsWith('--'))
                own[d[0]] = d[1];
        const get = (name) => own[name] ?? c.vars[name] ?? null;
        const put = (l, t) => {
            l = (0, props_ts_1.physical)(l, c.rtl);
            if (l === 'animation-timing-function') {
                f.easing = (0, resolve_ts_1.text)(t);
                return;
            }
            if (STATIC.test(l))
                return;
            const word = t.length === 1 ? t[0] : '';
            if (word === 'initial' || word === 'unset' && !(0, props_ts_1.inherits)(l))
                t = props_ts_1.LONGHANDS.get(l).initial;
            f.style[l] = computed(t, l, cx, c.fg);
            all.add(l);
        };
        for (const d of decls) {
            if (d[0].startsWith('--')) {
                const v = (0, value_ts_1.substitute)(d[1], get);
                if (v) {
                    f.style[d[0]] = (0, resolve_ts_1.text)(v);
                    all.add(d[0]);
                }
            }
            else if (!d[2])
                put(d[0], d[1]);
            else {
                const v = (0, value_ts_1.substitute)(d[1], get);
                if (v)
                    (0, props_ts_1.expand)(d[0], v, put);
            }
        }
    }
    const first = frame(0), last = frame(1);
    for (const p of all) {
        first.style[p] ??= read(c, p);
        last.style[p] ??= read(c, p);
    }
    return [...frames.values()].sort((a, b) => a.offset - b.offset);
}
function computed(t, prop, cx, fg) {
    if (prop === 'font-size') {
        const n = (0, value_ts_1.length)(t[0], { ...cx, pct: cx.fs });
        if (n >= 0)
            return n + 'px';
    }
    return (0, resolve_ts_1.text)(mapTokens(t, cx, fg));
}
const mapTokens = (toks, cx, fg) => toks.map(t => {
    if ((0, value_ts_1.isDim)(t) || (0, value_ts_1.isMath)(t)) {
        const v = (0, value_ts_1.measure)(t, cx);
        return v === null || !(0, value_ts_1.isDim)(t) && !hasUnit(t) ? typeof v === 'number' ? v : t : (0, value_ts_1.isDim)(t) && /^(deg|ms|%)$/.test(t[0]) ? t : (0, runtime_ts_1.lenToTok)(v);
    }
    if (typeof t === 'string' && t[0] === '"')
        return t;
    const c = (0, value_ts_1.color)(t, fg, cx);
    return !Number.isNaN(c) ? { c } : (0, value_ts_1.isFn)(t) ? { f: t.f, a: mapTokens(t.a, cx, fg) } : t;
});
const hasUnit = (t) => (0, value_ts_1.isDim)(t) || (0, value_ts_1.isFn)(t) && t.a.some(hasUnit);
const SCRATCH = { fs: 16, rem: 16, vw: 0, vh: 0, pct: NaN, dark: false, usedViewport: false };
const parsed = new Map();
function parse(s) {
    let t = parsed.get(s);
    if (!t) {
        if (parsed.size > 2000)
            parsed.clear();
        parsed.set(s, t = (0, value_ts_1.tokenize)(s));
    }
    return t;
}
function interpolate(prop, from, to, t) {
    if (t === 0 || from === to)
        return from;
    if (t === 1)
        return to;
    const a = parse(from), b = parse(to);
    if (prop === 'visibility')
        return from === 'visible' || to === 'visible' ? t > 0 && t < 1 || (t >= 1 ? to : from) === 'visible' ? 'visible' : 'hidden' : t < 0.5 ? from : to;
    if (prop === 'display' || prop === 'content-visibility')
        return from === 'none' ? to : to === 'none' ? from : t < 0.5 ? from : to;
    const r = prop === 'transform' ? transformBetween(a, b, t) : prop === 'box-shadow' || prop === 'text-shadow' || prop === 'filter' || prop === 'backdrop-filter' ? layered(prop, a, b, t) : tokens(pad(prop, a), pad(prop, b), t);
    if (!r)
        return t < 0.5 ? from : to;
    if (prop === 'opacity' || /^(border|outline).*width$|^(padding|width|height|min-|max-)|radius$/.test(prop))
        return (0, resolve_ts_1.text)(r.map(x => typeof x === 'number' ? Math.max(0, prop === 'opacity' ? Math.min(1, x) : x) : (0, value_ts_1.isDim)(x) ? [x[0], Math.max(0, x[1])] : x));
    if (prop === 'z-index' || prop === 'order')
        return String(Math.round(r[0]));
    return (0, resolve_ts_1.text)(r);
}
const smooth = (a, b) => { const x = parse(a), y = parse(b); return a !== 'auto' && b !== 'auto' && (tokens(pad('', x), pad('', y), 0.5) !== null || SPECIAL.test(a + b)); };
const SPECIAL = /^(none)?(matrix|translate|rotate|scale|skew|perspective|blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia)|rgba?\([^)]*\) -?[\d.]+px|-?[\d.]+px -?[\d.]+px/;
function pad(prop, v) {
    if (prop === 'translate')
        return v[0] === 'none' ? [['px', 0], ['px', 0]] : v.length === 1 ? [v[0], ['px', 0]] : v;
    if (prop === 'scale')
        return v[0] === 'none' ? [1, 1] : v.length === 1 ? [v[0], v[0]] : v;
    if (prop === 'rotate')
        return v[0] === 'none' ? [['deg', 0]] : v;
    return v;
}
const mixNumber = (a, b, t) => a + (b - a) * t;
function tokens(a, b, t) {
    if (a.length !== b.length)
        return null;
    const out = [];
    for (let i = 0; i < a.length; i++) {
        const v = token(a[i], b[i], t);
        if (v === null)
            return null;
        out.push(v);
    }
    return out;
}
function token(a, b, t) {
    if (typeof a === 'number' && typeof b === 'number')
        return mixNumber(a, b, t);
    if (typeof a === 'string' && a === b)
        return a;
    if ((0, value_ts_1.isDim)(a) && (0, value_ts_1.isDim)(b) && a[0] === b[0])
        return [a[0], mixNumber(a[1], b[1], t)];
    const x = (0, value_ts_1.color)(a, 0, SCRATCH), y = (0, value_ts_1.color)(b, 0, SCRATCH);
    if (!Number.isNaN(x) && !Number.isNaN(y))
        return { c: (0, value_ts_1.blend)(y, x, Math.max(0, Math.min(1, t))) };
    if ((0, value_ts_1.isColorTok)(a) || (0, value_ts_1.isColorTok)(b))
        return null;
    const p = (0, value_ts_1.measure)(a, SCRATCH), q = (0, value_ts_1.measure)(b, SCRATCH);
    if (p !== null && q !== null && !((0, value_ts_1.isDim)(a) && /^(deg|ms|fr)$/.test(a[0])) && !((0, value_ts_1.isDim)(b) && /^(deg|ms|fr)$/.test(b[0]))) {
        if ((0, value_ts_1.plain)(p) !== (0, value_ts_1.plain)(q) || !(0, value_ts_1.plain)(p) || !(0, value_ts_1.plain)(q))
            return (0, runtime_ts_1.lenToTok)((0, value_ts_1.add)((0, value_ts_1.scale)(p, 1 - t), (0, value_ts_1.scale)(q, t)));
        return ['px', mixNumber(p, q, t)];
    }
    if ((0, value_ts_1.isFn)(a) && (0, value_ts_1.isFn)(b) && a.f === b.f) {
        const v = tokens(a.a, b.a, t);
        return v && { f: a.f, a: v };
    }
    return null;
}
function layered(prop, a, b, t) {
    const shadow = prop.endsWith('shadow'), list = (v) => v[0] === 'none' ? [] : shadow ? (0, value_ts_1.split)(v).map(order) : v.map(x => [x]);
    const x = list(a), y = list(b), out = [];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const p = x[i] ?? neutral(y[i]), q = y[i] ?? neutral(x[i]), v = tokens(p, q, t);
        if (!v)
            return null;
        if (shadow && i)
            out.push(',');
        out.push(...v);
    }
    return out;
}
function order(layer) {
    const n = layer.filter(t => (0, value_ts_1.isDim)(t) || t === 0), c = layer.find(t => !n.includes(t) && t !== 'inset') ?? 'currentcolor';
    while (n.length < 4)
        n.push(['px', 0]);
    return [c, ...n.map(x => x === 0 ? ['px', 0] : x), ...(layer.includes('inset') ? ['inset'] : [])];
}
function neutral(layer) {
    return layer.map(t => {
        if (!(0, value_ts_1.isFn)(t))
            return (0, value_ts_1.isDim)(t) ? [t[0], 0] : (0, value_ts_1.isColorTok)(t) ? { c: 0 } : t === 'inset' ? t : { c: 0 };
        if (!Number.isNaN((0, value_ts_1.color)(t, 0, SCRATCH)))
            return { c: 0 };
        if (t.f === 'drop-shadow')
            return { f: t.f, a: neutral(t.a) };
        const one = /^(brightness|contrast|saturate|opacity)$/.test(t.f);
        return { f: t.f, a: t.a.map(x => (0, value_ts_1.isDim)(x) ? [x[0], one && x[0] === '%' ? 100 : 0] : (0, value_ts_1.isFn)(x) ? x : one ? 1 : 0) };
    });
}
const ONES = /^(scale|matrix)/;
function transformBetween(a, b, t) {
    const none = (v, like) => v[0] !== 'none' ? v : like.map(f => (0, value_ts_1.isFn)(f) ? { f: f.f, a: f.f === 'matrix' ? (0, value_ts_1.tokenize)('1,0,0,1,0,0') : f.f === 'rotate3d' ? f.a.map(x => (0, value_ts_1.isDim)(x) ? [x[0], 0] : x) : f.a.map(x => x === ',' ? x : ONES.test(f.f) ? 1 : (0, value_ts_1.isDim)(x) ? [x[0], 0] : 0) } : f);
    const x = none(a, b), y = none(b, a);
    if (x.length === y.length && x.every((f, i) => (0, value_ts_1.isFn)(f) && (0, value_ts_1.isFn)(y[i]) && f.f === y[i].f)) {
        const out = x.map((f, i) => (0, resolve_ts_1.text)([f]) === (0, resolve_ts_1.text)([y[i]]) ? f : (0, value_ts_1.isFn)(f) && f.f.startsWith('matrix') ? matrices([f], [y[i]], t)?.[0] ?? null : token(f, y[i], t));
        return out.includes(null) ? null : out;
    }
    return matrices(x, y, t);
}
function matrices(x, y, t) {
    if (/%/.test((0, resolve_ts_1.text)(x) + (0, resolve_ts_1.text)(y)))
        return null;
    const m = (v) => (0, resolve_ts_1.toMatrix)((0, style_ts_1.transforms)({ transform: v }, k => (0, value_ts_1.measure)(k, SCRATCH), (k, p = 1) => (0, value_ts_1.length)(k, { ...SCRATCH, pct: p })), { width: 0, height: 0 });
    const p = parts2d(m(x)), q = parts2d(m(y));
    if (!p || !q)
        return null;
    if (Math.abs(p[4] - q[4]) > 180) {
        if (p[4] > q[4])
            p[4] -= 360;
        else
            q[4] -= 360;
    }
    const [tx, ty, sx, sy, r, k] = p.map((v, i) => mixNumber(v, q[i], t));
    return (0, value_ts_1.tokenize)((0, resolve_ts_1.matrixString)((0, resolve_ts_1.toMatrix)([['translate', tx, ty, 0], ['rotate', r, 0, 0, 1], ['skew', k, 0], ['scale', sx, sy, 1]], { width: 0, height: 0 })));
}
function parts2d(m) {
    if ([2, 3, 6, 7, 8, 9, 11, 14].some(i => Math.abs(m[i]) > 1e-9))
        return null;
    const [a, b, , , c, d] = m, sx = Math.hypot(a, b), det = a * d - b * c;
    if (!sx || !det)
        return null;
    return [m[12], m[13], sx, det / sx, Math.atan2(b, a) * 180 / Math.PI, Math.atan((a * c + b * d) / det) * 180 / Math.PI];
}
function easing(css) {
    const word = { ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }[css];
    if (word)
        return bezier(word);
    if (css === 'step-start')
        return t => t > 0 ? 1 : 0;
    if (css === 'step-end')
        return t => t >= 1 ? 1 : 0;
    const f = parse(css)[0];
    if (!(0, value_ts_1.isFn)(f))
        return t => t;
    const args = (0, value_ts_1.split)(f.a);
    if (f.f === 'cubic-bezier')
        return bezier(args.map(a => (0, value_ts_1.length)(a[0], SCRATCH)));
    if (f.f === 'steps') {
        const n = args[0][0], how = args[1]?.[0] ?? 'end', start = how === 'start' || how === 'jump-start' || how === 'jump-both', jumps = how === 'jump-none' ? n - 1 : how === 'jump-both' ? n + 1 : n;
        return t => Math.max(0, Math.min(1, (Math.floor(Math.min(t, 1) * n + 1e-9) + (start ? 1 : 0)) / jumps));
    }
    if (f.f === 'linear') {
        const pts = [];
        for (const a of args) {
            const v = a.find(x => typeof x === 'number'), at = a.filter(value_ts_1.isDim).map(x => x[1] / 100);
            if (at.length)
                for (const p of at)
                    pts.push([p, v]);
            else
                pts.push([NaN, v]);
        }
        if (pts.length < 2)
            return t => t;
        if (Number.isNaN(pts[0][0]))
            pts[0][0] = 0;
        if (Number.isNaN(pts.at(-1)[0]))
            pts.at(-1)[0] = 1;
        for (let i = 1, last = 0; i < pts.length; i++)
            if (!Number.isNaN(pts[i][0])) {
                for (let k = last + 1; k < i; k++)
                    pts[k][0] = mixNumber(pts[last][0], pts[i][0], (k - last) / (i - last));
                last = i;
            }
        return t => {
            let i = pts.findIndex(p => p[0] > t);
            if (i < 0)
                i = pts.length - 1;
            if (i === 0)
                i = 1;
            const [a, b] = [pts[i - 1], pts[i]];
            return b[0] === a[0] ? b[1] : mixNumber(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
        };
    }
    return t => t;
}
function bezier([x1, y1, x2, y2]) {
    const at = (a, b, s) => ((1 + 3 * a - 3 * b) * s + 3 * b - 6 * a) * s * s + 3 * a * s;
    return x => {
        if (x <= 0)
            return x1 ? x * y1 / x1 : 0;
        if (x >= 1)
            return 1;
        let lo = 0, hi = 1;
        for (let i = 0; i < 30; i++) {
            const s = (lo + hi) / 2;
            if (at(x1, x2, s) < x)
                lo = s;
            else
                hi = s;
        }
        return at(y1, y2, (lo + hi) / 2);
    };
}
function override(c, style) {
    const cx = (0, runtime_ts_1.contextOf)(c), raw = { ...c.raw }, inh = Object.assign(Object.create(null), c.inh);
    const next = Object.assign(new runtime_ts_1.Computed(), c, { raw, inh, kids: null, styled: null, out: null, id: 0 });
    for (const k in style) {
        const toks = parse(style[k]);
        if (k.startsWith('--')) {
            next.vars = Object.assign(Object.create(null), next.vars, { [k]: toks });
            continue;
        }
        (0, props_ts_1.expand)(k, toks, (l, t) => {
            l = (0, props_ts_1.physical)(l, c.rtl);
            if (l === 'color') {
                const v = (0, value_ts_1.color)(t[0], c.fg, cx);
                if (!Number.isNaN(v))
                    next.fg = v;
            }
            if (l === 'font-size')
                next.fs = (0, value_ts_1.length)(t[0], cx) || c.fs;
            if (l === 'line-height')
                next.lh = t[0] === 'normal' ? 0 : (0, value_ts_1.length)(t[0], { ...cx, pct: next.fs }) * (typeof t[0] === 'number' ? next.fs : 1);
            if (l === 'display')
                next.display = t[0];
            ((0, props_ts_1.inherits)(l) ? inh : raw)[l] = t;
        });
    }
    return next;
}
function transformList(c, style) {
    const cx = (0, runtime_ts_1.contextOf)(c), raw = { ...c.raw };
    for (const k of ['transform', 'translate', 'rotate', 'scale'])
        if (k in style)
            raw[k] = parse(style[k]);
    return (0, style_ts_1.transforms)(raw, t => (0, value_ts_1.measure)(t, cx), (t, p = 1) => (0, value_ts_1.length)(t, { ...cx, pct: p }));
}
},
"css/src/next/resolve.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.matrixString = exports.number = void 0;
exports.colorText = colorText;
exports.text = text;
exports.resolved = resolved;
exports.value = value;
exports.place = place;
exports.multiply = multiply;
exports.toMatrix = toMatrix;
exports.matrix = matrix;
const runtime_ts_1 = require("css/src/next/runtime.ts");
const props_ts_1 = require("css/src/next/props.ts");
const style_ts_1 = require("css/src/next/style.ts");
const value_ts_1 = require("css/src/next/value.ts");
const number = (n) => Number.isNaN(n) ? 'NaN' : String(+(Math.abs(n) >= 1e6 ? n.toFixed(0) : n.toPrecision(6))).replace(/^-0$/, '0').replace(/e([+-])(\d)$/, 'e$10$2');
exports.number = number;
function colorText(c) {
    const [r, g, b, a] = (0, value_ts_1.channels)(c);
    if (a === 1)
        return `rgb(${r}, ${g}, ${b})`;
    const two = Math.round(a * 100) / 100;
    return `rgba(${r}, ${g}, ${b}, ${Math.round(two * 255) === (c & 255) ? two : Math.round(a * 1000) / 1000})`;
}
const TIGHT = /^(,|\)|\])$/;
function text(toks) {
    let out = '';
    toks.forEach((t, i) => { out += (i && !TIGHT.test(t) && toks[i - 1] !== '[' ? ' ' : '') + one(t); });
    return out;
}
const CAMEL = Object.fromEntries('translateX translateY translateZ scaleX scaleY scaleZ rotateX rotateY rotateZ skewX skewY'.split(' ').map(n => [n.toLowerCase(), n]));
function one(t) {
    if (typeof t === 'number')
        return (0, exports.number)(t);
    if (typeof t === 'string')
        return t[0] === '"' ? `"${t.slice(1).replace(/["\\]/g, '\\$&')}"` : t;
    if ((0, value_ts_1.isDim)(t))
        return t[0] === 'ms' ? (0, exports.number)(t[1] / 1000) + 's' : (0, exports.number)(t[1]) + t[0];
    if ((0, value_ts_1.isColorTok)(t))
        return colorText(t.c);
    if ((0, value_ts_1.isFn)(t))
        return t.f === 'url' ? `url("${String(t.a[0]).slice(1)}")` : `${CAMEL[t.f] ?? t.f}(${text(t.a)})`;
    return `var(${t.v}${t.d ? ', ' + text(t.d) : ''})`;
}
const NAMES = /^(animation-name|font-family|content|will-change|transition-property|container-name|cursor)$/;
const SIDES = ['top', 'right', 'bottom', 'left'];
function resolved(c, prop, rect) {
    if (prop.startsWith('--'))
        return c.vars[prop] ? text(c.vars[prop]) : '';
    const name = (0, props_ts_1.known)(prop);
    if (!name)
        return '';
    if (name in props_ts_1.SHORTHANDS)
        return shorthand(c, name, rect);
    const cx = c.cx, toks = value(c, name);
    const px = (v) => (0, exports.number)(v) + 'px';
    if (name === 'display')
        return c.display;
    if (name === 'color')
        return colorText(c.fg);
    if (name === 'font-size')
        return px(c.fs);
    if (name === 'line-height')
        return toks[0] === 'normal' ? 'normal' : px(c.lh);
    if (name === 'direction')
        return c.rtl ? 'rtl' : 'ltr';
    if (rect) {
        if (name === 'width' || name === 'height') {
            if (c.display !== 'inline')
                return px(content(c, name, rect));
        }
        else if (/^padding-/.test(name))
            return px(used(toks[0], cx, rect.width));
        else if (name === 'transform-origin' || name === 'perspective-origin') {
            const p = place(toks, cx);
            return [px((0, value_ts_1.resolve)(p[0], rect.width)), px((0, value_ts_1.resolve)(p[1], rect.height)), ...(toks[2] !== undefined && (0, value_ts_1.length)(toks[2], cx) ? [px((0, value_ts_1.length)(toks[2], cx))] : [])].join(' ');
        }
        else if (SIDES.includes(name) && rect[name] !== undefined)
            return px(rect[name]);
    }
    if (/^border-.*-width$|^outline-width$|^column-rule-width$/.test(name)) {
        const st = value(c, name.replace('width', 'style'))[0];
        return st === 'none' || st === 'hidden' ? '0px' : px((0, style_ts_1.lineWidth)(toks[0], t => (0, value_ts_1.length)(t, cx)));
    }
    if (name === 'overflow-x' || name === 'overflow-y')
        return (0, style_ts_1.overflow)(c.raw)[name === 'overflow-x' ? 0 : 1];
    if (name === 'transform')
        return matrixText(c, rect);
    if (name === 'box-shadow' || name === 'text-shadow')
        return toks[0] === 'none' ? 'none' : (0, value_ts_1.split)(toks).map(l => shadow(l, name === 'box-shadow', c)).join(', ');
    if (name === 'filter' || name === 'backdrop-filter')
        return toks.map(t => (0, value_ts_1.isFn)(t) && t.f === 'drop-shadow' ? `drop-shadow(${shadow(t.a, false, c)})` : (0, value_ts_1.isFn)(t) ? `${t.f}(${t.a.map(a => (0, value_ts_1.isDim)(a) && a[0] === '%' ? (0, exports.number)(a[1] / 100) : one(a)).join(' ')})` : one(t)).join(' ');
    if (name === 'font-family')
        return (0, value_ts_1.split)(toks).map(f => f.map(x => typeof x === 'string' && x[0] === '"' && /^"(-?[a-z_][\w-]*)$/i.test(x) ? x.slice(1) : one(x)).join(' ')).join(', ');
    if (name === 'text-align' && toks[0] === 'match-parent')
        return 'start';
    if (/^(opacity|scale|.*-opacity)$/.test(name))
        return toks.map(t => (0, value_ts_1.isDim)(t) && t[0] === '%' ? (0, exports.number)(t[1] / 100) : one(t)).join(' ');
    if (name === 'aspect-ratio')
        return toks.map(one).join(' ');
    if (/^border-.*-radius$/.test(name) && toks.length === 2 && one(toks[0]) === one(toks[1]))
        return one(toks[0]);
    if (name === 'object-position' || name === 'background-position' || name === 'mask-position')
        return (0, value_ts_1.split)(toks).map(p => place(p, cx).map(lenText).join(' ')).join(', ');
    if (/-image$/.test(name))
        return toks.map((t, i) => (i && t !== ',' ? ' ' : '') + ((0, value_ts_1.isFn)(t) ? gradient(t) : one(t))).join('');
    if (props_ts_1.LONGHANDS.get(name).types.has('L'))
        return text(toks.map(t => t === 0 ? ['px', 0] : t));
    return text(toks);
}
function value(c, name) {
    const own = (0, props_ts_1.inherits)(name) ? c.inh[name] : c.raw[name];
    const toks = own ?? props_ts_1.LONGHANDS.get(name).initial;
    return NAMES.test(name) ? toks : (0, runtime_ts_1.compute_)(toks, c.cx, c.fg);
}
const lenText = (v) => (0, value_ts_1.plain)(v) ? (0, exports.number)(v) + 'px' : typeof v[0] === 'string' ? `${v[0]}(${v.slice(1).map(lenText).join(', ')})`
    : v[0] === 0 ? (0, exports.number)(v[1]) + '%' : `calc(${(0, exports.number)(v[1])}% ${v[0] < 0 ? '-' : '+'} ${(0, exports.number)(Math.abs(v[0]))}px)`;
const used = (t, cx, full) => (0, value_ts_1.length)(t, { ...cx, pct: full }) || 0;
function content(c, name, rect) {
    if (value(c, 'box-sizing')[0] === 'border-box')
        return rect[name];
    const sides = name === 'width' ? ['left', 'right'] : ['top', 'bottom'];
    return Math.max(0, rect[name] - sides.reduce((n, s) => n + parseFloat(resolved(c, 'padding-' + s, rect)) + parseFloat(resolved(c, `border-${s}-width`)), 0));
}
function shadow(layer, spread, c) {
    const cx = c.cx, n = layer.map(t => (0, value_ts_1.length)(t, cx)).filter(x => !Number.isNaN(x)), col = layer.find(t => t !== 'inset' && Number.isNaN((0, value_ts_1.length)(t, cx)));
    const v = (0, value_ts_1.color)(col ?? 'currentcolor', c.fg, cx);
    return [colorText(Number.isNaN(v) ? 0 : v), ...[0, 1, 2, 3].slice(0, spread ? 4 : 3).map(i => (0, exports.number)(n[i] ?? 0) + 'px'), ...(layer.includes('inset') ? ['inset'] : [])].join(' ');
}
function gradient(t) {
    if (t.f === 'url')
        return one(t);
    const args = (0, value_ts_1.split)(t.a).map(a => a.filter((x, i) => !(x === 'in' || a[i - 1] === 'in')));
    const head = args[0].join() === 'to,bottom' || !args[0].length || (0, value_ts_1.isDim)(args[0][0]) && args[0][0][0] === 'deg' && args[0][0][1] === 180 && args[0].length === 1 ? args.slice(1) : args;
    return `${t.f}(${head.map(text).join(', ')})`;
}
const PLACE = { left: 0, top: 0, center: 50, right: 100, bottom: 100 };
function place(toks, cx) {
    const v = (t) => typeof t === 'string' ? [0, PLACE[t] ?? 0] : (0, value_ts_1.isDim)(t) && t[0] === '%' ? [0, t[1]] : (0, value_ts_1.measure)(t, cx) ?? 0;
    if (toks.length === 4) {
        const edge = (k, t) => { const l = v(t); return PLACE[k] === 100 ? (0, value_ts_1.plain)(l) ? [-l, 100] : [-l[0], 100 - l[1]] : l; };
        const [a, b, d, e] = toks, first = edge(a, b), second = edge(d, e);
        return a === 'top' || a === 'bottom' ? [second, first] : [first, second];
    }
    const [a, b = 'center'] = toks;
    return a === 'top' || a === 'bottom' || b === 'left' || b === 'right' ? [v(b), v(a)] : [v(a), v(b)];
}
function shorthand(c, name, rect) {
    const longs = props_ts_1.SHORTHANDS[name].map(l => l.replace('>', '')), v = longs.map(l => resolved(c, l, rect));
    const same = v.every(x => x === v[0]);
    if (/^(border(-(top|right|bottom|left|inline|block)(-start|-end)?)?|outline|column-rule)$/.test(name)) {
        const third = v.length / 3, [w, s, col] = [0, 1, 2].map(i => v.slice(i * third, (i + 1) * third));
        return [w, s, col].every(g => g.every(x => x === g[0])) ? (/^(outline|column)/.test(name) ? [col[0], s[0], w[0]] : [w[0], s[0], col[0]]).join(' ') : '';
    }
    if (name === 'white-space')
        return { 'collapse wrap': 'normal', 'collapse nowrap': 'nowrap', 'preserve nowrap': 'pre', 'preserve wrap': 'pre-wrap', 'preserve-breaks wrap': 'pre-line', 'break-spaces wrap': 'break-spaces' }[v.join(' ')] ?? v.join(' ');
    if (longs.length === 1)
        return v[0];
    if (longs.length === 2)
        return same ? v[0] : v.join(' ');
    if (name === 'border-radius' || longs.length === 4 && /^(margin|padding|inset|scroll|border-(width|style|color))/.test(name)) {
        if (same)
            return v[0];
        if (v[1] !== v[3])
            return v.join(' ');
        return v[0] === v[2] ? `${v[0]} ${v[1]}` : v.slice(0, 3).join(' ');
    }
    if (name === 'grid-area' || /^grid-(row|column)$/.test(name))
        return v.join(' / ');
    if (name === 'text-decoration')
        return [v[0], ...(v[3] === 'auto' ? [] : [v[3]]), ...(v[1] === 'solid' ? [] : [v[1]]), ...(v[2] === colorText(c.fg) ? [] : [v[2]])].join(' ');
    if (name === 'flex')
        return v.join(' ');
    if (name === 'font')
        return [v[0], v[2], v[4]].filter(x => x !== 'normal' && x !== '400').join(' ') + (v[5] === 'normal' ? '' : ' / ' + v[5]) + ' ' + v[6];
    if (name === 'transition')
        return split2(v[0]).map((p, i) => [p, ...[1, 2, 3].map(k => split2(v[k])[i % split2(v[k]).length])].filter((x, k) => !(k === 2 && x === 'ease' || k === 3 && x === '0s' || k === 1 && x === '0s' && false)).join(' ')).join(', ');
    if (name === 'background')
        return [v[7], v[0], v[3], v[4], v[1] + ' / ' + v[2], v[5], v[6]].join(' ');
    return v.join(' ');
}
const split2 = (s) => s.split(/,\s*(?![^(]*\))/);
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const exact = (n) => Math.abs(n) < 1e-15 ? 0 : n;
function multiply(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++)
            o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
}
function toMatrix(list, box) {
    let m = IDENTITY;
    for (const t of list) {
        const n = IDENTITY.slice(), rad = Math.PI / 180;
        switch (t[0]) {
            case 'translate':
                n[12] = (0, value_ts_1.resolve)(t[1], box.width);
                n[13] = (0, value_ts_1.resolve)(t[2], box.height);
                n[14] = t[3];
                break;
            case 'scale':
                n[0] = t[1];
                n[5] = t[2];
                n[10] = t[3];
                break;
            case 'skew':
                n[4] = Math.tan(t[1] * rad);
                n[1] = Math.tan(t[2] * rad);
                break;
            case 'perspective':
                if (t[1] > 0)
                    n[11] = -1 / Math.max(1, t[1]);
                break;
            case 'matrix': {
                const v = t.slice(1);
                if (v.length === 6) {
                    n[0] = v[0];
                    n[1] = v[1];
                    n[4] = v[2];
                    n[5] = v[3];
                    n[12] = v[4];
                    n[13] = v[5];
                }
                else
                    v.forEach((x, i) => { n[i] = x; });
                break;
            }
            case 'rotate': {
                const [, deg, ax, ay, az] = t, d = Math.hypot(ax, ay, az);
                if (!d)
                    break;
                const x = ax / d, y = ay / d, z = az / d, s = exact(Math.sin(deg * rad)), c = exact(Math.cos(deg * rad)), k = 1 - c;
                n[0] = x * x * k + c;
                n[1] = y * x * k + z * s;
                n[2] = z * x * k - y * s;
                n[4] = x * y * k - z * s;
                n[5] = y * y * k + c;
                n[6] = z * y * k + x * s;
                n[8] = x * z * k + y * s;
                n[9] = y * z * k - x * s;
                n[10] = z * z * k + c;
            }
        }
        m = multiply(m, n);
    }
    return m;
}
const matrixString = (m) => [2, 3, 6, 7, 8, 9, 11, 14].every(i => Math.abs(m[i]) < 1e-9) && Math.abs(m[10] - 1) < 1e-9 && Math.abs(m[15] - 1) < 1e-9
    ? `matrix(${[0, 1, 4, 5, 12, 13].map(i => (0, exports.number)(m[i])).join(', ')})` : `matrix3d(${m.map(exports.number).join(', ')})`;
exports.matrixString = matrixString;
function matrixText(c, rect) {
    const t = c.raw.transform;
    if (!t || t[0] === 'none')
        return 'none';
    const cx = c.cx;
    return (0, exports.matrixString)(toMatrix((0, style_ts_1.transforms)({ transform: t }, x => (0, value_ts_1.measure)(x, cx), (x, p = 1) => (0, value_ts_1.length)(x, { ...cx, pct: p })), rect ?? { width: 0, height: 0 }));
}
function matrix(c, box) {
    const cx = c.cx;
    return toMatrix((0, style_ts_1.transforms)(c.raw, x => (0, value_ts_1.measure)(x, cx), (x, p = 1) => (0, value_ts_1.length)(x, { ...cx, pct: p })), box);
}
},
"css/src/next/cssom.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.CSS = exports.MediaQueryList = exports.CSSStyleSheet = exports.CSSKeyframesRule = exports.CSSKeyframeRule = exports.CSSFontFaceRule = exports.CSSStyleRule = exports.CSSPropertyRule = exports.CSSImportRule = exports.CSSLayerStatementRule = exports.CSSLayerBlockRule = exports.CSSContainerRule = exports.CSSSupportsRule = exports.CSSMediaRule = exports.CSSConditionRule = exports.CSSGroupingRule = exports.CSSRule = exports.MediaList = exports.CSSStyleDeclaration = void 0;
const parse_ts_1 = require("css/src/next/parse.ts");
const props_ts_1 = require("css/src/next/props.ts");
const resolve_ts_1 = require("css/src/next/resolve.ts");
const runtime_ts_1 = require("css/src/next/runtime.ts");
const fail = (name, message) => { throw typeof DOMException === 'function' ? new DOMException(message, name) : Object.assign(new Error(message), { name }); };
const kebabs = new Map();
const kebab = (p) => {
    let k = kebabs.get(p);
    if (k === undefined)
        kebabs.set(p, k = p === 'cssFloat' ? 'float' : p.startsWith('--') || p.includes('-') ? p : p.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).replace(/^(webkit|moz|ms)-/, '-$1-'));
    return k;
};
class CSSStyleDeclaration {
    _map = new Map();
    _changed;
    _rule;
    _text = '';
    _lists = null;
    constructor(css = '', changed = () => { }, rule = null) {
        this._changed = changed;
        this._rule = rule;
        this._load(css);
        return new Proxy(this, HANDLER);
    }
    _load(css) { this._map.clear(); for (const d of (0, parse_ts_1.parseRules)(css, true))
        if ((0, parse_ts_1.isDecl)(d))
            this._put(d); this._drop(); }
    _drop() { this._text = null; this._lists = null; }
    _put([name, value, important]) {
        const decls = [];
        if (!value.trim() && !name.startsWith('--') || !(0, parse_ts_1.compileDecl)([name, value, important], decls) || !decls.length)
            return false;
        const pending = decls[0].length === 3;
        for (const d of decls) {
            const names = pending ? (0, props_ts_1.longhands)(d[0]) : [d[0].replace('>', '')];
            if (pending && names.length > 1)
                for (const n of names)
                    this._map.delete(n.replace('>', ''));
            const key = pending ? d[0] : names[0];
            if (pending || d[0][0] === '>' || [...this._map.values()].some(v => v.decls[0].length === 3))
                this._map.delete(key);
            this._map.set(key, { value: d[0].startsWith('--') || pending ? value.trim() : (0, resolve_ts_1.text)(d[1]), important, decls: [d] });
        }
        return true;
    }
    get _key() { return this._map.size ? '\n' + this.cssText : ''; }
    _split() {
        if (!this._lists) {
            this._lists = { n: [], i: [] };
            for (const v of this._map.values())
                (v.important ? this._lists.i : this._lists.n).push(...v.decls);
        }
        return this._lists;
    }
    get _normal() { return this._split().n; }
    get _important() { return this._split().i; }
    get cssText() { return this._text ??= serialize(this); }
    set cssText(css) { this._load(String(css)); this._changed(); }
    get length() { return this._map.size; }
    get parentRule() { return this._rule; }
    item(i) { return [...this._map.keys()][i] ?? ''; }
    getPropertyValue(name) {
        const k = (0, props_ts_1.known)(name);
        const own = this._map.get(k);
        if (own)
            return own.value;
        const longs = props_ts_1.SHORTHANDS[k];
        if (!longs)
            return '';
        const v = longs.map(l => this._map.get(l.replace('>', '')));
        return v.every(x => x) && v.every(x => x.important === v[0].important) ? join(k, v.map(x => x.value)) : '';
    }
    getPropertyPriority(name) {
        const k = (0, props_ts_1.known)(name), v = [k, ...(props_ts_1.SHORTHANDS[k] ?? [])].map(l => this._map.get(l.replace('>', ''))).find(Boolean);
        return v?.important ? 'important' : '';
    }
    setProperty(name, value, priority = '') {
        const v = value === null || value === undefined ? '' : String(value);
        if (!v.trim() && !(name.startsWith('--') && v)) {
            this.removeProperty(name);
            return;
        }
        if (priority && priority.toLowerCase() !== 'important')
            return;
        const before = this._text;
        if (this._put([name.startsWith('--') ? name : name.toLowerCase(), v, !!priority])) {
            this._drop();
            if (this.cssText !== before)
                this._changed();
        }
    }
    removeProperty(name) {
        const old = this.getPropertyValue(name), k = (0, props_ts_1.known)(name);
        let hit = this._map.delete(k);
        for (const l of (0, props_ts_1.longhands)(k))
            hit = this._map.delete(l.replace('>', '')) || hit;
        if (hit) {
            this._drop();
            this._changed();
        }
        return old;
    }
    [Symbol.iterator]() { return this._map.keys(); }
}
exports.CSSStyleDeclaration = CSSStyleDeclaration;
const HANDLER = {
    get(t, p) {
        if (typeof p === 'symbol' || p in t)
            return Reflect.get(t, p);
        if (/^\d+$/.test(p))
            return t.item(+p) || undefined;
        return (0, props_ts_1.known)(kebab(p)) ? t.getPropertyValue(kebab(p)) : undefined;
    },
    set(t, p, v) {
        if (typeof p === 'symbol' || p in t)
            return Reflect.set(t, p, v);
        if ((0, props_ts_1.known)(kebab(p)) && !p.startsWith('--'))
            t.setProperty(kebab(p), v);
        else
            t[p] = v;
        return true;
    },
    has: (t, p) => typeof p === 'string' && !p.startsWith('--') && (0, props_ts_1.known)(kebab(p)) !== '' || p in t,
    ownKeys: t => [...t._map.keys()].map((_, i) => String(i)),
    getOwnPropertyDescriptor: (t, p) => typeof p === 'string' && /^\d+$/.test(p) && +p < t._map.size ? { value: t.item(+p), enumerable: true, configurable: true } : undefined,
};
function join(name, v) {
    if (v.every(x => x === v[0]) && (props_ts_1.WIDE.has(v[0]) || v.length === 2 || v.length === 4 && /^(margin|padding|inset|border|scroll|overscroll)/.test(name)))
        return v[0];
    if (v.length === 4 && /^(margin|padding|inset|scroll|border-(width|style|color|radius))/.test(name))
        return v[1] !== v[3] ? v.join(' ') : v[0] !== v[2] ? v.slice(0, 3).join(' ') : `${v[0]} ${v[1]}`;
    if (v.length === 12) {
        const g = [0, 4, 8].map(i => v.slice(i, i + 4));
        return g.every(x => x.every(y => y === x[0])) ? g.map(x => x[0]).join(' ') : '';
    }
    return name.startsWith('grid-') ? v.join(' / ') : v.join(' ');
}
const JOINED = ['margin', 'padding', 'inset', 'border', 'border-width', 'border-style', 'border-color', 'border-radius', 'border-top', 'border-right', 'border-bottom', 'border-left', 'overflow', 'gap', 'flex', 'outline'];
function serialize(s) {
    const done = new Set(), out = [];
    for (const [name, v] of s._map) {
        if (done.has(name))
            continue;
        const short = JOINED.find(j => props_ts_1.SHORTHANDS[j].includes(name) && s.getPropertyValue(j) !== '');
        if (short)
            for (const l of props_ts_1.SHORTHANDS[short])
                done.add(l);
        out.push(`${short ?? name}: ${short ? s.getPropertyValue(short) : v.value}${v.important ? ' !important' : ''};`);
    }
    return out.join(' ');
}
class MediaList {
    _text;
    _changed;
    constructor(text, changed) { this._text = text; this._changed = changed; }
    get mediaText() { return this._text; }
    set mediaText(v) { this._text = v; this._changed(); }
    get length() { return this._text ? this._text.split(',').length : 0; }
    toString() { return this._text; }
}
exports.MediaList = MediaList;
class CSSRule {
    parentStyleSheet = null;
    parentRule = null;
    _raw;
    constructor(raw, sheet, parent) { this._raw = raw; this.parentStyleSheet = sheet; this.parentRule = parent; }
    get type() { return { '': 1, import: 3, media: 4, 'font-face': 5, page: 6, keyframes: 7, namespace: 10, supports: 12 }[this._raw.at.replace(/^-\w+-/, '')] ?? 0; }
    get cssText() { return print(this._raw); }
    _touch() { this.parentStyleSheet?._change(); }
}
exports.CSSRule = CSSRule;
class Grouping extends CSSRule {
    _rules = null;
    get cssRules() { return this._rules ??= (this._raw.body ?? []).filter(x => !(0, parse_ts_1.isDecl)(x)).map(x => wrap(x, this.parentStyleSheet, this)); }
    insertRule(css, index = 0) {
        const rules = this.cssRules;
        if (index > rules.length)
            fail('IndexSizeError', `The index ${index} is larger than the number of rules, ${rules.length}`);
        const r = single(css, true), at = rules[index];
        this._raw.body.splice(at ? this._raw.body.indexOf(at._raw) : this._raw.body.length, 0, r);
        rules.splice(index, 0, wrap(r, this.parentStyleSheet, this));
        this._touch();
        return index;
    }
    deleteRule(index) {
        const r = this.cssRules[index] ?? fail('IndexSizeError', `There is no rule at index ${index}`);
        this._raw.body.splice(this._raw.body.indexOf(r._raw), 1);
        this.cssRules.splice(index, 1);
        this._touch();
    }
}
class CSSGroupingRule extends Grouping {
}
exports.CSSGroupingRule = CSSGroupingRule;
class CSSConditionRule extends CSSGroupingRule {
    get conditionText() { return this._raw.prelude; }
}
exports.CSSConditionRule = CSSConditionRule;
class CSSMediaRule extends CSSConditionRule {
    get media() { return new MediaList(this._raw.prelude, () => { }); }
    get matches() { return true; }
}
exports.CSSMediaRule = CSSMediaRule;
class CSSSupportsRule extends CSSConditionRule {
}
exports.CSSSupportsRule = CSSSupportsRule;
class CSSContainerRule extends CSSConditionRule {
}
exports.CSSContainerRule = CSSContainerRule;
class CSSLayerBlockRule extends CSSGroupingRule {
    get name() { return this._raw.prelude; }
}
exports.CSSLayerBlockRule = CSSLayerBlockRule;
class CSSLayerStatementRule extends CSSRule {
    get nameList() { return this._raw.prelude.split(',').map(s => s.trim()); }
}
exports.CSSLayerStatementRule = CSSLayerStatementRule;
class CSSImportRule extends CSSRule {
}
exports.CSSImportRule = CSSImportRule;
class CSSPropertyRule extends CSSRule {
    get name() { return this._raw.prelude; }
}
exports.CSSPropertyRule = CSSPropertyRule;
const styled = (r) => {
    const s = new CSSStyleDeclaration((r._raw.body ?? []).filter(parse_ts_1.isDecl).map(printDecl).join(' '), () => {
        r._raw.body = [...(0, parse_ts_1.parseRules)(s.cssText, true), ...r._raw.body.filter(x => !(0, parse_ts_1.isDecl)(x))];
        r._touch();
    }, r);
    return s;
};
class CSSStyleRule extends Grouping {
    _style = null;
    get selectorText() { return this._raw.prelude; }
    set selectorText(v) { if ((0, parse_ts_1.parseSelectors)(v)) {
        this._raw.prelude = v;
        this._touch();
    } }
    get style() { return this._style ??= styled(this); }
    set style(v) { this.style.cssText = v; }
}
exports.CSSStyleRule = CSSStyleRule;
class CSSFontFaceRule extends CSSRule {
    get style() { return { getPropertyValue: (n) => this._raw.body.find(d => (0, parse_ts_1.isDecl)(d) && d[0] === n)?.[1] ?? '' }; }
}
exports.CSSFontFaceRule = CSSFontFaceRule;
class CSSKeyframeRule extends CSSRule {
    _style = null;
    get keyText() { return this._raw.prelude; }
    get style() { return this._style ??= styled(this); }
}
exports.CSSKeyframeRule = CSSKeyframeRule;
class CSSKeyframesRule extends CSSRule {
    _rules = null;
    get name() { return this._raw.prelude; }
    set name(v) { this._raw.prelude = v; this._touch(); }
    get cssRules() { return this._rules ??= (this._raw.body ?? []).filter(x => !(0, parse_ts_1.isDecl)(x)).map(x => new CSSKeyframeRule(x, this.parentStyleSheet, this)); }
    appendRule(css) { this._raw.body.push(...(0, parse_ts_1.parseRules)(`@keyframes x{${css}}`).flatMap(r => r.body)); this._rules = null; this._touch(); }
    findRule(key) { return this.cssRules.findLast(r => r.keyText === key) ?? null; }
}
exports.CSSKeyframesRule = CSSKeyframesRule;
const CLASSES = { '': CSSStyleRule, media: CSSMediaRule, supports: CSSSupportsRule, container: CSSContainerRule, layer: CSSLayerBlockRule, 'font-face': CSSFontFaceRule, keyframes: CSSKeyframesRule, import: CSSImportRule, property: CSSPropertyRule };
function wrap(raw, sheet, parent) {
    const name = raw.at.replace(/^-\w+-/, '');
    return new (name === 'layer' && !raw.body ? CSSLayerStatementRule : CLASSES[name] ?? CSSGroupingRule)(raw, sheet, parent);
}
const printDecl = (d) => `${d[0]}: ${d[1]}${d[2] ? ' !important' : ''};`;
function print(r) {
    const head = r.at ? `@${r.at}${r.prelude ? ' ' + r.prelude : ''}` : r.prelude;
    if (!r.body)
        return head + ';';
    const flat = r.body.every(parse_ts_1.isDecl);
    return flat ? `${head} { ${r.body.map(d => printDecl(d) + ' ').join('')}}` : `${head} {\n${r.body.map(x => '  ' + ((0, parse_ts_1.isDecl)(x) ? printDecl(x) : print(x))).join('\n')}\n}`;
}
function single(css, nested = false) {
    const rules = (0, parse_ts_1.parseRules)(css).filter(x => !(0, parse_ts_1.isDecl)(x)), r = rules[0];
    if (rules.length !== 1 || !r.at && !(0, parse_ts_1.parseSelectors)(r.prelude, nested ? [{ parts: [[['any']]], comb: [] }] : null))
        fail('SyntaxError', `Failed to parse the rule '${css.slice(0, 200)}'`);
    return r;
}
class CSSStyleSheet {
    type = 'text/css';
    href = null;
    title = null;
    parentStyleSheet = null;
    ownerRule = null;
    ownerNode = null;
    media;
    _raw = [];
    _rules = null;
    _off = false;
    _compiled = null;
    _listeners = new Set();
    constructor(options = {}) {
        this.media = new MediaList(String(options.media ?? ''), () => this._change());
        this._off = !!options.disabled;
    }
    _listen(f) { this._listeners.add(f); return () => { this._listeners.delete(f); }; }
    _change() { this._compiled = null; for (const f of this._listeners)
        f(this); }
    _sheet() {
        if (this._off || !this._raw.length)
            return null;
        return this._compiled ??= (0, parse_ts_1.compileRules)(this.media._text ? [{ at: 'media', prelude: this.media._text, body: this._raw }] : this._raw);
    }
    get disabled() { return this._off; }
    set disabled(v) { if (this._off !== !!v) {
        this._off = !!v;
        this._change();
    } }
    get cssRules() { return this._rules ??= this._raw.map(r => wrap(r, this, null)); }
    get rules() { return this.cssRules; }
    insertRule(css, index = 0) {
        if (index > this._raw.length)
            fail('IndexSizeError', `The index ${index} is larger than the number of rules, ${this._raw.length}`);
        const r = single(css);
        this._raw.splice(index, 0, r);
        this._rules?.splice(index, 0, wrap(r, this, null));
        this._change();
        return index;
    }
    deleteRule(index) {
        if (index < 0 || index >= this._raw.length)
            fail('IndexSizeError', `There is no rule at index ${index}`);
        this._raw.splice(index, 1);
        this._rules?.splice(index, 1);
        this._change();
    }
    addRule(selector, block, index = this._raw.length) { this.insertRule(`${selector}{${block}}`, index); return -1; }
    removeRule(index = 0) { this.deleteRule(index); }
    replaceSync(css) { this._raw = (0, parse_ts_1.parseRules)(css).filter(r => !(0, parse_ts_1.isDecl)(r)); this._rules = null; this._change(); }
    replace(css) { this.replaceSync(css); return Promise.resolve(this); }
}
exports.CSSStyleSheet = CSSStyleSheet;
class MediaQueryList {
    media;
    onchange = null;
    _env;
    _was;
    _handlers = new Set();
    constructor(query, env) { this.media = query.trim(); this._env = env; this._was = this.matches; }
    get matches() {
        const env = this._env(), cx = { fs: 16, rem: 16, vw: env.width, vh: env.height, pct: NaN, dark: env.dark, usedViewport: false };
        return (0, runtime_ts_1.evaluate)((0, parse_ts_1.parseMedia)(this.media), (n, op, v) => (0, runtime_ts_1.mediaFeature)(n, op, v, env, cx));
    }
    addEventListener(type, f) { if (type === 'change' && f)
        this._handlers.add(f); }
    removeEventListener(_, f) { this._handlers.delete(f); }
    addListener(f) { this.addEventListener('change', f); }
    removeListener(f) { this._handlers.delete(f); }
    _update() {
        const now = this.matches;
        if (now === this._was)
            return;
        this._was = now;
        const e = { type: 'change', matches: now, media: this.media, target: this, currentTarget: this };
        this.onchange?.(e);
        for (const f of [...this._handlers])
            typeof f === 'function' ? f.call(this, e) : f.handleEvent(e);
    }
}
exports.MediaQueryList = MediaQueryList;
exports.CSS = {
    supports(a, value) {
        if (value === undefined)
            return (0, parse_ts_1.supports)(a) || (0, parse_ts_1.supports)(`(${a})`);
        return !/!\s*important/i.test(value) && (0, parse_ts_1.compileDecl)([a.startsWith('--') ? a : a.toLowerCase(), value, false], []);
    },
    escape(s) {
        s = String(s);
        return [...s].map((c, i) => {
            const n = c.codePointAt(0);
            if (n === 0)
                return '\ufffd';
            if (n < 32 || n === 127 || /\d/.test(c) && (i === 0 || i === 1 && s[0] === '-'))
                return `\\${n.toString(16)} `;
            if (n >= 128 || /[\w-]/.test(c) && !(c === '-' && s.length === 1))
                return c;
            return '\\' + c;
        }).join('');
    },
};
},
"css/src/next/parse.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.emptySheet = exports.parseSheet = exports.isDecl = void 0;
exports.parseRules = parseRules;
exports.parseDecl = parseDecl;
exports.compileDecl = compileDecl;
exports.compileRules = compileRules;
exports.keyframes = keyframes;
exports.parseSelectors = parseSelectors;
exports.specificity = specificity;
exports.parseMedia = parseMedia;
exports.supports = supports;
const props_ts_1 = require("css/src/next/props.ts");
const S = __importStar(require("css/src/next/types.ts"));
const value_ts_1 = require("css/src/next/value.ts");
const isDecl = (x) => Array.isArray(x);
exports.isDecl = isDecl;
const SKIP = /[^{};"'()[\]\\/]+/y;
function parseRules(css, inStyle = false) {
    const top = [], stack = [{ list: top, style: inStyle }];
    let from = 0, depth = 0, i = 0, text = '';
    const take = (end) => { const t = (text + css.slice(from, end)).trim(); text = ''; from = end + 1; depth = 0; return t; };
    for (; i < css.length; i++) {
        SKIP.lastIndex = i;
        if (SKIP.test(css))
            i = SKIP.lastIndex;
        const ch = css[i], now = stack[stack.length - 1];
        if (ch === undefined)
            break;
        if (ch === '\\')
            i++;
        else if (ch === '/') {
            if (css[i + 1] !== '*')
                continue;
            text += css.slice(from, i) + ' ';
            i = css.indexOf('*/', i + 2) + 1;
            if (i === 0)
                i = css.length;
            from = i + 1;
        }
        else if (ch === '"' || ch === "'") {
            while (++i < css.length && css[i] !== ch)
                if (css[i] === '\\')
                    i++;
        }
        else if (ch === '(' && /url$/i.test(css.slice(i - 3, i)) && !/["']/.test(/\s*(.)/.exec(css.slice(i + 1, i + 9))?.[1] ?? ''))
            i = Math.max(i, css.indexOf(')', i));
        else if (ch === '(' || ch === '[')
            depth++;
        else if (ch === ')' || ch === ']')
            depth = Math.max(0, depth - 1);
        else if (ch === '{') {
            if (now.style && /^\s*--[\w-]+\s*:/.test(text + css.slice(from, i))) {
                for (let n = 1; n && ++i < css.length;)
                    n += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
                continue;
            }
            if (depth)
                continue;
            const prelude = take(i), at = /^@([\w-]+)/.exec(prelude), name = at ? at[1].toLowerCase() : '';
            const rule = { at: name, prelude: at ? prelude.slice(at[0].length).trim() : prelude, body: [] };
            now.list.push(rule);
            stack.push({ list: rule.body, style: name ? now.style || !/^(media|supports|layer|container|scope|starting-style|(-\w+-)?keyframes)$/.test(name) : true });
        }
        else if (ch === ';' && !depth || ch === '}') {
            statement(take(i), now);
            if (ch === '}' && stack.length > 1)
                stack.pop();
        }
    }
    statement(take(css.length), stack[stack.length - 1]);
    return top;
}
function statement(text, to) {
    if (!text)
        return;
    const at = /^@([\w-]+)/.exec(text);
    if (at)
        to.list.push({ at: at[1].toLowerCase(), prelude: text.slice(at[0].length).trim(), body: null });
    else if (to.style) {
        const d = parseDecl(text);
        if (d)
            to.list.push(d);
    }
}
function parseDecl(text) {
    const colon = text.indexOf(':'), name = text.slice(0, colon).trim();
    if (colon < 1 || !/^[-\w\\\u0080-\uffff]+$/.test(name))
        return null;
    const value = text.slice(colon + 1).trim(), bang = /\s*!\s*important$/i.exec(value);
    return [name.startsWith('--') ? (0, value_ts_1.unescape)(name) : name.toLowerCase(), bang ? value.slice(0, bang.index) : value, !!bang];
}
function compileDecl([name, value], out) {
    const prop = (0, props_ts_1.known)(name);
    if (!prop)
        return false;
    const toks = (0, value_ts_1.tokenize)(value);
    if (prop.startsWith('--'))
        out.push([prop, toks]);
    else if ((0, value_ts_1.hasVar)(toks))
        out.push([prop, toks, 1]);
    else
        return (0, props_ts_1.expand)(prop, toks, (l, t) => out.push([l, t]));
    return true;
}
const parseSheet = (css) => compileRules(parseRules(css));
exports.parseSheet = parseSheet;
const emptySheet = () => ({ layers: [], media: [], containers: [], blocks: [], rules: [], props: {}, frames: {}, fonts: [], imports: [] });
exports.emptySheet = emptySheet;
let anonymous = 0;
function compileRules(raw, sheet = (0, exports.emptySheet)()) {
    const conds = new Map();
    const layer = (path) => {
        for (let i = 1; i <= path.length; i++) {
            const name = path.slice(0, i).join('.');
            if (!sheet.layers.includes(name))
                sheet.layers.push(name);
        }
        return sheet.layers.indexOf(path.join('.'));
    };
    const block = (decls, sels, at) => {
        const b = { n: [], i: [] };
        for (const d of decls)
            compileDecl(d, d[2] ? b.i : b.n);
        if (!b.n.length && !b.i.length)
            return;
        let m = -1;
        if (at.media.length) {
            const c = at.media.length === 1 ? at.media[0] : ['and', ...at.media], key = JSON.stringify(c);
            m = conds.get(key) ?? -1;
            if (m < 0)
                conds.set(key, m = sheet.media.push(c) - 1);
        }
        const n = sheet.blocks.push(b) - 1, l = at.path.length ? layer(at.path) : -1;
        for (const { sel, pe } of sels) {
            const extra = {};
            if (pe)
                extra.pe = pe;
            if (at.container >= 0)
                extra.c = at.container;
            if (at.start)
                extra.start = 1;
            sheet.rules.push(pe || at.container >= 0 || at.start ? [sel, specificity(sel) + (pe ? 1 : 0), l, m, n, extra] : [sel, specificity(sel), l, m, n]);
        }
    };
    const walk = (list, at, sels) => {
        let decls = [];
        const flush = () => { if (decls.length && sels)
            block(decls, sels, at); decls = []; };
        for (const x of list) {
            if ((0, exports.isDecl)(x)) {
                decls.push(x);
                continue;
            }
            flush();
            const { prelude, body } = x, name = x.at.replace(/^-\w+-/, '');
            if (!name) {
                const own = parseSelectors(prelude, at.parent);
                if (own?.length)
                    walk(body, { ...at, parent: own.filter(p => !p.pe).map(p => p.sel) }, own);
            }
            else if (name === 'media') {
                const m = parseMedia(prelude);
                if (m !== false && body)
                    walk(body, m === true ? at : { ...at, media: [...at.media, m] }, sels);
            }
            else if (name === 'supports') {
                if (body && supports(prelude))
                    walk(body, at, sels);
            }
            else if (name === 'layer') {
                const names = prelude ? prelude.split(',').map(n => n.trim().split('.')) : [[`#${anonymous++}`]];
                if (!body)
                    for (const n of names)
                        layer([...at.path, ...n]);
                else {
                    const path = [...at.path, ...names[0]];
                    layer(path);
                    walk(body, { ...at, path }, sels);
                }
            }
            else if (name === 'container' && body) {
                const [, own = '', rest] = /^(?!not\b|style\b|scroll-state\b)([-\w\\\u0080-\uffff]+(?=\s|$))?\s*([^]*)$/.exec(prelude) ?? [, '', prelude];
                const cond = rest ? condition((0, value_ts_1.tokenize)(rest)) : true;
                const outer = at.container >= 0 ? sheet.containers[at.container] : null;
                walk(body, { ...at, container: sheet.containers.push({ name: (0, value_ts_1.unescape)(own), if: outer && outer.name === (0, value_ts_1.unescape)(own) ? ['and', outer.if, cond] : cond }) - 1 }, sels);
            }
            else if (name === 'starting-style' && body)
                walk(body, { ...at, start: true }, sels);
            else if (name === 'scope' && body) {
                const root = parseSelectors(/\(([^]*?)\)\s*(to\s*\(|$)/.exec(prelude)?.[1] ?? ':root', at.parent)?.map(p => p.sel) ?? [];
                walk(body, { ...at, parent: root.length ? [{ parts: [[['where', root]]], comb: [] }] : at.parent }, sels);
            }
            else if (name === 'keyframes' && body)
                sheet.frames[(0, value_ts_1.unescape)(prelude.replace(/^["']|["']$/g, ''))] = keyframes(body);
            else if (name === 'property' && body) {
                const d = descriptors(body), syntax = (d.syntax ?? '"*"').replace(/^["']|["']$/g, '');
                sheet.props[prelude] = [d.inherits !== 'false', d['initial-value'] === undefined ? null : (0, value_ts_1.tokenize)(d['initial-value']), syntax];
            }
            else if (name === 'font-face' && body)
                sheet.fonts.push(descriptors(body));
            else if (name === 'import')
                sheet.imports.push(prelude);
        }
        flush();
    };
    walk(raw, { path: [], media: [], container: -1, parent: null, start: false }, null);
    return sheet;
}
const descriptors = (body) => Object.fromEntries(body.filter(exports.isDecl).map(d => [d[0], d[1]]));
function keyframes(body) {
    const out = [];
    for (const r of body)
        if (!(0, exports.isDecl)(r) && r.body) {
            const decls = [];
            for (const d of r.body)
                if ((0, exports.isDecl)(d) && !d[2])
                    compileDecl(d, decls);
            for (const k of r.prelude.split(',')) {
                const t = k.trim().toLowerCase(), n = t === 'from' ? 0 : t === 'to' ? 100 : parseFloat(t);
                if (n >= 0 && n <= 100)
                    out.push([n / 100, decls]);
            }
        }
    return out.sort((a, b) => a[0] - b[0]);
}
function parseSelectors(text, parent = null) {
    const out = [];
    for (const part of splitTop(text)) {
        const p = parseSelector(part, parent, parent ? 'nested' : '');
        if (!p)
            return null;
        out.push(p);
    }
    return out;
}
function splitTop(text) {
    const out = [];
    let depth = 0, from = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '\\')
            i++;
        else if (c === '(' || c === '[')
            depth++;
        else if (c === ')' || c === ']')
            depth--;
        else if (c === '"' || c === "'") {
            while (++i < text.length && text[i] !== c)
                if (text[i] === '\\')
                    i++;
        }
        else if (c === ',' && !depth) {
            out.push(text.slice(from, i));
            from = i + 1;
        }
    }
    out.push(text.slice(from));
    return out.map(s => s.trim());
}
const NAME = /(?:[-\w\u0080-\uffff]|\\[\da-f]{1,6}\s?|\\[^])+/iy;
const PSEUDO_ELEMENT = /^(before|after|first-line|first-letter|placeholder|marker|selection|backdrop|file-selector-button|cue|part|slotted|details-content|view-transition.*|highlight|target-text|spelling-error|grammar-error|picker.*|checkmark|scroll-.*|column|-webkit-.*)$/;
const STATES = {
    hover: S.HOVER, active: S.ACTIVE, focus: S.FOCUS, 'focus-visible': S.FOCUS_VISIBLE, 'focus-within': S.FOCUS_WITHIN, checked: S.CHECKED, indeterminate: S.INDETERMINATE,
    'placeholder-shown': S.PLACEHOLDER_SHOWN, invalid: S.INVALID, 'user-invalid': S.INVALID, 'out-of-range': S.INVALID, open: S.OPEN, 'popover-open': S.OPEN, modal: S.OPEN, target: S.TARGET,
};
const NEVER = /^(visited|host-context|autofill|-webkit-autofill|fullscreen|state|future|past|playing|paused|picture-in-picture|blank|-webkit-.*|active-view-transition|has-slotted|target-within|current)$/;
const one = (...simple) => ({ parts: [simple], comb: [] });
const attr = (name) => ['attr', name, '', '', false];
const FIELDS = ['is', ['input', 'select', 'textarea', 'button', 'fieldset', 'option', 'optgroup'].map(t => one(['tag', t]))];
const INPUTS = ['is', ['input', 'select', 'textarea'].map(t => one(['tag', t]))];
function parseSelector(text, parent, mode) {
    let i = 0, pe = '', amp = false;
    const parts = [[]], comb = [];
    const name = () => { NAME.lastIndex = i; const m = NAME.exec(text); if (!m)
        return ''; i = NAME.lastIndex; return (0, value_ts_1.unescape)(m[0]); };
    const parens = () => {
        let depth = 0;
        const from = i + 1;
        for (; i < text.length; i++) {
            const c = text[i];
            if (c === '\\')
                i++;
            else if (c === '"' || c === "'") {
                while (++i < text.length && text[i] !== c)
                    if (text[i] === '\\')
                        i++;
            }
            else if (c === '(')
                depth++;
            else if (c === ')' && !--depth)
                return text.slice(from, i++);
        }
        return text.slice(from);
    };
    const list = (t, m) => splitTop(t).map(s => parseSelector(s, parent, m)).filter(p => p && !p.pe).map(p => p.sel);
    let started = false;
    while (i < text.length) {
        const now = parts[0], c = text[i];
        const gap = /^\s*([>+~]|\|\|)?\s*/.exec(text.slice(i))[0];
        if (gap) {
            i += gap.length;
            if (i >= text.length) {
                if (gap.trim())
                    return null;
                break;
            }
            const k = gap.trim() || ' ';
            if (!started && !now.length) {
                if (k === ' ')
                    continue;
                if (mode === 'relative')
                    now.push(['scope']);
                else if (mode === 'nested') {
                    now.push(...ref(parent));
                    amp = true;
                }
                else
                    return null;
            }
            parts.unshift([]);
            comb.unshift(k);
            started = true;
            continue;
        }
        if (pe && c !== ':')
            return null;
        started = true;
        if (c === '*') {
            i++;
            if (text[i] === '|')
                i++;
            else
                now.push(['any']);
        }
        else if (c === '|')
            i++;
        else if (c === '&') {
            i++;
            amp = true;
            now.push(...(parent ? ref(parent) : [['root']]));
        }
        else if (c === '.' || c === '#') {
            i++;
            const n = name();
            if (!n)
                return null;
            now.push([c === '.' ? 'class' : 'id', n]);
        }
        else if (c === '[') {
            const m = /^\[\s*(?:[\w*-]*\|)?((?:[-\w\u0080-\uffff:]|\\[^])+)\s*(?:([~|^$*]?=)\s*("(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|(?:[^\s\]\\]|\\[^])+)\s*([is])?\s*)?\]/i.exec(text.slice(i));
            if (!m)
                return null;
            i += m[0].length;
            const value = m[3] ? (0, value_ts_1.unescape)(m[3].replace(/^(["'])([^]*)\1$/, '$2')) : '';
            now.push(['attr', (0, value_ts_1.unescape)(m[1]).toLowerCase(), m[2] ?? '', value, m[4]?.toLowerCase() === 'i' || (m[1].toLowerCase() === 'type' && !m[4])]);
        }
        else if (c === ':') {
            const element = text[i + 1] === ':';
            i += element ? 2 : 1;
            const n = name().toLowerCase(), arg = text[i] === '(' ? parens() : null;
            if (!n)
                return null;
            if (element && n === 'slotted') {
                const inner = arg === null || pe ? null : parseSelector(arg.trim(), null, 'inner');
                if (!inner || inner.pe || inner.sel.comb.length)
                    return null;
                if (!now.length)
                    now.push(['any']);
                parts.unshift([...inner.sel.parts[0], ['slotted']]);
                comb.unshift('/');
                continue;
            }
            if (element || /^(before|after|first-line|first-letter)$/.test(n)) {
                if (!PSEUDO_ELEMENT.test(n) || pe)
                    return null;
                pe = n === '-webkit-input-placeholder' ? 'placeholder' : n === '-webkit-file-upload-button' ? 'file-selector-button' : n;
                continue;
            }
            if (pe) {
                now.push(['never']);
                continue;
            }
            if (n === 'is' || n === 'where' || n === 'not' || n === 'has' || n === 'matches' || n === '-webkit-any') {
                const inner = list(arg ?? '', n === 'has' ? 'relative' : 'inner');
                if (arg?.includes('&'))
                    amp = true;
                if (!inner.length && (n === 'not' || n === 'has'))
                    return null;
                if (n === 'is' && inner.length === 1 && inner[0].parts.length === 1)
                    now.push(...inner[0].parts[0]);
                else
                    now.push([n === 'matches' || n === '-webkit-any' ? 'is' : n, inner]);
            }
            else if (/^nth-/.test(n)) {
                const [, ab, of] = /^\s*(.*?)(?:\s+of\s+([^]*))?$/s.exec(arg ?? ''), v = anPlusB(ab);
                if (!v)
                    return null;
                now.push(['nth', v[0], v[1], n.includes('last'), n.endsWith('of-type'), ...(of ? [list(of, 'inner')] : [])]);
            }
            else if (/^(first|last|only)-(child|of-type)$/.test(n)) {
                const type = n.endsWith('type');
                if (!n.startsWith('last'))
                    now.push(['nth', 0, 1, false, type]);
                if (!n.startsWith('first'))
                    now.push(['nth', 0, 1, true, type]);
            }
            else if (n === 'host') {
                const inner = arg === null ? null : list(arg, 'inner');
                if (inner && !inner.length)
                    return null;
                now.push(inner ? ['host', inner] : ['host']);
            }
            else if (n in STATES)
                now.push(['state', STATES[n]]);
            else if (n === 'root' || n === 'empty' || n === 'scope')
                now.push(n === 'scope' && parent ? ref(parent)[0] : [n === 'scope' && mode !== 'relative' ? 'root' : n]);
            else if (n === 'disabled')
                now.push(FIELDS, attr('disabled'));
            else if (n === 'enabled')
                now.push(FIELDS, ['not', [one(attr('disabled'))]]);
            else if (n === 'required')
                now.push(attr('required'));
            else if (n === 'optional')
                now.push(INPUTS, ['not', [one(attr('required'))]]);
            else if (n === 'read-only')
                now.push(['not', [one(INPUTS, ['not', [one(attr('readonly'))]], ['not', [one(attr('disabled'))]]), one(attr('contenteditable'))]]);
            else if (n === 'read-write')
                now.push(['is', [one(INPUTS, ['not', [one(attr('readonly'))]], ['not', [one(attr('disabled'))]]), one(attr('contenteditable'))]]);
            else if (n === 'valid' || n === 'user-valid' || n === 'in-range')
                now.push(INPUTS, n === 'user-valid' ? ['never'] : ['not', [one(['state', S.INVALID])]]);
            else if (n === 'default')
                now.push(['is', [one(attr('checked')), one(attr('selected'))]]);
            else if (n === 'link' || n === 'any-link')
                now.push(['is', [one(['tag', 'a']), one(['tag', 'area'])]], attr('href'));
            else if (n === 'lang' || n === 'dir')
                now.push([n, (arg ?? '').replace(/["'\s]/g, '').toLowerCase()]);
            else if (n === 'defined')
                now.push(['any']);
            else if (NEVER.test(n))
                now.push(['never']);
            else
                return null;
        }
        else {
            const n = name();
            if (!n)
                return null;
            if (text[i] === '|') {
                i++;
                continue;
            }
            now.push(['tag', n.toLowerCase()]);
        }
    }
    if (!parts[0].length && !pe || parts.some((p, k) => k > 0 && !p.length))
        return null;
    if (mode === 'nested' && !amp) {
        parts.push(ref(parent));
        comb.push(' ');
    }
    if (mode === 'relative' && !parts[parts.length - 1].some(s => s[0] === 'scope')) {
        parts.push([['scope']]);
        comb.push(' ');
    }
    const last = parts[parts.length - 1], up = last[0];
    if (up?.[0] === 'is' && up.amp && up[1].length === 1) {
        parts[parts.length - 1] = [...up[1][0].parts[0], ...last.slice(1)];
        parts.push(...up[1][0].parts.slice(1));
        comb.push(...up[1][0].comb);
    }
    return { sel: { parts: parts.map(p => p.length > 1 ? p.filter(s => s[0] !== 'any') : p), comb }, pe };
}
function ref(parent) { return [Object.defineProperty(['is', parent], 'amp', { value: true })]; }
function anPlusB(text) {
    const t = text.trim().toLowerCase().replace(/\s+/g, '');
    if (t === 'odd')
        return [2, 1];
    if (t === 'even')
        return [2, 0];
    const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(t);
    if (m)
        return [m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : +m[1], +(m[2] ?? 0)];
    return /^[+-]?\d+$/.test(t) ? [0, +t] : null;
}
function specificity(s) { return s.parts.reduce((sum, p) => sum + p.reduce((n, x) => n + weigh(x), 0), 0); }
function weigh(x) {
    switch (x[0]) {
        case 'id': return 1e6;
        case 'tag': return x === FIELDS ? 0 : 1;
        case 'slotted': return 1;
        case 'host': return 1e3 + Math.max(0, ...(x[1] ?? []).map(specificity));
        case 'where':
        case 'any':
        case 'scope': return 0;
        case 'is':
        case 'not':
        case 'has': return x === FIELDS || x === INPUTS ? 0 : Math.max(0, ...x[1].map(specificity));
        case 'nth': return 1e3 + Math.max(0, ...(x[5] ?? []).map(specificity));
        default: return 1e3;
    }
}
const or = (list) => list.includes(true) ? true : (list = list.filter(m => m !== false)).length ? list.length === 1 ? list[0] : ['or', ...list] : false;
function parseMedia(text) {
    if (!text.trim())
        return true;
    return or((0, value_ts_1.split)((0, value_ts_1.tokenize)(text)).map(q => {
        q = q.map(t => typeof t === 'string' ? t.toLowerCase() : t);
        let not = false;
        if (typeof q[0] === 'string' && !(q[0] === 'not' && (0, value_ts_1.isFn)(q[1]))) {
            if (q[0] === 'not') {
                not = true;
                q = q.slice(1);
            }
            else if (q[0] === 'only')
                q = q.slice(1);
            const m = q[0] === 'all' || q[0] === 'screen' ? q.length > 2 ? condition(q.slice(2)) : true : false;
            return not ? typeof m === 'boolean' ? !m : ['not', m] : m;
        }
        return condition(q);
    }));
}
function condition(toks) {
    if (toks[0] === 'not') {
        const c = condition(toks.slice(1));
        return typeof c === 'boolean' ? !c : ['not', c];
    }
    const op = toks.find(t => t === 'and' || t === 'or');
    if (op) {
        const list = (0, value_ts_1.split)(toks, op).map(condition);
        if (op === 'or')
            return or(list);
        const rest = list.filter(c => c !== true);
        return rest.includes(false) ? false : rest.length ? rest.length === 1 ? rest[0] : ['and', ...rest] : true;
    }
    const t = toks[0];
    if (!(0, value_ts_1.isFn)(t) || toks.length !== 1)
        return false;
    if (t.f === 'not' || t.f === 'and' || t.f === 'or')
        return t.f === 'not' ? ['not', condition(t.a)] : condition(t.a);
    if (t.f === 'style') {
        const [n, v] = (0, value_ts_1.split)(t.a, ':');
        return ['if', 'style', String(n[0]), v ?? []];
    }
    if (t.f !== '')
        return false;
    if ((0, value_ts_1.isFn)(t.a[0]) || t.a[0] === 'not')
        return condition(t.a);
    const colon = t.a.indexOf(':');
    if (colon > 0) {
        const name = String(t.a[0]).toLowerCase(), m = /^(-webkit-)?(min|max)-(.*)$/.exec(name);
        return ['if', m ? (m[1] ?? '') + m[3] : name, m ? m[2] === 'min' ? '>=' : '<=' : '=', t.a.slice(colon + 1)];
    }
    const parts = [[]], ops = [];
    for (const x of t.a) {
        if (x === '<' || x === '>') {
            ops.push(x);
            parts.push([]);
        }
        else if (x === '=' && ops.length && !parts[parts.length - 1].length)
            ops[ops.length - 1] += '=';
        else if (x === '=') {
            ops.push(x);
            parts.push([]);
        }
        else
            parts[parts.length - 1].push(x);
    }
    const isName = (p) => p.length === 1 && typeof p[0] === 'string';
    if (!ops.length)
        return isName(parts[0]) ? ['if', String(parts[0][0]).toLowerCase(), '', []] : false;
    const flip = (o) => o.replace(/[<>]/, s => s === '<' ? '>' : '<');
    if (ops.length === 1)
        return isName(parts[0]) ? ['if', String(parts[0][0]), ops[0], parts[1]] : isName(parts[1]) ? ['if', String(parts[1][0]), flip(ops[0]), parts[0]] : false;
    return isName(parts[1]) ? ['and', ['if', String(parts[1][0]), flip(ops[0]), parts[0]], ['if', String(parts[1][0]), ops[1], parts[2]]] : false;
}
function supports(text) {
    text = text.trim();
    const words = [];
    for (let i = 0; i < text.length;) {
        const m = /^\s+/.exec(text.slice(i));
        if (m) {
            i += m[0].length;
            continue;
        }
        const from = i;
        let depth = 0;
        for (; i < text.length; i++) {
            const c = text[i];
            if (c === '"' || c === "'") {
                while (++i < text.length && text[i] !== c)
                    if (text[i] === '\\')
                        i++;
            }
            else if (c === '(')
                depth++;
            else if (c === ')') {
                if (!--depth) {
                    i++;
                    break;
                }
            }
            else if (!depth && /\s/.test(c))
                break;
        }
        words.push(text.slice(from, i));
    }
    if (words[0]?.toLowerCase() === 'not')
        return !supports(words.slice(1).join(' '));
    if (words.length > 1) {
        const list = words.filter((_, i) => i % 2 === 0);
        return words[1].toLowerCase() === 'or' ? list.some(supports) : list.every(supports);
    }
    const fn = /^([\w-]*)\(([^]*)\)$/.exec(text);
    if (!fn)
        return false;
    if (fn[1].toLowerCase() === 'selector')
        return parseSelectors(fn[2]) !== null;
    if (fn[1])
        return false;
    const d = parseDecl(fn[2]);
    if (d && !/^\s*\(/.test(fn[2]))
        return compileDecl(d, []);
    return supports(fn[2]);
}
},
"dom/src/dom.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.reportError = exports.listenBits = exports.createRegistry = exports.Document = exports.SVG_TAGS = exports.TAGS = exports.SVGElement = exports.HTMLElement = exports.Attr = exports.Element = exports.hyphen = exports.ClassList = exports.ShadowRoot = exports.DocumentFragment = exports.Comment = exports.Text = exports.CharacterData = exports.Node = exports.listOf = exports.NodeList = exports.MATH = exports.SVG = exports.HTML = exports.BLUR = exports.FOCUS = exports.KEY = exports.INPUT = exports.CLICK = exports.DEEP = exports.LOWER = exports.KIDS = exports.STYLE = void 0;
exports.link = link;
exports.shown = shown;
exports.shownParent = shownParent;
exports.tokens = tokens;
exports.reflect = reflect;
exports.markStyle = markStyle;
exports.markKids = markKids;
exports.markLower = markLower;
exports.createDocument = createDocument;
exports.isElement = isElement;
const animate_ts_1 = require("dom/src/animate.ts");
const geometry_ts_1 = require("dom/src/geometry.ts");
const custom_ts_1 = require("dom/src/custom.ts");
const html_ts_1 = require("dom/src/html.ts");
const select_ts_1 = require("dom/src/select.ts");
const range_ts_1 = require("dom/src/range.ts");
const events_ts_1 = require("dom/src/events.ts");
Object.defineProperty(exports, "reportError", { enumerable: true, get: function () { return events_ts_1.reportError; } });
exports.STYLE = 1, exports.KIDS = 2, exports.LOWER = 4, exports.DEEP = 8;
exports.CLICK = 1, exports.INPUT = 2, exports.KEY = 4, exports.FOCUS = 8, exports.BLUR = 16;
const LISTEN = {
    click: exports.CLICK, mousedown: exports.CLICK, mouseup: exports.CLICK, pointerdown: exports.CLICK, pointerup: exports.CLICK, dblclick: exports.CLICK,
    input: exports.INPUT, change: exports.INPUT, keydown: exports.KEY, keyup: exports.KEY, keypress: exports.KEY,
    focus: exports.FOCUS, focusin: exports.FOCUS, blur: exports.BLUR, focusout: exports.BLUR,
};
exports.listenBits = LISTEN;
const OPAQUE = new Set(['svg', 'select', 'textarea']);
exports.HTML = 'http://www.w3.org/1999/xhtml', exports.SVG = 'http://www.w3.org/2000/svg', exports.MATH = 'http://www.w3.org/1998/Math/MathML';
let latest;
class NodeList extends Array {
    static get [Symbol.species]() { return Array; }
    item(i) { return this[i] ?? null; }
    namedItem(name) { return this.find((el) => el.id === name || el.getAttribute('name') === name) ?? null; }
}
exports.NodeList = NodeList;
const listOf = (items) => { const l = new NodeList(); for (const i of items)
    l.push(i); return l; };
exports.listOf = listOf;
class Node extends events_ts_1.EventTarget {
    static ELEMENT_NODE = 1;
    static TEXT_NODE = 3;
    static COMMENT_NODE = 8;
    static DOCUMENT_NODE = 9;
    static DOCUMENT_FRAGMENT_NODE = 11;
    static DOCUMENT_POSITION_DISCONNECTED = 1;
    static DOCUMENT_POSITION_PRECEDING = 2;
    static DOCUMENT_POSITION_FOLLOWING = 4;
    static DOCUMENT_POSITION_CONTAINS = 8;
    static DOCUMENT_POSITION_CONTAINED_BY = 16;
    ownerDocument;
    _parent = null;
    _first = null;
    _last = null;
    _next = null;
    _prev = null;
    _hot = false;
    _fiber = null;
    _props = null;
    constructor(doc) { super(); this.ownerDocument = doc; }
    get parentNode() { return this._parent; }
    get firstChild() { return this._first; }
    get lastChild() { return this._last; }
    get nextSibling() { return this._next; }
    get previousSibling() { return this._prev; }
    get nodeType() { return 0; }
    get nodeName() { return ''; }
    get nodeValue() { return null; }
    set nodeValue(_v) { }
    get parentElement() { return this._parent instanceof Element ? this._parent : null; }
    get childNodes() { const out = new NodeList(); for (let n = this._first; n; n = n._next)
        out.push(n); return out; }
    get isConnected() { return this.getRootNode({ composed: true }).nodeType === 9; }
    get baseURI() { return this.ownerDocument.defaultView?.location?.href ?? 'https://dominion.invalid/'; }
    get textContent() { let s = ''; for (let n = this._first; n; n = n._next)
        if (n.nodeType !== 8)
            s += n.textContent; return s; }
    set textContent(v) {
        const only = this._first;
        v = v == null ? '' : String(v);
        if (v !== '' && only && only === this._last && only instanceof Text) {
            only.data = v;
            return;
        }
        this._clear();
        if (v !== '')
            this.appendChild(this.ownerDocument.createTextNode(v));
    }
    _eventParent() { return this._parent; }
    _changed() { }
    _clear() { while (this._last)
        this.removeChild(this._last); }
    getRootNode(options) {
        let n = this;
        for (;;) {
            while (n._parent)
                n = n._parent;
            if (!options?.composed || !(n instanceof ShadowRoot))
                return n;
            n = n.host;
        }
    }
    hasChildNodes() { return this._first !== null; }
    contains(other) { for (let n = other; n; n = n._parent)
        if (n === this)
            return true; return false; }
    appendChild(node) { return this.insertBefore(node, null); }
    insertBefore(node, before) {
        if (node.nodeType === 11) {
            for (let n = node._first; n; n = node._first)
                this.insertBefore(n, before);
            return node;
        }
        if (before) {
            if (before._parent !== this)
                throw new DOMException('The node before which the new node is to be inserted is not a child of this node.', 'NotFoundError');
        }
        if (node._first && node.contains(this))
            throw new DOMException('The new child element contains the parent.', 'HierarchyRequestError');
        if (before === node)
            before = node._next;
        const moved = node._parent, doc = this.ownerDocument;
        const was = node._hot && moved !== null && node.isConnected;
        if (moved)
            moved._unlink(node);
        if (node.ownerDocument !== doc)
            adopt(node, doc);
        const prev = before ? before._prev : this._last;
        node._parent = this;
        node._prev = prev;
        node._next = before;
        if (prev)
            prev._next = node;
        else
            this._first = node;
        if (before)
            before._prev = node;
        else
            this._last = node;
        if (moved !== this && node instanceof Element && node._c)
            node._f |= exports.DEEP;
        this._changed();
        if (doc._watch)
            doc._watch({ type: 'childList', target: this, addedNodes: (0, exports.listOf)([node]), removedNodes: new NodeList(), previousSibling: prev, nextSibling: before });
        if (node._hot) {
            heat(this);
            if (was)
                disconnected(node);
            if (this.isConnected)
                connected(node);
        }
        return node;
    }
    removeChild(node) {
        if (node._parent !== this)
            throw new DOMException('The node to be removed is not a child of this node.', 'NotFoundError');
        const doc = this.ownerDocument, was = node._hot && this.isConnected;
        this._unlink(node);
        node._parent = null;
        if (doc._active !== null && node.contains(doc._active))
            doc._active = null;
        if (was)
            disconnected(node);
        return node;
    }
    _unlink(node) {
        const p = node._prev, n = node._next;
        if (p)
            p._next = n;
        else
            this._first = n;
        if (n)
            n._prev = p;
        else
            this._last = p;
        node._prev = node._next = null;
        const doc = this.ownerDocument;
        if (node instanceof Element ? node._c : node instanceof Text && node._o)
            doc._removed.push(node);
        this._changed();
        if (doc._watch)
            doc._watch({ type: 'childList', target: this, addedNodes: new NodeList(), removedNodes: (0, exports.listOf)([node]), previousSibling: p, nextSibling: n });
    }
    replaceChild(node, old) { if (node !== old) {
        this.insertBefore(node, old);
        this.removeChild(old);
    } return old; }
    remove() { this._parent?.removeChild(this); }
    before(...nodes) { for (const n of nodes)
        this._parent?.insertBefore(this._node(n), this); }
    after(...nodes) { let next = this._next; while (next && nodes.includes(next))
        next = next._next; for (const n of nodes)
        this._parent?.insertBefore(this._node(n), next); }
    replaceWith(...nodes) { const p = this._parent; if (!p)
        return; const next = this._next; this.remove(); for (const n of nodes)
        p.insertBefore(this._node(n), next); }
    append(...nodes) { for (const n of nodes)
        this.appendChild(this._node(n)); }
    prepend(...nodes) { const first = this._first; for (const n of nodes)
        this.insertBefore(this._node(n), first); }
    replaceChildren(...nodes) { this._clear(); this.append(...nodes); }
    _node(n) { return n instanceof Node ? n : this.ownerDocument.createTextNode(String(n)); }
    normalize() {
        for (let n = this._first; n;) {
            const next = n._next;
            if (n instanceof Text) {
                if (n._data === '')
                    this.removeChild(n);
                else if (next instanceof Text) {
                    n.data += next._data;
                    this.removeChild(next);
                    continue;
                }
            }
            else
                n.normalize();
            n = next;
        }
    }
    cloneNode(deep = false) {
        const copy = this._copy();
        if (deep)
            for (let n = this._first; n; n = n._next)
                link(copy, n.cloneNode(true));
        return copy;
    }
    _copy() { throw new DOMException('This node cannot be cloned.', 'NotSupportedError'); }
    isSameNode(o) { return o === this; }
    isEqualNode(o) { return !!o && o.nodeType === this.nodeType && (0, html_ts_1.serialize)(o, true) === (0, html_ts_1.serialize)(this, true); }
    lookupNamespaceURI() { return exports.HTML; }
    compareDocumentPosition(other) {
        if (other === this)
            return 0;
        const up = (n) => { const p = []; for (; n; n = n._parent)
            p.unshift(n); return p; };
        const a = up(this), b = up(other);
        if (a[0] !== b[0])
            return 1 | 32 | 2;
        let i = 0;
        while (a[i] && a[i] === b[i])
            i++;
        if (!a[i])
            return 16 | 4;
        if (!b[i])
            return 8 | 2;
        for (let n = a[i]; n; n = n._next)
            if (n === b[i])
                return 4;
        return 2;
    }
}
exports.Node = Node;
for (const k of ['ELEMENT_NODE', 'TEXT_NODE', 'COMMENT_NODE', 'DOCUMENT_NODE', 'DOCUMENT_FRAGMENT_NODE', 'DOCUMENT_POSITION_PRECEDING', 'DOCUMENT_POSITION_FOLLOWING', 'DOCUMENT_POSITION_CONTAINS', 'DOCUMENT_POSITION_CONTAINED_BY', 'DOCUMENT_POSITION_DISCONNECTED'])
    Object.defineProperty(Node.prototype, k, { value: Node[k] });
function link(parent, node) {
    const prev = parent._last;
    node._parent = parent;
    node._prev = prev;
    if (prev)
        prev._next = node;
    else
        parent._first = node;
    parent._last = node;
    if (node._hot)
        heat(parent);
}
function heat(n) { for (; n && !n._hot; n = n._parent ?? (n instanceof ShadowRoot ? n.host : null))
    n._hot = true; }
function connected(n) {
    if (n instanceof Element) {
        if (n._def === null)
            (0, custom_ts_1.upgrade)(n);
        n._enter();
        if (n._def)
            (0, custom_ts_1.react)(n, 'connectedCallback');
        if (n._shadow?._hot)
            connected(n._shadow);
    }
    for (let c = n._first; c;) {
        const next = c._next;
        if (c._hot && c._parent === n)
            connected(c);
        c = next;
    }
}
function disconnected(n) {
    if (n instanceof Element) {
        n._leave();
        if (n._def)
            (0, custom_ts_1.react)(n, 'disconnectedCallback');
        if (n._shadow?._hot)
            disconnected(n._shadow);
    }
    for (let c = n._first; c;) {
        const next = c._next;
        if (c._hot)
            disconnected(c);
        c = next;
    }
}
function adopt(n, doc) {
    n.ownerDocument = doc;
    for (let c = n._first; c; c = c._next)
        adopt(c, doc);
}
class CharacterData extends Node {
    _data;
    constructor(doc, data) { super(doc); this._data = data; }
    get data() { return this._data; }
    set data(v) {
        v = v === null ? '' : String(v);
        const old = this._data;
        if (v !== old) {
            this._data = v;
            const p = this._parent;
            if (p instanceof Element)
                p._textChanged(this);
            else if (p instanceof ShadowRoot)
                markText(this);
        }
        if (this.ownerDocument._watch)
            this.ownerDocument._watch({ type: 'characterData', target: this, oldValue: old });
    }
    get nodeValue() { return this._data; }
    set nodeValue(v) { this.data = v ?? ''; }
    get textContent() { return this._data; }
    set textContent(v) { this.data = v ?? ''; }
    get length() { return this._data.length; }
    substringData(at, n) { return this._data.slice(at, at + n); }
    appendData(s) { this.data += s; }
    insertData(at, s) { this.replaceData(at, 0, s); }
    deleteData(at, n) { this.replaceData(at, n, ''); }
    replaceData(at, n, s) { this.data = this._data.slice(0, at) + s + this._data.slice(at + n); }
    get nextElementSibling() { return nextElement(this); }
    get previousElementSibling() { return previousElement(this); }
}
exports.CharacterData = CharacterData;
class Text extends CharacterData {
    _o = null;
    constructor(data = '', doc = latest) { super(doc, String(data)); }
    get nodeType() { return 3; }
    get nodeName() { return '#text'; }
    get wholeText() { return this._data; }
    get assignedSlot() { return slotOf(this); }
    _eventParent() { return slotOf(this) ?? this._parent; }
    splitText(at) {
        const rest = new Text(this._data.slice(at), this.ownerDocument);
        this.data = this._data.slice(0, at);
        this._parent?.insertBefore(rest, this._next);
        return rest;
    }
    _copy() { return new Text(this._data, this.ownerDocument); }
}
exports.Text = Text;
class Comment extends CharacterData {
    constructor(data = '', doc = latest) { super(doc, String(data)); }
    get nodeType() { return 8; }
    get nodeName() { return '#comment'; }
    _copy() { return new Comment(this._data, this.ownerDocument); }
}
exports.Comment = Comment;
class ParentNode extends Node {
    _children = null;
    get children() {
        if (this._children)
            return this._children;
        const out = new NodeList();
        for (let n = this._first; n; n = n._next)
            if (n instanceof Element)
                out.push(n);
        return this._children = out;
    }
    _changed() { this._children = null; }
    get childElementCount() { return this.children.length; }
    get firstElementChild() { return this.children[0] ?? null; }
    get lastElementChild() { return this.children.at(-1) ?? null; }
    querySelector(s) { return (0, select_ts_1.select)(this, s, true)[0] ?? null; }
    querySelectorAll(s) { return (0, exports.listOf)((0, select_ts_1.select)(this, s, false)); }
    getElementsByTagName(s) { return this.querySelectorAll(s); }
    getElementsByTagNameNS(_ns, s) { return this.querySelectorAll(s); }
    getElementsByClassName(s) { return this.querySelectorAll(s.trim().split(/\s+/).map(c => '.' + c).join('')); }
}
class DocumentFragment extends ParentNode {
    constructor(doc = latest) { super(doc); }
    get nodeType() { return 11; }
    get nodeName() { return '#document-fragment'; }
    _copy() { return new DocumentFragment(this.ownerDocument); }
    getElementById(id) { return byId(this._first, id); }
}
exports.DocumentFragment = DocumentFragment;
class ShadowRoot extends DocumentFragment {
    host;
    mode;
    delegatesFocus = false;
    _sheets = [];
    constructor(host, mode) { super(host.ownerDocument); this.host = host; this.mode = mode; }
    _eventParent() { return this.host; }
    _changed() { super._changed(); markKids(this.host); }
    get innerHTML() { return (0, html_ts_1.serialize)(this, false); }
    set innerHTML(html) { this._clear(); this.appendChild(this.ownerDocument._parse(html, null)); }
    get activeElement() { const a = this.ownerDocument._active; return a && this.contains(a) ? a : null; }
    get adoptedStyleSheets() { return this._sheets; }
    set adoptedStyleSheets(list) { this._sheets = [...list]; this.ownerDocument._sheetsChanged(this); }
    get styleSheets() { return (0, exports.listOf)(this.querySelectorAll('style').map((s) => s.sheet).filter(Boolean)); }
    elementFromPoint(x, y) { return this.ownerDocument.elementFromPoint(x, y); }
    getSelection() { return this.ownerDocument.getSelection(); }
}
exports.ShadowRoot = ShadowRoot;
function byId(n, id) {
    for (; n; n = n._next) {
        if (n instanceof Element && n._attrs?.get('id') === id)
            return n;
        const hit = n._first && byId(n._first, id);
        if (hit)
            return hit;
    }
    return null;
}
const nextElement = (n) => { let m = n._next; while (m && !(m instanceof Element))
    m = m._next; return m; };
const previousElement = (n) => { let m = n._prev; while (m && !(m instanceof Element))
    m = m._prev; return m; };
function slotOf(n) {
    const shadow = n._parent instanceof Element ? n._parent._shadow : null;
    if (!shadow)
        return null;
    const name = n instanceof Element ? n.getAttribute('slot') ?? '' : '';
    const find = (m) => {
        for (; m; m = m._next)
            if (m instanceof Element) {
                if (m.localName === 'slot' && (m.getAttribute('name') ?? '') === name)
                    return m;
                const hit = find(m._first);
                if (hit)
                    return hit;
            }
        return null;
    };
    return find(shadow._first);
}
function shown(el) {
    if (el._shadow)
        return el._shadow.childNodes;
    if (el.localName === 'slot') {
        const list = el.assignedNodes();
        if (list.length)
            return list;
    }
    return el.childNodes;
}
function shownParent(n) {
    const p = n._parent;
    if (p instanceof ShadowRoot)
        return p.host;
    return p instanceof Element ? p._shadow ? slotOf(n) : p : null;
}
const tokenCache = new Map();
function tokens(text) {
    let set = tokenCache.get(text);
    if (!set) {
        if (tokenCache.size > 5000)
            tokenCache.clear();
        tokenCache.set(text, set = new Set(text.split(/\s+/).filter(Boolean)));
    }
    return set;
}
class ClassList {
    _el;
    constructor(el) { this._el = el; }
    get length() { return tokens(this._el.className).size; }
    get value() { return this._el.className; }
    item(i) { return [...this][i] ?? null; }
    contains(name) { return tokens(this._el.className).has(name); }
    add(...names) { const s = new Set(tokens(this._el.className)); for (const n of names)
        s.add(n); this._set(s); }
    remove(...names) { const s = new Set(tokens(this._el.className)); for (const n of names)
        s.delete(n); this._set(s); }
    toggle(name, force) { const on = force ?? !this.contains(name); if (on)
        this.add(name);
    else
        this.remove(name); return on; }
    replace(a, b) { if (!this.contains(a))
        return false; this.remove(a); this.add(b); return true; }
    forEach(fn) { for (const n of this)
        fn(n); }
    [Symbol.iterator]() { return tokens(this._el.className)[Symbol.iterator](); }
    toString() { return this._el.className; }
    _set(s) { const v = [...s].join(' '); if (v || this._el.hasAttribute('class'))
        this._el.className = v; }
}
exports.ClassList = ClassList;
const hyphen = (name) => name.startsWith('--') ? name : name.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).replace(/^ms-/, '-ms-');
exports.hyphen = hyphen;
const camel = (name) => name.startsWith('--') ? name : name.replace(/^-ms-/, 'ms-').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const styleHandler = {
    get(el, key) {
        const s = el._style;
        switch (key) {
            case 'setProperty': return (k, v, important) => el._setStyle(camel(k), v == null ? '' : v + (important ? ' !important' : ''));
            case 'removeProperty': return (k) => { const old = s?.[camel(k)] ?? ''; el._setStyle(camel(k), ''); return old; };
            case 'getPropertyValue': return (k) => String(s?.[camel(k)] ?? '').replace(/ !important$/, '');
            case 'cssText': return styleText(s);
            case 'length': return s ? Object.keys(s).length : 0;
        }
        return typeof key === 'string' ? s?.[key] ?? '' : undefined;
    },
    set(el, key, v) {
        if (key === 'cssText')
            el.setAttribute('style', v);
        else
            el._setStyle(String(key), v == null ? '' : v);
        return true;
    },
    ownKeys: el => Object.keys(el._style ?? {}),
    getOwnPropertyDescriptor: (el, k) => el._style && k in el._style ? { value: el._style[k], enumerable: true, configurable: true, writable: true } : undefined,
};
function styleText(s) { let t = ''; for (const k in s)
    t += (t && ' ') + (0, exports.hyphen)(k) + ': ' + s[k] + ';'; return t; }
const UNSTYLED = new Set(['value', 'title', 'alt', 'src', 'd', 'placeholder', 'href', 'for', 'name']);
const upper = new Map();
class Element extends ParentNode {
    localName;
    namespaceURI;
    _class = '';
    _attrs = null;
    _style = null;
    _styleProxy = null;
    _list = null;
    _shadow = null;
    _def;
    _state = 0;
    _c = null;
    _o = null;
    _id = 0;
    _f = 0;
    _anims = null;
    _over = null;
    _ev = 0;
    constructor(doc, name, ns) {
        super(doc);
        this.localName = name;
        this.namespaceURI = ns;
        this._def = undefined;
        if (ns === exports.HTML && name.includes('-')) {
            this._def = null;
            this._hot = true;
        }
    }
    get nodeType() { return 1; }
    get tagName() {
        if (this.namespaceURI !== exports.HTML)
            return this.localName;
        let t = upper.get(this.localName);
        if (!t)
            upper.set(this.localName, t = this.localName.toUpperCase());
        return t;
    }
    get nodeName() { return this.tagName; }
    get prefix() { return null; }
    _eventParent() { return slotOf(this) ?? this._parent; }
    _enter() { }
    _leave() { }
    get className() { return this._class; }
    set className(v) { this.setAttribute('class', v); }
    get classList() { return this._list ??= new ClassList(this); }
    set classList(v) { this.className = String(v); }
    get id() { return this._attrs?.get('id') ?? ''; }
    set id(v) { this.setAttribute('id', v); }
    get slot() { return this.getAttribute('slot') ?? ''; }
    set slot(v) { this.setAttribute('slot', v); }
    get assignedSlot() { return slotOf(this); }
    get tabIndex() { const v = this._attrs?.get('tabindex'); return v != null ? Number(v) : FOCUSABLE.test(this.localName) && (this.localName !== 'a' || this.hasAttribute('href')) ? 0 : -1; }
    set tabIndex(v) { this.setAttribute('tabindex', String(v)); }
    get dataset() {
        const attr = (k) => 'data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
        return new Proxy({}, {
            get: (_, k) => typeof k === 'string' ? this._attrs?.get(attr(k)) : undefined,
            set: (_, k, v) => { this.setAttribute(attr(String(k)), String(v)); return true; },
            has: (_, k) => this.hasAttribute(attr(String(k))),
            deleteProperty: (_, k) => { this.removeAttribute(attr(String(k))); return true; },
            ownKeys: () => this.getAttributeNames().filter(n => n.startsWith('data-')).map(n => camel(n.slice(5))),
            getOwnPropertyDescriptor: (_, k) => { const value = this._attrs?.get(attr(String(k))); return value === undefined ? undefined : { value, enumerable: true, configurable: true }; },
        });
    }
    getAttribute(name) {
        if (name === 'style')
            return this._style ? styleText(this._style) : null;
        return this._attrs?.get(this.namespaceURI === exports.HTML ? name.toLowerCase() : name) ?? null;
    }
    setAttribute(name, value) {
        if (this.namespaceURI === exports.HTML)
            name = name.toLowerCase();
        if (name === '' || /[\s/>=]/.test(name))
            throw new DOMException(`'${name}' is not a valid attribute name.`, 'InvalidCharacterError');
        value = String(value);
        const old = this.getAttribute(name);
        if (name === 'style') {
            this._style = null;
            for (const part of value.split(/;(?![^(]*\))/)) {
                const at = part.indexOf(':');
                if (at > 0)
                    (this._style ??= {})[camel(part.slice(0, at).trim())] = part.slice(at + 1).trim();
            }
            markStyle(this);
        }
        else {
            this._attrs ??= new Map();
            this._attrs.set(name, value);
            if (name === 'class')
                this._class = value;
        }
        if (old !== value || this._def || this.ownerDocument._watch)
            this._attrChanged(name, old, value);
    }
    removeAttribute(name) {
        if (this.namespaceURI === exports.HTML)
            name = name.toLowerCase();
        const old = this.getAttribute(name);
        if (name === 'style') {
            if (!this._style)
                return;
            this._style = null;
            markStyle(this);
        }
        else {
            if (!this._attrs?.delete(name))
                return;
            if (name === 'class')
                this._class = '';
        }
        this._attrChanged(name, old, null);
    }
    _attrChanged(name, old, value) {
        if (old !== value) {
            if (name === 'class')
                markStyle(this);
            else if (UNSTYLED.has(name))
                markLower(this);
            else if (name !== 'style') {
                markStyle(this);
                markLower(this);
                if (name === 'cellpadding')
                    this.querySelectorAll('td,th').forEach(markStyle);
            }
            if (name === 'slot' && this._parent instanceof Element)
                markSlots(this._parent);
            if (name.charCodeAt(0) === 111 && name.charCodeAt(1) === 110)
                this._handler(name, value);
        }
        if (this._def)
            (0, custom_ts_1.attributeChanged)(this, name, old, value);
        if (this.ownerDocument._watch)
            this.ownerDocument._watch({ type: 'attributes', target: this, attributeName: name, oldValue: old });
    }
    _handler(name, code) {
        let fn = null;
        this[name] = code === null ? null : function (event) { return (fn ??= new Function('event', code)).call(this, event); };
    }
    hasAttribute(name) { return name === 'style' ? !!this._style : !!this._attrs?.has(this.namespaceURI === exports.HTML ? name.toLowerCase() : name); }
    hasAttributes() { return this.getAttributeNames().length > 0; }
    toggleAttribute(name, force) { const on = force ?? !this.hasAttribute(name); if (!on)
        this.removeAttribute(name);
    else if (!this.hasAttribute(name))
        this.setAttribute(name, ''); return on; }
    getAttributeNames() { return [...(this._attrs?.keys() ?? []), ...(this._style ? ['style'] : [])]; }
    getAttributeNS(_ns, name) { return this.getAttribute(name) ?? this.getAttribute('xlink:' + name); }
    setAttributeNS(_ns, name, v) { this.setAttribute(name, v); }
    removeAttributeNS(_ns, name) { this.removeAttribute(this.hasAttribute(name) ? name : 'xlink:' + name); }
    hasAttributeNS(_ns, name) { return this.hasAttribute(name); }
    getAttributeNode(name) { return this.hasAttribute(name) ? new Attr(this, name) : null; }
    setAttributeNode(a) { this.setAttribute(a.name, a.value); }
    get attributes() {
        const list = this.getAttributeNames().map(name => new Attr(this, name));
        list.getNamedItem = (name) => this.getAttributeNode(name);
        list.removeNamedItem = (name) => this.removeAttribute(name);
        list.setNamedItem = (a) => this.setAttribute(a.name, a.value);
        list.item = (i) => list[i] ?? null;
        return list;
    }
    get style() {
        if (this.ownerDocument._flushing)
            return this._style ?? undefined;
        return this._styleProxy ??= new Proxy(this, styleHandler);
    }
    set style(v) { this.setAttribute('style', v); }
    _setStyle(key, v) {
        const watched = this._def || this.ownerDocument._watch, old = watched ? this.getAttribute('style') : null;
        if (v === '') {
            if (!this._style || !(key in this._style))
                return;
            delete this._style[key];
        }
        else {
            if (this._style?.[key] === v)
                return;
            (this._style ??= {})[key] = v;
        }
        markStyle(this);
        if (watched)
            this._attrChanged('style', old, this.getAttribute('style'));
    }
    attachShadow(init = {}) {
        if (this._shadow)
            throw new DOMException('Shadow root cannot be created on a host which already hosts a shadow tree.', 'NotSupportedError');
        const s = this._shadow = new ShadowRoot(this, init.mode ?? 'open');
        s.delegatesFocus = !!init.delegatesFocus;
        markKids(this);
        return s;
    }
    get shadowRoot() { return this._shadow?.mode === 'open' ? this._shadow : null; }
    get nextElementSibling() { return nextElement(this); }
    get previousElementSibling() { return previousElement(this); }
    _changed() { this._children = null; if (this._shadow)
        markSlots(this); markKids(this); }
    _textChanged(_n) { markText(_n); }
    _listen(_type) { markLower(this); }
    _copy() {
        const el = create(this.ownerDocument, this.namespaceURI, this.localName);
        if (this._attrs) {
            el._attrs = new Map(this._attrs);
            el._class = this._class;
            for (const [k, v] of this._attrs)
                if (k.startsWith('on'))
                    el._handler(k, v);
        }
        if (this._style)
            el._style = { ...this._style };
        return el;
    }
    get innerHTML() { return (0, html_ts_1.serialize)(this, false); }
    set innerHTML(html) { this._clear(); if (html != null && html !== '')
        this.appendChild(this.ownerDocument._parse(html, this)); }
    get outerHTML() { return (0, html_ts_1.serialize)(this, true); }
    set outerHTML(html) { const f = this.ownerDocument._parse(html, this.parentElement); this.replaceWith(f); }
    insertAdjacentElement(where, el) {
        if (where === 'beforebegin')
            this.before(el);
        else if (where === 'afterbegin')
            this.prepend(el);
        else if (where === 'beforeend')
            this.append(el);
        else
            this.after(el);
        return el;
    }
    insertAdjacentHTML(where, html) { this.insertAdjacentElement(where, this.ownerDocument._parse(html, this)); }
    insertAdjacentText(where, text) { this.insertAdjacentElement(where, this.ownerDocument.createTextNode(text)); }
    matches(s) { return (0, select_ts_1.matches)(this, s); }
    webkitMatchesSelector(s) { return (0, select_ts_1.matches)(this, s); }
    closest(s) { for (let n = this; n; n = n.parentElement)
        if ((0, select_ts_1.matches)(n, s))
            return n; return null; }
    focus(_opts) {
        const doc = this.ownerDocument, old = doc._active;
        if (old === this || this.disabled || !this.isConnected)
            return;
        if (this.tabIndex < 0 && !this.hasAttribute('tabindex')) {
            if (this._shadow?.delegatesFocus)
                this._shadow.querySelector('a[href],button,input,select,textarea,[tabindex]')?.focus();
            return;
        }
        old?.blur(this);
        doc._active = this;
        doc._focusChanged?.(this);
        (0, events_ts_1.dispatch)(this, new events_ts_1.FocusEvent('focus', { composed: true, relatedTarget: old, isTrusted: true }));
        (0, events_ts_1.dispatch)(this, new events_ts_1.FocusEvent('focusin', { bubbles: true, composed: true, relatedTarget: old, isTrusted: true }));
    }
    blur(to) {
        const doc = this.ownerDocument;
        if (doc._active !== this)
            return;
        doc._active = null;
        if (!to)
            doc._focusChanged?.(null);
        this._commitChange();
        (0, events_ts_1.dispatch)(this, new events_ts_1.FocusEvent('blur', { composed: true, relatedTarget: to ?? null, isTrusted: true }));
        (0, events_ts_1.dispatch)(this, new events_ts_1.FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: to ?? null, isTrusted: true }));
    }
    _commitChange() { }
    click() { if (!this.disabled)
        this.dispatchEvent(new events_ts_1.PointerEvent('click', { bubbles: true, cancelable: true, composed: true, detail: 1 })); }
    dispatchEvent(ev) {
        if (ev.type !== 'click')
            return (0, events_ts_1.dispatch)(this, ev);
        if (this.disabled)
            return true;
        const target = this.closest('a[href],area[href],button,input,label,summary,select');
        if (!target)
            return (0, events_ts_1.dispatch)(this, ev);
        const undo = target._toggle?.() ?? null;
        const ok = (0, events_ts_1.dispatch)(this, ev);
        if (!ok)
            undo?.();
        else
            target._activate(ev, undo !== null);
        return ok;
    }
    _activate(_ev, _toggled) { }
    getBoundingClientRect() {
        const r = this.ownerDocument._layout?.rect(this);
        if (r)
            return new geometry_ts_1.DOMRect(...r);
        const w = this.localName === 'html' || this.localName === 'body' ? this.ownerDocument.defaultView : null;
        return new geometry_ts_1.DOMRect(0, 0, w?.innerWidth ?? 0, w?.innerHeight ?? 0);
    }
    getClientRects() { const r = this.getBoundingClientRect(); return (0, exports.listOf)(r.width || r.height ? [r] : []); }
    _scroll() {
        const s = this.ownerDocument._layout?.scroll(this);
        if (s)
            return s;
        const { width, height } = this.getBoundingClientRect();
        return [0, 0, width, height, width, height];
    }
    _content() {
        const r = this.getBoundingClientRect(), c = this.ownerDocument._layout?.content?.(this);
        return [c?.[0] ?? r.width, c?.[1] ?? r.height, r];
    }
    get clientWidth() { return Math.round(this._scroll()[4]); }
    get clientHeight() { return Math.round(this._scroll()[5]); }
    get scrollWidth() { return Math.round(this._scroll()[2]); }
    get scrollHeight() { return Math.round(this._scroll()[3]); }
    get clientTop() { return 0; }
    get clientLeft() { return 0; }
    get scrollTop() { return this._scroll()[1]; }
    set scrollTop(v) { this.scrollTo({ top: v }); }
    get scrollLeft() { return this._scroll()[0]; }
    set scrollLeft(v) { this.scrollTo({ left: v }); }
    scrollTo(x, y) {
        const to = typeof x === 'object' && x ? x : { left: x, top: y };
        const layout = this.ownerDocument._layout;
        if (layout) {
            const s = this._scroll();
            layout.scrollTo(this, Number(to.left ?? s[0]), Number(to.top ?? s[1]));
        }
    }
    scroll(x, y) { this.scrollTo(x, y); }
    scrollBy(x, y) {
        const by = typeof x === 'object' && x ? x : { left: x, top: y }, s = this._scroll();
        this.scrollTo({ left: s[0] + (by.left ?? 0), top: s[1] + (by.top ?? 0) });
    }
    scrollIntoView(how) {
        const at = how === false ? 'end' : how?.block ?? 'start';
        for (let p = this.parentElement; p; p = p.parentElement) {
            const s = p._scroll();
            if (s[3] <= s[5] && s[2] <= s[4])
                continue;
            const r = this.getBoundingClientRect(), b = p === this.ownerDocument.documentElement ? new geometry_ts_1.DOMRect(0, 0, s[4], s[5]) : p.getBoundingClientRect();
            const above = r.top - b.top, below = r.bottom - b.bottom;
            const by = at === 'start' ? above : at === 'end' ? below : at === 'center' ? (above + below) / 2 : above < 0 ? above : below > 0 ? below : 0;
            if (by)
                p.scrollBy(0, by);
        }
    }
    setPointerCapture(id) { this.ownerDocument._capture = { el: this, id }; }
    releasePointerCapture(_id) { if (this.hasPointerCapture(_id))
        this.ownerDocument._capture = null; }
    hasPointerCapture(_id) { return this.ownerDocument._capture?.el === this; }
    animate(frames, options) { return (0, animate_ts_1.animate)(this, frames, options); }
    getAnimations(o) { return (0, animate_ts_1.getAnimations)(this, !!o?.subtree); }
    requestFullscreen() { return Promise.reject(new TypeError('Fullscreen is not available.')); }
    checkVisibility() { return this.isConnected && (!this._c || this._c.display !== 'none'); }
}
exports.Element = Element;
class Attr {
    ownerElement;
    name;
    constructor(el, name) { this.ownerElement = el; this.name = name; }
    get localName() { return this.name.replace(/^.*:/, ''); }
    get nodeName() { return this.name; }
    get namespaceURI() { return null; }
    get value() { return this.ownerElement.getAttribute(this.name) ?? ''; }
    set value(v) { this.ownerElement.setAttribute(this.name, v); }
    get nodeValue() { return this.value; }
}
exports.Attr = Attr;
const FOCUSABLE = /^(a|button|input|select|textarea|summary)$/;
function reflect(proto, text = '', bool = '', num = '') {
    const def = (name, get, set) => {
        const attr = name === 'htmlFor' ? 'for' : name.toLowerCase();
        Object.defineProperty(proto, name, { configurable: true, enumerable: true, get() { return get(this, attr); }, set(v) { set(this, attr, v); } });
    };
    const names = (s) => s.split(' ').filter(Boolean);
    for (const n of names(text))
        def(n, (el, a) => el.getAttribute(a) ?? '', (el, a, v) => el.setAttribute(a, v));
    for (const n of names(bool))
        def(n, (el, a) => el._attrs?.has(a) ?? false, (el, a, v) => { el.toggleAttribute(a, !!v); });
    for (const n of names(num))
        def(n, (el, a) => parseInt(el.getAttribute(a) ?? '') || 0, (el, a, v) => el.setAttribute(a, String(Math.trunc(Number(v)) || 0)));
}
class HTMLElement extends Element {
    constructor(doc, name, ns) {
        if (doc !== undefined) {
            super(doc, name, ns);
            return;
        }
        const def = (0, custom_ts_1.definitionOf)(new.target);
        if (!def)
            throw new TypeError('Illegal constructor');
        super(latest, def.tag, exports.HTML);
        if (custom_ts_1.making.el) {
            const el = custom_ts_1.making.el;
            custom_ts_1.making.el = null;
            return el;
        }
        this._def = def;
        this._hot = true;
    }
    get draggable() { return this.getAttribute('draggable') === 'true'; }
    set draggable(v) { this.setAttribute('draggable', String(v)); }
    get spellcheck() { return this.getAttribute('spellcheck') !== 'false'; }
    set spellcheck(v) { this.setAttribute('spellcheck', String(v)); }
    get translate() { return this.getAttribute('translate') !== 'no'; }
    get contentEditable() { return this.getAttribute('contenteditable') ?? 'inherit'; }
    set contentEditable(v) { this.setAttribute('contenteditable', v); }
    get isContentEditable() { return false; }
    get innerText() { return this.textContent ?? ''; }
    set innerText(v) { this.textContent = v; }
    get outerText() { return this.innerText; }
    get offsetWidth() { return Math.round(this._box()[2]); }
    get offsetHeight() { return Math.round(this._box()[3]); }
    get offsetLeft() { return Math.round(this._box()[0]); }
    get offsetTop() { return Math.round(this._box()[1]); }
    _box() {
        const b = this.ownerDocument._layout?.box?.(this);
        if (b)
            return b;
        const r = this.getBoundingClientRect(), p = this.offsetParent?.getBoundingClientRect();
        return [r.x - (p?.x ?? 0), r.y - (p?.y ?? 0), r.width, r.height];
    }
    get offsetParent() {
        if (this.localName === 'body' || this.localName === 'html' || !this.isConnected)
            return null;
        const layout = this.ownerDocument._layout;
        let p = shownParent(this);
        while (p && p.localName !== 'body' && !layout?.positioned(p))
            p = shownParent(p);
        return p;
    }
    attachInternals() { return { setFormValue() { }, setValidity() { }, states: new Set(), shadowRoot: this._shadow, form: this.closest('form') }; }
}
exports.HTMLElement = HTMLElement;
reflect(HTMLElement.prototype, 'title lang dir accessKey nonce inputMode enterKeyHint autocapitalize role', 'hidden inert autofocus');
class SVGElement extends Element {
    get ownerSVGElement() { return this._parent instanceof Element ? this._parent.closest('svg') : null; }
    get viewportElement() { return this.ownerSVGElement; }
}
exports.SVGElement = SVGElement;
for (const [cls, names] of [[Element, 'ariaLabel ariaHidden ariaExpanded ariaSelected ariaChecked ariaDisabled ariaCurrent ariaPressed ariaLive']])
    for (const n of names.split(' ')) {
        const attr = 'aria-' + n.slice(4).toLowerCase();
        Object.defineProperty(cls.prototype, n, { configurable: true, get() { return this.getAttribute(attr); }, set(v) { if (v == null)
                this.removeAttribute(attr);
            else
                this.setAttribute(attr, v); } });
    }
exports.TAGS = {};
exports.SVG_TAGS = {};
function create(doc, ns, name) {
    if (ns === exports.HTML)
        return new (exports.TAGS[name] ?? HTMLElement)(doc, name, exports.HTML);
    return new (ns === exports.SVG ? exports.SVG_TAGS[name] ?? SVGElement : Element)(doc, name, ns);
}
class Document extends ParentNode {
    defaultView = null;
    _active = null;
    _capture = null;
    _flushing = false;
    _dirtyStyle = [];
    _dirtyKids = [];
    _dirtyLower = [];
    _dirtyText = [];
    _removed = [];
    _titleChanged = false;
    _rootChanged = false;
    _wake = null;
    _layout = null;
    _focusChanged = null;
    _sheetsChanged = () => { };
    _metaChanged = () => { };
    _settle = null;
    _navigate = null;
    _watch = null;
    _sheets = [];
    _modals = [];
    _frame = null;
    _selected = null;
    _picked = null;
    _sheet = null;
    _read = null;
    _value = null;
    _computed = null;
    _compose = null;
    _moved = null;
    _ticker = null;
    get _clock() { return this._ticker ??= new animate_ts_1.Clock(this); }
    _timeline = null;
    get timeline() { const c = this._clock; return this._timeline ??= { get currentTime() { return c.live.size ? c.now : c.time(); } }; }
    getAnimations() { return (0, animate_ts_1.getAnimations)(this, true); }
    _selection;
    readyState = 'complete';
    visibilityState = 'visible';
    hidden = false;
    cookie = '';
    referrer = '';
    compatMode = 'CSS1Compat';
    characterSet = 'UTF-8';
    contentType = 'text/html';
    designMode = 'off';
    dir = '';
    currentScript = null;
    fullscreenElement = null;
    pointerLockElement = null;
    doctype = null;
    implementation = { createHTMLDocument: () => { const keep = latest, doc = createDocument(); latest = keep; return doc; }, hasFeature: () => true };
    constructor() { super(null); this.ownerDocument = this; this._selection = new range_ts_1.Selection(this); }
    get nodeType() { return 9; }
    get nodeName() { return '#document'; }
    _eventParent() { return this.defaultView; }
    _changed() { super._changed(); this._rootChanged = true; this._wake?.(); }
    _listen(_t) { const h = this.documentElement; if (h)
        markLower(h); }
    get documentElement() { return this.children[0] ?? null; }
    _section(name) { for (let n = this.documentElement?._first ?? null; n; n = n._next)
        if (n instanceof Element && n.localName === name)
            return n; return null; }
    get head() { return this._section('head'); }
    get body() { return this._section('body'); }
    set body(el) { const old = this.body; if (old)
        old.replaceWith(el);
    else
        this.documentElement.append(el); }
    get scrollingElement() { return this.documentElement; }
    get activeElement() {
        let a = this._active;
        for (let r = a?.getRootNode(); r instanceof ShadowRoot; r = a.getRootNode())
            a = r.host;
        return a ?? this.body;
    }
    get URL() { return this.baseURI; }
    get documentURI() { return this.baseURI; }
    get location() { return this.defaultView?.location; }
    set location(v) { this.defaultView.location = v; }
    get domain() { return this.location?.hostname ?? ''; }
    get scripts() { return this.querySelectorAll('script'); }
    get forms() { return this.querySelectorAll('form'); }
    get images() { return this.querySelectorAll('img'); }
    get links() { return this.querySelectorAll('a[href]'); }
    get title() { return (this.querySelector('title')?.textContent ?? '').replace(/\s+/g, ' ').trim(); }
    set title(v) {
        let el = this.querySelector('title');
        if (!el)
            this.head?.appendChild(el = this.createElement('title'));
        if (el)
            el.textContent = v;
    }
    get textContent() { return null; }
    set textContent(_v) { }
    get adoptedStyleSheets() { return this._sheets; }
    set adoptedStyleSheets(list) { this._sheets = [...list]; this._sheetsChanged(this); }
    get styleSheets() { return (0, exports.listOf)(this.querySelectorAll('style,link').map((s) => s.sheet).filter(Boolean)); }
    get fonts() { return { ready: Promise.resolve(), status: 'loaded', add() { }, delete() { }, check: () => true, load: () => Promise.resolve([]), addEventListener() { }, removeEventListener() { } }; }
    hasFocus() { return true; }
    createElement(name, options) {
        name = String(name).toLowerCase();
        if (!/^[a-z][^\s/>]*$/.test(name))
            throw new DOMException(`The tag name provided ('${name}') is not a valid name.`, 'InvalidCharacterError');
        const el = create(this, exports.HTML, name);
        if (options?.is) {
            el.setAttribute('is', options.is);
            el._def = null;
            el._hot = true;
        }
        if (el._def === null)
            (0, custom_ts_1.upgrade)(el);
        return el;
    }
    createElementNS(ns, name) { return ns === exports.HTML || ns === null ? this.createElement(name) : create(this, ns, name); }
    createTextNode(data) { return new Text(data, this); }
    createComment(data) { return new Comment(data, this); }
    createDocumentFragment() { return new DocumentFragment(this); }
    createEvent(kind) { return new (events_ts_1.eventClasses[kind.replace(/s$/, '')] ?? events_ts_1.Event)(''); }
    createRange() { return new range_ts_1.Range(this); }
    createTreeWalker(root, what = 0xffffffff, filter = null) { return new range_ts_1.TreeWalker(root, what, filter); }
    createNodeIterator(root, what = 0xffffffff, filter = null) { return new range_ts_1.TreeWalker(root, what, filter, true); }
    getSelection() { return this._selection; }
    importNode(n, deep = false) { const copy = n.cloneNode(deep); adopt(copy, this); (0, custom_ts_1.upgradeTree)(copy); return copy; }
    adoptNode(n) { n.remove(); adopt(n, this); return n; }
    _parse(html, context) { const f = new DocumentFragment(this); (0, html_ts_1.parseInto)(f, String(html), context); return f; }
    _plain(name) { return create(this, exports.HTML, name); }
    getElementById(id) { return byId(this._first, String(id)); }
    getElementsByName(name) { return this.querySelectorAll(`[name=${JSON.stringify(name)}]`); }
    _copy() { return this.implementation.createHTMLDocument(); }
    elementFromPoint(x, y) { return this._layout?.hit?.(x, y) ?? null; }
    elementsFromPoint(x, y) { const out = []; for (let e = this.elementFromPoint(x, y); e; e = e.parentElement)
        out.push(e); return out; }
    execCommand() { return false; }
    write(html) { this.body.insertAdjacentHTML('beforeend', html); }
}
exports.Document = Document;
for (const n of ('click dblclick auxclick contextmenu mousedown mouseup mousemove mouseover mouseout mouseenter mouseleave wheel pointerdown pointerup pointermove pointerover pointerout pointerenter pointerleave pointercancel ' +
    'gotpointercapture lostpointercapture touchstart touchend touchmove touchcancel keydown keyup keypress input beforeinput change submit reset invalid select focus blur scroll scrollend load error abort toggle beforetoggle close cancel ' +
    'drag dragstart dragend dragenter dragleave dragover drop copy cut paste animationstart animationend animationiteration animationcancel transitionrun transitionstart transitionend transitioncancel ' +
    'play pause playing ended timeupdate volumechange loadeddata loadedmetadata canplay canplaythrough durationchange progress seeked seeking stalled suspend waiting resize').split(' '))
    for (const c of [HTMLElement, SVGElement, Document])
        Object.defineProperty(c.prototype, 'on' + n, { value: null, writable: true, configurable: true, enumerable: true });
function markStyle(el) {
    if (!el._c) {
        markOwner(el);
        return;
    }
    if (el._f & exports.STYLE)
        return;
    el._f |= exports.STYLE;
    const doc = el.ownerDocument;
    doc._dirtyStyle.push(el);
    doc._wake?.();
}
function markKids(el) {
    if (!el._c) {
        markOwner(el);
        return;
    }
    if (el._f & exports.KIDS)
        return;
    el._f |= exports.KIDS;
    const doc = el.ownerDocument;
    doc._dirtyKids.push(el);
    doc._wake?.();
}
function markLower(el) {
    if (!el._c) {
        markOwner(el);
        return;
    }
    if (el._f & exports.LOWER)
        return;
    el._f |= exports.LOWER;
    const doc = el.ownerDocument;
    doc._dirtyLower.push(el);
    doc._wake?.();
}
function markText(n) {
    const p = n._parent;
    if (p instanceof Element)
        markLower(p);
    else if (p instanceof ShadowRoot)
        markLower(p.host);
}
function markSlots(host) {
    const shadow = host._shadow;
    if (!shadow)
        return;
    for (const slot of shadow.querySelectorAll('slot')) {
        markKids(slot);
        slot._assigned();
    }
}
function markOwner(el) {
    if (el.localName === 'title') {
        const doc = el.ownerDocument;
        doc._titleChanged = true;
        doc._wake?.();
        return;
    }
    let p = el._parent;
    while (p instanceof Element && !p._c)
        p = p._parent;
    if (p instanceof Element && OPAQUE.has(p.localName))
        markLower(p);
}
function createDocument() {
    const doc = latest = new Document();
    const html = doc.createElement('html');
    html.append(doc.createElement('head'), doc.createElement('body'));
    doc.appendChild(html);
    return doc;
}
const createRegistry = (doc) => (0, custom_ts_1.customElements)(() => doc.documentElement);
exports.createRegistry = createRegistry;
function isElement(n) { return n instanceof Element; }
},
"dom/src/animate.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.Clock = exports.Animation = exports.KeyframeEffect = void 0;
exports.keyframes = keyframes;
exports.overlay = overlay;
exports.animate = animate;
exports.getAnimations = getAnimations;
const motion_1 = require("css/src/next/motion.ts");
const dom_ts_1 = require("dom/src/dom.ts");
const events_ts_1 = require("dom/src/events.ts");
const property = (k) => k === 'cssOffset' ? 'offset' : k === 'cssFloat' ? 'float' : k.startsWith('--') ? k : (0, dom_ts_1.hyphen)(k);
const camel = (k) => k.startsWith('--') ? k : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const UNITLESS = /^(opacity|z-index|order|flex(-grow|-shrink)?|line-height|font-weight|scale|orphans|widows|zoom|aspect-ratio|(fill|stroke|flood|stop)-opacity|stroke-(dasharray|dashoffset|miterlimit|width))$/;
const cssText = (k, v) => typeof v === 'number' && v !== 0 && !UNITLESS.test(k) && !k.startsWith('--') ? v + 'px' : String(v);
function keyframes(input) {
    let list = [];
    if (input == null)
        return list;
    if (typeof input[Symbol.iterator] === 'function')
        for (const f of input) {
            const style = {};
            for (const k in f)
                if (!/^(offset|easing|composite)$/.test(k) && f[k] != null) {
                    const p = property(k);
                    style[p] = cssText(p, f[k]);
                }
            list.push({ offset: f.offset ?? null, at: 0, easing: f.easing ?? 'linear', composite: f.composite ?? 'auto', style });
        }
    else {
        const by = new Map(), all = (v) => Array.isArray(v) ? v : [v], offsets = input.offset === undefined ? [] : all(input.offset), eases = input.easing === undefined ? ['linear'] : all(input.easing);
        for (const k in input)
            if (!/^(offset|easing|composite)$/.test(k) && input[k] != null) {
                const values = all(input[k]), p = property(k);
                values.forEach((v, i) => {
                    const at = offsets[i] ?? (values.length === 1 ? 1 : i / (values.length - 1));
                    let f = by.get(at);
                    if (!f)
                        by.set(at, f = { offset: at, at, easing: 'linear', composite: 'auto', style: {} });
                    if (v != null)
                        f.style[p] = cssText(p, v);
                });
            }
        list = [...by.values()].sort((a, b) => a.at - b.at);
        list.forEach((f, i) => { f.easing = eases[i % eases.length]; });
    }
    let last = 0;
    for (const f of list)
        if (f.offset !== null) {
            if (!(f.offset >= last && f.offset <= 1))
                throw new TypeError('Offsets must be between 0 and 1, in order.');
            last = f.offset;
        }
    const n = list.length;
    list.forEach((f, i) => { f.at = f.offset ?? (i === n - 1 ? 1 : i === 0 ? 0 : NaN); });
    for (let i = 1, from = 0; i < n; i++)
        if (!Number.isNaN(list[i].at)) {
            for (let k = from + 1; k < i; k++)
                list[k].at = list[from].at + (list[i].at - list[from].at) * (k - from) / (i - from);
            from = i;
        }
    return list;
}
const TIMING = { delay: 0, endDelay: 0, fill: 'auto', iterationStart: 0, iterations: 1, duration: 'auto', direction: 'normal', easing: 'linear' };
class KeyframeEffect {
    target;
    pseudoElement;
    composite;
    _frames;
    _timing = { ...TIMING };
    _ease = (t) => t;
    _owner = null;
    constructor(target, frames, options = {}) {
        if (typeof options === 'number')
            options = { duration: options };
        this.target = target;
        this._frames = keyframes(frames);
        this.pseudoElement = options?.pseudoElement ?? null;
        this.composite = options?.composite ?? 'replace';
        this.updateTiming(options);
    }
    getKeyframes() { return this._frames.map(f => ({ offset: f.offset, computedOffset: f.at, easing: f.easing, composite: f.composite, ...Object.fromEntries(Object.entries(f.style).map(([k, v]) => [camel(k), v])) })); }
    setKeyframes(frames) { this._frames = keyframes(frames); this._owner?._touch(); }
    getTiming() { return { ...this._timing }; }
    updateTiming(o = {}) {
        for (const k in TIMING)
            if (o?.[k] !== undefined)
                this._timing[k] = o[k];
        const t = this._timing;
        if (t.duration !== 'auto' && !(t.duration >= 0))
            throw new TypeError('duration must be non-negative or auto.');
        if (!(t.iterations >= 0))
            throw new TypeError('iterationCount must be non-negative.');
        this._ease = (0, motion_1.easing)(t.easing);
        this._owner?._touch();
    }
    get _duration() { return Number(this._timing.duration === 'auto' ? 0 : this._timing.duration); }
    get _active() { const d = this._duration, n = this._timing.iterations; return d && n ? d * n : 0; }
    get _end() { return Math.max(0, this._timing.delay + this._active + this._timing.endDelay); }
    _at(local, rate = 1) {
        if (local === null)
            return ['idle', null, null];
        const t = this._timing, d = this._duration, active = this._active, end = this._end, start = Math.max(0, Math.min(t.delay, end)), stop = Math.max(0, Math.min(t.delay + active, end));
        const phase = local < start || rate < 0 && local === start ? 'before' : local > stop || rate >= 0 && local === stop ? 'after' : 'active';
        const time = phase === 'active' ? local - t.delay : phase === 'before' ? /^(backwards|both)$/.test(t.fill) ? 0 : null : /^(forwards|both)$/.test(t.fill) ? Math.max(0, Math.min(local - t.delay, active)) : null;
        if (time === null)
            return [phase, null, null];
        const overall = (d ? time / d : phase === 'before' ? 0 : t.iterations) + t.iterationStart;
        let p = overall === Infinity ? t.iterationStart % 1 : overall % 1;
        if (p === 0 && phase !== 'before' && time === active && t.iterations)
            p = 1;
        const i = overall === Infinity ? Infinity : p === 1 ? Math.floor(overall) - 1 : Math.floor(overall);
        const back = t.direction === 'reverse' || t.direction !== 'normal' && (i + (t.direction === 'alternate-reverse' ? 1 : 0)) % 2 === 1;
        return [phase, this._ease(back ? 1 - p : p), i];
    }
    getComputedTiming() {
        const a = this._owner, [, progress, currentIteration] = this._at(a ? a.currentTime : null, a?.playbackRate);
        return { ...this._timing, fill: this._timing.fill === 'auto' ? 'none' : this._timing.fill, duration: this._duration, activeDuration: this._active, endTime: this._end, localTime: a ? a.currentTime : null, progress, currentIteration };
    }
    _write(p, out, base) {
        const props = new Set(this._frames.flatMap(f => Object.keys(f.style)));
        for (const k of props) {
            const list = this._frames.filter(f => k in f.style), under = () => out[k] ?? base(k), first = list[0], last = list.at(-1);
            if (first.at > 0)
                list.unshift({ ...first, at: 0, easing: 'linear', composite: 'replace', style: { [k]: under() } });
            if (last.at < 1)
                list.push({ ...last, at: 1, composite: 'replace', style: { [k]: under() } });
            let i = 0;
            while (i < list.length - 2 && list[i + 1].at <= p)
                i++;
            const a = list[i], b = list[i + 1] ?? a, t = b.at === a.at ? 1 : (p - a.at) / (b.at - a.at);
            const value = (f) => (f.composite === 'auto' ? this.composite : f.composite) === 'replace' ? f.style[k] : add(k, under(), f.style[k]);
            out[k] = a === b ? value(a) : (0, motion_1.interpolate)(k, value(a), value(b), easingOf(a.easing)(t));
        }
    }
}
exports.KeyframeEffect = KeyframeEffect;
function add(k, under, v) {
    if (/^(transform|filter|box-shadow|text-shadow)$/.test(k))
        return under === 'none' || !under ? v : v === 'none' ? under : under + (k.endsWith('shadow') ? ', ' : ' ') + v;
    const a = parseFloat(under), b = parseFloat(v);
    return Number.isFinite(a) && Number.isFinite(b) && under.replace(/^[-+\d.e]+/, '') === v.replace(/^[-+\d.e]+/, '') ? a + b + v.replace(/^[-+\d.e]+/, '') : v;
}
const eases = new Map();
const easingOf = (css) => { let f = eases.get(css); if (!f) {
    if (eases.size > 500)
        eases.clear();
    eases.set(css, f = (0, motion_1.easing)(css));
} return f; };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); promise.catch(() => { }); return { promise, resolve, reject, done: false }; };
let order = 0;
class Animation extends events_ts_1.EventTarget {
    id = '';
    effect;
    timeline;
    onfinish = null;
    oncancel = null;
    onremove = null;
    replaceState = 'active';
    pending = false;
    _doc;
    _start = null;
    _hold = null;
    _rate = 1;
    _finished = deferred();
    _ready = Promise.resolve(this);
    _order = order++;
    _css = null;
    constructor(effect = null, timeline) {
        super();
        this._doc = effect?.target?.ownerDocument ?? globalThis.document;
        this.effect = effect;
        this.timeline = timeline === undefined ? this._doc?.timeline : timeline;
        if (effect)
            effect._owner = this;
    }
    get _clock() { const c = this._doc._clock; return c.asked ? c.now : c.now = c.time(); }
    get ready() { return this._ready; }
    get finished() { return this._finished.promise; }
    get startTime() { return this._start; }
    set startTime(v) { const now = this.currentTime; this._start = v; this._hold = v === null ? now : null; this._touch(); }
    get currentTime() { return this._hold ?? (this._start === null ? null : (this._clock - this._start) * this._rate); }
    set currentTime(v) {
        if (v === null) {
            if (this.currentTime !== null)
                throw new TypeError('currentTime may not be changed from resolved to unresolved');
            return;
        }
        if (this._hold !== null || this._start === null || !this._rate) {
            this._hold = v;
            if (this._start !== null) {
                this._start = null;
                if (this._playing)
                    this._go(v);
            }
        }
        else
            this._go(v);
        this._touch();
    }
    _playing = false;
    _go(at) { this._hold = null; this._start = this._clock - at / (this._rate || 1); if (!this._rate)
        this._hold = at; }
    get playbackRate() { return this._rate; }
    set playbackRate(v) { const now = this.currentTime; this._rate = v; if (now !== null && this._playing)
        this._go(now); this._touch(); }
    updatePlaybackRate(v) { this.playbackRate = v; }
    get playState() {
        const t = this.currentTime;
        return t === null ? 'idle' : !this._playing ? 'paused' : this._over(t) ? 'finished' : 'running';
    }
    _over(t) { return this._rate > 0 ? t >= (this.effect?._end ?? 0) : this._rate < 0 && t <= 0; }
    play() {
        const end = this.effect?._end ?? 0, t = this.currentTime;
        const at = this._rate >= 0 ? t === null || t < 0 || t >= end ? 0 : t : t === null || t <= 0 || t > end ? end : t;
        if (at === Infinity)
            throw new DOMException('Cannot play a reversed animation without an end.', 'InvalidStateError');
        this._playing = true;
        this._go(at);
        if (this._finished.done)
            this._finished = deferred();
        this._ready = Promise.resolve(this);
        this._touch();
    }
    pause() { const t = this.currentTime ?? (this._rate >= 0 ? 0 : this.effect?._end ?? 0); this._playing = false; this._hold = t; this._start = null; if (this._finished.done)
        this._finished = deferred(); this._touch(); }
    reverse() { const t = this.currentTime; this._rate = -this._rate; if (t !== null)
        this._hold = t; this.play(); }
    finish() {
        const end = this.effect?._end ?? 0;
        if (!this._rate || this._rate > 0 && end === Infinity)
            throw new DOMException('Cannot finish an animation without an end.', 'InvalidStateError');
        this._playing = true;
        this._go(this._rate > 0 ? end : 0);
        this._settle();
        this._touch();
    }
    cancel() {
        if (this.currentTime === null)
            return;
        this._start = this._hold = null;
        this._playing = false;
        if (!this._finished.done)
            this._finished.reject(new DOMException('The user aborted a request.', 'AbortError'));
        this._finished = deferred();
        this._tell('cancel', null);
        this._touch();
    }
    persist() { this.replaceState = 'persisted'; }
    commitStyles() {
        const el = this.effect?.target;
        if (!el?.isConnected)
            throw new DOMException('Target element is not rendered.', 'InvalidStateError');
        const now = overlay(el, this);
        for (const k of new Set(this.effect._frames.flatMap(f => Object.keys(f.style))))
            if (now[k] !== undefined)
                el.style.setProperty(k, now[k]);
    }
    _tell(type, currentTime) { const ev = new events_ts_1.AnimationPlaybackEvent(type, { currentTime, timelineTime: this._clock }); queueMicrotask(() => (0, events_ts_1.dispatch)(this, ev)); }
    _settle() {
        const t = this.currentTime;
        if (t === null || !this._playing || !this._over(t))
            return;
        this._hold = this._rate > 0 ? Math.min(t, this.effect?._end ?? 0) : 0;
        if (this._finished.done)
            return;
        this._finished.done = true;
        this._finished.resolve(this);
        this._tell('finish', this._hold);
    }
    _native = null;
    _turn = 0;
    _touch() { this._turn++; this._doc?._clock.add(this); }
    get _live() { return this.currentTime !== null && (this.playState !== 'finished' || this.effect?._at(this.currentTime, this._rate)[1] !== null); }
}
exports.Animation = Animation;
function overlay(el, last, drawn = false) {
    const out = {}, base = (p) => el.ownerDocument._value?.(el, p) ?? el._style?.[camel(p)] ?? '';
    for (const a of el._anims ?? []) {
        if (drawn && a._native)
            continue;
        const p = a.effect._at(a.currentTime, a._rate)[1];
        if (p !== null)
            a.effect._write(p, out, base);
        if (a === last)
            break;
    }
    return out;
}
const rank = (a) => a._css ? a._css.kind === 'transition' ? 0 : 1 : 2;
class Clock {
    now = 0;
    doc;
    live = new Set();
    asked = false;
    constructor(doc) { this.doc = doc; this.now = this.time(); }
    time() { return globalThis.performance?.now() ?? Date.now(); }
    add(a) {
        this.live.add(a);
        const el = a.effect?.target;
        if (el) {
            const list = (el._anims ??= []);
            if (!list.includes(a)) {
                list.push(a);
                list.sort((x, y) => rank(x) - rank(y) || x._order - y._order);
            }
            this.show(el);
        }
        this.plan();
    }
    timer = null;
    plan() {
        const view = this.doc.defaultView ?? globalThis;
        if (this.timer !== null) {
            view.clearTimeout(this.timer);
            this.timer = null;
        }
        if (!this.live.size)
            return;
        let wait = Infinity;
        for (const a of this.live) {
            if (!a._native) {
                this.ask();
                return;
            }
            const e = a.effect, t = a.currentTime, d = e._duration, from = t - e._timing.delay;
            wait = Math.min(wait, from < 0 ? -from : a._css?.kind === 'animation' ? Math.min(e._end - t, d - from % d) : e._end - t);
        }
        if (wait < 0x7fffffff)
            this.timer = view.setTimeout(() => { this.timer = null; this.tick(); }, Math.max(0, Math.ceil(wait)));
    }
    ask() {
        if (this.asked)
            return;
        this.asked = true;
        const raf = this.doc.defaultView?.requestAnimationFrame, run = () => { this.asked = false; this.tick(); };
        if (raf)
            raf(run);
        else
            setTimeout(run, 16);
    }
    tick() {
        this.now = this.time();
        const els = new Set();
        for (const a of [...this.live]) {
            a._settle();
            if (a._css)
                this.tell(a);
            const el = a.effect?.target, going = a.playState === 'running';
            if (el) {
                if (!a._live) {
                    el._anims = el._anims.filter((x) => x !== a);
                    if (!el._anims.length)
                        el._anims = null;
                }
                els.add(el);
            }
            if (!going)
                this.live.delete(a);
        }
        for (const el of els)
            try {
                this.show(el);
            }
            catch (e) {
                (0, events_ts_1.reportError)(e);
            }
        this.plan();
    }
    show(el) {
        this.doc._compose?.(el);
        const next = el._anims ? overlay(el, null, true) : null, old = el._over;
        if (!old && (!next || !Object.keys(next).length))
            return;
        let same = !!next && !!old;
        if (same) {
            for (const k in next)
                if (next[k] !== old[k])
                    same = false;
            for (const k in old)
                if (!(k in next))
                    same = false;
        }
        if (same)
            return;
        el._over = next && Object.keys(next).length ? next : null;
        if (this.doc._moved)
            this.doc._moved(el);
        else
            (0, dom_ts_1.markStyle)(el);
    }
    style(el, old, next, find) {
        const mine = (el._anims ?? []).filter(a => a._css);
        if (old || next.start)
            for (const m of (0, motion_1.transitions)(old ?? next.start, next)) {
                const to = m.frames[1].style[m.name], was = mine.find(a => a._css.kind === 'transition' && a._css.name === m.name);
                if (was) {
                    if (was._css.to === to)
                        continue;
                    const now = overlay(el)[m.name];
                    if (now !== undefined)
                        m.frames[0].style[m.name] = now;
                    this.stop(was);
                }
                this.start(el, m, to);
            }
        const names = next.raw['animation-name'] ? (0, motion_1.animations)(next, find) : NONE;
        if (!names.length && !mine.some(a => a._css.kind === 'animation'))
            return;
        const kept = new Set();
        for (const m of names) {
            const was = mine.find(a => a._css.kind === 'animation' && a._css.name === m.name && !kept.has(a));
            if (!was) {
                this.start(el, m);
                continue;
            }
            kept.add(was);
            if (m.paused && was._playing)
                was.pause();
            else if (!m.paused && !was._playing && was.currentTime !== null)
                was.play();
        }
        for (const a of mine)
            if (a._css.kind === 'animation' && !kept.has(a))
                this.stop(a);
    }
    start(el, m, to) {
        const effect = new KeyframeEffect(el, m.frames.map(f => ({ ...f.style, offset: f.offset, easing: f.easing })), { duration: m.ms, delay: m.delay, iterations: m.iterations, direction: m.direction, fill: m.fill, easing: m.easing });
        const a = new Animation(effect);
        a._css = { kind: m.kind, name: m.name, to, phase: '', turn: 0 };
        if (m.kind === 'transition')
            a.transitionProperty = m.name;
        else
            a.animationName = m.name;
        a.play();
        if (m.paused)
            a.pause();
        if (m.kind === 'transition')
            this.fire(a, 'transitionrun', 0);
        this.tell(a);
    }
    stop(a) {
        const over = a.playState === 'finished';
        const t = Math.max(0, a.currentTime ?? 0);
        a.cancel();
        if (!over)
            this.fire(a, a._css.kind + 'cancel', t);
    }
    gone(el) { for (const a of [...(el._anims ?? [])]) {
        if (a._css)
            this.stop(a);
        this.live.delete(a);
    } }
    tell(a) {
        const c = a._css, e = a.effect, [phase, , turn] = e._at(a.currentTime, a._rate);
        if (phase === 'idle')
            return;
        const began = c.phase === 'active' || c.phase === 'after';
        if ((phase === 'active' || phase === 'after') && !began)
            this.fire(a, c.kind + 'start', 0);
        if (phase === 'active' && c.kind === 'animation' && began && turn !== null && turn > c.turn)
            this.fire(a, 'animationiteration', turn * e._duration);
        if (phase === 'after' && c.phase !== 'after')
            this.fire(a, c.kind + 'end', e._active);
        c.phase = phase;
        c.turn = turn ?? c.turn;
    }
    fire(a, type, ms) {
        const el = a.effect.target, init = { bubbles: true, isTrusted: true, elapsedTime: ms / 1000 };
        const ev = a._css.kind === 'transition' ? new events_ts_1.TransitionEvent(type, { ...init, propertyName: a._css.name }) : new events_ts_1.AnimationEvent(type, { ...init, animationName: a._css.name });
        queueMicrotask(() => (0, events_ts_1.dispatch)(el, ev));
    }
}
exports.Clock = Clock;
const NONE = [];
function animate(el, frames, options = {}) {
    const a = new Animation(new KeyframeEffect(el, frames, options), options?.timeline);
    if (options?.id)
        a.id = options.id;
    a.play();
    return a;
}
function getAnimations(root, subtree) {
    const all = root.nodeType === 9 ? root.querySelectorAll('*') : [root, ...(subtree ? root.querySelectorAll('*') : [])];
    return [...all].flatMap((e) => e._anims ?? []).filter((a) => a._live);
}
},
"dom/src/events.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventTarget = exports.current = exports.eventClasses = exports.MediaQueryListEvent = exports.AnimationPlaybackEvent = exports.AnimationEvent = exports.TransitionEvent = exports.ToggleEvent = exports.ClipboardEvent = exports.ProgressEvent = exports.PromiseRejectionEvent = exports.ErrorEvent = exports.CloseEvent = exports.MessageEvent = exports.StorageEvent = exports.HashChangeEvent = exports.PopStateEvent = exports.SubmitEvent = exports.CustomEvent = exports.CompositionEvent = exports.FocusEvent = exports.InputEvent = exports.KeyboardEvent = exports.DragEvent = exports.WheelEvent = exports.PointerEvent = exports.MouseEvent = exports.UIEvent = exports.Event = void 0;
exports.reportError = reportError;
exports.dispatch = dispatch;
class Event {
    static NONE = 0;
    static CAPTURING_PHASE = 1;
    static AT_TARGET = 2;
    static BUBBLING_PHASE = 3;
    type;
    bubbles;
    cancelable;
    composed;
    defaultPrevented = false;
    isTrusted;
    timeStamp = now();
    _target = null;
    _at = null;
    _phase = 0;
    _stop = false;
    _stopNow = false;
    _passive = false;
    _path = [];
    constructor(type, init) {
        this.type = String(type);
        this.bubbles = !!init?.bubbles;
        this.cancelable = !!init?.cancelable;
        this.composed = !!init?.composed;
        this.isTrusted = !!init?.isTrusted;
    }
    get target() { return this._target; }
    get srcElement() { return this._target; }
    get currentTarget() { return this._at; }
    get eventPhase() { return this._phase; }
    get cancelBubble() { return this._stop; }
    set cancelBubble(v) { if (v)
        this._stop = true; }
    get returnValue() { return !this.defaultPrevented; }
    set returnValue(v) { if (v === false)
        this.preventDefault(); }
    preventDefault() { if (this.cancelable && !this._passive)
        this.defaultPrevented = true; }
    stopPropagation() { this._stop = true; }
    stopImmediatePropagation() { this._stop = this._stopNow = true; }
    composedPath() { return this._path.slice(); }
    initEvent(type, bubbles = false, cancelable = false) { this.type = type; this.bubbles = bubbles; this.cancelable = cancelable; }
    getModifierState(key) { return !!this[{ Control: 'ctrlKey', Shift: 'shiftKey', Alt: 'altKey', Meta: 'metaKey' }[key] ?? '']; }
}
exports.Event = Event;
const now = () => globalThis.performance?.now() ?? 0;
const kind = (Base, fields) => class extends Base {
    constructor(type, init) {
        super(type, init);
        for (const k in fields)
            this[k] = init?.[k] === undefined ? fields[k] : init[k];
    }
};
const KEYS = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
exports.UIEvent = kind(Event, { detail: 0, view: null });
class MouseEvent extends kind(exports.UIEvent, { ...KEYS, clientX: 0, clientY: 0, screenX: 0, screenY: 0, movementX: 0, movementY: 0, button: 0, buttons: 0, relatedTarget: null }) {
    get x() { return this.clientX; }
    get y() { return this.clientY; }
    get pageX() { return this.x + globalThis.scrollX || this.x; }
    get pageY() { return this.y + globalThis.scrollY || this.y; }
    get offsetX() { return this.x - (this.target?.getBoundingClientRect?.().left ?? 0); }
    get offsetY() { return this.y - (this.target?.getBoundingClientRect?.().top ?? 0); }
}
exports.MouseEvent = MouseEvent;
exports.PointerEvent = kind(MouseEvent, { pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1, pressure: 0, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0 });
class WheelEvent extends kind(MouseEvent, { deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0 }) {
    static DOM_DELTA_PIXEL = 0;
    static DOM_DELTA_LINE = 1;
    static DOM_DELTA_PAGE = 2;
}
exports.WheelEvent = WheelEvent;
exports.DragEvent = kind(MouseEvent, { dataTransfer: null });
exports.KeyboardEvent = kind(exports.UIEvent, { ...KEYS, key: '', code: '', location: 0, keyCode: 0, which: 0, charCode: 0, repeat: false, isComposing: false });
exports.InputEvent = kind(exports.UIEvent, { data: null, inputType: '', isComposing: false });
exports.FocusEvent = kind(exports.UIEvent, { relatedTarget: null });
exports.CompositionEvent = kind(exports.UIEvent, { data: '' });
exports.CustomEvent = kind(Event, { detail: null });
exports.SubmitEvent = kind(Event, { submitter: null });
exports.PopStateEvent = kind(Event, { state: null });
exports.HashChangeEvent = kind(Event, { oldURL: '', newURL: '' });
exports.StorageEvent = kind(Event, { key: null, oldValue: null, newValue: null, url: '', storageArea: null });
exports.MessageEvent = kind(Event, { data: null, origin: '', lastEventId: '', source: null, ports: [] });
exports.CloseEvent = kind(Event, { code: 0, reason: '', wasClean: false });
exports.ErrorEvent = kind(Event, { error: null, message: '', filename: '', lineno: 0, colno: 0 });
exports.PromiseRejectionEvent = kind(Event, { promise: null, reason: undefined });
exports.ProgressEvent = kind(Event, { lengthComputable: false, loaded: 0, total: 0 });
exports.ClipboardEvent = kind(Event, { clipboardData: null });
exports.ToggleEvent = kind(Event, { oldState: '', newState: '' });
exports.TransitionEvent = kind(Event, { propertyName: '', elapsedTime: 0, pseudoElement: '' });
exports.AnimationEvent = kind(Event, { animationName: '', elapsedTime: 0, pseudoElement: '' });
exports.AnimationPlaybackEvent = kind(Event, { currentTime: null, timelineTime: null });
exports.MediaQueryListEvent = kind(Event, { matches: false, media: '' });
exports.eventClasses = {
    Event, UIEvent: exports.UIEvent, MouseEvent: MouseEvent, PointerEvent: exports.PointerEvent, WheelEvent: WheelEvent, DragEvent: exports.DragEvent, KeyboardEvent: exports.KeyboardEvent, InputEvent: exports.InputEvent, FocusEvent: exports.FocusEvent, CompositionEvent: exports.CompositionEvent, CustomEvent: exports.CustomEvent, SubmitEvent: exports.SubmitEvent, PopStateEvent: exports.PopStateEvent,
    HashChangeEvent: exports.HashChangeEvent, StorageEvent: exports.StorageEvent, MessageEvent: exports.MessageEvent, CloseEvent: exports.CloseEvent, ErrorEvent: exports.ErrorEvent, PromiseRejectionEvent: exports.PromiseRejectionEvent, ProgressEvent: exports.ProgressEvent, ClipboardEvent: exports.ClipboardEvent, ToggleEvent: exports.ToggleEvent, TransitionEvent: exports.TransitionEvent, AnimationEvent: exports.AnimationEvent, AnimationPlaybackEvent: exports.AnimationPlaybackEvent, MediaQueryListEvent: exports.MediaQueryListEvent,
};
for (const k in exports.eventClasses)
    Object.defineProperty(exports.eventClasses[k], 'name', { value: k, configurable: true });
function reportError(error) {
    const g = globalThis;
    const report = g.reportError;
    if (typeof report === 'function' && report !== reportError)
        report(error);
    else if (g._ls?.error?.length) {
        const ev = new exports.ErrorEvent('error', { error, message: String(error?.message ?? error), cancelable: true });
        invoke(g, ev, false);
        if (!ev.defaultPrevented)
            g.console.error(error);
    }
    else
        g.console.error(error);
}
function invoke(node, ev, capture) {
    const list = node._ls?.[ev.type];
    ev._at = node;
    node._react?.(ev, capture);
    if (ev._stopNow)
        return;
    if (list)
        for (const l of list.slice()) {
            if (l.capture !== capture || l.gone)
                continue;
            if (l.once)
                off(node, ev.type, l);
            ev._passive = l.passive;
            try {
                typeof l.fn === 'function' ? l.fn.call(node, ev) : l.fn.handleEvent(ev);
            }
            catch (e) {
                reportError(e);
            }
            ev._passive = false;
            if (ev._stopNow)
                return;
        }
    if (!capture) {
        const fn = node['on' + ev.type];
        if (typeof fn === 'function')
            try {
                if (fn.call(node, ev) === false)
                    ev.preventDefault();
            }
            catch (e) {
                reportError(e);
            }
    }
}
function off(node, type, l) {
    l.gone = true;
    node._ls[type] = node._ls[type].filter((x) => x !== l);
    node._listen?.(type);
}
function dispatch(target, ev) {
    let foreign;
    if (!(ev instanceof Event)) {
        foreign = ev;
        ev = new Event(ev.type, ev);
        ev.key = foreign.key;
        ev.detail = foreign.detail;
    }
    const path = [];
    let seen = null;
    let as = target;
    for (let n = target; n;) {
        path.push(n);
        seen?.push(as);
        if (n.host && n.nodeType === 11) {
            if (!ev.composed && target.getRootNode() === n)
                break;
            seen ??= path.map(() => as);
            if (as.getRootNode?.() === n)
                as = n.host;
        }
        n = n._eventParent?.() ?? null;
    }
    ev._target = target;
    ev._path = path;
    ev._stop = ev._stopNow = false;
    const before = exports.current;
    exports.current = ev;
    const at = (i) => { if (seen)
        ev._target = seen[i]; ev._phase = path[i] === ev._target ? 2 : 0; };
    try {
        for (let i = path.length - 1; i >= 0 && !ev._stop; i--) {
            at(i);
            ev._phase ||= 1;
            invoke(path[i], ev, true);
        }
        for (let i = 0; i < path.length && !ev._stop; i++) {
            at(i);
            if (!ev._phase) {
                if (!ev.bubbles) {
                    if (seen)
                        continue;
                    break;
                }
                ev._phase = 3;
            }
            invoke(path[i], ev, false);
        }
    }
    finally {
        exports.current = before;
    }
    if (seen)
        ev._target = seen.at(-1);
    ev._phase = 0;
    ev._at = null;
    ev._path = [];
    if (ev.defaultPrevented)
        foreign?.preventDefault();
    return !ev.defaultPrevented;
}
class EventTarget {
    static _wheel = false;
    static _wheelWanted = null;
    static _useWheel() { if (!EventTarget._wheel) {
        EventTarget._wheel = true;
        EventTarget._wheelWanted?.();
    } }
    _ls = undefined;
    addEventListener(type, fn, opts) {
        if (!fn)
            return;
        const o = typeof opts === 'object' && opts ? opts : { capture: !!opts };
        if (o.signal?.aborted)
            return;
        if (type === 'wheel')
            EventTarget._useWheel();
        const capture = !!o.capture;
        const all = (this._ls ??= Object.create(null));
        const list = (all[type] ??= []);
        if (list.some(l => l.fn === fn && l.capture === capture))
            return;
        list.push({ fn, capture, once: !!o.once, passive: !!o.passive, gone: false });
        o.signal?.addEventListener?.('abort', () => this.removeEventListener(type, fn, capture), { once: true });
        this._listen?.(type);
    }
    removeEventListener(type, fn, opts) {
        const capture = typeof opts === 'object' && opts ? !!opts.capture : !!opts;
        const l = this._ls?.[type]?.find(l => l.fn === fn && l.capture === capture);
        if (l)
            off(this, type, l);
    }
    dispatchEvent(ev) { return dispatch(this, ev); }
}
exports.EventTarget = EventTarget;
},
"dom/src/geometry.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.DOMRect = exports.DOMPoint = void 0;
class DOMPoint {
    x;
    y;
    z;
    w;
    constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
    static fromPoint(p = {}) { return new DOMPoint(p.x, p.y, p.z, p.w); }
    matrixTransform(m) { return new DOMPoint(m.a * this.x + m.c * this.y + m.e, m.b * this.x + m.d * this.y + m.f); }
}
exports.DOMPoint = DOMPoint;
class DOMRect {
    x;
    y;
    width;
    height;
    constructor(x = 0, y = 0, width = 0, height = 0) { this.x = x; this.y = y; this.width = width; this.height = height; }
    static fromRect(r = {}) { return new DOMRect(r.x, r.y, r.width, r.height); }
    get left() { return Math.min(this.x, this.x + this.width); }
    get right() { return Math.max(this.x, this.x + this.width); }
    get top() { return Math.min(this.y, this.y + this.height); }
    get bottom() { return Math.max(this.y, this.y + this.height); }
    toJSON() { const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left }; }
}
exports.DOMRect = DOMRect;
},
"dom/src/custom.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.customElements = exports.isDefined = exports.definitionOf = exports.making = void 0;
exports.upgrade = upgrade;
exports.react = react;
exports.attributeChanged = attributeChanged;
exports.upgradeTree = upgradeTree;
const events_ts_1 = require("dom/src/events.ts");
const byName = new Map(), byClass = new Map();
const waiting = new Map();
exports.making = { el: null };
const definitionOf = (ctor) => byClass.get(ctor);
exports.definitionOf = definitionOf;
const isDefined = (el) => !el.localName.includes('-') || !!el._def;
exports.isDefined = isDefined;
const nameOf = (el) => el.getAttribute('is') ?? el.localName;
function upgrade(el) {
    if (el._def !== null)
        return;
    const def = byName.get(nameOf(el));
    if (!def || def.tag !== el.localName)
        return;
    el._def = def;
    Object.setPrototypeOf(el, def.ctor.prototype);
    const before = exports.making.el;
    exports.making.el = el;
    try {
        new def.ctor();
    }
    catch (e) {
        el._def = undefined;
        (0, events_ts_1.reportError)(e);
        return;
    }
    finally {
        exports.making.el = before;
    }
    for (const name of el.getAttributeNames())
        attributeChanged(el, name, null, el.getAttribute(name));
}
function react(el, name, ...args) {
    if (typeof el[name] === 'function')
        try {
            el[name](...args);
        }
        catch (e) {
            (0, events_ts_1.reportError)(e);
        }
}
function attributeChanged(el, name, old, value) {
    if (el._def?.observed.has(name))
        react(el, 'attributeChangedCallback', name, old, value, null);
}
const customElements = (root) => ({
    define(name, ctor, options) {
        if (!/^[a-z][^A-Z\s/>]*-[^A-Z\s/>]*$/.test(name))
            throw new DOMException(`"${name}" is not a valid custom element name`, 'SyntaxError');
        if (byName.has(name) || byClass.has(ctor))
            throw new DOMException(`the name "${name}" or its class has already been used with this registry`, 'NotSupportedError');
        const def = { name, tag: options?.extends ?? name, ctor, observed: new Set(typeof ctor.prototype.attributeChangedCallback === 'function' ? ctor.observedAttributes ?? [] : []) };
        byName.set(name, def);
        byClass.set(ctor, def);
        const walk = (el) => {
            if (el.nodeType === 1 && nameOf(el) === name) {
                upgrade(el);
                if (el._def)
                    react(el, 'connectedCallback');
            }
            if (el.shadowRoot || el._shadow)
                walk(el._shadow);
            for (let n = el._first; n; n = n._next)
                if (n._hot)
                    walk(n);
        };
        const top = root();
        if (top?._hot)
            walk(top);
        waiting.get(name)?.resolve(ctor);
        waiting.delete(name);
    },
    get: (name) => byName.get(name)?.ctor,
    getName: (ctor) => byClass.get(ctor)?.name ?? null,
    whenDefined(name) {
        const def = byName.get(name);
        if (def)
            return Promise.resolve(def.ctor);
        let w = waiting.get(name);
        if (!w) {
            let resolve;
            const promise = new Promise(r => { resolve = r; });
            waiting.set(name, w = { promise, resolve });
        }
        return w.promise;
    },
    upgrade(node) { upgradeTree(node); },
});
exports.customElements = customElements;
function upgradeTree(node) {
    if (!node._hot)
        return;
    if (node.nodeType === 1 && node._def === null)
        upgrade(node);
    for (let n = node._first; n; n = n._next)
        upgradeTree(n);
}
},
"dom/src/html.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseInto = parseInto;
exports.serialize = serialize;
const dom_ts_1 = require("dom/src/dom.ts");
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = /^(script|style|textarea|title)$/;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', times: '×', middot: '·', bull: '•', larr: '←', rarr: '→', trade: '™' };
const decode = (s) => s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : NAMED[name] ?? all) : s;
const BLOCK = 'address article aside blockquote details div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul'.split(' ');
const ENDS = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option'], optgroup: ['option', 'optgroup'], tr: ['td', 'th', 'tr'], td: ['td', 'th'], th: ['td', 'th'], tbody: ['td', 'th', 'tr', 'thead', 'tbody'], tfoot: ['td', 'th', 'tr', 'thead', 'tbody'], thead: ['caption', 'colgroup'] };
for (const t of BLOCK)
    (ENDS[t] ??= []).push('p');
const WALL = /^(ul|ol|dl|select|table|template|button|div|section)$/;
function parseInto(top, html, context) {
    const doc = top.ownerDocument;
    let at = top;
    const up = (n) => n._parent ?? n._template;
    const token = /<!--([\s\S]*?)(?:-->|$)|<[!?]([^>]*)>|<\/([a-zA-Z][^\s>]*)\s*>|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
    let last = 0;
    const text = (s) => { if (s)
        (0, dom_ts_1.link)(at, doc.createTextNode(decode(s))); };
    for (let m; (m = token.exec(html));) {
        text(html.slice(last, m.index));
        last = token.lastIndex;
        if (m[1] !== undefined)
            (0, dom_ts_1.link)(at, doc.createComment(m[1]));
        else if (m[2] !== undefined) {
            if (m[0][1] === '?')
                (0, dom_ts_1.link)(at, doc.createComment('?' + m[2]));
        }
        else if (m[3]) {
            for (let n = at; n && n !== top; n = up(n))
                if (n.localName?.toLowerCase() === m[3].toLowerCase()) {
                    at = up(n);
                    break;
                }
        }
        else if (m[4]) {
            const near = at === top ? context ?? at : at;
            const ns = m[4] === 'svg' || (near.namespaceURI?.endsWith('svg') && near.localName !== 'foreignObject') ? 'http://www.w3.org/2000/svg'
                : m[4] === 'math' || near.namespaceURI?.endsWith('MathML') ? 'http://www.w3.org/1998/Math/MathML' : null;
            const tag = ns ? m[4] : m[4].toLowerCase(), svg = ns !== null;
            const ends = svg ? undefined : ENDS[tag];
            if (ends)
                for (let n = at; n && n !== top && n.localName && !(WALL.test(n.localName) && !ends.includes(n.localName)); n = up(n))
                    if (ends.includes(n.localName))
                        at = up(n);
            if (tag === 'tr' && at.localName === 'table') {
                const body = doc._plain('tbody');
                (0, dom_ts_1.link)(at, body);
                at = body;
            }
            const el = svg ? doc.createElementNS(ns, tag) : doc._plain(tag);
            for (const a of m[5].matchAll(/([^\s=/][^\s=/]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g))
                if (!/[<]/.test(a[1]))
                    el.setAttribute(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ''));
            (0, dom_ts_1.link)(at, el);
            if (RAW.test(el.localName)) {
                const end = html.toLowerCase().indexOf('</' + el.localName, last), stop = end < 0 ? html.length : end;
                const raw = html.slice(last, stop);
                if (raw)
                    (0, dom_ts_1.link)(el, doc.createTextNode(/^(script|style)$/.test(el.localName) ? raw : decode(raw)));
                last = end < 0 ? html.length : html.indexOf('>', end) + 1;
                token.lastIndex = last;
            }
            else if (!VOID.has(el.localName) && !(svg && /(^|[\s"'])\/$/.test(m[5]))) {
                at = el;
                if (tag === 'template') {
                    at = el.content;
                    at._template = el._parent;
                }
            }
        }
    }
    text(html.slice(last));
}
const escape = (s) => s.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const quote = (s) => s.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/"/g, '&quot;');
function serialize(node, outer) {
    if (node.nodeType === 3)
        return /^(script|style|noscript|iframe)$/.test(node.parentNode?.localName) ? node.nodeValue : escape(node.nodeValue);
    if (node.nodeType === 8)
        return `<!--${node.nodeValue}-->`;
    let inside = '';
    for (let n = (node.localName === 'template' ? node.content : node).firstChild; n; n = n.nextSibling)
        inside += serialize(n, true);
    if (!outer || node.nodeType !== 1)
        return inside;
    const el = node;
    let s = '<' + el.localName;
    for (const { name, value } of el.attributes)
        s += ` ${name}="${quote(value)}"`;
    return s + '>' + (VOID.has(el.localName) ? '' : inside + `</${el.localName}>`);
}
},
"dom/src/select.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.matches = matches;
exports.select = select;
const cache = new Map();
const PSEUDO = {
    checked: el => !!el.checked || !!el.selected,
    disabled: el => !!el.disabled,
    enabled: el => !el.disabled,
    focus: el => el.ownerDocument._active === el,
    'focus-visible': el => el.ownerDocument._active === el,
    'focus-within': el => el.contains(el.ownerDocument._active),
    empty: el => !el.firstChild,
    'first-child': el => !el.previousElementSibling,
    'last-child': el => !el.nextElementSibling,
    root: el => el.parentNode?.nodeType === 9,
};
function parse(source) {
    let i = 0;
    const fail = () => { throw new DOMException(`'${source}' is not a selector this DOM supports.`, 'SyntaxError'); };
    const name = () => {
        let out = '';
        for (; i < source.length; i++) {
            if (source[i] === '\\') {
                const hex = /^[0-9a-f]{1,6}\s?/i.exec(source.slice(i + 1));
                if (hex) {
                    out += String.fromCodePoint(parseInt(hex[0], 16));
                    i += hex[0].length;
                }
                else
                    out += source[++i];
            }
            else if (/[\w-]|[^\x00-\x7f]/.test(source[i]))
                out += source[i];
            else
                break;
        }
        return out || fail();
    };
    const list = (end) => {
        const lists = [[]];
        let comb = ' ';
        while (i < source.length && source[i] !== end) {
            const space = /^\s*([,>+~]?)\s*/.exec(source.slice(i));
            i += space[0].length;
            if (space[1] === ',') {
                lists.push([]);
                comb = ' ';
            }
            else if (space[1])
                comb = space[1];
            else if (space[0])
                comb = ' ';
            if (i >= source.length || source[i] === end)
                break;
            const tests = [];
            for (; i < source.length && !/[\s,>+~)]/.test(source[i]);) {
                const c = source[i];
                if (c === '*')
                    i++;
                else if (c === '#') {
                    i++;
                    const id = name();
                    tests.push(el => el.id === id);
                }
                else if (c === '.') {
                    i++;
                    const n = name();
                    tests.push(el => el.classList.contains(n));
                }
                else if (c === '[') {
                    const m = /^\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\]\s]+))\s*[is]?\s*)?\]/.exec(source.slice(i)) ?? fail();
                    i += m[0].length;
                    const [, attr, op] = m, v = (m[3] ?? m[4] ?? m[5] ?? '').replace(/\\(.)/g, '$1');
                    tests.push(el => {
                        const a = el.getAttribute(attr);
                        if (a === null)
                            return false;
                        switch (op) {
                            case undefined: return true;
                            case '=': return a === v;
                            case '^=': return v !== '' && a.startsWith(v);
                            case '$=': return v !== '' && a.endsWith(v);
                            case '*=': return v !== '' && a.includes(v);
                            case '~=': return a.split(/\s+/).includes(v);
                            default: return a === v || a.startsWith(v + '-');
                        }
                    });
                }
                else if (c === ':') {
                    i++;
                    const p = name();
                    if (source[i] === '(') {
                        i++;
                        if (p === 'nth-child') {
                            const end = source.indexOf(')', i), n = nth(source.slice(i, end).trim());
                            i = end + 1;
                            tests.push(el => n(el.parentElement ? el.parentElement.children.indexOf(el) + 1 : 1));
                            continue;
                        }
                        const inner = list(')');
                        i++;
                        if (p === 'not')
                            tests.push(el => !inner.some(s => test(el, s, s.length - 1)));
                        else if (p === 'is' || p === 'where')
                            tests.push(el => inner.some(s => test(el, s, s.length - 1)));
                        else if (p === 'has')
                            tests.push(el => walk(el, inner, true).length > 0);
                        else
                            fail();
                    }
                    else
                        tests.push(PSEUDO[p] ?? (p === 'scope' ? el => el === scope : fail()));
                }
                else {
                    const tag = name();
                    tests.push(el => el.localName === tag || el.localName === tag.toLowerCase());
                }
            }
            lists.at(-1).push({ comb, test: tests.length === 1 ? tests[0] : el => tests.every(t => t(el)) });
        }
        if (lists.some(l => !l.length))
            fail();
        return lists;
    };
    return list('');
}
function nth(text) {
    const m = /^(?:(even)|(odd)|(?:([+-]?\d*)n)?\s*([+-]?\s*\d+)?)$/.exec(text);
    if (!m)
        return () => false;
    const a = m[1] || m[2] ? 2 : m[3] === undefined ? 0 : m[3] === '' || m[3] === '+' ? 1 : m[3] === '-' ? -1 : Number(m[3]);
    const b = m[2] ? 1 : Number((m[4] ?? '0').replace(/\s/g, ''));
    return i => a === 0 ? i === b : (i - b) % a === 0 && (i - b) / a >= 0;
}
let scope = null;
function compiled(s) { let c = cache.get(s); if (!c)
    cache.set(s, c = parse(s.trim())); return c; }
function test(el, parts, i) {
    if (!parts[i].test(el))
        return false;
    if (i === 0)
        return true;
    switch (parts[i].comb) {
        case '>': return !!el.parentElement && test(el.parentElement, parts, i - 1);
        case '+': return !!el.previousElementSibling && test(el.previousElementSibling, parts, i - 1);
        case '~':
            for (let p = el.previousElementSibling; p; p = p.previousElementSibling)
                if (test(p, parts, i - 1))
                    return true;
            return false;
    }
    for (let p = el.parentElement; p; p = p.parentElement)
        if (test(p, parts, i - 1))
            return true;
    return false;
}
function walk(root, lists, one) {
    const out = [];
    const visit = (n) => {
        for (; n; n = n.nextSibling) {
            if (n.nodeType !== 1)
                continue;
            if (lists.some(l => test(n, l, l.length - 1))) {
                out.push(n);
                if (one)
                    return true;
            }
            if (n.firstChild && visit(n.firstChild))
                return true;
        }
        return false;
    };
    visit(root.firstChild);
    return out;
}
function matches(el, s) { scope = el; return compiled(s).some(l => test(el, l, l.length - 1)); }
function select(root, s, one) { const c = compiled(s); scope = root; return walk(root, c, one); }
},
"dom/src/range.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.TreeWalker = exports.NodeFilter = exports.Selection = exports.Range = void 0;
exports.shownText = shownText;
const events_ts_1 = require("dom/src/events.ts");
const geometry_ts_1 = require("dom/src/geometry.ts");
const size = (n) => n._data !== undefined ? n._data.length : count(n);
const count = (n) => { let i = 0; for (let c = n._first; c; c = c._next)
    i++; return i; };
const index = (n) => { let i = 0; for (let c = n._prev; c; c = c._prev)
    i++; return i; };
const child = (n, i) => { let c = n._first; while (c && i--)
    c = c._next; return c; };
const after = (n, over) => {
    if (!over && n._first)
        return n._first;
    for (; n; n = n._parent)
        if (n._next)
            return n._next;
    return null;
};
function compare(a, b) {
    if (a[0] === b[0])
        return Math.sign(a[1] - b[1]);
    const at = a[0].compareDocumentPosition(b[0]);
    if (at & 16) {
        let c = b[0];
        while (c._parent !== a[0])
            c = c._parent;
        return index(c) < a[1] ? 1 : -1;
    }
    if (at & 8) {
        let c = a[0];
        while (c._parent !== b[0])
            c = c._parent;
        return index(c) < b[1] ? -1 : 1;
    }
    return at & 4 ? -1 : 1;
}
class Range {
    static START_TO_START = 0;
    static START_TO_END = 1;
    static END_TO_END = 2;
    static END_TO_START = 3;
    _doc;
    _start;
    _end;
    constructor(doc) { this._doc = doc; this._start = this._end = [doc, 0]; }
    get startContainer() { return this._start[0]; }
    get startOffset() { return this._start[1]; }
    get endContainer() { return this._end[0]; }
    get endOffset() { return this._end[1]; }
    get collapsed() { return this._start[0] === this._end[0] && this._start[1] === this._end[1]; }
    get commonAncestorContainer() { let n = this._start[0]; while (!n.contains(this._end[0]))
        n = n._parent; return n; }
    setStart(n, i) { this._start = [n, i]; if (n.getRootNode() !== this._end[0].getRootNode() || compare(this._start, this._end) > 0)
        this._end = this._start; }
    setEnd(n, i) { this._end = [n, i]; if (n.getRootNode() !== this._start[0].getRootNode() || compare(this._start, this._end) > 0)
        this._start = this._end; }
    setStartBefore(n) { this.setStart(n._parent, index(n)); }
    setStartAfter(n) { this.setStart(n._parent, index(n) + 1); }
    setEndBefore(n) { this.setEnd(n._parent, index(n)); }
    setEndAfter(n) { this.setEnd(n._parent, index(n) + 1); }
    selectNode(n) { const i = index(n); this._start = [n._parent, i]; this._end = [n._parent, i + 1]; }
    selectNodeContents(n) { this._start = [n, 0]; this._end = [n, size(n)]; }
    collapse(toStart = false) { if (toStart)
        this._end = this._start;
    else
        this._start = this._end; }
    cloneRange() { const r = new Range(this._doc); r._start = this._start; r._end = this._end; return r; }
    detach() { }
    compareBoundaryPoints(how, r) { return compare(how === 0 || how === 3 ? this._start : this._end, how === 0 || how === 1 ? r._start : r._end); }
    comparePoint(n, i) { return compare([n, i], this._start) < 0 ? -1 : compare([n, i], this._end) > 0 ? 1 : 0; }
    isPointInRange(n, i) { return this.comparePoint(n, i) === 0; }
    intersectsNode(n) { return !n._parent || compare([n._parent, index(n)], this._end) < 0 && compare([n._parent, index(n) + 1], this._start) > 0; }
    _parts() {
        const [a, i] = this._start, [b, j] = this._end, out = [];
        if (a === b && a._data !== undefined)
            return [{ n: a, from: i, to: j }];
        let n = a;
        if (a._data !== undefined) {
            out.push({ n: a, from: i, to: a._data.length });
            n = after(a, true);
        }
        else
            n = child(a, i) ?? after(a, true);
        const stop = b._data !== undefined ? b : child(b, j) ?? after(b, true);
        while (n && n !== stop) {
            if (stop && n.contains(stop) || n.contains(b)) {
                n = after(n, false);
                continue;
            }
            out.push({ n, from: 0, to: size(n) });
            n = after(n, true);
        }
        if (b._data !== undefined && b !== a)
            out.push({ n: b, from: 0, to: j });
        return out;
    }
    _take(remove) {
        const f = this._doc.createDocumentFragment();
        for (const { n, from, to } of this._parts()) {
            const whole = from === 0 && to === size(n);
            if (n._data === undefined || (whole && n !== this._start[0] && n !== this._end[0]))
                f.appendChild(remove ? n : n.cloneNode(true));
            else {
                const c = n.cloneNode();
                c.data = n._data.slice(from, to);
                f.appendChild(c);
                if (remove)
                    n.replaceData(from, to - from, '');
            }
        }
        if (remove)
            this.collapse(true);
        return f;
    }
    deleteContents() { this._take(true); }
    extractContents() { return this._take(true); }
    cloneContents() { return this._take(false); }
    insertNode(node) {
        const [n, i] = this._start;
        if (n._data !== undefined)
            n._parent.insertBefore(node, n.nodeType === 3 ? n.splitText(i) : n);
        else
            n.insertBefore(node, child(n, i));
    }
    surroundContents(el) { const f = this.extractContents(); el._clear(); this.insertNode(el); el.appendChild(f); this.selectNode(el); }
    createContextualFragment(html) { return this._doc._parse(html, null); }
    toString() {
        let s = '';
        for (const { n, from, to } of this._parts())
            s += n._data !== undefined ? n.nodeType === 3 ? n._data.slice(from, to) : '' : n.textContent;
        return s;
    }
    getClientRects() {
        const layout = this._doc._layout;
        return this._parts().map(({ n }) => { const r = layout?.rect(n); return r ? new geometry_ts_1.DOMRect(...r) : null; }).filter(r => r !== null);
    }
    getBoundingClientRect() {
        const all = this.getClientRects();
        if (!all.length)
            return new geometry_ts_1.DOMRect();
        const x = Math.min(...all.map(r => r.left)), y = Math.min(...all.map(r => r.top));
        return new geometry_ts_1.DOMRect(x, y, Math.max(...all.map(r => r.right)) - x, Math.max(...all.map(r => r.bottom)) - y);
    }
}
exports.Range = Range;
function shownText([n, i], before) {
    if (n._data !== undefined)
        return n._o ? [n, i] : null;
    const stop = child(n, i) ?? after(n, true);
    if (!before) {
        for (let t = stop; t; t = after(t, false))
            if (t.nodeType === 3 && t._o)
                return [t, 0];
        return null;
    }
    let last = null;
    for (let t = n.getRootNode(); t && t !== stop; t = after(t, false))
        if (t.nodeType === 3 && t._o)
            last = t;
    return last && [last, last._data.length];
}
class Selection {
    _doc;
    _range = null;
    _back = false;
    _told = false;
    constructor(doc) { this._doc = doc; }
    _set(r, back = false, user = false) {
        this._range = r;
        this._back = back;
        if (!user)
            this._doc._picked?.();
        if (this._told)
            return;
        this._told = true;
        queueMicrotask(() => { this._told = false; (0, events_ts_1.dispatch)(this._doc, new events_ts_1.Event('selectionchange', { isTrusted: true })); });
    }
    _points() { const r = this._range; return r && (this._back ? [r._end, r._start] : [r._start, r._end]); }
    get rangeCount() { return this._range ? 1 : 0; }
    get isCollapsed() { return this._range?.collapsed ?? true; }
    get type() { return !this._range ? 'None' : this._range.collapsed ? 'Caret' : 'Range'; }
    get direction() { return !this._range || this._range.collapsed ? 'none' : this._back ? 'backward' : 'forward'; }
    get anchorNode() { return this._points()?.[0][0] ?? null; }
    get anchorOffset() { return this._points()?.[0][1] ?? 0; }
    get focusNode() { return this._points()?.[1][0] ?? null; }
    get focusOffset() { return this._points()?.[1][1] ?? 0; }
    getRangeAt(_i) { if (!this._range)
        throw new DOMException('0 is not a valid index.', 'IndexSizeError'); return this._range; }
    addRange(r) { if (!this._range)
        this._set(r); }
    removeRange(r) { if (this._range === r)
        this._set(null); }
    removeAllRanges() { if (this._range)
        this._set(null); }
    empty() { this.removeAllRanges(); }
    collapse(n, i = 0) { if (n)
        this.setBaseAndExtent(n, i, n, i);
    else
        this.removeAllRanges(); }
    setPosition(n, i = 0) { this.collapse(n, i); }
    collapseToStart() { const p = this._range?._start; if (p)
        this.collapse(...p); }
    collapseToEnd() { const p = this._range?._end; if (p)
        this.collapse(...p); }
    setBaseAndExtent(a, i, b, j, user = false) {
        const r = this._doc.createRange(), back = compare([a, i], [b, j]) > 0;
        r._start = back ? [b, j] : [a, i];
        r._end = back ? [a, i] : [b, j];
        this._set(r, back, user);
    }
    selectAllChildren(n) { const r = this._doc.createRange(); r.selectNodeContents(n); this._set(r); }
    extend(n, i = 0) { const p = this._points(); if (!p)
        throw new DOMException('There is no selection to extend.', 'InvalidStateError'); this.setBaseAndExtent(...p[0], n, i); }
    containsNode(n) { return this._range?.intersectsNode(n) ?? false; }
    deleteFromDocument() { this._range?.deleteContents(); }
    toString() { return this._range?.toString() ?? ''; }
}
exports.Selection = Selection;
exports.NodeFilter = { FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_TEXT: 4, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_FRAGMENT: 1024 };
class TreeWalker {
    root;
    currentNode;
    whatToShow;
    filter;
    _fresh;
    constructor(root, what, filter, iterator = false) { this.root = root; this.currentNode = root; this.whatToShow = what; this.filter = filter; this._fresh = iterator; }
    _test(n) {
        if (!(this.whatToShow >>> (n.nodeType - 1) & 1))
            return 3;
        const f = this.filter;
        return !f ? 1 : typeof f === 'function' ? f(n) : f.acceptNode(n);
    }
    nextNode() {
        if (this._fresh) {
            this._fresh = false;
            if (this._test(this.root) === 1)
                return this.root;
        }
        let n = this.currentNode, enter = true;
        for (;;) {
            if (enter && n._first)
                n = n._first;
            else {
                while (n && n !== this.root && !n._next)
                    n = n._parent;
                if (!n || n === this.root)
                    return null;
                n = n._next;
            }
            const t = this._test(n);
            if (t === 1)
                return this.currentNode = n;
            enter = t !== 2;
        }
    }
    previousNode() {
        let n = this.currentNode;
        while (n && n !== this.root) {
            if (n._prev) {
                n = n._prev;
                while (n._last && this._test(n) !== 2)
                    n = n._last;
            }
            else
                n = n._parent;
            if (n && this._test(n) === 1)
                return this.currentNode = n;
        }
        return null;
    }
    parentNode() { for (let n = this.currentNode; n !== this.root && n._parent;) {
        n = n._parent;
        if (this._test(n) === 1)
            return this.currentNode = n;
    } return null; }
    _child(first) {
        const look = (n) => { for (; n; n = first ? n._next : n._prev) {
            const t = this._test(n);
            if (t === 1)
                return n;
            if (t === 3) {
                const hit = look(first ? n._first : n._last);
                if (hit)
                    return hit;
            }
        } return null; };
        const hit = look(first ? this.currentNode._first : this.currentNode._last);
        if (hit)
            this.currentNode = hit;
        return hit;
    }
    firstChild() { return this._child(true); }
    lastChild() { return this._child(false); }
    nextSibling() { for (let n = this.currentNode._next; n && this.currentNode !== this.root; n = n._next)
        if (this._test(n) === 1)
            return this.currentNode = n; return null; }
    previousSibling() { for (let n = this.currentNode._prev; n && this.currentNode !== this.root; n = n._prev)
        if (this._test(n) === 1)
            return this.currentNode = n; return null; }
    detach() { }
}
exports.TreeWalker = TreeWalker;
},
"dom/src/forms.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.HTMLFieldSetElement = exports.HTMLLabelElement = exports.HTMLButtonElement = exports.FormData = exports.HTMLFormElement = exports.HTMLSelectElement = exports.HTMLOptionElement = exports.HTMLTextAreaElement = exports.setValue = exports.HTMLInputElement = exports.Control = void 0;
exports.userInput = userInput;
const dom_ts_1 = require("dom/src/dom.ts");
const elements_ts_1 = require("dom/src/elements.ts");
const events_ts_1 = require("dom/src/events.ts");
const TYPES = /^(hidden|text|search|tel|url|email|password|date|month|week|time|datetime-local|number|range|color|checkbox|radio|file|submit|image|reset|button)$/i;
class Control extends dom_ts_1.HTMLElement {
    _custom = '';
    get form() { const id = this.getAttribute('form'); return id ? this.ownerDocument.getElementById(id) : this.closest('form'); }
    get labels() { const id = this.id; return (0, dom_ts_1.listOf)(this.ownerDocument.querySelectorAll('label').filter((l) => l.htmlFor ? l.htmlFor === id : l.contains(this))); }
    get willValidate() { return !this.disabled && !/^(hidden|button|reset)$/.test(this.type); }
    get validity() {
        const el = this, v = el.value ?? '', type = el.type, attr = (k) => this.getAttribute(k);
        const n = type === 'number' || type === 'range' ? Number(v) : NaN, len = v !== '' && el._committed != null ? v.length : NaN;
        const pattern = attr('pattern');
        const bad = {
            valueMissing: !!el.required && (type === 'checkbox' ? !el.checked : type === 'radio' ? !(this.form ?? this.ownerDocument).querySelectorAll('input[type=radio]').some((r) => r.name === el.name && r.checked) : v === ''),
            typeMismatch: v !== '' && (type === 'email' ? !/^[^\s@]+@[^\s@]+$/.test(v) : type === 'url' ? !/^[a-z][a-z\d+.-]*:/i.test(v) : false),
            patternMismatch: v !== '' && !!pattern && !new RegExp(`^(?:${pattern})$`, 'v').test(v),
            tooLong: len > Number(attr('maxlength') ?? Infinity), tooShort: len < Number(attr('minlength') ?? 0),
            rangeUnderflow: v !== '' && attr('min') !== null && n < Number(attr('min')), rangeOverflow: v !== '' && attr('max') !== null && n > Number(attr('max')),
            stepMismatch: false, badInput: false, customError: this._custom !== '',
        };
        return { ...bad, valid: !Object.values(bad).includes(true) };
    }
    get validationMessage() {
        const v = this.willValidate ? this.validity : null;
        return !v || v.valid ? '' : v.customError ? this._custom : v.valueMissing ? 'Please fill out this field.' : v.typeMismatch ? `Please enter ${this.type === 'url' ? 'a URL' : 'an email address'}.` : 'Please match the requested format.';
    }
    setCustomValidity(text) { this._custom = String(text); (0, dom_ts_1.markStyle)(this); }
    checkValidity() { return !this.willValidate || this.validity.valid || ((0, events_ts_1.dispatch)(this, new events_ts_1.Event('invalid', { cancelable: true })), false); }
    reportValidity() { return this.checkValidity() || (this.focus(), false); }
}
exports.Control = Control;
(0, dom_ts_1.reflect)(Control.prototype, 'name', 'disabled');
class HTMLInputElement extends Control {
    _value = null;
    _checked = null;
    _committed = null;
    indeterminate = false;
    selectionStart = 0;
    selectionEnd = 0;
    get type() { return this.localName === 'textarea' ? 'textarea' : TYPES.test(this.getAttribute('type') ?? '') ? this.getAttribute('type').toLowerCase() : 'text'; }
    set type(v) { this.setAttribute('type', v); }
    get value() {
        if (this._value === null && this.getAttribute('type') === 'range') {
            const lo = Number(this.min || 0), hi = Number(this.max || 100), v = this.getAttribute('value');
            return String(v === null ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, Number(v))));
        }
        return this._value ?? this.defaultValue ?? (this._checkable ? 'on' : '');
    }
    set value(v) {
        v = v == null ? '' : String(v);
        const type = this.getAttribute('type');
        if (type === 'number' && v !== '' && !/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v))
            v = '';
        else if (type === 'range') {
            const lo = Number(this.min || 0), hi = Number(this.max || 100);
            v = String(Math.min(hi, Math.max(lo, v === '' || isNaN(v) ? (lo + hi) / 2 : Number(v))));
        }
        else if (type === 'file') {
            if (v === '')
                this._files = null;
            return;
        }
        if (this._value === v)
            return;
        this._value = v;
        this.selectionStart = this.selectionEnd = v.length;
        (0, dom_ts_1.markLower)(this);
    }
    get defaultValue() { return this.localName === 'textarea' ? this.textContent ?? '' : this.getAttribute('value') ?? (this._checkable ? 'on' : ''); }
    set defaultValue(v) { if (this.localName === 'textarea')
        this.textContent = v;
    else
        this.setAttribute('value', v); }
    get _fraction() { const lo = Number(this.min || 0), hi = Number(this.max || 100); return hi > lo ? (Number(this.value) - lo) / (hi - lo) : 0; }
    _slide(at, steps = 0) {
        const lo = Number(this.min || 0), hi = Number(this.max || 100), step = this.step === 'any' ? 0 : Number(this.step) || 1;
        let v = steps ? Number(this.value) + steps * (step || (hi - lo) / 100) : lo + Math.min(1, Math.max(0, at)) * (hi - lo);
        if (step)
            v = lo + Math.min(Math.round((v - lo) / step), Math.floor((hi - lo) / step + 1e-9)) * step;
        const text = String(Number(Math.min(hi, Math.max(lo, v)).toFixed(10)));
        if (text !== this.value)
            userInput(this, text, () => (0, dom_ts_1.markLower)(this));
    }
    get _checkable() { const t = this.getAttribute('type'); return t === 'checkbox' || t === 'radio'; }
    get checked() { return this._checked ?? this.hasAttribute('checked'); }
    set checked(v) {
        if (this._checked === !!v)
            return;
        this._checked = !!v;
        if (v && this.type === 'radio' && this.name)
            for (const el of (this.form ?? this.getRootNode()).querySelectorAll('input[type=radio]'))
                if (el !== this && el.name === this.name && el.checked && el.form === this.form) {
                    el._checked = false;
                    (0, dom_ts_1.markStyle)(el);
                    (0, dom_ts_1.markLower)(el);
                }
        (0, dom_ts_1.markStyle)(this);
        (0, dom_ts_1.markLower)(this);
    }
    get defaultChecked() { return this.hasAttribute('checked'); }
    set defaultChecked(v) { this.toggleAttribute('checked', !!v); }
    get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); }
    set valueAsNumber(v) { this.value = Number.isNaN(v) ? '' : String(v); }
    get valueAsDate() { const t = Date.parse(this.value); return Number.isNaN(t) ? null : new Date(t); }
    _files = null;
    get files() { return this._files ?? (this.getAttribute('type') === 'file' ? [] : null); }
    set files(v) { this._files = v; }
    get list() { const id = this.getAttribute('list'); return id ? this.ownerDocument.getElementById(id) : null; }
    stepUp(n = 1) { this.value = String((Number(this.value) || 0) + n * (Number(this.step) || 1)); }
    stepDown(n = 1) { this.stepUp(-n); }
    select() { this.setSelectionRange(0, this.value.length); (0, events_ts_1.dispatch)(this, new events_ts_1.Event('select', { bubbles: true })); }
    setSelectionRange(a, b, direction = 'none') {
        const n = this.value.length;
        this.selectionEnd = Math.min(b ?? 0, n);
        this.selectionStart = Math.min(a ?? 0, this.selectionEnd);
        this.selectionDirection = direction;
        this.ownerDocument._selected?.(this);
    }
    selectionDirection = 'none';
    setRangeText(text, a = this.selectionStart ?? 0, b = this.selectionEnd ?? 0) { this.value = this.value.slice(0, a) + text + this.value.slice(b); this.setSelectionRange(a, a + text.length); }
    showPicker() { }
    _toggle() {
        if (!this._checkable)
            return null;
        const was = this.checked;
        if (this.type === 'radio') {
            const other = was ? null : (this.form ?? this.getRootNode()).querySelectorAll('input[type=radio]').find((el) => el.name === this.name && el.checked);
            setChecked(this, true);
            return () => { setChecked(this, was); if (other)
                setChecked(other, true); };
        }
        setChecked(this, !was);
        return () => setChecked(this, was);
    }
    _activate(ev, toggled) {
        if (toggled) {
            (0, events_ts_1.dispatch)(this, new events_ts_1.InputEvent('input', { bubbles: true, composed: true, isTrusted: true }));
            (0, events_ts_1.dispatch)(this, new events_ts_1.Event('change', { bubbles: true, isTrusted: true }));
        }
        else
            press(this, this.type);
    }
    _commitChange() {
        if (this._committed === null || this._committed === this.value)
            return;
        this._committed = null;
        (0, events_ts_1.dispatch)(this, new events_ts_1.Event('change', { bubbles: true, isTrusted: true }));
    }
}
exports.HTMLInputElement = HTMLInputElement;
exports.setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call.bind(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set);
const setChecked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set.call.bind(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set);
class HTMLTextAreaElement extends HTMLInputElement {
}
exports.HTMLTextAreaElement = HTMLTextAreaElement;
class HTMLOptionElement extends dom_ts_1.HTMLElement {
    get index() { return this.closest('select')?.options.indexOf(this) ?? 0; }
    get form() { return this.closest('form'); }
    _selected = null;
    get value() { return this.getAttribute('value') ?? (this.textContent ?? '').trim(); }
    set value(v) { this.setAttribute('value', v); }
    get text() { return (this.textContent ?? '').trim(); }
    get selected() { return this._selected ?? this.hasAttribute('selected'); }
    set selected(v) { this._selected = !!v; (0, dom_ts_1.markLower)(this); }
    get defaultSelected() { return this.hasAttribute('selected'); }
    set defaultSelected(v) { this.toggleAttribute('selected', !!v); }
}
exports.HTMLOptionElement = HTMLOptionElement;
class HTMLSelectElement extends Control {
    get options() { return this.querySelectorAll('option'); }
    get selectedOptions() { const o = this.options.filter(o => o.selected); return this.multiple || o.length ? (this.multiple ? o : o.slice(-1)) : this.options.slice(0, 1); }
    get selectedIndex() { return this.options.indexOf(this.selectedOptions[0]); }
    set selectedIndex(i) { this.options.forEach((o, n) => { o.selected = n === i; }); }
    showPicker() { this._pick(); }
    _activate(ev) { if (ev.isTrusted && !this.multiple)
        this._pick(); }
    _pick() {
        const list = this.options, view = this.ownerDocument.defaultView, rt = view?.__dominion?.rt, r = this.getBoundingClientRect();
        if (!rt)
            return;
        const now = this.selectedIndex;
        rt.call('menu.popup', { id: rt.ctx, x: r.x, y: r.y, items: list.map((o, i) => ({ label: o.text, checked: i === now, disabled: o.disabled })) }).then((i) => {
            if (i === null || i === now)
                return;
            this.selectedIndex = i;
            (0, events_ts_1.dispatch)(this, new events_ts_1.InputEvent('input', { bubbles: true, composed: true, isTrusted: true }));
            (0, events_ts_1.dispatch)(this, new events_ts_1.Event('change', { bubbles: true, isTrusted: true }));
        }, () => { });
    }
    get value() { return this.selectedOptions[0]?.value ?? ''; }
    set value(v) { this.options.forEach(o => { o.selected = o.value === String(v); }); }
    get length() { return this.options.length; }
    add(o, before = null) { this.insertBefore(o, typeof before === 'number' ? this.options[before] ?? null : before); }
    item(i) { return this.options[i] ?? null; }
    get type() { return this.multiple ? 'select-multiple' : 'select-one'; }
}
exports.HTMLSelectElement = HTMLSelectElement;
class HTMLFormElement extends dom_ts_1.HTMLElement {
    get elements() { const list = this.querySelectorAll('input,select,textarea,button,fieldset,output'); for (const el of list) {
        const k = el.name || el.id;
        if (k && !(k in list))
            list[k] = el;
    } return list; }
    get length() { return this.elements.length; }
    submit() { }
    requestSubmit(submitter) {
        if (!this.noValidate && !submitter?.hasAttribute('formnovalidate') && !this.reportValidity())
            return;
        const ok = this.dispatchEvent(new events_ts_1.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: submitter ?? null }));
        const method = submitter?.getAttribute('formmethod') ?? this.getAttribute('method');
        if (ok && method === 'dialog')
            this.closest('dialog')?.close(submitter?.getAttribute('value') ?? undefined);
    }
    reset() {
        if (!this.dispatchEvent(new events_ts_1.Event('reset', { bubbles: true, cancelable: true })))
            return;
        for (const el of this.elements) {
            if (el instanceof HTMLInputElement) {
                el._value = el._checked = null;
                (0, dom_ts_1.markStyle)(el);
                (0, dom_ts_1.markLower)(el);
            }
            else if (el instanceof HTMLSelectElement)
                for (const o of el.options) {
                    o._selected = null;
                    (0, dom_ts_1.markLower)(o);
                }
        }
    }
    checkValidity() { return this.elements.filter((e) => e.checkValidity && !e.checkValidity()).length === 0; }
    reportValidity() { const bad = this.elements.filter((e) => e.checkValidity && !e.checkValidity()); bad[0]?.focus(); return !bad.length; }
}
exports.HTMLFormElement = HTMLFormElement;
class FormData {
    _list = [];
    constructor(form, submitter) {
        if (form)
            for (const el of form.querySelectorAll('input,select,textarea,button')) {
                const name = el.getAttribute('name');
                if (!name || el.disabled)
                    continue;
                if (el.localName === 'button' || /^(submit|button|reset|image)$/.test(el.getAttribute('type') ?? '')) {
                    if (el === submitter)
                        this.append(name, el.getAttribute('value') ?? '');
                }
                else if (el instanceof HTMLSelectElement)
                    for (const o of el.selectedOptions)
                        this.append(name, o.value);
                else if (!el._checkable || el.checked)
                    this.append(name, el.value);
            }
    }
    append(k, v) { this._list.push([k, typeof v === 'object' ? v : String(v)]); }
    set(k, v) { this.delete(k); this.append(k, v); }
    get(k) { return this._list.find(e => e[0] === k)?.[1] ?? null; }
    getAll(k) { return this._list.filter(e => e[0] === k).map(e => e[1]); }
    has(k) { return this._list.some(e => e[0] === k); }
    delete(k) { this._list = this._list.filter(e => e[0] !== k); }
    forEach(fn) { for (const [k, v] of this._list)
        fn(v, k); }
    entries() { return this._list[Symbol.iterator](); }
    keys() { return this._list.map(e => e[0])[Symbol.iterator](); }
    values() { return this._list.map(e => e[1])[Symbol.iterator](); }
    [Symbol.iterator]() { return this.entries(); }
}
exports.FormData = FormData;
class HTMLButtonElement extends Control {
    get type() { const t = this.getAttribute('type')?.toLowerCase(); return t === 'button' || t === 'reset' ? t : 'submit'; }
    set type(v) { this.setAttribute('type', v); }
    _activate() { press(this, this.type); }
}
exports.HTMLButtonElement = HTMLButtonElement;
(0, dom_ts_1.reflect)(HTMLButtonElement.prototype, 'value formAction formMethod formEnctype formTarget', 'formNoValidate autofocus');
function press(el, type) {
    if (type === 'submit' || type === 'image')
        el.form?.requestSubmit(el);
    else if (type === 'reset')
        el.form?.reset();
}
class HTMLLabelElement extends dom_ts_1.HTMLElement {
    get control() { return this.htmlFor ? this.ownerDocument.getElementById(this.htmlFor) : this.querySelector('input,select,textarea,button'); }
    _activate(ev) { const c = this.control; if (c && !c.contains(ev.target)) {
        c.focus();
        c.click();
    } }
}
exports.HTMLLabelElement = HTMLLabelElement;
(0, dom_ts_1.reflect)(HTMLLabelElement.prototype, 'htmlFor');
class HTMLFieldSetElement extends dom_ts_1.HTMLElement {
    get type() { return 'fieldset'; }
    get elements() { return this.querySelectorAll('input,select,textarea,button'); }
}
exports.HTMLFieldSetElement = HTMLFieldSetElement;
(0, dom_ts_1.reflect)(HTMLFieldSetElement.prototype, 'name', 'disabled');
class Output extends dom_ts_1.HTMLElement {
    get value() { return this.textContent ?? ''; }
    set value(v) { this.textContent = v; }
}
class Meter extends dom_ts_1.HTMLElement {
    get value() { return Number(this.getAttribute('value')) || 0; }
    set value(v) { this.setAttribute('value', String(v)); }
    get max() { return Number(this.getAttribute('max') ?? 1) || 1; }
    set max(v) { this.setAttribute('max', String(v)); }
    get min() { return Number(this.getAttribute('min')) || 0; }
    set min(v) { this.setAttribute('min', String(v)); }
    get position() { return this.hasAttribute('value') ? this.value / this.max : -1; }
}
(0, dom_ts_1.reflect)(HTMLInputElement.prototype, 'placeholder autocomplete dirName', 'required readOnly');
class InputElement extends HTMLInputElement {
    constructor(doc, name, ns) { super(doc, name, ns); }
}
(0, dom_ts_1.reflect)(InputElement.prototype, 'min max step pattern accept alt src formAction formMethod', 'multiple formNoValidate');
(0, dom_ts_1.reflect)(HTMLTextAreaElement.prototype, 'wrap');
for (const [k, or] of [['rows', 2], ['cols', 20]])
    Object.defineProperty(HTMLTextAreaElement.prototype, k, { configurable: true, get() { const n = parseInt(this.getAttribute(k)); return n > 0 ? n : or; }, set(v) { this.setAttribute(k, v); } });
for (const [k, or] of [['maxLength', -1], ['minLength', -1], ['size', 20]])
    Object.defineProperty(HTMLInputElement.prototype, k, { configurable: true, get() { const n = parseInt(this.getAttribute(k)); return n > 0 || n === 0 && k !== 'size' ? n : or; }, set(v) { this.setAttribute(k, v); } });
(0, dom_ts_1.reflect)(HTMLSelectElement.prototype, 'autocomplete', 'multiple required', 'size');
(0, dom_ts_1.reflect)(HTMLOptionElement.prototype, '', 'disabled');
Object.defineProperty(HTMLOptionElement.prototype, 'label', { configurable: true, get() { return this.getAttribute('label') ?? this.text; }, set(v) { this.setAttribute('label', v); } });
(0, dom_ts_1.reflect)(HTMLFormElement.prototype, 'name method enctype target acceptCharset autocomplete', 'noValidate');
Object.defineProperty(HTMLFormElement.prototype, 'action', { configurable: true, get() { const a = this.getAttribute('action'); try {
        return new URL(a ?? '', this.baseURI).href;
    }
    catch {
        return a;
    } }, set(v) { this.setAttribute('action', v); } });
class OptGroup extends dom_ts_1.HTMLElement {
}
(0, dom_ts_1.reflect)(OptGroup.prototype, 'label', 'disabled');
(0, elements_ts_1.add)('HTMLInputElement', 'input', InputElement);
(0, elements_ts_1.add)('HTMLTextAreaElement', 'textarea', HTMLTextAreaElement);
(0, elements_ts_1.add)('HTMLButtonElement', 'button', HTMLButtonElement);
(0, elements_ts_1.add)('HTMLSelectElement', 'select', HTMLSelectElement);
(0, elements_ts_1.add)('HTMLOptionElement', 'option', HTMLOptionElement);
(0, elements_ts_1.add)('HTMLOptGroupElement', 'optgroup', OptGroup);
(0, elements_ts_1.add)('HTMLFormElement', 'form', HTMLFormElement);
(0, elements_ts_1.add)('HTMLLabelElement', 'label', HTMLLabelElement);
(0, elements_ts_1.add)('HTMLFieldSetElement', 'fieldset', HTMLFieldSetElement);
(0, elements_ts_1.add)('HTMLLegendElement', 'legend', class extends dom_ts_1.HTMLElement {
});
(0, elements_ts_1.add)('HTMLOutputElement', 'output', Output);
(0, elements_ts_1.add)('HTMLProgressElement', 'progress', Meter);
(0, elements_ts_1.add)('HTMLMeterElement', 'meter', class extends Meter {
});
(0, elements_ts_1.add)('HTMLDataListElement', 'datalist', class extends dom_ts_1.HTMLElement {
    get options() { return this.querySelectorAll('option'); }
});
function userInput(el, text, shown, inputType = 'insertText', data = null) {
    el._committed ??= el.value;
    el._value = text;
    el.selectionStart = el.selectionEnd = text.length;
    shown();
    (0, events_ts_1.dispatch)(el, new events_ts_1.InputEvent('input', { bubbles: true, isTrusted: true, inputType, data }));
}
},
"dom/src/elements.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.listOf = exports.SVGGeometryElement = exports.SVGGraphicsElement = exports.HTMLMediaElement = exports.HTMLCanvasElement = exports.HTMLImageElement = exports.HTMLScriptElement = exports.HTMLMetaElement = exports.HTMLLinkElement = exports.HTMLStyleElement = exports.HTMLDialogElement = exports.HTMLDetailsElement = exports.HTMLSlotElement = exports.HTMLTemplateElement = exports.HTMLAnchorElement = exports.classes = void 0;
exports.add = add;
exports.imageSize = imageSize;
const dom_ts_1 = require("dom/src/dom.ts");
Object.defineProperty(exports, "listOf", { enumerable: true, get: function () { return dom_ts_1.listOf; } });
const geometry_ts_1 = require("dom/src/geometry.ts");
const events_ts_1 = require("dom/src/events.ts");
const path_ts_1 = require("dom/src/path.ts");
exports.classes = {};
const PLAIN = `Div(div) Span(span) Paragraph(p) Heading(h1 h2 h3 h4 h5 h6) Pre(pre) HR(hr) BR(br) UList(ul) Menu(menu) DList(dl) Head(head) Body(body) Html(html) Title(title)
Quote(blockquote q):cite Mod(ins del):cite,dateTime Time(time):dateTime Data(data):value OList(ol):type;reversed;start LI(li):;;value
Table(table):cellSpacing,cellPadding TableSection(thead tbody tfoot) TableRow(tr) TableCell(td th):headers,scope,abbr;;colSpan,rowSpan TableCol(col colgroup):;;span TableCaption(caption)
Source(source):src,srcset,sizes,type,media Track(track):src,kind,label,srclang;default IFrame(iframe):src,srcdoc,name,allow,loading;allowFullscreen Embed(embed):src,type Object(object):data,type,name Map(map):name Base(base):href,target Param(param) Picture(picture)`;
for (const [, name, tags, props = ''] of PLAIN.matchAll(/(\w+)\(([^)]+)\)(?::(\S+))?/g)) {
    const cls = { [name]: class extends dom_ts_1.HTMLElement {
        } }[name], [text = '', bool = '', num = ''] = props.split(';').map(s => s.replaceAll(',', ' '));
    (0, dom_ts_1.reflect)(cls.prototype, text, bool, num);
    add('HTML' + name + 'Element', tags, cls);
}
function add(name, tags, cls) {
    Object.defineProperty(cls, 'name', { value: name, configurable: true });
    exports.classes[name] = cls;
    for (const t of tags.split(' '))
        if (t)
            dom_ts_1.TAGS[t] = cls;
}
class HTMLAnchorElement extends dom_ts_1.HTMLElement {
    get href() {
        const raw = this.getAttribute('href');
        if (raw === null)
            return '';
        try {
            return new URL(raw, this.baseURI).href;
        }
        catch {
            return raw;
        }
    }
    set href(v) { this.setAttribute('href', v); }
    get text() { return this.textContent ?? ''; }
    set text(v) { this.textContent = v; }
    toString() { return this.href; }
    _activate() { this.ownerDocument._navigate?.(this.href, this.getAttribute('target')); }
}
exports.HTMLAnchorElement = HTMLAnchorElement;
for (const k of ['pathname', 'search', 'hash', 'origin', 'host', 'hostname', 'port', 'protocol', 'username', 'password'])
    Object.defineProperty(HTMLAnchorElement.prototype, k, {
        configurable: true, get() { try {
            return new URL(this.href)[k];
        }
        catch {
            return '';
        } },
        set(v) { try {
            const u = new URL(this.href);
            u[k] = v;
            this.href = u.href;
        }
        catch { } },
    });
(0, dom_ts_1.reflect)(HTMLAnchorElement.prototype, 'target rel download hreflang type ping referrerPolicy');
add('HTMLAnchorElement', 'a area', HTMLAnchorElement);
class HTMLTemplateElement extends dom_ts_1.HTMLElement {
    content;
    constructor(doc, name, ns) { super(doc, name, ns); this.content = new dom_ts_1.DocumentFragment(doc); }
    get innerHTML() { return super.innerHTML; }
    set innerHTML(html) { this.content._clear(); this.content.appendChild(this.ownerDocument._parse(html, null)); }
    cloneNode(deep = false) { const c = super.cloneNode(deep); if (deep)
        c.content = this.content.cloneNode(true); return c; }
}
exports.HTMLTemplateElement = HTMLTemplateElement;
add('HTMLTemplateElement', 'template', HTMLTemplateElement);
class HTMLSlotElement extends dom_ts_1.HTMLElement {
    _told = false;
    _was = [];
    assignedNodes(options) {
        const host = this.getRootNode().host;
        const list = host ? host.childNodes.filter(n => (n.nodeType === 1 || n.nodeType === 3) && n.assignedSlot === this) : [];
        if (!options?.flatten)
            return list;
        return (list.length ? list : this.childNodes).flatMap(n => n instanceof HTMLSlotElement ? n.assignedNodes(options) : [n]);
    }
    assignedElements(options) { return this.assignedNodes(options).filter(n => n.nodeType === 1); }
    _assigned() {
        if (this._told)
            return;
        this._told = true;
        queueMicrotask(() => {
            const was = this._was, now = this._was = this.assignedNodes();
            this._told = false;
            if (now.length !== was.length || now.some((n, i) => n !== was[i]))
                (0, events_ts_1.dispatch)(this, new events_ts_1.Event('slotchange', { bubbles: true }));
        });
    }
}
exports.HTMLSlotElement = HTMLSlotElement;
(0, dom_ts_1.reflect)(HTMLSlotElement.prototype, 'name');
add('HTMLSlotElement', 'slot', HTMLSlotElement);
class HTMLDetailsElement extends dom_ts_1.HTMLElement {
    _attrChanged(name, old, value) {
        super._attrChanged(name, old, value);
        if (name === 'open' && (old === null) !== (value === null))
            queueMicrotask(() => (0, events_ts_1.dispatch)(this, new events_ts_1.ToggleEvent('toggle', { oldState: old === null ? 'closed' : 'open', newState: value === null ? 'closed' : 'open' })));
    }
}
exports.HTMLDetailsElement = HTMLDetailsElement;
(0, dom_ts_1.reflect)(HTMLDetailsElement.prototype, 'name', 'open');
add('HTMLDetailsElement', 'details', HTMLDetailsElement);
add('HTMLSummaryElement', 'summary', class extends dom_ts_1.HTMLElement {
    _activate() { const p = this.parentElement; if (p?.localName === 'details')
        p.toggleAttribute('open'); }
});
delete exports.classes.HTMLSummaryElement;
class HTMLDialogElement extends dom_ts_1.HTMLElement {
    returnValue = '';
    _modal = false;
    _before = null;
    show() { this._before = this.ownerDocument._active; this.toggleAttribute('open', true); (this.querySelector('[autofocus]') ?? this.querySelector('button,input,select,textarea,a[href],[tabindex]'))?.focus(); }
    showModal() {
        if (this.hasAttribute('open'))
            throw new DOMException('The dialog is already open.', 'InvalidStateError');
        if (!this.isConnected)
            throw new DOMException('The element is not in a Document.', 'InvalidStateError');
        this._modal = true;
        this.ownerDocument._modals.push(this);
        this.show();
    }
    close(value) {
        if (!this.hasAttribute('open'))
            return;
        if (value !== undefined)
            this.returnValue = String(value);
        const modals = this.ownerDocument._modals;
        if (this._modal)
            modals.splice(modals.indexOf(this), 1);
        this._modal = false;
        this.removeAttribute('open');
        this._before?.focus();
        queueMicrotask(() => (0, events_ts_1.dispatch)(this, new events_ts_1.Event('close')));
    }
    _cancel() { if ((0, events_ts_1.dispatch)(this, new events_ts_1.Event('cancel', { cancelable: true, isTrusted: true })))
        this.close(); }
    requestClose(value) { if ((0, events_ts_1.dispatch)(this, new events_ts_1.Event('cancel', { cancelable: true })))
        this.close(value); }
}
exports.HTMLDialogElement = HTMLDialogElement;
(0, dom_ts_1.reflect)(HTMLDialogElement.prototype, '', 'open');
add('HTMLDialogElement', 'dialog', HTMLDialogElement);
class HotElement extends dom_ts_1.HTMLElement {
    constructor(doc, name, ns) { super(doc, name, ns); this._hot = true; }
}
class HTMLStyleElement extends HotElement {
    sheet = null;
    _enter() { this._load(); }
    _leave() { this._drop(); }
    _changed() { super._changed(); this._load(); }
    _textChanged() { this._load(); }
    _load() { if (!this.isConnected)
        return; const text = this.textContent ?? ''; if (this.sheet?._text === text)
        return; this._drop(); this.sheet = this.ownerDocument._sheet?.(this, text) ?? null; }
    _drop() { if (this.sheet)
        this.ownerDocument._sheet?.(this, null); this.sheet = null; }
    get disabled() { return !!this.sheet?.disabled; }
    set disabled(v) { if (this.sheet)
        this.sheet.disabled = v; }
}
exports.HTMLStyleElement = HTMLStyleElement;
(0, dom_ts_1.reflect)(HTMLStyleElement.prototype, 'media type');
add('HTMLStyleElement', 'style', HTMLStyleElement);
class HTMLLinkElement extends HotElement {
    sheet = null;
    get href() { const raw = this.getAttribute('href'); try {
        return raw === null ? '' : new URL(raw, this.baseURI).href;
    }
    catch {
        return raw;
    } }
    set href(v) { this.setAttribute('href', v); }
    get relList() { return (this.getAttribute('rel') ?? '').split(/\s+/); }
    _enter() {
        if (this.getAttribute('rel') !== 'stylesheet')
            return;
        const doc = this.ownerDocument;
        doc._read?.(this.href).then(bytes => {
            if (!this.isConnected)
                return;
            this.sheet = doc._sheet?.(this, new TextDecoder().decode(bytes)) ?? null;
            (0, events_ts_1.dispatch)(this, new events_ts_1.Event('load'));
        }, () => (0, events_ts_1.dispatch)(this, new events_ts_1.Event('error')));
    }
    _leave() { if (this.sheet)
        this.ownerDocument._sheet?.(this, null); this.sheet = null; }
}
exports.HTMLLinkElement = HTMLLinkElement;
(0, dom_ts_1.reflect)(HTMLLinkElement.prototype, 'rel type media as sizes integrity crossOrigin hreflang', 'disabled');
add('HTMLLinkElement', 'link', HTMLLinkElement);
class HTMLMetaElement extends HotElement {
    _enter() { this.ownerDocument._metaChanged(); }
    _leave() { this.ownerDocument._metaChanged(); }
    _attrChanged(name, old, value) { super._attrChanged(name, old, value); if (this.isConnected)
        this.ownerDocument._metaChanged(); }
}
exports.HTMLMetaElement = HTMLMetaElement;
(0, dom_ts_1.reflect)(HTMLMetaElement.prototype, 'name content httpEquiv media');
add('HTMLMetaElement', 'meta', HTMLMetaElement);
class HTMLScriptElement extends HotElement {
    _done = false;
    _enter() {
        if (this._done || !/^(|module|text\/javascript|application\/javascript)$/.test(this.getAttribute('type') ?? ''))
            return;
        const doc = this.ownerDocument, src = this.getAttribute('src'), run = (code) => { try {
            (0, eval)(code);
        }
        catch (e) {
            (0, dom_ts_1.reportError)(e);
        } };
        if (src === null) {
            if (this.textContent) {
                this._done = true;
                run(this.textContent);
            }
            return;
        }
        this._done = true;
        let url = '';
        try {
            url = new URL(src, this.baseURI).href;
        }
        catch { }
        const own = url.startsWith(new URL('/', this.baseURI).href);
        (own && doc._read ? doc._read(url) : Promise.reject(new Error(`Only scripts of the app can be loaded, not ${src}`)))
            .then(bytes => { run(new TextDecoder().decode(bytes)); (0, events_ts_1.dispatch)(this, new events_ts_1.Event('load')); }, e => { console.error(e.message); (0, events_ts_1.dispatch)(this, new events_ts_1.Event('error')); });
    }
    get text() { return this.textContent ?? ''; }
    set text(v) { this.textContent = v; }
    get src() { const raw = this.getAttribute('src'); try {
        return raw === null ? '' : new URL(raw, this.baseURI).href;
    }
    catch {
        return raw;
    } }
    set src(v) { this.setAttribute('src', v); }
}
exports.HTMLScriptElement = HTMLScriptElement;
(0, dom_ts_1.reflect)(HTMLScriptElement.prototype, 'type integrity crossOrigin charset', 'async defer noModule');
add('HTMLScriptElement', 'script', HTMLScriptElement);
class HTMLImageElement extends dom_ts_1.HTMLElement {
    naturalWidth = 0;
    naturalHeight = 0;
    complete = true;
    __bitmap = null;
    _waiting = [];
    _turn = 0;
    get src() { const raw = this.getAttribute('src'); try {
        return raw === null ? '' : new URL(raw, this.baseURI).href;
    }
    catch {
        return raw;
    } }
    set src(v) { this.setAttribute('src', v); }
    get currentSrc() { return this.src; }
    get width() { return parseInt(this.getAttribute('width') ?? '') || this.clientWidth || this.naturalWidth; }
    set width(v) { this.setAttribute('width', String(v)); }
    get height() { return parseInt(this.getAttribute('height') ?? '') || this.clientHeight || this.naturalHeight; }
    set height(v) { this.setAttribute('height', String(v)); }
    _attrChanged(name, old, value) { super._attrChanged(name, old, value); if (name === 'src')
        this._load(); }
    _load() {
        const turn = ++this._turn, doc = this.ownerDocument, src = this.src;
        this.naturalWidth = this.naturalHeight = 0;
        this.__bitmap = null;
        this.complete = !src;
        if (!src || !doc._read)
            return;
        const end = (ok, e) => {
            if (turn !== this._turn)
                return;
            this.complete = true;
            for (const w of this._waiting.splice(0))
                ok ? w.resolve() : w.reject(new DOMException('The source image cannot be decoded.', 'EncodingError'));
            (0, events_ts_1.dispatch)(this, new events_ts_1.Event(ok ? 'load' : 'error', { isTrusted: true }));
        };
        doc._read(src).then(async (bytes) => {
            const size = imageSize(bytes), decode = doc.defaultView?.__dominion?.decodeImage;
            if (decode) {
                const b = await decode(bytes);
                if (turn !== this._turn)
                    return;
                this.__bitmap = b;
                this.naturalWidth = b.width;
                this.naturalHeight = b.height;
            }
            else if (!size)
                throw new Error('unknown image format');
            else if (turn === this._turn)
                [this.naturalWidth, this.naturalHeight] = size;
            end(true);
        }).catch(e => end(false, e));
    }
    decode() { return this.complete ? this.naturalWidth ? Promise.resolve() : Promise.reject(new DOMException('The source image cannot be decoded.', 'EncodingError')) : new Promise((resolve, reject) => this._waiting.push({ resolve, reject })); }
}
exports.HTMLImageElement = HTMLImageElement;
(0, dom_ts_1.reflect)(HTMLImageElement.prototype, 'alt srcset sizes loading decoding crossOrigin referrerPolicy useMap fetchPriority');
add('HTMLImageElement', 'img', HTMLImageElement);
function imageSize(buffer) {
    const v = new DataView(buffer), n = v.byteLength;
    if (n < 12)
        return null;
    if (v.getUint32(0) === 0x89504e47 && n >= 24)
        return [v.getUint32(16), v.getUint32(20)];
    if (v.getUint32(0) >>> 8 === 0x474946)
        return [v.getUint16(6, true), v.getUint16(8, true)];
    if (v.getUint16(0) === 0xffd8) {
        for (let i = 2; i + 9 < n;) {
            const mark = v.getUint16(i);
            if (mark >= 0xffc0 && mark <= 0xffcf && mark !== 0xffc4 && mark !== 0xffc8 && mark !== 0xffcc)
                return [v.getUint16(i + 7), v.getUint16(i + 5)];
            i += 2 + v.getUint16(i + 2);
        }
        return null;
    }
    if (v.getUint32(8) === 0x57454250 && n >= 30) {
        const kind = v.getUint32(12);
        if (kind === 0x56503858)
            return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)];
        if (kind === 0x5650384c) {
            const b = v.getUint32(21, true);
            return [1 + (b & 0x3fff), 1 + (b >>> 14 & 0x3fff)];
        }
        return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    }
    const svg = /<svg\b[^>]*>/.exec(new TextDecoder().decode(buffer.slice(0, 4096)))?.[0];
    if (!svg)
        return null;
    const num = (k) => parseFloat(new RegExp(`\\s${k}=["']([\\d.]+)(?:px)?["']`).exec(svg)?.[1] ?? ''), box = /viewBox=["']([^"']+)/.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number);
    const w = num('width') || box?.[2] || 300;
    return [w, num('height') || (box ? w * box[3] / box[2] : 150)];
}
class HTMLCanvasElement extends dom_ts_1.HTMLElement {
    _host = null;
    _made() { return this._host ??= this.ownerDocument.defaultView?.__dominion?.canvas?.(this) ?? null; }
    get width() { return this._host?.width ?? parse(this.getAttribute('width'), 300); }
    set width(v) { this.setAttribute('width', String(v)); }
    get height() { return this._host?.height ?? parse(this.getAttribute('height'), 150); }
    set height(v) { this.setAttribute('height', String(v)); }
    setAttribute(name, v) {
        super.setAttribute(name, v);
        if (this._host && (name === 'width' || name === 'height'))
            this._host[name] = parse(String(v), name === 'width' ? 300 : 150);
    }
    getContext(type, attrs) {
        const had = this._host, host = this._made();
        if (!had && host)
            this._attrChanged('', null, '');
        return host?.getContext(type, attrs) ?? null;
    }
    toDataURL(type, q) { return this._made()?.toDataURL(type, q) ?? 'data:,'; }
    toBlob(fn, type, q) { const h = this._made(); if (h)
        h.toBlob(fn, type, q);
    else
        setTimeout(() => fn(null), 0); }
    transferControlToOffscreen() { return this._made()?.transferControlToOffscreen(); }
}
exports.HTMLCanvasElement = HTMLCanvasElement;
const parse = (s, or) => { const n = parseInt(s ?? ''); return n >= 0 ? n : or; };
add('HTMLCanvasElement', 'canvas', HTMLCanvasElement);
class HTMLMediaElement extends dom_ts_1.HTMLElement {
    _muted = null;
    volume = 1;
    currentTime = 0;
    playbackRate = 1;
    paused = true;
    ended = false;
    readyState = 0;
    networkState = 0;
    duration = NaN;
    seeking = false;
    error = null;
    srcObject = null;
    buffered = { length: 0 };
    get muted() { return this._muted ?? this.hasAttribute('muted'); }
    set muted(v) { this._muted = !!v; }
    play() { return Promise.reject(new DOMException('Dominion has no media playback yet.', 'NotSupportedError')); }
    pause() { }
    load() { }
    canPlayType() { return ''; }
}
exports.HTMLMediaElement = HTMLMediaElement;
(0, dom_ts_1.reflect)(HTMLMediaElement.prototype, 'src preload crossOrigin poster', 'autoplay loop controls playsInline');
Object.defineProperty(HTMLMediaElement.prototype, 'defaultMuted', { get() { return this.hasAttribute('muted'); }, set(v) { this.toggleAttribute('muted', !!v); } });
exports.classes.HTMLMediaElement = HTMLMediaElement;
add('HTMLVideoElement', 'video', class extends HTMLMediaElement {
    videoWidth = 0;
    videoHeight = 0;
});
add('HTMLAudioElement', 'audio', class extends HTMLMediaElement {
});
class SVGGraphicsElement extends dom_ts_1.SVGElement {
    getBBox() {
        const boxes = [];
        const walk = (el) => { const d = (0, path_ts_1.pathOf)(el); if (d) {
            const b = (0, path_ts_1.bounds)(d);
            if (b)
                boxes.push(b);
        } for (const c of el.children)
            if (!/^(defs|clipPath|mask|symbol)$/.test(c.localName))
                walk(c); };
        walk(this);
        if (!boxes.length)
            return new geometry_ts_1.DOMRect();
        const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]));
        return new geometry_ts_1.DOMRect(x, y, Math.max(...boxes.map(b => b[2])) - x, Math.max(...boxes.map(b => b[3])) - y);
    }
    getScreenCTM() {
        const svg = this.localName === 'svg' ? this : this.ownerSVGElement;
        if (!svg)
            return null;
        const r = svg.getBoundingClientRect(), v = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
        const [x, y, w, h] = v.length === 4 ? v : [0, 0, r.width, r.height], s = Math.min(r.width / w, r.height / h) || 1;
        return matrix(s, 0, 0, s, r.x + (r.width - w * s) / 2 - x * s, r.y + (r.height - h * s) / 2 - y * s);
    }
    getCTM() { return this.getScreenCTM(); }
}
exports.SVGGraphicsElement = SVGGraphicsElement;
const matrix = (a, b, c, d, e, f) => ({ a, b, c, d, e, f, inverse() { const k = a * d - b * c; return matrix(d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k); } });
class SVGGeometryElement extends SVGGraphicsElement {
    _lines() { return (0, path_ts_1.segments)((0, path_ts_1.pathOf)(this) ?? ''); }
    getTotalLength() { return this._lines().length; }
    getPointAtLength(at) { return new geometry_ts_1.DOMPoint(...(0, path_ts_1.pointAt)(this._lines(), at)); }
}
exports.SVGGeometryElement = SVGGeometryElement;
const svg = (name, tags, Base) => { const cls = class extends Base {
}; Object.defineProperty(cls, 'name', { value: name }); exports.classes[name] = cls; for (const t of tags.split(' '))
    dom_ts_1.SVG_TAGS[t] = cls; };
exports.classes.SVGGraphicsElement = SVGGraphicsElement;
exports.classes.SVGGeometryElement = SVGGeometryElement;
svg('SVGSVGElement', 'svg', class extends SVGGraphicsElement {
    createSVGPoint() { return new geometry_ts_1.DOMPoint(); }
    createSVGRect() { return new geometry_ts_1.DOMRect(); }
});
svg('SVGGElement', 'g', SVGGraphicsElement);
for (const n of ['Path', 'Circle', 'Ellipse', 'Rect', 'Line', 'Polygon', 'Polyline'])
    svg(`SVG${n}Element`, n.toLowerCase(), SVGGeometryElement);
svg('SVGTextElement', 'text', SVGGraphicsElement);
svg('SVGTSpanElement', 'tspan', SVGGraphicsElement);
svg('SVGUseElement', 'use', SVGGraphicsElement);
svg('SVGImageElement', 'image', SVGGraphicsElement);
svg('SVGForeignObjectElement', 'foreignObject', SVGGraphicsElement);
svg('SVGDefsElement', 'defs', SVGGraphicsElement);
svg('SVGLinearGradientElement', 'linearGradient', dom_ts_1.SVGElement);
svg('SVGRadialGradientElement', 'radialGradient', dom_ts_1.SVGElement);
svg('SVGStopElement', 'stop', dom_ts_1.SVGElement);
svg('SVGClipPathElement', 'clipPath', dom_ts_1.SVGElement);
svg('SVGMaskElement', 'mask', dom_ts_1.SVGElement);
},
"dom/src/path.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.pathOf = pathOf;
exports.segments = segments;
exports.pointAt = pointAt;
exports.bounds = bounds;
const num = (el, k, or = 0) => { const v = el._style?.[k] ?? el.getAttribute(k); const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : or; };
function pathOf(el) {
    switch (el.localName) {
        case 'path': {
            const css = el._style?.d;
            return css ? css.replace(/^path\(["']?|["']?\)$/g, '') : el.getAttribute('d');
        }
        case 'circle':
        case 'ellipse': {
            const x = num(el, 'cx'), y = num(el, 'cy'), r = num(el, 'r'), a = el.localName === 'circle' ? r : num(el, 'rx'), b = el.localName === 'circle' ? r : num(el, 'ry');
            return a > 0 && b > 0 ? `M${x + a} ${y}A${a} ${b} 0 0 1 ${x} ${y + b}A${a} ${b} 0 0 1 ${x - a} ${y}A${a} ${b} 0 0 1 ${x} ${y - b}A${a} ${b} 0 0 1 ${x + a} ${y}Z` : null;
        }
        case 'rect': {
            const x = num(el, 'x'), y = num(el, 'y'), w = num(el, 'width'), h = num(el, 'height');
            if (!(w > 0 && h > 0))
                return null;
            const rx = Math.min(num(el, 'rx', num(el, 'ry')), w / 2), ry = Math.min(num(el, 'ry', num(el, 'rx')), h / 2);
            if (!(rx > 0 && ry > 0))
                return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
            const arc = (dx, dy) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
            return `M${x + rx} ${y}H${x + w - rx}${arc(rx, ry)}V${y + h - ry}${arc(-rx, ry)}H${x + rx}${arc(-rx, -ry)}V${y + ry}${arc(rx, -ry)}Z`;
        }
        case 'line': return `M${num(el, 'x1')} ${num(el, 'y1')}L${num(el, 'x2')} ${num(el, 'y2')}`;
        case 'polyline':
        case 'polygon': {
            const p = (el.getAttribute('points') ?? '').trim();
            return p ? 'M' + p + (el.localName === 'polygon' ? 'Z' : '') : null;
        }
    }
    return null;
}
const NUM = '([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?)[\\s,]*', ARC = new RegExp(NUM + NUM + NUM + '([01])[\\s,]*([01])[\\s,]*' + NUM + NUM, 'gi');
const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const cache = new Map();
function segments(d) {
    const hit = cache.get(d);
    if (hit)
        return hit;
    const points = [], moves = new Set();
    let x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, last = '';
    const to = (a, b) => { points.push(a, b); x = a; y = b; };
    const curve = (f) => { for (let i = 1; i <= 32; i++)
        points.push(...f(i / 32)); x = points.at(-2); y = points.at(-1); };
    for (const [, cmd, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*(?:e[-+]?\d+[^a-zA-Z]*)*)/g)) {
        let c = cmd.toLowerCase();
        const want = ARGS[c], rel = c === cmd;
        if (want === undefined)
            break;
        const n = c === 'a' ? [...rest.matchAll(ARC)].flatMap(m => m.slice(1).map(Number))
            : (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
        for (let i = 0; i === 0 || i + want <= n.length && want > 0; i += want || 1) {
            if (n.length < i + want)
                break;
            const a = n.slice(i, i + want), ox = rel ? x : 0, oy = rel ? y : 0;
            if (c === 'm') {
                moves.add(points.length);
                to(a[0] + ox, a[1] + oy);
                sx = x;
                sy = y;
                c = 'l';
            }
            else if (c === 'l')
                to(a[0] + ox, a[1] + oy);
            else if (c === 'h')
                to(a[0] + ox, y);
            else if (c === 'v')
                to(x, a[0] + oy);
            else if (c === 'z')
                to(sx, sy);
            else if (c === 'c' || c === 's') {
                const x0 = x, y0 = y, [x1, y1] = c === 'c' ? [a[0] + ox, a[1] + oy] : /[cs]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y];
                const k = c === 'c' ? 2 : 0, x2 = a[k] + ox, y2 = a[k + 1] + oy, x3 = a[k + 2] + ox, y3 = a[k + 3] + oy;
                curve(t => { const u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t; return [p * x0 + q * x1 + r * x2 + s * x3, p * y0 + q * y1 + r * y2 + s * y3]; });
                cx = x2;
                cy = y2;
            }
            else if (c === 'q' || c === 't') {
                const x0 = x, y0 = y, [x1, y1] = c === 'q' ? [a[0] + ox, a[1] + oy] : /[qt]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y];
                const k = c === 'q' ? 2 : 0, x2 = a[k] + ox, y2 = a[k + 1] + oy;
                curve(t => { const u = 1 - t; return [u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2]; });
                cx = x1;
                cy = y1;
            }
            else if (c === 'a')
                arc(x, y, a, a[5] + ox, a[6] + oy);
            last = c;
        }
    }
    function arc(x0, y0, [rx, ry, turn, large, sweep], x1, y1) {
        rx = Math.abs(rx);
        ry = Math.abs(ry);
        if (!rx || !ry || (x0 === x1 && y0 === y1)) {
            to(x1, y1);
            return;
        }
        const phi = turn * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi), dx = (x0 - x1) / 2, dy = (y0 - y1) / 2;
        const px = cos * dx + sin * dy, py = cos * dy - sin * dx, grow = Math.sqrt(px * px / (rx * rx) + py * py / (ry * ry));
        if (grow > 1) {
            rx *= grow;
            ry *= grow;
        }
        const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px))) * (large === sweep ? -1 : 1);
        const qx = k * rx * py / ry, qy = -k * ry * px / rx, mx = cos * qx - sin * qy + (x0 + x1) / 2, my = sin * qx + cos * qy + (y0 + y1) / 2;
        const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
        let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
        if (sweep && by < 0)
            by += 2 * Math.PI;
        else if (!sweep && by > 0)
            by -= 2 * Math.PI;
        curve(t => { const a = from + by * t, u = rx * Math.cos(a), v = ry * Math.sin(a); return [cos * u - sin * v + mx, sin * u + cos * v + my]; });
    }
    const at = [0];
    let length = 0;
    for (let i = 2; i < points.length; i += 2)
        at.push(length += moves.has(i) ? 0 : Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]));
    if (cache.size > 200)
        cache.clear();
    const out = { points, moves, at, length };
    cache.set(d, out);
    return out;
}
function pointAt({ points, at, length }, want) {
    want = Math.max(0, Math.min(length, want));
    let i = at.findIndex(l => l >= want);
    if (i <= 0)
        return [points[0] ?? 0, points[1] ?? 0];
    const t = (want - at[i - 1]) / (at[i] - at[i - 1]) || 0;
    return [points[2 * i - 2] + t * (points[2 * i] - points[2 * i - 2]), points[2 * i - 1] + t * (points[2 * i + 1] - points[2 * i - 1])];
}
function bounds(d) {
    const { points: p } = segments(d);
    if (!p.length)
        return null;
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 2) {
        b[0] = Math.min(b[0], p[i]);
        b[1] = Math.min(b[1], p[i + 1]);
        b[2] = Math.max(b[2], p[i]);
        b[3] = Math.max(b[3], p[i + 1]);
    }
    return b;
}
},
"dom/src/input.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.Input = exports.FOCUS_WITHIN = exports.FOCUS_VISIBLE = exports.FOCUSED = exports.ACTIVE = exports.HOVER = void 0;
exports.submitFrom = submitFrom;
const dom_ts_1 = require("dom/src/dom.ts");
const events_ts_1 = require("dom/src/events.ts");
const forms_ts_1 = require("dom/src/forms.ts");
exports.HOVER = 1, exports.ACTIVE = 2, exports.FOCUSED = 4, exports.FOCUS_VISIBLE = 8, exports.FOCUS_WITHIN = 16;
const CODES = { Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, CapsLock: 20, Escape: 27, ' ': 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Meta: 91 };
const isText = (el) => el.localName === 'textarea' || el instanceof forms_ts_1.HTMLInputElement && !el._checkable && !/^(button|submit|reset|image|file|color|range)$/.test(el.type);
const isRange = (el) => el instanceof forms_ts_1.HTMLInputElement && el.type === 'range';
function chain(el) { const out = []; for (; el; el = (0, dom_ts_1.shownParent)(el))
    out.push(el); return out; }
class Input {
    doc;
    hover = [];
    active = [];
    focused = [];
    x = 0;
    y = 0;
    keys = false;
    space = null;
    held = null;
    constructor(doc) { this.doc = doc; }
    mark(old, next, bit) {
        for (const el of old)
            if (!next.includes(el)) {
                el._state &= ~bit;
                (0, dom_ts_1.markStyle)(el);
            }
        for (const el of next)
            if (!(el._state & bit)) {
                el._state |= bit;
                (0, dom_ts_1.markStyle)(el);
            }
        return next;
    }
    focus(el) {
        const path = chain(el), seen = !!el && (this.keys || isText(el));
        this.mark(this.focused.slice(0, 1), path.slice(0, 1), exports.FOCUSED);
        this.mark(this.focused.slice(0, 1), seen ? path.slice(0, 1) : [], exports.FOCUS_VISIBLE);
        this.focused = this.mark(this.focused, path, exports.FOCUS_WITHIN);
    }
    handle(el, t, v, m) {
        const doc = this.doc;
        if (t === 'keydown' || t === 'keyup')
            return this.key(doc._active ?? el, t, m.key ?? v ?? '', m);
        if (t === 'animationend')
            return false;
        if (t === 'load' || t === 'error') {
            (0, events_ts_1.dispatch)(el, new events_ts_1.Event(t, { isTrusted: true }));
            return false;
        }
        if (t === 'scroll') {
            (0, events_ts_1.dispatch)(el === doc.documentElement ? doc : el, new events_ts_1.Event('scroll', { bubbles: el === doc.documentElement, isTrusted: true }));
            return false;
        }
        const top = doc._modals.at(-1);
        if (top && !chain(el).includes(top))
            el = top;
        const mods = m.mods ?? 0, init = {
            bubbles: true, cancelable: true, composed: true, isTrusted: true, view: doc.defaultView, clientX: m.x, clientY: m.y, screenX: m.x, screenY: m.y,
            button: m.button ?? 0, buttons: m.buttons ?? 0, detail: 0, shiftKey: !!(mods & 1), ctrlKey: !!(mods & 2), altKey: !!(mods & 4), metaKey: !!(mods & 8),
            movementX: m.x - this.x, movementY: m.y - this.y, pressure: m.buttons ? .5 : 0,
        };
        this.x = m.x;
        this.y = m.y;
        const settle = () => doc._settle?.();
        if (t === 'wheel')
            return !(0, events_ts_1.dispatch)(el, new events_ts_1.WheelEvent('wheel', { ...init, deltaX: m.dx, deltaY: m.dy }));
        if (t === 'contextmenu')
            return !(0, events_ts_1.dispatch)(el, new events_ts_1.PointerEvent('contextmenu', { ...init, button: 2 }));
        if (t === 'click') {
            const detail = m.clicks ?? 1;
            if (init.button) {
                (0, events_ts_1.dispatch)(el, new events_ts_1.PointerEvent('auxclick', { ...init, detail }));
                return false;
            }
            const ok = el.dispatchEvent(new events_ts_1.PointerEvent('click', { ...init, detail }));
            settle();
            if (detail === 2)
                (0, events_ts_1.dispatch)(el, new events_ts_1.MouseEvent('dblclick', { ...init, detail }));
            return !ok;
        }
        const held = doc._capture;
        if (held && !held.el.isConnected)
            doc._capture = null;
        const to = doc._capture?.el ?? el;
        this.over(to, init);
        settle();
        const off = to.disabled;
        if (t === 'pointermove') {
            if (this.held)
                this.slide(m.x);
            (0, events_ts_1.dispatch)(to, new events_ts_1.PointerEvent('pointermove', { ...init, button: -1 }));
            if (!off)
                (0, events_ts_1.dispatch)(to, new events_ts_1.MouseEvent('mousemove', init));
            return false;
        }
        if (t === 'pointerdown') {
            this.keys = false;
            this.active = this.mark(this.active, chain(to), exports.ACTIVE);
            const quiet = !(0, events_ts_1.dispatch)(to, new events_ts_1.PointerEvent('pointerdown', init));
            settle();
            const ok = off || quiet || (0, events_ts_1.dispatch)(to, new events_ts_1.MouseEvent('mousedown', { ...init, detail: m.clicks ?? 1 }));
            if (ok && !off) {
                const f = chain(to).find(e => !e.disabled && (e.tabIndex >= 0 || e.hasAttribute('tabindex')));
                if (f)
                    f.focus();
                else
                    doc._active?.blur();
                if (!init.button && isRange(to)) {
                    this.held = to;
                    this.slide(m.x);
                }
            }
            return !ok;
        }
        if (t === 'pointerup') {
            this.active = this.mark(this.active, [], exports.ACTIVE);
            this.held?._commitChange();
            this.held = null;
            (0, events_ts_1.dispatch)(to, new events_ts_1.PointerEvent('pointerup', init));
            settle();
            if (!off)
                (0, events_ts_1.dispatch)(to, new events_ts_1.MouseEvent('mouseup', { ...init, detail: m.clicks ?? 1 }));
            if (doc._capture) {
                const was = doc._capture.el;
                doc._capture = null;
                (0, events_ts_1.dispatch)(was, new events_ts_1.PointerEvent('lostpointercapture', init));
                this.over(el, init);
            }
        }
        return false;
    }
    slide(x) { const r = this.held.getBoundingClientRect(); this.held._slide((x - r.x - 8) / (r.width - 16)); }
    over(el, init) {
        const old = this.hover.filter(e => e.isConnected), from = old[0] ?? null;
        if (from === el) {
            this.hover = old;
            return;
        }
        const path = chain(el), quiet = { ...init, bubbles: false, cancelable: false, composed: false };
        const gone = old.filter(e => !path.includes(e)), come = path.filter(e => !old.includes(e)).reverse();
        this.hover = this.mark(this.hover, path, exports.HOVER);
        for (const [kind, Cls] of [['pointer', events_ts_1.PointerEvent], ['mouse', events_ts_1.MouseEvent]]) {
            if (from)
                (0, events_ts_1.dispatch)(from, new Cls(kind + 'out', { ...init, relatedTarget: el }));
            for (const e of gone)
                (0, events_ts_1.dispatch)(e, new Cls(kind + 'leave', { ...quiet, relatedTarget: el }));
            if (el)
                (0, events_ts_1.dispatch)(el, new Cls(kind + 'over', { ...init, relatedTarget: from }));
            for (const e of come)
                (0, events_ts_1.dispatch)(e, new Cls(kind + 'enter', { ...quiet, relatedTarget: from }));
        }
    }
    key(el, t, key, m) {
        const doc = this.doc, mods = m.mods ?? 0, code = CODES[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : /^F\d+$/.test(key) ? 111 + Number(key.slice(1)) : 0);
        const init = { key, code: m.code ?? '', repeat: !!m.repeat, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true, isTrusted: true, view: doc.defaultView,
            shiftKey: !!(mods & 1), ctrlKey: !!(mods & 2), altKey: !!(mods & 4), metaKey: !!(mods & 8) };
        this.keys = true;
        const ok = (0, events_ts_1.dispatch)(el, new events_ts_1.KeyboardEvent(t, init)), button = el.localName === 'button' || el.localName === 'summary' || el instanceof forms_ts_1.HTMLInputElement && !isText(el);
        doc._settle?.();
        if (t === 'keyup') {
            const press = ok && key === ' ' && this.space === el;
            this.space = null;
            if (press)
                el.click();
            return !ok;
        }
        if (!ok)
            return true;
        if (key.length === 1 && !(mods & 10) || key === 'Enter') {
            if (!(0, events_ts_1.dispatch)(el, new events_ts_1.KeyboardEvent('keypress', { ...init, charCode: key === 'Enter' ? 13 : key.charCodeAt(0) })))
                return true;
        }
        if (key === ' ' && button) {
            this.space = el;
            return true;
        }
        if (key === 'Enter' && !m.repeat) {
            if (el instanceof forms_ts_1.HTMLInputElement && el.localName === 'input' && (isText(el) || el._checkable)) {
                el._commitChange();
                submitFrom(el);
                return true;
            }
            if (button || el.localName === 'a' && el.hasAttribute('href')) {
                el.click();
                return true;
            }
        }
        if ((key === ' ' || key === 'ArrowDown' || key === 'ArrowUp') && el.localName === 'select') {
            el.click();
            return true;
        }
        const by = isRange(el) && !el.disabled ? { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[key] : 0;
        if (by) {
            el._slide(0, by);
            el._commitChange();
            return true;
        }
        const top = doc._modals.at(-1);
        if (key === 'Escape' && top) {
            top._cancel();
            return true;
        }
        return false;
    }
}
exports.Input = Input;
function submitFrom(el) {
    const form = el.form;
    if (!form)
        return;
    const button = form.elements.find((b) => b.localName === 'button' ? (b.getAttribute('type') ?? 'submit') === 'submit' : b.localName === 'input' && b.getAttribute('type') === 'submit');
    if (button)
        button.click();
    else if (form.elements.filter((e) => e instanceof forms_ts_1.HTMLInputElement && !e._checkable && e.localName === 'input').length === 1)
        form.requestSubmit();
}
},
"dom/src/observe.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.IntersectionObserver = exports.ResizeObserver = exports.measuring = exports.MutationObserver = void 0;
exports.measure = measure;
const geometry_ts_1 = require("dom/src/geometry.ts");
const events_ts_1 = require("dom/src/events.ts");
const guard = (fn) => { try {
    fn();
}
catch (e) {
    (0, events_ts_1.reportError)(e);
} };
const mutations = new Set();
class MutationObserver {
    _fn;
    _targets = new Map();
    _records = [];
    constructor(fn) { this._fn = fn; }
    observe(target, o = {}) {
        if (o.attributes === undefined && (o.attributeOldValue || o.attributeFilter))
            o = { ...o, attributes: true };
        if (o.characterData === undefined && o.characterDataOldValue)
            o = { ...o, characterData: true };
        if (!o.childList && !o.attributes && !o.characterData)
            throw new TypeError("The options object must set at least one of 'attributes', 'characterData', or 'childList' to true.");
        this._targets.set(target, o);
        mutations.add(this);
        target.ownerDocument._watch = record;
    }
    disconnect() {
        const docs = [...this._targets.keys()].map(n => n.ownerDocument);
        this._targets.clear();
        this._records = [];
        mutations.delete(this);
        if (!mutations.size)
            for (const d of docs)
                d._watch = null;
    }
    takeRecords() { const r = this._records; this._records = []; return r; }
}
exports.MutationObserver = MutationObserver;
let told = false;
function record(r) {
    for (const o of mutations) {
        let hit;
        for (let n = r.target; n && !hit?.old; n = n._parent) {
            const want = o._targets.get(n);
            if (!want || (n !== r.target && !want.subtree) || !want[r.type] || (r.type === 'attributes' && want.attributeFilter && !want.attributeFilter.includes(r.attributeName)))
                continue;
            hit = { old: r.type === 'attributes' ? want.attributeOldValue : r.type === 'characterData' ? want.characterDataOldValue : false };
        }
        if (hit)
            o._records.push({ addedNodes: [], removedNodes: [], previousSibling: null, nextSibling: null, attributeName: null, attributeNamespace: null, ...r, oldValue: hit.old ? r.oldValue : null });
    }
    if (told)
        return;
    told = true;
    queueMicrotask(() => {
        told = false;
        for (const o of [...mutations])
            if (o._records.length) {
                const list = o.takeRecords();
                guard(() => o._fn(list, o));
            }
    });
}
const sizes = new Set(), crossings = new Set();
const measuring = () => sizes.size + crossings.size > 0;
exports.measuring = measuring;
function measure() { for (const o of [...sizes])
    o._check(); for (const o of [...crossings])
    o._check(); }
const later = (el, fn) => { const doc = el.ownerDocument; doc._frame ? doc._frame() : setTimeout(fn, 0); };
class ResizeObserver {
    _fn;
    _seen = new Map();
    constructor(fn) { this._fn = fn; }
    observe(el) { this._seen.set(el, ''); sizes.add(this); later(el, () => this._check()); }
    unobserve(el) { this._seen.delete(el); if (!this._seen.size)
        sizes.delete(this); }
    disconnect() { this._seen.clear(); sizes.delete(this); }
    _check() {
        const list = [];
        for (const [el, was] of this._seen) {
            const [w, h, inner] = el._content();
            const now = w + 'x' + h;
            if (now === was)
                continue;
            this._seen.set(el, now);
            const size = [{ inlineSize: w, blockSize: h }], box = [{ inlineSize: inner.width, blockSize: inner.height }], scale = el.ownerDocument.defaultView?.devicePixelRatio ?? 1;
            list.push({ target: el, contentRect: new geometry_ts_1.DOMRect(0, 0, w, h), contentBoxSize: size, borderBoxSize: box, devicePixelContentBoxSize: [{ inlineSize: Math.round(w * scale), blockSize: Math.round(h * scale) }] });
        }
        if (list.length)
            guard(() => this._fn(list, this));
    }
}
exports.ResizeObserver = ResizeObserver;
class IntersectionObserver {
    root;
    rootMargin;
    thresholds;
    _fn;
    _margin;
    _seen = new Map();
    _records = [];
    constructor(fn, o = {}) {
        this._fn = fn;
        this.root = o.root ?? null;
        this.rootMargin = o.rootMargin || '0px';
        this.thresholds = [o.threshold ?? 0].flat().sort((a, b) => a - b);
        const m = this.rootMargin.trim().split(/\s+/).map(s => [parseFloat(s) || 0, s.endsWith('%') ? '%' : 'px']);
        this._margin = [m[0], m[1] ?? m[0], m[2] ?? m[0], m[3] ?? m[1] ?? m[0]];
    }
    observe(el) { if (this._seen.has(el))
        return; this._seen.set(el, -2); crossings.add(this); later(el, () => this._check()); }
    unobserve(el) { this._seen.delete(el); if (!this._seen.size)
        crossings.delete(this); }
    disconnect() { this._seen.clear(); crossings.delete(this); }
    takeRecords() { return []; }
    _check() {
        const list = [];
        let root = null;
        for (const [el, was] of this._seen) {
            const doc = el.ownerDocument, view = doc.defaultView;
            if (!root) {
                const r = this.root?.nodeType === 1 ? this.root.getBoundingClientRect() : new geometry_ts_1.DOMRect(0, 0, view?.innerWidth ?? 0, view?.innerHeight ?? 0);
                const m = this._margin.map(([n, unit], i) => unit === '%' ? n / 100 * (i % 2 ? r.width : r.height) : n);
                root = new geometry_ts_1.DOMRect(r.x - m[3], r.y - m[0], r.width + m[1] + m[3], r.height + m[0] + m[2]);
            }
            const r = el.getBoundingClientRect(), shown = el.isConnected && doc._layout?.rect(el) !== null;
            let x1 = Math.max(r.left, root.left), y1 = Math.max(r.top, root.top), x2 = Math.min(r.right, root.right), y2 = Math.min(r.bottom, root.bottom);
            if (doc._layout)
                for (let p = el.parentElement; p && p !== this.root && p !== doc.documentElement; p = p.parentElement)
                    if (doc._layout.clips(p)) {
                        const b = p.getBoundingClientRect();
                        x1 = Math.max(x1, b.left);
                        y1 = Math.max(y1, b.top);
                        x2 = Math.min(x2, b.right);
                        y2 = Math.min(y2, b.bottom);
                    }
            const hit = shown && x2 >= x1 && y2 >= y1, area = r.width * r.height;
            const both = hit ? new geometry_ts_1.DOMRect(x1, y1, x2 - x1, y2 - y1) : new geometry_ts_1.DOMRect();
            const ratio = !hit ? 0 : area ? both.width * both.height / area : 1;
            const step = hit ? this.thresholds.filter(t => ratio >= t).length : -1;
            if (step === was)
                continue;
            this._seen.set(el, step);
            list.push({ target: el, isIntersecting: hit && step > 0 || hit && this.thresholds[0] === 0, intersectionRatio: ratio, boundingClientRect: r, intersectionRect: both, rootBounds: root, time: view?.performance?.now() ?? 0 });
        }
        if (list.length)
            guard(() => this._fn(list, this));
    }
}
exports.IntersectionObserver = IntersectionObserver;
},
"dom/src/shapes.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.transformOf = transformOf;
exports.viewBox = viewBox;
exports.foreign = foreign;
exports.rgbaOf = rgbaOf;
exports.shapesOf = shapesOf;
exports.cased = cased;
const path_ts_1 = require("dom/src/path.ts");
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const move = (x, y) => [1, 0, 0, 1, x, y];
const ONE = [1, 0, 0, 1, 0, 0];
function transformOf(text) {
    let m = ONE;
    for (const [, name, args] of (text ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
        const n = args.trim().split(/[\s,]+/).map(Number), turn = (n[0] || 0) * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn);
        if (name === 'translate')
            m = mul(m, move(n[0], n[1] ?? 0));
        else if (name === 'scale')
            m = mul(m, [n[0], 0, 0, n[1] ?? n[0], 0, 0]);
        else if (name === 'rotate')
            m = mul(mul(mul(m, move(n[1] ?? 0, n[2] ?? 0)), [c, s, -s, c, 0, 0]), move(-(n[1] ?? 0), -(n[2] ?? 0)));
        else if (name === 'skewX')
            m = mul(m, [1, 0, Math.tan(turn), 1, 0, 0]);
        else if (name === 'skewY')
            m = mul(m, [1, Math.tan(turn), 0, 1, 0, 0]);
        else if (name === 'matrix' && n.length === 6)
            m = mul(m, n);
    }
    return m;
}
function viewBox(el) {
    const v = (el.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    return v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? v : null;
}
function foreign(svg) { return svg.querySelectorAll('foreignObject').filter((f) => f._c && f._c.display !== 'none'); }
function rgbaOf(text) {
    const m = /^rgba?\(([^)]+)\)$/.exec(text);
    if (!m)
        return null;
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return (r << 24 | g << 16 | b << 8 | Math.round(a * 255)) >>> 0;
}
const fade = (c, o) => o >= 1 ? c : ((c & 0xffffff00) | Math.round((c & 255) * o)) >>> 0;
const num = (el, k, or = 0) => { const v = parseFloat(el.getAttribute(k) ?? ''); return Number.isFinite(v) ? v : or; };
function shapesOf(svg, look) {
    const out = [], round = (n) => Math.round(n * 1e4) / 1e4;
    const byId = (id) => !id ? null : svg.querySelector('#' + CSSescape(id)) ?? svg.ownerDocument.getElementById(id);
    function paint(v, opacity, l, box) {
        const url = /^url\(["']?#([^"')]+)["']?\)\s*(.*)$/.exec(v);
        if (!url) {
            const c = v === 'currentcolor' ? l.fg : rgbaOf(v);
            return c === null || !(c & 255) ? undefined : fade(c, opacity);
        }
        let g = byId(url[1]);
        if (!g)
            return url[2] ? paint(url[2], opacity, l, box) : undefined;
        const from = [];
        for (let e = g; e && !from.includes(e); e = byId((e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? '').slice(1)))
            from.push(e);
        const attr = (k) => from.find(e => e.hasAttribute(k))?.getAttribute(k) ?? null;
        const user = attr('gradientUnits') === 'userSpaceOnUse', m = transformOf(attr('gradientTransform'));
        const at = (k, or) => { const t = attr(k) ?? or, n = parseFloat(t) || 0; return t.endsWith('%') ? n / 100 : n; };
        const point = (x, y) => { const [a, b, c, d, e, f] = m, u = a * x + c * y + e, w = b * x + d * y + f; return user ? [u, w] : [box.x + u * box.width, box.y + w * box.height]; };
        const stops = [...(from.find(e => e.querySelector('stop'))?.querySelectorAll('stop') ?? [])].map((s) => {
            const sl = look(s, null), t = s.getAttribute('offset') ?? '0', n = parseFloat(t) || 0;
            return [fade(sl ? rgbaOf(sl.get('stop-color')) ?? sl.fg : 0xff, opacity * (sl ? parseFloat(sl.get('stop-opacity')) || 0 : 1)), Math.max(0, Math.min(1, t.endsWith('%') ? n / 100 : n))];
        });
        if (!stops.length)
            return undefined;
        if (g.localName === 'linearGradient')
            return { linear: [...point(at('x1', '0%'), at('y1', '0%')), ...point(at('x2', '100%'), at('y2', '0%'))], stops };
        const c = point(at('cx', '50%'), at('cy', '50%')), r = at('r', '50%') * Math.hypot(m[0], m[1]) * (user ? 1 : Math.sqrt((box.width ** 2 + box.height ** 2) / 2));
        return { radial: [...c, r], ...(attr('fx') || attr('fy') ? { focus: point(at('fx', attr('cx') ?? '50%'), at('fy', attr('cy') ?? '50%')) } : {}), stops };
    }
    function walk(el, m, opacity) {
        if (/^(defs|clipPath|mask|symbol|title|desc|style|linearGradient|radialGradient|pattern|marker|filter|metadata|foreignObject)$/.test(el.localName))
            return;
        const d = (0, path_ts_1.pathOf)(el), b = d ? (0, path_ts_1.bounds)(d) : null, box = b ? { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1] } : { x: 0, y: 0, width: 0, height: 0 };
        const l = look(el, box);
        if (!l || l.none)
            return;
        if (el !== svg) {
            opacity *= parseFloat(l.get('opacity')) || 0;
            if (l.matrix) {
                const own = /^(fill-box|content-box|stroke-box|border-box)$/.test(l.get('transform-box')), o = l.get('transform-origin').split(' ').map(parseFloat);
                const set = own || l.origin, x = set ? (o[0] || 0) + (own ? box.x : 0) : 0, y = set ? (o[1] || 0) + (own ? box.y : 0) : 0, t = l.matrix;
                m = mul(mul(mul(m, move(x, y)), [t[0], t[1], t[4], t[5], t[12], t[13]]), move(-x, -y));
            }
            else
                m = mul(m, transformOf(el.getAttribute('transform')));
            if (el.localName === 'svg')
                m = mul(m, move(num(el, 'x'), num(el, 'y')));
        }
        if (d)
            shape(el, l, m, opacity, box, { d });
        if (el.localName === 'text' || el.localName === 'tspan')
            words(el, l, m, opacity, { x: num(el, 'x') + num(el, 'dx'), y: num(el, 'y') + num(el, 'dy') });
        else if (el.localName === 'use') {
            const t = byId((el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').slice(1));
            if (!t)
                return;
            let at = mul(m, move(num(el, 'x'), num(el, 'y')));
            const v = t.localName === 'symbol' && viewBox(t);
            if (v) {
                const s = Math.min(num(el, 'width', v[2]) / v[2], num(el, 'height', v[3]) / v[3]);
                at = mul(at, [s, 0, 0, s, -v[0] * s, -v[1] * s]);
            }
            if (t.localName === 'symbol')
                for (const c of t.children)
                    walk(c, at, opacity);
            else
                walk(t, at, opacity);
        }
        else
            for (const c of el.children)
                walk(c, m, opacity);
    }
    function shape(el, l, m, opacity, box, what) {
        if (l.get('visibility') !== 'visible')
            return;
        const fill = l.get('fill') === 'none' ? undefined : paint(l.get('fill'), parseFloat(l.get('fill-opacity')), l, box), stroke = l.get('stroke') === 'none' ? undefined : paint(l.get('stroke'), parseFloat(l.get('stroke-opacity')), l, box);
        const w = parseFloat(l.get('stroke-width')) || 0, s = { id: l.id, ...what };
        if (fill !== undefined)
            s.fill = fill;
        if (l.get('fill-rule') === 'evenodd')
            s.evenodd = true;
        if (stroke !== undefined && w > 0) {
            s.stroke = stroke;
            s.strokeW = w;
            const cap = l.get('stroke-linecap'), join = l.get('stroke-linejoin'), miter = parseFloat(l.get('stroke-miterlimit'));
            if (cap === 'round' || cap === 'square')
                s.cap = cap;
            if (join === 'round' || join === 'bevel')
                s.join = join;
            if (miter > 0 && miter !== 4)
                s.miter = miter;
            const wanted = num(el, 'pathLength'), scale = wanted > 0 && what.d ? (0, path_ts_1.segments)(what.d).length / wanted : 1;
            const dash = (l.get('stroke-dasharray').match(/[\d.]+(e-?\d+)?/g) ?? []).map(n => round(Number(n) * scale));
            if (dash.some(n => n > 0)) {
                s.dash = dash.length % 2 ? [...dash, ...dash] : dash;
                const o = parseFloat(l.get('stroke-dashoffset')) * scale;
                if (o)
                    s.dashOffset = round(o);
            }
        }
        if (opacity < 1)
            s.opacity = round(opacity);
        if (m.some((n, i) => Math.abs(n - ONE[i]) > 1e-9))
            s.m = m.map(round);
        out.push(s);
    }
    function words(el, l, m, opacity, at) {
        let t = '';
        const placed = [];
        const collect = (e) => { for (const c of e.childNodes)
            if (c.nodeType === 3)
                t += c._data;
            else if (c.nodeType === 1) {
                const k = c;
                if (k.hasAttribute('x') || k.hasAttribute('y') || k.hasAttribute('dy'))
                    placed.push(k);
                else
                    collect(k);
            } };
        collect(el);
        t = cased(t.replace(/\s+/g, ' ').trim(), l.get('text-transform'));
        if (t) {
            const anchor = l.get('text-anchor'), fw = parseFloat(l.get('font-weight'));
            shape(el, l, m, opacity, { ...at, width: 0, height: 0 }, { text: { t, ...at, ...(anchor === 'middle' || anchor === 'end' ? { anchor } : {}), ff: l.get('font-family').split(',').map(f => f.trim().replace(/^"|"$/g, '')), fs: parseFloat(l.get('font-size')), ...(fw && fw !== 400 ? { fw } : {}) } });
        }
        for (const k of placed) {
            const kl = look(k, null);
            if (kl && !kl.none)
                words(k, kl, m, opacity, { x: num(k, 'x', at.x) + num(k, 'dx'), y: num(k, 'y', at.y) + num(k, 'dy') });
        }
    }
    walk(svg, ONE, 1);
    return out;
}
const CSSescape = (s) => s.replace(/[^\w-\u0080-\uffff]/g, c => '\\' + c);
function cased(t, how) {
    switch (how) {
        case 'uppercase': return t.toUpperCase();
        case 'lowercase': return t.toLowerCase();
        case 'capitalize': return t.replace(/(?<![\p{L}\p{N}\p{M}'\u2019_])\p{L}/gu, l => l.toUpperCase());
    }
    return t;
}
},
"runtime/src/core.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.createRuntime = createRuntime;
exports.report = report;
function createRuntime(bridge) {
    const listeners = new Map();
    const calls = new Map();
    const timers = new Map();
    let early = [];
    let lastCall = 0, lastTimer = 0;
    const send = (m) => bridge.send(JSON.stringify(m));
    const guard = (fn) => { try {
        fn();
    }
    catch (e) {
        report(e);
    } };
    const emit = (name, ...a) => { for (const fn of [...listeners.get(name) ?? []])
        guard(() => fn(...a)); };
    let queue = [], waking = 0;
    const wake = () => { if (!waking) {
        waking = ++lastTimer;
        send({ k: 'timer', id: waking, ms: 0 });
    } };
    const enqueue = (id, fn) => { queue.push({ id, fn }); wake(); };
    function drain() {
        waking = 0;
        const now = queue;
        queue = [];
        for (const t of now)
            if (t.fn)
                guard(t.fn);
    }
    bridge.onmessage = json => {
        const m = JSON.parse(json);
        switch (m.k) {
            case 'timer': {
                if (m.id === waking)
                    return drain();
                const fn = timers.get(m.id);
                timers.delete(m.id);
                if (fn)
                    guard(fn);
                return;
            }
            case 'reply': {
                const c = calls.get(m.id);
                calls.delete(m.id);
                if (!c)
                    return;
                if (m.ok)
                    c.resolve(m.v);
                else
                    c.reject(Object.assign(new Error(m.e.message), { code: m.e.code }));
                return;
            }
            case 'post':
                if (m.from === 0 && rt.port && m.d?.k === 'port')
                    return guard(() => rt.port(m.d));
                if (listeners.get('post')?.size)
                    emit('post', m.d, m.from, m.user, m.world);
                else
                    early.push([m.d, m.from, m.user, m.world]);
                return;
            case 'ev': return emit(m.n, m.d, m.w);
            case 'ui': {
                let stop = false;
                for (const fn of listeners.get('ui') ?? [])
                    guard(() => { if (fn(m.id, m.t, m.v, m))
                        stop = true; });
                return stop;
            }
            case 'select': return emit('select', m.a, m.b);
            case 'raf': return emit('raf', m.t, 0);
        }
    };
    const delay = (ms) => { const n = Math.trunc(Number(ms)); return n > 0 && n <= 0x7fffffff ? n : 0; };
    const rt = {
        ctx: bridge.ctx, info: bridge.info, bridge,
        send, sendJson: json => bridge.send(json),
        ready: Promise.resolve(),
        call: (m, a = {}) => new Promise((resolve, reject) => {
            const id = ++lastCall;
            calls.set(id, { resolve, reject });
            send({ k: 'call', id, m, a });
        }),
        post: (to, d, world) => send({ k: 'post', to, d: d === undefined ? null : d, ...world && { world } }),
        on(name, fn) {
            const set = listeners.get(name) ?? listeners.set(name, new Set()).get(name);
            set.add(fn);
            if (name === 'post' && early.length) {
                const held = early;
                early = [];
                for (const a of held)
                    guard(() => fn(...a));
            }
            return () => { set.delete(fn); };
        },
        timers: {
            setTimeout(fn, ms, ...args) {
                const id = ++lastTimer, wait = delay(ms), run = args.length ? () => fn(...args) : fn;
                if (wait === 0)
                    enqueue(id, run);
                else {
                    timers.set(id, run);
                    send({ k: 'timer', id, ms: wait });
                }
                return id;
            },
            setInterval(fn, ms, ...args) {
                const id = ++lastTimer, wait = Math.max(1, delay(ms));
                const again = () => { timers.set(id, tick); send({ k: 'timer', id, ms: wait }); };
                const tick = () => { again(); fn(...args); };
                again();
                return id;
            },
            clear(id) {
                if (id == null)
                    return;
                if (timers.delete(id))
                    send({ k: 'untimer', id });
                else {
                    const t = queue.find(t => t.id === id);
                    if (t)
                        t.fn = null;
                }
            },
            soon: fn => enqueue(0, fn),
        },
    };
    return rt;
}
function report(e) {
    const g = globalThis;
    if (typeof g.reportError === 'function')
        g.reportError(e);
    else
        g.console.error(e);
}
},
"runtime/src/window.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.installWindow = installWindow;
const dom = __importStar(require("dom/src/index.ts"));
const events = __importStar(require("dom/src/index.ts"));
const clone_ts_1 = require("runtime/src/clone.ts");
const ports_ts_1 = require("runtime/src/ports.ts");
const globals_ts_1 = require("runtime/src/globals.ts");
const base_js_1 = require("runtime/src/web/base.js");
const url_js_1 = require("runtime/src/web/url.js");
function installWindow(target, rt) {
    const { info } = rt;
    const { Event, EventTarget, PopStateEvent } = events;
    const soon = rt.timers.soon;
    for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent'])
        target[k] = EventTarget.prototype[k].bind(target);
    const fire = (ev) => events.dispatch(target, ev);
    const document = dom.createDocument();
    document.defaultView = target;
    dom.attach(document);
    const query = info.query ?? '';
    const hash = info.hash ? '#' + info.hash.replace(/^#/, '') : '';
    let url = new url_js_1.URL('/' + (query && !query.startsWith('?') ? '?' : '') + query + hash, globals_ts_1.ORIGIN);
    const entries = [{ url, state: null }];
    let at = 0;
    const ask = (m) => rt.post(0, m);
    const go = (to, replace) => {
        if (to.origin !== globals_ts_1.ORIGIN) {
            if (to.protocol !== 'javascript:')
                ask({ k: 'dom', t: 'navigate', url: to.href });
            return;
        }
        const from = url;
        change(to, null, replace);
        fire(new PopStateEvent('popstate', { state: null, isTrusted: true }));
        if (from.hash !== to.hash && from.pathname === to.pathname && from.search === to.search)
            fire(new events.HashChangeEvent('hashchange', { oldURL: from.href, newURL: to.href, isTrusted: true }));
    };
    const change = (to, state, replace) => {
        url = to;
        if (replace)
            entries[at] = { url, state };
        else {
            entries.length = ++at;
            entries.push({ url, state });
        }
    };
    const set = (state, href, replace) => {
        const to = href == null ? url : new url_js_1.URL(String(href), url);
        if (to.origin !== globals_ts_1.ORIGIN)
            throw new base_js_1.DOMException(`A history state cannot be created for ${to.href}.`, 'SecurityError');
        change(to, state == null ? null : (0, clone_ts_1.clone)(state), replace);
    };
    const history = {
        get length() { return entries.length; },
        get state() { return entries[at].state; },
        scrollRestoration: 'auto',
        pushState(state, _title, href) { set(state, href, false); },
        replaceState(state, _title, href) { set(state, href, true); },
        go(n = 0) {
            soon(() => {
                if (!n || !entries[at + n])
                    return;
                at += n;
                const from = url;
                url = entries[at].url;
                fire(new PopStateEvent('popstate', { state: entries[at].state, isTrusted: true }));
                if (from.hash !== url.hash)
                    fire(new events.HashChangeEvent('hashchange', { oldURL: from.href, newURL: url.href, isTrusted: true }));
            });
        },
        back() { this.go(-1); },
        forward() { this.go(1); },
    };
    const location = {
        assign: (href) => go(new url_js_1.URL(String(href), url), false),
        replace: (href) => go(new url_js_1.URL(String(href), url), true),
        reload() { target.console.warn('location.reload is not available in Dominion yet.'); },
        toString: () => url.href,
    };
    for (const k of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash'])
        Object.defineProperty(location, k, {
            enumerable: true, get: () => url[k],
            set: v => { if (k === 'href') {
                location.assign(v);
                return;
            } const to = new url_js_1.URL(url.href); to[k] = v; go(to, false); },
        });
    const open = (href, name = '_blank', features = '') => {
        const to = new url_js_1.URL(String(href), url);
        if (to.protocol !== 'javascript:')
            ask({ k: 'dom', t: 'open', url: to.href, name: String(name), features: String(features) });
        return null;
    };
    document._navigate = (href, where) => {
        let to;
        try {
            to = new url_js_1.URL(href, url);
        }
        catch {
            return;
        }
        if (where && !/^_(self|top|parent)$/.test(where) && to.origin !== globals_ts_1.ORIGIN)
            open(href, where);
        else
            go(to, false);
    };
    rt.base = () => url.href;
    document._read = rt.read ?? null;
    let saving = false;
    const data = new Map(Object.entries(info.storage ?? {}));
    const localStorage = storage(data, () => {
        if (saving)
            return;
        saving = true;
        rt.timers.setTimeout(() => { saving = false; rt.call('storage.save', { data: Object.fromEntries(data) }).catch(e => target.console.warn('localStorage was not saved:', e.message)); }, 50);
    });
    let asked = 0;
    const waiting = new Map();
    rt.on('post', (d, from) => {
        if (from !== 0 || d?.k !== 'dom' || d.t !== 'reply')
            return;
        const w = waiting.get(d.id);
        waiting.delete(d.id);
        if (d.ok)
            w?.resolve(d.v);
        else
            w?.reject(new base_js_1.DOMException(d.e.message, d.e.code));
    });
    const readText = () => new Promise((resolve, reject) => { waiting.set(++asked, { resolve, reject }); ask({ k: 'dom', t: 'clipboard.readText', id: asked }); });
    const media = (q) => new dom.cssom.MediaQueryList(q, () => ({ ...info, hover: true })).matches;
    const lists = new Set();
    class MediaQueryList extends EventTarget {
        media;
        matches;
        onchange = null;
        constructor(q) { super(); this.media = q; this.matches = media(q); }
        addListener(fn) { this.addEventListener('change', fn); }
        removeListener(fn) { this.removeEventListener('change', fn); }
    }
    const matchMedia = (q) => { const m = new MediaQueryList(String(q)); lists.add(m); return m; };
    const update = () => {
        for (const m of [...lists]) {
            const now = media(m.media);
            if (now === m.matches)
                continue;
            m.matches = now;
            m.dispatchEvent(new events.MediaQueryListEvent('change', { matches: now, media: m.media, isTrusted: true }));
        }
        for (const m of [...lists])
            if (!m.onchange && !m._ls?.change?.length)
                dead.has(m) ? lists.delete(m) : dead.add(m);
    };
    const dead = new WeakSet();
    rt.on('window:resize', d => {
        Object.assign(info, { width: d.width, height: d.height, scale: d.scale ?? info.scale });
        update();
        fire(new Event('resize', { isTrusted: true }));
    });
    rt.on('theme', d => { info.dark = d.dark; update(); });
    rt.on('window:focus', () => fire(new Event('focus', { isTrusted: true })));
    rt.on('window:blur', () => fire(new Event('blur', { isTrusted: true })));
    const visible = (on) => { document.hidden = !on; document.visibilityState = on ? 'visible' : 'hidden'; document.dispatchEvent(new Event('visibilitychange', { bubbles: true, isTrusted: true })); };
    rt.on('window:show', () => visible(true));
    rt.on('window:hide', () => visible(false));
    let frames = new Map(), lastFrame = 0;
    const requestAnimationFrame = (fn) => {
        if (!frames.size)
            rt.sendJson('{"k":"raf"}');
        frames.set(++lastFrame, fn);
        return lastFrame;
    };
    rt.on('raf', () => {
        const now = frames;
        frames = new Map();
        const t = target.performance.now();
        for (const f of now.values())
            try {
                f(t);
            }
            catch (e) {
                events.reportError(e);
            }
    });
    document._frame = () => { requestAnimationFrame(() => dom.measure()); };
    rt.loading = () => { document.readyState = 'loading'; };
    rt.loaded = () => {
        const state = (s) => { document.readyState = s; document.dispatchEvent(new Event('readystatechange', { isTrusted: true })); };
        state('interactive');
        document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true, isTrusted: true }));
        soon(() => { state('complete'); fire(new Event('load', { isTrusted: true })); fire(new Event('pageshow', { isTrusted: true })); });
    };
    const view = {
        window: target, self: target, top: target, parent: target, document, location, history, localStorage, sessionStorage: storage(new Map(), () => { }), matchMedia,
        origin: globals_ts_1.ORIGIN, isSecureContext: true, closed: false, name: '',
        navigator: { userAgent: `Dominion/${info.version} (${info.platform}; ${info.arch})`, platform: info.platform === 'darwin' ? 'MacIntel' : info.platform, language: info.locale, languages: [info.locale], onLine: true, hardwareConcurrency: 4, maxTouchPoints: 0, vendor: '',
            clipboard: { readText, writeText: (text) => rt.call('clipboard.writeText', { text: String(text) }).then(() => undefined) } },
        requestAnimationFrame, cancelAnimationFrame: (id) => { frames.delete(id); },
        requestIdleCallback: (fn) => rt.timers.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1), cancelIdleCallback: rt.timers.clear,
        getComputedStyle: (el, pseudo) => document._computed?.(el, pseudo),
        scrollTo: (x, y) => document.documentElement.scrollTo(x, y), scrollBy: (x, y) => document.documentElement.scrollBy(x, y), scroll: (x, y) => document.documentElement.scrollTo(x, y),
        open, postMessage: (0, ports_ts_1.poster)(target, rt, globals_ts_1.ORIGIN),
        close: () => { rt.call('window.close', { id: rt.ctx }).catch(e => target.console.error(e)); },
        focus() { }, blur() { },
        getSelection: () => document.getSelection(),
        CSS: dom.cssom.CSS,
        screen: { get width() { return info.width; }, get height() { return info.height; }, availWidth: info.width, availHeight: info.height, colorDepth: 24 },
        Storage: Object, MediaQueryList, HTMLCollection: dom.NodeList, HTMLDocument: dom.Document, HTMLUnknownElement: dom.HTMLElement, RadioNodeList: dom.NodeList,
        customElements: dom.createRegistry(document),
        Image: function (w, h) { const el = document.createElement('img'); if (w !== undefined)
            el.width = w; if (h !== undefined)
            el.height = h; return el; },
        Audio: function (src) { const el = document.createElement('audio'); if (src !== undefined)
            el.setAttribute('src', src); return el; },
        Option: function (text = '', value, chosen = false, selected = false) { const el = document.createElement('option'); if (text)
            el.textContent = text; if (value !== undefined)
            el.value = value; if (chosen)
            el.defaultSelected = true; el.selected = selected; return el; },
        DOMParser: class {
            parseFromString(html) { const doc = document.implementation.createHTMLDocument(); (/<(html|head|body)\b/i.test(html) ? doc.documentElement : doc.body).innerHTML = String(html).replace(/^[^]*?<html[^>]*>|<\/html>[^]*$/gi, ''); return doc; }
        },
        XMLSerializer: class {
            serializeToString(n) { return n.outerHTML ?? ''; }
        },
        ...dom.classes, ...events.eventClasses,
    };
    for (const [k, v] of Object.entries(dom.cssom))
        if (/^CSS\w|^MediaList$/.test(k))
            view[k] = v;
    for (const k of ['Node', 'NodeList', 'CharacterData', 'Text', 'Comment', 'Attr', 'Element', 'HTMLElement', 'SVGElement', 'Document', 'DocumentFragment', 'ShadowRoot', 'Range', 'Selection', 'TreeWalker', 'NodeFilter',
        'DOMRect', 'DOMPoint', 'Animation', 'KeyframeEffect', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver'])
        view[k] = dom[k];
    for (const k in view)
        Object.defineProperty(target, k, { value: view[k], configurable: true, writable: true, enumerable: true });
    Object.defineProperty(target, 'location', { get: () => location, set: v => location.assign(v), configurable: true, enumerable: true });
    for (const [k, get] of Object.entries({ innerWidth: () => info.width, innerHeight: () => info.height, outerWidth: () => info.width, outerHeight: () => info.height, devicePixelRatio: () => info.scale,
        scrollX: () => document.documentElement.scrollLeft, scrollY: () => document.documentElement.scrollTop, pageXOffset: () => document.documentElement.scrollLeft, pageYOffset: () => document.documentElement.scrollTop, event: () => events.current }))
        Object.defineProperty(target, k, { get, configurable: true, enumerable: true });
}
function storage(data, changed) {
    const api = {
        getItem: (k) => data.get(String(k)) ?? null,
        setItem: (k, v) => { k = String(k); v = String(v); if (data.get(k) !== v) {
            data.set(k, v);
            changed();
        } },
        removeItem: (k) => { if (data.has(String(k))) {
            data.delete(String(k));
            changed();
        } },
        clear: () => { if (data.size) {
            for (const k of [...data.keys()])
                data.delete(k);
            changed();
        } },
        key: (i) => [...data.keys()][i] ?? null,
    };
    return new Proxy(api, {
        get: (_, k) => k === 'length' ? data.size : k in api ? api[k] : typeof k === 'string' ? data.get(k) : undefined,
        set: (_, k, v) => { api.setItem(k, v); return true; },
        has: (_, k) => k in api || data.has(String(k)),
        deleteProperty: (_, k) => { api.removeItem(k); return true; },
        ownKeys: () => [...data.keys()],
        getOwnPropertyDescriptor: (_, k) => data.has(String(k)) ? { value: data.get(String(k)), enumerable: true, configurable: true, writable: true } : undefined,
    });
}
},
"dom/src/index.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.cssom = exports.KeyframeEffect = exports.Animation = exports.renderers = exports.attach = exports.addStyleSheet = exports.TreeWalker = exports.Selection = exports.Range = exports.NodeFilter = void 0;
__exportStar(require("dom/src/dom.ts"), exports);
__exportStar(require("dom/src/events.ts"), exports);
__exportStar(require("dom/src/elements.ts"), exports);
__exportStar(require("dom/src/forms.ts"), exports);
__exportStar(require("dom/src/geometry.ts"), exports);
__exportStar(require("dom/src/observe.ts"), exports);
var range_ts_1 = require("dom/src/range.ts");
Object.defineProperty(exports, "NodeFilter", { enumerable: true, get: function () { return range_ts_1.NodeFilter; } });
Object.defineProperty(exports, "Range", { enumerable: true, get: function () { return range_ts_1.Range; } });
Object.defineProperty(exports, "Selection", { enumerable: true, get: function () { return range_ts_1.Selection; } });
Object.defineProperty(exports, "TreeWalker", { enumerable: true, get: function () { return range_ts_1.TreeWalker; } });
var render_ts_1 = require("dom/src/render.ts");
Object.defineProperty(exports, "addStyleSheet", { enumerable: true, get: function () { return render_ts_1.addStyleSheet; } });
Object.defineProperty(exports, "attach", { enumerable: true, get: function () { return render_ts_1.attach; } });
Object.defineProperty(exports, "renderers", { enumerable: true, get: function () { return render_ts_1.renderers; } });
var animate_ts_1 = require("dom/src/animate.ts");
Object.defineProperty(exports, "Animation", { enumerable: true, get: function () { return animate_ts_1.Animation; } });
Object.defineProperty(exports, "KeyframeEffect", { enumerable: true, get: function () { return animate_ts_1.KeyframeEffect; } });
exports.cssom = __importStar(require("css/src/next/cssom.ts"));
},
"runtime/src/clone.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.uncloneable = void 0;
exports.clone = clone;
exports.move = move;
const dom_1 = require("dom/src/index.ts");
const blob_ts_1 = require("runtime/src/blob.ts");
const base_js_1 = require("runtime/src/web/base.js");
exports.uncloneable = new WeakSet();
function clone(value, seen = new Map()) {
    const copy = (v) => {
        if (typeof v === 'function' || typeof v === 'symbol')
            throw new base_js_1.DOMException(`${String(v)} could not be cloned.`, 'DataCloneError');
        if (typeof v !== 'object' || v === null)
            return v;
        if (seen.has(v))
            return seen.get(v);
        const keep = (x) => { seen.set(v, x); return x; };
        if (v instanceof blob_ts_1.Blob)
            return v;
        if (Array.isArray(v)) {
            const a = keep([]);
            a.length = v.length;
            for (const k of Object.keys(v))
                a[k] = copy(v[k]);
            return a;
        }
        if (v instanceof Date)
            return keep(new Date(v));
        if (v instanceof RegExp)
            return keep(new RegExp(v));
        if (v instanceof Map) {
            const m = keep(new Map());
            for (const [k, x] of v)
                m.set(copy(k), copy(x));
            return m;
        }
        if (v instanceof Set) {
            const s = keep(new Set());
            for (const x of v)
                s.add(copy(x));
            return s;
        }
        if (v instanceof ArrayBuffer)
            return keep(v.slice(0));
        if (ArrayBuffer.isView(v)) {
            const b = copy(v.buffer);
            return keep(new globalThis[Object.prototype.toString.call(v).slice(8, -1)](b, v.byteOffset, v.length ?? v.byteLength));
        }
        if (v instanceof Error) {
            const e = keep(new (globalThis[v.name] ?? Error)(v.message));
            e.stack = v.stack;
            return e;
        }
        if (exports.uncloneable.has(v) || typeof v.then === 'function' || typeof v.nodeType === 'number' || v instanceof WeakMap || v instanceof dom_1.EventTarget || v instanceof dom_1.Event || v.window === v)
            throw new base_js_1.DOMException('The object could not be cloned.', 'DataCloneError');
        const o = keep({});
        for (const k of Object.keys(v))
            if (k === '__proto__')
                Object.defineProperty(o, k, { value: copy(v[k]), enumerable: true, configurable: true, writable: true });
            else
                o[k] = copy(v[k]);
        return o;
    };
    return copy(value);
}
function move(value, list = [], from) {
    const seen = new Map(), ports = [];
    for (const t of list) {
        const port = typeof t?._give === 'function';
        if (t === from || seen.has(t) || !port && !(t instanceof ArrayBuffer) || t.detached || t._dead)
            throw new base_js_1.DOMException('A value could not be transferred.', 'DataCloneError');
        seen.set(t, port ? t._next() : t.slice(0));
        if (port)
            ports.push(seen.get(t));
    }
    const data = clone(value, seen);
    for (const t of list)
        if (t instanceof ArrayBuffer)
            t.transfer(0);
        else
            t._give(seen.get(t));
    return { data, ports };
}
},
"runtime/src/blob.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.FileReader = exports.base64 = exports.File = exports.Blob = void 0;
const dom_1 = require("dom/src/index.ts");
const base_js_1 = require("runtime/src/web/base.js");
const streams_js_1 = require("runtime/src/web/streams.js");
class Blob {
    _bytes;
    type;
    constructor(parts = [], options = {}) {
        const list = [...parts].map(p => p instanceof Blob ? p._bytes : p instanceof ArrayBuffer ? new Uint8Array(p) : ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new base_js_1.TextEncoder().encode(String(p)));
        this._bytes = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
        let at = 0;
        for (const p of list) {
            this._bytes.set(p, at);
            at += p.length;
        }
        this.type = String(options.type ?? '').toLowerCase();
    }
    get size() { return this._bytes.length; }
    slice(a = 0, b = this.size, type = '') { const out = new Blob([], { type }); out._bytes = this._bytes.slice(a, b); return out; }
    async arrayBuffer() { return this._bytes.slice().buffer; }
    async bytes() { return this._bytes.slice(); }
    async text() { return new base_js_1.TextDecoder().decode(this._bytes); }
    stream() { const bytes = this._bytes; return new streams_js_1.ReadableStream({ start(c) { if (bytes.length)
            c.enqueue(bytes.slice()); c.close(); } }); }
}
exports.Blob = Blob;
class File extends Blob {
    name;
    lastModified;
    webkitRelativePath = '';
    constructor(parts, name, options = {}) { super(parts, options); this.name = String(name); this.lastModified = options.lastModified ?? Date.now(); }
}
exports.File = File;
const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return globalThis.btoa(s); };
exports.base64 = base64;
class FileReader extends dom_1.EventTarget {
    static EMPTY = 0;
    static LOADING = 1;
    static DONE = 2;
    readyState = 0;
    result = null;
    error = null;
    _turn = 0;
    _read(blob, make) {
        if (this.readyState === 1)
            throw new base_js_1.DOMException('The object is already busy reading Blobs.', 'InvalidStateError');
        const turn = ++this._turn, tell = (t) => this.dispatchEvent(new dom_1.ProgressEvent(t, { lengthComputable: true, loaded: blob.size, total: blob.size }));
        this.readyState = 1;
        this.result = null;
        setTimeout(() => { if (turn !== this._turn)
            return; tell('loadstart'); this.result = make(); this.readyState = 2; tell('load'); tell('loadend'); }, 0);
    }
    readAsText(b) { this._read(b, () => new base_js_1.TextDecoder().decode(b._bytes)); }
    readAsArrayBuffer(b) { this._read(b, () => b._bytes.slice().buffer); }
    readAsDataURL(b) { this._read(b, () => `data:${b.type || 'application/octet-stream'};base64,${(0, exports.base64)(b._bytes)}`); }
    abort() { if (this.readyState !== 1)
        return; this._turn++; this.readyState = 2; this.dispatchEvent(new dom_1.Event('abort')); }
}
exports.FileReader = FileReader;
},
"runtime/src/web/base.js": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.DOMException = exports.TextDecoder = exports.TextEncoder = exports.native = void 0;
exports.scalar = scalar;
exports.view = view;
exports.native = {
    encode(s) {
        const out = new Uint8Array(s.length * 3);
        let n = 0;
        for (let i = 0; i < s.length; i++) {
            let c = s.charCodeAt(i);
            if (c < 0x80) {
                out[n++] = c;
                continue;
            }
            if (c >= 0xd800 && c < 0xdc00)
                c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
            if (c < 0x800)
                out[n++] = 0xc0 | c >> 6;
            else {
                if (c < 0x10000)
                    out[n++] = 0xe0 | c >> 12;
                else {
                    out[n++] = 0xf0 | c >> 18;
                    out[n++] = 0x80 | c >> 12 & 63;
                }
                out[n++] = 0x80 | c >> 6 & 63;
            }
            out[n++] = 0x80 | c & 63;
        }
        return out.slice(0, n);
    },
    decode(b) {
        let s = '';
        for (let i = 0; i < b.length;) {
            const c = b[i++];
            if (c < 0x80) {
                s += String.fromCharCode(c);
                continue;
            }
            const more = c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : 0;
            let v = more === 1 ? c & 31 : more === 2 ? c & 15 : c & 7, k = 0;
            for (; k < more && (b[i] & 0xc0) === 0x80; k++) {
                if (k === 0 && ((c === 0xe0 && b[i] < 0xa0) || (c === 0xed && b[i] > 0x9f) || (c === 0xf0 && b[i] < 0x90) || (c === 0xf4 && b[i] > 0x8f)))
                    break;
                v = v << 6 | b[i++] & 63;
            }
            s += more && k === more ? String.fromCodePoint(v) : '\ufffd';
        }
        return s;
    },
};
function scalar(value) {
    const s = String(value);
    if (s.toWellFormed)
        return s.toWellFormed();
    return s.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, pair => pair.length === 2 ? pair : '\ufffd');
}
function view(value) {
    if (value instanceof ArrayBuffer)
        return new Uint8Array(value);
    if (ArrayBuffer.isView(value))
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    throw new TypeError('Expected an ArrayBuffer or typed array.');
}
class TextEncoder {
    get encoding() { return 'utf-8'; }
    encode(value = '') { return exports.native.encode(scalar(value)); }
    encodeInto(value, dest) {
        if (!(dest instanceof Uint8Array))
            throw new TypeError('Expected Uint8Array destination.');
        const text = scalar(value);
        const encoded = exports.native.encode(text);
        let written = Math.min(dest.length, encoded.length);
        while (written < encoded.length && (encoded[written] & 0xc0) === 0x80)
            written--;
        dest.set(encoded.subarray(0, written));
        return { read: written === encoded.length ? text.length : exports.native.decode(encoded.subarray(0, written)).length, written };
    }
}
exports.TextEncoder = TextEncoder;
class TextDecoder {
    #carry = null;
    #started = false;
    constructor(label = 'utf-8', options = {}) {
        if (!/^(utf-?8|unicode-1-1-utf-8)$/i.test(String(label).trim()))
            throw new RangeError('Only UTF-8 text is supported.');
        this.fatal = !!options.fatal;
        this.ignoreBOM = !!options.ignoreBOM;
    }
    get encoding() { return 'utf-8'; }
    decode(value = new Uint8Array(), options = {}) {
        let data = view(value);
        if (this.#carry) {
            const joined = new Uint8Array(this.#carry.length + data.length);
            joined.set(this.#carry);
            joined.set(data, this.#carry.length);
            this.#carry = null;
            data = joined;
        }
        if (options.stream && data.length) {
            let i = data.length - 1;
            while (i > 0 && (data[i] & 0xc0) === 0x80 && data.length - i < 4)
                i--;
            const b = data[i];
            const width = b < 0xc2 || b > 0xf4 ? 1 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
            if (i + width > data.length) {
                this.#carry = data.slice(i);
                data = data.subarray(0, i);
            }
        }
        const text = exports.native.decode(data);
        if (this.fatal) {
            const encoded = exports.native.encode(text);
            if (encoded.length !== data.length || !encoded.every((b, i) => b === data[i])) {
                this.#started = false;
                this.#carry = null;
                throw new TypeError('Invalid UTF-8 sequence.');
            }
        }
        const strip = !this.#started && !this.ignoreBOM && text.charCodeAt(0) === 0xfeff;
        this.#started = !!options.stream && (this.#started || text.length > 0);
        return strip ? text.slice(1) : text;
    }
}
exports.TextDecoder = TextDecoder;
class DOMException extends Error {
    constructor(message = '', name = 'Error') { super(message); this.name = String(name); }
}
exports.DOMException = DOMException;
},
"runtime/src/web/streams.js": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReadableStream = void 0;
class ReadableStream {
    #source;
    #limit;
    #queue = [];
    #reads = [];
    #state = 'readable';
    #error;
    #closing = false;
    #reader;
    #started = false;
    #pulling = false;
    #again = false;
    #disturbed = false;
    #controller;
    constructor(source = {}, strategy = {}) {
        if (source.type !== undefined || strategy.size !== undefined)
            throw new TypeError('Standalone supports default readable streams with a chunk-count high water mark.');
        this.#limit = strategy.highWaterMark === undefined ? 1 : Number(strategy.highWaterMark);
        if (!Number.isFinite(this.#limit) || this.#limit < 0)
            throw new RangeError('Invalid high water mark.');
        this.#source = source;
        const stream = this;
        this.#controller = {
            get desiredSize() {
                if (stream.#state === 'errored')
                    return null;
                return stream.#state === 'closed' ? 0 : stream.#limit - stream.#queue.length;
            },
            enqueue: chunk => {
                this.#assertOpen();
                if (this.#reads.length)
                    this.#reads.shift().resolve({ done: false, value: chunk });
                else
                    this.#queue.push(chunk);
                this.#pull();
            },
            close: () => {
                this.#assertOpen();
                this.#closing = true;
                if (!this.#queue.length)
                    this.#finish();
            },
            error: error => this.#finish('errored', error)
        };
        Promise.resolve(source.start?.(this.#controller)).then(() => {
            this.#started = true;
            this.#pull();
        }, this.#controller.error);
    }
    #assertOpen() {
        if (this.#state !== 'readable' || this.#closing)
            throw new TypeError('Stream is closed.');
    }
    #finish(state = 'closed', error) {
        if (this.#state !== 'readable')
            return;
        this.#state = state;
        this.#error = error;
        this.#queue.length = 0;
        for (const pending of this.#reads) {
            if (state === 'errored')
                pending.reject(error);
            else
                pending.resolve({ done: true, value: undefined });
        }
        this.#reads.length = 0;
        this.#reader?.settle(state, error);
    }
    #pull() {
        if (!this.#started || this.#state !== 'readable' || this.#closing || !this.#source.pull)
            return;
        if (!this.#reads.length && this.#queue.length >= this.#limit)
            return;
        if (this.#pulling) {
            this.#again = true;
            return;
        }
        this.#pulling = true;
        try {
            Promise.resolve(this.#source.pull(this.#controller)).then(() => {
                this.#pulling = false;
                if (this.#again) {
                    this.#again = false;
                    this.#pull();
                }
            }, this.#controller.error);
        }
        catch (error) {
            this.#controller.error(error);
        }
    }
    #read() {
        this.#disturbed = true;
        if (this.#state === 'errored')
            return Promise.reject(this.#error);
        if (this.#state === 'closed')
            return Promise.resolve({ done: true, value: undefined });
        if (this.#queue.length) {
            const value = this.#queue.shift();
            if (this.#closing && !this.#queue.length)
                this.#finish();
            else
                this.#pull();
            return Promise.resolve({ done: false, value });
        }
        return new Promise((resolve, reject) => {
            this.#reads.push({ resolve, reject });
            this.#pull();
        });
    }
    async #cancel(reason) {
        this.#disturbed = true;
        if (this.#state === 'errored')
            throw this.#error;
        if (this.#state === 'closed')
            return;
        this.#finish();
        await this.#source.cancel?.(reason);
    }
    get locked() { return !!this.#reader; }
    get disturbed() { return this.#disturbed; }
    cancel(reason) {
        if (this.locked)
            return Promise.reject(new TypeError('Stream already has a reader.'));
        return this.#cancel(reason);
    }
    getReader(options = {}) {
        if (this.locked || options.mode !== undefined)
            throw new TypeError('Expected an unlocked default stream.');
        let settle;
        const closed = new Promise((resolve, reject) => {
            settle = (state, error) => state === 'errored' ? reject(error) : resolve();
        });
        closed.catch(() => { });
        if (this.#state !== 'readable')
            settle(this.#state, this.#error);
        const handle = { settle };
        this.#reader = handle;
        const released = () => Promise.reject(new TypeError('Reader released.'));
        return {
            closed,
            read: () => this.#reader !== handle ? released() : this.#read(),
            cancel: reason => this.#reader !== handle ? released() : this.#cancel(reason),
            releaseLock: () => {
                if (this.#reader !== handle)
                    return;
                const error = new TypeError('Reader released.');
                this.#reader = undefined;
                for (const item of this.#reads)
                    item.reject(error);
                this.#reads.length = 0;
                settle('errored', error);
            }
        };
    }
    async *[Symbol.asyncIterator]() {
        const reader = this.getReader();
        try {
            while (true) {
                const result = await reader.read();
                if (result.done)
                    return;
                yield result.value;
            }
        }
        finally {
            if (this.#state === 'readable')
                await reader.cancel();
            reader.releaseLock();
        }
    }
}
exports.ReadableStream = ReadableStream;
},
"runtime/src/ports.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ports = ports;
exports.poster = poster;
const events = __importStar(require("dom/src/index.ts"));
const clone_ts_1 = require("runtime/src/clone.ts");
const base_js_1 = require("runtime/src/web/base.js");
const url_js_1 = require("runtime/src/web/url.js");
const refuse = () => { throw new base_js_1.DOMException('A value could not be transferred.', 'DataCloneError'); };
const post = (rt, m) => rt.post(0, m);
function ports(rt) {
    const { soon } = rt.timers, remotes = new WeakMap(), byName = new Map();
    const bind = (port, r) => { remotes.set(port, r); byName.set(r.name, port); return port; };
    const report = (r) => { if (r.done) {
        post(rt, { k: 'port', t: 'done', p: r.name, n: r.done });
        r.done = 0;
    } };
    const later = (r) => {
        if (r.waking)
            return;
        r.waking = true;
        soon(() => {
            r.waking = false;
            report(r);
            const port = byName.get(r.name);
            if (port && r.ended && r.told && !port._queue.length) {
                unbind(port, r);
                post(rt, { k: 'port', t: 'close', p: r.name });
            }
        });
    };
    const unbind = (port, r) => { byName.delete(r.name); remotes.delete(port); };
    const forget = (port) => { for (const m of port._queue)
        for (const p of m.ports) {
            const r = remotes.get(p);
            if (r) {
                unbind(p, r);
                p._end();
            }
        } };
    class MessagePort extends events.EventTarget {
        _other = null;
        _queue = [];
        _started = false;
        _dead = false;
        _on = null;
        _run = () => {
            const m = this._started ? this._queue.shift() : undefined;
            if (!m)
                return;
            const r = remotes.get(this);
            if (r) {
                r.done++;
                later(r);
            }
            if (m.drop) {
                for (const p of m.ports)
                    p.close();
                return;
            }
            if (this._on && !this._ls?.message)
                this._on({ ...m, target: this, type: 'message' });
            else
                events.dispatch(this, new events.MessageEvent('message', { ...m, isTrusted: true }));
        };
        _closed() { soon(() => { if (!this._dead)
            events.dispatch(this, new events.Event('close', { isTrusted: true })); }); }
        get onmessage() { return this._on; }
        set onmessage(fn) { this._on = typeof fn === 'function' ? fn : null; this.start(); }
        postMessage(data, options) {
            const list = Array.isArray(options) ? options : options?.transfer, to = this._other, r = remotes.get(this);
            if (r) {
                if (list?.includes(this))
                    refuse();
                post(rt, { k: 'port', t: 'post', p: r.name, ...pass(rt, data, list) });
                return;
            }
            const m = list?.length || typeof data === 'object' && data !== null || typeof data === 'function' || typeof data === 'symbol' ? (0, clone_ts_1.move)(data, list, this) : { data, ports: [] };
            if (to && !list?.includes(to)) {
                to._queue.push(m);
                soon(to._run);
            }
            else
                for (const p of m.ports)
                    p.close();
        }
        start() {
            if (this._started || this._dead)
                return;
            this._started = true;
            for (const _ of this._queue)
                soon(this._run);
            const r = remotes.get(this);
            if (r && !r.started) {
                r.started = true;
                post(rt, { k: 'port', t: 'start', p: r.name });
            }
        }
        close() {
            if (this._dead)
                return;
            const r = remotes.get(this);
            if (r) {
                report(r);
                forget(this);
                unbind(this, r);
                post(rt, { k: 'port', t: 'close', p: r.name });
            }
            if (this._other) {
                this._other._other = null;
                this._other._closed();
            }
            this._end();
        }
        _end() { remotes.delete(this); this._queue = []; this._other = null; this._dead = true; }
        _next() { return new MessagePort(); }
        _give(to) {
            const r = remotes.get(this);
            if (r)
                bind(to, r);
            to._queue = this._queue;
            to._other = this._other;
            if (to._other)
                to._other._other = to;
            this._end();
        }
    }
    class MessageChannel {
        port1 = new MessagePort();
        port2 = new MessagePort();
        constructor() { this.port1._other = this.port2; this.port2._other = this.port1; }
    }
    function leave(port) {
        const r = remotes.get(port);
        if (r) {
            report(r);
            forget(port);
            unbind(port, r);
            port._end();
            return r.name;
        }
        const a = rt.bridge.random(16), b = rt.bridge.random(16), { _other: stays, _queue: waiting } = port;
        post(rt, { k: 'port', t: 'new', a, b });
        port._end();
        for (const m of waiting)
            post(rt, { k: 'port', t: 'post', p: a, ...pass(rt, m.data, m.ports) });
        if (!stays)
            post(rt, { k: 'port', t: 'close', p: a });
        else {
            const own = stays._queue;
            stays._queue = [];
            stays._other = null;
            bind(stays, { name: a, started: stays._started, done: 0 });
            if (stays._started)
                post(rt, { k: 'port', t: 'start', p: a });
            for (const m of own)
                post(rt, { k: 'port', t: 'post', p: b, ...pass(rt, m.data, m.ports) });
        }
        return b;
    }
    if (rt.ctx > 0) {
        const take = (names) => names.map(name => bind(new MessagePort(), { name, started: false, done: 0 }));
        rt.ports = {
            send(list) {
                for (const p of list)
                    if (!(p instanceof MessagePort) || p._dead)
                        refuse();
                if (new Set(list).size !== list.length)
                    refuse();
                return list.map(leave);
            },
            take,
        };
        rt.port = m => {
            if (m.t === 'window') {
                rt.window?.(m);
                return;
            }
            const port = byName.get(m.p), r = port && remotes.get(port);
            if (!port || !r)
                return;
            if (m.t === 'close')
                soon(() => { const port = byName.get(r.name); if (port) {
                    r.told = true;
                    later(r);
                    events.dispatch(port, new events.Event('close', { isTrusted: true }));
                } });
            else if (m.t === 'end') {
                r.ended = true;
                later(r);
            }
            else if (m.t === 'post') {
                const ports = take(m.ports);
                let got;
                try {
                    got = { data: rt.unpack(m.v, ports), ports };
                }
                catch {
                    got = { data: null, ports, drop: true };
                }
                port._queue.push(got);
                soon(port._run);
            }
        };
    }
    return { MessagePort, MessageChannel };
}
function pass(rt, data, list = []) {
    const buffers = list.filter(t => t instanceof ArrayBuffer), ports = list.filter(t => !(t instanceof ArrayBuffer));
    if (new Set(list).size !== list.length || buffers.some(b => b.detached) || ports.some((p) => typeof p?._give !== 'function' || p._dead))
        refuse();
    const v = rt.pack(data, ports), names = rt.ports.send(ports);
    for (const b of buffers)
        b.transfer(0);
    return { v, ports: names };
}
function poster(win, rt, own) {
    const deliver = (m) => rt.timers.soon(() => { events.dispatch(win, new events.MessageEvent('message', { ...m, origin: own, source: win, isTrusted: true })); });
    rt.posted = data => deliver({ data, ports: [] });
    const asked = [];
    rt.window = (m) => {
        const ports = m.own ? new Array(asked.shift() ?? 0).fill(null) : rt.ports.take(m.ports);
        if (m.refused)
            return;
        try {
            deliver({ data: rt.unpack(m.v, ports), ports: m.own ? [] : ports });
        }
        catch {
            for (const p of ports)
                p?.close();
        }
    };
    return (data, to = '/', list) => {
        if (typeof to === 'object' && to) {
            list = to.transfer;
            to = to.targetOrigin ?? '/';
        }
        to = String(to);
        const any = to === '*' || to === '/';
        if (!any)
            try {
                to = new url_js_1.URL(to).origin;
            }
            catch {
                throw new base_js_1.DOMException(`Invalid target origin '${to}' in a call to 'postMessage'.`, 'SyntaxError');
            }
        const right = any || to === own;
        if ((asked.length || list?.some(t => !(t instanceof ArrayBuffer))) && rt.other?.there()) {
            const { v, ports } = pass(rt, data, list);
            if (right) {
                asked.push(ports.length);
                post(rt, { k: 'port', t: 'window', v, ports });
            }
            else
                for (const p of ports)
                    post(rt, { k: 'port', t: 'close', p });
            return;
        }
        const m = (0, clone_ts_1.move)(data, list);
        if (!right)
            return;
        rt.other?.post(m.data);
        deliver(m);
    };
}
},
"runtime/src/web/url.js": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.URL = exports.URLSearchParams = void 0;
const base_js_1 = require("runtime/src/web/base.js");
function decodeForm(input) {
    const value = input.replace(/\+/g, ' ');
    if (!value.includes('%'))
        return value;
    try {
        return decodeURIComponent(value);
    }
    catch {
        const source = base_js_1.native.encode(value);
        let n = 0;
        for (let i = 0; i < source.length; i++) {
            if (source[i] === 37 && i + 2 < source.length) {
                const pair = String.fromCharCode(source[i + 1], source[i + 2]);
                if (/^[\da-f]{2}$/i.test(pair)) {
                    source[n++] = parseInt(pair, 16);
                    i += 2;
                    continue;
                }
            }
            source[n++] = source[i];
        }
        return base_js_1.native.decode(source.subarray(0, n));
    }
}
const percent = c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase();
const encodeForm = value => encodeURIComponent(value).replace(/[!'()~]/g, percent).replace(/%20/g, '+');
class URLSearchParams {
    #pairs = [];
    #update;
    constructor(init = '', update) {
        this.#update = update;
        if (init == null)
            return;
        if (typeof init !== 'object')
            this._parse((0, base_js_1.scalar)(init).replace(/^\?/, ''));
        else if (init[Symbol.iterator]) {
            for (const input of init) {
                const pair = Array.from(input);
                if (pair.length !== 2)
                    throw new TypeError('Expected [key, value] pairs.');
                this.#pairs.push([(0, base_js_1.scalar)(pair[0]), (0, base_js_1.scalar)(pair[1])]);
            }
        }
        else {
            for (const [k, v] of Object.entries(init))
                this.#pairs.push([(0, base_js_1.scalar)(k), (0, base_js_1.scalar)(v)]);
        }
    }
    _parse(query) {
        this.#pairs.length = 0;
        for (const field of query.split('&')) {
            if (!field)
                continue;
            const at = field.indexOf('=');
            this.#pairs.push([decodeForm(at < 0 ? field : field.slice(0, at)), at < 0 ? '' : decodeForm(field.slice(at + 1))]);
        }
    }
    get size() { return this.#pairs.length; }
    append(key, value) {
        this.#pairs.push([(0, base_js_1.scalar)(key), (0, base_js_1.scalar)(value)]);
        this.#update?.(this.toString());
    }
    set(key, value) {
        key = (0, base_js_1.scalar)(key);
        value = (0, base_js_1.scalar)(value);
        let seen = false;
        this.#pairs = this.#pairs.filter(pair => {
            if (pair[0] !== key)
                return true;
            if (seen)
                return false;
            seen = true;
            pair[1] = value;
            return true;
        });
        if (!seen)
            this.#pairs.push([key, value]);
        this.#update?.(this.toString());
    }
    delete(key, value) {
        key = (0, base_js_1.scalar)(key);
        if (value !== undefined)
            value = (0, base_js_1.scalar)(value);
        this.#pairs = this.#pairs.filter(([k, v]) => k !== key || (value !== undefined && value !== v));
        this.#update?.(this.toString());
    }
    get(key) {
        key = (0, base_js_1.scalar)(key);
        return this.#pairs.find(([k]) => key === k)?.[1] ?? null;
    }
    getAll(key) {
        key = (0, base_js_1.scalar)(key);
        return this.#pairs.filter(([k]) => key === k).map(pair => pair[1]);
    }
    has(key, value) { return value === undefined ? this.get(key) !== null : this.getAll(key).includes((0, base_js_1.scalar)(value)); }
    sort() {
        this.#pairs.sort(([a], [b]) => a === b ? 0 : a < b ? -1 : 1);
        this.#update?.(this.toString());
    }
    *entries() { for (let i = 0; i < this.size; i++)
        yield [...this.#pairs[i]]; }
    *keys() { for (const [key] of this)
        yield key; }
    *values() { for (const [, value] of this)
        yield value; }
    [Symbol.iterator]() { return this.entries(); }
    forEach(fn, receiver) { for (const [k, v] of this)
        fn.call(receiver, v, k, this); }
    toString() { return this.#pairs.map(([k, v]) => encodeForm(k) + '=' + encodeForm(v)).join('&'); }
}
exports.URLSearchParams = URLSearchParams;
function invalid() { throw new TypeError('Expected an HTTP(S) URL with a valid ASCII host.'); }
function normalizeIPv6(literal) {
    const parts = literal.slice(1, -1).split('::');
    const groups = s => s ? s.split(':') : [];
    const a = groups(parts[0]);
    const b = groups(parts[1]);
    const omitted = 8 - a.length - b.length;
    if (parts.length > 2 || (parts.length === 1 ? omitted !== 0 : omitted < 1))
        invalid();
    const hex = [...a, ...Array(omitted).fill('0'), ...b].map(part => {
        if (!/^[a-f0-9]{1,4}$/i.test(part))
            invalid();
        return parseInt(part, 16).toString(16);
    });
    let longest = 1, start = -1, l = 0;
    for (let i = 0; i < hex.length; i++) {
        l = hex[i] === '0' ? l + 1 : 0;
        if (l > longest) {
            start = i - l + 1;
            longest = l;
        }
    }
    const address = start < 0 ? hex.join(':') :
        hex.slice(0, start).join(':') + '::' + hex.slice(start + longest).join(':');
    return '[' + address + ']';
}
function authority(protocol, input) {
    const match = /^(\[[0-9a-f:]+\]|[a-z0-9._-]+)(?::(\d*))?$/i.exec(input);
    if (!match)
        invalid();
    let host = match[1].toLowerCase();
    if (host.startsWith('['))
        host = normalizeIPv6(host);
    else if (/(?:^|\.)(?:\d+|0x[0-9a-f]*)\.?$/.test(host)) {
        host = host.replace(/\.$/, '');
        const octets = host.split('.');
        if (octets.length !== 4 || octets.some(x => !/^(0|[1-9]\d{0,2})$/.test(x) || +x > 255))
            invalid();
    }
    const port = match[2] ? +match[2] : undefined;
    if (port > 65535)
        invalid();
    return [host, port === undefined || port === (protocol === 'https:' ? 443 : 80) ? '' : String(port)];
}
function escape(value, pattern) {
    return value.replace(pattern, c => c.charCodeAt(0) < 128 ? percent(c) : encodeURIComponent(c));
}
const pathEscape = /[\u0000- "#<>?`{}\u007f-\u{10ffff}]/gu;
const queryEscape = /[\u0000- "#'<>\u007f-\u{10ffff}]/gu;
const hashEscape = /[\u0000- "<>`\u007f-\u{10ffff}]/gu;
function normalizePath(path) {
    if (!path)
        return '/';
    const value = escape(path.replace(/\\/g, '/'), pathEscape);
    if (!value.includes('.') && !/%2e/i.test(value))
        return value.startsWith('/') ? value : '/' + value;
    const segments = value.replace(/^\//, '').split('/');
    const result = [];
    for (let i = 0; i < segments.length; i++) {
        const item = segments[i];
        const dot = item.replace(/%2e/ig, '.');
        if (dot === '.' || dot === '..') {
            if (dot === '..')
                result.pop();
            if (i === segments.length - 1)
                result.push('');
        }
        else
            result.push(item);
    }
    return '/' + result.join('/');
}
class URL {
    #protocol;
    #hostname;
    #port;
    #pathname;
    #query;
    #fragment;
    #params;
    #opaque = false;
    constructor(input, base) {
        const text = (0, base_js_1.scalar)(input);
        let start = 0, end = text.length;
        while (start < end && text.charCodeAt(start) <= 32)
            start++;
        while (end > start && text.charCodeAt(end - 1) <= 32)
            end--;
        const value = text.slice(start, end).replace(/[\r\n\t]/g, '');
        const baseURL = base === undefined ? null : base instanceof URL ? base : new URL(base);
        const match = /^(?:([a-z][a-z0-9+.-]*:))?(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/is.exec(value);
        if (!match)
            invalid();
        const [, scheme, host, path, search, hash] = match;
        this.#protocol = scheme?.toLowerCase() ?? baseURL?.protocol;
        if (!['http:', 'https:'].includes(this.#protocol)) {
            if (!scheme)
                invalid();
            this.#opaque = true;
            this.#hostname = host ?? '';
            this.#port = '';
            this.#pathname = path;
            this.search = search ?? '';
            this.hash = hash ?? '';
            return;
        }
        if (scheme && host === undefined)
            invalid();
        if (host !== undefined) {
            ;
            [this.#hostname, this.#port] = authority(this.#protocol, host);
            this.#pathname = normalizePath(path);
        }
        else {
            if (!baseURL)
                invalid();
            this.#hostname = baseURL.hostname;
            this.#port = baseURL.port;
            const directory = baseURL.pathname.slice(0, baseURL.pathname.lastIndexOf('/') + 1);
            this.#pathname = path ? normalizePath(path.startsWith('/') ? path : directory + path) : baseURL.pathname;
        }
        if (host === undefined && !path && search === undefined)
            this.#query = baseURL.#query;
        else
            this.search = search ?? '';
        this.hash = hash ?? '';
    }
    get protocol() { return this.#protocol; }
    get hostname() { return this.#hostname; }
    get port() { return this.#port; }
    get host() { return this.hostname + (this.port ? ':' + this.port : ''); }
    get origin() { return this.#opaque ? 'null' : this.protocol + '//' + this.host; }
    get username() { return ''; }
    get password() { return ''; }
    get href() { return (this.#opaque ? this.protocol + (this.host ? '//' + this.host : '') : this.origin) + this.pathname + this.#query + this.#fragment; }
    get pathname() { return this.#pathname; }
    set pathname(path) { if (!this.#opaque)
        this.#pathname = normalizePath((0, base_js_1.scalar)(path)); }
    get hash() { return this.#fragment === '#' ? '' : this.#fragment; }
    set hash(value) {
        value = (0, base_js_1.scalar)(value);
        this.#fragment = value ? '#' + escape(value.replace(/^#/, ''), hashEscape) : '';
    }
    get search() { return this.#query === '?' ? '' : this.#query; }
    set search(value) {
        value = (0, base_js_1.scalar)(value);
        this.#query = value ? '?' + escape(value.replace(/^\?/, ''), queryEscape) : '';
        this.#params?._parse(this.#query.slice(1));
    }
    get searchParams() {
        if (!this.#params) {
            this.#params = new URLSearchParams(this.#query, text => { this.#query = text ? '?' + text : ''; });
        }
        return this.#params;
    }
    static canParse(input, base) { try {
        new URL(input, base);
        return true;
    }
    catch {
        return false;
    } }
    static parse(input, base) { try {
        return new URL(input, base);
    }
    catch {
        return null;
    } }
    toString() { return this.href; }
    toJSON() { return this.href; }
}
exports.URL = URL;
},
"runtime/src/globals.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ORIGIN = void 0;
exports.format = format;
exports.globals = globals;
const events = __importStar(require("dom/src/index.ts"));
const dom_1 = require("dom/src/index.ts");
const abort_ts_1 = require("runtime/src/abort.ts");
const base_js_1 = require("runtime/src/web/base.js");
const http_js_1 = require("runtime/src/web/http.js");
const streams_js_1 = require("runtime/src/web/streams.js");
const url_js_1 = require("runtime/src/web/url.js");
const clone_ts_1 = require("runtime/src/clone.ts");
const isolate_ts_1 = require("runtime/src/isolate.ts");
const ports_ts_1 = require("runtime/src/ports.ts");
const blob_ts_1 = require("runtime/src/blob.ts");
const crypto_ts_1 = require("runtime/src/crypto.ts");
const net_ts_1 = require("runtime/src/net.ts");
exports.ORIGIN = 'https://dominion.invalid';
function format(args) {
    const first = args[0];
    let rest = args;
    let text = '';
    if (typeof first === 'string' && first.includes('%') && args.length > 1) {
        let i = 1;
        text = first.replace(/%([sdifoOc%])/g, (all, k) => k === '%' ? '%' : i >= args.length ? all : k === 'c' ? (i++, '') : show(args[i++], 0));
        rest = args.slice(i);
        if (!rest.length)
            return text;
        text += ' ';
    }
    return text + rest.map(a => show(a, 0)).join(' ');
}
function show(v, depth, seen = []) {
    if (typeof v === 'string')
        return depth ? JSON.stringify(v) : v;
    if (typeof v === 'function')
        return `[Function ${v.name || 'anonymous'}]`;
    if (typeof v === 'bigint')
        return v + 'n';
    if (typeof v !== 'object' || v === null)
        return String(v);
    if (v instanceof Error || typeof v.stack === 'string') {
        const head = `${v.name}: ${v.message}`, stack = String(v.stack ?? '');
        return (stack.startsWith(head) ? stack : head + (stack ? '\n' + stack : '')) + (v.cause !== undefined ? '\ncaused by ' + show(v.cause, depth, seen) : '');
    }
    if (seen.includes(v))
        return '[Circular]';
    if (typeof v.nodeType === 'number')
        return `<${v.localName ?? v.nodeName}>`;
    if (depth > 3)
        return Array.isArray(v) ? '[…]' : '{…}';
    const next = [...seen, v], kid = (x) => show(x, depth + 1, next);
    try {
        if (Array.isArray(v))
            return `[${v.slice(0, 100).map(kid).join(', ')}${v.length > 100 ? ', …' : ''}]`;
        if (v instanceof Map)
            return `Map {${[...v].map(([a, b]) => kid(a) + ' => ' + kid(b)).join(', ')}}`;
        if (v instanceof Set)
            return `Set {${[...v].map(kid).join(', ')}}`;
        if (v instanceof Date)
            return v.toISOString();
        if (v instanceof RegExp)
            return String(v);
        const name = v.constructor?.name;
        return (name && name !== 'Object' ? name + ' ' : '') + `{${Object.keys(v).slice(0, 50).map(k => k + ': ' + kid(v[k])).join(', ')}}`;
    }
    catch {
        return '[object]';
    }
}
function globals(rt) {
    const { setTimeout, setInterval, clear, soon } = rt.timers;
    const log = (level) => (...args) => rt.send({ k: 'log', level, text: format(args) });
    const now = rt.bridge.now ? () => rt.bridge.now() : (at => () => Date.now() - at)(Date.now()), counts = new Map(), marks = new Map();
    const info = log('info'), error = log('error');
    const console = {
        log: info, info, debug: log('debug'), warn: log('warn'), error, dir: info, table: info, group: info, groupCollapsed: info, groupEnd() { },
        trace: (...a) => info(...a, new Error().stack),
        assert: (ok, ...a) => { if (!ok)
            error('Assertion failed', ...a); },
        count: (l = 'default') => { counts.set(l, (counts.get(l) ?? 0) + 1); info(`${l}: ${counts.get(l)}`); },
        time: (l = 'default') => { marks.set(l, now()); },
        timeEnd: (l = 'default') => info(`${l}: ${(now() - (marks.get(l) ?? now())).toFixed(1)}ms`),
        clear() { },
    };
    Object.assign(rt, (0, isolate_ts_1.codec)(rt));
    const { Event, EventTarget, CustomEvent, MessageEvent, ErrorEvent, CloseEvent, ProgressEvent } = events;
    const { read, ...net } = (0, net_ts_1.network)(rt.bridge, exports.ORIGIN, () => rt.base?.());
    rt.read = read;
    (0, net_ts_1.objectURLs)(url_js_1.URL, exports.ORIGIN);
    return {
        console, setTimeout, setInterval, clearTimeout: clear, clearInterval: clear,
        queueMicrotask: (fn) => { Promise.resolve().then(fn).catch(events.reportError); },
        performance: { now, timeOrigin: Date.now() - now(), mark() { }, measure() { }, clearMarks() { }, clearMeasures() { }, getEntriesByName: () => [], getEntriesByType: () => [] },
        ...(0, ports_ts_1.ports)(rt), MessageEvent, Event, EventTarget, CustomEvent, ErrorEvent, CloseEvent, ProgressEvent,
        URL: url_js_1.URL, URLSearchParams: url_js_1.URLSearchParams, TextEncoder: base_js_1.TextEncoder, TextDecoder: base_js_1.TextDecoder, AbortController: abort_ts_1.AbortController, AbortSignal: abort_ts_1.AbortSignal, DOMException: base_js_1.DOMException,
        Headers: http_js_1.Headers, Request: http_js_1.Request, Response: http_js_1.Response, ReadableStream: streams_js_1.ReadableStream, FormData: dom_1.FormData,
        structuredClone: (v, o) => (0, clone_ts_1.move)(v, o?.transfer).data, atob, btoa, reportError: events.reportError,
        crypto: (0, crypto_ts_1.crypto)(rt.bridge), Blob: blob_ts_1.Blob, File: blob_ts_1.File, FileReader: blob_ts_1.FileReader, ...net,
        global: globalThis,
    };
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function btoa(input) {
    const s = String(input);
    let out = '';
    for (let i = 0; i < s.length; i += 3) {
        const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2);
        if (a > 255 || b > 255 || c > 255)
            throw new base_js_1.DOMException('The string contains characters outside of Latin1.', 'InvalidCharacterError');
        out += B64[a >> 2] + B64[(a & 3) << 4 | b >> 4] + (i + 1 < s.length ? B64[(b & 15) << 2 | c >> 6] : '=') + (i + 2 < s.length ? B64[c & 63] : '=');
    }
    return out;
}
function atob(input) {
    let s = String(input).replace(/[\t\n\f\r ]/g, '');
    if (s.length % 4 === 0)
        s = s.replace(/==?$/, '');
    if (s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s))
        throw new base_js_1.DOMException('The string is not correctly encoded.', 'InvalidCharacterError');
    let out = '', bits = 0, n = 0;
    for (const c of s) {
        bits = bits << 6 | B64.indexOf(c);
        n += 6;
        if (n >= 8) {
            n -= 8;
            out += String.fromCharCode(bits >> n & 255);
        }
    }
    return out;
}
},
"runtime/src/abort.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.AbortController = exports.AbortSignal = void 0;
const dom_1 = require("dom/src/index.ts");
const base_js_1 = require("runtime/src/web/base.js");
const reasonOf = (r) => r === undefined ? new base_js_1.DOMException('signal is aborted without reason', 'AbortError') : r;
class AbortSignal extends dom_1.EventTarget {
    aborted = false;
    reason = undefined;
    onabort = null;
    throwIfAborted() { if (this.aborted)
        throw this.reason; }
    _abort(reason) {
        if (this.aborted)
            return;
        this.aborted = true;
        this.reason = reason;
        this.dispatchEvent(new dom_1.Event('abort', { isTrusted: true }));
    }
    static abort(reason) { const s = new AbortSignal(); s._abort(reasonOf(reason)); return s; }
    static timeout(ms) { const s = new AbortSignal(); setTimeout(() => s._abort(new base_js_1.DOMException('The operation timed out.', 'TimeoutError')), ms); return s; }
    static any(signals) {
        const s = new AbortSignal(), done = signals.find(x => x.aborted);
        if (done)
            s._abort(done.reason);
        else
            for (const x of signals)
                x.addEventListener('abort', () => s._abort(x.reason), { once: true });
        return s;
    }
}
exports.AbortSignal = AbortSignal;
class AbortController {
    signal = new AbortSignal();
    abort(reason) { this.signal._abort(reasonOf(reason)); }
}
exports.AbortController = AbortController;
},
"runtime/src/web/http.js": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.Response = exports.Request = exports.Headers = exports.transportHeaders = void 0;
exports.responsePayload = responsePayload;
const base_js_1 = require("runtime/src/web/base.js");
const abort_ts_1 = require("runtime/src/abort.ts");
const streams_js_1 = require("runtime/src/web/streams.js");
const url_js_1 = require("runtime/src/web/url.js");
const blob_ts_1 = require("runtime/src/blob.ts");
const dom_1 = require("dom/src/index.ts");
function nameOf(input) {
    const name = String(input);
    if (!/^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/.test(name))
        throw new TypeError('Invalid HTTP header name.');
    return name.toLowerCase();
}
function valueOf(input) {
    const value = String(input);
    if (/[^\t\x20-\x7e\x80-\xff]/.test(value))
        throw new TypeError('Invalid HTTP header value.');
    let start = 0, end = value.length;
    while (start < end && (value[start] === ' ' || value[start] === '\t'))
        start++;
    while (end > start && (value[end - 1] === ' ' || value[end - 1] === '\t'))
        end--;
    return value.slice(start, end);
}
exports.transportHeaders = Symbol('transportHeaders');
class Headers {
    static empty(headers) { return headers.#values.size === 0; }
    #values = new Map();
    constructor(input = []) {
        if (input instanceof Headers) {
            for (const [name, values] of input.#values)
                this.#values.set(name, [...values]);
            return;
        }
        if (input == null)
            throw new TypeError('Expected headers.');
        for (const pair of input[Symbol.iterator] ? input : Object.entries(input)) {
            if (pair.length !== 2 || typeof pair === 'string')
                throw new TypeError('Expected [name, value] header pairs.');
            this.append(pair[0], pair[1]);
        }
    }
    get(name) {
        const values = this.#values.get(nameOf(name));
        return !values ? null : values.length === 1 ? values[0] : values.join(', ');
    }
    getSetCookie() { return [...(this.#values.get('set-cookie') ?? [])]; }
    has(name) { return this.#values.has(nameOf(name)); }
    append(name, value) {
        name = nameOf(name);
        const current = this.#values.get(name);
        if (current)
            current.push(valueOf(value));
        else
            this.#values.set(name, [valueOf(value)]);
    }
    set(name, value) { this.#values.set(nameOf(name), [valueOf(value)]); }
    delete(name) { this.#values.delete(nameOf(name)); }
    *entries() {
        for (const name of [...this.#values.keys()].sort()) {
            const values = this.#values.get(name);
            if (!values)
                continue;
            if (name === 'set-cookie') {
                for (const value of values)
                    yield [name, value];
            }
            else
                yield [name, values.join(', ')];
        }
    }
    *keys() { for (const [name] of this)
        yield name; }
    *values() { for (const [, value] of this)
        yield value; }
    [Symbol.iterator]() { return this.entries(); }
    forEach(fn, receiver) { for (const [name, value] of this)
        fn.call(receiver, value, name, this); }
}
exports.Headers = Headers;
const raw = Symbol('body');
const consume = Symbol('consume');
function bytes(data) {
    if (data == null)
        return new Uint8Array();
    return typeof data === 'string' ? base_js_1.native.encode(data) : data;
}
function requireFree(body) {
    if (body.bodyUsed || body[raw]?.locked)
        throw new TypeError('Body already used.');
}
function responsePayload(body) {
    return body[consume]();
}
class Body {
    #used = false;
    constructor(headers, data, own = false) {
        this.headers = own ? headers : new Headers(headers);
        if (data == null)
            this[raw] = null;
        else if (data instanceof streams_js_1.ReadableStream) {
            if (data.locked || data.disturbed)
                throw new TypeError('Stream already used.');
            this[raw] = data;
        }
        else if (ArrayBuffer.isView(data) || data instanceof ArrayBuffer) {
            this[raw] = (0, base_js_1.view)(data).slice();
        }
        else if (data instanceof blob_ts_1.Blob) {
            this[raw] = data._bytes;
            if (data.type && !this.headers.has('content-type'))
                this.headers.set('content-type', data.type);
        }
        else if (data instanceof dom_1.FormData) {
            const mark = '----DominionFormBoundary' + Math.random().toString(36).slice(2), quote = s => String(s).replace(/"/g, '%22').replace(/\r?\n/g, '%0D%0A'), parts = [];
            for (const [k, v] of data)
                parts.push(`--${mark}\r\nContent-Disposition: form-data; name="${quote(k)}"`, ...(v instanceof blob_ts_1.Blob ? [`; filename="${quote(v.name ?? 'blob')}"\r\nContent-Type: ${v.type || 'application/octet-stream'}\r\n\r\n`, v] : ['\r\n\r\n', v]), '\r\n');
            this[raw] = new blob_ts_1.Blob([...parts, `--${mark}--\r\n`])._bytes;
            if (!this.headers.has('content-type'))
                this.headers.set('content-type', 'multipart/form-data; boundary=' + mark);
        }
        else {
            this[raw] = (0, base_js_1.scalar)(data);
            if (!this.headers.has('content-type'))
                this.headers.set('content-type', data instanceof url_js_1.URLSearchParams ?
                    'application/x-www-form-urlencoded;charset=UTF-8' : 'text/plain;charset=UTF-8');
        }
    }
    get bodyUsed() { return this.#used || !!this[raw]?.disturbed; }
    [consume]() {
        requireFree(this);
        this.#used = this[raw] != null;
        return this[raw];
    }
    get body() {
        const data = this[raw];
        if (data == null || data instanceof streams_js_1.ReadableStream)
            return data;
        this[raw] = new streams_js_1.ReadableStream({ start(controller) {
                controller.enqueue(bytes(data));
                controller.close();
            } });
        if (this.#used)
            this[raw].getReader().read();
        return this[raw];
    }
    async bytes() {
        const data = this[consume]();
        if (data == null)
            return new Uint8Array();
        if (!(data instanceof streams_js_1.ReadableStream))
            return bytes(data);
        const chunks = [];
        let length = 0;
        for await (const chunk of data) {
            if (!(chunk instanceof Uint8Array))
                throw new TypeError('Expected stream of bytes.');
            length += chunk.length;
            chunks.push(chunk);
        }
        const buffer = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) {
            buffer.set(chunk, offset);
            offset += chunk.length;
        }
        return buffer;
    }
    async arrayBuffer() { return (await this.bytes()).buffer; }
    async blob() { return new blob_ts_1.Blob([await this.bytes()], { type: this.headers.get('content-type') ?? '' }); }
    async formData() {
        const type = this.headers.get('content-type') ?? '', out = new dom_1.FormData();
        if (type.startsWith('application/x-www-form-urlencoded')) {
            for (const [k, v] of new url_js_1.URLSearchParams(await this.text()))
                out.append(k, v);
            return out;
        }
        const mark = /boundary="?([^";]+)/.exec(type)?.[1];
        if (!mark)
            throw new TypeError('Could not parse content as FormData.');
        const data = await this.bytes(), text = Array.from(data, b => String.fromCharCode(b)).join('');
        for (const part of text.split('--' + mark).slice(1, -1)) {
            const at = part.indexOf('\r\n\r\n'), head = part.slice(0, at), body = Uint8Array.from(part.slice(at + 4, -2), c => c.charCodeAt(0));
            const name = /name="([^"]*)"/.exec(head)?.[1] ?? '', file = /filename="([^"]*)"/.exec(head)?.[1];
            out.append(name, file === undefined ? new base_js_1.TextDecoder().decode(body) : new blob_ts_1.File([body], file, { type: /content-type: (.*)/i.exec(head)?.[1] ?? '' }));
        }
        return out;
    }
    async text() { return new base_js_1.TextDecoder().decode(await this.bytes()); }
    async json() { return JSON.parse(await this.text()); }
    _copy() {
        requireFree(this);
        const data = this[raw];
        if (data instanceof streams_js_1.ReadableStream)
            throw new TypeError('Cloning a stream is unsupported.');
        return data;
    }
}
const method = value => {
    const token = String(value);
    if (!/^[A-Za-z]+$/.test(token) || /^(CONNECT|TRACE|TRACK)$/i.test(token))
        throw new TypeError('Invalid HTTP method.');
    return token.toUpperCase();
};
class Request extends Body {
    constructor(input, init = {}) {
        const prior = input instanceof Request ? input : null;
        const body = init.body ?? prior?._copy();
        super(init.headers ?? prior?.headers, body, init[exports.transportHeaders]);
        this.method = method(init.method ?? prior?.method ?? 'GET');
        if ((this.method === 'GET' || this.method === 'HEAD') && body != null)
            throw new TypeError('Invalid request body.');
        this.url = prior?.url ?? (init[exports.transportHeaders] === true ? input : new url_js_1.URL(input).href);
        this.signal = init.signal ?? prior?.signal ?? new abort_ts_1.AbortSignal();
        for (const k of ['mode', 'credentials', 'cache', 'redirect', 'referrer', 'integrity'])
            this[k] = init[k] ?? prior?.[k] ?? { mode: 'cors', credentials: 'same-origin', cache: 'default', redirect: 'follow' }[k] ?? '';
    }
    clone() { return new Request(this); }
}
exports.Request = Request;
class Response extends Body {
    constructor(body = null, init = {}) {
        super(init.headers, body);
        const status = init.status ?? 200;
        if (!Number.isInteger(status) || status < 200 || status > 599)
            throw new RangeError('Invalid response status.');
        if ([204, 205, 304].includes(status) && body != null)
            throw new TypeError('Invalid response body.');
        this.status = status;
        this.type = 'default';
        this.statusText = valueOf(init.statusText ?? '');
        this.url = '';
        this.redirected = false;
    }
    get ok() { return this.status >= 200 && this.status < 300; }
    clone() {
        const copy = new Response(this._copy(), this);
        copy.url = this.url;
        copy.redirected = this.redirected;
        return copy;
    }
    static json(value, init = {}) {
        const text = JSON.stringify(value);
        if (text === undefined)
            throw new TypeError('A JSON response needs a serializable value.');
        const headers = new Headers(init.headers);
        if (!headers.has('content-type'))
            headers.set('content-type', 'application/json');
        return new Response(text, { ...init, headers });
    }
    static error() { const r = new Response(); r.type = 'error'; r.status = 0; return r; }
    static redirect(url, status = 302) {
        if (![301, 302, 303, 307, 308].includes(status))
            throw new RangeError('Invalid redirect status.');
        return new Response(null, { status, headers: { location: new url_js_1.URL(url).href } });
    }
}
exports.Response = Response;
},
"runtime/src/isolate.ts": (require, exports) => {
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.codec = codec;
exports.installPage = installPage;
exports.installPreload = installPreload;
const dom = __importStar(require("dom/src/index.ts"));
const blob_ts_1 = require("runtime/src/blob.ts");
const clone_ts_1 = require("runtime/src/clone.ts");
const globals_ts_1 = require("runtime/src/globals.ts");
const ports_ts_1 = require("runtime/src/ports.ts");
const { parse, stringify } = JSON, { defineProperty, freeze, isFrozen, keys, getPrototypeOf, hasOwn, is } = Object, { apply } = Reflect;
const tagOf = (v) => apply(Object.prototype.toString, v, []).slice(8, -1);
const isObject = (v) => typeof v === 'object' && v !== null || typeof v === 'function';
const VIEWS = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];
const views = new Map(VIEWS.filter(n => n in globalThis).map(n => [n, globalThis[n]]));
const UNKNOWN = 'An unknown exception occurred in the isolated context, an error occurred but a valid exception was not thrown.';
const uncloneable = () => { throw new Error('An object could not be cloned.'); };
const put = (o, k, value) => defineProperty(o, k, { value, enumerable: true, configurable: true, writable: true });
const messageOf = (e) => { try {
    if (typeof e?.message === 'string')
        return e.message;
}
catch { } return UNKNOWN; };
const LIVE = {};
class Border {
    bridge;
    lastId = 0;
    given = new Map();
    ids = new WeakMap();
    got = new Map();
    origin = new WeakMap();
    waiting = new Map();
    gone = new FinalizationRegistry(({ id, got }) => { if (this.got.get(id) === got)
        this.got.delete(id); this.tell(['r', id, got.n]); });
    handle = null;
    root;
    rt;
    constructor(rt, root) {
        this.bridge = rt.bridge;
        this.root = root;
        this.rt = rt;
    }
    ports = [];
    meet() {
        this.rt.other = { there: () => this.tell(['r', 0, 0]) !== null, post: data => { this.tell(['w', this.enc(data, { strict: true })]); } };
    }
    tell(m) { const r = this.bridge.cross?.(stringify(m)); return typeof r === 'string' ? parse(r) : null; }
    ask(m, live = false) {
        const r = this.tell(m);
        if (r === null)
            throw new Error('The other script of this window did not answer.');
        if (r[0] === 'e')
            throw new Error(typeof r[1] === 'string' ? r[1] : UNKNOWN);
        return r[0] === 'v' ? { v: this.dec(r[1], [], live) } : r[0];
    }
    number(v, owner) {
        let by = this.ids.get(v);
        if (!by)
            this.ids.set(v, by = new Map());
        let id = by.get(owner);
        if (id === undefined) {
            by.set(owner, id = ++this.lastId);
            this.given.set(id, { v, owner, n: 0 });
        }
        this.given.get(id).n++;
        return id;
    }
    enc(v, how = {}, seen = new Map(), owner, depth = 0) {
        if (depth >= 1000)
            throw new TypeError('Electron contextBridge recursion depth exceeded.  Nested objects deeper than 1000 are not supported.');
        switch (typeof v) {
            case 'string':
            case 'boolean': return v;
            case 'number': return Number.isFinite(v) && !is(v, -0) ? v : ['n', is(v, -0) ? '-0' : String(v)];
            case 'undefined': return ['u'];
            case 'symbol': return how.strict ? uncloneable() : ['u'];
            case 'bigint': return ['b', String(v)];
        }
        if (v === null)
            return null;
        if (v === this.root)
            return ['W'];
        const port = how.ports ? how.ports.indexOf(v) : -1;
        if (port >= 0)
            return ['P', port];
        const back = this.origin.get(v);
        if (back !== undefined)
            return ['y', back];
        const at = seen.get(v);
        if (at !== undefined)
            return ['@', at];
        seen.set(v, seen.size);
        const e = (x, from, h = how) => this.enc(x, h, seen, from, depth + 1);
        if (typeof v === 'function')
            return how.strict ? uncloneable() : ['f', this.number(v, how.live ? LIVE : owner)];
        if (v instanceof dom.Event && this.handle)
            return ['E', keys(dom.eventClasses).find(k => dom.eventClasses[k] === v.constructor), v.type, e({ bubbles: v.bubbles, cancelable: v.cancelable, composed: v.composed, detail: v.detail })];
        if (v instanceof dom.EventTarget || v instanceof dom.Event)
            return ['h', this.number(v, undefined)];
        if (Array.isArray(v)) {
            const out = ['a'];
            for (let i = 0; i < v.length; i++)
                out.push(e(v[i], v));
            return out;
        }
        if (v instanceof blob_ts_1.Blob)
            return ['l', v.type, v._bytes.toBase64()];
        const type = tagOf(v), strict = { ...how, strict: true };
        if (ArrayBuffer.isView(v))
            return ['t', type, e(v.buffer), v.byteOffset, v.length ?? v.byteLength];
        switch (type) {
            case 'Promise': {
                if (how.strict)
                    return uncloneable();
                const id = ++this.lastId, settle = (ok) => (x) => {
                    let m;
                    try {
                        m = this.enc(x);
                    }
                    catch (err) {
                        ok = false;
                        m = ['e', messageOf(err)];
                    }
                    this.tell(['s', id, ok, m]);
                };
                v.then(settle(true), settle(false));
                return ['p', id];
            }
            case 'Error':
            case 'DOMException': return ['e', typeof v.message === 'string' ? v.message : `Uncaught ${v}`];
            case 'Date': return ['d', Number.isNaN(+v) ? null : +v];
            case 'RegExp': return ['r', v.source, v.flags];
            case 'Map': {
                const out = ['m'];
                for (const [k, x] of [...v])
                    out.push(e(k, undefined, strict), e(x, undefined, strict));
                return out;
            }
            case 'Set': {
                const out = ['s'];
                for (const x of [...v])
                    out.push(e(x, undefined, strict));
                return out;
            }
            case 'ArrayBuffer': return ['B', new Uint8Array(v).toBase64()];
            case 'Number':
            case 'String':
            case 'Boolean':
            case 'BigInt': return ['w', e(v.valueOf())];
            case 'WeakMap':
            case 'WeakSet':
            case 'WeakRef':
            case 'Symbol':
            case 'Generator':
            case 'SharedArrayBuffer': return uncloneable();
        }
        if (how.dom) {
            const p = getPrototypeOf(v);
            if (p !== null && getPrototypeOf(p) !== null)
                return ['h', this.number(v, undefined)];
        }
        const out = ['o'];
        for (const k of keys(v))
            out.push(k, e(v[k], v));
        return out;
    }
    args(list, how = {}) {
        const seen = new Map([[list, 0]]);
        return ['a', ...list.map(x => this.enc(x, how, seen, undefined, 1))];
    }
    take(id, make) {
        if (typeof id !== 'number')
            return uncloneable();
        const old = this.got.get(id), alive = old?.ref.deref();
        if (alive) {
            old.n++;
            return alive;
        }
        const v = make(), got = { ref: new WeakRef(v), n: 1 };
        this.got.set(id, got);
        this.origin.set(v, id);
        this.gone.register(v, { id, got });
        return v;
    }
    dec(x, seen, live = false) {
        if (!Array.isArray(x))
            return isObject(x) ? uncloneable() : x;
        if (live === null && 'fphHyWE'.includes(x[0]))
            return uncloneable();
        const d = (y) => this.dec(y, seen, live), keep = (o) => { seen.push(o); return o; };
        switch (x[0]) {
            case 'u': return undefined;
            case 'n': return Number(x[1]);
            case 'b': return BigInt(x[1]);
            case '@': return Number.isInteger(x[1]) && x[1] >= 0 && x[1] < seen.length ? seen[x[1]] : uncloneable();
            case 'W': return live ? this.root : uncloneable();
            case 'P': return live === null && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < this.ports.length ? this.ports[x[1]] : uncloneable();
            case 'y': {
                const g = this.given.get(x[1]);
                return g ? g.v : uncloneable();
            }
            case 'f': {
                const id = x[1];
                return keep(this.take(id, () => (...args) => this.ask(['c', id, this.args(args)]).v));
            }
            case 'h':
            case 'H': return keep(live && this.handle ? this.take(x[1], () => this.handle(x[1], x[0] === 'H')) : uncloneable());
            case 'E': {
                const i = seen.push(null) - 1, C = hasOwn(dom.eventClasses, x[1]) ? dom.eventClasses[x[1]] : dom.Event;
                return (seen[i] = new C(String(x[2]), d(x[3])));
            }
            case 'p': return keep(new Promise((resolve, reject) => { this.waiting.set(x[1], { resolve, reject, live: !!live }); }));
            case 'a': {
                const out = keep([]);
                for (let i = 1; i < x.length; i++)
                    put(out, String(i - 1), d(x[i]));
                return out;
            }
            case 'o': {
                const out = keep({});
                for (let i = 1; i < x.length; i += 2)
                    put(out, String(x[i]), d(x[i + 1]));
                return out;
            }
            case 'm': {
                const out = keep(new Map());
                for (let i = 1; i < x.length; i += 2)
                    out.set(d(x[i]), d(x[i + 1]));
                return out;
            }
            case 's': {
                const out = keep(new Set());
                for (let i = 1; i < x.length; i++)
                    out.add(d(x[i]));
                return out;
            }
            case 'd': return keep(new Date(typeof x[1] === 'number' ? x[1] : NaN));
            case 'r': return keep(new RegExp(String(x[1]), String(x[2])));
            case 'e': return keep(new Error(String(x[1])));
            case 'w': return keep(Object(d(x[1])));
            case 'B': return keep(Uint8Array.fromBase64(x[1]).buffer);
            case 'l': return keep(new blob_ts_1.Blob([Uint8Array.fromBase64(x[2])], { type: String(x[1]) }));
            case 't': {
                const i = seen.push(null) - 1, buffer = d(x[2]), View = views.get(x[1]);
                if (!View || !(buffer instanceof ArrayBuffer))
                    return uncloneable();
                return (seen[i] = new View(buffer, x[3], x[4]));
            }
        }
        return uncloneable();
    }
    common(m) {
        switch (m[0]) {
            case 'c': {
                const g = this.given.get(m[1]);
                if (typeof g?.v !== 'function')
                    return ['e', 'The function is gone.'];
                const args = this.dec(m[2], [], g.owner === LIVE);
                if (!Array.isArray(args))
                    return ['e', 'Bad arguments.'];
                let result;
                try {
                    result = apply(g.v, g.owner === LIVE ? undefined : g.owner, args);
                }
                catch (e) {
                    return ['e', messageOf(e)];
                }
                try {
                    return ['v', this.enc(result)];
                }
                catch (e) {
                    return ['e', `Uncaught ${e}`];
                }
            }
            case 's': {
                const w = this.waiting.get(m[1]);
                this.waiting.delete(m[1]);
                if (w)
                    try {
                        const v = this.dec(m[3], [], w.live);
                        if (m[2] === true)
                            w.resolve(v);
                        else
                            w.reject(v);
                    }
                    catch (e) {
                        w.reject(e);
                    }
                return ['v', null];
            }
            case 'w':
                this.rt.posted?.(this.dec(m[1], [], null));
                return ['v', null];
            case 'r': {
                const g = this.given.get(m[1]);
                if (g && Number.isInteger(m[2]) && m[2] > 0 && (g.n -= m[2]) <= 0) {
                    this.given.delete(m[1]);
                    this.ids.get(g.v)?.delete(g.owner);
                }
                return ['v', null];
            }
        }
    }
    listen(answer) {
        this.meet();
        this.bridge.oncross = text => {
            try {
                const m = parse(text);
                return stringify(answer(m) ?? ['e', 'Unknown message.']);
            }
            catch (e) {
                try {
                    return stringify(['e', messageOf(e)]);
                }
                catch {
                    return '["e","The call failed."]';
                }
            }
        };
    }
}
function codec(rt) {
    const b = new Border(rt, {});
    return {
        pack: (value, ports = []) => b.enc((0, clone_ts_1.clone)(value, new Map(ports.map(p => [p, p]))), { strict: true, ports }),
        unpack(x, ports = []) { b.ports = ports; try {
            return b.dec(x, [], null);
        }
        finally {
            b.ports = [];
        } },
    };
}
const FREE = /^(style|dataset|localStorage|sessionStorage)$/;
function installPage(win, rt) {
    const border = new Border(rt, win);
    let started = false;
    const { loading } = rt;
    rt.loading = () => { started = true; loading?.(); };
    const target = (id) => { if (id === 0)
        return win; const g = border.given.get(id); if (!g)
        throw new Error('The object is gone.'); return g.v; };
    const seen = (o, k) => k[0] !== '_' && k !== 'constructor' && k in o;
    const result = (v, k, root) => {
        if (isObject(v) && typeof v !== 'function' && border.origin.get(v) === undefined) {
            if (FREE.test(k))
                return ['v', ['H', border.number(v, undefined)]];
            if (root)
                return ['v', ['h', border.number(v, undefined)]];
        }
        return ['v', border.enc(v, { dom: true })];
    };
    border.listen(m => {
        if (!started)
            rt.loading();
        const [op, a, k] = m;
        switch (op) {
            case 'x': {
                if (k === undefined || a in win)
                    return ['e', 'Cannot bind an API on top of an existing property on the window object'];
                const value = border.dec(k, []);
                deepFreeze(value);
                defineProperty(win, a, { value, enumerable: true });
                return ['v', null];
            }
            case 'g': {
                const o = target(a);
                if (!m[3] && !seen(o, k))
                    return ['v', ['u']];
                const v = o[k];
                return typeof v === 'function' && border.origin.get(v) === undefined ? ['M'] : result(v, k, a === 0 || k === 'location');
            }
            case 't': {
                const o = target(a);
                if (!m[4] && !seen(o, k))
                    return ['-'];
                o[k] = border.dec(m[3], [], true);
                return ['v', null];
            }
            case 'm': {
                const o = target(a);
                return result(apply(o[k], o, border.dec(m[3], [], true)), '', false);
            }
            case 'h': return ['v', k in target(a)];
            case 'k': return ['v', ['a', ...keys(target(a))]];
            case 'd': return ['v', delete target(a)[k]];
            case 'i': return ['v', border.enc([...target(a)], { dom: true })];
            case 'n': return ['v', ['h', border.number(new win[a](...border.dec(k, [], true)), undefined)]];
            case 'o': {
                const C = win[a];
                return ['v', typeof C === 'function' && target(k) instanceof C];
            }
        }
        return border.common(m);
    });
}
function deepFreeze(v) {
    if (!isObject(v) || ArrayBuffer.isView(v) || v instanceof dom.EventTarget || isFrozen(v))
        return;
    freeze(v);
    for (const k of keys(v))
        deepFreeze(v[k]);
}
const VALUES = 'document location history navigator localStorage sessionStorage screen innerWidth innerHeight devicePixelRatio scrollX scrollY pageXOffset pageYOffset'.split(' ');
const METHODS = 'addEventListener removeEventListener dispatchEvent getComputedStyle matchMedia getSelection requestAnimationFrame cancelAnimationFrame scrollTo scrollBy open close focus blur'.split(' ');
const CLASSES = 'Node Element HTMLElement SVGElement Document DocumentFragment ShadowRoot Text NodeList HTMLInputElement HTMLTextAreaElement HTMLSelectElement HTMLButtonElement HTMLFormElement HTMLAnchorElement HTMLImageElement HTMLCanvasElement MutationObserver ResizeObserver IntersectionObserver DOMParser Range Image'.split(' ');
function installPreload(g, rt) {
    const border = new Border(rt, g);
    const kept = new Set();
    border.handle = (id, free) => {
        const own = {}, methods = new Map();
        const proxy = new Proxy(own, {
            get(_, k) {
                if (hasOwn(own, k))
                    return own[k];
                if (k === Symbol.iterator)
                    return () => border.ask(['i', id], true).v[Symbol.iterator]();
                if (typeof k !== 'string')
                    return undefined;
                const known = methods.get(k);
                if (known)
                    return known;
                const r = border.ask(['g', id, k, free], true);
                if (r !== 'M')
                    return r.v;
                const call = (...list) => border.ask(['m', id, k, border.args(list, { live: true })], true).v;
                methods.set(k, call);
                return call;
            },
            set(_, k, v) {
                if (typeof k === 'string' && !hasOwn(own, k) && border.ask(['t', id, k, border.enc(v, { live: true }), free]) !== '-')
                    return true;
                own[k] = v;
                kept.add(proxy);
                return true;
            },
            has: (_, k) => hasOwn(own, k) || typeof k === 'string' && border.ask(['h', id, k]).v,
            deleteProperty: (_, k) => { if (hasOwn(own, k))
                delete own[k];
            else if (free && typeof k === 'string')
                border.ask(['d', id, k]); return true; },
            ownKeys: () => free ? [...new Set([...border.ask(['k', id]).v, ...Reflect.ownKeys(own)])] : Reflect.ownKeys(own),
            getOwnPropertyDescriptor(_, k) {
                if (hasOwn(own, k))
                    return Reflect.getOwnPropertyDescriptor(own, k);
                if (!free || typeof k !== 'string' || !border.ask(['h', id, k]).v)
                    return undefined;
                return { value: border.ask(['g', id, k, free], true).v, enumerable: true, configurable: true, writable: true };
            },
        });
        clone_ts_1.uncloneable.add(proxy);
        return proxy;
    };
    const define = (k, d) => defineProperty(g, k, { configurable: true, enumerable: false, ...d });
    for (const k of ['window', 'self', 'top', 'parent'])
        define(k, { value: g, writable: true });
    for (const k of VALUES)
        define(k, { get: () => border.ask(['g', 0, k], true).v, set: v => { if (k === 'location')
                border.ask(['t', 0, k, border.enc(v)]);
            else
                define(k, { value: v, writable: true }); } });
    for (const k of METHODS)
        define(k, { value: (...list) => border.ask(['m', 0, k, border.args(list, { live: true })], true).v, writable: true });
    for (const k of CLASSES)
        define(k, { value: new Proxy(function () { }, {
                construct: (_, list) => border.ask(['n', k, border.args(list, { live: true })], true).v,
                get: (f, p) => p === Symbol.hasInstance ? (v) => { const id = isObject(v) ? border.origin.get(v) : undefined; return id !== undefined && typeof v !== 'function' && border.ask(['o', k, id]).v; } : f[p],
            }), writable: true });
    define('postMessage', { value: (0, ports_ts_1.poster)(g, rt, globals_ts_1.ORIGIN), writable: true });
    define('onmessage', { value: null, writable: true });
    for (const k of ['addEventListener', 'removeEventListener']) {
        const page = g[k], own = dom.EventTarget.prototype[k];
        define(k, { value: (type, ...rest) => String(type) === 'message' ? apply(own, g, ['message', ...rest]) : page(type, ...rest), writable: true });
    }
    rt.expose = (key, value) => { border.ask(['x', key, border.enc(value)]); };
    border.listen(m => border.common(m));
}
},
"runtime/src/crypto.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.crypto = crypto;
const base_js_1 = require("runtime/src/web/base.js");
const primes = [];
for (let n = 2; primes.length < 80; n++)
    if (primes.every(p => n % p))
        primes.push(n);
const root = (n, k, bits) => {
    const want = n << bits * k;
    let lo = 0n, hi = 1n << bits + 5n;
    while (hi - lo > 1n) {
        const m = lo + hi >> 1n;
        if (m ** k <= want)
            lo = m;
        else
            hi = m;
    }
    return lo & (1n << bits) - 1n;
};
const start64 = () => primes.slice(0, 8).map(p => root(BigInt(p), 2n, 64n)), start384 = () => primes.slice(8, 16).map(p => root(BigInt(p), 2n, 64n));
let K = null;
const constants = () => K ??= primes.map(p => root(BigInt(p), 3n, 64n));
function padded(data, block) {
    const out = new Uint8Array(Math.ceil((data.length + 1 + block / 8) / block) * block);
    out.set(data);
    out[data.length] = 0x80;
    new DataView(out.buffer).setBigUint64(out.length - 8, BigInt(data.length) * 8n);
    return new DataView(out.buffer);
}
function sha1(data) {
    const v = padded(data, 64), h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0], w = new Int32Array(80), rot = (x, n) => x << n | x >>> 32 - n;
    for (let at = 0; at < v.byteLength; at += 64) {
        for (let i = 0; i < 80; i++)
            w[i] = i < 16 ? v.getInt32(at + i * 4) : rot(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        let [a, b, c, d, e] = h;
        for (let i = 0; i < 80; i++) {
            const [f, k] = i < 20 ? [b & c | ~b & d, 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [b & c | b & d | c & d, 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
            const t = rot(a, 5) + f + e + k + w[i] | 0;
            e = d;
            d = c;
            c = rot(b, 30);
            b = a;
            a = t;
        }
        ;
        [a, b, c, d, e].forEach((x, i) => { h[i] = h[i] + x | 0; });
    }
    return words(h);
}
function sha256(data) {
    const v = padded(data, 64), k = Int32Array.from(constants().slice(0, 64), x => Number(x >> 32n) | 0), h = start64().map(x => Number(x >> 32n) | 0), w = new Int32Array(64), rot = (x, n) => x >>> n | x << 32 - n;
    for (let at = 0; at < v.byteLength; at += 64) {
        for (let i = 0; i < 64; i++) {
            if (i < 16) {
                w[i] = v.getInt32(at + i * 4);
                continue;
            }
            const a = w[i - 15], b = w[i - 2];
            w[i] = w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ a >>> 3) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ b >>> 10);
        }
        const s = h.slice();
        for (let i = 0; i < 64; i++) {
            const [a, b, c, , e, f, g] = s;
            const t = s[7] + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + k[i] + w[i] | 0;
            const u = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
            s.unshift(t + u | 0);
            s.pop();
            s[4] = s[4] + t | 0;
        }
        s.forEach((x, i) => { h[i] = h[i] + x | 0; });
    }
    return words(h);
}
function sha512(data, first, size) {
    const v = padded(data, 128), k = constants(), h = first, w = new BigUint64Array(80), M = (1n << 64n) - 1n, rot = (x, n) => (x >> n | x << 64n - n) & M;
    for (let at = 0; at < v.byteLength; at += 128) {
        for (let i = 0; i < 80; i++) {
            if (i < 16) {
                w[i] = v.getBigUint64(at + i * 8);
                continue;
            }
            const a = w[i - 15], b = w[i - 2];
            w[i] = w[i - 16] + (rot(a, 1n) ^ rot(a, 8n) ^ a >> 7n) + w[i - 7] + (rot(b, 19n) ^ rot(b, 61n) ^ b >> 6n);
        }
        const s = h.slice();
        for (let i = 0; i < 80; i++) {
            const [a, b, c, , e, f, g] = s;
            const t = s[7] + (rot(e, 14n) ^ rot(e, 18n) ^ rot(e, 41n)) + (e & f ^ ~e & M & g) + k[i] + w[i] & M;
            const u = (rot(a, 28n) ^ rot(a, 34n) ^ rot(a, 39n)) + (a & b ^ a & c ^ b & c) & M;
            s.unshift(t + u & M);
            s.pop();
            s[4] = s[4] + t & M;
        }
        s.forEach((x, i) => { h[i] = h[i] + x & M; });
    }
    const out = new DataView(new ArrayBuffer(64));
    h.forEach((x, i) => out.setBigUint64(i * 8, x));
    return out.buffer.slice(0, size);
}
const words = (h) => { const v = new DataView(new ArrayBuffer(h.length * 4)); h.forEach((x, i) => v.setInt32(i * 4, x)); return v.buffer; };
function crypto(bridge) {
    const bytes = (n) => {
        if (!bridge.random)
            throw new base_js_1.DOMException('There is no source of secure random numbers here.', 'NotSupportedError');
        const hex = bridge.random(n), out = new Uint8Array(n);
        for (let i = 0; i < n; i++)
            out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        return out;
    };
    const missing = (name) => () => Promise.reject(new base_js_1.DOMException(`crypto.subtle.${name} is not available in Dominion yet.`, 'NotSupportedError'));
    const subtle = {
        async digest(how, data) {
            const b = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data), name = (typeof how === 'string' ? how : how.name).toUpperCase();
            if (name === 'SHA-1')
                return sha1(b);
            if (name === 'SHA-256')
                return sha256(b);
            if (name === 'SHA-384')
                return sha512(b, start384(), 48);
            if (name === 'SHA-512')
                return sha512(b, start64(), 64);
            throw new base_js_1.DOMException('Unrecognized name.', 'NotSupportedError');
        },
    };
    for (const k of ['encrypt', 'decrypt', 'sign', 'verify', 'generateKey', 'deriveKey', 'deriveBits', 'importKey', 'exportKey', 'wrapKey', 'unwrapKey'])
        subtle[k] = missing(k);
    return {
        subtle,
        getRandomValues(view) {
            if (view.byteLength > 65536)
                throw new base_js_1.DOMException(`The ArrayBufferView's byte length (${view.byteLength}) exceeds the number of bytes of entropy available via this API (65536).`, 'QuotaExceededError');
            new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(bytes(view.byteLength));
            return view;
        },
        randomUUID() {
            const b = bytes(16);
            b[6] = b[6] & 15 | 64;
            b[8] = b[8] & 63 | 128;
            return Array.from(b, (x, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
        },
    };
}
},
"runtime/src/net.ts": (require, exports) => {
Object.defineProperty(exports, "__esModule", { value: true });
exports.responsePayload = exports.Headers = void 0;
exports.network = network;
exports.objectURLs = objectURLs;
exports.pack = pack;
exports.unpack = unpack;
exports.installWorker = installWorker;
const dom_1 = require("dom/src/index.ts");
const blob_ts_1 = require("runtime/src/blob.ts");
const clone_ts_1 = require("runtime/src/clone.ts");
const base_js_1 = require("runtime/src/web/base.js");
const http_js_1 = require("runtime/src/web/http.js");
Object.defineProperty(exports, "Headers", { enumerable: true, get: function () { return http_js_1.Headers; } });
Object.defineProperty(exports, "responsePayload", { enumerable: true, get: function () { return http_js_1.responsePayload; } });
const streams_js_1 = require("runtime/src/web/streams.js");
const url_js_1 = require("runtime/src/web/url.js");
const TYPES = {
    html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', map: 'application/json', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', xml: 'application/xml',
    svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
    wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', hdr: 'image/vnd.radiance', pdf: 'application/pdf',
};
const blobs = new Map();
let lastBlob = 0;
function network(bridge, origin, base) {
    const local = (url) => {
        if (url.protocol === 'data:') {
            const m = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(url.href);
            if (!m)
                return null;
            const text = decodeURIComponent(m[3].replace(/%(?![0-9a-f]{2})/gi, '%25'));
            return { type: m[1] || 'text/plain;charset=US-ASCII', bytes: m[2] ? Uint8Array.from(globalThis.atob(text), c => c.charCodeAt(0)) : new base_js_1.TextEncoder().encode(text) };
        }
        if (url.protocol === 'blob:') {
            const b = blobs.get(url.href);
            return b ? { bytes: b._bytes, type: b.type } : null;
        }
        if (url.origin !== origin)
            return undefined;
        let path = '';
        try {
            path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        }
        catch {
            return null;
        }
        const file = path ? bridge.asset?.(path) : null;
        return file ? { bytes: new Uint8Array(file), type: TYPES[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? ''] ?? 'application/octet-stream' } : null;
    };
    const absolute = (url) => { try {
        return new url_js_1.URL(String(url), base());
    }
    catch {
        throw new TypeError(`Failed to parse URL from ${url}`);
    } };
    async function fetch(input, init = {}) {
        const from = input instanceof http_js_1.Request ? input : null;
        const request = new http_js_1.Request(from ?? absolute(input).href, init), signal = init.signal ?? from?.signal;
        const mode = init.mode ?? from?.mode ?? 'cors';
        signal?.throwIfAborted();
        const own = local(new url_js_1.URL(request.url));
        if (own !== undefined) {
            const res = own && request.method !== 'POST' ? new http_js_1.Response(request.method === 'HEAD' ? null : own.bytes, { headers: { 'content-type': own.type, 'content-length': String(own.bytes.length) } }) : new http_js_1.Response(null, { status: 404, statusText: 'Not Found' });
            res.url = request.url;
            res.type = 'basic';
            return res;
        }
        if (!bridge.fetch)
            throw new TypeError('Failed to fetch');
        let body = request.body === null ? null : (await request.arrayBuffer());
        signal?.throwIfAborted();
        return new Promise((resolve, reject) => {
            let feed, over = false;
            const fail = (e) => { if (over)
                return; over = true; if (feed)
                feed.error(e);
            else
                reject(e); };
            const stop = () => { const e = signal.reason; call?.abort(); fail(e); };
            const done = () => { over = true; signal?.removeEventListener('abort', stop); };
            const call = bridge.fetch(JSON.stringify({ url: request.url, method: request.method, headers: [...request.headers], redirect: init.redirect ?? from?.redirect ?? 'follow', mode }), body, (json, chunk) => {
                if (over)
                    return;
                const m = JSON.parse(json);
                if (m.t === 'data')
                    feed.enqueue(new Uint8Array(chunk));
                else if (m.t === 'end') {
                    feed?.close();
                    done();
                }
                else if (m.t === 'error') {
                    signal?.removeEventListener('abort', stop);
                    fail(new TypeError(m.message || 'Failed to fetch'));
                }
                else if (m.t === 'head') {
                    const empty = m.status < 200 || [204, 205, 304].includes(m.status) || request.method === 'HEAD';
                    const stream = empty ? null : new streams_js_1.ReadableStream({ start(c) { feed = c; }, cancel() { over = true; call.abort(); } });
                    const res = new http_js_1.Response(stream, { status: m.status < 200 ? 200 : m.status, statusText: m.statusText ?? '', headers: m.headers ?? [] });
                    feed ??= { enqueue() { }, close() { }, error() { } };
                    Object.assign(res, { url: m.url ?? '', status: m.status, redirected: !!m.url && m.url !== request.url, type: m.status === 0 ? 'opaque' : 'cors' });
                    resolve(res);
                }
            });
            signal?.addEventListener('abort', stop, { once: true });
        });
    }
    const read = async (url) => {
        const res = await fetch(url);
        if (!res.ok)
            throw new Error(`${url}: ${res.status || 'not readable'}`);
        return res.arrayBuffer();
    };
    class XMLHttpRequest extends dom_1.EventTarget {
        static UNSENT = 0;
        static OPENED = 1;
        static HEADERS_RECEIVED = 2;
        static LOADING = 3;
        static DONE = 4;
        readyState = 0;
        status = 0;
        statusText = '';
        response = '';
        responseType = '';
        responseURL = '';
        timeout = 0;
        withCredentials = false;
        upload = new dom_1.EventTarget();
        onreadystatechange = null;
        _method = 'GET';
        _url = '';
        _sent = [];
        _got = null;
        _stop = null;
        open(method, url, async = true) {
            if (!async)
                throw new base_js_1.DOMException('Synchronous requests are not available.', 'InvalidAccessError');
            this._method = method;
            this._url = absolute(url).href;
            this._sent = [];
            this._got = null;
            this._to(1);
        }
        setRequestHeader(k, v) { this._sent.push([k, v]); }
        getResponseHeader(k) { return this._got?.headers.get(k) ?? null; }
        getAllResponseHeaders() { return this._got ? [...this._got.headers].map(([k, v]) => `${k}: ${v}\r\n`).join('') : ''; }
        overrideMimeType() { }
        get responseText() { return typeof this.response === 'string' ? this.response : ''; }
        _to(n) { this.readyState = n; this.dispatchEvent(new dom_1.Event('readystatechange')); }
        _end(type, loaded = 0, total = 0) { for (const t of [type, 'loadend'])
            this.dispatchEvent(new dom_1.ProgressEvent(t, { loaded, total, lengthComputable: total > 0 })); }
        send(body = null) {
            const stop = this._stop = new globalThis.AbortController(), timer = this.timeout ? setTimeout(() => { stop.abort('timeout'); }, this.timeout) : undefined;
            this.dispatchEvent(new dom_1.ProgressEvent('loadstart'));
            fetch(this._url, { method: this._method, headers: this._sent, body: /^(get|head)$/i.test(this._method) ? null : body, signal: stop.signal }).then(async (res) => {
                this._got = res;
                this.status = res.status;
                this.statusText = res.statusText;
                this.responseURL = res.url;
                this._to(2);
                this._to(3);
                const total = Number(res.headers.get('content-length')) || 0, parts = [];
                let loaded = 0;
                if (res.body)
                    for await (const c of res.body) {
                        parts.push(c);
                        loaded += c.length;
                        this.dispatchEvent(new dom_1.ProgressEvent('progress', { loaded, total, lengthComputable: total > 0 }));
                    }
                const blob = new blob_ts_1.Blob(parts, { type: res.headers.get('content-type') ?? '' });
                this.response = this.responseType === 'arraybuffer' ? blob._bytes.buffer : this.responseType === 'blob' ? blob : await blob.text();
                if (this.responseType === 'json')
                    try {
                        this.response = JSON.parse(this.response);
                    }
                    catch {
                        this.response = null;
                    }
                this._to(4);
                this._end('load', loaded, total);
            }).catch(() => { this.status = 0; const why = stop.signal.aborted ? stop.signal.reason === 'timeout' ? 'timeout' : 'abort' : 'error'; this._to(4); this._end(why); }).finally(() => clearTimeout(timer));
        }
        abort() { this._stop?.abort('abort'); }
    }
    class EventSource extends dom_1.EventTarget {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSED = 2;
        readyState = 0;
        url;
        withCredentials = false;
        _stop;
        _last = '';
        _wait = 3000;
        constructor(url) { super(); this.url = absolute(url).href; this._run(); }
        async _run() {
            this._stop = new globalThis.AbortController();
            try {
                const res = await fetch(this.url, { headers: { accept: 'text/event-stream', ...(this._last && { 'last-event-id': this._last }) }, signal: this._stop.signal });
                if (!res.ok || !res.headers.get('content-type')?.startsWith('text/event-stream')) {
                    this.readyState = 2;
                    this.dispatchEvent(new dom_1.Event('error'));
                    return;
                }
                this.readyState = 1;
                this.dispatchEvent(new dom_1.Event('open'));
                const decode = new base_js_1.TextDecoder();
                let rest = '', data = '', type = '';
                for await (const chunk of res.body) {
                    const lines = (rest + decode.decode(chunk, { stream: true })).split(/\r\n|\n|\r(?!$)/);
                    rest = lines.pop();
                    for (const line of lines) {
                        if (line === '') {
                            if (data)
                                this.dispatchEvent(new dom_1.MessageEvent(type || 'message', { data: data.slice(0, -1), lastEventId: this._last, origin: new url_js_1.URL(this.url).origin }));
                            data = type = '';
                            continue;
                        }
                        const at = line.indexOf(':'), k = at < 0 ? line : line.slice(0, at), v = at < 0 ? '' : line.slice(at + 1).replace(/^ /, '');
                        if (k === 'data')
                            data += v + '\n';
                        else if (k === 'event')
                            type = v;
                        else if (k === 'id')
                            this._last = v;
                        else if (k === 'retry' && /^\d+$/.test(v))
                            this._wait = Number(v);
                    }
                }
            }
            catch { }
            if (this.readyState === 2)
                return;
            this.readyState = 0;
            this.dispatchEvent(new dom_1.Event('error'));
            setTimeout(() => { if (this.readyState !== 2)
                this._run(); }, this._wait);
        }
        close() { this.readyState = 2; this._stop.abort(); }
    }
    class WebSocket extends dom_1.EventTarget {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSING = 2;
        static CLOSED = 3;
        CONNECTING = 0;
        OPEN = 1;
        CLOSING = 2;
        CLOSED = 3;
        readyState = 0;
        url;
        protocol = '';
        extensions = '';
        binaryType = 'blob';
        bufferedAmount = 0;
        _socket;
        constructor(url, protocols = []) {
            super();
            this.url = String(url).replace(/^http/, 'ws');
            if (!/^wss?:/.test(this.url))
                throw new base_js_1.DOMException(`The URL '${url}' is invalid.`, 'SyntaxError');
            this._socket = bridge.socket(this.url, [protocols].flat(), (json, bytes) => {
                const m = JSON.parse(json);
                if (m.t === 'open') {
                    this.readyState = 1;
                    this.protocol = m.protocol ?? '';
                    this.dispatchEvent(new dom_1.Event('open'));
                }
                else if (m.t === 'message')
                    this.dispatchEvent(new dom_1.MessageEvent('message', { data: m.text ?? (this.binaryType === 'blob' ? new blob_ts_1.Blob([bytes]) : bytes) }));
                else if (m.t === 'close') {
                    this.readyState = 3;
                    this.dispatchEvent(new dom_1.CloseEvent('close', { code: m.code, reason: m.reason, wasClean: m.clean }));
                }
                else
                    this.dispatchEvent(new dom_1.Event('error'));
            });
        }
        send(data) {
            if (this.readyState === 0)
                throw new base_js_1.DOMException('Still in CONNECTING state.', 'InvalidStateError');
            if (this.readyState !== 1)
                return;
            this._socket.send(typeof data === 'string' ? data : data instanceof blob_ts_1.Blob ? data._bytes.slice().buffer : ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data instanceof ArrayBuffer ? data : String(data));
        }
        close(code, reason) { if (this.readyState < 2) {
            this.readyState = 2;
            this._socket.close(code, reason);
        } }
    }
    class Worker extends dom_1.EventTarget {
        _w;
        constructor(url) {
            super();
            const to = absolute(url);
            if (to.origin !== origin)
                throw new base_js_1.DOMException(`Script at '${to.href}' cannot be accessed from this app.`, 'SecurityError');
            if (!bridge.worker)
                throw new base_js_1.DOMException('Workers are not available here.', 'NotSupportedError');
            this._w = bridge.worker(decodeURIComponent(to.pathname).replace(/^\/+/, ''), json => {
                const m = JSON.parse(json);
                if (m.k === 'message')
                    this.dispatchEvent(new dom_1.MessageEvent('message', { data: unpack(m.d) }));
                else if (m.k === 'close')
                    this.terminate();
            }, text => { const ev = new dom_1.ErrorEvent('error', { message: text, cancelable: true }); if (this.dispatchEvent(ev))
                console.error('Worker: ' + text); });
        }
        postMessage(data) { this._w.post(JSON.stringify({ k: 'message', d: pack(data) })); }
        terminate() { this._w.terminate(); }
    }
    return { fetch, read, XMLHttpRequest, EventSource, WebSocket, Worker };
}
function objectURLs(cls, origin) {
    cls.createObjectURL = (b) => { const url = `blob:${origin}/${++lastBlob}`; blobs.set(url, b); return url; };
    cls.revokeObjectURL = (url) => { blobs.delete(url); };
}
const VIEWS = ['Uint8Array', 'Int8Array', 'Uint8ClampedArray', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000)
    s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return globalThis.btoa(s); };
function pack(value) {
    const walk = (v) => {
        if (v === undefined)
            return { $: 'undefined' };
        if (typeof v === 'bigint')
            return { $: 'bigint', v: String(v) };
        if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)))
            return { $: 'number', v: Object.is(v, -0) ? '-0' : String(v) };
        if (typeof v !== 'object' || v === null)
            return v;
        if (Array.isArray(v))
            return v.map(walk);
        if (v instanceof Date)
            return { $: 'date', v: v.getTime() };
        if (v instanceof Map)
            return { $: 'map', v: [...v].map(walk) };
        if (v instanceof Set)
            return { $: 'set', v: [...v].map(walk) };
        if (v instanceof RegExp)
            return { $: 'regexp', v: [v.source, v.flags] };
        if (v instanceof Error)
            return { $: 'error', v: [v.name, v.message, v.stack] };
        if (v instanceof ArrayBuffer)
            return { $: 'buffer', v: latin(new Uint8Array(v)) };
        if (ArrayBuffer.isView(v))
            return { $: 'view', k: v.constructor.name, v: latin(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
        if (v instanceof blob_ts_1.Blob)
            return { $: 'blob', k: v.type, v: latin(v._bytes) };
        const o = {};
        for (const k of Object.keys(v))
            o[k] = walk(v[k]);
        return '$' in v ? { $: 'object', v: Object.entries(o) } : o;
    };
    return walk((0, clone_ts_1.clone)(value));
}
function unpack(v) {
    if (typeof v !== 'object' || v === null)
        return v;
    if (Array.isArray(v))
        return v.map(unpack);
    if (!('$' in v)) {
        for (const k in v)
            v[k] = unpack(v[k]);
        return v;
    }
    const bytes = () => Uint8Array.from(globalThis.atob(v.v), c => c.charCodeAt(0));
    switch (v.$) {
        case 'undefined': return undefined;
        case 'bigint': return BigInt(v.v);
        case 'number': return Number(v.v);
        case 'date': return new Date(v.v);
        case 'map': return new Map(v.v.map(unpack));
        case 'set': return new Set(v.v.map(unpack));
        case 'regexp': return new RegExp(v.v[0], v.v[1]);
        case 'error': return Object.assign(new (globalThis[v.v[0]] ?? Error)(v.v[1]), { stack: v.v[2] });
        case 'buffer': return bytes().buffer;
        case 'view': return VIEWS.includes(v.k) ? new globalThis[v.k](bytes().buffer) : undefined;
        case 'blob': return new blob_ts_1.Blob([bytes()], { type: v.k });
        default: return Object.fromEntries(v.v.map(([k, x]) => [k, unpack(x)]));
    }
}
function installWorker(g, bridge, origin) {
    const target = new dom_1.EventTarget();
    for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent'])
        g[k] = dom_1.EventTarget.prototype[k].bind(target);
    g.self = g;
    g.name = '';
    g.onmessage = null;
    g.postMessage = (data) => bridge.send(JSON.stringify({ k: 'message', d: pack(data) }));
    g.close = () => bridge.send('{"k":"close"}');
    g.importScripts = (...urls) => { for (const u of urls) {
        const to = new url_js_1.URL(u, origin + '/'), file = to.origin === origin ? bridge.asset(decodeURIComponent(to.pathname.slice(1))) : null;
        if (!file)
            throw new base_js_1.DOMException(`The script at '${u}' failed to load.`, 'NetworkError');
        (0, eval)(new base_js_1.TextDecoder().decode(new Uint8Array(file)));
    } };
    const timers = bridge.onmessage;
    bridge.onmessage = json => {
        const m = JSON.parse(json);
        if (m.k !== 'message')
            return timers(json);
        const ev = new dom_1.MessageEvent('message', { data: unpack(m.d) });
        try {
            g.onmessage?.(ev);
        }
        catch (e) {
            (0, dom_1.reportError)(e);
        }
        target.dispatchEvent(ev);
    };
}
}};
const loaded: any = {};
const require = (name: string) => {
	if (!loaded[name]) modules[name](require, loaded[name] = {});
	return loaded[name];
};
let entry: any;
/** page.js, which starts when it is first needed. */
export const page = (): any => entry ??= require("page.js");
