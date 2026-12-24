---
name: linkyo-motion-graphics
description: Design and verify original motion graphics for Linkyo creator pages. Use for animated SVG marks, botanical illustrations, one-shot reveals, icon feedback, موشن غرافيك, تحريك الشعار or حركة الأزرار. Includes a Playwright tool for checking the animation frame by frame and with reduced motion.
---

# Motion graphics for Linkyo

Make one part of a creator's identity come alive while their page stays usable. Work from the repository root.
For an exported reel or video, use the project's `motion-effects` and `reel-export` skills. This workflow covers the live page.

## Plan the movement

1. Capture the page at rest in German and Arabic. Find the owner of the artwork, its container and the main action. Check `getAnimations()` for an existing entrance or scroll effect. Preserve its timing and the focus order.
2. Pick a focal point in the drawing. A branch grows from its stem, a seal lands at its printed angle, a navigation arrow moves along its shaft. Identify the start pose, final pose, trigger and duration before changing CSS.
3. Keep the final pose in the base styles. Define optional movement inside `@media (prefers-reduced-motion: no-preference)`. Visitors can read the name and use every link from the first frame, even without JavaScript.

## Choose a technique

| Subject | Start and finish | Tokens |
|---|---|---|
| Ink drawing | Open a circular clip from the first point of the stroke until it clears the farthest corner. Keep this to a small decorative layer. | `--duration-reveal`, `--ease-glide` |
| Seal | Start slightly smaller and rotated. Settle at the artwork's existing angle using the individual `scale` and `rotate` properties. | `--duration-slow`, `--ease-emphasized` |
| Button pictogram | Rotate a handset gently or move an arrow along its direction, then return on pointer exit or blur. Move only the inner SVG. | `--duration-standard`, `--ease-standard`, `--spacing-0_5` |

Keep a mirrored SVG's existing `transform` intact. A clip uses the drawing's local coordinates before mirroring. Check the original and mirrored poses. Trigger hover feedback only on hover-capable pointers. Keep the existing touch feedback and focus ring.

Use `linkyo-design-tokens` for timing, colours and spacing. Read `apps/web/src/app/styles/poster.css` for the Poster motion rules and `docs/DECISIONS/0036-motion-without-pause-buttons.md` for automatic movement. Keep the name entrance within 400 ms and stop automatic decoration within five seconds, including delays. Use a single pass. Avoid flashes, blur, shadows and layout changes.

For a single studio use its CSS module. The Chili Massage example in `apps/web/src/features/previews/chili.module.css` keeps the phone, map and booking links in their original markup. Preserve the still images, focus states and video controls.

## Verify the result

Run the following on a local build with the web package's Playwright dependencies installed. Set `PW_CHROMIUM_PATH` when using a system Chromium binary. Run once per locale, changing the path and output folder.

```sh
node .agents/skills/linkyo-motion-graphics/scripts/frames.mjs \
  http://localhost:3000/de/p/chilimassage /tmp/chili-de \
  'header > div:first-child' '[data-hero-links] a'
```

The first selector identifies one element and its pseudo-elements. The second selects controls whose position must stay fixed. Use selectors specific to the page. The script replays finite CSS entrances in an isolated browser tab, samples the start, middle and finish, then checks the reduced-motion state. It writes phone and desktop screenshots to the chosen folder. It never clicks a link.

- Compare the frames. Check reveal direction, clipping, the resting angle, mobile edges, contrast and the position of every control. Look for an unexpected blank first frame or a visible jump at the end.
- A clip (`.mp4`) over 250,000 B needs a smaller file for phones: `apps/web/scripts/clips-phone.sh`, skill `linkyo-media-assets`.
- Test keyboard focus, pointer exit, repeated hovers and touch. Check at 320 px as well as 390 px and desktop. Repeat in de, en and ar.
- Check normal playback separately. The frame tool measures poses and layout. Use the browser performance timeline for dropped frames.
- Run the page's Playwright tests and the web package's `src/app/motion-at-rest.test.ts`. Follow `linkyo-qa-release` for release checks.
