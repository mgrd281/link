# 0101 — A QR code of the page on computers

**Status.** Accepted (2026-12-03). Feature "desktop-qr" of the wave-1 build plan, built in eight slices on lane B
after manual publishing (`d42acf3` to this file's commit, on `10ebcd1`), and merged into the integration branch on
2026-12-03 after the release countdown, where the budgets were measured again (Merge gate). **Before it goes live**
the manual scan check of "Before it goes live" below must pass; it has not been done yet, and a failure blocks the
release. Builds on
[0008](0008-public-page-rendering.md) (budgets), [0081](0081-cookie-free-analytics.md) (cookie-free counting and the
`?src=qr` marker), [0091](0091-visibility-and-palette.md) (visibility in the page document),
[0093](0093-desktop-canvas.md) (the canvas desktop), [0094](0094-creator-page-conversion.md) (the compact bar, the
privacy notice, the footer), [0095](0095-media-kit.md) ("settings, not content", previews in the page's language,
`my_moderation()`) and [0098](0098-manual-publishing.md) (live settings); flat as [0037](0037-no-shadows.md) asks,
without underlines ([0041](0041-no-underlines.md)), the dashboard black and grey
([0062](0062-black-and-grey-dashboard.md)). It reverses one line of `docs/REFERENCE_ANALYSIS.md`.

**Context.**

- The reference analysis recorded Linktree's fixed "view on mobile" QR code in the bottom-right corner (§4.5), called
  QR codes on desktop "bolt-ons" (§5 item 8) and decided "There are no QR codes or side panels by default." (§6.1
  item 11).
- The owner now asks for a QR code of the page on computers, so a visitor who came from a press article, a newsletter
  or a laptop browser can carry on on their phone, where their music, shopping and social apps are. A competitor ships
  one as a Free feature. Its dossier was used only for what exists: no wording, layout, names or code come from it
  (it puts a fixed box in the bottom-right corner; Linkyo does not).
- What makes it hard:
  - creator pages promise no script, no cookie and nothing from third parties, and `/<locale>/p/<slug>` had 774 B of
    page code left;
  - the bottom of the window is taken: the privacy notice bar, Linkyo's dock on `/p`, the owner's bar in "View my
    page";
  - templates draw three widths (the 560 px column, the 1120 px wide canvas, the 1680 px full canvas), and two of them
    (Laufbahn's edge-to-edge bands, Leuchttisch's full canvas) leave no room beside the page at any common width;
  - the owner's own code (`share-qr.tsx`) lives in a client module, so a server component could not call its encoder;
  - `linkyo.app` has no DNS yet (blocker E5), so the canonical page address does not answer.

**Decision, in short.** On a computer, every public creator page shows one small box with a QR code of its own
address: fixed beside the page where there is free room, otherwise in the page's flow at its end. It is server-drawn
SVG with no script, phones and tablets never show it, a scan counts as the existing source "QR code", and the creator
can switch it off in Settings › Sichtbarkeit. It is on by default for every page, existing ones included.

## Decisions

1. **Reversal.** This one element reverses §6.1 item 11 of the reference analysis; the single 560 px column, the
   ambient background and "no side panels" otherwise stand. The bolt-on concern is answered by the rules below: beside
   the page only in free room, never over it, otherwise in the page's flow; no script, no control, no link.
2. **Where.** `/u/<username>`, `/u/<username>/<slug>`, `/<locale>/p/<slug>` and `/<locale>/p/<slug>/<project>`, and
   "View my page" for real accounts whose page is live. Not: media kits, the PDF routes (`cv`, `letter`,
   `application`), paused pages (they return `PausedPage` before the box), not-found pages, the dashboard's live
   preview, the template samples under `/[locale]/directions/*`.
3. **How it fits.** `desktopQrFit(layout, { photo, project })` (`features/creator/desktop-qr.ts`) gives one of three
   fits; it is never null, so every page that shows the box has a place for it.

   | Page | Fit | 1024–1535 px (`lg`) | from 1536 px (`2xl`) |
   |---|---|---|---|
   | Narrow-column templates: Nocturne, Daylight, Marquee, Pulse, Atelier, Mono, Studio, Aura, Signal, Bloom | `column` | fixed, beside the column | fixed, beside the column |
   | Wide canvas: Folio, Werkbogen, Tiefdruck, Grundriss, Logbuch; the canvas desktop with a photo (ADR 0093, Elijah); **every project page** | `work` | in the flow, at the page's end | fixed, beside the canvas |
   | Laufbahn (`headings: "signpost"`) and Leuchttisch (`canvas: "full"`) main pages | `full` | in the flow, at the page's end | in the flow, at the page's end |

   - The fixed box stands at the top inline end: `top-24` (96 px, below the 57 px compact bar and the project page's
     65 px bar), 24 px from the window's edge, `layer-raised`, about 154 px wide and 240 px tall (y = 96 to about
     336 px). At 1024 px a column leaves (1024 − 560) / 2 = 232 px each side (224 with a scrollbar), so the gap to the
     column is at least 46 px; at 1536 px the wide canvas leaves about 200 px, a gap of at least 22 px. Below 1536 px
     a fixed box would cover the canvas, so `work` pages put it at their end until then.
   - In the flow it is a full-width band after the page (after its footer, before the imprint on `/u` and before
     `RotationAddress` on `/p`): `bg-creator-bg`, the creator gutter, `pt-4`, and `pb-16` (`pb-24` on `/p`, room for
     Linkyo's dock, `DESKTOP_QR_FOOT`). It is the same element as the fixed box, switching at `2xl` for `work`, so a
     page never carries two codes.
   - It shows only with a fine primary pointer (`pointer-fine:`, a mouse or trackpad; tablets, an iPad at 1366 px
     included, and phones held sideways never), only on screens (`not-print:`, so print leaves no blank band) and only
     from `lg`. The fixed box steps aside on windows 480 px tall or less (`short:invisible`); the band covers nothing,
     so it stays. Display and visibility are separate properties and no print variant touches `display`, so no two
     Tailwind variants compete (`DESKTOP_QR_SHOWN`, whole class literals for the scanner).
   - **While the privacy settings sheet is open the box is hidden.** The renderer's root is its own stacking context,
     so a box outside it at `layer-raised` would paint over the sheet, which sits over everything until the visitor
     has decided. One rule in `app/globals.css`, next to the privacy bar's:
     `html:has([data-privacy-notice="settings"]) aside[data-desktop-qr] { visibility: hidden; }`. It covers "View my
     page" too. Picture viewers and Laufbahn's contents sheet are modal `<dialog>`s in the top layer, above the box
     anyway.
   - **While the privacy bar is up, the band grows by the bar.** The bar (one control row and its hairline, 49 px)
     stands on Linkyo's dock on `/p` (62 px), 111 px together, more than the band's `pb-24` (96 px), so the card's
     foot lay under the bar at a page's end (review; Arjun's Folio page at 1024 × 900: the card ended at 804 px, the
     bar began at 789 px; Elijah's page has no dock, so the bar alone stayed clear). A second rule beside the first
     gives the band (`full`, and `work` below 2xl) an `::after` block of `control-lg` plus the hairline while
     `[data-privacy-notice="bar"]` is in the page, as the renderer's own spacer grows the page. A pseudo-element adds
     to the foot (`pb-16`, `pb-24`) instead of replacing it; the fixed box is not touched.
4. **What.** One `<aside aria-labelledby="desktop_qr_title" data-desktop-qr="<fit>" lang dir style={themeStyle}>`
   holding one card (`data-nosnippet`, a hairline `border-creator-line`, `bg-creator-surface`, `rounded-creator-card`,
   `text-start`): the title ("Diese Seite auf dem Handy"), white paper of 128 × 128 px with
   `forced-color-adjust-none`, and the hint ("Mit der Handykamera scannen").
   - The code is inline SVG drawn on the server: `role="img"`, `aria-label` "QR-Code zu `<host/path>`" (no scheme,
     no query), `viewBox="0 0 N N"`, `shape-rendering="crispEdges"`, one `<path>` of horizontal runs
     (`M{x} {y}h{n}v1h-{n}z` per run of dark modules), filled with the page's accent at the lightness the theme engine
     gives accent text on a light page (`qrInk`, at least 4.5:1 on white). The fill is an inline computed style, never
     a literal. Dark on white on every template: inverted codes are not read by every scanner.
   - `uqr` (already a dependency) encodes with error correction M and a 4-module quiet zone. N, measured: 37, 41 and 49
     on `linkyo.app` (a short name, a 30-character name, a project with a 30-character name and a 48-character slug);
     41, 45 and 53 on today's served origin; 41 for a `/p` address.
   - The title's id uses underscores, which no project slug can hold (`PROJECT_SLUG`), so no project card
     (`id={slug}`) can share it.
   - No shadow, no animation or transition, no close or fold control, no link, no button, no visible address and no
     icon. The side is physical, from the page's own language (`DESKTOP_QR_SIDE`: `right-6`, `left-6` in Arabic), not
     `end-6`, because in "View my page" the document's direction is the dashboard's. The code itself is never
     mirrored.
   - Words: `creator.desktopQr.{title, hint, label}` in de, en and ar, in the page's language, rendered on the server
     and excluded from every creator island (`"!creator.desktopQr"` in `CREATOR_ISLANDS`), so they do not join the
     page's message payload.
   - Code: `lib/qr.ts` (pure, no directive and no `@/` import; the encoder moved out of `share-qr.tsx`, which imports
     it back), `features/creator/desktop-qr.ts` (the rules), `desktop-qr-view.tsx` (the markup: no directive, no hooks,
     no server-only import), `desktop-qr-box.tsx` (an async server component; an encoder error logs
     `console.error("desktop QR", error)` once and draws nothing, so a page never fails because of the box).
     `desktop-qr-imports.test.ts` holds the edges: `uqr` only in `lib/qr.ts` and `share-qr.tsx`, the box only in the
     four creator routes, right after `PosterRenderer` or `ProjectPage` and behind `desktopQrShown(…)`, the view only
     in the box and the dashboard's inner module.
5. **The address** (`lib/desktop-qr-url.ts`, `desktopQrBase` and `desktopQrUrl`; `exampleQrUrl` in
   `features/creator/desktop-qr.ts`):

   | Surface | The code holds |
   |---|---|
   | `/u/<name>`, `/u/<name>/<slug>` | the page's (or project's) address with `?src=qr` once: `pageUrl(name)` once `NEXT_PUBLIC_CREATOR_DOMAIN` was set at build, until then `${siteUrl().origin}/<name>`, where this deployment serves it |
   | `/<locale>/p/<slug>[/<project>]` | its own `/p` address, no marker (examples and prepared previews are never counted) |
   | Settings › Sichtbarkeit preview, real account | `desktopQrBase(location.origin, username)`, no marker |
   | Settings › Sichtbarkeit preview, demo | Linkyo's start page, `${location.origin}/<dashboard locale>` (no public page exists) |
   | "View my page" (real accounts, page live) | `desktopQrBase(location.origin, username, slug?)`, no marker |

   So a code on screen never leads to a domain that does not answer yet; once the founder sets the creator domain the
   codes switch to the canonical address from the next deployment (the variable is inlined at build), with no code
   change. A printed code (`qrPageUrl`) keeps the canonical address, because it must last. The `/u` project codes use
   the stored `page.profile.username`, so they always hold the canonical spelling.
