---
name: linkyo-media-assets
description: Find, license-check, prepare and credit pictures for Linkyo (Unsplash photos, Mixkit clips, Wikimedia Commons for real people) and design original cover art, banners and merch shots with Pillow. Use when a page, example, template or marketing section needs photos, release covers, product shots or a moving picture, or when CREDITS.md or media.ts must be updated.
---

# Linkyo media assets

Every picture is either licensed (and credited) or our own design. Nothing comes from a
competitor's page or a brand's assets.

## Find and check

- **Unsplash** (people, products, textures). Search pages are blocked here (401), so:
  1. `WebSearch` with `allowed_domains: ["unsplash.com"]` (for example "unsplash black and white
     portrait white background studio");
  2. `WebFetch` each photo page: ask for photographer, license and the `photo-…` id. Reject
     "Unsplash+";
  3. download `https://images.unsplash.com/<photo-id>?w=1400&q=90&fm=jpg&fit=max` with curl;
  4. look at a contact sheet of the candidates before choosing (`cover.contact_sheet`).
- **Rules for people photos:** adults, no visible brand logos (check caps and shoes), no
  celebrities on fictional pages, and a face in view after cropping.
- **Mixkit clips** for moving pictures: the "Stock Video Free License" only, checked on each clip
  page. Cutting rules are in `linkyo-example-page`.
- **Pexels videos** for real footage when Mixkit's free clips have nothing (Mixkit's scanning and most
  warehouse clips are "Restricted"). Pexels License: free to use and to modify, no attribution
  required; not allowed: selling unaltered copies, implying endorsement by people or brands shown,
  redistributing on other stock platforms, using it in a trademark. The site's pages answer 403 here;
  `https://www.pexels.com/download/video/<id>/` redirects to the file (swap the size part for
  `hd_1920_1080`), and the web-fetch agent reads the clip page for creator and license. Credit the
  creator in CREDITS.md anyway. Clips for the motion library show no identifiable face (crop it
  out): a library clip may stand for any creator, and nobody should be taken for someone else.
- **Real footage into a seamless loop.** Look at a contact sheet of frames first (faces, brand names on
  boxes, shirts and trucks rule a clip out), choose a 7 to 9 s stretch and a 4:5 crop that keeps every
  face out for the whole stretch (a crop may pan: `crop=864:1080:'min(1056,682+107*t)':0`), then let
  the end dissolve into the start:
  `ffmpeg -nostdin -ss <start> -t <L> -i clip.mp4 -filter_complex "[0:v]crop=<w>:<h>:<x>:<y>,scale=864:1080:flags=lanczos,eq=saturation=0.9:contrast=1.03,fps=<fps>,setsar=1,split[x][y];[x]trim=start=0.7,setpts=PTS-STARTPTS[a];[y]trim=end=0.7,setpts=PTS-STARTPTS[b];[a][b]xfade=transition=fade:duration=0.7:offset=<L-1.4>,format=yuv420p[v]" -map "[v]" -c:v libx264 -preset veryslow -crf 30 -movflags +faststart -an <key>.mp4`
  (0.9 to 1.3 MB; `-crf 32` for a moving camera). The still is the source frame at `<start> + 0.7` s with
  the same crop, saved at the crop's own size (at most 1080 × 1350), JPEG quality 82. In a shell loop,
  ffmpeg needs `-nostdin` or it eats the loop's input.
- **Real people** (concept pages): Wikimedia Commons free licenses only, credited on the page (see
  `linkyo-concept-page`).

## Prepare

```python
import sys; sys.path.insert(0, ".claude/skills/linkyo-media-assets/scripts")
from cover import cover_crop, lift_backdrop, tint, vignette, spaced, font, contact_sheet
```

- **Portraits that melt into a white page:** `lift_backdrop()` turns a grey studio backdrop white,
  then crop 4:5 around the person (about 1160 × 1450).
- **Product and merch shots:** square, 1000 px. Black and white suits Mono pages.
- **Size:** keep pictures at most about 1200 px wide, JPEG quality 85–88, progressive.

## Original covers and banners

- Design our own:
  - a licensed texture photo (water, smoke, city lights);
  - `tint()` and `vignette()`;
  - typography in the faces from `cover.FACES`: Gloock, Big Shoulders, Work Sans, DM Mono (bundled,
    OFL, licenses in `fonts/`), and Instrument Serif and Anton from the app's fontsource packages.
