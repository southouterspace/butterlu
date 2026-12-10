#!/usr/bin/env bash
# Rebuilds src/assets/fonts/butterlu-serif.woff2 from Justin's full ButterLu Serif
# (a variable font, wght 100-900, kept out of the repo) for the paper look.
# Needs: pip install fonttools brotli. Usage: scripts/subset-serif.sh path/to/ButterLu-Serif.woff2
set -euo pipefail
src="$1"
out="$(dirname "$0")/../src/assets/fonts/butterlu-serif.woff2"
tmp="$(mktemp -d)"
# Latin-1 and the typographic punctuation the copy uses (curly quotes, dashes, ellipsis, ×, €, ™).
unicodes="U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+20AC,U+2122,U+2212"
python3 -m fontTools.subset "$src" --unicodes="$unicodes" \
  --layout-features="kern,liga,ccmp,locl,case,mark,mkmk" \
  --name-IDs='*' --name-legacy --name-languages='*' \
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
