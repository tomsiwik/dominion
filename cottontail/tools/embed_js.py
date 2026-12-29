#!/usr/bin/env python3
"""Writes src/runtime/builtin_js.blood from src/js/*.js. Run it after changing a file there."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
out = ["// Written by tools/embed_js.py from src/js. Do not edit.", "namespace cottontail", ""]
for f in sorted((root / "src/js").glob("*.js")):
    text = f.read_text()
    marks = "#" * (1 + max((len(m) - 1 for m in re.findall(r'"#*', text)), default=0))
    out.append(f'const JS_{f.stem.upper()}: str = r{marks}"{text}"{marks}\n')
(root / "src/runtime/builtin_js.blood").write_text("\n".join(out))
