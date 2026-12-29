# Dominion

A desktop app framework with Electron's API, Tauri's repo shape and a Blood core. React renders to native GPU-drawn UI. There is no Chromium, webview or Node in a shipped app.

## Decisions

| Question | Decision | Why |
| --- | --- | --- |
| Drawing | Blood's `pkg/ui` (Metal on macOS) | The rendering is meant to be native, so a webview is out |
| JavaScript | The system's JavaScriptCore | Adds nothing to the app's size. Vessel's portable V8 host is the later path for Linux and Windows |
| React | React 19 with our own `react-reconciler` host. `react-dom` is aliased to it | Vessel uses stock React too. App code keeps `import ... from "react"` |
| Compiler | `vessel()` Vite plugin built on `vessel-react`'s compiler modules, in the place of `react()` | |
| App API | `import { app, BrowserWindow, ipcMain } from "electron"` | Types come from Electron's own `electron.d.ts`. Anything not built yet throws `ERR_DOMINION_NOT_IMPLEMENTED` and is listed in `docs/PARITY.md` |
| System core | Blood, in `crates/dominion` | Every native call is a Blood command, so an app can add its own in Blood |

## Process model

One process. One JS context for main, and one per window. They share nothing and talk through Blood. Everything runs on the main thread in the POC.

## Layout

```
crates/dominion        core: app loop, windows, commands, IPC routing, binary entry (Blood)
crates/dominion-js     JavaScriptCore host (C and Blood)
crates/dominion-view   node tree and drawing (Blood)
packages/protocol      the message types shared by both sides
packages/runtime       globals JavaScriptCore lacks: timers, console, URL, storage, matchMedia
packages/css           CSS compiler (build time) and style resolver (run time)
packages/react         React host, small DOM, react-dom replacement
packages/electron      the `electron` module and the parity report
packages/vite-plugin-vessel   `vessel()`
packages/cli           `dominion dev | build | start | bundle`
examples/              helloworld, tanstack-start
```

## Stages

1. POC, macOS arm64. Its three goals are performance, React compatibility, and TanStack Start's stock starter with Vite and Tailwind working as intended. See the gates below.
2. TanStack server functions in the main context, HMR with state kept, menus and tray, images and SVG, devtools.
3. Electron parity by module, tracked in `docs/PARITY.md`.
4. Linux and Windows with V8, signing, updater, plugins.

## Out of reach for native drawing

`webContents.executeJavaScript` on arbitrary web pages, `<webview>`, Chrome extensions, printing web pages and `session` web request hooks depend on a browser engine. They need an optional WKWebView surface, which is a stage 3 decision.

## POC gates

| Goal | Gate |
| --- | --- |
| Starter | `examples/tanstack-start` keeps the stock `src/`. Only `vite.config.ts`, `package.json` and the added `electron/main.ts` differ. It builds, opens, shows its Tailwind styles, and an automated click on About changes the route |
| React | `tests/compat` runs the same components on `react-dom` and on Dominion and compares the results. Every difference is listed in `docs/REACT.md` |
| Performance | `bench` runs the same apps on Dominion and Electron on the same machine and writes `docs/BENCHMARKS.md`: app size, start to first frame, memory of all processes, and time to create, update, swap and clear rows |

## Stage 2: the web platform

Asked for: zerolang for wasm, shaders, canvas, example apps from their original creators (Solid, React and other Vite frameworks), Tailwind and CSS without visible differences, CSS-in-JS, Motion.

**Renderer.** `pkg/ui` keeps the windows. It no longer draws pages: it has no letter spacing, rotation or free gradient angles, and it blends in linear light. `crates/dominion-view` lays pages out in Blood (block, inline, flex, grid, absolute, sticky), measures text with CoreText and paints with one `CALayer` per painted node. Layers exist only near the visible area. Measured before deciding (`-O2`, load 45): 200 rows with letter spacing took 5 to 7 ms from text to commit, 1,000 took 27 to 37, and transforming 1,000 layers about 1.

**DOM.** `packages/dom` is a framework-neutral DOM. `packages/react` is one user of it. Solid, Vue, Svelte, Preact, Lit and plain JS use it directly, with their own Vite plugins beside `vessel()`.

**CSS.** Sheets known at build time are compiled then. `packages/css` also parses at run time, for `insertRule`, `<style>` and `el.style`, so CSS-in-JS works.

**Graphics.** `crates/dominion-gfx`: canvas 2D on CoreGraphics, WebGL 1 and 2 on the system's OpenGL, WebGPU on Metal. Each canvas is an IOSurface shown by its layer.

**WebAssembly.** JavaScriptCore runs it. Modules of our own are zerolang: bytes written by hand in `.hex`, checked and packed by `zero`. No compiler makes them, which is zerolang's rule. Other people's `.wasm` files run unchecked.

**Native features.** Written in TypeScript. `crates/dominion-native` is the only native part: a small bridge over the system's libffi that calls C functions and Objective-C methods, and lets JS define classes, blocks and callbacks. It exists in the main context only. Pages reach native features through IPC, as in Electron. Layers: `packages/native` (typed bridge, memory, threads), then one TypeScript file per feature, then the Electron modules on top. Adding a feature means adding a TypeScript file, with no Rust, C++ or Objective-C build. Tested before deciding: AppKit calls, a JS-defined class called back by the system, about 0.3 microseconds a call, and the same under the hardened runtime. A mistake in a signature can crash the app, so signatures come from the system's own metadata or are checked against it.

**Upstream examples.** `examples/upstream` lists repositories pinned to a commit and fetches them; their code isn't copied here, because some have no license. An example passes when its source is unchanged except its Vite config and package.json, and its screenshot matches Chromium's.

Gates: `docs/CSS.md`, `docs/EXAMPLES.md` and `docs/BENCHMARKS.md` hold measured results, failures included.
