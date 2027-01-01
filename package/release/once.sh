#!/bin/zsh
# Run once, by a person: puts the names dmnn and create-dominion on npm and lets this repository's release workflow publish
# them from then on.
#
#     pnpm publish:once              (or: npm run publish:once)
#     pnpm publish:once --dry-run    (no login or changes on npm)
#
# Follow https://changesets.dev/guide/versioning-and-publishing for first-time trusted publishing.
# Only 0.0.0 goes up from this computer. The release workflow ships the programs.
set -eu
root=${0:A:h:h:h}
registry=https://registry.npmjs.org/
workflow=release.yml
environment=npm
repository=tomsiwik/dominion
packages=($root/package $root/packages/create-dominion)

preview=()
if (( $# > 1 )) || [[ $# == 1 && $1 != --dry-run ]]; then
	print -u2 'Usage: pnpm publish:once [--dry-run]'
	exit 2
fi
if [[ ${1:-} == --dry-run || ${npm_config_dry_run:-} == (true|1) ]]; then
	preview=(--dry-run)
fi
npm trust github --help | grep -q -- --allow-publish || {
	print -u2 'Use a version of npm that supports npm trust github --allow-publish.'
	exit 1
}

if (( ! $#preview )); then
	[[ -t 0 ]] || { print -u2 'Run pnpm publish:once in an interactive terminal.'; exit 1; }
	if ! account=$(npm whoami --registry=$registry 2>/dev/null); then
		npm login --auth-type=web --registry=$registry
		account=$(npm whoami --registry=$registry)
	fi
	print "Signed in to npm as $account."
fi

# Check both names before the first write. A timeout or registry error must stop the run.
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
for package in $packages; do
	name=$(node -p 'require(process.argv[1]).name' $package/package.json)
	code=$(curl -sS --max-time 30 -o "$tmp/$name.json" -w '%{http_code}' "$registry$name")
	case $code in
		404) mkdir "$tmp/$name"; print "Publish $name@0.0.0 publicly (README, license and manifest only)" ;;
		200)
			if (( ! $#preview )); then
				node -e 'process.exit(require(process.argv[1]).maintainers.some(m => m.name === process.argv[2]) ? 0 : 1)' "$tmp/$name.json" "$account" ||
					{ print -u2 "$account is not a maintainer of $name. Stopping."; exit 1; }
			fi
			print "$name is on npm already"
			;;
		*) print -u2 "Registry returned HTTP $code for $name. Stopping."; exit 1 ;;
	esac
done
print "Grant $repository, $workflow, environment $environment permission to publish both packages."
if (( ! $#preview )); then
	read -r 'answer?Continue? [y/N] '
	[[ $answer == [yY] ]] || exit 1
fi

for package in $packages; do
	name=$(node -p 'require(process.argv[1]).name' $package/package.json)
	stub=$tmp/$name
	if [[ -d $stub ]]; then
		node -e '
			const { name, description, license, repository } = require(process.argv[1]);
			require("fs").writeFileSync(process.argv[2] + "/package.json", JSON.stringify({ name, version: "0.0.0", description, license, repository: { type: repository.type, url: repository.url } }, null, 2));
		' $package/package.json $stub
		cp $root/LICENSE $stub/LICENSE
		print "# $name\n\nThe first release is on its way: https://github.com/$repository" > $stub/README.md
		(cd $stub && npm publish --access public --registry=$registry $preview)
	fi
	if (( ! $#preview )) && [[ ! -d $stub ]]; then
		config=$(npm trust list $name --registry=$registry --json)
		if [[ -n $config && $config != '[]' ]]; then
			node -e '
				const [json, repo, file, env] = process.argv.slice(1);
				const matches = [JSON.parse(json)].flat().some(c => c.type === "github" && c.repository === repo &&
					c.file === file && c.environment === env && c.permissions?.includes("createPackage"));
				if (!matches) process.exit(1);
			' "$config" "$repository" "$workflow" "$environment" ||
				{ print -u2 "Check the existing trusted publisher with npm trust list $name."; exit 1; }
			print "npm already trusts $workflow of $repository for $name"
			continue
		fi
	fi
	npm trust github $name --file $workflow --repo $repository --env $environment --allow-publish --yes --registry=$registry $preview
done
if (( $#preview )); then
	print "Dry run complete. Nothing was published or changed on npm."
	exit 0
fi
print "\nMerge the Version Packages pull request in time for the first workflow publish within two days."
print "After it succeeds, enable \"Require two-factor authentication and disallow tokens\" for both packages on npmjs.com."
