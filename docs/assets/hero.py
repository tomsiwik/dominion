# Draws docs/assets/hero.svg. Text becomes outlines, so nobody needs the fonts (Anton and OpenMono, both SIL OFL 1.1).
#     uv run --no-project --with fonttools --with brotli python docs/assets/hero.py FONTS docs/assets/logo.png docs/assets/hero.svg
# FONTS holds anton.woff2, openmono-kinky-400.woff2 and openmono-brand-700.woff2: https://github.com/googlefonts/AntonFont, https://github.com/anomalyco/openmono
import base64, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

fonts, logo, out = sys.argv[1], sys.argv[2], sys.argv[3]
RED, BLACK, WHITE, GREY = "#dc1f3a", "#242427", "#f4f1ee", "#a39b97"
loaded = {}
def font(name):
    if name not in loaded:
        f = TTFont(f"{fonts}/{name}.woff2"); loaded[name] = (f, f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm)
    return loaded[name]

def text(name, s, x, y, size, fill, track=0.0):
    """Outlines of s with its baseline at y. Answers the path and the x after the last letter."""
    f, glyphs, cmap, em = font(name); k = size / em; d = []
    for ch in s:
        g = glyphs[cmap[ord(ch)]]; pen = SVGPathPen(glyphs, lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
        g.draw(TransformPen(pen, (k, 0, 0, -k, x, y))); d.append(pen.getCommands()); x += g.width * k + track * size
    return f'<path fill="{fill}" d="{"".join(d)}"/>', x - track * size

def width(name, s, size, track=0.0): return text(name, s, 0, 0, size, "", track)[1]

parts = []
def line(y, size, pieces):
    """A line of plain words and stamps: a stamp is a red box whose letters are holes."""
    x = 66.0
    for kind, s in pieces:
        if kind == "stamp":
            w = width("openmono-brand-700", s, size * 0.92, 0.04); pad = size * 0.34
            p, _ = text("openmono-brand-700", s, x + pad, y - size * 0.02, size * 0.92, BLACK, 0.04)
            parts.append(f'<g filter="url(#worn)"><rect x="{x:.1f}" y="{y - size * 0.98:.1f}" width="{w + 2 * pad:.1f}" height="{size * 1.34:.1f}" fill="{RED}"/></g>{p}')
            x += w + 2 * pad
        else:
            p, x = text("openmono-kinky-400", s, x, y, size, {"plain": WHITE, "red": RED, "grey": GREY}[kind]); parts.append(p)

# The hatched shapes on the right repeat the logo: a hexagon around a triangle.
import math
def hexagon(cx, cy, r): return " ".join(f"{cx + r * math.cos(math.radians(a)):.1f},{cy + r * math.sin(math.radians(a)):.1f}" for a in range(-90, 270, 60))
cx, cy = 1164, 268
shape = (f'<polygon points="{hexagon(cx, cy, 236)}" fill="none" stroke="url(#hatch)" stroke-width="46" stroke-linejoin="miter"/>'
         f'<polygon points="{cx - 70:.0f},{cy - 118} {cx + 134:.0f},{cy} {cx - 70:.0f},{cy + 118}" fill="url(#hatch)"/>')

name, _ = text("anton", "DOMINION", 64, 250, 176, RED, 0.035)
line(342, 30, [("plain", "desktop apps with "), ("stamp", "ELECTRON'S API"), ("plain", " in Blood.")])
line(390, 30, [("stamp", "ONLY 3.5 MB"), ("plain", ". "), ("stamp", "NO CHROMIUM"), ("plain", ".")])
line(446, 23, [("red", "it is young. "), ("grey", "macOS on Apple silicon only.")])
png = base64.b64encode(open(logo, "rb").read()).decode()
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1280 560" width="1280" height="560" role="img"><title>Dominion</title><desc>Desktop apps with Electron's API in Blood. Only 3.5 MB, without Chromium. It is young: macOS on Apple silicon only.</desc><defs><pattern id="hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="9" height="2.2" fill="#2b2928"/></pattern><radialGradient id="glow"><stop offset="0" stop-color="#dc1f3a" stop-opacity="0.55"/><stop offset="0.55" stop-color="#dc1f3a" stop-opacity="0.16"/><stop offset="1" stop-color="#dc1f3a" stop-opacity="0"/></radialGradient><filter id="worn" x="-2%" y="-8%" width="104%" height="116%"><feTurbulence type="fractalNoise" baseFrequency="0.11 0.07" numOctaves="3" seed="7"/><feDisplacementMap in="SourceGraphic" scale="4.5" xChannelSelector="R" yChannelSelector="G"/></filter></defs><rect width="1280" height="560" fill="{BLACK}"/><image x="826" y="62" width="436" height="436" href="data:image/png;base64,{png}"/><g filter="url(#worn)">{name}</g>{"".join(parts)}</svg>'''
open(out, "w").write(svg); print(len(svg), "bytes")
