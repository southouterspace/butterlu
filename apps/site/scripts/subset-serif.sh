#!/usr/bin/env bash
# Rebuilds src/assets/fonts/butterlu-serif.woff2 from Justin's full ButterLu Serif
# (a variable font, wght 100-900, kept out of the repo) for the paper look.
# Needs: pip install fonttools brotli. Usage: scripts/subset-serif.sh path/to/ButterLu-Serif.woff2
set -euo pipefail
src="$1"
out="$(dirname "$0")/../src/assets/fonts/butterlu-serif.woff2"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Only what the site's words use (Justin, 2026-12-10): printable ASCII, the no-break space,
# curly quotes, dashes, ellipsis, middle dot, ×, and the accents in today's copy (í ñ ó ¿).
# A character outside this set still shows, in Georgia; add it here and re-run when new copy needs it.
unicodes="U+0020-007E,U+00A0,U+00B7,U+00BF,U+00D7,U+00E9,U+00ED,U+00F1,U+00F3,U+2013-2014,U+2018-2019,U+201C-201D,U+2026"
# Name table: copyright, family, style and version only (IDs 0-6); no vendor URLs.
# The font has no hinting programs or other executable tables; nothing in it calls out.
python3 -m fontTools.subset "$src" --unicodes="$unicodes" \
  --layout-features="kern,liga,ccmp,locl,case,mark,mkmk" \
  --no-hinting --name-IDs='0,1,2,3,4,5,6' --name-languages='0x409' \
  --flavor=woff2 --output-file="$tmp/sub.woff2"
# Keep weight variable over the range the site uses only.
python3 - "$tmp/sub.woff2" "$out" <<'PY'
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
f = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {'wght': (300, 500)})
f.flavor = 'woff2'
f.save(sys.argv[2])
PY
ls -l "$out"
