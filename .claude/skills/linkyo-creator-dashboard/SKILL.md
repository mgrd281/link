---
name: linkyo-creator-dashboard
description: How Linkyo's creator dashboard (/[locale]/app/*) is built and how to change it safely - the black-and-grey console palette, screen anatomy (Screen, Panel, ListGroup, sheets), the tab bar and the rail with its section panel, laptop widths, Arbeiten, demo vs real, toasts, button shapes and the places a new block type must be added. Use when touching apps/web/src/features/app/**, app/[locale]/app/**, a dashboard screen or pane, the template picker, or the app.* messages.
---

# Linkyo creator dashboard

The dashboard is where a creator builds their page: Home, Page (with Arbeiten), Design, Stats,
Invite and Settings. It is phone first and must feel like a modern desktop app on a laptop
([ADR 0063](../../../docs/DECISIONS/0063-two-level-sidebar.md), its width rule superseded by the
"dashboard on laptops" decision, `docs/DECISIONS/*dashboard-on-laptops*`).

## Palette: black and grey (ADR 0062)

- The shell's root carries `data-console="frame"`; the same semantic classes (`bg-primary`,
  `text-link`, `bg-selected`, `bg-tinted`, `bg-canvas-muted`, …) resolve to the console palette, in
  sheets, menus and toasts too. Never palette or tint classes (`teal-*`, `gray-*`, `tint-*`, `white`,
  `ink`) under `features/app`, and no `data-theme`. Exceptions: the phone bezel (`bg-ink`) and the QR
  code on paper.
- Links are body coloured, bold and carry an icon (chevron, arrow, eye); they hover with
  `hover:text-link-hover`. Never `text-link` with `hover:text-fg`, and no links inside running text
  (no `t.rich()` mapping to `<Link>`).
- The creator preview reads only `--creator-*`. The template picker is dashboard chrome around it
  (an allowed exception in the guard).
- Guards: `features/app/console-guard.test.ts` (static), `e2e/console-theme-app.spec.ts` (computed
  colours). The team area (`/admin`) stays teal and never gets `data-console`.

## Screen anatomy

- `Screen` (`features/app/screen.tsx`): title, optional `lead`, `actions` (UndoRedo, PreviewButton),
  `preview` (the live page beside it from `desk`), `wide` (content width), `back` (a pushed pane). In
  the shell: an iOS large title on phones, a sticky 64 px toolbar on wide screens. The team area takes `Screen`, `Panel`,
  `ColumnGroups` and `BackLink` from `features/app/plain-screen.tsx`, which brings no preview and no publishing.