6. **Counting.** A scan of a `/u` code is a view with the existing source "QR code": the beacon reads `?src=qr` and
   sends `s: "qr"`, the server stores the group `qr` (ADR 0081). No new dimension, no migration, no change to the
   beacon, `collect.ts` or `referrer.ts`. A scan of a project code counts as a view of the page with source `qr`. The
   dashboard's codes carry no marker, so the owner's own test scans add nothing. A person who reads first on a
   computer and then on a phone counts twice that day; the help article says so. `?src=qr` stays in the phone's
   address bar, so a link shared onward from there counts as "QR code" too, as it already did for printed codes.
7. **The setting.** `profile.visibility.desktopQr` in the page document (`false` = off; absent = on; a bad value
   drops alone through `.catch(undefined)` and never fails the profile). Only `false` is stored (`storedVisibility`).
   It is a setting, not content: the AI never writes it (not in `ai-plan.ts`), and drafts, proposals and imports keep
   the page's own (`withSettings`). Under manual publishing it is a live setting (`visibility` is in
   `LIVE_PROFILE_KEYS`; `releaseCopy` leaves it out), so switching it is never an unpublished change. The owner is
   told so: the lists of what always applies at once (`app.publishing.setting.always`, `app.publishing.sheet.always`,
   `help.articles.veroeffentlichen.body[2]`, in de, en and ar) name "QR-Code auf Computern", and ADR 0098's decision
   4 names `desktopQr` among the live settings.
   `public_page()` passes it through unchanged (pgTAP). Free on every plan (build plan OD-4), with no badge, lock or
   upsell.
