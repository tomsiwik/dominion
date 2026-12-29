# Size and speed

Measured on 29 December 2026 on an M5 Pro with a load of 10 to 20, so times are for comparison only. "Before" is the same morning.

| | Before | Now |
|---|---|---|
| Hello World, zipped | 4.30 MB | 3.64 MB |
| `launcher` | 7.68 MB | 6.34 MB |
| Main script of Hello World, release | 253 KB | 113 KB |
| Start to the script's first line | 97 to 108 ms | 75 ms |
| Start to the page's `dom-ready` | 254 to 286 ms | 230 ms |
| Backend's memory in Hello World | 34 MB | 31 MB |
| Layout of 1,000 new rows | 11.4 ms | 5.3 ms |
| Layout of 10,000 new rows | 131 ms | 50 ms |
| `json` / `ipc` in the launcher, CPU | 114 / 96 ms | 71 / 68 ms |

`ipc` is the shape of a message written and parsed as JSON in one process. No message between a page and the main process has been timed. The launcher is trained on these same programs, so other scripts gain less.

The memory excludes WebKit's processes: 106 MB for its GPU process, 25 for the page and 5 for the network.

## What helped

- **Words are measured from their letters** (`ui-core/macos/text.blood`). CoreText's lines teach how far each letter moves the next. A new word whose pairs are known is a sum. A font in which a pair ever differs is measured the old way. The test in `macos/draw_tests.blood` compares 1,792 texts in each of 5 fonts with CoreText. A wider check, 153 fonts with 4,400 texts each and no width that differed, was a program outside this repo.
- **CoreText's attribute names are looked up once**, not for every line. That was more than half of the cost of a word.
- **One copy of QuickJS and of the renderer.** Blood compiles a function again for every set of layers it is used with. Child scripts, and the two users of the renderer's input, had their own sets. `launcher.host.Core` and `ui_view.held_back` say how they share one.
- **A build from a profile**: `package/release/build.sh OUT` builds the launcher, lets it work for a while in hidden windows, and builds it again with what it learned.
- **QuickJS finds line numbers from marks** (patch 0007): compiling the script of an app takes half the time.
- **WebGPU and canvas are in a file of their own**, which is loaded when an app uses them, and the preload script is minified in release builds (`config/build.mjs`).

## What did not help, and is not in

- `--opt s --lto full`: 5.3 MB, but `loop` is 10 % slower, and with a profile `json` takes 45 % longer than with the profile alone. `--opt z` makes JSON more than twice as slow.
- Loading WebKit's libraries on a second thread at the start: nothing measurable. AppKit and WebKit take about 140 ms in any program.
- Reading fonts ourselves, as bloodpdf and bloodmotion do: the system font's widths come out up to 2.5 px wrong.

## Where the rest goes

- 10,000 rows: 50 ms of layout for 60,000 boxes. Nothing lays out only the visible rows yet; `content-visibility` is parsed and ignored.
- `createUI` runs the DOM and CSS in QuickJS, without a JIT: 1,000 new rows take about 80 ms, 6 of them in layout. No function stands out.
- Panic messages and source locations: 0.72 MB of the launcher. Blood has no option to leave them out.

`package/checks/ui-bench.ts` times steps on a table of 1,000 rows.
