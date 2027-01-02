"""Builds MathLab's own symbol font from STIX Two Math.

The maths fonts MathLive and MathJax bring are missing some signs, such as a double
integral with a ring. This takes those from STIX Two Math, redraws its contour
integrals to the size of the integral signs beside them, and writes

  mathlab-symbols.woff2                 for the page
  src/lib/document/signs.json           the same signs as outlines, for the PDF

  pip install fonttools brotli
  python build.py <stix-two-math.woff2>

The font comes from https://github.com/stipub/stixfonts (or the npm package
@fontsource/stix-two-math). Its licence is beside this file.
"""
import json
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

HERE = Path(__file__).parent

def codes(text):
    out = []
    for part in text.split():
        first, _, last = part.partition("-")
        out += range(int(first, 16), int(last or first, 16) + 1)
    return out

# Signs the page's maths fonts lack.
SIGNS = codes("""
  A7 A9 B6 C5 2030 2033 2034 2057 20DB 20DC
  2102 210D 2115 2119 211A 211D 2124 212F 1D7D9
  219A 219B 21A4 21A6 21AE 21CD-21CF 27FB 27FC
  2201 2209 220B 220C 2210 2213 2221 2222 222F-2233 2241 2244 2247 2249 2254 2255 225F 2262 226D 2278 2279
  2284 2285 22AC-22AF 22B6 22B7 22BB-22BD 22C9-22CC 2300 2312 25AD 25B1 25C7 25CB
  27C2 27D5-27D7 27E6 27E7 29F5 2A0D 2A11 2A1D 2A2F 2A30 2A3F 2A74 2A75 2A7D 2A7E 2AEB
""")
# Small letters in script and blackboard bold, and digits.
LETTERS = codes("1D4B6-1D4B9 1D4BB 1D4BD-1D4C3 1D4C5-1D4CF 210A 2134 1D552-1D56B 1D7D8-1D7E1")
# The contour integrals, and the sizes of the integral signs beside them: in a line of
# text (from E0C0) and on a line of their own (from E0D0).
RINGS = codes("222F 2230 2231 2232 2233 2A11 2A0D")
SIZES = [(0xE0C0, 805, -306), (0xE0D0, 1360, -862)]

font = TTFont(sys.argv[1])
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
variants = font["MATH"].table.MathVariants
taller = dict(zip(variants.VertGlyphCoverage.glyphs, variants.VertGlyphConstruction))

def bounds(name):
    pen = BoundsPen(glyphs)
    glyphs[name].draw(pen)
    return pen.bounds or (0, 0, 0, 0)

def outline(name, k=1, dx=0, dy=0):
    """Height, depth, width and path, the way MathJax keeps them."""
    x0, y0, x1, y1 = bounds(name)
    pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
    glyphs[name].draw(TransformPen(pen, (k, 0, 0, k, dx, dy)))
    path = pen.getCommands()
    return [round((y1 * k + dy) / 1000, 3), round(-(y0 * k + dy) / 1000, 3), path.removeprefix("M").removesuffix("Z")]

signs, extra = {}, {}
for c in SIGNS + LETTERS:
    height, depth, path = outline(cmap[c])
    signs[c] = [height, max(0, depth), round(glyphs[cmap[c]].width / 1000, 3), path]
for i, c in enumerate(RINGS):
    sizes = [cmap[c], taller[cmap[c]].MathGlyphVariantRecord[-1].VariantGlyph]
    for (base, top, bottom), name in zip(SIZES, sizes):
        x0, y0, x1, y1 = bounds(name)
        k = (top - bottom) / (y1 - y0)
        move = (k, 40 - x0 * k, bottom - y0 * k)
        pen = TTGlyphPen(None)
        glyphs[name].draw(TransformPen(pen, (k, 0, 0, k, move[1], move[2])))
        width = round((x1 - x0) * k) + 90
        extra[base + i] = (pen.glyph(), width)
        height, depth, path = outline(name, *move)
        signs[base + i] = [height, depth, round(width / 1000, 3), path]

for c, (glyph, width) in extra.items():
    name = f"ring{c:04X}"
    font["glyf"][name] = glyph
    font["hmtx"][name] = (width, 0)
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap[c] = name

font.setGlyphOrder(font.getGlyphOrder())

options = Options()
options.layout_features, options.hinting, options.notdef_outline = [], False, True
options.drop_tables += ["MATH", "GSUB", "GPOS", "GDEF", "DSIG", "STAT"]
options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
subsetter = Subsetter(options)
subsetter.populate(unicodes=SIGNS + LETTERS + list(extra))
subsetter.subset(font)
for record in font["name"].names:
    if record.nameID in (1, 4):
        record.string = "MathLab Symbols"
    elif record.nameID == 6:
        record.string = "MathLabSymbols"
    elif record.nameID == 3:
        record.string = "MathLabSymbols;derived from STIX Two Math"
font.flavor = "woff2"
font.save(HERE / "mathlab-symbols.woff2")
(HERE.parents[1] / "lib/document/signs.json").write_text(json.dumps(signs, separators=(",", ":")) + "\n", encoding="utf8", newline="\n")
print("unicode-range:", ", ".join(f"U+{c:X}" for c in sorted(SIGNS + LETTERS + list(extra))))
