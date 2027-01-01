<h1><img src="docs/assets/hero.svg" alt="Dominion"></h1>

**desktop apps with Electron's API**, written in [Blood](https://blood-lang.org). no Chromium and no Node in the app. the command is `dominion`.

**it is young.** macOS on Apple silicon only. see [which Electron features work and what remains](docs/ELECTROBUN.md#electron-compatibility). nobody has audited its security.

## small

an app is a 3.5 MB download. the program inside is 6.3 MB.

pages run in the WebKit that macOS already has. the main process runs in [Cottontail](cottontail), a JavaScript runtime in Blood built on a port of QuickJS.

## quick

230 ms from start to a loaded page. 75 ms to the first line of your script.

the main process takes 31 MB of memory. WebKit's own processes take about 136 MB more.

how these were measured, and what did not help: [docs/SPEED.md](docs/SPEED.md).

## electron's api

`import` from `electron` as before.

```ts
import { app, BrowserWindow } from "electron";

await app.whenReady();
const window = new BrowserWindow({ width: 1100, height: 800 });
window.loadURL("views://main/index.html");
```

or use the smaller API underneath.

```ts
import { BrowserWindow } from "dominion/main";

new BrowserWindow({
	title: "Hello World",
	url: "views://main/index.html",
	frame: { x: 200, y: 160, width: 800, height: 600 },
});
```

## vite

pages are built with Vite. a page gets the `VITE_` values of the build and nothing else of its environment.

templates: `hello-world`, `multi-window`, `react-tailwind-vite`, `solid`, `svelte`, `tanstack-start`, `tray-app`, `vanilla-vite`, `vue`.

## native ui

`createUI` draws DOM and CSS with our own renderer, without a web view. laying out 1,000 new table rows takes 5.3 ms.

## signed apps and updates

`dominion bundle` makes a signed `.app`. `dominion release` writes the files for your release host, and apps update themselves from there.

## try it

you need [mise](https://mise.jdx.dev) and Xcode's command line tools.

    mise install
    package/release/build.sh bin        # about 3 minutes
    bin/dominion init hello
    cd hello
    npm install
    ../bin/dominion dev

`dominion help` lists the other commands.

## check a change

Run `pnpm test:unit` for TypeScript behavior or `pnpm test:boundary` for the focused Blood and macOS tests. Neither starts the app. See [which tests to run](docs/ELECTROBUN.md#testing-a-change).

## layout

| path | contents |
| --- | --- |
| `package/src/core`, `platform`, `native` | windows, views, menus, dialogs, updates, and what they ask of macOS |
| `package/src/launcher`, `extractor`, `cli` | the program in each app, installers and patches, the `dominion` command |
| `package/src/sdks/main`, `electron` | the main-process API, and Electron's on top of it |
| `package/src/preload`, `browser` | what runs in pages |
| `package/src/ui-core` | our renderer: layout, text, painting, input |
| `cottontail` | the JavaScript runtime |
| `templates`, `kitchen` | starters, and one app that tries every feature |
| `packages`, `examples`, `bench` | the earlier renderer for React, with its tests and benchmarks |

## more

- [how it follows Electrobun, and known gaps](docs/ELECTROBUN.md)
- [size and speed](docs/SPEED.md)
- [what a review found, fixed and left open](docs/REVIEW.md)
- [licences of ported code](package/NOTICE.md)

the title picture is set in [Anton](https://github.com/googlefonts/AntonFont) and [OpenMono](https://github.com/anomalyco/openmono), as outlines. both fonts are under the SIL Open Font License.

## licence

[MIT + No Capture (MITNC-1.1)](LICENSE). it covers this repository with its whole history, and all work on it before the first commit. ported parts keep the licences named in [package/NOTICE.md](package/NOTICE.md).
