#!/bin/bash
# Puts the kit's new and changed files (kit/*) into the copy, and writes glyphs.ts.
set -e
cd "$(dirname "$0")"
export REPO=${REPO:-/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/repo}
TO=$REPO
# The files below are copied whole. kit-base.txt holds what they were when this was written: one that has moved on since
# stops the script before it writes anything (merge that one by hand: git diff --no-index <its old version> <the new one>).
moved=$(while read -r hash path; do [ "$(git hash-object "$TO/$path" 2>/dev/null)" = "$hash" ] || echo "  $path"; done < kit-base.txt)
[ -z "$moved" ] || { echo "changed since this was written, nothing copied:"; echo "$moved"; exit 1; }
cp kit/*.ts kit/*.tsx "$TO/packages/ui/src/"
node gen-glyphs.mjs
cp kit-test/*.ts kit-test/*.tsx "$TO/packages/ui/test/"
cp config/eslint/index.js config/eslint/plugin.js config/eslint/kit-exceptions.js config/eslint/lucide-aliases.js "$TO/packages/config/eslint/"
cp config/eslint/rules/*.js "$TO/packages/config/eslint/rules/"
cp config/test/*.js "$TO/packages/config/test/"
# The media kit's guard (console-guard.test.ts, rule 6): a glyph by its meaning is a drawing, not a kit component.
python3 - "$REPO/apps/web/src/features/app/console-guard.test.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
for a, b in [
    ('/** Rule 6: what the media kit\'s renderer may take from @linkyo/ui (helpers, no components). */\nconst MEDIA_KIT_UI = new Set(["cn", "Icon"]);',
     '/** Rule 6: what the media kit\'s renderer may take from @linkyo/ui: helpers and glyphs by meaning, no components. */\nconst MEDIA_KIT_UI = { has: (name: string) => ["cn", "Icon", "icons"].includes(name) || /^[a-z]\\w*Icon$/.test(name) };'),
    ("(cn and Icon only)`", "(cn, Icon and glyphs only)`"),
    ("takes only cn and Icon from @linkyo/ui", "takes only cn, Icon and glyphs from @linkyo/ui"),
    ("import { Button, cn, Icon, Switch as Toggle }", "import { Button, cn, Icon, icons, languageIcon, Switch as Toggle }"),
]:
    assert a in s, a[:60]; s = s.replace(a, b)
open(p, "w").write(s)
PY