8. **The dashboard.**
   - **Settings › Sichtbarkeit** gains the group "Auf Computern" (`titleId` `visibility-computers`) after the card
     preview: one `SwitchListRow` (`id` `visibility-desktop-qr`, `icons.qrCode`, on by default) through the pane's
     `set()`, so it is one undo step, works in the demo store and drops the cached page once saved. Its footer says
     where the box stands, chosen in this order: the demo note, the paused note, then the fit of the page's template
     (`desktopQrNote.{demo, paused, full, work, column}`); while manual publishing is on (and the account is not the
     demo) `desktopQrNote.manual` follows: "Dieser Schalter gilt sofort, auch wenn du manuell veröffentlichst."
     (`desktopQrNoteKeys`). No new toast.
   - **Its preview** (`PreviewFrame`, only while the switch is on and the page is not paused; off, the frame says
     `previewDesktopQrOff`, paused `previewDesktopQrPaused`, and draws nothing, as the search preview does for a paused
     page; `desktopQrPreviewState`) is the real card, lazily loaded (`DesktopQrPreview`, `next/dynamic` with `ssr: false` and a `size-32`
     `bg-creator-surface-2` square meanwhile), on the page's own background, in the **page's** language: the route
     loads `creator.desktopQr` in all three languages (`loadDesktopQrMessages`, as the media kit's `kitMessages`) and
     the inner module nests a provider with the page's locale. It is a `<div data-desktop-qr-preview>` with no id and
     no landmark, so the dashboard's `main` keeps axe's landmark rules.
   - **⌘K:** `app.palette.words.visibility` gains "QR-Code Computer Handy" (and its en and ar words), so "QR" finds
     the pane. The Settings list row is unchanged (the switch is not a visibility state).
   - **"View my page"** draws the owner's box (`OwnerDesktopQr`, lazy, `ssr: false`) inside `OwnerPreview`, after the
     page and before the spacer for the owner's bar. `ownerDesktopQr(…)` (`features/app/desktop-qr-owner.ts`) decides:
     nothing for a demo account, a paused page, a switched-off box, while the team's answer is not in, while the page
     is unpublished or the account suspended; with a project opened in place, that project's address and the `work`
     fit, and nothing when the block is gone, switched off or out of its schedule, hidden by the team, or (manual
     publishing) not an active project of the published copy, whose address would answer "not found".
   - **The team's answer** comes from `useMyModeration()` (`features/app/moderation-state.ts`: one `my_moderation()`
     call per visit; the demo and builds without Supabase answer at once with nothing hidden, and a failed read counts
     as nothing hidden) with `pageHiddenIn` and `blockHiddenIn`. The media kit's `useKitModeration` is rebuilt on it
     with the same signature and behaviour. "View my page" asks only while the box can show
     (`useMyModeration({ enabled: ownerDesktopQrPossible(…) })`: not for the demo, a paused page or a switched-off
     box); asked once answered, never again.
   - Inside the iPhone app (ADR 0087) the web view has phone width, so the box is hidden. The team area needs nothing:
     prepared pages are seen on `/p`, which shows the box.
