#!/bin/bash
# A throw-away copy of the repository to try the codemods on. Reads $FROM (never writes there), writes $TO.
# node_modules are real folders of symlinks into $FROM's, except @linkyo/* which point at the copy, so that a test
# in the copy runs the copy's kit and no cache file lands in $FROM.
set -euo pipefail
FROM=${FROM:-/home/user/link-prod}
TO=${TO:-/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/repo}
REV=${REV:-HEAD}
if [ ! -f "$TO/package.json" ]; then
  mkdir -p "$TO"
  git -C "$FROM" archive "$REV" -- . ':(exclude)docs' ':(exclude)apps/ios' ':(exclude)apps/web/public' | tar -x -C "$TO"
fi
link() { # <package dir relative to the repo>
  local from="$FROM/$1/node_modules" to="$TO/$1/node_modules" entry name
  [ -d "$from" ] || return 0
  rm -rf "$to"; mkdir -p "$to"
  for entry in "$from"/* "$from"/.bin; do
    name=$(basename "$entry")
    [ -e "$entry" ] || continue
    if [ "$name" = "@linkyo" ]; then
      mkdir -p "$to/@linkyo"
      for pkg in "$entry"/*; do ln -s "$TO/packages/$(basename "$(readlink -f "$pkg")")" "$to/@linkyo/$(basename "$pkg")"; done
    else ln -s "$(readlink -f "$entry")" "$to/$name"; fi
  done
}
link .; link apps/web; for p in "$FROM"/packages/*/; do link "packages/$(basename "$p")"; done
for generated in packages/tokens/dist packages/tokens/src/generated apps/ios; do # git-ignored output, and the iOS folder some lint tests read
  [ -d "$FROM/$generated" ] && rm -rf "$TO/$generated" && cp -r "$FROM/$generated" "$TO/$generated"
done
[ -e "$TO/apps/web/public" ] || ln -s "$FROM/apps/web/public" "$TO/apps/web/public"
echo "copy ready: $TO"
