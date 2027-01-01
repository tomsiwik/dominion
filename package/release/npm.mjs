// Makes the folder that goes to npm as dmnn: the command's four programs, the SDK's TypeScript and the templates,
// laid out as the command looks for them (package/src and templates above itself).
//
//     node package/release/npm.mjs PROGRAMS OUT
//
// PROGRAMS has launcher, dominion, dominion-helper and dominion-installer, as release/build.sh makes them. OUT must be new or
// empty. Name, version and description come from package/package.json, which Changesets keeps. Changesets packs and publishes
// package/dist (publishConfig.directory there), so `pnpm build` makes that folder.
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const own = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(own);
const [programs, out] = process.argv.slice(2).map((p) => resolve(p));
if (!programs || !out) throw new Error("usage: npm.mjs PROGRAMS OUT");
mkdirSync(out, { recursive: true });
if (readdirSync(out).length) throw new Error(`${out} is not empty`);

const { name, version, description, license, repository, exports: sources } = JSON.parse(readFileSync(join(own, "package.json"), "utf8"));
if (version === "0.0.0") throw new Error("package/package.json has no version yet: add a changeset and run `changeset version`");

// Only macOS on Apple silicon is built so far. Another system gets a folder of its own here, and its names in os and cpu.
const made = "darwin-arm64";
mkdirSync(join(out, "bin", made), { recursive: true });
for (const program of ["launcher", "dominion", "dominion-helper", "dominion-installer"]) {
	cpSync(join(programs, program), join(out, "bin", made, program));
	chmodSync(join(out, "bin", made, program), 0o755);
}

// The native sources and the tests stay in the repository. Files whose name starts with a dot don't survive npm, and init
// doesn't copy them either.
const shipped = (from) => {
	const file = basename(from);
	return !file.startsWith(".") && !["node_modules", "dist", "build", "release", "__tests__"].includes(file) && !/\.blood$|\.test\.\w+$/.test(file);
};
cpSync(join(own, "src"), join(out, "package/src"), { recursive: true, filter: shipped });
cpSync(join(root, "templates"), join(out, "templates"), { recursive: true, filter: shipped });
// A project that init makes asks npm for this version.
writeFileSync(join(out, "package/npm"), `npm:${name}@^${version}\n`);

cpSync(join(own, "release/cli.js"), join(out, "cli.js"));
chmodSync(join(out, "cli.js"), 0o755);
cpSync(join(root, "README.md"), join(out, "README.md"));
cpSync(join(root, "LICENSE"), join(out, "LICENSE"));
cpSync(join(own, "NOTICE.md"), join(out, "NOTICE.md"));
cpSync(join(root, "cottontail/LICENSE"), join(out, "NOTICE-cottontail.txt"));
if (existsSync(join(own, "CHANGELOG.md"))) cpSync(join(own, "CHANGELOG.md"), join(out, "CHANGELOG.md"));

writeFileSync(join(out, "package.json"), JSON.stringify({
	name, version, description, license, type: "module",
	// Without an explicit list pnpm applies the repository's /bin/ ignore rule to this folder.
	files: ["bin", "cli.js", "package", "templates", "LICENSE", "NOTICE.md", "NOTICE-cottontail.txt", "README.md", "CHANGELOG.md"],
	repository: { type: repository.type, url: repository.url },
	// `npx dmnn` runs the one named like the package. A project that has it installed can say `dominion` too.
	bin: { [name]: "cli.js", dominion: "cli.js" },
	os: ["darwin"], cpu: ["arm64"],
	engines: { node: ">=22" },
	// create-dominion runs cli.js.
	exports: { ...Object.fromEntries(Object.entries(sources).map(([as, file]) => [as, file.replace("./src/", "./package/src/")])), "./cli.js": "./cli.js" },
}, null, 2) + "\n");
console.log(`${name}@${version} in ${out}`);
