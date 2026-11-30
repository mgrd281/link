# 0093 — Split desktop layout for link-in-bio pages (pilot: Elijah Buchan)

**Status.** Accepted (2026-11-30). A pilot on one page; the rollout to templates is a later decision.
Builds on [0071](0071-wide-canvas.md) (the wide canvas and its `@work` width), [0077](0077-creator-page-polish.md)
and [0049](0049-phone-first-screen.md) (phone first).

**Context.** The founder asked for creator pages on a computer to keep the same design but divide the screen
"100 % for a PC". Link-in-bio templates keep the phone column (560 px) in the middle of any screen, with the
portrait blurred behind it. At 1440 × 900 the first screen of Elijah Buchan's page was only his face: no shop
button, no product. His page sells clothing and is read by brands and agencies, often on a laptop.

**Decision.** Three independent designs (conversion, editorial, design system) were scored by a judge; the
design-system one is the base, with the bestseller window, the photo that gives up height first and the hover
zoom grafted from the others.

1. **Opt-in.** A layout key `desktop: "column" | "split"` (`DesktopStyle`, `packages/tokens/src/creator/theme.ts`),
   resolved like `projects`: the page's choice, else the template's, else `"column"`. No template sets it.
   It is set on Elijah's registry entry only (`features/previews/registry.ts`), not in `ELIJAH_THEME`, so
   "Use this template" does not carry the pilot. `parseTheme` keeps it, so a handed-over page keeps it.
   `splitDesktop()` (`features/directions/poster/desk.ts`) draws it only on the column canvas with a portrait,
   mono or duotone hero and no signposts; elsewhere the key reads as the column.
2. **Breakpoint.** From `@work` (container ≥ layout.work, 1120 px). Below it, nothing changes, so phones,
   tablets and 200 % zoom keep the column (WCAG 1.4.10).
3. **Grid.** The page column becomes the wide canvas box (1120 + gutters). `<main>` is two tracks: the
   profile, a new token `layout.profile` = 400 px, a gap of spacing 20, and the content, which is
   layout.prose (640) wide at 1160 and up. `profile + spacing 20 + prose = work` is asserted by a test.
4. **The profile column** (`poster-profile`, globals.css) is sticky, never taller than the screen. The hero's
   `<header>` gives up its box there (`@work:contents`), so its photo and its lines are the column's own flex
   items: the photo shrinks first (from 4:5 down to 2 × spacing 24, its focus moved down so the face stays
   above the name), then the column scrolls on its own; nothing is ever drawn over the links. It holds the
   hero, the page's opening links when they are one to three plain links (`profileLinks`: Shop and the
   Members Club) and a quiet "Share page" (the compact bar, which it replaces, is hidden from `@work`). A
   page with players keeps the privacy bar's band free from the first paint (`data-notice`): the bar is drawn
   in the browser only, so nothing moves when it comes or goes. Very short screens (`short:`) scroll it with
   the page. The ambient blur is hidden from `@work`; the preview label is rendered in the column, so it stays on the
   pinned photo. The footer is centred under the content column.
5. **The content column.** Bestsellers stay the phone's 2 × 2, now 314 px tiles; the highlighted card is the
   column's width. A mouse cannot swipe, so a gallery that fits a grid becomes one (five or nine pictures: a
   bento, the first across two columns and two rows), videos with a highlighted first one become that lead
   across the column over a row of three, and shorts keep their shelf (four and a peek) with back and forward
   buttons (they appear only when the row can scroll; a card reached by Tab comes whole into view; the shorts
   are buttons, so their row is no tab stop of its own). The lead video is a full player card, the row's tiles
   compact with a tighter question before loading. A grid that does not scroll is no scroll region
   (`ScrollRegion`). Product and card pictures lean in
   (1.03) under the pointer, never with reduced motion. About, timeline, brands and links are as on phones.
6. **Reading order** stays the DOM order: label, socials, Shop, Club, Share, then the sections. The hero moves
   inside `<main>` on split pages, so a landmark jump never skips Shop. Arabic mirrors (logical properties
   only). `sizes` gain a leading `(min-width: 1120px)` clause, so narrower screens pick the same files.
7. **Every other page stays byte-identical.** Every new class, wrapper, attribute and island prop is gated on
   the split. `markup-golden.test.ts` holds the rendered markup of 310 pages (every template on two samples,
   every example and prepared page in each language, Elijah's without the key) to SHA-256 fingerprints
   written before the change.

**Consequences.**

- From 1280 × 720 the first screen shows who he is, Shop and the Members Club beside the bestsellers (all four
  whole from 1440 × 900); Shop stays in view while the sections scroll. In browser windows of 600–790 px the
  column scrolls instead of covering anything (`e2e/split-desktop.spec.ts`, axe clean in de, en and ar).
- An independent review (code, visual, accessibility) found the overlap on short windows, clipped focus rings,
  the label leaving the pinned photo and a few smaller points; all are fixed and tested.
- A split page needs a photo and sections left for the content column; otherwise it keeps the column.
- Rollout (later): set `desktop: "split"` in a template's tokens, after giving its hero a profile-column variant
  (cinema, logo, halo, frame, arch, monogram, the contact row) and checking rows, events, releases and
  newsletters at 640 px. Each template that turns it on re-baselines its desktop pictures on purpose; phones
  stay equal. An owner's toggle in Design needs its messages in de, en and ar.