- Surfaces: `Panel` (a card; grouped fill, outlined only on wide screens), `ListGroup` + `ListRow`
  (iOS grouped lists: tile, title, subtitle, value, chevron), `Sheet` (`@linkyo/ui`, moved from
  `features/app/sheet.tsx` in ADR 0127 D2.2; pass `onDragClose={haptic}` from `@/lib/haptics`) with
  Abbrechen/Speichern (Cancel/Save) in its footer and a short confirm in the navigation row on phones.
  `Tabs` comes from `@linkyo/ui` too (Segmented's track, one panel fade).
- No shadows, no underlines, tokens only (skill `linkyo-design-tokens`).

## Navigation

- Routes live in one table, `features/app/routes.ts`: title key, tab, parent (where "back" leads)
  and section (the rail place). A new screen: add it there, add `app/[locale]/app/(shell)/<x>/page.tsx`
  (metadata title from messages), extend `routes.test.ts`.
- **Phone tab bar** (`shell.tsx`): Home, Page, Add, Design, Stats. Pushed screens (Settings, its panes,
  Invite) mark no tab (`markedTab`). The chosen tab: tint, `icon.stroke-strong` (2.25) and a semibold
  label, never colour alone. A second view of a tab (Arbeiten under Page) keeps the tab chosen with
  `aria-current="true"`; tapping the tab there opens the tab's own screen.
  The bar grows with large text: what keeps clear of it reads `var(--tabbar-height, var(--spacing-16))`, never 64 px.
- **Rail** (`nav.tsx`, `lg` up): symbol, Add, the places (Home, Page, Design, Stats, Buchungen only in a build with
  bookings on, Media kit, Invite), Team area and Settings, View my page, the save status and the fold toggle. A new
  place goes into `PLACES` (nav.tsx), `SPLASH_NAV` (gate.tsx, so the loading frame does not jump),
  `SectionKey`/`SECTION_HREF` and `ROUTES` (routes.ts), the palette (`command-palette.tsx`, with
  `app.palette.words.*` in three languages) and `app.nav.*`/`app.meta.*`.
- **Section panel**: only for places with four or more parts or panes of their own
  (`hasSectionPanel`: Stats while it counts, Buchungen, Media kit, Invite, Settings). Home, Page and Design have
  none; there the rail shows the save status and no fold toggle. Panel items are anchors (`NAV_ANCHORS`, focusable
  targets) or routes (Settings panes). A `#hash` jump works on every screen (`useJumpToHash`).

- **Ways out of the dashboard** to the team area and to `/checkout/*` are document links: `fullLoad` on `ListRow` and
  the rail's links, `DocumentLink` (`components/document-link.tsx`) elsewhere; `document-link.test.tsx` finds one that
  is not. The browser then asks about words that are not saved yet, while the dashboard still stands. A page under the
  enforced policy keeps it while people go on inside the site; what a page needs from another host must be allowed where
  they came from, too, or the page loads itself anew (`OwnDocument`). (ADR 0138)

## Home: one notice at a time (ADR 0135)

- `home-screen.tsx`: the notice slot, NextStep, the offers, then the cards. `home/notice-order.ts` is the whole order (proposal,
  a request that lapses within two hours, a prepared page, unpublished changes); each has its card in `home/home-notices.tsx`,
  built from `home/notice.tsx`. A new notice joins both, never a card of its own above the step. NextStep's button starts above
  y = 400 at 390 × 844 with any notice (`e2e/home-notices-app.spec.ts`); if one is over, shorten the notice's words.
- The two offers (`home/offers.tsx`: manual publishing, then the app) stand under the step and wait while there is a notice.
- The step "Design wählen" is done by a look of one's own, or by a choice (`home/look-chosen.ts`, per account on this device):
  any tap in Design, a tap on a look in the welcome flow, or its look step passed. A radio that is on fires no `change`, so
  those radios take `components/radio-tap.ts` (a click, and Space or Enter on the one that is on). The stored theme cannot tell
  a chosen Nocturne from the preset; the page's kind can where it brought another look (`home/progress.ts`), on every device.
- **Places for what comes late.** The bookings' part of Home comes with a file and a read of its own (`home/booking-home.tsx`).
  `home/booking-places.ts` holds its places from the first drawing, by what stood there at the last visit on this device
  (`linkyo.app.homeBookings.<account>`: a step, two heights, a time; never a name or a booking). Where the answer is another
  one, `Steady` (`home/steady.ts`) lets the cards glide, or fade in their new place with reduced motion. Anything else that
  joins Home late needs a place of its size too; `e2e/home-steady-app.spec.ts` counts the shifts.

## What a screen loads first (ADR 0137)

Home, the editor, Design, Settings, the media kit and Buchungen have limits (`scripts/check-route-budgets.mjs`), Home's a tight
one. `features/app/first-load.test.ts` names the import that brings Zod or the list of pictures into any screen:

- **No Zod.** Checks while somebody types are plain functions in `page-rules.ts` (the addresses of project pages, how many blocks
  and bytes a page holds, the sheets' error keys through `zodFieldErrors`), `isEmail` in `src/lib/is-email.ts`. The check against
  the schema is `validateBlock` in `validate.ts`; only what loads later imports it (the edit sheets, the AI plan).
- **A large sheet is a file of its own** through `sheet-file.ts`: the blocks' two sheets with every field they have (`sheets.tsx`,
  asked for through `sheets-lazy.tsx`), `profile-sheet-lazy.tsx`, `media-kit/sheets-lazy.tsx`, `bookings/setup-sheet-lazy.tsx`.
  `sheetFile(() => import(…))`, `useSheetFile` where it opens, `useSheetAhead` on a screen whose button opens it. The file is
  fetched once the page stands and the browser is idle (not with data saving on). A press before that waits. Another press,
  writing in a field, Escape and the key for the list of shortcuts give the sheet up; a focus that only goes back to its field
  does not. A file that does not come is a toast and a failure report, and the next press asks again. Never `next/dynamic` or
  `lazy` for something that opens over a form: a file that is refused there takes the whole view with it, what was typed included.
- **The page in the phone** is `previewFile` in `preview.tsx`: the frame (`phone-frame.tsx`) stands at once, the renderer and its
  effects (`preview-renderer.tsx`, `media-kit/kit-preview-renderer.tsx`) come in a file of their own. A refused file leaves words
  and "Noch einmal" in the phone; a page that fails while it is drawn is caught there (`preview-boundary.tsx`).
- **Pictures** through `useOwnerPicture` (`next/image`), `useOwnerPictureSrc` (`<img>`) or `ownerPictureFile` (canvas) of
  `owner-picture.ts`. Never import `directions/shared/media.ts`, the list of Linkyo's own pictures, into a screen.
- What only another screen needs gets a module of its own (`undo-redo.tsx`, `directions/editor/block-title.ts`), and a lazy
  chunk gets shared components as props (ADR 0104).

## Widths on laptops and tablets

- Single column: `max-w-prose lg:max-w-column-wide` (840 px from `lg`) only for screens not listed below. Screens that have the
  room (`grow`: Page, Arbeiten, Design, Settings and every Settings pane; the list is `isGrownPath` in `routes.ts`, which the
  loading frame reads too) take `layout.content` from `lg`, so they start at Home's edge and leave no dead gutters at 1920.
  Settings and the form panes (Seitenadresse, Impressum, Sichtbarkeit) stand in two columns there (`ColumnGroups`): the form, and
  beside it its help article or previews, so no field gets wider than a form should be. A `wide` screen beside the section panel
  (Statistik, Einladen) may take `layout.content-wide` from 2xl (it reaches the window's end at 1920). Home and Invite: `wide`
  (`layout.content`) with two columns: Home from a container of 640 px (`@prose:columns-2`, so on tablets too), Invite from
  `column-wide` (`@container` + `@column-wide:columns-2`; `ColumnGroups` in `plain-screen.tsx` does it for independent groups, as
  Plan and Konto use it). CSS columns keep the phone's order for reading and focus; put `break-before-column` on the item that
  starts the second column, `break-inside-avoid` on items.
- **Tablets (ADR 0135):** Page, Arbeiten and Design pass `preview="tablet"`: the live page stands beside them from `md`
  (`SIDE_PREVIEW_QUERY` in `use-media-query.ts`; not on a window of 480 px or less in height), Home, Settings and the media
  kit from `desk`. Inside those three the columns follow the room (`@creator:`, `@prose:`), never the window (`sm:`).
- Arbeiten's covers (beside the page two across up to 1200 px): two across on a phone, three from a 560 px room, from 640 px up to four across
  that stretch to fill the row when there are fewer (never past `--work-tile-max`, 352 px). A card is a
  flex column and its arrows sit at its foot (`mt-auto`), so a row shows them on one line.
- Beside the panel a column starts at the panel's edge (x = 288, folded 104); without a panel it is
  centred. `ShellChrome.panel` tells `Screen` which.
- Check at 390, 768, 1024, 1440 and 1920: at 1920 the main column is at least 760 px, or Home is two columns. The team area's
  screens (the `Screen` of `plain-screen.tsx`) do not change with these rules.

## Visibility, help, the palette (Stage 4, WP4.5)

- **Settings › Sichtbarkeit** (`settings/visibility-screen.tsx`): `profile.visibility` in the page document
  (`paused`, `search`, `title` ≤ 60, `description` ≤ 160; only what differs from the default is stored). It is a
  setting, not content: `siteReducer`'s `replace` keeps it, so a draft or import never unpauses a page. The public
  side (`features/creator/visibility.ts`, `paused-page.tsx`): a paused page keeps only name and photo, renders a
  calm offline page with `noindex` and no counter; search off is `noindex, nofollow`; the texts feed the metadata
  and the OG card.
- **Every saved change a visitor can see drops the cached page, projects, kit and cards**
  (`features/account/visitor-news.ts`): the real accounts' store tells `/api/account/revalidate` after three quiet
  seconds, a switch and a hidden tab at once. No screen sends a refresh of its own; one that is about to show the way to
  the public page calls `accountStore.refreshPublic()` first (the welcome flow, "View my page").
  `revalidateCreatorPages` drops everything again 6 s later (`DRAWN`), for every route that calls it: a card being drawn
  during the change had read the page before it, and is kept only after the first drop.
- **Settings' order** is one list, `SETTINGS_PANES` (`routes.ts`; `settingsPanes(publishing)`): plan, address, legal, visibility,
  publishing, account. The panel, the palette and `settings-screen.tsx` read it. On a laptop the screen leaves out the rows the
  panel or the rail has (`lg:hidden lg:nav-folded:…`), except a value that needs attention. Every row says its state.
- **The QR code on computers (ADR 0101):** `profile.visibility.desktopQr` (`false` = off, absent = on; only `false`
  is stored by `storedVisibility`; a live setting under manual publishing). Its group "Auf Computern"
  (`visibility-computers`) comes after the card preview: the switch `visibility-desktop-qr` through the pane's
  `set()` (one undo step), a footer note picked demo → paused → the template's `desktopQrFit`, plus "applies at once"
  under manual publishing (`desktopQrNoteKeys`), and a `PreviewFrame` (only while on and not paused,
  `desktopQrPreviewState`) with `DesktopQrPreview` (`desktop-qr-lazy.tsx`, `next/dynamic` with `ssr: false`, so the encoder
  and the view join no first load). The preview and the owner's box in "View my page" (`OwnerDesktopQr` inside
  `OwnerPreview`, before its spacer, decided by `ownerDesktopQr` with `useMyModeration`, which asks `my_moderation()`
  only while `ownerDesktopQrPossible`) speak the **page's**
  language: their routes pass `qrMessages` (`loadDesktopQrMessages`, `DESKTOP_QR_MESSAGE_PATHS`, as `kitMessages`)
  and `desktop-qr-inner.tsx` nests the provider; `desktop-qr-preview.test.ts` fails on any MISSING_MESSAGE. Their
  codes carry no `?src=qr` (`previewQrValue`; the demo's leads to Linkyo's start page). The address helpers live in
  `lib/desktop-qr-url.ts`, not `page-url.ts`, which is in the dashboard's first load.
- **"Mit Linkyo gemacht" (ADR 0121):** `profile.visibility.credit` (`false` = hidden, only `false` stored; a live
  setting). Its group "Fußzeile" (`CreditGroup`, `visibility-footer`) is the last one: everyone sees the switch
  `visibility-credit`; `creditSwitch(plan, stored)` locks it on Free (`SwitchListRow locked`: `aria-disabled`, still
  focusable, a press does nothing) with a note that names Pro and a standalone link to `/app/settings/plan` (in app
  mode the note and link say nothing about Pro, `appMode.visibility.creditFree`). Visitors: `public_page()` adds
  `hideCredit` only while `has_pro()`; renderers take a `credit` prop and `creditShown()` (`shared/footer-links.ts`)
  drops only the credit, never Impressum, Datenschutz or "Melden". The dashboard's previews follow the stored switch.
- **Settings › Versionen (ADR 0120):** `/app/settings/versions` (`features/app/versions/`, a route of its own, so
  nothing of it joins the first load; a Settings pane in `SETTINGS_PANES`, a row after Sichtbarkeit, the palette's
  `versions`). Lists the page's earlier versions (real: `site_versions` through RLS, newest 30; demo:
  `linkyo.demo.v1`'s `versions`, read and written by `versions.ts`, never by the first-load store beyond its save),
  opens one in a sheet with the dashboard's renderer (inert), and restores it after a `ConfirmDialog` into the working
  copy: `flush()`, the page as it is now kept as a version (`keep_my_page_version()` / `keepDemoVersion`), then one
  `replace` (`restoredDoc`: settings, address, verified and live status stay as now), so it is one undo step, autosaved
  and waits for "Veröffentlichen" under manual publishing.
- **Settings › KI-Assistenten (ADR 0126):** `/app/settings/assistants` (`features/app/assistants/`, a route of its
  own; a Settings pane in `SETTINGS_PANES` after Versionen, a row in "Deine Seite", the palette's `assistants` with
  the `Bot` icon). The page reads the server switch (`mcpEnabled()`, `LINKYO_MCP`) and the address to show; off: one
  row "Kommt bald". It shows the MCP address (`dir="ltr"`, copy button), three generic steps, what an assistant may
  do and never does, the connections (real: `mcp_grants` through RLS; each a row that opens a `ConfirmDialog`, then
  `revoke_my_mcp_grant`) and the waiting suggestions (`mcp_suggestions`, each a link to the review). The demo shows a
  sample assistant marked as one and nothing to end. Two full-screen tasks outside the shell, each with its own
  `data-console="frame"` header: the consent screen `/app/connect/[id]` (`connect-screen.tsx`: the client's name in
  `<bdi>` with the warning that Linkyo did not check it, Allow and Deny posted with the creator's bearer and the nonce
  the GET handed out; never framed, `next.config.ts`) and the review `/app/suggestions/[id]` (`suggestion-screen.tsx`:
  each change with a box, before and after in `DraftPhone`, Apply as one `replace` through `withSettings`, then the
  editor's autosave; under manual publishing it waits for "Veröffentlichen"; Discard after a question). Names an
  assistant gave itself are untrusted: `<bdi>` in markup, `isolate()` (FSI…PDI) in plain strings such as toasts and
  dialog titles. Messages with `<bdi>` are read with `t.rich(key, bdi)` (`assistants-messages.test.ts`). Both pages
  import their screen from one client entry, `assistants/task-screens.tsx`: with an entry each, Turbopack regrouped the
  chunks all dashboard routes share and `/[locale]/app` grew by 373 B for 30 B of code (ADR 0126, "Budgets"). A new
  full-screen task can do the same: measure `/[locale]/app` with `check-route-budgets.mjs` before and after.
  **Part of Pro (ADR 0144):** the pane asks `my_mcp_pro()` and shows `ProNote`; the consent shows `NeedsPro` (checkout and
  back through `?connect=`, `?paid=1` looks again) in place of Allow. In app mode neither says "Pro". The consent and the
  review open before the welcome flow (`assistants/before-welcome.ts`, read by `gate.tsx` and the sign-in pages); applying
  on an account that is not set up goes to `/app/welcome?from=ai`. Add no other address to that list without an ADR.
- **Help:** link to articles with `helpLink(locale, slug)` (`routes.ts`, from `helpHref`), same tab. `helpFor`
  maps a screen to its article (the rail's "?"); `HelpLink` / `HelpGroup` (`help-link.tsx`) on the screens.
- **⌘K palette** (`command-palette.tsx`, lazy, kit `CommandPalette`): screens, the Add entries (`openAdd({ pick })`
  opens the sheet at a type's form) and the page's blocks. The shell owns the keys (`keys.ts`: ⌘ on Apple,
  Ctrl elsewhere, by key position too) and the phone's top-bar search button; "?" opens `ShortcutsSheet`. A new
  shortcut must be listed in `keys.ts` `SHORTCUTS` and `app.shortcuts.items`. None of it in app mode (ADR 0087).
- **Add-sheet search:** `add-search.ts` (`addMenu`, `searchText` folds case, accents and Arabic spellings). A new
  entry needs `app.add.keywords.<type>` in de, en and ar (`add-search.test.ts` fails without them).

## Template picker and previews

- `features/directions/poster/template-picker.tsx`: real first screens from
  `template-previews.ts` (WebP in `src/assets/templates`, captured with
  `node scripts/capture-example-shots.mjs templates` against a running build, from the Poster
  prototype with the fictional sample, never a real person's page), in German, English and Arabic (`templatePreview(id, locale)`).
  A row on phones, a grid of 3–5 on laptops (five from a room of `column-wide`), "Alle · Portfolio" from the tokens' `use`.
  Design passes `capped`: two rows of smaller cards, four or six across, the chosen one first, and a button for the rest. The chosen card is centred in the row on phones;
  the grid never scrolls the page (it moved by 472 px at 1440 and put the title and the filter under
  the bar): a card below the window stays there, marked by its frame, tick and fill.
  `order` (the welcome flow) puts a kind's starter and suggestions first.
- A new template: capture it (`template:<id>`, `template:<id>:en`, `template:<id>:ar`), add its imports, run `template-previews.test.ts`.
- The live page on Design: a copy under the bar below `md`, the preview column from `md` (on a low window from `lg` the
  toolbar's preview button instead). The copy on a phone is a quarter of the screen at most
  (`25svh` with its padding) in a hairline frame (`PhoneFrame frame="hairline"`; the column and the
  full-screen preview keep the dark bezel), and `PhonePreview`'s `focus` brings the part being changed
  into view (the first button for colour and buttons, the page's name for fonts and a new look; the edit
  sheet's block does the same by itself). It carries `data-toast-avoid`: a toast never stands over it.

- **"Im Dunkelmodus dunkel zeigen"** (`design-screen.tsx`, ADR 0133): a `SwitchRow` under "Hintergrund", only beside "Hell" and
  only for a design it fits (`autoFits`). It stores `theme.mode: "auto"`; "Hell" stays pressed and the preview stays light, and
  another background or another look ends it. `e2e/auto-mode.spec.ts` opens it at 390 and 1440 px in de and ar.

## Arbeiten (`/app/work`)

- For portfolio kinds (`PORTFOLIO_KINDS`) and any page with a project (`showsWork`). "Inhalte |
  Arbeiten" (`PageViews`) sits at the top of both Page views.
- Covers with title, years, the next step (`nextStep()` from `@linkyo/blocks`, short words under
  `app.work.next`) and the pictures waiting for a description (`missingAlt`). Arrows swap a project
  with its neighbour (`swapProject`, one `replace` = one undo). The three ways to add
  (`AddWorkWays`): type it (edit sheet), from photos (picked in the tap), from a link (the Add sheet's
  `workLink` door, `OpenAddContext`). `WorkLayoutControl` writes `theme.projects` (also on Design).

## The media kit's editor (`/app/media-kit`, ADR 0095)

- **Place:** a rail place (`FileUser`) with a section panel on laptops (its parts in the kit's own order); on phones a
  pushed screen (`tab: null`, `parent: "origin"`: back leads to the tab it came from), reached from Home (a row once
  the page is ready or the kit was started), Settings › Your page (a row that says Public, On or Off: Public while
  `isKitOn`, On in the demo and on a paused page) and ⌘K (`kit-door.tsx`; Home's first load reads only `isKitOn` and
  `kitStale` from `@linkyo/blocks/rules` and `kitDate` from `features/media-kit/dates.ts`, not the kit's other
  modules; the doors cannot know the team's hide, which only the editor asks for). `grow`, so `ColumnGroups` stands it in two columns from `column-wide` (status, the ways
  in, the introduction and the reach; then the rest). The full how-to is the skill `linkyo-media-kit`.
- **Parts** (`features/app/media-kit/`): `status-panel.tsx` (the switch, gated by `kitReadiness`: off stays off and a
  `role="alert"` names what is missing with a button to each field; the team's hide from `my_moderation()`; the
  freshness note; "What brands look for"; the imprint row; the address with Copy, Share, QR and Open, only while
  brands can open the kit (`kitLive` in `kit-live.ts`: switched on, the page not paused, not hidden by the team); the
  footer link and "Add a button"), `intro-group.tsx` (intro, topics as chips, languages from a list,
  the headline switch), `reach-list.tsx` (rows with a ⋯ menu, add, take from the page, Update numbers),
  `reach-sheet.tsx` and `update-numbers-sheet.tsx`, `audience-panel.tsx` + `audience-sheet.tsx` (folded until facts
  are added; shares checked per group), `collabs-list.tsx` + `collab-sheet.tsx` (take from the page), `work-list.tsx` +
  `work-sheet.tsx` (a checklist of what `kitWork` can show, eight at most, numbered in the order chosen),
  `offer-list.tsx` + `offer-sheet.tsx` (currency and VAT rows once a price is shown), `quotes-row.tsx` (only while the
  page has a quotes section), `contact-group.tsx` (fields written on blur, Enter and when the screen is left). New
  sheets use `KitSheet` (`kit-sheet.tsx`: the `EditForm` pattern: discard dialog, `besidePreview`, error summary, first
  invalid field focused, Enter saves, Remove in the footer from `lg` and at the form's end on phones) and `useKitDraft`
  for the live preview; lists use `KitItemRow` and `useKitEntries` (`kit-list.tsx`).
- Every change is one `{type: "profile", patch: {mediaKit: storedKit(…)}}`: one undo step. Typed values are read by
  `parse-count.ts` (never guessed: "83.1" is refused, "83.1K" is 83,100; also amounts, shares in tenths and years) and
  checked by `validate-kit.ts` (`zodFieldErrors` from `page-rules.ts`; keys `mediaKit.*` resolve under
  `app.mediaKit.errors`). The kit's `Select` takes an `error` like a text field; `yearOf` lives in `year.ts`.
- **Preview:** `Screen`'s `previewAside` takes a `PreviewColumn` (`preview.tsx`; `PreviewAside` is the same column
  with the page, markup unchanged); `PreviewButton` takes `title` and `children` for phones. The kit's renderer loads
  through `next/dynamic` (never in the first load) and speaks the **page's** language: the route passes the kit's
  words in all three (`kitMessages`, `KIT_MESSAGE_PATHS`) and `KitWords` (`kit-words.tsx`) nests a provider. A word
  the kit starts reading must join `KIT_MESSAGE_PATHS`; `kit-preview.test.ts` fails on any MISSING_MESSAGE. Lines
  of the editor that quote the kit (the enquiry's subject, the footer link's words) use `PageWords` (a render prop
  under the kit's provider; only strings leave it). `createTranslator` is not used: it grew the next-intl chunk that
  every creator page shares.
- **Cache:** the account store tells the server of every saved change visitors can see (above).
- **Owner's full view:** `/app/preview/media-kit` (`owner-kit-screen.tsx`, outside the shell like View my page): the
  kit as brands see it (`mode="public"`, `share={false}`), with a grey `data-console="local"` bar (Done, Edit) that
  never prints. It prints the kit's address only while `kitLive`, once `useKitModeration()` has the team's answer.
- **Handles:** the reach sheet gives a typed name its "@" (`draftHandle`/`withAt` in `validate-kit.ts`), never a
  platform's id (a YouTube channel id, a Bluesky DID), and keeps the handle an account came with (`ReachDraft.origin`):
  "Take accounts from my page" names an old YouTube address by its bare name, and an "@" would invent a handle.
- `SwitchRow` has its own module, `features/app/switch-row.tsx` (with an `icon` it is a grouped list's row; import it from there, never through a screen);
  `ListRow` takes `external` (a new tab, with the arrow) and `id`; `FieldGroup`'s titled heading is a jump target like `ListGroup`'s.
- **Design pass:** the status's state is a `Badge` with a dot (success while it does what the switch says, warning
  while on but closed to brands, outline while off); notes inside a group are inset on every side when they open it
  (`first:pt-4`); a switch inside a `FieldGroup` is a hairline-topped row, never a framed `SwitchRow` inside the group's
  frame. A sheet's header action with no description keeps to the end of its line (`sheet.tsx`); the full-screen
  preview (`PreviewButton`) focuses the dialog itself on open, so the close button's tooltip does not open over it
  and one Escape closes it.

## Buchungen (`/app/bookings`, ADR 0110 §14, plan B6)

- **Off until live:** only in a build with `NEXT_PUBLIC_BOOKINGS=1` (`bookingsEnabled`). Without it `PLACES`,
  `SPLASH_NAV`, `ROUTES` and `isGrownPath` leave it out, `features/errors/gated-routes.ts` answers its four addresses
  with a real 404 (the layout's `notFound()` is the second line) and `i18n/client-messages.ts` drops `app.bookings`.
  The production shape lists the four panes and `POST /api/bookings/owner`.
- **One place, four panes** (`features/app/bookings/`): Übersicht (`/app/bookings`), Leistungen (`/services`),
  Zeiten (`/hours`), Optionen (`/options`). `place.tsx` draws the title, the tabs (every width) and a polite live
  region; `context.tsx` holds the state (`my_bookings_state()` on focus and every 2 minutes while visible, the
  "Neu" marks) and the sheets every pane opens (detail with the pushed Verschieben view, Buchung eintragen,
  Abwesenheit). The detail is the kit `Sheet`: a bottom sheet on phones and, from `lg`, its side panel at the end
  edge (still modal, over a scrim). ADR 0110 §14's pane beside the agenda is open (ADR 0110, Merge notes, B6).
- **Data:** every screen talks to `BookingsClient` (`types.ts`) only: `demo-client.ts` (a sample in this browser's
  storage, the database's rules, every e-mail "Wartet") or `real-client.ts` (the account's functions as the user; the
  actions that send mail through `POST /api/bookings/owner`, `features/bookings/server/owner.ts`, which runs the
  service-role functions with the account's id first). `read.ts` reads the database's answers field by field; a
  search travels in the RPC body only. Files (the CSV, a booking's `.ics`) leave through `saveFile` (`ui.ts`), which
  hands them to the iPhone app's bridge first (ADR 0087; `app-mode-guard.test.ts` fails on a download without it).
- **E-mails in the detail** (`ui.ts` `mailWord` and `canResend`, `look-icons.ts` `MAIL_LOOK`): each row of `my_booking_notifications`
  reads Wartet, Unterwegs (sent and taken by the mail service), Zugestellt, Nicht zustellbar, Fehlgeschlagen,
  "Nicht gesendet (zu spät)", Ersetzt or Unklar; `read.ts` keeps `unknown` (before, it fell back to `queued`). An
  unclear row says it cannot be told whether it went and asks the owner to check with the person (or their own inbox),
  and never offers "Erneut senden"; `canResend` mirrors `booking_owner_resend` (same sequence, an address, expiry
  ahead). No word names the provider, the outbox or a state code (`mail-state.test.ts`).
- **Reminders only while sent:** the place's layout reads `siteState().bookingReminders` at request time
  (`connection()` with real accounts; the demo stays static and off) and hands `reminders` to `BookingsProvider`.
  Off: Optionen has no reminder group and the detail hides `reminder` rows (`reminder-choice.ts` `shownMails`); on:
  `reminders-group.tsx` saves `reminderMinutes` (none, or one or two of the presets; `validReminders` mirrors SQL).
- **Optionen › Kalender** (`calendars-group.tsx`; anchor `#kalender`, where the e-mail about an unread calendar leads).
  Two directions, no account at Google or Microsoft: the creator's own bookings as a feed address
  (`webcal://…/api/booking-feed/<token>`), shown once after it is made or replaced and kept in component state only,
  and up to three calendars (`MAX_CALENDARS`) whose busy times block the booking times, each by its secret iCal address
  (`calendar-add-sheet.tsx`, a chunk of its own; `calendar-address.ts` checks what was pasted). Such an address is a
  password: never in a log, a toast, an `Error` or the browser's storage. `calendar-status.ts` decides what a row says;
  30 minutes without a good read is "unread", and the creator chooses whether times stay open or close then. The group
  stays away while the database has no calendars (`unavailable`). Tests: `bookings-calendars-app.spec.ts` (demo),
  `bookings-calendars-real-app.spec.ts` (`@real`).
- **Absagen** goes through `cancel.ts` `cancelBooking` only: one `POST /api/bookings/owner` per client and booking
  at a time (a second confirm joins the running one; the dialog does not open while it runs). The route takes no key
  for a cancel: `booking_owner_cancel` refuses a booking no longer live with `state` and writes nothing, so the state is
  the guard. A lost or refused answer is settled by reading the booking: cancelled by the owner means done (mailed when
  the visitor's `cancelled` row of this sequence exists); anything else is the error, and the sheet shows the booking
  as it now stands.
- **Budgets** (bookings add nothing to `/app`'s first load, each pane ≤ 420 KB; `/app`'s ratchet stands 2 % over what was measured
  and does not notice a kilobyte, so compare the numbers of `check-route-budgets.mjs --json` before and after): the place's layout
  must not import the account store, the site context's module or `routes.ts` statically: each re-cuts the dashboard's shared
  chunks and grows `/app`. `panes.ts` holds the addresses and `context.tsx` loads the store when the place opens. A form takes no
  schema of `@linkyo/blocks` (it brings Zod): `form.tsx` takes `@linkyo/blocks/detect` and `/rules`.
- **Look:** console greys only (`e2e/console-theme-app.spec.ts` fails on a palette or `tint-*` class there); status
  chips carry a glyph and a word (`status.tsx`); the week (`time-grid.tsx`) tells its kinds apart by fill step,
  `hatch` and words. Tests: `e2e/bookings-dashboard-app.spec.ts` (demo, SA-2/3/4, SA-7) and
  `e2e/bookings-dashboard-real-app.spec.ts` (`@real`), with the helpers in `e2e/bookings-dashboard.ts`.

## Manual publishing (ADR 0098)

- **State:** `PublishingProvider` (`features/app/publishing/publishing-context.tsx`, inside `SiteProvider`'s
  `EditorProvider`) derives `available`, `manual`, `unpublished`, `publishedAt` and `live` (what visitors see, from
  `shownPage` in `features/publishing/release.ts`) from the store's snapshot, and owns `busy` and the sheet. Read it
  with `usePublishing()`; never compare the page with the release yourself. A live setting (pause, search, the QR
  code on computers, the media kit's switch) is never an unpublished change; a new one joins the "always applies at
  once" lists (`app.publishing.setting.always`, `app.publishing.sheet.always`, `help.articles.veroeffentlichen`),
  which `messages/parity.test.ts` reads.
- **Actions:** publish, discard and the switch, with their toasts, are `usePublishActions()` in `actions.ts`, built on
  the provider's `ops` (one operation at a time, `now()`, `closeSheet`). Only the lazy sheet, Home's lazy offer
  (`publishing-intro-lazy.tsx`) and Settings' switch import it, so the dashboard's first load carries none of it;
  `publishing/boundaries.test.ts` guards each lazy edge. Keep new publishing code out of the provider unless the
  shell needs it on its first render.
- **Controls:** `PublishButton` (the phone bar's one slot, `BarSlot` in `shell.tsx`: a save error or an unsaved legal
  notice first, then the button while changes wait; the toolbar; the strip), `PublishPanel` (on Page, Arbeiten and
  Design in app mode; Home has its `ChangesNotice` in place of it), the save status "Gespeichert, nicht veröffentlicht" as a button.
  The button's and the panel's glyph is `icons.live`, never the arrow up; the bar has the word beside it from `md`. All are
  `aria-disabled` while busy, never `disabled`. Nothing can be published while a save failed, the page is too large or
  the legal notice waits for its save: every control reads that one answer, `usePublishBlock()` (`save-block.ts`,
  also the save status's first rule); the bar's slot then shows the save status, the toolbar's and the strip's
  buttons and Home's panel stay, `aria-disabled`, and say why (`app.save.<reason>`). A publish control that
  disappears while focused hands focus to the screen's title (`handOffFocus`).
- **The sheet** (`publish-sheet.tsx`) loads with `next/dynamic` on first open only: what changed (`diff.ts`, which,
  like `hasUnpublished`, leaves out blocks that are switched off on both sides), the note on what always applies at
  once, the preview row, discard and confirm. The preview row is a link, except on "View my page" itself, where it
  closes the sheet and shows "Mit Änderungen". With nothing left to publish, confirm and discard are both
  `aria-disabled`. Enter on the sheet confirms; it stays open only after `failed` or `tooMany`. On phones the confirm is in the navigation row and discard is a block
  button in the body; from `lg` the footer holds discard (`me-auto`), Cancel and Veröffentlichen.
- **Discard** asks first (`ConfirmDialog`), then replaces the working copy with `discardDoc` in one undo step; the
  toast offers Rückgängig. **Publish** flushes first; the toast follows `publishToastKind`, so "stale" never says
  "Veröffentlicht".
- **"View my page"** (`own-page-screen.tsx`) is the private preview: `PreviewStrip` with "Mit Änderungen | Live"
  (`?show=live`, written with `history.replaceState`, as the Design tabs are) and the Publish button.
- **Outside the frame** ("View my page" has no `data-console="frame"`): pass `console` to `Sheet`, `ConfirmDialog`
  and the `Toaster`, which put `data-console="local"` on themselves through `consoleSurface()` in `packages/ui`. That
  helper is the only place the marker may come from outside the shell; never pass `console` in the team console.
- **Settings › Veröffentlichen** (`/app/settings/publishing`, `settings/publishing-screen.tsx`; ADR 0135) has the switch
  (`ManualSwitch`, only while available and onboarded): switching off with private changes asks first. Without manual publishing
  the address is a 404 (`features/errors/gated-routes.ts`) and no list names it. Home offers it once to existing accounts, under
  the next step and only while there is no notice (`PublishingIntro`, remembered per account; hidden while busy). New accounts get it from the welcome flow's `finish()`
  (`startByDefault()`, `MANUAL_FOR_NEW_ACCOUNTS`). `startByDefault()` is busy from its start, so Home never offers
  the switch while the flow waits for its details; `rememberIntroDone` (in `intro-done.ts`, also called by the
  switch) keeps the offer gone. Home's wrapper (`publishing-intro-lazy.tsx`) decides from `useIntroDone()` and the
  provider whether the card will show, and shows the same card (`intro-card.tsx`, buttons `aria-disabled`) while the
  lazy chunk loads, so nothing on Home moves when it arrives.
- **Keep in mind:** the provider and `actions.ts` use `next/navigation` (`usePathname`, `useRouter`), never
  `@/i18n/navigation`, so `site-context.tsx` stays loadable in Node unit tests (the address already carries the
  language). On `/app/preview` the screen measures the owner's bar into `--owner-bar-h` while the bar stands at the
  top; `scroll-padding-top: calc(var(--owner-bar-h) + var(--spacing-2))` keeps the notes and a focused control clear
  of it, and the band under it (`data-console="local"`) takes `bg-surface` meanwhile.
- **Words:** Veröffentlichen, Änderungen, Vorschau, Live (`app.publishing`). Never "Entwurf": AI drafts own it.
- **Tests:** `e2e/publishing-app.spec.ts` (demo and `@real`). A spec that edits through the welcome flow and then
  checks the public page must publish first (or seed the account with `createRealAccount`, which has no release).

## Settings › Eigene Domain (ADR 0125)

- **A route of its own** (`/app/settings/domain`, `features/app/settings/domain-screen.tsx`): the pane, its client
  (`features/custom-domains/client.ts`) and the hostname rules load with it. The first load carries only its row in
  `routes.ts` (`ROUTES`, `SETTINGS_PANES`, `GROWN_PATHS`), the Settings row and the palette's icon (lazy palette).
  Never import `features/custom-domains/*` from a first-load module.
- **States:** loading, failed (retry), "kommt bald" (`available: false`), Free (one note and one row to the plan, no
  dialog; in the iPhone app `appOnly`, never the word "Pro"), Pro (the form), then the domain (state in plain words,
  "Jetzt prüfen" with a status region, the records until it is active and well, remove behind `ConfirmDialog console`),
  forwarding after Pro (active, so no records).
- **The demo is Free** and shows a sample marked "Beispiel" (`data-domain-sample`) that runs in the browser
  (`SAMPLE_API`): it must never call `/api/domains` and never offer "open" (the domain is made up).
- **Hostnames, record names and values** sit in `<bdi dir="ltr">`, `font-mono`, `wrap-anywhere`; copy buttons are
  `IconButton`s named after the record ("Copy the value of the TXT record") and sit in the value's `<dd>`: a `<dl>`'s
  `<div>` holds only its `<dt>` and `<dd>` (axe `definition-list`/`dlitem`). The state's badge follows the domain in
  the row's title, so at 320 px it wraps under a long domain instead of squeezing it.
- **Values inside sentences** (the example domain, the page's address, `https://`, `/`, `_linkyo.www`, the host) are
  in a `<bdi>` tag in de, en and ar and render through `t.rich` with the pane's `bdi`: a left-to-right inline block,
  so an Arabic sentence keeps its order and `www.your-name.com` moves to the next line whole instead of breaking at
  its hyphen. The field's error takes rich text (`TextField` `error` is a `ReactNode`); a toast's plain title isolates
  with U+2066 … U+2069 (`t.markup`). `src/messages/domain.test.ts` fails on a value outside the tag.
- **Words** are `app.domain.*` and `app.settings.panes.domain` (de, en, ar); `app.settings.plan.includes.domain` shows
  in the plan pane only while `domainsEnabled()`.
- **Tests:** `e2e/domains-app.spec.ts` (demo, de and ar, desktop and mobile, axe, `DOMAINS_SHOTS`) and
  `e2e/domains-real.spec.ts` (`@real`, desktop).

## Demo vs real

- `accountStore.demo` is the browser demo; real accounts run on Supabase. Stats: the demo shows
  sample numbers labelled as such; real accounts read their own counted numbers (`stats.ts`,
  `/api/collect`, ADR 0081, skill `linkyo-analytics`), and while the switch is off or the database
  has no statistics they keep the honest "kommt bald" state. Never invent numbers, dates or cities;
  never say "saved" when nothing was saved.
- The sign-up block (`newsletter`) reaches visitors only where it can take sign-ups (ADR 0122): always in the demo (a
  sample that sends nothing), and on real accounts once the fan list is on (`GET /api/fans/status`,
  `useFanListAvailable` in `features/app/fans/availability.ts`) and the legal notice is complete. Until then the Add
  sheet and ⌘K do not offer it, public pages drop it, and the editor's row says why (`signUpsState`: "Noch nicht
  sichtbar" while the list is off, `newsletterLegal` while only the legal notice is missing). Never read
  `accountStore.demo` alone for it.

- **Other devices:** Settings, Account ends every other session (`signOutOthers` of the account store; real accounts
  only). `signedOutHere` and `sessionGone` mean that this device is not signed in any more: a dialog says so before the
  page goes. Never report success there. Its way out is `logOut({ over: true })`: a session opened in another tab since
  stays.

## Pictures from other hosts (ADR 0138)

- A picture in the dashboard or the console comes from our own address: `remoteImageProps` for `next/image`,
  `useOwnerPictureSrc` for a plain `<img>`, `canvasImageSrc` for a canvas (another host's picture would lock it, and
  nothing could be saved). Never an `<img>` with a platform's address: somebody who signed in at `/login` carries that
  page's policy into the dashboard.
- Whether an address is another server's: `onAnotherServer` (`directions/shared/foreign-address.ts`), never a pattern of
  your own.
- An owner's own clip plays in the previews and never on the creator page (ADR 0024). The website, sign-in and the team
  area allow it (`media-src https:`), because a document that began there goes on into the dashboard as it is.

## Toasts

- A change with Undo passes `undoable: { before, latestOnly }`; `toast.settle` closes it when its
  change is undone or redone by any route, and toasts make room for open sheets
  (`--sheet-toast-start`). On wide screens they centre over the content column (`--toast-start` in
  `app/styles/dashboard.css`).
- On a phone a toast starts above the tab bar and takes the top, under the bar (`--toast-top`), when
  the bottom would cover the control just pressed or more controls than the top (`pickToastSide` in
  `packages/ui`), never a part marked `data-toast-avoid`. With a sheet open it stands above the sheet,
  which stops 64 px (and the notch) short of the top so the two never meet.
- Targets: the kit grows a small control to 44 px on touch with a `::before` (`pointer-fine:before:hidden`):
  `Button` md and sm, `IconButton`, `Switch` (46 × 46), the toast's Undo and close. A text link or a
  toggle of your own does the same (`before:-inset-y-3` for one line of text). `e2e/dashboard-polish.spec.ts`
  measures every control of Home, Page, Arbeiten, Design and Settings at 390 px by hit-testing.

## Sheets, focus and what cannot load (ADR 0135)

- Typed values are never thrown away without a word: a sheet with a form closes through the question of the edit sheet, in
  Buchungen with `useDiscard(dirty, onClose)` (`bookings/use-discard.tsx`); a draft on a pane outlives the pane (`useKeptDraft`).
- A button that stops working by its own press is `aria-disabled`, not `disabled`: it keeps the focus. A row that removes itself
  uses `useRowFocus` (`row-focus.ts`); a form that cannot be saved calls `toFirstInvalid()` (`bookings/first-invalid.ts`).
- A chunk or a read that fails says so where it stands, with a way to ask again; `again(error, retry)` in
  `features/errors/again.ts` reloads the page for a file that did not load, and asks again for everything else.
- `e2e/dashboard-strangers-app.spec.ts` holds these, `e2e/dashboard-matrix-app.spec.ts` looks at every screen in every cell.

## Buttons

- Pill (`size="cta"`) only for flow footers (welcome, AI builder) and the website's lone CTA. In a
  card or an empty state buttons are rounded (`size="lg"` / `md`). Quiet partners are `tinted`.

## Errors and failure reports (ADR 0128)

- **Never put a user's words into an `Error`:** no username, title, address or file name, only codes, statuses and names
  of ours. An error nobody catches in `/app` or `/admin` becomes a failure report, and scrubbing cannot recognise a
  plain name. `features/errors/interpolated-errors.test.ts` counts every message put together from values, by file
  (`KNOWN`); raise a count only after looking at what the value can be. Such a value belongs in a field of the error
  (`BookingsError` keeps the database's detail that way).
- The listener (`ClientErrorIsland`, `features/errors/client-error/`) is in the layouts of `/app` and `/admin` alone,
  behind `NEXT_PUBLIC_ERROR_REPORTS=1`. Never import it anywhere else: `check-route-budgets.mjs` fails a build whose
  other routes carry it. A crash of one screen reports itself through `error-screen.tsx`.
- The dashboard's "not found" screen loads when it is shown (`features/errors/lazy-shell.tsx`); a static import of
  `shell-screens.tsx` puts it back on `/app`'s first load.

## Long lists and many pictures (ADR 0096)

- The caps come from `@linkyo/blocks/rules` (`MAX_GALLERY_IMAGES` 50, `MAX_EVENT_DATES` 100), never a literal
  (`limits-guard.test.ts` fails on one, and on a `Promise.all` batch of pictures).
- A list that can grow long passes `fold` (`RepeaterFold`) to the shared `Repeater` (`form.tsx`). From `FOLD_FROM` (6,
  `repeater-fold.ts`) each item is one toggle row: `aria-expanded`, `aria-controls` only while open, the fields mounted
  only while open, a second line from `detail` (a ReactNode: put an address or a Latin city in a `<bdi>`), a `problem`
  line while folded, `thumb` (`ItemThumb`). Open are the item the creator chose, the one just added and, after a failed
  save, the first one with a problem (`attempt` = `editor.failedSaves`; its field takes focus); `show` opens one item at
  its first field once per `seq` ("Add descriptions"). Focus after Add, remove and move is the Repeater's in fold lists;
  after a removal it goes to the next item's toggle (or name), then up or down, then `emptyFocus` (the gallery's Add
  photos) or Add, never to a Remove. Below `FOLD_FROM` a fold list keeps the old look but the folded rows' structure
  (fields in a `data-fields` group, a focusable `data-row-name`), so a batch that folds the list keeps the focused row
  open and its field mounted (`syncFold`'s `keep`). Without `fold` the markup is byte for byte the old one.
- `onItems(next, edit)`: `next` is the list as this render drew it, `edit(current)` makes the same change on the list
  as it is now (`latest-draft.ts`: the item found by identity, or by what it became since). A form whose list can grow
  while it is open (a batch) applies `edit` to its latest draft; whole-draft edits go through `onLatest`.
- At a cap nothing vanishes without a word: `limitNote` stands where Add was (events), or the button stays focusable
  with `aria-disabled` and `aria-describedby` to the note (the gallery) or the count (the project's pictures). Counters
  read "n of max".
- Any pick of several pictures goes through `prepareAll` (`images.ts`): three at a time, results in picked order, never
  rejects; `galleryImageKind` gives 480 px pictures in the demo (so 50 fit its storage), `workImageKind` for projects.
  Its callers: `GalleryFields` (`gallery-fields.tsx`), and the three that moved off `Promise.all`, the Add sheet's
  `store` (`add-sheet.tsx`), the project form's `usePictureBatch` (`project-form.tsx`) and Arbeiten's "from photos"
  (`work-screen.tsx`). The two forms apply each picture to the latest draft through a ref (synced in a layout effect)
  that ignores renders of drafts the form handed on itself (a `WeakSet`; without it a late picture replaced the one
  before it), and put the creator's own changes on that draft too (`edit`, `onLatest`); the Add sheet
  and Arbeiten make one block of what came through. All of them say failures with `batchProblem` (`photosFailed`;
  `{ reason }` when none came through, for the `imageErrors.*` words; the gallery through `GalleryOutcome`). A toast that must outlive a sheet that is
  opening (an opening sheet clears the toasts already showing) goes through `toastOverSheet` in `work-screen.tsx`.
- While a batch runs Save waits: the form calls `onBusy` → `BlockEditor.setBusy`; `save()` is false while `busy`, and
  the footer button and the phone's nav-row button show `loading` with `aria-disabled` (`Sheet` `confirm.busy`).
  Cancel, or closing the sheet, aborts a form's batch (the gallery's, the project's pictures, the Add sheet's "As
  project"); pictures already uploading finish and stay in Storage unreferenced. The Add sheet's gallery or image goes
  on after the sheet closes and is added when ready, its toasts after the close.
- Events sort by date in the editor (`byDate`, `show-order.ts`): one draft change, "Sorted by date." in a status
  region mounted with the button (empty until a sort), the open row follows its show (`permuteOpen`).
- A form's batch starts only once `pickFiles` hands back files: a picker dismissed without a `cancel` event (Safari
  before 16.4) never answers, and must not leave the button doing nothing. Keep the pick's own controller apart from
  the batch's (`picking` in `gallery-fields.tsx` and `usePictureBatch`), so the form going still stops both.
- `e2e/long-lists-app.spec.ts` covers both editors, the Add sheet, a project's pictures (with every decode held, so
  exactly three wait at once), a dismissed picker, and axe on the open sheets.

## Events: past shows (ADR 0097)

- The rule is `@linkyo/blocks/events` (`eventEnded`, `upcomingShows`, `blocksShownNow`): a show has ended 36 h after its
  date's UTC midnight. The editor reads it through `features/app/shows.ts` (`showsState`, `withoutEndedShows`,
  `reusedShow`, `headersOffPage`, `leavesSoon`); never test `item.date` against "today" in a screen.
- The exception: a synced show (ADR 0104) whose provider names its venue's zone ends at local midnight there
  (`feedShowEnded` in `@linkyo/blocks/event-feeds`, lazy). The preview and the feed panel get it through the merge
  (`mergedPreview`, `feedView`); never import the end rule into `shows.ts` or anything else on `/app`'s first load.
- Page list (`editor-screen.tsx`): an events row carries `app.shows.showsPast` ("1 show over") or `showsAllPast`
  right after "Hidden"; a header that `blocksShownNow` leaves out carries `headerShowsPast` on a line of its own,
  outlined (a header with a section action never does). `EditorScreen` reads `now` once per render and computes
  `headersOffPage` once (sign-up blocks dropped first while they do not reach visitors, `useSignUpsShown`, as
  `filterPublic` does). The row's summary is
  `blockSummary(block, label, now)`: the cities of upcoming shows, all of them once none is upcoming. A mark
  (`ShowsMark`) is never cut: where even a line of its own is too narrow (German "Alle Shows vorbei" at 320 px) its
  words wrap inside it; only the summary truncates (`past-events-app.spec.ts` case 7).
- The events sheet (`EventsFields` in `block-form.tsx`): the note (`pastShowsNote`, `allShowsPastNote`); "Remove past
  shows" (tinted md, beside Sort by date, only while some but not all have ended), said in an sr-only status line,
  focus to "Add show" (`Repeater` `addRef`); a "Past" badge per show (`itemBadge`); "Copy as a new show" on an ended
  show (aria-label `reuseShowFor {name}`), which appends the show without date and ticket link and opens it at its
  date (`fold.show`); date hints `datePast` and `dateLeavesAt` ("Leaves your page today at 13:00"). A row's name
  in a list with a fold or with marks has `dir="auto"` and only the width its words need (its group grows), so a Latin
  name in Arabic sits at the row's start and is cut at its own end ("Release n…"), never at its first letters.
- The toast `savedAllPast` (`edit-sheet.tsx`) comes only after a save that dispatched a change (`creating || dirty`,
  read before saving) of an events block with no upcoming show; it never says "saved", and a Save with nothing changed
  says nothing.
- Nothing deletes a past show by itself: it stays in the page document until the creator removes it.
- `e2e/past-events-app.spec.ts` covers the row marks, the sheet, Copy, the toast, the section titles and axe in en and
  ar, light and dark, and a folded list of 50 shows with 8 ended (limits × past events: the "Past" mark sits inside
  each folded row's toggle, and "Remove past shows" keeps the open show open, `removalOf` in `repeater-fold.ts`); seed
  shows with dates computed from the clock (`dayFromNow`), never a literal date.

## Music: the smart music link (ADR 0123)

- The music sheet opens with the lookup panel (`features/app/music-lookup/panel.tsx`), loaded by `lookup-lazy.tsx`
  (`next/dynamic`, `ssr: false`) from `block-form.tsx`. The wrapper passes `accessToken` and `supabaseEnabled`; the
  panel imports no first-load module (the dashboard's first load has almost no headroom). Keep it that way.
- One field and "Links finden"; a pasted release link searches at once; Enter searches, never saves. Results are a
  checkbox list (code matches ticked, name matches "Bitte prüfen", not ticked); "N Links hinzufügen" is one
  `onChange` of the draft (`applyLookup` in `apply.ts`: at most 10 links, existing ones win, empty details filled, the
  cover only where none is set), with an Undo that restores the block as it was. Nothing is saved by the panel.
- Demo: `sample.ts` (no network, "Beispiel"); real accounts: `client.ts` → `/api/music-links`. Words: `app.musicLookup`
  (store names in `<bdi>` or between U+2068/U+2069). Tests: `apply.test.ts`, `sample.test.ts`,
  `e2e/music-link-app.spec.ts`, `e2e/music-link-real.spec.ts`. The server side is in the `linkyo-link-metadata` skill.

## Music: a release's countdown (ADR 0099)

- The rule is `@linkyo/blocks/release` (`releaseDaysLeft`, `releasePhase`, `isUpcoming`; Berlin calendar days),
  imported from that subpath only, never from the `@linkyo/blocks` index. Never test `releaseDate` against "today" in a
  screen. Nothing runs a timer: the words are recomputed on each render.
- The music sheet (`block-form.tsx`): "Art" and "Erscheinungsdatum" stand one under the other at every width. The
  date's own `hint` is `app.fields.releaseDateUpcomingHint` while `(releaseDaysLeft(block.releaseDate) ?? -1) >= 1`,
  else `releaseDateHint`. Only while upcoming, a `SwitchRow` ("Links führen zu Pre-Save-Seiten", `presave` and
  `presaveHint`) sits under the date, off by default, writing `presave: on || undefined`. When the date passes or is
  cleared the switch hides and a stored `true` stays, inert.
- The Page row: `BlockRow` computes `releaseBadge(block.releaseDate, now, locale)` (`features/app/release-badge.ts`, the
  existing `now` and `useLocale()`; dates and counts in the dashboard's language, Arabic with Latin digits). It draws a
  neutral `Badge size="sm"` with `data-release-badge={phase}`, after "Hervorgehoben" and before the schedule icon:
  - a decorative `Hourglass`;
  - the compact words, `aria-hidden` ("In 3 Tagen", or from 100 days out the date with its year);
  - the full words in `sr-only` (`app.release.badge` or `badgeLater`), which the meta line, the row's description,
    reads out.
- **The badge is never cut.** It takes `ShowsMark`'s shape (`h-auto min-h-5 min-w-0 max-w-full whitespace-normal
  rounded-sm py-0.5 text-start`, the words in a `min-w-0 break-words` span): where the line is narrower than the badge
  (a `later` date at 320 px) its words wrap inside it. The meta line already wraps (ADR 0097); do not rewrite its
  classes. A new badge in that line follows the same pattern: compact, never `truncate`, the full words in `sr-only`.
- Words: `app.release` (a namespace outside `SITE`), the four `app.fields` keys, `app.add.keywords.music` ("Countdown",
  "Pre-Save") and a paragraph in the help article `bloecke`. Arabic plurals carry all six forms, with `zero`/`one` next
  to `=0`/`=1`.
- Tests: `release-badge.test.ts`, the music cases in `block-form.test.ts`, and `e2e/release-countdown-app.spec.ts`
  (the sheet, the preview's words and button names, the row at 320 and 390 px in de and ar, axe, the sheet's own
  full-screen preview with taps and Escape). The browser's clock is installed before the first navigation.
- **Nothing in a dialog inside a sheet may suspend.** Up to a boundary outside the sheet, React hides the sheet and shows it again
  after the dialog opened, which puts the sheet above the dialog in Radix's layer stack. The dialog then takes no pointer
  (`pointer-events: none`, its X cannot be pressed on a phone) and Escape closes the sheet (ADR 0099). The previews ask for their
  file through `previewFile` ("What a screen loads first"), which waits without suspending; do the same for anything else.

## Events: tour dates from a ticket provider (ADR 0104)

The whole feature is in skill `linkyo-event-feeds`; what the dashboard owns:

- **Lazy, twice.** `EventFeedsProvider` (`features/app/event-feeds/feed-context.tsx`, inside `SiteProvider`) is on the first load
  and only decides when feeds are wanted (the page names one, an events sheet opens, a preview asks); then it imports the engine
  (`feed-engine.ts`, which brings the blocks package's merge). The events sheet's panel is `SiteFeedPanel`
  (`event-feeds/site-feed-panel.tsx`) at the top of `EventsFields`, part of the sheets' one file (ADR 0137), so the first load
  does not carry it and a sheet opened offline has it. `/app`'s first load stays within its ratchet
  (`scripts/check-route-budgets.mjs`); compare `--json` before and after.
- **A lazy chunk imports no first-load module.** When it does, Turbopack cuts the first load's shared chunk into more, smaller
  chunks, and that costs more than the code (about 1.3 KB for one import, ADR 0104 "The lane gate"). So the panel gets the page's
  blocks, the feeds and the client loader as props from `SiteFeedPanel`, the engine gets the account store and the session's token
  as arguments (`startFeedEngine`, `loadFeedClient`), and the panel takes its disconnect icon as a single export of
  `packages/ui/src/glyphs.ts` (`disconnectIcon`; a new meaning in `icons` would ride on every first load, and a direct
  `lucide-react` import is a lint error). Measure with `check-route-budgets.mjs`, not by estimate.
- **A threshold, not only bytes.** Turbopack keeps a batch of modules shared by the same routes inside a bigger chunk
  only while the batch is under `minChunkSize` (50,000 B of unminified code). The blocks package's `rules.ts`,
  `detect.ts`, `project.ts` and `release.ts` with `editor/state.ts`, `app/blocks.ts` and `app/metadata.ts` are such a
  batch (shared with the team console and `/design`), close to the line: a few bytes more split it off for about
  +245 B gzip (ADR 0123 "Budgets"). When `/app` jumps by far more than the code added, compare the chunk lists of two
  builds before looking for savings.
- **Words** are `app.feeds.*` (de, en, ar). The provider's name is always `{provider}` inside `<bdi>`
  (`feedLabel` in `feed-messages.ts`); never write "Ticketmaster" into a sentence. With a feed the shows list is titled
  `ownTitle` with `ownHint`, and its minimum is 0 (a connected block may have no own show).
- **States, each with axe in en and ar, light and dark** (`event-feeds-app.spec.ts`): search, results, connected,
  `refreshed` in an `sr-only` status line (said only when something changed), problem notes as `role="alert"`
  (`tooSoon`, `tooMany`, `gone`), `error` and `stale` as `role="status"`, and `unavailable` with the "Bald" badge while
  the server has no key. The demo's sample provider is marked `sample` ("Beispieldaten").
- **New shows** (ADR 0104, "Follow-up: new shows"): a shown row whose id is in `FeedState.fresh` gets a `Badge`
  `tone="primary"` "Neu" (`app.feeds.fresh`), tied to its switch by `aria-describedby` so the switch's name stays the
  show; the panel says how many with `freshCount` and the status line adds `freshArrived` after an "Update now" that
  changed the shows (never beside `unchanged`). Only rows the merged list puts on the page, and only in the block that
  shows the feed's dates (`freshOnPage(state, view, holdsFeed(…))`: a block switched off, scheduled or below the holder
  marks nothing); never in the page list or the preview.
- **Provider-status notes** (ADR 0104, "Follow-up: an offsale state"): a row whose show the provider lists as
  `offsale` or `rescheduled` gets a small secondary note under its line (`text-small text-fg-secondary`,
  an id the switch's `aria-describedby` names beside the "Neu" badge's; duplicate rows have no switch, the note stands
  alone). Offsale says the provider listed it as not on sale when last checked, plus, only for a shown row the live
  page shows now (`shownOnPage(live, block, state, note, now)`: `SiteFeedPanel`, in the sheet's chunk, passes
  `livePage(doc, site.release, useMyModeration(…))` from `live-page.ts`, which is publishing's own `shownPage` (ADR
  0098, "hide wins") without the blocks the team hid, and offline while the page is paused, taken off the web or the
  team's answer is not in; the panel's chunk itself imports neither), that the page links to it without promising
  tickets. Rescheduled says the date is the new one, or for a duplicate whose own entry has another
  date, names that date (`FeedView.ownDates`). The page itself only loses the ticket badge (an arrow named "Mehr
  Infos", `creator.events.details`, which every dashboard message group carries for the preview); never a word about
  stock or sale timing on the page, the page list or the preview.
- **The page list:** `useEventFeeds()?.markFor(block, blocks, now)` gives an events row a neutral badge with the
  provider's name and a refresh icon, or `feedProblem` ("<provider> prüfen", `tone="warning"`) when its feed is
  missing, failing, gone or too old to show. The badge keeps `ShowsMark`'s never-cut rules.
- **Add sheet:** a pasted artist link still becomes today's undated row (`ticketDoor` in `add-sheet.tsx`), and
  `setFeedHint` tells the panel to offer that artist. Without the key the row stays and the panel says "Bald".
- **Save:** a connected block leaves out rows with nothing in them (`edit-sheet.tsx`), and the sheet saves with
  `patch: replacing(source, block)` (`directions/editor/state.ts`), so a removed key (a disconnected artist, a cleared
  optional field) really leaves the block; the reducer drops keys a patch sets to `undefined`, and undo brings them
  back. Never go back to a plain `{ ...block, ...patch }` merge for sheet saves.
- **Preview:** `mergedPreview` merges the account's feeds exactly as the creator page does, so the preview never shows
  a date visitors would not see (a hidden one, a gone feed, a feed older than 14 days).
- **Black and grey:** the panel uses the semantic classes under `data-console` like every sheet; `console-theme-app`
  and `icons-rtl-app` check its colours, its arrows and the rows' direction in Arabic.

## The fan list (`/app/fans`, ADR 0122)

- **Its own route** (`app/[locale]/app/(shell)/fans/page.tsx`, `features/app/fans/fans-screen.tsx`): pushed over the tab
  it was opened from (`ROUTES`: `parent: "origin"`, `section: "page"`). The ways in are `FansLink` (Stats, every
  state), the sign-up block's form (`SignUpNote`: "Fan-Liste öffnen") and ⌘K (`go-fans`); each shows only while the
  list is available. Nothing of it is on `/app`'s first load: `availability.ts`, `sign-up-state.ts`, `fans-link.tsx`
  and `sign-up-note.tsx` are imported only by lazy sheets, the palette and other routes. Keep it that way.
- **The screen:** three `KpiTile`s (confirmed of the cap, waiting with the 7 days, left in the last 30 days), the double
  opt-in in two sentences, the confirmed list (address in `<bdi>`, date, the block's title or "Block entfernt"), 50 at
  a time, delete behind a dialog with a toast, "Als CSV exportieren" (`fansCsv` in `features/fans/list.ts`: every
  cell quoted, a leading `'` before `=`, `+`, `-`, `@`, tab or CR; the screen adds a BOM), and an empty state with
  "Anmelde-Block hinzufügen". Data: `GET /api/fans` and `DELETE /api/fans?id=` as the creator (RLS).
- **Demo:** six samples on `example.com` (`features/app/fans/sample.ts`) under a "Beispieldaten" notice; export and
  delete work in memory. Never store or show a real-looking address there.
- **The block's form** (`block-form.tsx`): title, a short promise (`description`, 200), the button's words
  (`button`, 30) and `SignUpNote` (what happens to the addresses, by state).
- **Plan screen** (`settings/plan-screen.tsx`, `IncludesGroup`): Free lists the fan list (`includes.fans`, the cap
  in Latin digits) only while real creator pages take sign-ups; the demo never (its forms are samples, as the
  website's pricing says "planned" there). The list is on every plan (ADR 0122, decision 9).
- **Tests:** `e2e/fans-app.spec.ts` (demo, desktop and mobile, de and ar, axe light and dark) and
  `e2e/fans-real.spec.ts` (`@real`, desktop). Words are `app.fans.*`, `app.fields.signUp.*` and `app.fields.newsletter*`.

## Page languages (`/app/languages`, ADR 0124)

- **Its own route** (`app/[locale]/app/(shell)/languages/page.tsx`, `features/app/languages/*`): pushed over its origin
  (`ROUTES`: `parent: "origin"`, `section: "page"`, in `GROWN_PATHS`). Ways in: Settings › "Weitere Sprachen" (with
  the count) and ⌘K (`go-languages`). `LANGUAGES_HREF` lives in `languages/href.ts` so the palette and Settings import
  nothing else. Nothing of it is on `/app`'s first load; keep `@linkyo/blocks/translations` out of first-load modules.
- **Data:** `profile.translations` through `@linkyo/blocks/translations` only (`withLanguage`, `withoutLanguage`,
  `withTranslation(s)`, `translationProgress`, `blockTexts`/`profileTexts`). A text is keyed by the fingerprint of its
  original, so changing an original empties its translation on purpose. Every change goes through
  `dispatch({ type: "profile", patch })`: one undo step. Adding a translatable field to a block means a line in
  `TRANSLATABLE` (with the field's maximum) and its word in `FIELD_WORDS` (`languages/texts.ts`, a test checks both).
- **The screen:** the language list (main language with its address, added ones with "12 von 18 übersetzt", add rows),
  removing behind a `ConfirmDialog` with a toast and Undo, the editor grouped by block with each original beside its
  field (`TranslationField`: `lang` and `dir` of the target, commit on blur or Enter), the language's address in
  `<bdi dir="ltr">`, and a preview that can switch language (`language-preview.tsx`, the renderer loaded lazily with
  every locale's `creator` messages). A page with no text yet gets one empty state (`NoTexts`: add a bio or a block
  first, a link to the editor) and never a progress bar, "0 of 0" or the AI panel (`languageStatus`).
- **AI:** `AiPanel` reads `useAiQuota`; demo → "Beispiel zeigen" (`sampleSuggestions`, the own texts copied, labelled,
  never marked `ai`); off → the honest note; on → `POST /api/ai/translate` with only the empty fields. Suggestions are
  never stored; taking one (`withTaken`) fills only fields that are still empty and marks the language `ai`.
- **Tests:** `features/app/languages/texts.test.tsx`, `e2e/languages-app.spec.ts` (demo, de and ar, desktop and
  mobile, `LANG_SHOTS`) and `e2e/languages-real.spec.ts` (`@real`). Words are `app.languages.*`.

## A new block type: the silent places

`blockIcon` (`features/directions/shared/block-icons.ts`), `blockTitle` (`features/directions/editor/block-title.ts`),
`mapSources` (`features/account/media-migrate.ts`), the Add sheet's groups (`ADD_GROUPS` in
`features/app/blocks.ts`), its `desc.*` line and its search words (`app.add.keywords.*`), `dashboard.types.*` in three languages, the editor
row's `Thumb` and `blockSummary`.

## A new field on a block

The schema in `packages/blocks/src/schema.ts` (with a test there), the edit form (`block-form.tsx`; rarely used
fields go under "More options"), its label and hint in `app.fields.*` and, when the schema's own problem would read
"Please check this field", a message of its own in `app.errors.*` mapped in `validate.ts`, all in de, en and ar.
The AI plan (`ai-plan.ts`) mirrors a field only when the AI should write it, with the next plan and prompt versions
(a link's `code` is not mirrored: ADR 0094). Two fields have no control yet: the compact bar's link (`profile.barAction`)
and a link's short words for it (`barLabel`); the team sets them on prepared pages, every form keeps them, and their
editor (a switch in the link's sheet, one undo step for both) is ADR 0094's follow-up. A section's one action (`header.action`: words and a
link, ADR 0094) is edited in the section title's sheet ("Button at the end (optional)"): both empty is none, one alone
shows the schema's error under the other.

## Acceptance for a dashboard change

- `console-guard.test.ts`, `routes.test.ts`, the screen's unit tests; Playwright on desktop and
  mobile for the specs that touch the screen (`dashboard-layout-app`, `nav-panel-app`,
  `nav-fixes-app`, `app.spec`, `visibility-app`, `palette-app`, `app-mode-app`), axe in en and ar (light and dark).
- Screenshots at 390, 1440 and 1920 in de and ar: Arabic mirrored, nothing cut off, no shadow, no
  underline, black and grey only.
