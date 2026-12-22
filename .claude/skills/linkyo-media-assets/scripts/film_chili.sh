#!/usr/bin/env bash
# Retired from the page on 22 Dec 2026: three short clips took the film's place (clips_chili.sh, which shares this
# film's grade), and chili-film.mp4 and ex-film-chili.jpg left the repository. Kept as the worked recipe for a film.
# Builds the film that opened "Massagen & Preise" on Chili Massage's preview from four Mixkit clips, as it shipped in
# apps/web/public/media/motion/chili-film.mp4 with its still apps/web/src/assets/examples/ex-film-chili.jpg:
# a 14.6 s silent 4:5 loop, 720 x 900 from a 1080 x 1350 master, 24 fps, H.264 High, faststart, at most 1.2 MB.
# (The page shows it at most 560 CSS px wide, 350 on a 390 px phone; 720 x 900 halves the file a phone loads.)
#   candles (41741) -> hands knead an oiled shoulder (4744) -> one hand glides up the back (4744)
#   -> rolled towels in a wooden rack (43230) -> one flame in a glass votive (41731) -> back to the candles
#
# usage: bash film_chili.sh <sources> <work> <out>
#   <sources>  a folder with one subfolder per clip, <sources>/<id>/<file>:
#                41741/41741-1080.mp4  https://mixkit.co/free-stock-video/very-large-and-very-small-candles-lit-in-the-dark-41741/
#                4744/4744-2160.mp4    https://mixkit.co/free-stock-video/masseur-giving-a-massage-in-a-spa-4744/
#                43230/43230-2160.mp4  https://mixkit.co/free-stock-video/barber-towel-rack-43230/
#                41731/41731-1080.mp4  https://mixkit.co/free-stock-video/a-persons-hand-accommodating-small-candles-41731/
#              Read each page's visible licence badge before using a clip: data-license="videoFree" ("Mixkit Stock
#              Video Free License"), never "videoRestricted"; the page's JSON-LD license says #videoFree even on
#              restricted clips, so it proves nothing. With FETCH=1 the
#              missing files are downloaded from https://assets.mixkit.co/videos/<id>/<file>, 20 s apart (Mixkit's
#              Cloudflare answers 429 to quick runs of requests).
#   <work>     scratch space: about 4 GB of float16 frames, the lossless master, review frames and check.json
#   <out>      receives chili-film.mp4 and ex-film-chili.jpg (the master's frame 0 at 1080 x 1350, JPEG quality 85)
#
# Needs ffmpeg/ffprobe 6, python3 with numpy and Pillow, curl for FETCH=1. About 10 minutes.
# Every shot, crop, push-in and grade value lives in film_chili.py (SHOTS, ORDER, LOOK). To redo some shots while
# tuning: SHOTS_TO_PREP="glide towels" bash film_chili.sh ...
set -euo pipefail
if [ "$#" -ne 3 ]; then
  sed -n '2,28p' "$0" >&2
  exit 2
fi
SRC=$(realpath -m "$1")
WORK=$(realpath -m "$2")
OUT=$(realpath -m "$3")
HERE=$(cd "$(dirname "$0")" && pwd)
PY=(python3 -I "$HERE/film_chili.py")
FILM=$WORK/chili-film.mp4
CAP=1200000                       # bytes: the film may be at most 1.2 MB
CRF=${CRF:-25}                    # start; steps up by 0.5 only while the file is over the cap
mkdir -p "$SRC" "$WORK" "$OUT"

# 0. the sources: each clip's file in its own folder (fetched on request), never run or opened from there
while read -r id page file; do
  if [ ! -s "$SRC/$id/$file" ]; then
    if [ "${FETCH:-0}" != 1 ]; then
      echo "missing $SRC/$id/$file (clip page $page; FETCH=1 downloads it)" >&2
      exit 1
    fi
    mkdir -p "$SRC/$id"
    for wait in 0 30 60 120; do
      sleep "$wait"
      code=$(curl -s -A "Mozilla/5.0" -o "$SRC/$id/$file.part" -w "%{http_code}" "https://assets.mixkit.co/videos/$id/$file" || true)
      [ "$code" = 200 ] && break
      echo "$id: HTTP $code, trying again" >&2
    done
    [ "$code" = 200 ] || { rm -f "$SRC/$id/$file.part"; echo "$id: could not fetch $file" >&2; exit 1; }
    mv "$SRC/$id/$file.part" "$SRC/$id/$file"
    sleep 20
  fi
done < <("${PY[@]}" sources)

# 1. decode each shot's frames, crop 4:5 and push in (sub-pixel resample of the full-res source) -> float16 frames
# shellcheck disable=SC2086 # SHOTS_TO_PREP is a list of shot names
"${PY[@]}" prep "$SRC" "$WORK" ${SHOTS_TO_PREP:-candles hands glide towels flame}

# 2. grade (per-shot balance + one shared look), 1 s eased cross-dissolves in a closed ring (the tail dissolves
#    into the head), soft luma grain -> lossless yuv420p master
"${PY[@]}" master "$WORK" "$WORK/master.mkv"

# 3. scaled to 720 x 900 (spline, accurate rounding, full chroma), H.264 High, yuv420p, silent, faststart,
#    a keyframe at least every 2 s (48 frames at 24 fps)
encode() {
  ffmpeg -nostdin -v error -y -i "$WORK/master.mkv" -vf "scale=720:900:flags=spline+accurate_rnd+full_chroma_int" \
    -c:v libx264 -preset veryslow -crf "$1" -profile:v high -level:v 4.0 \
    -pix_fmt yuv420p -g 48 -keyint_min 24 -x264-params "aq-mode=3:aq-strength=0.9" \
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv \
    -movflags +faststart -an -map_metadata -1 "$FILM"
}
encode "$CRF"
while [ "$(stat -c %s "$FILM")" -gt "$CAP" ]; do
  CRF=$(python3 -I -c "print($CRF + 0.5)")
  encode "$CRF"
done
echo "crf $CRF -> $(stat -c %s "$FILM") bytes"

# 4. measure and look: edge luma, loop seam SSIM, keyframes, faststart, sound; contact sheet, shot frames, 1 fps
#    frames. Stops here when a gate fails (check.json says which). Look at sheet.jpg and per_second/
#    yourself: no face, no logo or lettering, nobody who could be taken for the creator or a client.
"${PY[@]}" check "$FILM" "$WORK/review"

# 5. delivery: the film, and its still at the master's full size (sharp on a 3x phone while the film loads). The
#    still shipped today is frame 0 of the earlier 1080 x 1350 encode: it differs from this one only by that
#    encode's noise (PSNR 43.8 dB), so it stayed.
cp "$FILM" "$OUT/chili-film.mp4"
"${PY[@]}" still "$WORK/master.mkv" "$OUT/ex-film-chili.jpg"
ls -l "$OUT/chili-film.mp4" "$OUT/ex-film-chili.jpg"
