#!/bin/sh
# Checks that the files here are upstream at the pinned commit with patches/ applied.
# usage: check.sh [CLONE]   CLONE: a clone of upstream that has the commit; default: fetch it.
set -eu
commit=a5958dc040f340bc25353f1128c2ece03dcfa00d
here=$(cd "$(dirname "$0")" && pwd)
clone=${1:-https://github.com/bloodhq/quickjs}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/src" "$tmp/want"
cd "$tmp/src"
git init -q
git fetch -q --depth 1 "$clone" "$commit"
git checkout -q FETCH_HEAD
for p in "$here"/patches/*.patch; do git apply --whitespace=nowarn "$p"; done
cp ./*.blood LICENSE "$tmp/want/"
rm "$tmp/want/workspace.blood"
mkdir "$tmp/have"
cp "$here"/*.blood "$here/LICENSE" "$tmp/have/"
diff -r "$tmp/want" "$tmp/have"
echo "ok: $(ls "$tmp/have" | wc -l | tr -d ' ') files are upstream ${commit%"${commit#???????}"} with $(ls "$here/patches" | grep -c '\.patch$') patches"
