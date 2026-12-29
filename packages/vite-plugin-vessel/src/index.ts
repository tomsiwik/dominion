import type { Plugin, PluginOption, UserConfig } from 'vite'
import type { AppManifest } from '@dominion/protocol'
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileCss } from '@dominion/css/next/compile'
import { zero, type ZeroOptions } from '@dominion/wasm'
import { ascii, compile, defines, isServerOnly, parsePage, refreshRuntime } from './vessel.ts'
import { readHtml, type Code } from './html.ts'
import { nodeDefines, nodeModules } from './node.ts'

export interface DominionOptions {
  /** Default: electron/main.ts */
  main?: string
  /** Default: electron/preload.ts, when it exists */
  preload?: string
  /** Default: index.html. TanStack Start apps always have one page, index.html. */
  pages?: string[]
  /** Default: true, as in Electron. Set it to false if the windows set webPreferences.contextIsolation to false. Pages may use ipcRenderer then. */
  contextIsolation?: boolean
  /** Settings for zerolang modules, see @dominion/wasm */
  zero?: ZeroOptions
}
export type VesselOptions = DominionOptions

/** Vite's helper for import(). It adds link tags for chunks, and here everything is in one script. */
const preload = '\0vite/preload-helper.js'
const outDir = 'dist/dominion'
const start = 'virtual:tanstack-start-client-entry'
const own = (name: string) => fileURLToPath(import.meta.resolve(name))
const styleUrl = /^([^?]+\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss))\?url$/
const packages: Record<string, string> = {
  '@dominion/react': own('@dominion/react'),
  'react-dom': own('@dominion/react'),
  'react-dom/client': own('@dominion/react/client'),
}
/** runtime.js creates the document, so page scripts have to use its DOM classes and not a second copy. */
const runtimeEntry = `import * as dom from ${JSON.stringify(own('@dominion/dom'))}
__dominion.shared = { dom }
import ${JSON.stringify(own('@dominion/runtime'))}`
const sharedDom = 'module.exports = __dominion.shared.dom'
/** Only pages get these. */
const stubs: Record<string, string> = {
  '@tanstack/react-devtools': 'export const TanStackDevtools = () => null',
  '@tanstack/react-start/client-rpc': `export const createClientRpc = id => Object.assign(
    async () => { throw new Error('Server functions do not run in Dominion yet. Use ipcMain.handle(), and ipcRenderer.invoke() in a preload script. Function: ' + id) },
    { url: '', serverFnMeta: { id }, [Symbol.for('TSS_SERVER_FUNCTION')]: true })`,
}

