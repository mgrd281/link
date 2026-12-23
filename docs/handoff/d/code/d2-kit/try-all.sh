#!/bin/bash
# The order of the contract, on a throw-away copy: T1 (part 2) → K1 → K2 → six owners → T2 (part 2) → K3; then types and
# both rules. One commit each on the branch "final".   REPO=<copy made by make-copy.sh, with one commit> ./try-all.sh
set -e
cd "$(dirname "$0")"; HERE=$PWD; T2=$HERE/../d2-theme; DATA=$HERE/../../data/d2-kit; export REPO
git="git -C $REPO -c user.name=try -c user.email=try@example.invalid"
BASE=$($git rev-list --max-parents=0 HEAD); $git checkout -q -f -B final "$BASE"
save() { $git add -A; $git commit -qm "$1"; echo "$1: $($git show --shortstat --format= HEAD)"; }
node "$T2/apply.mjs" "$REPO" design >/dev/null; save T1
./install-kit.sh >/dev/null; save K1
node extract-tables.mjs all >/dev/null; node codemod-fields.mjs >/dev/null; node tidy-imports.mjs >/dev/null; save K2
$git show --name-only --format= HEAD > "$DATA/files-K2.txt"
for o in ${ORDER:-marketing app admin creator rest bookings}; do ./owner.sh $o > "$DATA/owner-$o.log" 2>&1; save "$o"; $git show --name-only --format= HEAD > "$DATA/files-$o.txt"; done
node "$T2/apply.mjs" "$REPO" theme >/dev/null; save T2
python3 last.py >/dev/null; python3 rules-text.py >/dev/null; save K3
node lint-kit-rules.mjs; node check-aliases.mjs; node --max-old-space-size=6000 check-types.mjs "$BASE"
