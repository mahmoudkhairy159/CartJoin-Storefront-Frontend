"""Create the WOFF2 used by app-icon from the locked Remix Icon package.

Run after changing ICON_GLYPHS or upgrading Remix Icon.
uv run --no-project --with 'fonttools[woff]==4.69.1' python scripts/build-icon-subset.py
"""
from pathlib import Path
import re

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / "node_modules/remixicon/fonts"
STYLES = ROOT / "src/styles"
stylesheet = STYLES / "_icons.scss"
destination = STYLES / "remixicon-subset.woff2"
icons = (ROOT / "src/app/shared/icons.ts").read_text(encoding="utf-8")
names = sorted(set(re.findall(r"'(ri-[a-z0-9-]+)'", icons)))
glyphs = dict(re.findall(r'\.(ri-[a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-f]+)"', (FONTS / "remixicon.css").read_text(encoding="utf-8")))
if not names or set(names) - glyphs.keys():
    raise ValueError(f"Check icon names against remixicon.css: {set(names) - glyphs.keys()}")

points = {int(glyphs[name], 16) for name in names}
font = TTFont(FONTS / "remixicon.ttf", recalcTimestamp=False)
if not points.issubset(font.getBestCmap()):
    raise ValueError("The installed Remix font does not contain every requested code point")
subsetter = subset.Subsetter()
subsetter.populate(unicodes=points)
subsetter.subset(font)
font.flavor = "woff2"
font.save(destination)
if set(TTFont(destination).getBestCmap()) != points:
    raise ValueError("The generated icon font differs from ICON_GLYPHS")

base = stylesheet.read_text(encoding="utf-8").split("app-icon.ri-", 1)[0]
rules = "".join(f"app-icon.{name}::before {{\n  content: '\\{glyphs[name]}';\n}}\n" for name in names)
stylesheet.write_text(base + rules, encoding="utf-8", newline="\n")
print(f"{len(names)} names, {len(points)} glyphs, {destination.stat().st_size} bytes")
