# @dominion/cli

Run these in an app's directory.

| Command | What it does |
| --- | --- |
| `dominion build` | Runs the app's own Vite (or Vite+) into `dist/dominion` |
| `dominion start` | Opens the last build |
| `dominion dev` | Builds and opens the app, then rebuilds and restarts it after every change. State is lost: there is no hot replacement yet |
| `dominion bundle` | Builds `dist/<name>.app`, signed ad hoc. That runs on this machine; giving it to others needs a Developer ID and notarization |

The name and version come from `package.json`, with `productName` first.

The host binary is compiled from `crates/` the first time and kept in `.dominion/host/<hash of the sources>/dominion`. Blood is taken from `PATH`, then from mise.
