#!/bin/zsh
# See window.md. Usage: window.sh PROGRAM [--focus]
set -u
here=${0:A:h}; package=${here:h}; program=${1:?the dominion program}; shift
tmp=$(mktemp -d); moved=$tmp/moved
node $package/src/launcher/compile.mjs $package $tmp/js || exit 1
$program --compiled $package $tmp/js $here/window.ts $moved "$@" &
pid=$!
# Hiding and showing can bring it back to the current workspace, so this goes on until the end.
while kill -0 $pid 2>/dev/null; do
	aerospace list-windows --all --format '%{window-id}|%{app-pid}|%{workspace}|%{window-title}' | while IFS='|' read -r id owner space title; do
		[[ $owner == $pid ]] || continue
		if [[ $space != V ]]; then aerospace move-node-to-workspace --window-id $id V
		elif [[ ! -e $moved ]]; then print -r -- "$title" > $moved.new; mv $moved.new $moved; fi
	done
	sleep 0.02
done
wait $pid
code=$?
print "exit $code"
exit $code
