#!/bin/bash
# D2 rest, one command per package (D2-BUILD-SPEC.md):   REPO=<checkout> d2.sh <package>
#   ground (one builder, in this order):  design  kit  fields  theme
#   lanes (at the same time):             marketing rest  |  app bookings  |  admin creator
#   close (the ground builder):           close
# Every step stops before or at the first place that is not what it expects; then `git checkout -- .`, look, fix the edit.
set -e
[ -n "$REPO" ] || { echo "REPO=<checkout> is missing"; exit 1; }
export REPO=$(cd "$REPO" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd); K=$HERE/d2-kit; T=$HERE/d2-theme
case "$1" in
  design) node "$T/apply.mjs" "$REPO" design ;;
  kit) "$K/install-kit.sh" ;;
  fields) node "$K/extract-tables.mjs" all; node "$K/codemod-fields.mjs"; node "$K/tidy-imports.mjs"; node "$K/check-parse.mjs" ;;
  theme) node "$T/apply.mjs" "$REPO" theme ;;
  marketing|rest|app|bookings|admin|creator) "$K/owner.sh" "$1" ;;
  close) python3 "$K/last.py"; python3 "$K/rules-text.py"; node "$T/apply.mjs" "$REPO" docs; node "$K/lint-kit-rules.mjs"; node "$K/check-aliases.mjs" ;;
  *) echo "which package?"; exit 1 ;;
esac
