---
name: linkyo-media-kit
description: How Linkyo's media kit works and how to change it safely (ADR 0095) - the data in profile.mediaKit, the privacy line in SQL and TypeScript, the routes /<username>/media-kit and /<locale>/p/<slug>/media-kit, the renderer's three modes, print and paper, the card, the dashboard's editor at /app/media-kit, and the checklists for adding a platform, a metric, a section or a language. Use when touching features/media-kit/**, features/app/media-kit/**, app/**/media-kit/**, mediaKit* in packages/blocks, the mediaKit.* or app.mediaKit.* messages, or the media kit migration.
---

# Linkyo media kit

A creator's page for brands: reach, audience, past collaborations, selected work, testimonials, services and how to
reach them, in the page's own look, phone first, and a real A4 PDF from the browser's print. The decision record is
[ADR 0095](../../../docs/DECISIONS/0095-media-kit.md); its sections (P1 to P7) say why each part is the way it is.

## Rules that never bend

- **Every number is the creator's own.** Linkyo never computes, estimates, totals or fills in a figure: no sum of
  followers, no number derived by subtraction, no number from a platform API, no sample number on a real kit. "Import
  accounts from my page" adds accounts without numbers. An account without its number is shown only to its owner.
- **Each number links to where it can be checked** (the account's profile address; the editor asks for it before it
  takes a number: `mediaKit.urlForNumber`), carries an "as of" date (`reachAsOf`, set by the editor whenever a number
  changes) and is labelled as the creator's figure (the disclaimer, which promises a link only for the numbers under
  "Reach": the cover's headline numbers and the audience never link).
