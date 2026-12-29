// Where the app is, and what its package.json says.
import { existsSync, readTextSync } from "cottontail:fs";
import { dirname, join, resolve } from "cottontail:path";
import { argv } from "cottontail:process";
import { bundle } from "../sdks/main/proc/bundle.ts";

let root: string | undefined;
/** The folder of the app's package.json, or of its main script. */
export function appPath(): string {
	if (root) return root;
	const start = bundle() ? join(bundle()!.resources, "app") : dirname(resolve(argv[1] ?? "."));
	for (let at = start; ; at = dirname(at)) {
		if (existsSync(join(at, "package.json"))) return (root = at);
		if (dirname(at) === at) return (root = start);
	}
}

let manifest: { name?: string; productName?: string; version?: string } | undefined;
export function appManifest(): NonNullable<typeof manifest> {
	if (!manifest) {
		try { manifest = JSON.parse(readTextSync(join(appPath(), "package.json"))); } catch {}
		manifest ??= {};
	}
	return manifest!;
}
