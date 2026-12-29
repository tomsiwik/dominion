# Benchmarks

Dominion against Electron 45.8.2, running the same React source on the same Mac.

## Reproduce

```
cd bench
node run.ts            # builds, then at least 10 interleaved runs a side; writes results/<time>.json
node report.ts results/<time>.json    # rewrites the table below
node run.ts --quick    # one run a side of hello and rows, always provisional
```

`--sides electron`, `--apps hello,rows,start`, `--runs N` and `--no-build` narrow it. If the Electron binary is missing, run `node node_modules/electron/install.js` in `bench` first.

## Results

<!-- results -->
Source: `bench/results/2026-12-28T17-37-24-782Z-provisional.json`, 2026-12-28T17:37:24.782Z. Apple M5 Pro, 18 cores, 48 GB, macOS 27.3.1 (26C91), AC Power, 1-minute load at most 41.9. Electron 45.8.2. 0 runs discarded.

This run is provisional (the load limit is 4), so only app size is shown. The other rows are empty until a run on a quiet machine.

| Measure | Electron | Dominion | Lower |
| --- | --- | --- | --- |
| hello: app size, MB | 264 |  |  |
| hello: app size zipped, MB | 119 |  |  |
| rows: app size, MB | 264 |  |  |
| rows: app size zipped, MB | 119 |  |  |
| start: app size, MB | 264 |  |  |
| start: app size zipped, MB | 119 |  |  |
| hello: start to first frame, ms |  |  |  |
| hello: the same, Electron stopped at its main-thread paint, ms |  |  |  |
| hello: memory, footprint, MB |  |  |  |
| hello: memory, summed RSS, MB |  |  |  |
| hello: idle CPU, % of one core |  |  |  |
| rows: start to first frame, ms |  |  |  |
| rows: the same, Electron stopped at its main-thread paint, ms |  |  |  |
| rows: memory, footprint, MB |  |  |  |
| rows: memory, summed RSS, MB |  |  |  |
| rows: idle CPU, % of one core |  |  |  |
| start: start to first frame, ms |  |  |  |
| start: the same, Electron stopped at its main-thread paint, ms |  |  |  |
| start: memory, footprint, MB |  |  |  |
| start: memory, summed RSS, MB |  |  |  |
| start: idle CPU, % of one core |  |  |  |
| rows: footprint with 1,000 rows, MB |  |  |  |
| rows: summed RSS with 1,000 rows, MB |  |  |  |
| rows: create 1,000, ms |  |  |  |
| rows: replace 1,000, ms |  |  |  |
| rows: update every 10th of 1,000, ms |  |  |  |
| rows: select, ms |  |  |  |
| rows: swap, ms |  |  |  |
| rows: remove, ms |  |  |  |
| rows: append 1,000 to 1,000, ms |  |  |  |
| rows: clear 1,000, ms |  |  |  |
| rows: create 10,000, ms |  |  |  |
| rows: clear 10,000, ms |  |  |  |
| rows: create 1,000, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: replace 1,000, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: update every 10th of 1,000, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: select, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: swap, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: remove, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: append 1,000 to 1,000, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: clear 1,000, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: create 10,000, Electron to presentation (8 ms steps), ms |  |  |  |
| rows: clear 10,000, Electron to presentation (8 ms steps), ms |  |  |  |
<!-- /results -->

An empty cell was not measured. The last column names Electron where Electron is lower.

## Apps

- `hello`: one component with a button.
- `rows`: the js-framework-benchmark table in plain React with `memo` rows. Labels are seeded, so both sides draw the same text. The CSS sets block and flex layout on the table elements, so neither side runs table layout.
- `start`: the `src/` of `examples/tanstack-start`. Electron has no server, so its side is built with TanStack Start's own SPA mode (`spa: { enabled: true }`), which writes a client bundle and a prerendered shell. That build uses absolute URLs, so `electron/main.cjs` serves it from an `app://` protocol instead of `loadFile`. The shell already holds the header and footer as HTML, which helps Electron's first paint. The stock CSS imports Google Fonts; those requests are blocked, so the network is not measured and Electron falls back to system fonts.

Both sides use production React. Electron's app is its `dist` app plus our files, unpacked, with every locale kept, as Electron ships it. Electron runs with its default sandbox and no flags except a separate `--user-data-dir`.

## Clocks

| Measure | Electron | Dominion | Bias |
| --- | --- | --- | --- |
| First frame, start | The kernel's start time of the main process | The same | None |
| First frame, stop | `first-contentful-paint`. In this version it equals the entry's `presentationTime`, so the frame has been presented | The first `frame` or `first-frame` trace line after the React tree arrived (`ops`). It is printed when the UI turn that drew the window returns, and does not wait for the display | Favors Dominion by the GPU and display time. The second first-frame row stops Electron at `paintTime`, before its GPU process has drawn anything, which favors Electron |
| Click, start | `event.timeStamp` of a click sent with `webContents.sendInputEvent`, so it includes the trip from the browser process to the page | A `click` trace line when the automation's click is delivered. Buttons are clicked by their text, which skips hit testing | Favors Dominion slightly |
| Click, stop | As in js-framework-benchmark: `requestAnimationFrame`, then a `MessageChannel` post. This is after style, layout and paint on the main thread, and before the GPU process draws | The `frame` trace line of the frame that shows the change | Favors Electron, which stops before drawing |
| Click, stop, second table rows | The Event Timing entry's `duration`, up to presentation. Chromium rounds it to 8 ms and omits it below 16 ms, so those cells say how many runs had one | The same as above | Favors Dominion by the display time |

With `DOMINION_TRACE` on, the core parses each batch of changes once more to count it. That time is inside Dominion's click times and counts against it.

Memory is read 10 seconds after the first frame. Chromium's GPU process holds about 200 MB right after start and returned about 170 MB of that within 4 seconds here, so an earlier reading would be unfair to Electron. `bench/probe` sums `phys_footprint` and RSS over the main process and its descendants. Summed RSS counts shared pages once for each process, which overstates Electron; footprint does not. Idle CPU is the processes' CPU time over the 5 seconds after that, as a percentage of one core.

## Method

- Every measurement is a new process. `open` gives first frame, memory and idle CPU. `rows1k` gives memory with 1,000 rows. `ops` clicks through three warm-up rounds, then once through the measured steps.
- The first run of each side fills caches and is dropped. Sides alternate, and so does the one that goes first.
- Windows are 1000 by 800 points at the same place, frameless and always on top. Both apps get `LSUIElement` in Info.plist, so they do not take focus and tiling window managers leave them alone.
- A run is discarded and retried once if the window is not on screen, has another size, is overlapped by another app's window, or the display is locked or asleep. Discarded runs stay in the JSON with the reason.
- A result is provisional if the 1-minute load average passed 4 at the start of any run, there were fewer than 10 runs, or the Mac was on battery or in low power mode. `report.ts` prints only app size from a provisional result.

## Limits

- One machine, one macOS version, a 120 Hz display.
- Both apps start warm. A first start after install is slower on both sides because macOS checks the app.
- Memory held for the apps by WindowServer and other system services is not counted on either side.
- Dominion does not draw everything the starter's CSS asks for, so in `start` it may do less work than Chromium.
- Not measured: scrolling, typing, animation, power use.