- **"Public" only where brands can open it** (`kitLive`: `isKitOn`, the routes' own rule, and not hidden by the team).
  The dashboard hands out the kit's address (Copy, Share, QR, "Open", the Home door's line, the PDF's footer) only
  then: a link that answers "not found" is never handed out, and a button to a kit that is off gets "Hide the button".
- **Off until its owner switches it on.** A handover drops `on` (`forClaim`), an import keeps the page's own switch
  (`importedKit`), AI drafts and proposals never touch the kit (`withSettings`). Never add a path that sets `on`.
- **Private by default:** never indexed, not in the sitemap, no cookies, nothing loaded from elsewhere, no view counted
  (`data-uncounted` on the root).
- **Real people:** a kit for a real person holds only facts on record (Elijah Buchan: the header comment of
  `features/previews/elijah.ts`, nothing else). Concepts (`/p` pages of public figures) never get a kit.
- **Original work only.** A competitor (ONFYRE) markets its kit with these lines; none may appear in the interface,
  marketing or announcements: "always up to date", "always current", "same link", "branded media kit", "Insights",
  "Show brands who you are".
- Design rules of the repo hold here too: no shadows, no underlines, tokens only, logical properties, de/en/ar.

## Data (`profile.mediaKit`, `packages/blocks`)

- **Schema:** `mediaKitSchema` (`src/schema.ts`), on the profile, never a column or a table. Tolerant by construction:
  a kit that is not an object drops, a bad field drops alone (`.optional().catch(undefined)`), each list drops its bad
  entries and later duplicates and keeps its first `MEDIA_KIT_LIMITS` entries (`lenientList`); the audience's shares
  drop a whole group over 100.5 % (`shareList`). Nothing in the kit can fail the profile (that would 404 the page).
- **Rules and limits:** `src/rules.ts` (`MEDIA_KIT_PLATFORMS`, `MEDIA_KIT_METRICS`, `MEDIA_KIT_EXTRAS`, `AGE_BANDS`,
  `CURRENCIES`, `VAT_NOTES`, `MEDIA_KIT_LIMITS`, `defaultMetric`, `MEDIA_KIT_STALE_DAYS` and `kitStale`, `KIT_EMAIL`,
  `MEDIA_KIT_SEGMENT`, `MEDIA_KIT_ALIASES`).
- **Derived data, Zod-free** (`@linkyo/blocks/media-kit`): `isKitOn`, `kitEmail` (the kit's own, then the contact
  block's e-mail, then mailto link blocks), `kitContactAction`, `kitWork` (the page's videos, shorts items, projects
  and cards, by reference), `kitQuotes`, `kitStatus`, `kitReadiness` (an address and an account with its number),
  `kitChecklist`, `reachGroups`, `suggestReach`/`handleFromUrl`, `suggestCollabs` (never a confidential project),
  `storedKit` (no empty texts or lists, no defaults: `on: false`, `footerLink: true`, `headline: true`, EUR, plus VAT).
- **Write it only through `storedKit`**: in the dashboard every change is one
  `dispatch({ type: "profile", patch: { mediaKit: storedKit(next) } })` (`useKitChange`, `status-panel.tsx`): one undo
  step.

## Privacy line

1. **SQL** (`supabase/migrations/20261201100000_media_kit.sql`): `public_page()` removes `profile.mediaKit` unless `on`
   is the JSON boolean true, the page is not paused and no `hide_block` decision for `profile.mediaKit` is in force.
   pgTAP: `supabase/tests/media_kit.test.sql`. **Go-live blocker:** this migration reaches production before real
   accounts do (ADR 0095, "Before real accounts go live").
2. **TypeScript** (`features/creator/public-page.ts`): `toPublicPage` drops a kit that is not on. Never the only line.
3. **Moderation:** the team hides a kit like a block, target id `profile.mediaKit` (`MEDIA_KIT_TARGET`,
   `features/moderation/types.ts`); `pageSchema` refuses block ids that start with `profile.`. The creator's dashboard
   reads the decision from `my_moderation()` (`features/app/media-kit/moderation.ts`).
4. **Cache:** `creatorPaths` names `/u/<n>/media-kit` and its card; the account store drops them after a
   saved change visitors can see (`features/account/visitor-news.ts`), an undo included. Demo accounts send nothing.

## Routes

| Address | File | Notes |
|---|---|---|
| `/<username>/media-kit` | `app/u/[username]/media-kit/page.tsx` (the proxy rewrites; `lib/creator-path.ts`) | `revalidate = 60`, `public` mode, a 404 when off, paused or hidden, `noindex, nofollow`, canonical `kitUrl`, the page's language |
| `/<username>/kit`, `/presse`, … | `creatorRedirect` | the six `MEDIA_KIT_ALIASES`: a permanent redirect; reserved as project addresses |
| `/<locale>/p/<slug>/media-kit` | `app/[locale]/p/[slug]/media-kit/page.tsx` | static params for the code's prepared and example pages whose kit is on, a page from the database (ADR 0141) on request; `preview` mode for a page prepared for a person |
| card | `opengraph-image.tsx` beside each page, `/u`'s kept a minute and dropped with the page (skill `linkyo-share-images`); `features/media-kit/card.ts`, `features/share/og-card.tsx` | at most three figures as the kit writes them, never a total; card files import server code only |
| `/app/media-kit` | `app/[locale]/app/(shell)/media-kit/page.tsx` | the editor; passes `kitMessages` (the kit's words in all three languages) |
| `/app/preview/media-kit` | `app/[locale]/app/preview/media-kit/page.tsx` | the owner's full view, `public` mode, outside the shell |

Not-found pages read nothing from the request (a `getLocale()` there turns the route dynamic): they pass every
language's two lines to `KitNotFound` (`features/creator/kit-not-found.tsx`, loaded lazily).

**Budgets (ADR 0008):** both kit routes are in `CREATOR_ROUTES` (35 KB of page code); the main pages gain no script
(the footer link is server HTML); the dashboard loads the renderer through `next/dynamic`. Check with
`pnpm --filter @linkyo/web build && node apps/web/scripts/check-route-budgets.mjs`.

## The renderer (`features/media-kit/`)

- `view.ts` (`kitView`) decides what shows, in which order and numbering, without words or markup; the page draws
  exactly that. `page.tsx` (`MediaKitPage`) is isomorphic: hooks of next-intl and server HTML, no Linkyo component
  (console guard rule 6: only `cn` and `Icon` from `@linkyo/ui`), creator classes only.
- **Modes:** `public` (brands: empty parts left out, the creator's disclaimer), `preview` (a page prepared for a person:
  one "still to add" panel, Linkyo's prepared disclaimer), `owner` (the dashboard's aside: dashed placeholders where a
  part is empty; with `inDashboard` the main landmark is a plain box, section ids are left out, heading ids are
  `mkp-*`, no style is emitted, no Share, the way back is plain text). Section ids `reach`, `audience`,
  `collaborations`, `work`, `testimonials`, `services`, `contact`; heading ids `mk-*`; the editor's anchors are `kit-*`.
- **Words:** `mediaKit.*`, rendered on the server, never in the `creator` or `site` client groups
  (`client-messages.test.ts`). Figures: `format.ts` (`compactParts`: exact below 10,000, "83.1K", German "83,1 Tsd." and
  "1 Mio.", Arabic with Latin digits), `dates.ts` (`fmtLocale`, `kitDate`, Berlin days).
- **Contact:** `enquiry.ts` (`mailto:` with subject and body in the page's language, CRLF, under 2,000 characters);
  the address as text with the copy button. No form.

## Print and paper

- `print:` classes only, never container queries for paper (the A4 type area is barely wider than `layout.prose`).
- `paper.ts` (`paperStyle`): `@page` A4 with `tokens.print.margin`, the running footer in the margin boxes (address
  and "1 / 2", swapped in Arabic, Chromium 131+), and on dark or vivid templates the paper palette of the template's own
  hue, every variable `!important` (the theme is inline on the root). `print-exact` only on the audience bars and the
  availability chip.
- "Save as PDF" (`print-button.tsx`, `print-island.tsx`): eager pictures (3 s at most), fonts ready, `print()`, and an
  in-app fallback ("This app can't save PDFs", Copy link) when no `beforeprint` follows. Hidden in Linkyo's iPhone app.
- Lengths: Elijah's kit on one A4 page in de, en and ar (`e2e/media-kit-app.spec.ts` counts the PDF's pages: two at
  most); `sampleKitPage()` at every limit on three pages or fewer under all 17 templates (measured by hand for P4 and the
  design pass, by injecting the sample's server markup into the built kit route; ADR 0095).

## The dashboard's editor (`features/app/media-kit/`)

- A rail place on laptops (with a section panel: status, introduction, reach, audience, collaborations, work, services,
  contact), a pushed screen on phones reached from Home, Settings › Your page and ⌘K (`kit-door.tsx`, `nav.tsx`,
  `command-palette.tsx`). Console palette (ADR 0062): semantic classes only.
- Parts: `status-panel.tsx` (switch gated by `kitReadiness`, the team's decision, freshness, "What brands look for",
  imprint, address and sharing, the footer link and "Add a button"), `intro-group.tsx`, `reach-list.tsx` +
  `reach-sheet.tsx` + `update-numbers-sheet.tsx`, `audience-panel.tsx` + `audience-sheet.tsx`, `collabs-list.tsx` +
  `collab-sheet.tsx`, `work-list.tsx` + `work-sheet.tsx` (`work-choices.ts` asks `kitWork` what can be a tile),
  `offer-list.tsx` + `offer-sheet.tsx`, `quotes-row.tsx`, `contact-group.tsx`.
- Below `lg` the editor starts with an overview of its eight parts (`overview.tsx`; done or open from `parts-done.ts`, in words
  and shape). Finished parts are folded; a tap there, or an address with the part's id, opens one for the visit. "Stimmen", the
  address and "Auf deiner Seite" never fold, and laptops keep every part open (ADR 0135).
- Sheets use `KitSheet` (`kit-sheet.tsx`: discard question, the kit beside it, error summary, first invalid field
  focused, Enter saves) and show their draft live (`useKitDraft` → `setProfileDraft`). The six are one file, `sheets.tsx`,
  which `sheets-lazy.tsx` fetches once the screen stands (`../sheet-file.ts`, ADR 0137); a new sheet joins `OpenKitSheet` and
  `sheets.tsx`, never the screen's own imports. Lists use `KitItemRow` and
  `useKitEntries` (`kit-list.tsx`: ⋯ menu to move and remove, Undo in the toast). A move is announced
  (`useAnnounceMove`, the page editor's words); a removal through the ⋯ menu moves focus on (`focusAfterRemoval`);
  a row's ⋯ is named so that two rows never share a name (accounts: handle and platform). Every kit row (accounts
  too) is built from `kitRow` (`kit-list.tsx`): the `li` is a container, and on a row under `preview-compact` (a 320 px
  phone) the value moves under the words; a handle or a title is never truncated. A `Segmented` in a kit sheet takes
  `SEGMENTS_FILL` (`kit-sheet.tsx`): the row's width on phones, a long label wrapping inside its segment.
- Typed values are read, never guessed (`parse-count.ts`): counts ("83.1K", "83.117", Arabic digits; "83.1" and, with a
  unit, a three-digit fraction such as "1.500 Tsd." refused),
  amounts, shares (tenths, 0–100), years (1950–2100). Checks in `validate-kit.ts` (the schema's problems through
  `zodFieldErrors`; keys `mediaKit.*` resolve under `app.mediaKit.errors`).
- The preview speaks the **page's** language: `KitWords` nests a provider with `kitMessages`. A word the renderer starts
  reading joins `KIT_MESSAGE_PATHS` (`kit-messages.ts`); `kit-preview.test.ts` fails on any MISSING_MESSAGE. A dashboard
  sentence that quotes the kit wraps its words in a `<page>` tag and draws them with `pagePart` (`t.rich`): the page's
  `lang` and `dir` (WCAG 3.1.2). A preview that follows typing ("Shown as …") is a field's `note`, never its live
  message.

## Checklists

**A platform** (an account type in the reach):
1. `MEDIA_KIT_PLATFORMS` in `packages/blocks/src/rules.ts` (it must be a `PLATFORMS` id with a glyph in
   `features/directions/shared/platforms.tsx`); `defaultMetric` if it counts something other than followers.
2. `handleFromUrl` (`src/media-kit.ts`) when its profile addresses have their own shape; a test in
   `packages/blocks/test/media-kit.test.ts`. It gives "@name" exactly where the sheet would, and never an "@" before
   an id or an old-style name (a YouTube channel id or /c/ name, a Bluesky DID): that handle may not exist.
3. `AT_PLATFORMS` in `features/app/media-kit/validate-kit.ts` when its handles start with "@", and `PLATFORM_IDS`
   when the platform also has ids that are not handles. The sheet adds the "@" only to a typed name; a handle an
   account came with (`ReachDraft.origin`) stays as it is.
4. `KIT_PLATFORM_NAMES` in `features/media-kit/card.ts` (`card.test.ts` holds it equal to `platformName`).
5. Nothing in SQL: the whole kit is stripped or kept.

**A metric** (what an account counts, or a second number):
1. `MEDIA_KIT_METRICS` or `MEDIA_KIT_EXTRAS` (`rules.ts`); the schema reads them.
2. Words in de, en and ar: `mediaKit.metric.*` and `mediaKit.metricName.*` (or `mediaKit.extra.*`), and
   `app.mediaKit.reach.metrics.*` (or `.extras.*`). The dashboard's German words match the page's ("Abonnenten",
   "monatliche Hörer").
3. `parity.test.ts`, `render.test.ts`, the card's test.

**A section** (a new part of the kit):
1. The field in `mediaKitSchema` (tolerant: `.optional().catch(undefined)` or `lenientList`), its limit in
   `MEDIA_KIT_LIMITS`, its stored form in `storedKit`; tests in `schema-media-kit.test.ts` and `media-kit.test.ts`.
2. `KIT_SECTIONS` and `KIT_FILL` in `view.ts` (order, title, placeholder; the invite panel names it), `kitView`, and
   `kitChecklist` if brands look for it.
3. A component in `features/media-kit/` with its `print:` classes, `print:break-inside-avoid` on its items; the
   section ids and heading ids follow from `section.tsx`.
4. `sample.ts` at the new limits; `GOLDEN=write pnpm --filter @linkyo/web exec vitest run
   src/features/media-kit/kit-golden.test.ts` once, then stable; the poster markup golden must stay unchanged.
5. The words: `mediaKit.*` and `app.mediaKit.*` in de, en and ar; `KIT_MESSAGE_PATHS` if it reads another namespace.
6. The editor: a group with its `NAV_ANCHORS.kit*` anchor (`routes.ts`), its panel item (`nav.tsx`), its `KitFocus`
   section (`kit-words.tsx`), its sheet on `KitSheet`; the e2e case in `e2e/media-kit-editor-app.spec.ts`.
7. Print: Elijah's kit still within two pages (`e2e/media-kit-app.spec.ts`), and the sample kit at the new limits on
   three pages or fewer under every template, measured as ADR 0095 describes.

**A language:**
1. Every `mediaKit.*` and `app.mediaKit.*` key (parity), the enquiry's subject and body, the units word.
2. `fmtLocale` and `dateLocale` (`dates.ts`): Latin digits for a script with its own digits; `compactParts` if its
   compact notation does not shorten thousands (German's case).
3. Right to left: `paperStyle` swaps the margin boxes; the card sets words through `RtlText`; check the age ranges and
   handles in screenshots.
4. `kitMessages` loads every routing locale by itself; `kit-preview.test.ts` covers the new pairs.

## Tests to run

- `pnpm --filter @linkyo/blocks test` (schema, rules, derived data).
- `pnpm --filter @linkyo/web exec vitest run src/features/media-kit src/features/app/media-kit src/features/creator
  src/features/share src/messages src/i18n src/features/directions/poster/markup-golden.test.ts`.
- `pnpm db:test` after SQL changes (`media_kit.test.sql`, with `public_pages` and `reports` unchanged).
- Playwright (demo build): `e2e/media-kit-app.spec.ts`, `e2e/media-kit-editor-app.spec.ts`; for the way in and privacy
  also `creator-privacy-app`, `focus-not-obscured-app`, `icons-rtl-app`, `portfolio-perf-app`, `creator-trust-app`, and
  the `/u` kit in `stub-app.spec.ts` on a real-accounts build.
- Look at it: 390 and 1440 in de and ar, the print emulation, a PDF; the dashboard in light and dark.
- Before a release: the manual print check in ADR 0095 (real Chrome dialog, default margins, "Headers and footers" on,
  en and ar).
