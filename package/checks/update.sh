#!/bin/zsh
# One app updates itself for real, twice: 1.0.0 checks, downloads, swaps and relaunches through /usr/bin/open, and 1.0.1 says that it runs.
# The first time by patch, the second time with a damaged patch, so by the whole download. The release host is on 127.0.0.1.
#
#     package/checks/update.sh [BIN]
#
# BIN has launcher, dominion and dominion-helper, as in the bin folder that apps.sh makes. Without it they are built, with Blood's
# database in $DB or beside the app. The app has no window, no Dock icon, and an ad hoc signature. It lives in a new folder in $TMPDIR,
# which must be on an APFS disk. Its home is there too: open hands on $HOME, and LSEnvironment has the one that Foundation asks for. So it leaves
# nothing in yours, which is checked at the end. The last line is `update check: N ok, 0 failed`, and the script answers 0 only then.
set -u
setopt null_glob
root=${0:A:h:h:h}
id=dev.dominion.update-check
given=${1:-}; [[ -n $given ]] && given=${given:A}
# Everything macOS may keep for an app with this id.
traces=(~/Library/{"Application Support",Caches,WebKit,HTTPStorages}/$id ~/Library/Preferences/$id.plist ~/Library/"Saved Application State"/$id.savedState)
for t in $traces; do [[ -e $t ]] && { print -u2 "$t is there already. Remove it first"; exit 1; }; done

# Without a template, macOS's mktemp ignores $TMPDIR.
tmp=$(mktemp -d "${TMPDIR:-/tmp}/update-check.XXXXXX") || exit 1; tmp=${tmp:A}
register=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
app="$tmp/Applications/Update Check.app"
home=$tmp/home; data="$home/Library/Application Support/$id/stable"
server=
ok=0; failed=0
step() { if [[ $2 == 0 ]]; then (( ok++ )); print "ok   $1"; else (( failed++ )); print "FAIL $1"; fi }
# The app's own programs, without the server and this script.
running() { pgrep -f "^$tmp/Applications/" }
clean() {
	pkill -f "^$tmp/Applications/"
	[[ -n $server ]] && kill $server 2>/dev/null
	$register -u $app 2>/dev/null
	for t in $traces; do rm -rf $t; done
	cd /
	rm -rf $tmp
}
trap clean EXIT
trap 'exit 1' INT TERM

