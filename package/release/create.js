#!/usr/bin/env node
// What `npm create dominion my-app` runs: the command's init. Everything after the name goes to it as it is.
process.argv.splice(2, 0, "init");
await import("./cli.js");
