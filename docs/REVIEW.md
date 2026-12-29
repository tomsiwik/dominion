# Review of 29 December 2026

Eight readers went through the code and the claims, three of them through [Hemoglobin](https://github.com/G-man3207/Hemoglobin), a browser in Blood, for what it does better. Hemoglobin is GPL: its ideas are here, none of its code. A finding is **fixed** when a test or measurement in this repo shows it, **confirmed** when it was reproduced, and **read** when it follows from the code and nobody ran it.

## Fixed

- A page could end the main process with one malformed message: the RPC handler's rejection counted as the app's own. Without the fix the SDK suite exits with 1. Names like `constructor` no longer find a handler (`shared/rpc.ts`).
- A page could report its own `did-navigate`, `will-navigate` and `download-*` events (`core/webview_events.blood`, `core_says`).
- `import "./aaé.js"` ended the runtime: a text was cut inside a character (`cottontail/src/runtime/modules.blood`). The same cut in the HTTP status line is fixed, without a test.
- `TextEncoder.encodeInto` ran a JavaScript loop per character. 160,000 calls: 198 → 85 ms. Creating 1,000 `createUI` rows: 38 → 28 ms of script.
- `JSON.stringify` of integers: 183 → 114 ms for 1.2 million (QuickJS patch 0008).
- The README described the earlier product and its first steps could not work.

## Open, by expected gain

Speed:

1. **Flex and grid items are laid out twice** (confirmed by reading, two readers): once to measure, once at the line's height, and the two evict each other from the one-entry cache in `view/layout.blood`. Nested containers double again. Remember the measured height as tables do (`table.blood`, `measure_cell`).
2. **A style change that only repaints still marks layout** (`view/tree.blood`, `touch`). Hover on one of 10,000 rows runs the parent's layout loop.
3. **A resize marks every node dirty** (`view/api.blood:163`). Only a change of scale needs that.
4. **Every relayout of a block redraws its text**, also when the lines came out the same (`ink` in `view/layout.blood:351`).
5. **Each batch of UI operations is parsed and written again in JavaScript** before core gets it (`sdks/main/ui/renderer.ts`). A call that passes text through saves about 10 of 80 ms per 1,000 rows.
6. **`:nth-child`, `+`, `~` in an app's CSS make lists quadratic** (`packages/css/src/next/match.ts:146`). Our benchmark has no such rule.
7. **A page's message is quoted three times and crosses the event queue twice** (`core/webview_transport.blood:155`, `core/host_queue.blood`).
8. **Socket frames are cut off the front of the buffer one by one** (`webview_transport.blood:268`): quadratic, and a way for a page to stall the main process.
9. **Messages are encrypted with a key the page holds** (`RpcTransportConfig.ts:10`). The token already proves the page; plain transport exists in core and nothing uses it.
10. **Getters, and `o[k]` with a text key, leave the interpreter's fast loop** (`quicken.blood`, `ic_get_miss`). The DOM in TypeScript has about 250 getters. Count the misses first.
11. **`Node` is about 1 KB** and half of it is rarely read. Hemoglobin keeps boxes in parallel vectors of plain data. Split into a hot part and side tables.
12. **`content-visibility: auto`**: Hemoglobin's way is a near/far bit in the style, and remembered sizes. 10,000 rows would go from 50 ms to a few.
13. **Paint clones its entry lists at every level** and allocates a vector of 8 per box for corner radii (`view/paint.blood:273`, `:139`).
14. **WebKit's page process starts only when the script asks for a view.** Starting it with the app would overlap with compiling the script.
15. **A window-only app still carries the updater, tray, sessions and more** (about 20 of 113 KB), because their modules do work at load.

Correctness and safety:

1. **Backend powers follow the view, not the page's address.** A script injected into an app page can create a tag with a `file:` URL and read local files (read, `native/macos/webview_class.blood:491`, `core/webview_events.blood:355`).
2. **`views://` answers any origin** (`Access-Control-Allow-Origin: *`), so a remote page in a view can read the app's sources.
3. **Downloads from an unguarded view go to `~/Downloads` without a question or a limit.**
4. **The signature is checked at launch only**; a file replaced later is served.
5. **A signed release never expires**, so an old one can be served again.
6. **Text beyond 192,000 px in one block is not painted** (`view/paint.blood:1111`).
7. Scripts stand still during menus and dialogs. Hemoglobin's design: run turns from a run-loop source registered for the tracking and modal modes, guard against re-entry, and start menus and panels from the run loop instead of from inside a turn. About 300 lines.

Claims and tests:

1. `docs/SPEED.md` has no script behind its start, memory and size numbers; `package/checks/ui-bench.ts` is the only one. The launcher is trained on the benchmarks it is scored on.
2. With WebKit's processes a Hello World takes about 167 MB. Electron's own measurement here was 90 MB. Nobody compared them the same way.
3. The benchmark against Electron (`bench/`) has no Dominion numbers: it builds through the earlier CLI.
4. Parity counts a function as tested when its name appears in any test file.
5. No one command runs the framework's TypeScript tests, and their exit code is 0 when a test quits the program.
6. `package/NOTICE.md` lacks QuickJS, Cottontail and objc, a bundled app carries no notice, and the repo has no licence.
7. `packages/` duplicates `package/` in parts (canvas, electron, CLI, objc) and its examples no longer build.

## Blood's tools, unused until now

- `blood profile ENTRY --static` counts what the optimizer left: the interpreter's loop has 396 bounds checks, the regular expression matcher 151.
- `blood lint`: 149 checked additions in helpers meant to wrap and 58 tests without an assertion in Cottontail; 30 large structs copied by value and 56 silently dropped failures in the package.
- `blood profile --sample --lines` works on a run of a second or more. `--alloc` needs a program that ends normally, which ours doesn't.
- Hemoglobin uses `@inline(always)` 589 times, `@overflow(wrap)` 598, `std.simd` 837 and `std.tasks` 427. Our renderer uses none of them; QuickJS has the first two.
