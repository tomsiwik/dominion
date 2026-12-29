import { randomBytes } from 'node:crypto'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

/** A test and the Electron APIs it covers. scripts/parity.ts reads the names. */
export const api = (_names: string, title: string, fn: () => void | Promise<void>) => test(title, fn)

export const src = new URL('../src/', import.meta.url).href
const sources = new Map<string, string>()

/** Loads this package's modules inside a context, so each has its own copy, as in the app. */
function loader(context: vm.Context) {
  const cache = new Map<string, vm.SourceTextModule>()
  const get = (url: string) => {
    let m = cache.get(url)
    if (!m) {
      if (!sources.has(url)) sources.set(url, stripTypeScriptTypes(readFileSync(new URL(url), 'utf8')))
      cache.set(url, m = new vm.SourceTextModule(sources.get(url)!, { context, identifier: url }))
    }
    return m
  }
  return async (url: string): Promise<any> => {
    const m = get(url)
    if (m.status === 'unlinked') await m.link((s, parent) => get(s.startsWith('@dominion/') ? import.meta.resolve(s) : new URL(s, parent.identifier).href))
    if (m.status !== 'evaluated') await m.evaluate()
    return m.namespace
  }
}

/** run evaluates code in the context's realm. */
export interface Context { global: any; run(code: string): any; electron: any; load(file: string): Promise<any>; bridge: { onmessage: (json: string) => void } }
let working = 0
/** Resolves once no message is on its way. */
export async function tick() {
  for (let quiet = 0; quiet < 3; quiet = working ? 0 : quiet + 1) await new Promise(r => setImmediate(r))
}

/** Plays crates/dominion: joins contexts, answers commands and records them. Messages cross as JSON. */
export class Core {
  contexts = new Map<number, Context>()
  calls: { m: string; a: any }[] = []
  posts: any[] = []
  logs: string[] = []
  exited: number | undefined
  prevent = new Set<number>()
  /** Answers by command. A function that throws makes a failed reply. */
  answers: Record<string, (a: any) => unknown> = {}
  /** Scripts by page: they run in the window's context with its electron module. */
  pages: Record<string, (w: Context) => void> = { 'index.html': () => {} }
  preload: (w: Context, path: string) => void = () => {}
  info: Record<string, unknown>

  constructor(info: Record<string, unknown> = {}) {
    this.info = {
      name: 'Demo', version: '1.2.3', platform: 'darwin', arch: 'arm64', appPath: '/apps/demo', exePath: '/bin/demo', home: '/Users/me', temp: '/tmp',
      userData: '/Users/me/Library/Application Support/Demo', argv: ['demo'], env: { PWD: '/work' }, locale: 'en-GB', dark: false, width: 0, height: 0, scale: 2, ...info,
    }
  }
  async context(ctx: number): Promise<Context> {
    const global: any = vm.createContext({ console: { log: () => {}, error: (...a: any[]) => this.logs.push(a.map(String).join(' ')) }, URL, URLSearchParams, setTimeout, queueMicrotask })
    // The part of packages/runtime that this package needs, as its README describes it.
    vm.runInContext(`(bridge => {
      const listeners = {}, replies = new Map(); let n = 0
      bridge.onmessage = json => {
        const m = JSON.parse(json)
        if (m.k === 'reply') { const r = replies.get(m.id); m.ok ? r.resolve(m.v) : r.reject(Object.assign(new Error(m.e.message), { code: m.e.code })) }
        else for (const f of listeners[m.k === 'post' ? 'post' : m.n] ?? []) m.k === 'post' ? f(m.d, m.from, m.user, m.world) : f(m.d, m.w)
      }
      bridge.rt = {
        ctx: bridge.ctx, info: bridge.info,
        call: (m, a) => new Promise((resolve, reject) => { replies.set(++n, { resolve, reject }); bridge.send(JSON.stringify({ k: 'call', id: n, m, a })) }),
        post: (to, d, world) => bridge.send(JSON.stringify({ k: 'post', to, d, world })),
        on: (name, f) => { (listeners[name] ??= []).push(f); return () => {} },
      }
      // Stands for the runtime's checked codec
      bridge.rt.pack = v => { if (typeof v === 'function') throw new Error('An object could not be cloned.'); return v === undefined ? null : v }
      bridge.rt.unpack = x => { if (x && x.forged) throw new Error('forged'); return x }
      bridge.rt.ports = { take: names => names.map(name => ({ name })), send: list => list.map(p => p.name) }
      globalThis.__dominion = bridge
    })`, global)({ ctx, info: structuredClone(this.info), random: (n: number) => randomBytes(n).toString('hex'), send: (json: string) => { working++; setImmediate(() => this.receive(ctx, JSON.parse(json)).finally(() => { working-- })) } })
    const load = loader(global)
    const c = { global, run: (code: string) => vm.runInContext(code, global), bridge: global.__dominion, load: (f: string) => load(src + f), electron: await load(src + 'index.ts') }
    this.contexts.set(ctx, c)
    return c
  }
  send(ctx: number, m: object) { this.contexts.get(ctx)?.bridge.onmessage(JSON.stringify(m)) }
  event(n: string, w = 0, d: object = {}) { this.send(0, { k: 'ev', n, w, d }) }

  async receive(from: number, msg: any) {
    if (msg.k === 'post') { this.posts.push(msg); return this.send(msg.to, { k: 'post', from, d: msg.d, world: this.world(from, msg) }) }
    const { m, a = {}, id } = msg
    this.calls.push({ m, a })
    try {
      const v = this.answers[m] ? this.answers[m](a) : await this.command(m, a)
      this.send(from, { k: 'reply', id, ok: true, v: v ?? null })
    } catch (e: any) {
      this.send(from, { k: 'reply', id, ok: false, e: { code: e.code ?? 'ERR', message: e.message } })
    }
  }
  async command(m: string, a: any) {
    if (m === 'window.preventClose') a.on ? this.prevent.add(a.id) : this.prevent.delete(a.id)
    if (m === 'window.destroy') { this.contexts.delete(a.id); this.event('window:closed', a.id) }
    if (m === 'window.load') {
      if (!this.pages[a.page]) throw new Error(`no page ${a.page}`)
      const w = await this.context(a.id)
      if (a.preload) this.preload(w, a.preload)
      this.pages[a.page](w)
    }
    if (m === 'app.exit') this.exited = a.code
  }
  /** The user clicks the close button. */
  userClose(id: number) {
    if (this.prevent.has(id)) this.event('window:close', id)
    else { this.contexts.delete(id); this.event('window:closed', id) }
  }
  /** Plays the core, which knows the context a message came from. Here a window has one, so a test can say which it stands for. */
  world: (from: number, msg: any) => 'preload' | undefined = from => this.calls.some(c => c.m === 'window.load' && c.a.id === from && c.a.isolate) ? 'preload' : undefined
  sent(m: string) { return this.calls.filter(c => c.m === m).map(c => c.a) }
}

/** A ready app with `n` open windows showing index.html. */
export async function start(n = 0, info?: Record<string, unknown>) {
  const core = new Core(info), main = await core.context(0)
  core.event('app:ready')
  const windows: any[] = []
  for (let i = 0; i < n; i++) {
    windows.push(new main.electron.BrowserWindow({ webPreferences: { preload: 'preload.js' } }))
    await windows[i].loadFile('index.html')
  }
  return { ...main.electron, core, main, windows, renderer: (i: number) => core.contexts.get(windows[i].id)! } as { core: Core; main: Context; windows: any[]; renderer(i: number): Context; [name: string]: any }
}
