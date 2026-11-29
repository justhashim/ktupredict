"""Outlines "KTUPredict" and "KP" from the bundled Familjen Grotesk Bold into SVG paths.
Run with a python that has fonttools: python3 scripts/build_logo.py
Writes src/assets/logo.svg and public/favicon.svg."""
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

FONT = "node_modules/@fontsource/familjen-grotesk/files/familjen-grotesk-latin-700-normal.woff"
INK, HL = "#1F2D6E", "#FFE14D"
f = TTFont(FONT)
gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm

def outline(text, size, x0, base):
    s = size / upm
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    x = x0
    for ch in text:
        g = cmap[ord(ch)]
        gs[g].draw(TransformPen(pen, (s, 0, 0, -s, x, base)))
        x += gs[g].width * s
    return pen.getCommands(), x

W, H, SIZE, BASE = 0, 56, 44, 40
d1, x1 = outline("KTU", SIZE, 2, BASE)
d2, x2 = outline("Predict", SIZE, x1 + 2, BASE)
width = round(x2 + 4)
logo = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {H}" width="{width}" height="{H}" role="img" aria-label="KTUPredict">
  <style>.a{{fill:{INK}}}.b{{fill:{INK}}}@media (prefers-color-scheme:dark){{.a,.b{{fill:#F8FAFF}}}}</style>
  <rect x="{x1 + 1:.1f}" y="27" width="{x2 - x1 + 2:.1f}" height="14" rx="2" fill="{HL}"/>
  <path class="a" d="{d1}"/>
  <path class="b" d="{d2}"/>
</svg>
'''
open("src/assets/logo.svg", "w").write(logo)

# square mark: KP on the highlighter colour
size = 40
dk, xk = outline("K", size, 0, 0)
dp, xp = outline("P", size, xk - 1, 0)
tw = xp
ox, oy = (64 - tw) / 2, 64 / 2 + size * 0.7 / 2 - 0
# cap height ~0.7em; place baseline so caps are vertically centred
cap = f["OS/2"].sCapHeight * size / upm
oy = 32 + cap / 2
dk, xk = outline("K", size, ox, oy)
dp, _ = outline("P", size, xk - 1, oy)
mark = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="KTUPredict">
  <rect width="64" height="64" rx="12" fill="{HL}"/>
  <path fill="{INK}" d="{dk}{dp}"/>
</svg>
'''
open("public/favicon.svg", "w").write(mark)
open("src/assets/mark.svg", "w").write(mark)
print(width)