9. **Privacy.**
   - The box processes nothing personal: the page's own public address drawn on the server. No request, script,
     cookie, device storage or third party; the CSP is unaffected (inline SVG, ADR 0090); the `globals.css` rule is
     CSS only.
   - A scan is a normal page view under the existing cookie-free counting (Art. 6 (1)(f) GDPR, objection through GPC
     or DNT, which the beacon honours by sending nothing). The marker is the only new signal in practice, and the
     existing script already read it. No consent is needed; ADR 0081's TTDSG § 25 analysis is unchanged.
   - Stored for the creator: one boolean in `sites.page`, only when `false`, deleted with the page or the account.
   - The Datenschutz (`features/legal/texts.ts`, German only) now names what the counting script already read: the
     `?src=qr` marker and whether the visitor came from elsewhere on the same Creator-Seite (a gap `/sicherheit` had
     already closed), and "QR-Code" among the source groups. The Creator-Seiten paragraph says that a page may show a
     QR code of its own address on computers, drawn by our server, loading nothing and storing nothing. Both carry
     `[vom Anwalt zu prüfen]` and join the wave-1 lawyer packet (build plan E11). AGB, Impressum and sub-processors
     are unchanged.
   - **The visitor's scanner.** A phone's camera app may look the scanned address up with its own vendor (a preview,
     a safety check). That happens on the visitor's own device, by their choice, and is not Linkyo's processing, so it
     is recorded here and not in the Datenschutz.
10. **Release.** The release check in `linkyo-qa-release` ("Where a creator page leads") reads the box's address from
    the English example page and sends it a HEAD request; it must answer 2xx or 3xx, like the badge and the card's
    address. The manual scan check below blocks going live.
