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

## WebSocket receive buffers, 30 December 2026

[Smooth's Blood code](https://github.com/Mrgon134/smooth-blood/blob/main/blood/main.blood) uses fixed-point math for motion. It returns a position and velocity in one integer and packs four tile coordinates into another. Its [page](https://github.com/Mrgon134/smooth-blood/blob/main/web/index.html) instantiates the module once and uses the exports from animation callbacks. The [build](https://github.com/Mrgon134/smooth-blood/blob/main/build.sh) uses `--opt z` for size. The source explains how it limits work and allocations. It also has a JavaScript fallback, and limits wave redraws to roughly 30 Hz.

The published 5,617-byte module has no imports. In a separate Node 26.15.1 probe, its packed spring step took 30.7 ns per call including unpacking, versus 47.7 ns for its JavaScript fallback. Both agreed on 4,096 inputs. The easing export took 4.0 ns versus 3.1 ns for equivalent integer arithmetic in JavaScript. Smooth's own floating-point easing fallback rounds differently on 448 of the 1,001 inputs from 0 to 1,000. These are isolated calculations in V8. They do not measure frame rate in WebKit.

For these medians, instantiate once, warm up three rounds, then alternate both functions for nine rounds of 65,536 calls. For zero-based index `i`, pass `i % 1001` to easing. For the spring use `[(17 * i) % 1000, i % 64 - 32, 1000, 180000, 20000, i % 34 + 1]` and sum the two signed halves of each result. The checksums per round are 49,052,710 for easing and 138,345,296 for the spring.

Dominion keeps fractional desktop coordinates. The useful technique here is to avoid moving the same data many times. For a read containing `m` complete 32-byte frames, copying the unread suffix after every frame moves `32 × m × (m − 1) / 2` extra bytes. At 2,048 frames that's 63.97 MiB for a 64 KiB read. The parser now borrows slices of the input, advances an offset, and keeps an incomplete tail once. Each decoded payload still owns its bytes.

[The benchmark](../bench/frames/main.blood) compares those two ways of advancing through a buffer with the same decoder, compiler and masked payloads. Each measurement decodes 8,192 frames and checks the result. The columns give the median of nine alternating measurements on this Mac with Blood 0.0.28. They exclude sockets, message handling, JavaScript and rendering.

| Frames per read | Copy remainder, ns/frame | Advance offset, ns/frame |
|---:|---:|---:|
| 1 | 26 | 26 |
| 128 | 42 | 16 |
| 512 | 110 | 15 |
| 2,048 | 386 | 15 |

From the repository root, build only the benchmark.

```sh
out=$(mktemp -d)
mise exec -- blood build frames.main --release -o "$out/frames"
"$out/frames"
```

Electron's PDF and PNG methods now take the completed bytes from core through the binary channel. This removes a temporary directory, file write, read and cleanup for every capture. The SDK's file exports keep their destination checks.

## Where WebAssembly fits

A windowless WebKit test streams a local Wasm module over `views://`. A separate Vitest case sends overlapping views of Wasm memory through a main-process port and grows the sender's memory before delivery.

For a Blood host, [bloodhq/wasm](https://github.com/bloodhq/wasm#the-package-wasm) runs existing modules. An isolated Blood 0.0.28 probe compiled and called the same two-argument addition module with the v0.1.0 interpreter. The interpreter also ran Smooth’s spring step. At 16 ms from rest with a target of 1,000, stiffness of 180,000 and damping of 20,000, it returned position 46 and velocity 2,880, matching the browser module. Its [optional arm64 compiler](https://github.com/bloodhq/wasm#the-package-native) is absent from that release and needs JIT permission in a hardened app. Dominion ships neither the library nor a new entitlement. Measure a specific workload including the cost of crossing the host boundary before considering a second engine.
