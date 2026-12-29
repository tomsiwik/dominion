#!/usr/bin/env python3
"""Makes the workspace OUT: Cottontail with JavaScriptCore instead of QuickJS. Then `blood build cli.main` in it.
Usage: build.py OUT

macOS lets JavaScriptCore compile to machine code only in a program with the entitlement in entitlements.plist; without
it everything is interpreted: codesign -f -s - --entitlements entitlements.plist PROGRAM"""
import pathlib, re, shutil, sys
here = pathlib.Path(__file__).resolve().parent
root = here.parent.parent.parent
out = pathlib.Path(sys.argv[1]).resolve()
members = [m for m in re.findall(r'"([^"]+/[^"]+)"', (root / "workspace.blood").read_text()) if m != "vendors/quickjs"]
for part in members:
    shutil.rmtree(out / part, ignore_errors=True)
    if part != "src/engine":
        shutil.copytree(root / part, out / part)
# This engine is made of system calls, so whoever uses it needs its service `engine.Sys`.
for p in [*out.glob("src/runtime/*.blood"), *out.glob("src/cli/*.blood")]:
    t = p.read_text()
    if p.name == "package.blood":
        t = t.replace('Dep { name: "engine" }', 'Dep { name: "engine", allow_ffi: true }')
        if p.parent.name == "cli":
            t = t.replace("deps: [", 'deps: [Dep { name: "engine", allow_ffi: true }, ')
    else:
        t = re.sub(r"(needs|provide) \{ ((?:cottontail\.)?Sys)\b", r"\1 { \2, engine.Sys", t)
    p.write_text(t)
engine = out / "src/engine"
engine.mkdir(parents=True)
shutil.copy(here.parent / "engine.blood", engine)
for f in here.glob("*.blood"):
    shutil.copy(f, engine)
text = (here / "boot.js").read_text()
marks = "#" * (1 + max((len(m) - 1 for m in re.findall(r'"#*', text)), default=0))
(engine / "boot.blood").write_text(f'// Written by build.py from boot.js.\nnamespace engine\n\nconst BOOT_JS: str = r{marks}"{text}"{marks}\n')
(out / "workspace.blood").write_text((root / "workspace.blood").read_text().replace('"vendors/quickjs", ', ""))
