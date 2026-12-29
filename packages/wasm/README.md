# @dominion/wasm

A Vite plugin for [zerolang](https://github.com/vercel-labs/zerolang) sources. `vessel()` and `dominion()` include it.

```ts
import init from './crc32.hex'
const { memory, crc32 } = (await init()).exports
```

The import gives the same function as Vite's `./crc32.wasm?init`. For TypeScript, add `"@dominion/wasm/hex"` to `types`.

Each build runs `zero fmt --check`, `lint`, `pack`, `validate-wasm` and `verify-wasm-leaf`. If one refuses the file, the build fails with zero's message. `verify-wasm-leaf` gets the packed module, because with `--file` it expects one function body. The plugin only packs bytes, it never makes any. `zero` comes from PATH or mise.

| Setting | Source, first match wins |
| --- | --- |
| Target | `modules['src/x.hex'].target`, then `target` in a `contract.json` beside the file, then `target`, then `wasm32-browser` |
| Flags for `verify-wasm-leaf` | `modules['src/x.hex'].verify`, then `--assume-leaf-abi` if the contract has a `len_param` |

With `--assume-leaf-abi`, zero takes the caller's word that the pointer and length lie inside memory. Your code has to keep to `max_len` in the contract.

Options go to `zero()` or, inside `vessel()`, to its `zero` field.

Not possible in Dominion: the `-threads` targets. They need one `SharedArrayBuffer` in several threads, and a Dominion worker exchanges only JSON strings with its page. The build warns about such modules.
