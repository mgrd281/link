#!/bin/bash
# D3: one package's whole commit on a checkout that has the packages before it (D3-BUILD-SPEC.md, section 3).
#   REPO=<checkout> ./package.sh slugs|accounts|ground|prices|gallery|frame|bookings|help|contact
# Applies the package's code and words and prints what git sees. It commits nothing.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
: "${REPO:?REPO=<checkout> is missing}"
WEB="$REPO/apps/web"
patch() { # All of it or nothing. When a file has moved on: git apply --reject, then the .rej files by hand.
  git -C "$REPO" apply --index "$HERE/patches/$1.patch"
}
words() { node "$HERE/apply-words.mjs" "$WEB/src/messages" "$1"; }
case "${1:-}" in
  slugs)
    node "$HERE/slugs.codemod.mjs" "$WEB" --check
    node "$HERE/slugs.codemod.mjs" "$WEB"
    node "$HERE/slugs-tests.codemod.mjs" "$WEB"
    git -C "$REPO" add -A
    patch 1-sicherheit ;;
  accounts) patch 2-accounts; words accounts ;;
  ground) patch 3-ground; words trust ;; # sections.tsx has changed? split-sections.mjs cuts it anew; then the patch's other files.
  prices) patch 4-prices; words prices ;;
  gallery) patch 5-gallery; words gallery ;;
  frame) patch 6-frame; words frame ;;
  bookings) patch 7-bookings; words bookings ;;
  help) patch 8-help; words help ;;
  contact) patch 9-contact; words contact ;;
  *) echo "which package?" >&2; exit 2 ;;
esac
git -C "$REPO" status --short
