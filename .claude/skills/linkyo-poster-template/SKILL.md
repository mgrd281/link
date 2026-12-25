---
name: linkyo-poster-template
description: Add or change a Poster template (a named look like Nocturne, Daylight, Marquee, Pulse, Atelier, Mono) or a template layout option (headings, hero treatment, social icons) in Linkyo. Use when asked for a new template, a "template like this" from a screenshot or recording, or a new hero or icon style for creator pages.
---

# Linkyo Poster templates

A template is a starting look: colors, pairing, buttons and layout options. The creator's own
choices still win. See ADR 0012 (templates), ADR 0025 (Mono, a full worked example) and ADR 0054
(Studio, Aura, Folio, Signal and Bloom: new hero treatments, backdrops, section titles, a gallery grid
and motion as layout options).

## From a reference (screenshot or recording)

- Extract frames with `ffmpeg -i rec.mp4 -vf fps=2,scale=360:-1 f_%03d.jpg`, then tile them with
  `ffmpeg -i f_%03d.jpg -filter_complex tile=5x2 sheet.jpg` and look.
- Name what makes the look (photo treatment, name face, card color, title case, icons), then map
  each piece to existing tokens and blocks first. Most pages need no new block.
- Build an original composition: no copied text, pictures, names or logos from the reference.

## Files to touch

| What | Where |
|---|---|
| Template entry | `packages/tokens/tokens.json` → `creator.template.<id>` (`label`, `description`, `accent`, `neutral`, `tint`, `mode`, `pairing`, `buttonStyle`, `buttonShape`, `headings`, `hero`, `socials`, `backdrop`, `gallery`, `motion`, `projects`, `canvas`; `use` (`portfolio`, `link-in-bio`), `suggestFor` and `leadFor` (page kinds, read by the welcome flow's look step and the picker's filter)) |
| Layout option types | `packages/tokens/src/creator/theme.ts` (`HeadingStyle`, `HeroStyle`, `SocialStyle`, `BackdropStyle`, `GalleryStyle`, `MotionStyle`, `TemplateProjectsStyle`, `CanvasStyle`, `CreatorLayout`, `DEFAULT_LAYOUT`; a value without a renderer yet is mapped in `LAYOUT_FALLBACK`) + `test/palette.test.ts` (AA, no orange hue 40°–75°, at least three layout keys apart from every template) |
| Hero treatment and socials | `apps/web/src/features/directions/poster/hero.tsx` (treatments, `Socials plain`), backdrops, section titles and the gallery grid in `renderer.tsx`, projects in `projects.tsx`, motion utilities (`poster-*`) in `src/app/styles/poster.css`, the container variants (`@work`, `@wall`) from the tokens (readable at rest, phase D1: a section's reveal only moves, never fades; the hero's words rise within 400 ms and its actions never do; ambient motion ends within 5 s: one pass, the caret 4 blinks; only the hero's picture fades as it leaves, never its words (`hero-fade.test.ts`); no `infinite` and no `animate-pulse`, checked by `src/app/motion-at-rest.test.ts`) |
| Picker previews | real first-screen captures: `node scripts/capture-example-shots.mjs template:<id>`, `template:<id>:en` and `template:<id>:ar` → `src/assets/templates/<id>.webp`, `<id>.en.webp`, `<id>.ar.webp`, registered in `poster/template-previews.ts` (`template-previews.test.ts` fails without one); `examples/gallery-card.tsx` (`hero` type, card face) |
| Texts | `templates.<id>.label` and `.description` in de/en/ar. Counts are placeholders fed by `SITE_COUNTS` (`TEMPLATE_IDS.length`), so no sentence names a number |
| AI catalogue | a line per template in `features/ai/server/prompts.ts` and the template in `TEMPLATE_IDS` (`packages/blocks/src/ai-plan.ts`), with the next plan and prompt versions (see linkyo-ai-builder) |
| Portfolio templates | the batch checklist, layout values, example people and acceptance captures are in **linkyo-portfolio** |
| Example page | a `LOOKS` entry with `template: "<id>"` plus a page in `catalog-*.ts` (see `linkyo-example-page`) |
| Desktop QR fit | a row in `TEMPLATE_FITS` (`apps/web/src/features/creator/desktop-qr.test.ts`, which fails for a template without one): `column` (the box beside the column from lg), `work` (wide canvas: at the page's end below 2xl, beside it from 2xl) or `full` (at the end at every width); a new rule goes into `desktopQrFit` (`features/creator/desktop-qr.ts`, ADR 0101) |
| Decision | `docs/DECISIONS/00NN-*.md` + a row in its README, and a row in ADR 0012's table |

## Canvas desktop (ADR 0093)

- `desktop: "canvas"` (theme key, `DesktopStyle`) gives a link-in-bio page the portfolio's division of the
  wide canvas from `@work`: the words and opening links beside a large photo, then every section across the
  canvas under a numbered hairline, its media in grids. Set it on a page's theme (the pilot: Elijah Buchan's
  registry entry) or, after the rollout checks in ADR 0093, in a template's tokens. `canvasDesktop()` in
  `poster/desk.ts` draws it only on the column canvas with a portrait, mono or duotone hero and no signposts.
- Every class it adds is gated on the canvas (`desk` in the renderer and on the cards); run
  `markup-golden.test.ts`: every other page's markup must stay as it was. Never run Prettier on a renderer
  file you only meant to edit: its Tailwind plugin reorders class strings and changes every page's markup.
- Below `@work` a canvas page must draw the column's pixels. A JS prop (an island's `compact`, a `tight`)
  applies at every width, so a desktop-only look goes through `@work` classes (`ClickToLoad`'s `lead`).
  Prove it against the column render of the same page, not against an earlier canvas build.

## Creator text and the footer (ADR 0094)

- A creator's own words (tagline, bio, subtitles, descriptions, captions, roles, facts) go through `ltrIslands`
  (`shared/ltr-islands.tsx`), which isolates @handles and e-mail addresses in `<bdi dir="ltr">`; never put
  invisible direction marks into data for them.
- The footer's links are real destinations (`shared/footer-links.ts`): a route passes `creatorFooterLinks` (or
  `previewFooterLinks` under `/p`); without links the footer leads to the same pages on its own origin. Never an
  in-page `#…` that names nothing.
