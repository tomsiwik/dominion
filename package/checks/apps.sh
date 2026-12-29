#!/bin/zsh
# Builds the programs, makes a project from each template, and bundles, signs (ad hoc) and verifies its app. It opens nothing.
#
#     package/checks/apps.sh OUT [TEMPLATE...]     default: hello-world tanstack-start
#
# OUT must be new or empty. Blood's database goes to OUT/db, or to $DB. The npm packages come from tests/templates
# (`pnpm install`), so nothing is downloaded. The last line is `apps: N ok, 0 failed`, and the script answers 0 only then.
set -u
root=${0:A:h:h:h}
out=${1:?the output folder}; shift
templates=($@); (( $# )) || templates=(hello-world tanstack-start)
mkdir -p $out && out=${out:A}
[[ -z "$(ls -A $out)" ]] || { print -u2 "$out is not empty"; exit 1; }
mkdir -p $out/bin $out/apps
# The command finds the SDK and the templates in the folder above itself.
ln -s $root/package $out/package
ln -s $root/templates $out/templates

cd $root
for p in launcher.main.main:launcher cli.main.main:dominion cli.helper.main:dominion-helper cli.installer.main:dominion-installer; do
	blood build ${p%:*} --release -o $out/bin/${p#*:} --db ${DB:-$out/db} || exit 1
done

store=$root/tests/templates/node_modules
ok=0; failed=0
for t in $templates; do
	print "== $t"
	project=$out/apps/$t
	$out/bin/dominion init $t --template=$t --project=$out/apps > /dev/null || { (( failed++ )); continue; }
	missing=()
	for name in $(node -p 'const p = JSON.parse(require("fs").readFileSync(process.argv[1])); Object.keys({ ...p.dependencies, ...p.devDependencies }).filter((n) => n !== "dominion").join("\n")' $project/package.json); do
		[[ -e $store/$name ]] || { missing+=$name; continue; }
		mkdir -p $project/node_modules/${name:h}
		ln -s $store/$name $project/node_modules/$name
	done
	if (( $#missing )); then print "FAIL $t: not in tests/templates: $missing"; (( failed++ )); continue; fi
	$out/bin/dominion bundle --project=$project || { (( failed++ )); continue; }
	app=$(print -r -- $project/build/dev/*.app)
	if codesign --verify --deep --strict --verbose=2 $app 2>&1; then (( ok++ )); else (( failed++ )); fi
done
print "apps: $ok ok, $failed failed"
(( failed == 0 ))
