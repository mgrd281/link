# 0093 — Canvas desktop layout for link-in-bio pages (pilot: Elijah Buchan)

**Status.** Accepted (2026-11-30). A pilot on one page; the rollout to templates is a later decision.
Builds on [0071](0071-wide-canvas.md) (the wide canvas and its `@work` width), [0077](0077-creator-page-polish.md)
and [0049](0049-phone-first-screen.md) (phone first).

**Note (2026-11-30).** His page now has five sections ([0094](0094-creator-page-conversion.md), "His page's
content"): Shop (the rain card, then four products, then a line of text), Lookbook, Videos (five shorts, then the
video feature), About (with the collaborations) and Contact & more; no milestones. The canvas draws them as
below, numbered 01 to 05; the shorts row has five cards in its six places.

**Note (2026-12-01).** The privacy bar no longer opens with the page ([0094](0094-creator-page-conversion.md),
"Privacy notice and players"), so nothing lies over the first view at any of the widths checked; point 6's
scroll padding still applies while the bar is up near the videos. The lead video's chip below layout.work reads
"YouTube · 8:05"; from layout.work the sentence names YouTube and the chip keeps the duration.

**Note (2026-12-01).** The handover keeps the pilot: a unit test follows `desktop: "canvas"` and his colours from
the invite through the first site and the `sites` row to `parseTheme` ([0094](0094-creator-page-conversion.md),
"Trust and the footer"). His footer now leads to real pages and his card has the alt "{name}, {tagline}".

