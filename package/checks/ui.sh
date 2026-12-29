#!/bin/zsh
# createUI on macOS. Usage: ui.sh PROGRAM [--show]. Without --show nothing appears. With it, one window shows on AeroSpace workspace V for
# about 2 seconds, without taking the keyboard.
set -u
here=${0:A:h}; package=${here:h}; program=${1:?the dominion program}
tmp=$(mktemp -d); moved=$tmp/moved
node $package/src/launcher/compile.mjs $package $tmp/js || exit 1
if [[ ${2:-} != --show ]]; then
	$program --background --compiled $package $tmp/js $here/ui.ts
	code=$?; print "exit $code"; exit $code
fi
# Without --background: AeroSpace only looks for windows of programs in the Dock.
$program --compiled $package $tmp/js $here/ui.ts $moved &
pid=$!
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