/** Builds the project as a Dominion app. It leaves JSX and components to the framework's own Vite plugin. */
export function dominion(options: DominionOptions = {}): Plugin[] {
  let root = '', publicDir = ''
  /** Environment name to page file */
  const pages = new Map<string, string>()
  const isPage = (name: string) => pages.has(name)
  const local = (id: string) => id.startsWith(root + '/') && !id.includes('/node_modules/')

  const build: Plugin = {
    name: 'dominion:build',
    apply: 'build',
    // After tanstackStart()'s own config hook, which has enforce: 'pre'
    config(config): UserConfig {
      // Vite gives modules their path without links, so the root needs the same form.
      root = realpathSync(resolve(config.root ?? process.cwd()))
      const find = (path: string | undefined, name: string) =>
        path ? resolve(root, path) : ['ts', 'mts', 'js', 'mjs'].map(ext => join(root, 'electron', `${name}.${ext}`)).find(existsSync)
      const main = find(options.main, 'main'), preloadScript = find(options.preload, 'preload')
      if (!main) throw new Error('vessel() needs electron/main.ts, the script that opens the first window.')

      const input = config.environments?.client?.build?.rolldownOptions?.input as Record<string, string> | undefined
      const isStart = input?.index === start
      const scripts: Record<string, Record<string, string>> = { runtime: { runtime: '\0dominion-runtime' }, main: { main } }
      if (preloadScript) scripts.preload = { preload: preloadScript }
      const files = isStart ? ['index.html'] : options.pages ?? ['index.html']
      files.forEach((file, i) => {
        const env = i ? `page${i}` : 'client', name = basename(file, '.html')
        if (scripts[name]) throw new Error(`Rename ${file}. ${name}.js is one of Dominion's own scripts.`)
        pages.set(env, file)
        scripts[env] = { [name]: isStart ? '\0dominion-start' : `\0dominion-page:${resolve(root, file)}.js` }
      })
      if (input) delete input.index

      return {
        base: '/',
        resolve: { dedupe: ['react'] },
        worker: { format: 'iife' },
        environments: Object.fromEntries(Object.entries(scripts).map(([env, entry]) => [env, {
          consumer: 'client',
          define: env === 'main' || env === 'preload' ? nodeDefines : env === 'runtime' ? {} : { 'import.meta.url': 'location.href' },
          build: {
            outDir, emptyOutDir: false, copyPublicDir: env === 'client', minify: true, modulePreload: false,
            // The files are on this disk, so data: URLs would only cost memory. One style file, which `finish` compiles.
            assetsInlineLimit: 0, cssCodeSplit: false, cssMinify: false,
            rolldownOptions: {
              input: entry,
              onLog: (level, log, next) => { if (log.code !== 'MODULE_LEVEL_DIRECTIVE') next(level, log) },
              output: { format: env === 'runtime' ? 'iife' : 'es', codeSplitting: false, entryFileNames: '[name].js', assetFileNames: 'assets/[name]-[hash][extname]' },
            },
          },
        }])),
        builder: {
          sharedPlugins: true,
          // Replaces tanstackStart()'s, so its ssr environment is never built.
          async buildApp(builder) {
            const dir = join(root, outDir)
            rmSync(dir, { recursive: true, force: true })
            for (const env of Object.keys(scripts)) await builder.build(builder.environments[env])
            const { name = 'app', productName, version = '0.0.0' } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
            const manifest: AppManifest = {
              name: productName ?? name, version, main: 'main.js', runtime: 'runtime.js',
              pages: Object.fromEntries([...pages].map(([env, file]) => [basename(file), Object.keys(scripts[env])[0] + '.js'])),
            }
            writeFileSync(join(dir, 'dominion.json'), JSON.stringify(manifest, null, 2) + '\n')
          },
        },
      }
    },
  }

  const resolver: Plugin = {
    name: 'dominion:resolve',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) { publicDir = config.publicDir },
    async resolveId(source, importer) {
      if (source.startsWith('\0dominion-') || inline.test(source)) return source
      if (packages[source]) return packages[source]
      if (source === 'electron') return own(`@dominion/electron/${this.environment.name === 'main' ? 'main' : 'renderer'}`)
      if (/^electron\/(main|renderer|common)$/.test(source)) return own(`@dominion/${source}`)
      if (source.startsWith(preload)) return preload
      if (!isPage(this.environment.name)) {
        if (!isBuiltin(source)) return
        const name = source.replace('node:', '')
        if (nodeModules[name]) return nodeModules[name]
        this.error(`Dominion has no Node, so ${source} is not available. Imported by ${importer}.`)
      }
      if (source === '@dominion/dom') return '\0dominion-dom'
      if (stubs[source]) return `\0dominion-stub:${source}`
      if (!importer) return
      const [, file] = source.match(styleUrl) ?? []
      if (file) {
        const found = await this.resolve(file, importer, { skipSelf: true })
        return found && `\0dominion-css:${found.id}.js`
      }
      if (!local(importer)) return
      const from = relative(root, importer)
      const refuse = (what: string) => this.error(
        `Server-only dependency reached a page. ${from} → ${what}. Move it to electron/main.ts and offer it to the page from a preload script, with contextBridge.exposeInMainWorld().`)
      if (isBuiltin(source) || isServerOnly(source)) refuse(source)
      const found = await this.resolve(source, importer, { skipSelf: true })
      if (found && local(found.id) && isServerOnly(relative(root, found.id))) refuse(relative(root, found.id))
      return found
    },
    async load(id) {
      if (id.startsWith('\0dominion-stub:')) return stubs[id.slice(15)]
      if (id === preload) return `export const __vitePreload = load => load()\nexport const __vitePreloadThunk = load => load().then(then => then())`
      if (id === '\0dominion-start') return startEntry
      if (id === '\0dominion-runtime') return runtimeEntry
      if (id === '\0dominion-dom') return sharedDom
      if (id.startsWith('\0dominion-page:')) {
        const file = id.slice(15, -3)
        this.addWatchFile(file)
        return pageEntry(file, root, publicDir)
      }
      const [, file, kind, n] = id.match(inline) ?? []
      if (file) return (readHtml(readFileSync(file, 'utf8'))[kind === 'css' ? 'styles' : 'modules'][Number(n)] as { text: string }).text
      // The page has one compiled sheet, so the URL is only a name.
      if (id.startsWith('\0dominion-css:')) return `import ${JSON.stringify(id.slice(14, -3))}\nexport default ${JSON.stringify(basename(id, '.js'))}`
    },
  }

  /** Makes each bundle a classic script, with its compiled styles in front. */
  const finish: Plugin = {
    name: 'dominion:finish',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const runtime = this.environment.name === 'runtime'
        const shares = options.contextIsolation === false
        if (isPage(this.environment.name)) for (const id of this.getModuleInfo(own('@dominion/electron/renderer'))?.importers ?? []) {
          const [name] = this.getModuleInfo(id)?.code?.match(/\b(?:ipcRenderer|contextBridge)\b/) ?? []
          const what = `${relative(root, id)} uses ${name} in a page. Only a preload script may. Use it there, and give the page what it needs with contextBridge.exposeInMainWorld(). If the window sets webPreferences.contextIsolation to false, set contextIsolation: false in vessel() or dominion() too.`
          // A library may never reach that code in a page.
          if (name) local(id) && !shares ? this.error(what) : this.warn(shares ? `${relative(root, id)} uses ${name} in a page. That works only in windows with webPreferences.contextIsolation: false.` : what)
        }
        let css = ''
        for (const [file, item] of Object.entries(bundle)) if (item.type === 'asset' && item.names.includes('style.css')) {
          css = `__dominion.shared.dom.addStyleSheet(${JSON.stringify(compileCss(String(item.source), 'style.css'))});`
          delete bundle[file]
          if (this.environment.name === 'preload' && !shares) this.error('The preload script imports CSS, but it has a context of its own. Import it in the page.')
        }
        for (const item of Object.values(bundle)) if (item.type === 'chunk')
          // A function, because a classic script has no top-level await.
          item.code = await ascii(runtime ? item.code : `(async()=>{"use strict";${css}${item.code}\n})().catch(reportError)`)
      },
    },
  }

  /** Shader files are text, unless a plugin such as vite-plugin-glsl has turned them into a module. */
  const shaders: Plugin = {
    name: 'dominion:shaders',
    enforce: 'post',
    transform: {
      filter: { id: /\.(?:wgsl|glsl|vert|frag|vs|fs)$/ },
      handler: code => /^\s*(?:export|import)\s/m.test(code) ? undefined : { code: `export default ${JSON.stringify(code)}`, map: null, moduleType: 'js' },
    },
  }
  return [build, resolver, zero(options.zero), finish, shaders]
}

