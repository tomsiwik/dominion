#!/usr/bin/env node
// What `npm create dominion my-app` runs: init of the dmnn command, which this package brings along in the same version.
// Everything after the name goes to it as it is.
process.argv.splice(2, 0, "init");
await import("dmnn/cli.js");
