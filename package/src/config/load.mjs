// Prints dominion.config.ts as JSON: node load.mjs CONFIG
import { pathToFileURL } from "node:url";

const { default: config } = await import(pathToFileURL(process.argv[2]).href);
if (!config || typeof config !== "object") throw new Error("dominion.config.ts has no default export");
const views = config.build?.views;
if (views) for (const [name, view] of Object.entries(views)) if (typeof view === "string") views[name] = { root: view };
const text = JSON.stringify(config);
// A config may print to stdout itself, so the answer has a line of its own.
process.stdout.write(`\ndominion-config:${text}\n`);