mkdir -p $tmp/bin $tmp/projects $tmp/Applications $tmp/host $home
ln -s $root/package $tmp/package
ln -s $root/templates $tmp/templates
if [[ -n $given ]]; then cp $given/{launcher,dominion,dominion-helper} $tmp/bin/ || exit 1
else
	cd $root
	for p in launcher.main.main:launcher cli.main.main:dominion cli.helper.main:dominion-helper; do
		blood build ${p%:*} --release -o $tmp/bin/${p#*:} --db ${DB:-$tmp/db} || exit 1
	done
fi

# The project: hello-world, with another main script and config.
dominion=$tmp/bin/dominion; project=$tmp/projects/check; log=$tmp/log
$dominion init check --template=hello-world --project=$tmp/projects > /dev/null || exit 1
mkdir -p $project/node_modules
ln -s $root/node_modules/.pnpm/node_modules/vite $project/node_modules/vite
key=$($dominion keygen $tmp/key | sed -n 's/.*publicKey: "\([0-9a-f]*\)".*/\1/p')
port=$(( 20000 + RANDOM % 20000 ))
cat > $project/src/main/index.ts <<END
import { appendFileSync } from "cottontail:fs";
import { Updater, Utils } from "dominion/main";

const say = (line: string) => appendFileSync("$log", line + "\n");
const { version } = await Updater.getLocalInfo();
const done = new Promise<void>((resolve) => {
	Updater.onStatusChange((entry) => {
		say(version + " " + entry.status + (entry.status === "error" ? ": " + entry.message : ""));
		if (entry.status === "complete" || entry.status === "error") resolve();
	});
	setTimeout(resolve, 10000);
});
say(version + " started");
if (version === "1.0.0") {
	try {
		await Updater.checkForUpdate();
		await Updater.downloadUpdate();
		await Updater.applyUpdate();
	} catch (error) {
		say(version + " failed: " + error);
		Utils.quit(1);
	}
} else {
	await done;
	say(version + " login item: " + JSON.stringify(Utils.getLoginItem()));
	say(version + " quits");
	Utils.quit();
}
END

make() {
	cat > $project/dominion.config.ts <<END
export default {
	app: { name: "Update Check", identifier: "$id", version: "$1" },
	build: { main: "src/main/index.ts", views: { main: "src/view" }, mac: { infoPlist: { LSUIElement: true, LSEnvironment: { CFFIXED_USER_HOME: "$home" } } } },
	release: { baseUrl: "http://127.0.0.1:$port", publicKey: "$key" },
};
END
	$dominion bundle --project=$project --channel=stable > $tmp/make.log 2>&1 && $dominion release --project=$project --channel=stable --key=$tmp/key --out=$tmp/host >> $tmp/make.log 2>&1 && return 0
	cat $tmp/make.log
	return 1
}
make 1.0.0; step "1.0.0 is built and released" $?
cp -R "$project/build/stable/Update Check.app" $tmp/first.app
make 1.0.1; step "1.0.1 is built and released" $?
patches=($tmp/host/*.patch)
[[ $#patches == 1 ]]; step "with one patch" $?
(( failed )) && { print "update check: $ok ok, $failed failed"; exit 1; }
print "     patch $(stat -f %z $patches[1]) bytes, whole app $(stat -f %z $(ls -t $tmp/host/*.tar.zst | head -1)) bytes"

/usr/bin/python3 -m http.server $port --bind 127.0.0.1 --directory $tmp/host > /dev/null 2> $tmp/requests &
server=$!
for i in {1..50}; do curl -qs -o /dev/null http://127.0.0.1:$port/ && break; sleep 0.1; done

# round NAME: a fresh 1.0.0 that updates itself
round() {
	rm -rf $app $data
	cp -R $tmp/first.app $app
	: > $log; : > $tmp/requests
	HOME=$home /usr/bin/open -g $app; step "$1: 1.0.0 is opened" $?
	for i in {1..600}; do grep -qE '1\.0\.1 quits|failed:' $log && break; sleep 0.1; done
	for i in {1..50}; do running > /dev/null || break; sleep 0.1; done
	sed 's/^/     /' $log
	grep -q '^1.0.0 started' $log; step "$1: 1.0.0 ran" $?
	grep -q '^1.0.1 started' $log; step "$1: 1.0.1 was started by the update" $?
	grep -q '^1.0.1 complete' $log; step "$1: 1.0.1 knows the update succeeded" $?
	grep -q '^1.0.1 quits' $log; step "$1: 1.0.1 quit" $?
	grep -q '"version":"1.0.1"' "$app/Contents/Resources/version.json"; step "$1: the app on disk is 1.0.1" $?
	codesign --verify --deep --strict $app; step "$1: its signature is valid" $?
	! running > /dev/null; step "$1: no process is left" $?
	[[ -z $(ls $data/updates | grep -vE '^update\.json(\.sig)?$') ]]; step "$1: the old app and the notes are cleaned up" $?
	/usr/bin/python3 -I -c 'import json, sys; r = json.load(open(sys.argv[1])); sys.exit([r["app_bundle_path"], r["version"]] != [sys.argv[2], "1.0.1"])' $data/.electrobun-uninstall.json $app
	step "$1: the first start recorded the app, and the update its version" $?
	grep '^1.0.1 login item' $log | grep -qv '"enabled"'; step "$1: no login item" $?
}
round patch
grep -q '^1.0.0 patch-applied' $log && grep -q '\.patch' $tmp/requests && ! grep -q '\.tar\.zst' $tmp/requests; step "patch: only the patch was downloaded" $?

printf 'damaged' | dd of=$patches[1] bs=1 seek=100 conv=notrunc 2>/dev/null
round damaged
grep -q '^1.0.0 patch-failed' $log && grep -q '\.tar\.zst' $tmp/requests; step "damaged: the whole app was downloaded instead" $?
left=(); for t in $traces; do [[ -e $t ]] && left+=$t; done
(( $#left == 0 )); step "nothing in the real home $left" $?

print "update check: $ok ok, $failed failed"
(( failed == 0 ))