- A creator's own second line on a link button takes two lines (`line-clamp-2`); only the address Linkyo writes is
  `truncate`. A short with `motion` (the creator's own clip, ADR 0094) is drawn by `ShortsRail` as a silent loop over its
  first frame with `ClipMotion` (`shared/motion.tsx`), never `HeroMotion` and never a player: its play/pause button in the
  clip's bottom end corner, beside the clip's link, with `focus-visible:focus-ring-duo` (white and ink, so one tone
  stands 3 : 1 on whatever the clip shows) and a 46 px reach on coarse pointers; named by its place in the row on the
  server (`creator.clipPlay`/`clipPause` with `position`, passed as `names`; the island reads no words, and the creator
  and site words leave these out) and described by its still (`describedBy` = the `MediaImage` `id`, whose alt says
  what the clip shows). Its words are a link to `url`, shown whole (never clamped). From layout.prose the track keeps
  4 px for focus rings above the cards, before the first and after the last (the last card's margin), and its end on
  the column's edge, so the card the row cuts never runs past the column; only the canvas from layout.work keeps 4 px
  at both ends. An image block's moving picture (`BlockMotion`) takes the same duo ring and no `tone`. A link's `code`
  is drawn by `LinkCode` (`poster/link-code.tsx`) under the button, in its middle, outside the `<a>`:
  never put a control inside a link. It is the spot's place (`bg-creator-spot` + `text-creator-spot-fg` +
  `border-creator-line-strong`).

## The first view (ADR 0094)

- The portrait, mono and duotone heroes open with the page's actions (`opensWithActions` in `poster/desk.ts`, the
  renderer's `opening`): with opening links (`profileLinks`) or a contact action, the photo is capped at
  `100svh − 2 × spacing-24` and the words read name, role, sentence, actions, then profiles and numbers; the hero stands
  in `<main>`. A new hero treatment either joins that set (and is measured at 360 × 640 to 768 × 1024 in three languages,
  `e2e/hero-first-view-app.spec.ts`) or keeps its own order.
- **Laptops (programme D4.1):** on a wide, low screen (`@prose:lg:landscape:`) the picture of a column page whose hero has
  something to tap (`acts` in `poster/hero.tsx`) gives way, so the first button begins at 700 px or higher at 1366 × 768 and
  1440 × 900: a photo is at most 448 px high, the other heroes give way in their own shape. A new hero treatment decides what gives
  way there and joins the column designs of `e2e/first-view-desktop.spec.ts` (de and ar). Without a focal point a photo is cut at
  35 % from the top there; a face that fills its photo takes `fade: "short"` and a focal point (skill `linkyo-example-page`).
- Every hero carries Share: a photo hero in its top end corner (the header's last child, `top-16` under a label laid
  over it), except a hero that opens with actions, which carries none (the founder's choice: the compact bar has
  Share once the hero has gone by); a hero whose words open the page after its action as `HeroShare` (a hairline,
  then the button); the
  statement hero (Tiefdruck) sets it on the action's last line, after the CV link (`HeroActions`' `extra`), so its first
  project stays on a phone's first screen. Never in the profiles' row. The compact bar is a named region
  (`creator.quickAccess`).
