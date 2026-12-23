#!/bin/bash
# The dashboard's own fields before (base commit) and after, side by side as HTML: writes try/d2-kit/picture/{old,new}.html
set -e
cd "$(dirname "$0")"; HERE=$PWD
R=${REPO:-/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/repo}; cd "$R"
BASE=$(git rev-list --max-parents=0 HEAD); A=apps/web/src/features/app
git show $BASE:$A/form.tsx > $A/old-form.tsx
git show $BASE:$A/settings/switch-list-row.tsx | sed 's#from "../list"#from "../tile"#' > $A/settings/old-switch-list-row.tsx
cp "$HERE/fields.test.tsx" $A/fields-picture.test.tsx
OUT=/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/picture; mkdir -p $OUT
(cd apps/web && PICTURE_OUT=$OUT npx vitest run src/features/app/fields-picture.test.tsx 2>&1 | tail -6)
node "$HERE/../css.mjs" "$R" $OUT/app.css
rm $A/old-form.tsx $A/settings/old-switch-list-row.tsx $A/fields-picture.test.tsx
