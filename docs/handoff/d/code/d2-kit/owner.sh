#!/bin/bash
# One owner's whole commit on a checkout that has C0 and C1: REPO=<checkout> ./owner.sh marketing|app|admin|creator|rest|bookings
# Codemods for the owner's areas, then the hand work (patches/<owner>.patch), then the lint rules' list for those areas.
set -e
cd "$(dirname "$0")"; HERE=$PWD
[ -n "$REPO" ] || { echo "REPO=<checkout> is missing"; exit 1; }
case "$1" in
  marketing) a=marketing,errors,other ;; app) a=app ;; admin) a=admin ;; creator) a=creator,previews ;;
  rest) a=account-pay,legal,ai,design ;; bookings) a=bookings ;; *) echo "which owner?"; exit 1 ;;
esac
node codemod-icons.mjs $a; node codemod-cards.mjs $a; node codemod-type.mjs $a; node tidy-imports.mjs
# Plain apply: all of the patch or none of it. When a file has moved on since 72282de0, run it with --reject and do the .rej by hand.
if [ -f patches/$1.patch ]; then git -C "$REPO" apply "$HERE/patches/$1.patch"; echo "hand work applied"; fi
node tidy-imports.mjs; node check-parse.mjs
# The activity log's "contract ended" takes the glyph the rest of the console has (FileX2 is banned in the last commit).
if [ "$1" = admin ]; then f="$REPO/apps/web/src/features/admin/activity-icons.ts"; grep -q FileX2 "$f" && sed -i 's/FileX2/FileX/g' "$f"; fi
# The console's five panel switches are tabs now: the browser tests ask for "tab" there.
[ "$1" = admin ] && python3 hand-e2e.py "$REPO/apps/web/e2e" | grep "lines changed"
[ "$1" = admin ] && cp e2e/console-tabs-app.spec.ts "$REPO/apps/web/e2e/"
node lint-kit-rules.mjs $a --list
