# 0133 — Automatic light and dark on creator pages

**Status.** Accepted (2026-12-23), for D4.8 of [the programme](../PROGRAMME.md). Builds on [0005](0005-creator-theme-engine.md)
(the theme engine and its contrast guarantee), [0094](0094-creator-page-conversion.md) (`hero.top`, the browser's bar) and
[0110](0110-appointments.md) §20, which left the booking flow's dark mode to this record.

**Context.** A creator page had one look: light, dark or vivid, for everybody, at every hour. A light page is the one white
screen a visitor in dark mode meets that evening. Pages under `/u` are cached and the same for everybody, they set no cookie
and carry no theme script, so the server cannot know the visitor's setting and the page cannot ask for it without code.

**Decision.**

1. **The owner switches it on.** `theme.mode` may be `"auto"`: light for everybody, dark for a visitor whose device is set to
   dark. The switch "Im Dunkelmodus dunkel zeigen" stands in the Design screen under "Hintergrund", only beside "Hell".
   "Hell" stays pressed and the preview stays light. Another background or another look ends it. No page changes until its
   owner asks for it, no template and no example has it, and the AI does not choose it.
2. **One CSS rule, no script** (`features/creator/auto-mode.ts`). The engine draws `auto` as light. The page adds
   `@media screen and (prefers-color-scheme: dark)` with the variables of the same look in dark mode that differ, on every
   box that carries a theme (`[style*="--creator-bg:"]`). The theme's variables are written inline, so the rule's are
   `!important`. The cached page serves both, and it changes at once when the device does.
3. **Where:** the page, its project pages, the media kit, the imprint, the QR code, the paused page and the booking flow
   (`/b`), because all of them carry the same variables. `color-scheme` is `light dark`, and `theme-color` is one for each
   scheme; a portrait photo keeps the colour of its top edge on a phone (`hero.top`).
4. **Not for Pulse and Laufbahn** (`autoFits`): Pulse tones its photo and Laufbahn's head is ink, both for one mode. The
   switch is not offered there, and a stored `auto` shows the light page.
5. **Paper stays light**, the media kit's PDF included: the rule is for screens.
6. **Only colours change.** The dark twin has the faces, weights, sizes and radii of the light one, so nothing moves.

**Consequences.**

- Both palettes hold the contrast guarantee: the test runs the audit over the fifteen designs in both modes and both scripts
  (`packages/tokens/test/palette.test.ts`). A new template is in that test by itself; a head drawn for one mode goes into
  `autoFits`.
- Pictures do not change: a logo in dark letters on a transparent ground is hard to see on the dark page. The switch is the
  owner's, and "Hell" without it is what it was.
- A new root that carries a theme must write `--creator-bg` inline, as `themeStyle()` does, or it stays light.
  `e2e/auto-mode.spec.ts` compares every such box on the page with the palette of the device's scheme.
- A page without the mode prints what it printed before.
- Not looked at on a real iPhone. Safari 26 takes the colour of its bar from the page's boxes, which read the same variables.

**Verified.** `auto-mode.test.ts`, `flow-auto.test.ts`, `paper.test.ts`, `palette.test.ts`; `e2e/auto-mode.spec.ts` (fifteen
designs and a project page, light and dark, axe without a finding; the switch at 390 and 1440 px in German and Arabic); and
`e2e/creator-live-real.spec.ts` for a real page and its booking flow in both schemes.
