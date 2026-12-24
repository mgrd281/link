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
  page by its visible badge, never its metadata (see "A licensed real-footage film for one page").
  Cutting rules are in `linkyo-example-page`.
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

A clip drawn for one page only stays out of the motion library. `scripts/massage-scene.html` (a
hot-stone massage by candlelight, drawn for Chili Massage's preview, 12 s, faces never drawn) is the
worked example of drawing a page's own pictures from one scene: a 16:9 band of its frame 0 (y 297–904.5
of the 1080 × 1350 frame, screenshot at device scale 2 and saved 1920 × 1080: a card without a product
shows its picture 16:9) for a feature card, and 9:16 crops played as `sample:motion-<key>` with their
first frame as `sample:ex-clip-<key>` (540 × 960, like Elijah's `buchan-*` clips). His page no longer
shows them: a licensed real-footage film took their place (next section), and the rendered files left
the repository; the scene and this recipe stay, to render them again. The scene draws a crop itself when
opened as `massage-scene.html#stones`, `#candles` or `#bowl` (its `CLIPS` table: viewBox in the scene's
frame coordinates, a time offset, and for the stones a camera held at its mean pose so nothing drifts
across the crop's edges):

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

## Licensed real footage for one page

When a page needs the real atmosphere of its trade that no drawing gives, cut it from licensed clips for
that page only, outside the motion library: one film, or a row of short clips (below).

### A row of short clips (Chili Massage's prices, now)

Chili Massage's prices open with three short clips, a row of the page's own clips (a `shorts` block whose
items each carry a poster and a motion, ADR 0094), as Elijah Buchan's shop does. The recipe is
`scripts/clips_chili.sh <sources> <work> <motion_out>` with `scripts/clips_chili.py` (every crop path,
push-in and balance in its `CLIPS`, the sources in `SOURCES`; it imports `film_chili.py` for the shared
grade below; about 10 minutes, 3.6 GB of work files): `apps/web/public/media/motion/chili-clip-{oil,stones,calm}.mp4`.

- **Sources.** One Pexels clip each (Pexels License, read on each clip page; the pages answer 403 to curl,
  the web-fetch agent reads them), never the film's Mixkit clips. Same rules for what it may show (below).
- **Look.** Each clip is one shot: a 9:16 crop of the full-resolution source whose centre follows the
  subject, a slow push-in (3 %), the film's shared grade after a per-clip balance, and a closed ring (its
  last second dissolves into its first). Mastered at 720 × 1280, shipped at 360 × 640 (a clip is 40 % of a
  phone's row, a quarter of the canvas), 24 fps, 6 to 8 s.
- **Encode.** H.264 High, yuv420p, no sound, faststart, no metadata, one keyframe per loop, CRF from 23 up
  in steps of 0.5 only while the file is over 250 KB, the phone rendition's cap for motion clips
  (PROGRAMME.md H1 item 6). `clips_chili.py check`
  gates size, fps, keyframes, seam and sound and writes a frame sheet: look at it.
- **Deliver.** The still is the clip's own frame 0 (`clips_chili.py still`), served beside its clip as
  `public/media/motion/<key>.<hash>.jpg` (the first 8 hex digits of its SHA-256, which `clips_chili.sh` prints:
  a new still is a new address, so `next.config.ts` serves it as immutable for a year; rename its CREDITS.md
  row with it) and registered by size alone in `features/examples/clip-stills.ts`
  (`sample:ex-clip-<key>`), not as a bundled picture: a static import's blurred preview (about 100 B gzip
  each) lands in the dashboard's first load, which `scripts/check-route-budgets.mjs` ratchets. In
  CREDITS.md one row per clip (creator, clip id and title, the crop, the clip page, the licence).
- **Placement.** `{ id: "clips", type: "shorts", items: […] }`, each item `{ title, url, poster, motion }` with
  `poster: { src: "sample:ex-clip-<key>", alt, tone, w: 360, h: 640 }` and `motion: { src: "sample:motion-<key>" }`.
  `tone` is the still's measured tone. Each clip's pause button stands in its bottom end corner, beside its link, and
  draws a two-tone focus ring (white outside, ink inside), which keeps 3 : 1 against whatever the clip shows under it,
  a candle's flame or a dark stone (WCAG 1.4.11, technique C40); it is named for its place ("Video 2 anhalten") and
  described by its still's alt. On a canvas page three clips in a section without products share the canvas in thirds,
  each no wider than the window's height allows, so a clip and its link fit a short laptop screen together.
  Each title is the clip's link and is named by where it leads (WCAG 2.4.4), not by what the clip shows. A
  stock clip never stands for one of the creator's products or treatments: its link takes the page's own
  booking words ("Online buchen", as the compact bar says), because strangers' footage under
  "Hot-Stone-Massage buchen" says what that treatment involves and who gives it (§ 5 Abs. 1 S. 2 Nr. 1 and 3
  UWG), which a "Symbolvideo" label does not undo; only a creator's own footage of their own product leads to
  that product (Elijah's). Ask at the handover whether the creator approves the clips (whose hands they show,
  tools such as a massage candle he may not use). The alt, opening "Video:", says what the still shows: the
  clip's frame 0, all that a visitor with reduced motion or data saver gets, so nothing that enters later.
- **Label it as stock footage, visibly**, in a small text block right under the row: "Symbolvideos" (en
  "Stock footage", ar "فيديوهات تعبيرية"), then only what is shown (below).

### One film (Chili Massage's film, retired)

The worked example of a single film is `scripts/film_chili.sh <sources> <work> <out>` with
`scripts/film_chili.py` (every shot, crop, push-in and grade value in its `SHOTS`, `ORDER` and `LOOK`;
about 10 minutes, 4 GB of work files). It made the candlelit film that opened Chili Massage's prices
(`chili-film.mp4` and its still `ex-film-chili.jpg`); the film was retired from the page, and both files
from the repository, on 22 Dec 2026, when the row of three clips above took its place. The recipe stays
as the worked recipe for a film, and its `LOOK` is the grade `clips_chili.py` shares.

- **Licence: read the badge, not the metadata.** Mixkit's clip pages carry a JSON-LD `license` of
  `…/license/#videoFree` even on restricted clips. Only the visible badge says which it is:
  `data-license="videoFree"` (Mixkit Stock Video Free License) is usable, `"videoRestricted"` is not.
  Space the page requests (20–30 s apart, longer after a refusal): Mixkit's Cloudflare answers 429, or a
  "Just a moment" page, to quick runs. A clip's file is `https://assets.mixkit.co/videos/<id>/<id>-<height>.mp4`
  (2160 or 1080; the script lists each clip page and file and fetches them with `FETCH=1`). Re-read every
  badge on the day the film ships.
- **What it may show.** No identifiable face for the whole shot (crop to hands, a back, the head only from
  behind), nobody who could be taken for the creator or a client, no logo, no lettering, nothing
  clinical (white coats, gloves, strip light, devices). Check every shot on a sheet of its frames
  (`film_chili.py faces`), not only its middle.
- **Look.** 4:5, mastered at 1080 × 1350 and shipped at 720 × 900 (the page shows it at most 560 CSS px
  wide, the creator column; 453 px in the canvas's five columns), 24 fps, about 15 s from four to six
  shots, each a 4:5 crop of the full-resolution source with a slow push-in (3 %); a per-shot balance
  under one shared grade in the page's light (warm, dark, cream-amber highlights, a soft vignette and
  halation); 1 s eased cross-dissolves in a closed ring, so the last shot dissolves into the first and the
  loop has no seam; a soft luma grain that also dithers the 8-bit output.
- **Encode.** Scaled to 720 × 900 (`scale=720:900:flags=spline+accurate_rnd+full_chroma_int`), H.264 High,
  yuv420p, no sound (`-an`), `-movflags +faststart`, no metadata, `-g 48` (a keyframe at least every 2 s), CRF
  from 25 up in steps of 0.5 only while the file is over 1.2 MB (Chili's: CRF 25, 1.19 MB).
- **Checks** (`film_chili.py check`, which stops on a failed gate and writes `check.json`): edge luma above
  8 on both 2 % side bands in every frame (the page shows the film to its edges), a loop seam (last
  frame to first) no harsher than the film's own harshest frame-to-frame step (SSIM), faststart, 720 × 900
  and at most 1.2 MB, no keyframe gap over 2 s, no audio track. Then watch it and look at the 1 fps frames
  yourself.
- **Deliver.** `<key>.mp4` into `apps/web/public/media/motion/`, the master's frame 0 at full size
  (`film_chili.py still`, 1080 × 1350, JPEG quality 85: sharp on a 3× phone while the film loads) as
  `ex-film-<page>.jpg` into `apps/web/src/assets/examples/`, registered in `features/examples/media.ts`.
  In CREDITS.md one row per source clip, each under the still's file name (the clip id, what was cropped,
  the clip page, the licence), and name the film in the header paragraph on Mixkit clips.
- **Placement.** An image block with a moving picture (above), with no `url`:
  `{ id: "film", type: "image", image: { src: "sample:ex-film-<page>", alt, tone: "dark", w: 1080, h: 1350 }, motion: { src: "sample:motion-<key>" } }`.
  The alt describes the whole film. A linked picture would be named by that description, not by where it
  leads (WCAG 2.4.4): the page's action stands elsewhere (its hero, its bar, its rows).
- **Label it as stock footage, visibly.** An image block has no caption: a text block right under it
  is one (12 px under the film on a phone and on the canvas). It opens "Symbolvideo" (en "Stock footage",
  ar "فيديو تعبيري"), then a few words naming only what is shown (candlelight, warm oil, hands, towels):
  no role, no place ("bei Vitalii", "im Studio"), no "your massage", no health claim. Nobody may take
  strangers' hands for the creator's or the footage for the creator's own rooms.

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
   `ex-motion-<key>.jpg` (1080 × 1350), in `apps/web/src/assets/examples/`. Over 250,000 B: make its phone file (below).
2. Register the still in `features/examples/media.ts` by hand (an import plus an `exampleMedia`
   entry), and add a credits row ("Linkyo original illustration").
3. Add an entry to `MOTION_LIBRARY`: key, poster, `w`/`h`, seconds, topic, `kind` (`film` or
   `illustration`: the tile says which) and `alt` in de, en and ar.
4. Add the tile name to `app.profile.motionClips.<key>` in `src/messages/{de,en,ar}.json`.
5. `motion-library.test.ts` checks the file, the still, its size and the lookups;
   `motion-stills.test.ts` that no still has a band of pure black in its outer 2 % on either side;
   `e2e/motion-picker-app.spec.ts` covers the picker.

## The file for phones (ADR 0137)

Every clip over 250,000 B in `public/media/motion/` has a smaller one beside it, `<key>-phone.mp4`, at most 250,000 B. Phones
play it: windows below `md`, and low ones, a phone held sideways.

1. `apps/web/scripts/clips-phone.sh` (ffmpeg with x264) makes it: at most 540 px wide, as sharp as fits. It makes every phone
   file again, so commit only the new one. Chili's clips are left out; their own recipe keeps them small.
2. Add the key to `PHONE_CLIPS` in `features/directions/shared/motion-source.ts`.
3. The clip's row in CREDITS.md covers it. `motion-source.test.ts` fails on a large clip without one, a small file over the
   limit and a key without its file.
4. Look at it at 390 px and on a phone held sideways: a drawn clip gets soft before a filmed one does.

## Original motion graphics from a photo

When no licensed clip fits (most Mixkit warehouse and logistics clips are "Restricted", personal use
only), make our own loop from a licensed photo: `scripts/scan_loop.py <photo> <out_dir>` renders a 7 s
4:5 loop (grade, a periodic camera move so the loop has no seam, a scan beam, corner marks that lock
onto measured boxes). Adapt `CROP`, `SIGNS` and the timings per photo, keep frame 0 free of
overlays (it is the still), no text in the video. Encode:
`ffmpeg -framerate 30 -i frames/%04d.png -vf scale=864:1080:flags=lanczos -c:v libx264 -preset veryslow -crf 31 -pix_fmt yuv420p -movflags +faststart -an <name>.mp4`
(about 0.8 MB), put it in `public/media/motion/`, make its phone file (above) and use `motion: { src: "sample:motion-<name>" }`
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
