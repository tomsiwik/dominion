#!/bin/zsh
# Builds the programs as they ship: the launcher from a profile of its own work, which makes it smaller and its JavaScript faster.
#
#     package/release/build.sh OUT        OUT/{launcher,dominion,dominion-helper,dominion-installer}
#
# Takes about 3 minutes. Blood's database goes to OUT/db, or to $DB. The training opens no visible window. The profile only counts for the
# functions it was made with, so it is made anew each time.
set -u
package=${0:A:h:h}; root=${package:h}
out=${1:?the output folder}
mkdir -p $out/profile/raw || exit 1
out=${out:A}; raw=$out/profile/raw; db=${DB:-$out/db}
[[ -z "$(ls -A $raw)" ]] || { print -u2 "$raw is not empty"; exit 1; }
merge=$(xcrun -f llvm-profdata) || { print -u2 "llvm-profdata comes with the Command Line Tools"; exit 1; }

cd $root
for p in cli.main.main:dominion cli.helper.main:dominion-helper cli.installer.main:dominion-installer; do
	blood build ${p%:*} --release -o $out/${p#*:} --db $db || exit 1
done
trained=$out/profile/launcher
blood build launcher.main.main --release --lto full --pgo generate=$raw -o $trained --db $db || exit 1
node $package/src/launcher/compile.mjs $package $out/profile/js || exit 1

# %c writes the counts as they happen, since the launcher ends without a normal exit.
train() { local name=$1; shift; LLVM_PROFILE_FILE=$raw/$name-%p%c.profraw $trained --background $@ > $out/profile/$name.log 2>&1 || { print -u2 "training failed: $name"; tail -5 $out/profile/$name.log >&2; return 1; }; }
jobs=()
for f in $root/cottontail/bench/programs/*.js; do train ${f:t:r} $f & jobs+=($!); done
train page --compiled $package $out/profile/js $package/release/train.ts & jobs+=($!)
train ui --compiled $package $out/profile/js $package/checks/ui.ts & jobs+=($!)
for j in $jobs; do wait $j || exit 1; done
$merge merge -o $out/profile/launcher.profdata $raw/*.profraw || exit 1
blood build launcher.main.main --release --lto full --pgo use=$out/profile/launcher.profdata -o $out/launcher --db $db || exit 1
ls -l $out/launcher $out/dominion $out/dominion-helper $out/dominion-installer