- Vary the composition per cover: serif title low, a big glyph, stacked condensed caps. Never
  re-create a real release or a reference's layout. Use no platform logos (Spotify, Apple…) on
  covers.
- Release covers are square, 1000 px. Wide announcement banners are 1200 × 675 (shown 16:9 by
  highlighted cards).

## Original illustrated motion graphics

For a person's work that no licensed clip shows (a forklift driver, a nurse, a cook), draw the scene
ourselves: `scripts/forklift-scene.html` (its black-and-grey variant `forklift-scene-noir.html`, and `reach-truck-scene.html`: a reach truck whose driver scans labels with a handheld scanner while a terminal under the roof confirms each booking, reaches into the rack, then drives to a loading dock and unloads a trailer, with phone-safe framing and a tracking shot; 18 s, about 1 MB) is the model — flat SVG drawn from scratch, a pure
`render(t)` function (camera keyframes, parallax layers, a floor reflection, a seamless loop whose
last frame equals the first), no text. Render every frame with
`node scripts/render-scene.cjs <frames_dir> 30 10 <scene.html>` (run from `apps/web` so Playwright
resolves), then encode as below (`-crf 26` suits flat illustration, about 0.7 MB). Frame 0 is the
hero picture. Never show a real person's face in an illustration of a real customer. Draw the scene
to every edge of the frame: header plates run edge to edge, so a dark foreground upright parked at a
side (the forklift scenes' `#fore`) shows as a black stripe; keep one only if it sweeps through the
frame, never resting at an edge (the reach-truck scene dropped its own in round 6).

A clip drawn for one page only stays out of the motion library: `scripts/massage-scene.html` (a
hot-stone massage by candlelight for Chili Massage's preview, 12 s, faces never drawn) is the
source of his page's pictures. A 16:9 band of its frame 0 (y 297–904.5 of the 1080 × 1350 frame,
screenshot at device scale 2 and saved 1920 × 1080: a card without a product shows its picture
16:9) is the feature card that opens "Massagen & Preise" (`sample:ex-chili-scene`), and three 9:16
crops are the clips under it, each played as
`sample:motion-<key>` with its first frame as `sample:ex-clip-<key>` (540 × 960, like Elijah's
`buchan-*` clips). The scene draws a crop itself when opened as `massage-scene.html#stones`,
`#candles` or `#bowl` (its `CLIPS` table: viewBox in the scene's frame coordinates, a time offset,
and for the stones a camera held at its mean pose so nothing drifts across the crop's edges):

| key | crop (x y, w × h) | offset | subject |
| --- | --- | --- | --- |
| `chili-stones` | 287 286, 451 × 801.778 | 2.05 s | the stones on the back, one gliding |
| `chili-candles` | 50 316, 410 × 728.889 | 0 s | the candles and chili plant over the head in the cradle |
| `chili-bowl` | 743 298, 268 × 476.444 | 5.5 s | the hand dipping the stones into the copper bowl |

`render-scene.cjs` sizes its viewport to the scene's frame (1080 × 1920 for a crop), so
`node scripts/render-scene.cjs <frames_dir> 30 12 scripts/massage-scene.html#stones` renders the
360 frames, and
`ffmpeg -nostdin -framerate 30 -i <frames_dir>/%04d.png -vf scale=540:960:flags=lanczos -c:v libx264 -preset veryslow -crf 26 -g 360 -pix_fmt yuv420p -movflags +faststart -an chili-stones.mp4`
encodes it (about 0.26–0.31 MB). `-g 360` keeps one keyframe per loop: x264's default (250) puts
a second one mid-loop, where the picture visibly steps. Frame each crop around its own subject,
drawn to every edge, and round any scale to 5 decimals, not 2: a 0.01 step makes a breathing body
jump several pixels in one frame.

A page can also show a 4:5 loop large, in its own flow, as an image block with a moving picture (ADR 0024):
`{ type: "image", image: { src: "sample:ex-motion-<key>", alt, w, h }, url?, motion: { src: "sample:motion-<key>" } }`,
with frame 0 as the picture (it carries the description). Every direction plays it over the picture with the
pause button (4:5 on Poster, Gallery and Stage, a square crop at the picture's focal point on Mosaic); with a `url`
the picture stays the link and the button sits beside it. On a canvas page it keeps the creator column (560 × 700 px).
Public pages keep a block's clip only as `sample:motion-<key>` with a key of `[a-z0-9-]+`, as the hero's.

## The motion library: clips every creator can choose

Original loops that fit more than one person go into Linkyo's motion library
(`apps/web/src/features/creator/motion-library.ts`): today "Barcode scannen" (real footage, Tiger Lily
on Pexels: two takes of a hand scanner on a wrapped pallet, cropped 4:5 without the face, joined with
dissolves where no scanner is in frame, 5.7 s), "Lagerarbeit" (`reach-truck-scene.html`),
"Palette packen" (`pallet-scene.html`: the worker raises a pistol-grip scanner (silver body, rubber
grip, trigger, a screen at the back) and scans each carton's label; a card beside his head types out
the EAN-13 it read and confirms it (in-store numbers, prefix 20, valid check digits; DM Mono at 24 px
so phones can read it), the pick list ticks it off; he carries it to the pallet, then two laps of
stretch film and a pallet jack that swaps the pallet; 22.2 s, starting on the wrapped pallet).
`render-scene.cjs` waits for fonts before the first frame and "Scannen von Waren" (`scan-conveyor-scene.html`). The
dashboard's profile sheet ("Bewegtes
Kopfbild") shows them as tiles: still, name, length, and a button that plays the clip in its tile.
Choosing one sets `profile.motion` to `sample:motion-<key>` and the header picture to the clip's
first frame. These are the only clips a live creator page plays: `withoutThirdParties` drops every
other address (an own MP4 link shows in the editor's preview only). To add a clip:

1. Render and encode it as above. Put `<key>.mp4` in `apps/web/public/media/motion/` and frame 0, as
   `ex-motion-<key>.jpg` (1080 × 1350), in `apps/web/src/assets/examples/`.
2. Register the still in `features/examples/media.ts` by hand (an import plus an `exampleMedia`
   entry), and add a credits row ("Linkyo original illustration").
3. Add an entry to `MOTION_LIBRARY`: key, poster, `w`/`h`, seconds, topic, `kind` (`film` or
   `illustration`: the tile says which) and `alt` in de, en and ar.
4. Add the tile name to `app.profile.motionClips.<key>` in `src/messages/{de,en,ar}.json`.
5. `motion-library.test.ts` checks the file, the still, its size and the lookups;
   `motion-stills.test.ts` that no still has a band of pure black in its outer 2 % on either side;
   `e2e/motion-picker-app.spec.ts` covers the picker.

## Original motion graphics from a photo

When no licensed clip fits (most Mixkit warehouse and logistics clips are "Restricted", personal use
only), make our own loop from a licensed photo: `scripts/scan_loop.py <photo> <out_dir>` renders a 7 s
4:5 loop (grade, a periodic camera move so the loop has no seam, a scan beam, corner marks that lock
onto measured boxes). Adapt `CROP`, `SIGNS` and the timings per photo, keep frame 0 free of
overlays (it is the still), no text in the video. Encode:
`ffmpeg -framerate 30 -i frames/%04d.png -vf scale=864:1080:flags=lanczos -c:v libx264 -preset veryslow -crf 31 -pix_fmt yuv420p -movflags +faststart -an <name>.mp4`
(about 0.8 MB), put it in `public/media/motion/` and use `motion: { src: "sample:motion-<name>" }`
with frame 0 as the hero picture (no focal point: the clip is centred).

## Add to the repo

1. Copy the files to `apps/web/src/assets/examples/ex<N>-<name>.jpg` (the next free series
   number).
2. Run `python3 .claude/skills/linkyo-media-assets/scripts/media_index.py`. It rebuilds
   `features/examples/media.ts`, where each file becomes `sample:ex<N>-<name>`. It drops the
   `portfolioMedia` table (sizes and focal points of portfolio pictures, which `h.picture` reads):
   add those rows back by hand afterwards (linkyo-portfolio, linkyo-example-page).
3. Add one row per file to the table in `apps/web/src/assets/examples/CREDITS.md`, in file-name
   order: `| file | photographer (and what we changed) | photo page | license |`. Original
   covers say "Linkyo cover design on a photo by …" and name the typefaces.
4. Use the key in a persona (`photo: "ex5-nela-voss"`) or a helper (`h.music(…, { cover: "…" })`,
   `h.product(…, "ex5-hoodie-white")`).
