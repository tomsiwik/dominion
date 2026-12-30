#!/bin/zsh
# Run once, by a person: puts the names dmnn and create-dominion on npm and lets this repository's release workflow publish
# them from then on.
#
#     pnpm publish:once        (or: npm run publish:once)
#
# npm only accepts a trusted publisher for a package that exists, so the first version of each is an empty 0.0.0, as
# Changesets' guide does it. Every real version comes from .github/workflows/release.yml, without a token. npm asks for your
# login and second factor here. Running it again is harmless: what is done already is skipped.
set -eu
root=${0:A:h:h:h}
workflow=release.yml
environment=npm

npm whoami > /dev/null 2>&1 || npm login

for package in $root/package $root/packages/create-dominion; do
	name=$(node -p 'require(process.argv[1]).name' $package/package.json)
	repository=$(node -p 'require(process.argv[1]).repository.url.replace(/^git\+https:\/\/github\.com\/|\.git$/g, "")' $package/package.json)
	if npm view $name version > /dev/null 2>&1; then
		print "$name is on npm already"
	else
		stub=$(mktemp -d)
		node -e '
			const { name, description, license, repository } = require(process.argv[1]);
			require("fs").writeFileSync(process.argv[2] + "/package.json", JSON.stringify({ name, version: "0.0.0", description, license, repository: { type: repository.type, url: repository.url } }, null, 2));
		' $package/package.json $stub
		cp $root/LICENSE $stub/LICENSE
		print "# $name\n\nThe first release is on its way: https://github.com/$repository" > $stub/README.md
		(cd $stub && npm publish --access public)
	fi
	if npm trust list $name 2> /dev/null | grep -q $workflow; then
		print "npm trusts $workflow of $repository for $name already"
	else
		npm trust github $name --file $workflow --repo $repository --env $environment --allow-publish --yes
	fi
done
print "\nDone. Merging the \"Version Packages\" pull request now publishes both."
print "Then, on npmjs.com, in each package's settings: \"Require two-factor authentication and disallow tokens\"."