11. **The layout reservation.** Desktop creator pages keep two areas for this box and the bars (build plan §1): the
    **top inline-end gutter** (y = 96 to about 336 px, 178 px from the window's edge) holds the fixed QR box; the
    **bottom of the window** holds the bars (the privacy notice, the `/p` dock, the owner's bar). A new template or
    layout value takes a row in `TEMPLATE_FITS` (`features/creator/desktop-qr.test.ts`, which fails for a template
    without one) and keeps that gutter free, or changes `desktopQrFit` in the same change. A floating widget (a
    subscribe or "Book" bar, a countdown) goes at the bottom, never into the gutter. A route-level sibling after the
    renderer goes after the box (the import guard's `PLACEMENT` table names the sibling expected after it on each
    route: `CreatorLegal` on `/u`, `RotationAddress` on `/p`, none on project routes; a lane that adds one updates
    its row). An overlay sheet rendered outside the renderer's root that is not a modal `<dialog>` hides the fixed
    box as the privacy rule does.

## Open decisions, as recommended

The specification's §14 listed nine; each is built as recommended.

1. On by default for every page, existing ones included; the Free switch turns it off. No global flag.
2. Placement at the top inline end below the compact bar where there is room, otherwise in the flow at the page's end;
   not a bottom corner.
3. Pages without room beside them get the in-flow band in v1, so every page shows the box at every desktop width. If
   the owner prefers no box where it cannot stand beside the page, delete the `work` in-flow classes and the `full`
   fit, and record that here.
4. The served origin until `NEXT_PUBLIC_CREATOR_DOMAIN` is set.
5. No separate source for desktop scans in v1 (it would need a migration of `page_stats_record`, `REFERRER_GROUPS`,
   the Stats UI, the Datenschutz and pgTAP); revisit after a month of data.
6. "View my page" shows the box for real accounts while the page is live, in the page's language, with no marker.
7. No close or fold control. `<details>` was rejected: its summary would read as an action that in fact collapses the
   box.
8. Project pages hold the project's own address.
9. `?src=qr` is not stripped from the phone's address bar after counting; that changes the beacon and printed codes
   alike and is decided separately.

## Alternatives considered

- *The bottom inline-end corner:* meets the privacy bar, Linkyo's dock and the owner's bar, and it is the competitor's
  layout.
- *A button that opens a popover (HTML `popover`, no JS):* hidden by default, while the owner asked for a visible box.
- *A client island:* costs page code (ADR 0008), with 774 B left on `/p`.
- *An `<img>` from a route such as `/<name>/qr.svg`:* an extra request, a reserved project slug, and proxy matchers for
  paths with dots.
- *The fixed box over wide canvases at 1440 px:* covers content and focus (WCAG 2.4.11).
- *No box on pages without room* (the specification's first draft): leaves every portfolio and project page without
  the code at the most common laptop widths (1280–1440 px), against the owner's ask.
- *Two elements, a fixed box and a band:* doubles the code's bytes on every page; one element switching at `2xl` does
  the same job.
- *A lower or no z-index instead of hiding while the privacy settings are open:* the renderer's root is a positioned
  stacking context with an opaque background, so a box below it would never show.
- *Project codes as the main page's address plus `#slug`:* the same length in the worst case (53 modules either way)
  and it lands on the card instead of the project page.

## Consequences

- Every existing page gains the box on computers: beside narrow columns from 1024 px, beside wide canvases from
  1536 px, at the page's end elsewhere. Phones and tablets see nothing, but carry its hidden markup (Budgets).
- `markup-golden.json` did not change: the box is a route-level sibling, outside the renderer.
- The picture baselines' 1440 captures of the three `/p` pages change (a column template gains the fixed box, any
  other the band at the page's end); the new set is written once after wave 1 (build plan §9.3), naming this feature.
- Other wave features keep floating elements out of the top inline-end gutter, put route-level siblings after the box,
  and hide the fixed box under any new overlay outside the renderer's root (decision 11).
- Follow-ups: a "Show QR code" card for visitors on phones; possibly a separate source for desktop scans; possibly
  stripping `?src=qr` after counting; the denser-code fallback below if the scan check fails.

## How it was built

| Slice | Commit | What |
|---|---|---|
| 1 | `d42acf3` | `lib/qr.ts` (the encoder out of `share-qr.tsx`, runs of modules), the address helpers (then in `lib/page-url.ts`) |
| 2 | `cb61f5d` | `visibilitySchema.desktopQr`; schema, reducer and release tests; the pgTAP assertion |
| 3 | `2671468` | The rules, the view, the server box, `creator.desktopQr` in three languages, the island exclusion, the import guard |
| 4 | `4e50d30` | The four creator routes, the `globals.css` rule, the Datenschutz sentences, the help paragraph |
| 5 | `7864574` | Settings › Sichtbarkeit: the group, the switch, the notes, the lazy preview in the page's language, ⌘K words |
| 6 | `08c0527` | "View my page": `ownerDesktopQr`, `useMyModeration`, the owner's box |
| 7 | `ef96ddd`, `311e910` | The address helpers move to `lib/desktop-qr-url.ts` (Budgets); e2e A, B and C |
| 8 | this one | This ADR, its index row, the ADR 0008 row, the architecture and reference notes, five skills |

## Budgets

Measured in slice 7 against the base `10ebcd1` (the integration branch with manual publishing, which lane B started
from), `node scripts/check-route-budgets.mjs --json`, gzip bytes, 1 KB = 1,000 B. Demo builds have no Supabase
variables; the real-account build has the local keys. The build plan's allowance for this feature is 0 B on creator
pages and 0 B on the `/app` first load.

| Budget | Base `10ebcd1` (demo) | Demo build | Real-account build | Limit |
|---|---|---|---|---|
| Page code `/u/[username]` | 32,461 B | 32,461 B (+0 B) | 32,460 B | 35,000 B |
| Page code `/u/[username]/[project]` | 24,369 B | 24,369 B (+0 B) | 24,369 B | 35,000 B |
| Page code `/u/[username]/media-kit` | 29,247 B | 29,247 B (+0 B) | 29,247 B | 35,000 B |
| Page code `/[locale]/p/[slug]` | 34,226 B | 34,225 B (−1 B; 775 B left) | 34,227 B | 35,000 B |
| Page code `/[locale]/p/[slug]/[project]` | 27,451 B | 27,451 B (+0 B) | 27,452 B | 35,000 B |
| Page code `/[locale]/p/[slug]/media-kit` | 30,684 B | 30,684 B (+0 B) | 30,685 B | 35,000 B |
| First load `/[locale]/app` | 334,339 B | 334,335 B (−4 B; raw +0 B) | 334,321 B | 350,000 B |
| `/app` routes with Supabase code (demo) | 0 | 0 | — | 0 |
| HTML `/de` | 55,193 B | 55,190 B (−3 B) | 56,175 B | 60,000 B |
| Largest link preview card | 233,116 B | 233,116 B | 233,116 B | 300,000 B |

- Creator pages carry no byte of the feature's code: the box is server HTML, the view has no directive, and the words
  are not in any island. The changes of a byte or two are chunk-name noise. The real-account build matches the real
  build of ADR 0098's merge gate within 2 B (`/app` 334,322 → 334,321 B, `/de` 56,177 → 56,175 B).
- **The move in slice 7.** The first comparison put `/[locale]/app` at +80 B raw (+32 B gzip): `desktopQrBase`,
  `desktopQrUrl` and `creatorDomainConfigured` sat in `lib/page-url.ts`, which the dashboard's first load and the
  website share. They moved to `lib/desktop-qr-url.ts` (with their tests), `page-url.ts` went back to its content
  before the feature, and the first load returned to +0 B raw.
- **Not budgeted, measured** (route chunks, demo build against the base): the Settings routes (`settings`,
  `settings/account`, `settings/visibility`, which share the Visibility pane's chunk) +7.8 to 7.9 KB raw
  (+2.8 to 3.2 KB gzip) for the new group and the modules it reads (the fit rule, the preview's value, the lazy
  preview's wrapper); `app/preview` +3.6 KB raw (+1.4 KB gzip) for `ownerDesktopQr` and `useMyModeration`;
  `app/preview/media-kit` +3.3 KB raw (+0.5 KB gzip). The encoder, the view and the words load only when a preview
  renders. If these routes ever get a budget, look first at what `desktopQrFit`'s import of `poster/desk.ts` brings.
- **The box's HTML** (measured, not budgeted; with the served origin, here `localhost:3102`). On `/p` pages the aside
  alone is 4.7 to 5.8 KB raw (1.6 to 1.8 KB gzip on its own) in the HTML: `/de/p/lou-ferreira` 4,688 B (1,569 B),
  `/ar/p/elena-novak` 4,921 B (1,723 B), `/de/p/ronja-feldkamp` 4,811 B (1,607 B), its project `hafenlicht` 5,788 B
  (1,835 B), `/de/p/sevag-ghazarian-2131af` 5,603 B (1,725 B). The App Router sends server markup twice (HTML and RSC
  payload): on a stub `/u` page the whole response grows by 9.1 KB raw and 2.4 KB gzip with the box against the same
  page switched off (de 50,163 → 59,223 B raw, 11,782 → 14,134 B gzip; ar 52,815 → 62,120 B raw, 12,530 →
  14,943 B gzip). That is a little above the specification's estimate (1.7 to 2.1 KB gzip per page), phones included.
  It shrinks by about a fifth once the creator domain is configured (fewer modules).

## Tests

- **Unit (vitest):** `lib/qr.test.ts` (the runs decode back to `uqr`'s matrix, one run per maximal run, the quiet
  zone, the module counts of decision 4), `lib/desktop-qr-url.test.ts` (both modes with `vi.stubEnv` and
  `vi.resetModules`, a slug, a blank variable, the marker exactly once and never in the base),
  `features/creator/desktop-qr.test.ts` (`TEMPLATE_FITS` for every template id, the canvas desktop with and without a
  photo, every project page `work`, the switch, the addresses, the title id against `PROJECT_SLUG`, the class lists,
  the markup in de and ar for each fit and the preview), `desktop-qr-imports.test.ts` (the import and placement guard;
  it was seen to fail on a box out of place in a route, on `ssr: true`, on a static importer of the inner module and
  on the owner's box moved in `OwnerPreview`), `features/app/desktop-qr-owner.test.ts`,
  `desktop-qr-preview.test.ts` (every pair of dashboard and page language, no `MISSING_MESSAGE`; a German dashboard
  previews an Arabic page in Arabic, `lang="ar" dir="rtl"`), `moderation-state.test.ts`,
  `settings/visibility-screen.test.ts`, and additions to `share-tools.test.ts`, `site-reducer.test.ts`,
  `publishing/release.test.ts`, `i18n/client-messages.test.ts`, `legal/texts.test.ts` and
  `packages/blocks/test/schema-visibility.test.ts`. The media kit's moderation tests pass unchanged on the rebuilt
  hook. Root `pnpm test` at slice 7: web 300 files, 3,530 passed (3 skipped, as before), blocks 489, tokens 87, ui 51,
  config 84; `markup-golden.json` unchanged.
- **pgTAP:** `supabase/tests/public_pages.test.sql` section 7: an owner whose page is
  `{"visibility":{"desktopQr":false}}`, and `public_page()` returns the value unchanged. `manual_publishing.test.sql`
  section 5 (review): with a published copy, which holds no QR switch, switching it off in the working copy reaches
  `public_page()` at once while the page is still the published copy, and switching it on again removes it at once.
  No migration; `database.types.ts` unchanged.
- **E2E with axe** (WCAG 2.2 AA tags), on lane B's ports:
  - `e2e/desktop-qr-app.spec.ts` (demo build, desktop and mobile), cases A.1 to A.12: the column box fixed beside the
    column below the compact bar, its path equal to `qrModules` of the page's `/p` address (imported from
    `../src/lib/qr`); Arabic on the left, words at the start, the code not transformed; visible from 1024 px and not
    at 1000 px; Werkbogen at its end below 2xl and fixed from 2xl, its project page too; Laufbahn and Leuchttisch at
    their end, never fixed; nothing on phones; nothing on a touch screen at 1366 px (with `pointer: coarse` checked
    first); a short window and print; reduced motion; hidden while the privacy settings are open (Elijah's page at
    1920 × 640, `elementFromPoint` inside the sheet); the Visibility pane in de and ar at 390 and 1440 (switch,
    notes, preview, undo and redo, axe light and dark); ⌘K "QR". No cookie and no request to another origin
    throughout.
  - `e2e/visibility-app.spec.ts`, section "the QR code of a page on computers (stub)" (B.1 to B.7, `E2E_STUB=1`):
    `/u` codes in de and ar carry `?src=qr` and name the served address; switched off, the HTML has no `desktop_qr`;
    paused, no box; a project page's code; a Werkbogen page at 1440 and 1920; "View my page" holds the unmarked
    address and nothing while paused. `stubPage` takes an optional theme.
  - `e2e/analytics-real.spec.ts` (`@real`): a scan posts `s: "qr"` and the owner's statistics list `qr` once; with
    `LINKYO_ANALYTICS=off` nothing is stored and the box is still drawn.
  - Runs (slice 7): the demo set of 16 specs (this feature's and those its §10.3 D names), desktop and mobile:
    974 passed; three failed, two A.11 cases fixed and green on the re-run (32 passed) and one `creator-privacy-app`
    case on mobile that waited on the image optimizer's network fetch and passed again; after the module move the
    dashboard specs passed again (150). Stub build: `visibility-app` and `stub-app`, 61 passed. Real accounts:
    `analytics-real` and `public-page-app` `@real`, 46 passed; with counting off, 2 passed. `canvas-desktop.spec.ts`
    needed no change.
- **Seen on the screens** (slices 5 to 7): column pages in de and ar at 1440, Werkbogen at its end at 1024 and 1440
  and beside the canvas at 1536 and 1920, Laufbahn and Leuchttisch at 1440 and 1920, the pane in de and ar on a phone
  and a computer (also a German dashboard on an Arabic page, light and dark), and "View my page" with a page, a
  project, an unpublished page and a phone. No shadow, no underline, black and grey in the dashboard, Arabic mirrored
  and the code not.

## Before it goes live (still to do)

- **The manual scan check (specification §10.3 F), not done yet; a failure blocks the release.** Scan the box from an
  iPhone (camera app) and an Android phone (camera or Lens) from about 30 cm, at 1× (a 1080p external monitor) and 2×
  (a MacBook), on Nocturne (dark), Daylight (light) and Pulse (vivid), in de and ar, including the worst case at 1×:
  a project page whose code has 53 modules (a 30-character name with a 48-character slug on the served origin, set up
  on a team account or a stub page) at 1920 × 1080, and a 45-module main page (a 30-character name) at 1366 × 768.
  Each scan must open the right page, and Stats must show one more "QR code" visit for a `/u` page. Record the result
  here with its date.
- **The decided fallback if a 1× scan fails:** the paper grows to 160 px (`size-40`, a new token
  `size.desktop-qr-dense`) for codes above 41 modules, with the fixed box 16 px from the edge (`right-4` / `left-4`)
  for those codes only. A column page at `lg` then keeps a 22 px gap; a work page at `2xl` would not fit (−2 px), so a
  dense code on a work page stays in the flow until a new breakpoint token `breakpoint.qr-wide` = 1600 px. Short
  names on `linkyo.app` (37 to 41 modules) keep 128 px.
- The release check of decision 10 against the live deployment.
- **The live check after the merge** (build plan §1 opens the real-account dashboard with no console error): until
  `20261128100000_reports` is on the hosted project, `my_moderation()` does not exist there, so "View my page" logs
  one failed request (404, `PGRST202`) per visit while its box can show (a live page with the switch on). That is
  expected, not a regression: the hook counts it as nothing hidden and draws the box, and the media kit's editor
  (ADR 0095) logs the same. A paused page or a switched-off box asks nothing.
- At the wave gate (build plan §9.3, not run by the merge gate): Lighthouse mobile on `/de/p/ronja-feldkamp` and
  `/ar/p/elena-novak` (no regression in performance, accessibility or bytes), and the new picture baseline set after
  wave 1, in which all three `/p` captures at 1440 change because of this feature.
- Optional: the features page's sharing point. (The changelog entry landed with the merge.)
- Not a blocker: the creator domain's DNS (E5). Until it is set the codes hold the served origin.

## Deviations from the specification

- **The address helpers live in `lib/desktop-qr-url.ts`**, not in `lib/page-url.ts` (§5.3), so the dashboard's first
  load stays as it was (Budgets). `page-url.ts` and its tests are as before the feature.
- **The Arabic hint** is "امسح الرمز بكاميرا هاتفك" ("scan the code with your phone's camera") instead of the
  proposed "امسحه بكاميرا هاتفك": the box never names the code before the hint, so the pronoun had nothing to refer
  to. The dashboard's Arabic strings were written as natural MSA rather than taken from the specification's draft,
  and use plain `t()` without `<bdi>`, as §8 says; the help texts keep `<bdi>QR</bdi>`.
- **The card carries `text-start`**, which §2.4 asks for and §2.1's class list left out.
- **The help paragraph** says "beside it where there is room, else at its end" rather than "at the top beside it or,
  where your template needs the whole width, at its end", which matches how the box behaves on wide-canvas pages below
  2xl; the settings path follows the house style („Einstellungen“ › „Sichtbarkeit“).
- **The new Creator-Seiten sentence carries its own `[vom Anwalt zu prüfen]`**, as the manual-publishing sentence
  does, so it is on the lawyer's list; the statistics paragraph keeps its marker.
- **The preview** stands on the page's own background (`bg-creator-bg`, `p-6`, rounded) rather than only centred, so it
  looks the way visitors see it; `PreviewFrame` draws its framed area only when it has children.
- **`ownerDesktopQr` also requires the opened project to be active** (switched on and inside its schedule) on the page
  shown, and under manual publishing in the published copy, because its public address would otherwise answer "not
  found".
- **E2E A.11 undoes and redoes with the keyboard** (⌘/Ctrl+Z, Shift+⌘/Ctrl+Z): Settings panes have no toolbar
  Undo/Redo; only the editor, design, work and media kit screens do.
- **Test files:** the preview's test is `desktop-qr-preview.test.ts` (vitest runs only `src/**/*.test.ts`), and
  `qr.test.ts` loads `uqr` with a dynamic `import()`, so `grep -rn 'from "uqr"' apps/web/src` lists only `lib/qr.ts`
  and `share-qr.tsx`.
- Small exports beyond the contract: `dashboardOrigin()` in `desktop-qr-lazy.tsx`, and the types `MyModeration` and
  `OwnerDesktopQr`.

## Review fixes

The review of the feature branch (2026-12-03) found seven points; all were real and are fixed in one commit:

- the band's foot under the privacy bar on `/p` (decision 3; e2e A.4b at 1024 and 1440: Arjun's page, the card
  clear of the bar and the dock under it, and Elijah's, which has no dock, clear of the bar);
- manual publishing's lists and the Visibility pane name the QR code as applying at once (decisions 7 and 8;
  `parity.test.ts`, `visibility-screen.test.ts`), which closes what this section used to leave for the merge;
- `my_moderation()` asked only while the owner's box can show (decision 8; `moderation-state.test.ts`,
  `desktop-qr-owner.test.ts`) and the hosted-database note under "Before it goes live";
- the pgTAP case under manual publishing (Tests);
- the pane's preview of a paused page (decision 8; `visibility-screen.test.ts`, e2e A.11 pauses and unpauses);
- the help article "teilen" introduces the code on computers (now `body[3]`, the story picture `body[4]`) before its
  counting paragraph names it (`counting: { after: 3 }`; `help/search.test.ts`).

## Merge gate (2026-12-03)

The lane went into `claude/amazing-ptolemy-yo5wp5` after the release countdown (ADR 0099). The sync had nine
conflicts, all of the same kind: both features added a line, a key or a paragraph at the same place (the three message
files, `client-messages.ts` and its test, ARCHITECTURE's creator-page row, the decisions README, the qa-release skill's
paragraphs and ADR 0008's table). Each kept both sides, the release countdown's first; the JSON files were merged key by
key and checked to hold every key of both sides. No migration: this feature has none, and the countdown's
`20261205100000` stays the newest.

- **Changelog.** The entry `desktopQr` of 3 December (`changelog.ts`, `sitePages.changelog.entries` in de, en and ar,
  `href` `/hilfe`) stands on top, above the release countdown's; `site-pages-app.spec.ts`'s comment names all three
  entries of that day.
- **Static checks.** `pnpm lint` (with the token guard), `pnpm typecheck` and `pnpm test` pass: web 3,603 passed and 3
  skipped (305 files), `@linkyo/blocks` 511, `@linkyo/tokens` 87, `@linkyo/ui` 51, `@linkyo/config` 84. The markup and
  media-kit goldens, written again with `GOLDEN=write`, are unchanged.
- **Database**, under `flock /tmp/linkyo-db.lock`: `db:reset`, `db:test` (14 files, 1,396 tests, the manual-publishing
  case of this feature among them), `db:lint` (no schema error) and `db:types` (the generated types unchanged).
- **Budgets**, demo build with no Supabase variable, against the integration branch after the release countdown: page
  code `/u/[username]` 32,460 B, `/[locale]/p/[slug]` 34,225 B (775 B left; raw 104,307 B on both trees), the project
  and media-kit routes as in the table above; `/[locale]/app` first load 334,366 B (raw 1,298,593 B on both trees, so
  +0 B; the 2 B gzip less is chunk names; 15,634 B left); no Supabase chunk in `/app`; HTML `/de` 55,194 B (the same);
  largest link card 233,116 B. Website words (`SITE`, gzip) unchanged: ar 8,976 B, de 7,946 B, en 7,199 B; the box's
  words stay on the server (`!creator.desktopQr`, as `!creator.release`).
- **Secrets.** No `sk-ant-`, `api.anthropic.com`, `sk_test_`, `whsec_`, `CRON_SECRET`, `MAINTENANCE_SECRET` or
  `SUPABASE_SECRET_KEY` in the demo build's `.next/static`; the one `sb_secret_` there is supabase-js's own prefix check
  (`startsWith`), not a key. The real-mode build, made with the local secret key, has neither the patterns nor that
  key's value.
- **e2e, demo build, desktop and mobile** (port 3102, the lane's mock ports): this feature's spec, the specs its §10
  names (`a11y`, `creator-privacy-app`, `creator-trust-app`, `focus-not-obscured-app`, `touch-targets`,
  `portfolio-perf-app`, `canvas-desktop`, `compact-bar-app`, `palette-app`, `console-theme-app`, `dashboard-polish`,
  `icons-rtl-app`, `media-kit-app`, `media-kit-editor-app`, `visibility-app`, `public-page-app`), round 1's
  `publishing-app`, `past-events-app` and `long-lists-app`, the smoke set (`app.spec`, `security-headers-app`,
  `nav-panel-app`) and the two specs the sync touched (`release-countdown-app`, `site-pages-app`): 1,156 passed, 171
  skipped (`@real` and stub cases), none failed.

- **Stub build** (`supabase-stub.mjs` on 55402): `visibility-app` (with its stub section: the `/u` box, the project
  code, the Werkbogen band and "View my page") and `stub-app`, desktop and mobile: 61 passed, 19 skipped, none failed.
- **Real mode** (local stack under `flock /tmp/linkyo-db.lock`, the build with `SUPABASE_SECRET_KEY`,
  `NEXT_PUBLIC_PAYMENTS=test` and `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, the mocks on 55102 to 55402): the `@real` cases
  of `analytics-real` (the `?src=qr` visit counted as "QR code"), `public-page-app` and `publishing-app`, desktop and
  mobile, 62 passed and 2 skipped; `analytics-real` again with `LINKYO_ANALYTICS=off` (a scan stores nothing and the
  page still draws its box), 2 passed. Budgets of that build: `/[locale]/p/[slug]` 34,227 B, `/u/[username]`
  32,460 B, `/[locale]/app` 334,346 B, HTML `/de` 56,178 B, all within their limits.
- **Screenshots** (local files, not committed; 79 pictures, each looked at): the Visibility pane in de and ar at 390,
  1440 and 1920 px, light and dark, whole and its "Auf Computern" group, and switched off (de, 1440); column pages
  (Lou Ferreira de, Salma Rahhal ar) and work pages (Ronja Feldkamp de, Elena Novak ar) at 320, 390, 1440 and
  1920 px, at the top and at the end; Arjun Mehta's page with its videos (en, the privacy bar on the dock) and Sevag
  Ghazarian's Laufbahn page (de, `full`) at 390 and 1440 px; on the stub build "View my page" in de and ar at 390, 1440
  and 1920 px, light and dark, and a public `/u` page at 1440 px (no cookie). The box stands beside the column at the
  inline end (left in Arabic, its code not mirrored), in the flow at the end of work pages below 2xl and fixed beside
  the canvas at 1920; no box on phones; no shadow, no underline, the dashboard black and grey. The first captures at a
  page's end jumped there in one step, before Linkyo's dock had shown, and caught the card under the privacy bar; taken
  again stepping down the page, as e2e A.4b does, the card ends above the bar and the dock. No defect.
- **Left to the wave gate:** Lighthouse mobile and the picture baselines (Before it goes live). Still before going
  live: the manual scan check.
