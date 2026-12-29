#!/bin/zsh
# A framework's server in the main process: makes a project from the tanstack-start template, bundles it, and runs the app with
# a hidden window. The first page must come rendered from the server, and a click must call a server function from the page.
#
#     package/checks/server.sh BIN OUT     BIN: a folder with dominion and launcher, as apps.sh or release/build.sh make it
#
# OUT must be new or empty. The npm packages come from tests/templates (`pnpm install`). The last line is `server check: ok`.
set -u
root=${0:A:h:h:h}
bin=${1:?the folder with dominion and launcher}; out=${2:?the output folder}
mkdir -p $out && out=${out:A}
[[ -z "$(ls -A $out)" ]] || { print -u2 "$out is not empty"; exit 1; }
# The command finds the SDK and the templates in the folder above itself.
mkdir $out/bin && cp ${bin:A}/{dominion,launcher,dominion-helper,dominion-installer} $out/bin/ || exit 1
ln -s $root/package $out/package; ln -s $root/templates $out/templates
project=$out/start
$out/bin/dominion init start --template=tanstack-start --project=$out > /dev/null || exit 1
store=$root/tests/templates/node_modules
for name in $(node -p 'const p = JSON.parse(require("fs").readFileSync(process.argv[1])); Object.keys({ ...p.dependencies, ...p.devDependencies }).filter((n) => n !== "dominion").join("\n")' $project/package.json); do
	mkdir -p $project/node_modules/${name:h}; ln -s $store/$name $project/node_modules/$name
done
cp $root/package/checks/server.ts $project/src/main/index.ts
$out/bin/dominion bundle --project=$project > $out/bundle.txt 2>&1 || { cat $out/bundle.txt; exit 1; }
app=$(print -r -- $project/build/dev/*.app)
perl -e 'alarm 40; exec @ARGV' $app/Contents/MacOS/launcher --background > $out/run.txt 2>&1
grep -v '^\s*at ' $out/run.txt
failed=0
want() { grep -q -- "$1" $out/run.txt || { print "MISSING: $1"; failed=1; } }
want 'server-rendered 200 .*Answered by <!-- -->the main process'
want 'page \["app://main/","TanStack Start",true\]'
want 'look \["rgb(\(236, 236, 236\|40, 40, 42\))",true,"52px"\]'
want 'another view 404'
want 'after click \["/about","Answered by the main process at '
(( failed )) && exit 1
print "server check: ok"
