#!/usr/bin/env bash
# Builds the three short clips that take the film's place on Chili Massage's preview, as shipped in
# apps/web/public/media/motion/chili-clip-{stones,oil,calm}.mp4 with their stills beside them (chili-clip-*.<hash>.jpg,
# served by size alone: apps/web/src/features/examples/clip-stills.ts): silent 9:16 loops of 6.7 to 8 s, 360 x 640 from
# a 720 x 1280 master, 24 fps, H.264 High, faststart, one keyframe per loop, at most 250 KB each (the phone rendition's
# cap for motion clips, docs/PROGRAMME.md H1 item 6).
#   stones  hands press two black stones onto an oiled back                (Pexels 6629947, kaboompics)
#   oil     warm oil poured from a massage candle into an open palm         (Pexels 6629846, kaboompics)
#   calm    red flower, small bowl, wooden plate and aroma lamp, still life (Pexels 6187882, Tima Miroshnichenko)
#
# usage: bash clips_chili.sh <sources> <work> <motion_out>
#   <sources>     a folder with one subfolder per clip, <sources>/<id>/<file>:
#                   6629947/6629947-uhd_4096_2160_25fps.mp4  https://www.pexels.com/video/using-stones-to-massage-the-back-6629947/
#                   6629846/6629846-uhd_4096_2160_25fps.mp4  https://www.pexels.com/video/pouring-massage-into-the-palm-6629846/
#                   6187882/6187882-uhd_3840_2160_25fps.mp4  https://www.pexels.com/video/a-wooden-plate-on-the-table-6187882/
#                 Read each page's licence ("License: Free", the Pexels License) and creator before using a clip; the
#                 site's pages answer 403 to curl, the web-fetch agent reads them. With FETCH=1 the missing files are
#                 downloaded from videos.pexels.com (https://www.pexels.com/download/video/<id>/ redirects there).
#   <work>        scratch space: about 3.6 GB (3.4 GB of float16 frames, 1.0 to 1.2 GB a clip, which a re-run with
#                 CLIPS_TO_PREP="" reads again; 170 MB of lossless masters; review files and check.json)
#   <motion_out>  receives chili-clip-<name>.mp4 and beside it chili-clip-<name>.<hash>.jpg, the mp4's own frame 0,
#                 named by the first 8 hex digits of its SHA-256 (apps/web/public/media/motion): the address changes
#                 with the picture, so it is served as immutable (next.config.ts); put each printed hash into
#                 apps/web/src/features/examples/clip-stills.ts
#
# Needs ffmpeg/ffprobe 6, python3 with numpy and Pillow, curl for FETCH=1. About 10 minutes on 4 cores.
# Every crop, path, push-in and balance lives in clips_chili.py (CLIPS); the shared look in film_chili.py (LOOK).
# To redo some clips while tuning: CLIPS_TO_PREP="oil" bash clips_chili.sh ... (CLIPS_TO_PREP="" skips the prep).
set -euo pipefail
if [ "$#" -ne 3 ]; then
  sed -n '2,24p' "$0" >&2
  exit 2
fi
SRC=$(realpath -m "$1")
WORK=$(realpath -m "$2")
MOTION=$(realpath -m "$3")
HERE=$(cd "$(dirname "$0")" && pwd)
PY=(python3 -I "$HERE/clips_chili.py")
CAP=250000                        # bytes: each clip may be at most 250 KB (PROGRAMME.md H1 item 6)
mkdir -p "$SRC" "$WORK" "$MOTION"

# 0. the sources: each clip's file in its own folder (fetched on request), never run or opened from there
while read -r id page file url; do
  if [ ! -s "$SRC/$id/$file" ]; then
    if [ "${FETCH:-0}" != 1 ]; then
      echo "missing $SRC/$id/$file (clip page $page; FETCH=1 downloads it)" >&2
      exit 1
    fi
    mkdir -p "$SRC/$id"
    for wait in 0 30 60; do
      sleep "$wait"
      code=$(curl -s -L -A "Mozilla/5.0" -o "$SRC/$id/$file.part" -w "%{http_code}" "$url" || true)
      [ "$code" = 200 ] && break
      echo "$id: HTTP $code, trying again" >&2
    done
    [ "$code" = 200 ] || { rm -f "$SRC/$id/$file.part"; echo "$id: could not fetch $file" >&2; exit 1; }
    mv "$SRC/$id/$file.part" "$SRC/$id/$file"
  fi
done < <("${PY[@]}" sources)

# 1. decode each clip's frames, crop 9:16 along its path and push in (sub-pixel resample of the full-res source)
# shellcheck disable=SC2086 # CLIPS_TO_PREP is a list of clip names
[ -n "${CLIPS_TO_PREP-stones oil calm}" ] && nice -n 10 "${PY[@]}" prep "$SRC" "$WORK" ${CLIPS_TO_PREP-stones oil calm}

for name in stones oil calm; do
  key=$("${PY[@]}" key "$name")
  # 2. grade (per-clip balance + the film's shared look), the last second dissolved into the first, grain
  #    -> lossless yuv420p master
  nice -n 10 "${PY[@]}" master "$WORK" "$name"
  P=$("${PY[@]}" period "$WORK" "$name")
  # 3. 360 x 640 (spline, accurate rounding, full chroma), H.264 High, yuv420p, silent, faststart, no metadata, one
  #    keyframe per loop (-g = the loop's frame count, no scene-cut keyframes), CRF from 23 up in steps of 0.5 only
  #    while the file is over 250 KB
  out="$WORK/$key.mp4"
  encode() {
    nice -n 10 ffmpeg -nostdin -v error -y -i "$WORK/$name.mkv" -vf "scale=360:640:flags=spline+accurate_rnd+full_chroma_int" \
      -c:v libx264 -preset veryslow -crf "$1" -profile:v high -level:v 3.1 \
      -pix_fmt yuv420p -g "$P" -keyint_min "$P" -sc_threshold 0 -x264-params "aq-mode=3:aq-strength=0.9" \
      -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv \
      -movflags +faststart -an -map_metadata -1 "$out"
  }
  CRF=${CRF:-23}
  crf=$CRF
  encode "$crf"
  while [ "$(stat -c %s "$out")" -gt "$CAP" ]; do
    crf=$(python3 -I -c "print($crf + 0.5)")
    encode "$crf"
  done
  echo "$key: crf $crf -> $(stat -c %s "$out") bytes, $P frames"
  # 4. measure and look: size, fps, length, keyframes, faststart, sound, loop seam against the clip's own steps;
  #    frame sheet and the last and first frames side by side. Stops here when a gate fails. Look at the sheet
  #    yourself: no face, no logo or lettering, nothing clinical, nobody who could be taken for the creator.
  "${PY[@]}" check "$out" "$WORK/review"
  # 5. delivery: the clip, and its still: the clip's own frame 0 (checked against it after JPEG), named by its hash
  cp "$out" "$MOTION/$key.mp4"
  "${PY[@]}" still "$MOTION/$key.mp4" "$WORK/$key.jpg"
  hash=$(sha256sum "$WORK/$key.jpg" | cut -c1-8)
  rm -f "$MOTION/$key".*.jpg "$MOTION/$key.jpg"
  cp "$WORK/$key.jpg" "$MOTION/$key.$hash.jpg"
  echo "$key: still $key.$hash.jpg (clip-stills.ts: \"sample:ex-clip-$key\": { src: \"/media/motion/$key.$hash.jpg\", width: 360, height: 640 })"
done
ls -l "$MOTION"/chili-clip-*.mp4 "$MOTION"/chili-clip-*.jpg
