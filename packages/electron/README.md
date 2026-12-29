# @dominion/electron

The `electron` module. The types are Electron's own, and [docs/PARITY.md](../../docs/PARITY.md) lists what works. It sends its commands through `__dominion.rt` (packages/runtime), so `runtime.js` must run first.

| Import | Where |
| --- | --- |
| `@dominion/electron/main` | the main script |
| `@dominion/electron/renderer` | preload scripts and pages |
| `@dominion/electron/common` | what both have: `shell` and three stubs |
| `@dominion/electron` | either. It holds both and picks one when it runs, so prefer the two above |

For types, a project adds `"types": ["node", "@dominion/electron"]` to its `tsconfig.json`.

## Node built-ins

These replace `node:` imports. Importing any of them, or `electron`, also sets the global `process`.

| Module | Has | Limits |
| --- | --- | --- |
| `node/path` | all but `matchesGlob`, `toNamespacedPath` and `win32` | POSIX paths |
| `node/url` | `URL`, `URLSearchParams`, `fileURLToPath`, `pathToFileURL` | |
| `node/events` | `EventEmitter`, `once` | no `errorMonitor`, `captureRejections` or leak warning |
| `node/fs-promises` | `readFile`, `writeFile`, `readdir`, `access` | UTF-8 text only. `mkdir`, `stat`, `rm` and the rest throw `ERR_DOMINION_NOT_IMPLEMENTED` |
| `node/process` | `platform`, `arch`, `argv`, `env`, `execPath`, `type`, `versions.electron`, `cwd`, `nextTick`, `exit` | `cwd()` is `$PWD`. It is an emitter, but sends no events |

## Adding an API

Write it, name it in an `` api(`...`) `` test, add it to `parity.ts`, and run `pnpm parity`. That updates `src/api.gen.ts` and `docs/PARITY.md`.
