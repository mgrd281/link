#!/bin/bash
# The whole order on a throw-away copy with one commit (d2-kit/make-copy.sh, but with docs): REPO=<copy> [LANES="…"] d2-try.sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd); LOG=${LOG:-/dev/null}
git="git -C $REPO -c user.name=try -c user.email=try@example.invalid"
BASE=$($git rev-list --max-parents=0 HEAD); $git checkout -q -f -B final "$BASE"; $git clean -fdq apps packages docs
for p in design kit fields theme ${LANES:-marketing rest app bookings admin creator} close; do
  "$HERE/d2.sh" $p >> "$LOG" 2>&1 || { echo "STOPPED at $p"; tail -20 "$LOG"; exit 1; }
  $git add -A; $git commit -qm "$p"; echo "$p: $($git show --shortstat --format= HEAD)"
done
node "$HERE/d2-kit/lint-kit-rules.mjs"