/** Files of the project's own kind, not the parts of a Vue or Svelte component, whose type is in the query */
const compiled = /^[^?]+\.(?:[cm]?tsx?|jsx)(?:$|\?)/
const jsxPlugins = /^(?:vite:)?(?:react|preact|solid|vue-jsx|qwik)/
/** The project's own React. One in a folder above it says nothing about this project. */
function hasReact(root: string): boolean {
  const { dependencies, devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  return Boolean({ ...dependencies, ...devDependencies }.react) || existsSync(join(root, 'node_modules/react'))
}
async function pluginNames(list: PluginOption): Promise<string[]> {
  const plugin = await list
  if (!plugin) return []
  return Array.isArray(plugin) ? (await Promise.all(plugin.map(pluginNames))).flat() : [plugin.name]
}

/** dominion(), and Vessel's React compiler when React is installed and no other plugin compiles its JSX. */
export function vessel(options: VesselOptions = {}): Plugin[] {
  let root = '', serve = false, dev = false, active = false
  const local = (id: string) => id.startsWith(root + '/') && !id.includes('/node_modules/')
  const jsx: Plugin = {
    name: 'dominion:vessel',
    async config(config, { command }) {
      active = hasReact(resolve(config.root ?? process.cwd())) && !(await pluginNames(config.plugins)).some(name => jsxPlugins.test(name))
      // Vessel's compiler takes the place of Vite's own JSX and TypeScript transform, in workers too.
      if (active) return { oxc: { exclude: compiled }, define: command === 'build' ? defines(false) : {}, worker: { plugins: () => [jsx] } }
    },
    configResolved(config) {
      root = realpathSync(config.root)
      serve = config.command === 'serve'
      dev = !config.isProduction
    },
    transform: {
      filter: { id: compiled },
      async handler(source, id) {
        if (!active) return
        const file = id.replace(/\?.*$/, '')
        const refresh = serve && this.environment.name === 'client' && local(file) && /x$/.test(file) && !source.includes('import.meta.hot')
        const out = await compile(source, relative(root, file), serve && dev, refresh)
        if (refresh && onlyComponents(source, file))
          out.code += '\nimport.meta.hot?.accept(() => globalThis.__blessRefresh?.perform(() => {}))'
        return { ...out, moduleType: 'js' }
      },
    },
  }

  /** `vite dev` shows the app in a browser, with stock react-dom and Vessel's Fast Refresh. */
  const refresh: Plugin = {
    name: 'dominion:refresh',
    apply: 'serve',
    // TanStack Start imports /@react-refresh by itself and expects this export.
    resolveId: id => id === '/@react-refresh' ? id : undefined,
    load: async id => id === '/@react-refresh' ? await refreshRuntime() + '\nexport const injectIntoGlobalHook = () => {}' : undefined,
    transformIndexHtml: () => active ? [{ tag: 'script', attrs: { type: 'module', src: '/@react-refresh' } }] : undefined,
  }
  return [...dominion(options), jsx, refresh]
}

/** A script or style written inside an HTML page. Its id keeps the page's path, so relative imports work. */
const inline = /^(.+\.html)\?dominion-(js|css)=(\d+)\.\w+$/

/** The module that builds a page and then runs its scripts, in the order of a browser. */
function pageEntry(file: string, root: string, publicDir: string): string {
  const plain = (url: string) => decodeURI(url.replace(/[?#].*$/, ''))
  const locate = (url: string) => plain(url).startsWith('/') ? join(root, plain(url)) : resolve(dirname(file), plain(url))
  const assets: string[] = []
  const page = readHtml(readFileSync(file, 'utf8'), url => {
    // As in Vite, files in public/ keep their URL and files of the project get a new one.
    if (existsSync(join(publicDir, plain(url))) || !existsSync(locate(url))) return url
    return `\0${assets.push(locate(url)) - 1}\0`
  })
  const text = (s: string) => JSON.stringify(s).replace(/\\u0000(\d+)\\u0000/g, '"+asset$1+"')
  const path = (code: Code, kind: 'js' | 'css', n: number) => JSON.stringify('src' in code ? locate(code.src) : `${file}?dominion-${kind}=${n}.${kind}`)
  const set = (target: string, all: Record<string, string>) => Object.entries(all).map(([k, v]) => `${target}.setAttribute(${JSON.stringify(k)}, ${JSON.stringify(v)})`)
  const classic = page.scripts.map(code => {
    if ('text' in code) return code.text
    const found = [join(publicDir, plain(code.src)), locate(code.src)].find(existsSync)
    if (!found) throw new Error(`${file} loads the script ${code.src}, which is not a file of the project.`)
    return readFileSync(found, 'utf8')
  })
  return [
    ...page.styles.map((code, n) => `import ${path(code, 'css', n)}`),
    ...assets.map((asset, n) => `import asset${n} from ${JSON.stringify(asset + '?url')}`),
    'const { rt } = __dominion',
    'rt.loading?.()',
    ...set('document.documentElement', page.html), ...set('document.body', page.body),
    page.title === undefined ? '' : `document.title = ${JSON.stringify(page.title)}`,
    page.markup.head && `document.head.innerHTML = ${text(page.markup.head)}`,
    page.markup.body && `document.body.innerHTML = ${text(page.markup.body)}`,
    ...classic.map(code => `try { (0, eval)(${JSON.stringify(code)}) } catch (error) { reportError(error) }`),
    // Once rt.ready resolves, localStorage has its values. A module that fails does not stop the next one.
    'let last = rt.ready',
    ...page.modules.map((code, n) => `last = last.then(() => import(${path(code, 'js', n)})).catch(reportError)`),
    'last.then(() => rt.loaded?.())',
  ].filter(Boolean).join('\n')
}

/** A module may swap itself only if it exports components and nothing else. */
function onlyComponents(source: string, file: string): boolean {
  const names: string[] = []
  for (const s of parsePage(source, file).program.body) {
    if (s.type === 'ExportAllDeclaration') return false
    if (s.type === 'ExportDefaultDeclaration') names.push(s.declaration.id?.name ?? s.declaration.name ?? '')
    if (s.type !== 'ExportNamedDeclaration' || s.exportKind === 'type') continue
    for (const d of s.declaration?.declarations ?? (s.declaration ? [s.declaration] : [])) names.push(d.id?.name ?? '')
    for (const d of s.specifiers) names.push(d.exported.name ?? '')
  }
  return names.length > 0 && names.every(name => /^[A-Z]/.test(name))
}

const startEntry = `
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { getRouter } from '#tanstack-router-entry'
__dominion.rt.ready.then(getRouter).then(router => createRoot(document).render(createElement(RouterProvider, { router })))
`
