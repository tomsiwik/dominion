# Memory and CPU of Cottontail

Six programs (`programs/`), each run as its own process: `run.py NAME=COMMAND ...`. Peak is the median of the largest physical footprint, CPU the least user and system time from the child's rusage. The candidates take turns. 2026-12-29, 18-core Apple silicon Mac that other work kept at a load of 45 to 75, so CPU times vary by about 10 %; instruction counts vary by less than 1 %.

Zig is Cottontail `c69ff4c` with C QuickJS. "Before" is `bloodhq/quickjs` `a5958dc` in its own `qjs` program, without a runtime around it. "Now" is our Cottontail with `vendors/quickjs`, built with `blood build cli.main --lto full`. 11 runs each.

| Program | Peak MB, Zig | Before | Now | CPU ms, Zig | Before | Now |
|---|---|---|---|---|---|---|
| empty | 3.44 | 2.05 | 2.25 | 9.0 | 2.4 | 2.8 |
| loop | 3.45 | 2.05 | 2.25 | 79.8 | 56.8 | 53.3 |
| fib | 3.45 | 2.09 | 2.27 | 19.3 | 12.8 | 13.1 |
| objects | 36.80 | 35.58 | 24.83 | 55.4 | 28.9 | 28.1 |
| json | 19.27 | 35.52 | 14.86 | 225.7 | 83.9 | 80.4 |
| ipc | 3.59 | 2.98 | 2.94 | 176.1 | 74.5 | 75.1 |

`json` with other array lengths, peak MB of Zig, before and now: 3,000: 5.9, 7.0, 4.8. 8,000: 9.8, 11.5, 7.5. 16,000: 15.7, 22.2, 12.4. 32,000: 28.4, 47.6, 21.9. 50,000: 42.3, 72.5, 32.4. One run each.

## Where the bytes went

- macOS malloc keeps large blocks that are freed, and their pages stay in the footprint. With `MallocLargeCache=0` in the environment the unmodified engine used 23.5 MB instead of 34.9 for `json` and 21.7 instead of 35.8 for `objects`. A program cannot set that for itself.
- So every pool or buffer that grew by doubling left a dirty block of each size behind.
- The collector runs at loop edges and after opcodes that allocated much. `JSON.parse` put a new graph beside the garbage of the last one: at the end of `json` the object pool had held 157,000 objects, four times what was alive.

## What helped

Peak MB of `qjs`, one step after the other; the patches are in `vendors/quickjs/patches`.

| Change | objects | json | ipc |
|---|---|---|---|
| Unmodified | 34.6 | 34.5 | 3.05 |
| Pools move once, at 1,024 entries, to room for 4 million | 25.0 | 26.5 | 2.88 |
| JSON text built in one block; the mark stack grows like a pool | 24.8 | 24.8 | 2.86 |
| Collect before a large `JSON.parse` | 24.6 | 13.6 to 19.5 | 2.86 |
| Long text blocks are reused by the engine | 24.4 | 13.4 | 2.83 |
| First collection after 256 KB instead of 512 (1 % more instructions in `ipc`) | 24.4 | 13.6 | 2.69 |
| The threshold allows for the parse that was announced | 24.4 | 15.0 | 2.77 |

The last step costs `qjs` 1.4 MB. Without it the result depended on when collections happened to fall: Cottontail, with the same engine, had 20.2 MB, more than Zig. With it both have 15.0 in every run.

Reserving the pools at the size of a fresh realm took `empty` from 2.06 to 2.00 MB.

## What did not help, and is not in

- `std.mem.trim_heap()` (`malloc_zone_pressure_relief`) after every collection: 0.2 to 0.4 MB; after collections that freed long texts: still 15.5 to 16.8 MB in `json`; after a long array moved: nothing. It is called in one place only, when reused blocks are let go.
- An initial VM stack of 1,024 values instead of 4,096: nothing measurable.
- Early collection without room for what follows: a collection then came in the middle and let the heap double.
- `BLOOD_RT_NOCACHE=1`, the small-block cache of Blood's runtime: 1.9 MB less in `json` before the changes, nothing now.

## The standard library

A patched std works: a workspace whose members include `std` (the `std/` folder of `anomalyco/blood` at `v0.0.25`) builds the engine against that source in 7 seconds, without touching the installed toolchain. `BLOOD_STD_STORE` is not needed for it. There are no patches, because nothing is left for them to win: growth is decided in the engine now, and the runtime's cache no longer shows. Compiled code frees through `free` of the system, so std could not change what malloc keeps.

The program links only libSystem. Its allocator is the system's malloc, with a small cache of Blood's in front.

## Build options

Cottontail, 11 runs, except `--opt s` and the default, 7 runs in a session of their own.

| Options | MB | json CPU ms | ipc CPU ms |
|---|---|---|---|
| default | 2.56 | 76.7 | 62.6 |
| `--lto full` | 2.49 | 68.9 | 57.2 |
| `--opt s --lto full` | 1.97 | 78.3 | 62.1 |
| `--opt z --lto full` | 1.65 | 180.4 | 142.4 |

`--opt z` makes JSON more than twice as slow. Peak memory is the same for all.

## Correctness

At the vendored version: the engine's 326 tests; test262 at QuickJS's pinned revision, `language` and ten folders of `built-ins` (Array, FinalizationRegistry, JSON, Map, Object, Promise, Set, String, WeakMap, WeakRef), 32,874 tests: the same 9 fail in C QuickJS and here; random programs against C, 1,777 of them in that run, 600 with a collection at every step: no difference; QuickJS's own tests: 9 of 10, `test_builtin` fails as in the unmodified engine, because a WeakRef is cleared by a collection. The rest of test262 was not run.

## JavaScriptCore instead of QuickJS

`src/engine/jsc`, default build, 7 runs, load 73. "JIT" is the same binary signed with `entitlements.plist`: without that
entitlement macOS's JavaScriptCore only interprets. The QuickJS column is a default build from the same tree in a run of
5 at load 83. CPU is the least, in ms; memory is the median peak footprint in MB.

| program | QuickJS CPU | JSC CPU | JSC with JIT CPU | QuickJS peak | JSC peak | JSC with JIT peak |
|---|---|---|---|---|---|---|
| empty | 4.6 | 6.5 | 8.5 | 2.7 | 5.7 | 7.6 |
| loop | 52.5 | 80.3 | 26.6 | 2.7 | 5.7 | 10.5 |
| fib | 11.3 | 15.1 | 10.3 | 2.7 | 5.7 | 9.1 |
| objects | 24.9 | 51.0 | 36.4 | 25.2 | 25.3 | 46.9 |
| json | 72.4 | 34.5 | 30.6 | 15.0 | 19.6 | 29.9 |
| ipc | 61.7 | 22.6 | 19.8 | 3.3 | 17.7 | 21.1 |

A native call takes about 11 µs instead of 2 µs (`existsSync("/")`), because JavaScript runs on a thread of its own and
hands each call over.