**Note (2026-12-01).** The hero follows the first-view rule of [0094](0094-creator-page-conversion.md) ("The first
view"): the opening links now stand inside the words, after the sentence, so the hero's grid has three rows (room,
words, room) and the words column reads name, role, sentence, Shop, the Club and its code, Share after a hairline,
the profiles and the numbers (point 6's reading order changes with it). The ambient glow is gone at every width, not
only from `@work`. Below layout.work the photo is capped at `100svh − 2 × spacing-32` (644 px at 1119 × 900), its
corners in the template's card radius, Share in its top end corner.

**Note (2026-12-01).** Point 6's scroll padding now holds at every width and on every creator page, at the top for the
compact bar too, and the compact bar runs across the window with its row in the canvas from layout.work
([0094](0094-creator-page-conversion.md), "The compact bar"); it offers Shop on his page.

**Note (2026-12-01).** Point 5 changes for two media ([0094](0094-creator-page-conversion.md), "The rain card and
the rows to swipe"): a highlighted card that sells a product on the page (his rain card) puts its square picture in
six columns with their gaps, on the products' own lines, its words in the other six; a card that sells nothing keeps
seven. The shorts row keeps 12 px between its cards like every row to swipe, so each of six is
`(100% − 5 × spacing-3) / 6` wide. Below `@work` the rows follow the phone's one rule (shorts two fifths, the
gallery's pictures four fifths, 12 px apart).

**Note (2026-12-01).** Point 5's brands now stand as four cells on the products' lines when they are names (his
collaborations, each with its role), and a section that runs across the canvas may end its title's row in its one
action (his Shop's "All products", his Videos' "YouTube channel"); below layout.work the action is a full-width
button under the section ([0094](0094-creator-page-conversion.md), "The collaborations and a section's action").

**Context.** The founder asked for creator pages on a computer to keep their design but to be divided for a
PC, "the same division as the portfolio". Link-in-bio templates keep the phone column (560 px) in the middle
of any screen, with the portrait blurred behind it: at 1440 × 900 the first screen of Elijah Buchan's page was
only his face, with no shop button and no product. The portfolio templates already divide a computer screen
differently from a phone. Their words stand beside a large picture, and each section runs across the wide
canvas (layout.work) under a numbered hairline. A first pilot pinned the profile in a 400 px column beside the
sections ("split"). It was replaced by this one before it was merged, because the founder wanted the
portfolio's division.

**Decision.**

1. **Opt-in.** A layout key `desktop: "column" | "canvas"` (`DesktopStyle`, `packages/tokens/src/creator/theme.ts`),
   resolved like `projects`: the page's choice, else the template's, else `"column"`. No template sets it.
   It is set on Elijah's registry entry only (`features/previews/registry.ts`), not in `ELIJAH_THEME`, so
   "Use this template" does not carry the pilot. `parseTheme` and the import keep it, so a handed-over page
   keeps it; Design's template pick and "Reset all" carry it. `canvasDesktop()` (`features/directions/poster/desk.ts`)
   draws it only on the column canvas with a portrait, mono or duotone hero, a photo and no signposts;
   elsewhere the key reads as the column.
2. **Breakpoint.** From `@work` (container ≥ layout.work, 1120 px). Below it nothing changes, so phones,
   tablets and 200 % zoom keep the column (WCAG 1.4.10).
3. **The hero** (`data-desk-hero`, inside `<main>`) is a grid of twelve columns and four rows (room, words,
   links, room). The `<header>` is a subgrid of it and keeps its box, so the compact bar and the hero's fade
   still follow its view timeline. The photo stands whole in the last six columns at 4:5. It is never taller
   than the screen less 160 px (it crops around its focal point), and never shorter than 4 × spacing 24. The
   words (name fitted to five columns, role, numbers, sentence, socials) stand in the first five columns, at
   the reading start. Under them are the page's opening links when they are one to three plain links
   (`profileLinks`: Shop and the Members Club). The two rows of room put words and links level with the
   photo's middle. The ambient blur is hidden from `@work`.
4. **Sections** run across the canvas (`PosterSection` on the wide canvas, `ruled`). A titled section
   opens under a hairline, with its number (01, 02 …) shown from `@work` only. A section holding media
   (`deskSpan`: runs of videos or products, shorts, the highlighted card, galleries, brands, quotes,
   contact, an about with a portrait or facts, or a feature, below) takes all twelve columns, and words or
   links inside it keep the creator column. So do projects: their grid is drawn for the column the template sets, so a run of
   them stays one at the reading start. Any other section has its title in the first four columns and its
   content beside it, in the reading column: the milestones and the "More" links. A page that holds only
   its opening links has no body under the hero.
5. **Media on the canvas.** A mouse cannot swipe, so rows become grids:
   - products stand four to a row (three or six in threes, two side by side);
   - the highlighted card puts its picture in seven columns, with its words beside it;
   - a gallery that fits a grid becomes one (five or nine pictures make a bento, the first across two columns
     and two rows);
   - a highlighted first video is a feature, its player in eight columns with its title beside it and the
     others in an even row under it. Below `@work` it is the shelf's small card like the others; the full
     player card (large play button, the sentence at its foot, the whole question) comes only from `@work`
     classes (`lead` on `ClickToLoad`);
   - six shorts stand whole in one row (a longer row shows six and a half, with back and forward buttons).
     Up to six the row is a scroll region only while it scrolls, so from `@work` no screen reader hears of
     a scrollable row;
   - brand tiles stand four or six to a row;
   - a moving picture (an image block with a clip, ADR 0024) with words or links after it is a feature
     (`deskRuns`): the film and the text right after it (its line) in the first five columns, the column's items
     that follow (up to the next media) beside them in the other seven, both from the top, so a price list
     stands beside its film (as Chili Massage's Massagen & Preise did until 22 Dec 2026, when a row of three
     short clips took the film's place). A film with nothing after it keeps the column.

   A grid that does not scroll is no scroll region (`ScrollRegion`). Product and card pictures lean in (1.03)
   under the pointer, never with reduced motion. `sizes` gain a leading `(min-width: 1120px)` clause
   (`deskSizes`, `deskRow`), so narrower screens pick the same files.
6. **Reading order** stays the DOM order: label, socials, Shop, Club, then the sections. The hero is inside
   `<main>` on canvas pages, so a landmark jump never skips Shop. Arabic mirrors (logical properties and the
   grid only). While the privacy bar is up, a control reached by Tab stops above it (`scroll-padding`,
   globals.css).
7. **Every other page stays byte-identical.** Every new class, wrapper, attribute and island prop is gated on
   the canvas (`desk` in the renderer and on the cards). `markup-golden.test.ts` holds the rendered markup of
   310 pages (every template on two samples, every example and prepared page in each language, Elijah's
   without the key) to SHA-256 fingerprints written before the change. Elijah's own page below layout.work
   is pixel-identical to the column in de, en and ar, at 390, 768, 1024 and 1119 px. The proof compares the
   canvas render with the column render of the same page (and of variants: only links, projects, seven
   shorts, a lone video, one picture, other templates), never with an earlier canvas build.

**Consequences.**

- From 1280 × 720 the first screen shows who he is, his numbers, Shop and the Members Club beside his photo.
  The sections read like a portfolio's: four bestsellers in a row, the rain card, the lookbook bento, the video
  feature, six shorts, the story with its portrait and facts, milestones beside their title, the brands, and
  the links. `e2e/canvas-desktop.spec.ts` checks this at 1280 × 720 to 1920 × 1080 and in a 1366 × 657 window,
  mirrored in Arabic, with axe clean in de, en and ar.
- A canvas page needs a photo; without one it keeps the column.
- Rollout (later): set `desktop: "canvas"` in a template's tokens, after giving its hero a canvas variant
  (cinema, logo, halo, frame, arch, monogram) and checking rows, events, releases and newsletters across the
  canvas. Each template that turns it on re-baselines its desktop pictures on purpose; phones stay equal. An
  owner's toggle in Design needs its messages in de, en and ar.

**Note (2026-12-01, [0095](0095-media-kit.md)).** A creator's media kit (`/<username>/media-kit`) always uses the wide
canvas from layout.work, whatever the page's own `layout.desktop` says, as its project pages do: the kit is a
document for brands, with its own grid (the cover's words in seven columns and a portrait in four, reach, work and
services across the canvas). The page itself keeps its desktop layout; nothing here changes for it.
