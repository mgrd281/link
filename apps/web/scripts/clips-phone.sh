#!/usr/bin/env bash
# Makes <key>-phone.mp4 beside every clip over 250,000 B in public/media/motion: as wide and as sharp as fits into 250,000 B.
# Phones play it instead (features/directions/shared/motion-source.ts names the keys, its test holds the two together).
# Chili's clips fit already. Run it once after adding a clip; it makes every phone file again. Needs ffmpeg with x264.
set -euo pipefail
cd "$(dirname "$0")/../public/media/motion"
LIMIT=250000
for clip in *.mp4; do
  case "$clip" in chili-* | *-phone.mp4) continue ;; esac
  [ "$(stat -c %s "$clip")" -gt "$LIMIT" ] || continue
  own=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$clip")
  small="${clip%.mp4}-phone.mp4"
  # Never wider than the clip itself; a clip narrower than 540 px starts at its own width.
  for wide in $(printf '%s\n' "$own" 540 432 360 288 | awk -v own="$own" '$1 <= own && $1 <= 540' | sort -rnu); do
    for crf in 28 29 30 31 32 33 34; do
      ffmpeg -v error -y -i "$clip" -vf "scale=$wide:-2" -an -c:v libx264 -preset slow -crf "$crf" -pix_fmt yuv420p -movflags +faststart "$small"
      if [ "$(stat -c %s "$small")" -le "$LIMIT" ]; then
        echo "$small: $wide px, crf $crf, $(stat -c %s "$small") B"
        continue 3
      fi
    done
  done
  echo "$clip does not fit" >&2
  exit 1
done
