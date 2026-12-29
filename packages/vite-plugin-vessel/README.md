# @dominion/vite-plugin-vessel

Builds a React app into a directory the Dominion host can run. It goes where `react()` from `@vitejs/plugin-react` would:

```ts
import { vessel } from '@dominion/vite-plugin-vessel'

export default defineConfig({ plugins: [tailwindcss(), tanstackStart(), vessel()] })
```

App code keeps importing `react`, `react-dom/client` and `electron`. `vite build`, `vp build` and `dominion build` do the same thing.

Options, all optional: `main` (default `electron/main.ts`), `preload` (default `electron/preload.ts`, if it exists), `pages` (default `['index.html']`).

## Output

`dist/dominion` holds `dominion.json`, `runtime.js`, `main.js`, `preload.js` and one script per page, named after its HTML file. Each is a minified classic script with nothing left to load: `import()` becomes a function call. `public/` and imported assets are copied next to them.

`runtime.js` creates the document, so it holds the DOM classes and page scripts use them through `__dominion.shared`.

## What comes from Vessel

`vessel-react` is pinned to 0.2.0-alpha.24. Its package exports hide the compiler, so `src/vessel.ts` loads the files by path and refuses any other version.

| Job | Code |
| --- | --- |
| TypeScript and JSX | Vessel's esbuild with the settings of its `build.mjs`. Vite's own transform is off |
| Which files are server-only | `serverOnly` from `compile-plugins.mjs`: `*.server.*`, `server.*`, environment files, keys |
| Removing `load`, `action` and the other server exports, with their imports | `splitPage` from `split.mjs`. Only in files named `page.tsx` or `page.jsx`, which is what Vessel calls a page |
| Build mode values such as `NODE_ENV` | `buildModeDefines` from `split.mjs` |
| Fast Refresh | `refreshSource` from `compile-plugins.mjs` and the runtime `refresh.mjs`, in `vite dev` only |

## What does not

- React. It is stock React 19 here and in Vessel. `react-dom` is `packages/react`.
- Bundling, minifying and module resolution: Vite's Rolldown.
- CSS. Vite and Tailwind process it, then `packages/css` compiles it.
- The error for a server-only import. The rule is Vessel's, the check is ours, because Vessel's is an esbuild plugin.
- `staticView`, which finds pages that need no JavaScript. A native window always needs it.
- `checkBrowserGlobals`. It rejects `VITE_*` variables, which Vite apps use.
- Vessel's router, server and `load()` data. A page's `load` is removed, and nothing calls it.

## TanStack Start

`src/` stays as generated. `tanstackStart()` plans a `client` and an `ssr` environment. `vessel()` gives `client` another entry, which renders the app's `getRouter()` into the document, and replaces `builder.buildApp`, so `ssr` is never built and no server starts. Start's router generator, route splitting and compiler still run.

- A server function rejects with a message that names it. Use `ipcMain.handle()`.
- `@tanstack/react-devtools` renders nothing in a build.
- `<ScriptOnce>` does nothing, because it only runs in server-rendered HTML.

## Main and preload scripts

There is no Node. `path`, `url`, `events`, `process` and `fs/promises` come from `packages/electron`; any other Node module fails the build. `__dirname`, `import.meta.dirname` and `import.meta.url` point at the app directory.

## `vite dev`

Shows the app in a browser with stock `react-dom` and Fast Refresh. Preload APIs do not exist there. For the native window use `dominion dev`.

## Limits

- Inline `<script>` and `<style>` in an HTML page fail the build.
- Tailwind does not run on CSS modules.
- `?url` CSS applies when its module loads, not when a `<link>` to it renders.
