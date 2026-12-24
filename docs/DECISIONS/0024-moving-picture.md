# 0024 — Moving picture: a short silent loop in place of the hero photo

**Context.** The founder sent a screen recording of a creator page whose hero portrait moves (a
person smiling into the camera, looping, no sound). The portrait melts into the page and softens on
scroll. He asked for the same feature: "a moving picture with a background".

**Decision.**

- **Data.** Profiles take an optional `motion: { src }`: a short clip (3–10 s, MP4, no sound).
  - The hero photo stays as the clip's poster and as the still version, so pages are never empty while
    the clip loads.
  - The editor has a "Moving picture" link field. Uploads come with the storage of Phase 1.
- **Player** (`HeroMotion`, a small client component):
  - a `<video>` that is muted, loops and plays inline, laid over the photo;
  - it fades in on its first frame and plays only while on screen (IntersectionObserver);
  - it does not start on its own for `prefers-reduced-motion` or the browser's data saver;
  - when the browser refuses to start it (iPhone in Low Power Mode), it starts on the visitor's first
    tap anywhere on the page;
  - a small play/pause button sits on the picture (WCAG 2.2.2: moving content can be stopped). It
    also lets visitors with reduced motion start the clip themselves;
  - it is hidden from assistive technology, since the photo carries the description;
  - a moving picture always shows in its own colors: the duotone template falls back to the portrait
    treatment when there is a clip, because a toned face on video reads as a filter.
- **Background.** On every screen the hero softens and fades on scroll as before (the scroll-driven
  CSS animation), so the moving picture turns into a soft background as the visitor reads on. On wide
  screens the ambient backdrop stays the still photo, which saves battery.
- **Privacy.** The clips are self-hosted (`/media/motion`). They make no third-party request and need
  no consent.
- **Examples.** Four example pages have a moving picture:
  - Timo Lacht (comedian);
  - Clara Wendt (writer);
  - Lina (beauty);
  - Mara Vale (singer).

  Each shows a face that looks into the camera, like the founder's reference. The cooking page keeps
  its photo, because no free clip shows a face there.

  The clips are Mixkit stock clips under the Mixkit Stock Video Free License, checked on each clip
  page. Clips under the restricted license were excluded. Each clip comes from its 1080p source, is
  cut with ffmpeg to 4:5 around the face and scaled to 720 × 900, loops seamlessly in 5–7 s (the end
  crossfades into the start), has no audio, and is H.264 with faststart, 0.4–0.8 MB.
  Credits are in `assets/examples/CREDITS.md`.

  Phones play a smaller file of the same clip (`<key>-phone.mp4`, at most 250,000 B) wherever the clip itself is larger, and no
  clip starts before the page has loaded (since 2026-12-24, [0137](0137-what-a-page-loads-first.md)).

**Amendment: a moving picture in an image block.** A page can show a short loop large, in its own
flow, and not only as its hero.

- **Data.** An image block takes the profile's optional `motion: { src }` (`packages/blocks`, as a
  short's own clip does, ADR 0094). The block's picture is the clip's first frame: the still before it
  plays and in its place, and the one that carries the description.
- **Where it plays.** Every direction that draws an image block lays the clip over the picture with the
  hero's player and button (`BlockMotion`): muted, looped, only while in view, never on its own for
  reduced motion or data saver, hidden from assistive technology, cropped at the picture's focal point.
  The button keeps the hero's 32 px disc with a 44 px hit area on touch, at the inline end (it mirrors in
  Arabic), and takes the own clips' two-tone focus ring (`focus-ring-duo`, ADR 0094): a ring of one colour
  fell under 3 : 1 where the picture turned that colour (a light ring on a pale sky, the accent on a dark
  picture), and of a white outline on an ink border one tone always stands out (WCAG 1.4.11). With an
  address the picture stays one link: the still and the clip inside it (the clip lets every tap through),
  the button after it as a control of its own, so there is no button inside a link.
  On a canvas page (ADR 0093) the block keeps the creator column (a 4:5 clip stands 560 × 700 px), unless
  items of the column follow it: then it leads its section as a feature (`deskRuns`, ADR 0093).
- **Privacy.** Public pages keep a block's clip, an image block's or a short's, only when it is one of
  ours (`sample:motion-<key>`, a key of lowercase letters, digits and dashes); any other clip is left
  out and the picture still shows, as with the hero clip. `resolveMotion` makes no address for any other
  key, so nothing outside `/media/motion` is ever asked for; the editor's preview still plays an owner's
  own https link.
- **Editor.** There is no field for a block's clip (Linkyo places them). A new link or new words keep it;
  a new picture, or none, drops it, since its first frame would no longer match the still. A short's own
  clip follows the same rule, and the form says so under the picture.
- **Tested in a browser.** Since Chili Massage's film gave way to his row of clips (22 December 2026), no
  page in the repository gives an image block a clip. The Poster sample keeps one in front of a browser:
  `/<locale>/directions/poster?page=picture-clip` (`features/directions/poster/sample-picture-clip.ts`, the
  gallery's Mixkit clip after the tour), and `e2e/picture-clip-app.spec.ts` checks on a phone in German and
  Arabic that it loads nothing below the first view, plays muted from our own server once in view, pauses
  and plays from its button, keeps its still for reduced motion, and that its button's ring keeps 3 : 1
  against the clip all round.

**Status.** Applied.
