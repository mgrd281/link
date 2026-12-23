#!/bin/bash
# The whole programme on the copy, commit by commit as the contract orders them; writes patches/<owner>.patch, the hand
# work of each area on top of its codemods.
set -e
cd "$(dirname "$0")"; HERE=$PWD
export REPO=${REPO:-/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/repo}
git="git -C $REPO -c user.name=try -c user.email=try@example.invalid"
$git reset -q --hard "$($git rev-list --max-parents=0 HEAD)"; $git clean -fdq apps packages
save() { $git add -A; $git commit -qm "$1"; echo "== $1: $($git show --stat --format= HEAD | tail -1)"; }
declare -A OWNER=( [marketing]="marketing,errors,other" [app]="app" [admin]="admin" [creator]="creator,previews" [rest]="account-pay,legal,ai,design" [bookings]="bookings" )
./install-kit.sh; save "C0 kit and rules"
node extract-tables.mjs all; node codemod-fields.mjs; node tidy-imports.mjs; save "C1 tables and fields"
[ "$1" = c1 ] && exit 0
for owner in ${ORDER:-marketing app admin creator rest bookings}; do
  echo "#### $owner"; a=${OWNER[$owner]}
  node codemod-icons.mjs $a; node codemod-cards.mjs $a --list; node codemod-type.mjs $a; node tidy-imports.mjs; save "codemods: $owner"
done
before=$($git rev-parse HEAD)
python3 hand.py; python3 hand-panels.py; python3 hand-tests.py; node tidy-imports.mjs; node check-parse.mjs; save "hand work"
mkdir -p patches; rm -f patches/*.patch
for owner in marketing app admin creator rest bookings; do
  files=$($git diff --name-only $before HEAD | node owner-files.mjs "${OWNER[$owner]}")
  if [ -n "$files" ]; then (cd $REPO && git diff $before HEAD -- $files) > patches/$owner.patch; echo "patch $owner: $(grep -c '^diff' patches/$owner.patch) files"; else echo "patch $owner: nothing by hand"; fi
done
