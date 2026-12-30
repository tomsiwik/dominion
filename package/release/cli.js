#!/usr/bin/env node
// What `npx dmnn` and a project's `dominion` run, and `npm create dominion` through the create-dominion package: the command itself is a native program beside this file.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const made = `${process.platform}-${process.arch}`;
const program = fileURLToPath(new URL(`./bin/${made}/dominion`, import.meta.url));
if (!existsSync(program)) {
	console.error(`Dominion has no programs for ${made} yet. It runs on macOS with Apple silicon.`);
	process.exit(1);
}
const child = spawn(program, process.argv.slice(2), { stdio: "inherit" });
// Ctrl-C reaches the program by itself, as it is in the terminal's group. Passing it on would count as a second one.
process.on("SIGINT", () => {});
for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
child.on("error", (error) => { console.error(`${program}: ${error.message}`); process.exit(1); });
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 1));
