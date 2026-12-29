# quickjs

The JavaScript engine: `bloodhq/quickjs`, a port of QuickJS to Blood, at commit `a5958dc040f340bc25353f1128c2ece03dcfa00d`, with the changes in `patches/`. MIT, see `LICENSE`.

Only the engine package is here: the `.blood` files at the top of the upstream repository, with their tests. `ext` (Temporal and Intl), `cli`, `test262`, `fuzz` and `tools` are not.

`./check.sh` fetches upstream at that commit, applies the patches in order and compares the result with these files. `./check.sh DIR` uses a clone that is already there.

To change the engine: commit in a clone of upstream on top of the applied patches, write them again with `git format-patch -N a5958dc -- '*.blood'`, copy the `.blood` files here, and run `./check.sh`. `bench/RESULTS.md` has the reason and the numbers for each change.