- A creator page's islands take their class lists from the server, like their icons (`classes` props: the players, the newsletter
  form, the privacy notice's `noticeClasses`): creator pages have at most 35 KB of page code and `/u/<name>` a tight ratchet (ADR
  0008; `node scripts/check-route-budgets.mjs` after a build says how much is left).
- The column's ambient glow asks for `mediaSizes.ambient` (96 px); a canvas page has none.

## The compact bar (ADR 0094)

- `PosterBar` (`poster/hero.tsx`) is solid (`bg-creator-bg`, a hairline), a child of the page's root (out of the column,
  across the window; its row the column, from layout.work the canvas). Never glass, never tied to the scroll:
  `BarRevealIsland` (`poster/bar-island.tsx`) sets `data-bar-shown` from an IntersectionObserver on the hero and its end
  (`[data-poster-sentinel]`), and `poster-bar` in `styles/poster.css` fades it in over a fixed time. A new hero keeps that end
  marker after everything it shows.
- Its start is one button back to the top (avatar and name, `BarTopIsland`); its action is the link the profile names
  (`barAction`, `barLink`; the link's own short words `barLabel`, named by its title; the icon below `@phone`), else the
  contact action. Never promote a link on your own.
- A page in the window marks the bar `data-poster-bar`, which keeps `scroll-padding-block-start` for it; the privacy bar
  and Linkyo's dock keep the foot (`styles/base.css`). Anything new that sticks to the top or the foot of a creator page needs
  its band there too, and `e2e/focus-not-obscured-app.spec.ts` walks the page with Tab to prove nothing focused hides.
- The top inline-end gutter belongs to the desktop QR box (ADR 0101): fixed from y = 96 px to about 336 px, 178 px
  from the window's edge (`top-24`, `right-6`, `left-6` in Arabic), beside the column from lg and beside the wide canvas
  from 2xl. A new template or layout value keeps that room free (nothing drawn outside the column or canvas there) or
  changes `desktopQrFit` and its row in `desktop-qr.test.ts` in the same change; anything floating goes to the foot,
  with the bars. On `work` and `full` pages the page's end after the footer holds the QR band, so a route-level sibling
  after the renderer goes after it.

## Dark mode and typefaces (programme D4, ADR 0133, 0134)

- An owner can switch a light page to be dark for visitors in dark mode (`theme.mode: "auto"`): one CSS rule beside the page
  puts the dark palette on every box that carries `--creator-bg` inline (`features/creator/auto-mode.ts`). So a new root on a creator
  page takes its colours from `themeStyle()` and never holds a colour of its own. A template whose head is drawn for one mode
  (toned photo, ink) goes into `autoFits`, as Pulse and Laufbahn are; every other one is audited in both modes by itself
  (`palette.test.ts`) and opened in both by `e2e/auto-mode.spec.ts`. Look at one: `/directions/poster?template=<id>&mode=auto`.
- A creator page hints its look's display face and nothing else. `font-mono` is for code only
  (`features/directions/poster/code-box.tsx`); figures that should line up take `tabular-nums` in the page's own face
  (`src/app/mono-latin-only.test.ts`).
- Amiri comes in a cut file of 58 KB per weight; the whole one behind it loads only for a character outside the first one's range.
  A new character goes into both lists, `assets/fonts/amiri/subset.sh` and `fonts.ts` (`fonts.test.ts` holds them together).

## The sheet and the clips (ADR 0137)

- Creator pages load `app/creator.css`, the booking flow `app/b/[key]/booking.css`: only the classes of the folders their `@source`
  lines name. Code from a new folder needs a line, or it stands there without its style; `creator-sources.test.ts` names it, and
  refuses a class of the website or the dashboard. Look at a real address (`/u/…`), not at an example alone: `/p/…` wears `globals.css`.
- The two sheets are nearly full: about 380 B free on creator pages, about 130 B on the booking flow
  (`scripts/check-route-budgets.mjs`, brotli). When a class does not fit, first look for one that says the same and is there
  already, then for rules nobody uses any more; a higher limit needs an ADR.
- The error page of a creator's address stands in the same sheet: a class added to `features/errors/global-error-screen.tsx` or
  `app/global-error.tsx` must be in it (the same test).
- A clip over 250,000 B gets a smaller file for phones (`apps/web/scripts/clips-phone.sh`, skill `linkyo-media-assets`).

## Laufbahn: server components and four islands (programme phase L, ADR 0069)

- Laufbahn's page is drawn by server components the renderer imports directly: `signposted.tsx` (the body),
  `laufbahn.tsx` (About, Skills, Text, Timeline, the section frame and the index's frame), `laufbahn-bar.tsx`,
  `laufbahn-hero.tsx`, `laufbahn-contact.tsx`, `laufbahn-documents.tsx`. None of them is `"use client"`, none has an
  event handler, and they take values from `@linkyo/blocks` subpaths (`/rules`, `/project`), never from the root.
- Only four islands run in the browser, all in `laufbahn-index.tsx` and all behind `signposted-bar.tsx`'s
  `next/dynamic` (a client module a server module imports directly is in the client entry of every creator page):
  `SectionSwitcher` (the app bar's title and the contents sheet), `BarReveal` (the bar comes in past the name),
  `AppDownloads` (PDFs to the iPhone app) and `IndexList` (the tablet chips' current section). They take their class
  lists and icons from the server (`classes`, `icons`, joined with `cn` in `laufbahn-bar.tsx` and `laufbahn.tsx`) and
  import no `@linkyo/ui`, `@linkyo/tokens`, `@linkyo/blocks`, lucide or `./styles`; `renderer-imports.test.ts` fails
  otherwise. A new piece that needs a browser API joins them there, with its own e2e assertion in
  `e2e/laufbahn-islands-app.spec.ts`; everything else stays a server component.
- Laufbahn's words stay on the server: the creator message group sends only the switcher's four
  (`creator.laufbahn.openSections`, `.sections`, `.close`, `.documentsGroup`); an island that reads another adds it
  to `CREATOR_ISLANDS` in `i18n/client-messages.ts`.
- Measured by `node scripts/check-route-budgets.mjs` after a build: `/de/p/jonas-brandt` at most 200 KB of scripts
  (172.8 KB on 2026-12-20) and no chunk with zod, the `@linkyo/blocks` barrel or the tokens. A change to Laufbahn's
  look is checked against the Laufbahn picture set (`e2e/laufbahn-baseline.review.spec.ts`: twelve pages, five
  widths, at the top and past the name, 120 pictures) as well as the portfolio baseline. The set lives in
  `/root/linkyo-lb-baseline` (README, `SHA256SUMS`), written on the demo build from `c55667c`, the tree before phase
  L's code (ADR 0069). Check it with `sha256sum -c SHA256SUMS`, then compare against a copy:
  `PORT=<port> V8_BASELINE_DIR=<copy> npx playwright test e2e/laufbahn-baseline.review.spec.ts --project review`.
  The set was written on 20 Dec 2026, and the cover letter's miniature greeks the day's date: on another day build and
  serve under that day's clock with `faketime` (the spec's header), or 35 top captures differ by that bar alone. The
  set was written on port 3100, and from 1024 px the example pages show a QR code of their address (`siteUrl()`, from
  the port): on another port build and serve with `NEXT_PUBLIC_SITE_URL=http://localhost:3100`, or 8 top captures
  differ by the code alone.

## Cards and rows to swipe (ADR 0094)

- A highlighted card at a product's address on the page sells it (`cardSales` in `poster/sections.ts`): square, on six
  columns from layout.work, its words end in "Shop the {title} · {price}" read from the product, and the renderer leaves
  the product out of the tiles (`unsold`; its mark rides on the card's line). Never type a price into a card's words.
- Rows to swipe follow one rule on phones in every template: 12 px between cards (`gap-3`), shorts two fifths of the
  row, a gallery's pictures four fifths (three fifths of the column from `@prose`), so the next card always shows; their
  `sizes` are `mediaSizes.short` and `mediaSizes.gallery`. A new row keeps the rule (`rails.test.ts` checks every
  template); a visible count beside its own words for screen readers is `aria-hidden`.

## Names and a section's action (ADR 0094)

- A brands block without any logo is `BrandNames`: each name in a cell under a hairline with its role under it (muted,
  through `ltrIslands`), two across, four across on the wide canvas (`wide`, on the products' lines). Names are 18/600 in
  the body face; a name with an address makes its whole cell the link. Never drop a field the creator wrote.
- A header block's `action` is drawn by `SectionAction` (`poster/section-action.tsx`): the foot (a full-width secondary
  button under the section's content) everywhere, and on the wide canvas, for a section that runs across it under its
  title, the head at the end of the title's row from layout.work, the foot hidden there. One element per width, never
  both shown. A page without an action must render byte for byte as before: no wrapper around the title, no sibling
  beside the section's children (it would shift React ids); run `markup-golden.test.ts`.

## Long lists (ADR 0096)

- A gallery holds up to 50 photos and an events block up to 100 dates (`MAX_GALLERY_IMAGES`, `MAX_EVENT_DATES` in
  `@linkyo/blocks/rules`). A date list of 13 or more (`DATES_FOLD_FROM` in `poster/events-fold.ts`) shows its first 10
  (`DATES_SHOWN`) and puts the rest in a native `<details>`: the `<summary>` has no role attribute (the page statistics
  never count it), reads `creator.events.showAll` and carries the chevron with `motion-reduce:transition-none`. Its
  words, classes (`poster/events-classes.ts`) and chevron are made on the server and handed to the events island, so
  `/p` stays within its 35 KB. With month tabs only All folds, and a month shows whole; the dashboard's preview never
  folds (`fold={!preview}`). A gallery never folds, and its pictures stay `loading="lazy"` without
  `fetchpriority="high"`.
- Keys in lists of pictures and dates are positional (`` `${index}:${src}` ``, `String(index)`): a page may repeat a
  picture, or a date and a city (a matinee and an evening show). A new direction or template keeps that;
  `poster/long-lists.test.ts` fails on a repeated key.
- Look at both lists full on the sample: `/<locale>/directions/poster?page=long-lists&chrome=0`
  (`poster/sample-long-lists.ts`); `e2e/long-lists-app.spec.ts` measures it.

## Past shows (ADR 0097)

- Every renderer (Poster, Gallery, Stage, Mosaic, and any new direction) reads its blocks through `blocksShownNow(page.blocks,
  now)` from `@linkyo/blocks/events`, never `isBlockActive` alone and never a test of `item.date` of its own: a show
  leaves 36 h after its date's UTC midnight, an events block with nothing upcoming is not drawn, and a section title
  over nothing else goes with it unless it carries its own action. Synced tour dates (ADR 0104) reach a renderer
  already merged: one whose venue's day has ended is left out before (`feedShowEnded`), so a renderer needs nothing
  of its own for them.
- The renderer takes an optional `now` (`PosterRenderer`, `DirectionRenderer`, `PreviewPane`). A route computes one
  `now` and passes it to the sample loader (`loadSamplePage`, `previewPage`) and to the renderer, so rolled dates and
  trimming agree; a server-rendered client component (the prototype dashboards) gets it as an ISO string prop.
- Markup the tests read: the date chip is `<time dateTime="YYYY-MM-DD">`, and `EventTabs` wraps every branch (island,
  plain list, the long-lists fold) in one `<div data-events="">`. `events-island.tsx` receives rows already trimmed;
  keep the rule out of it (the `/p` budget).

## The booking block (ADR 0110 §7)

- A `booking` block is drawn only through its transient `live` view: `withBookingOffer(page, offer, ctx)` from
  `@linkyo/blocks/booking` sets it on the server (the schema strips `live`, so a stored page cannot forge it), and
  `blocksShownNow` drops a booking block without one. Never read `@linkyo/blocks` root or Zod in a renderer for it.
- Poster templates (Laufbahn too) draw `poster/booking.tsx` (`BookingBlock`, server only, `<div data-booking="">`):
  rows in the EventRow anatomy, the duration chip `aria-hidden`, the price on its own line and never truncated, the
  week as a `<dl>` with each range in `<bdi dir="ltr">`. Gallery, Stage and Mosaic draw `shared/booking-parts.tsx`
  (`GenericBooking`). A new direction adds a `case "booking"` with one of the two.
- A section that holds the block never reveals (`poster-reveal`), and `booking` is in `CANVAS_MEDIA`.
- The derived action (`booking-action`, icon `calendar`) is added by `withBookingOffer`, not by the template; the
  page-level `bookingBar` is read with `bookingBarLink(page)` beside the template's own bar link.
- Sample: `/[locale]/directions/<direction>?page=booking` (404 without `NEXT_PUBLIC_BOOKINGS`), `features/bookings/
  sample-offer.ts`; `e2e/booking-block.spec.ts` checks all 17 templates in de and ar at 390 and 1440 with axe.

## Words that depend on the day (ADR 0099)

- Words that depend on the day (a release's countdown: "Erscheint am 5. Feb. · noch 3 Tage", "Ab heute erhältlich")
  are drawn on the server from `portfolio.now` through pure helpers: `@linkyo/blocks/release` (`releaseDaysLeft`,
  `releasePhase`, Berlin calendar days) and `poster/release.ts` (`releaseStatus`, `platformLabel`; no `"use client"`,
  no React). There is no island and no timer, so nothing ticks and reduced motion has nothing to stop. Their messages
  are excluded from the client groups (`"!creator.release"` in `CREATOR_ISLANDS`); a client module never imports them,
  which `poster/release-imports.test.ts` checks over every `"use client"` module the renderer reaches.
- `cards.tsx` stays a server component on public pages. A component that needs a release's words takes `now` as a prop
  (`FeaturedRelease`, `RowGroup`, `RowCard`, `ReleaseRow`; gallery and stage compute it once), builds `say` from its own
  `useTranslations("creator")` and never reads the clock itself.
- Markup the tests read: every shown status is `<time datetime="YYYY-MM-DD" data-release="today|tomorrow|soon|later">`.
  It goes in the highlighted caption (`{kind} · {status}`, three children, so a released or undated caption stays
  byte-identical), as a third line inside the short list's `<summary>`, and in `MediaRow`'s `status` slot in a rail,
  outside the `line-clamp-2` subtitle. A platform button's name comes from `platformLabel` ("Pre-save on {platform}"
  only while the creator's pre-save switch acts), so it always contains the visible platform name.
- A block whose words change at a day turn without a save must be known to `block_turns_between` (SQL): the daily
  refresh asks it which cached pages to drop, at 12:01 and 23:05 UTC. Add a clause there in a new migration (copy the
  newest body) with a mirror test, or the first visitor after midnight gets yesterday's words.

## Steps

1. Add the tokens. Run `pnpm --filter @linkyo/tokens build && pnpm --filter @linkyo/tokens test`.
   Every resolved palette must pass the AA audit.
2. Implement any new layout option in the hero or renderer with token classes only.
3. Wire the picker, gallery and texts.
4. Look at the sample page in the new look: build, start, then for de and ar open
   `/<locale>/directions/poster?template=<id>&chrome=0` at 390 × 844 (Playwright screenshot). The privacy
   notice never shows at load (it comes near the videos, ADR 0094); for a tall capture store a choice first
   (`localStorage` `linkyo.privacy.v1` = `essential`) so it stays away. The marketing site shows
   templates through the real renderer (picker, gallery, playground), so there are no phone captures
   to keep in step.
5. Build an example page in the new look (the template as it comes, `theme: { template: "<id>" }`),
   then run `linkyo-qa-release`. Every other template must stay byte-equal in the picture baseline
   (`e2e/portfolio-baseline.review.spec.ts`); name each intended difference.
