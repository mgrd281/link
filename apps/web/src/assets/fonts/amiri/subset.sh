#!/usr/bin/env bash
# Cuts amiri-arabic-{400,700}-normal.woff2, what a page in Amiri loads, from the whole faces beside them (amiri-full-*): the
# letters of Arabic, Persian, Urdu, Kurdish, Uyghur and Maghrebi writing with their vowel signs, digits, punctuation and
# spaces, a Quran quote's signs and brackets and Urdu's honorifics, every ligature and every layout feature between them.
# Any other character stays with the whole face (fonts.ts).
# The list is the `unicode-range` of arabicAmiri in fonts.ts; fonts.test.ts holds the list, the range and the files together.
# Needs: pip install fonttools==4.69.1 brotli==1.2.1. A third package, uharfbuzz, would change the files where it happens to be
# installed; `--no-harfbuzz-repacker` leaves it out, so the same files come out on every machine.
set -euo pipefail
cd "$(dirname "$0")"
UNICODES="U+0020, U+00A0, U+060C, U+0610-061C, U+061F, U+0621-063A, U+0640-0658, U+065E, U+0660-0671, U+0679, U+067E, U+0686, U+0688, U+0691, U+0695, U+0698, U+069C, U+06A2, U+06A4-06A5, U+06A7-06A9, U+06AD, U+06AF, U+06B5, U+06BA, U+06BE, U+06C0-06C3, U+06C6-06C8, U+06CB-06CC, U+06CE, U+06D0, U+06D2-06ED, U+06F0-06F9, U+0763, U+08F0-08F2, U+200C-200E, U+2010, U+FD3E-FD3F, U+FDF2, U+FDFA"
for weight in 400 700; do
  pyftsubset "amiri-full-$weight-normal.woff2" --unicodes="$UNICODES" --layout-features='*' --no-harfbuzz-repacker --flavor=woff2 --output-file="amiri-arabic-$weight-normal.woff2"
done
