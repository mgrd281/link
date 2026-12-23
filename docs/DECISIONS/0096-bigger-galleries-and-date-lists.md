# 0096 — Bigger galleries and longer date lists: 50 photos, 100 dates

**Status.** Accepted (2026-12-03). Built in eight slices (`e2706c0` to the end-to-end and documentation commits of
the last one). Builds on [0008](0008-public-page-rendering.md) (budgets), [0066](0066-selling-in-germany.md) (what a
plan includes, unchanged), [0081](0081-cookie-free-analytics.md) (page statistics) and
[0087](0087-app-mode.md) (`?edit=` opens a block's sheet).

**Context.**

- A gallery held 24 photos and an events block 50 dates, each cap written as a literal in five places (the schema,
  the editors, the Add sheet, the ticket paste, the concept pages).
- Creators who tour or shoot a lot outgrow both. Creators coming from other link-in-bio products expect 50 photos and
  100 dates (the feature's research; not checked again here).
- What breaks at the new sizes:
  - memory, when many photos are decoded at once on a phone;
  - batches that run for minutes while the creator keeps editing;
  - photos and links dropped without a word;
  - duplicate React keys when a page repeats a picture, or a date and a city;
  - 100-row lists on a creator page;
  - editor sheets thousands of pixels tall.

## Decisions

### 1. Caps

- `MAX_GALLERY_IMAGES = 50` and `MAX_EVENT_DATES = 100` live in `packages/blocks/src/rules.ts`.
  - The schema, the editors, the Add sheet, the ticket paste (`showsFromTickets`), the concept pages and the help
    article read them. App code imports them from `@linkyo/blocks/rules`.
  - `apps/web/src/features/app/limits-guard.test.ts` fails on any literal cap, on a numeric `max` on a gallery or
    events `Repeater`, on `slice(0, <n>)` over photos or shows, and on `Promise.all` over `prepareAndStore`.
- The caps are the same on every plan; [0066](0066-selling-in-germany.md) is unchanged.
- There is no cap in SQL; `site_size` stays the only page limit.
- The AI plan is unchanged: it writes no gallery or events items (plan-v6).
- Above a cap, validation says so in words (`app.limits.galleryTooMany`, `app.limits.eventsTooMany`), not the schema's
  generic "too long".

**The page limit, measured.** `supabase/tests/limits.test.sql` builds a worst-case page:

- a 50-photo gallery, every alt at 300 characters;
- 100 dates, each with a picture and an Arabic name, city and venue at their maximum length;
- no text repeated anywhere, so nothing compresses away.

The page is stored as a site, as a team proposal, and read back through `public_page`, unchanged:

| What | Bytes |
|---|---|
| The whole page, JSON text | 206,692 |
| The gallery block | 42,120 |
| The events block | 163,339 |
| The fresh value (`pg_column_size`) | 214,026 |
| Stored after compression | 81,563 |
| Five full date lists on one page | 843,774 (under the limit) |
| Eight full date lists on one page | 1,349,262 (refused by `site_size`) |

`site_size` and `proposal_size` check the page **before** compression on every insert and update, so the real limit is
about 1 MB of uncompressed page data. The specification (§4.2) said "after compression". Compressed, the eight-list
page would be about 0.5 MB and would pass; it is refused.

### 2. Forward-only

A cap is never lowered without a migration that trims saved pages and a new ADR. Saved pages are parsed block by
block, so a block above a lowered cap would drop out of the public page.

### 3. The creator page

**The date fold.**

- An events list of 13 or more dates (`DATES_FOLD_FROM`) shows its first 10 (`DATES_SHOWN`,
  `poster/events-fold.ts`). The rest sit in a native `<details>` whose `<summary>` reads "Alle {count} Termine zeigen"
  / "Show all {count} dates" / "عرض كل المواعيد ({count})" (`creator.events.showAll`).
- The words, the class strings (`poster/events-classes.ts`) and the chevron are made on the server and handed to the
  events island. `"!creator.events"` stays out of the client's messages.
- With month tabs, only All folds; a month shows all its dates, and switching tabs redraws the panel folded.
- Without JavaScript the summary still opens (the e2e checks it).
- The dashboard's preview never folds (`fold={!preview}`).
- A summary or a month tab is not a tap in the page statistics. The beacon's selector is now
  `a[href],button:not([role=tab]),[role=button]`, and a `<summary>` has no role attribute
  ([0081](0081-cookie-free-analytics.md) has a note).

**Galleries** never fold. Their pictures stay `loading="lazy"` without `fetchpriority="high"`. Keys in lists of
pictures and dates are positional (`` `${index}:${src}` ``, `String(index)`): a page may repeat a picture, or a date
and a city (a matinee and an evening show). `poster/long-lists.test.ts` records the keys React sees and fails on a
repeat.

**The sample.** `/<locale>/directions/poster?page=long-lists` shows the Poster sample with both blocks full, without
an account (`poster/sample-long-lists.ts`):

- 100 dates from 2027-01-03, three days apart, over ten months;
- a 50-photo gallery cycling through about 14 sample pictures.

**Lazy pictures, measured** on the pictures, not the network, since the sample repeats files:

| | Pictures with a source after the gallery scrolls into view | After the rail scrolls to its inline end |
|---|---|---|
| Desktop (1440 × 900) | 15 of 50 (de, en, ar) | 50 of 50, all `complete` |
| Phone (Pixel 7) | 8 of 50 (de, en, ar) | 50 of 50, all `complete` |

**Weight.** The sample's document, as served, with the bytes inside its `self.__next_f.push(…)` scripts (gzip at
zlib's default level):

| Sample | HTML raw | HTML gzip | Flight raw | Flight gzip |
|---|---|---|---|---|
| de, both lists full | 1,351,399 | 150,136 | 828,218 | 117,433 |
| de, the usual sample | 651,614 | 124,181 | 465,081 | 104,646 |
| en, both lists full | 1,333,048 | 143,363 | 810,197 | 110,859 |
| en, the usual sample | 633,342 | 117,391 | 447,097 | 98,090 |
| ar, both lists full | 1,436,998 | 160,051 | 909,438 | 126,245 |
| ar, the usual sample | 731,333 | 133,739 | 543,375 | 113,340 |

- The two full lists add 25,955 B (de), 25,972 B (en) and 26,312 B (ar) gzip.
- Raw, they add about 700 KB. 155 KB of that is the gallery's HTML: the sample's built-in pictures each carry a
  blurred placeholder, about 1.7 KB in the HTML.
- The specification estimated the whole sample at 250–320 KB raw and 30–45 KB gzip, and set its budget at 150 KB gzip.
  That estimate left out the Poster sample itself, which already weighs 117–134 KB gzip, so the whole document cannot
  hold 150 KB in de and ar.
- What the e2e holds instead:
  - the lists add at most 45 KB gzip to the sample (the specification's upper estimate);
  - a real creator page with both blocks full stays under 150 KB gzip (the `@real` case, "Tests" below).

**Page code** (demo build, `node scripts/check-route-budgets.mjs --json`; "before" is the build at `9e9472a`, the
numbers [0095](0095-media-kit.md) recorded and the wave-1 baseline restated; "after" is the merge gate's build of the
final tree; the website's client words are unchanged, Arabic `SITE` 8,976 B of 9,000 B):

| | before | after | budget |
|---|---|---|---|
| page code `/<locale>/p/<slug>` | 34,111 B | 34,226 B (+115 B; the allowance was 160 B) | 35,000 B |
| page code `/u/<name>` | 32,345 B | 32,461 B (+116 B) | 35,000 B |
| page code, project and media kit routes | 24,369 / 27,451 / 29,247 / 30,684 B | unchanged | 35,000 B |
| first load `/<locale>/app` | 330,752 B | 330,780 B (+28 B) | 350,000 B |
| `/app` routes with Supabase code (demo) | 0 | 0 | 0 |
| HTML `/de` | 55,079 B | 55,077 B | 60,000 B |
| largest link preview card | 233,116 B | 233,116 B | 300,000 B |

### 4. The dashboard

**Counters and the cap.**

- The gallery and events editors count, "{count} von {max} Fotos" and "{count} von {max} Shows".
- At the cap, events show the note in place of **Show hinzufügen** (`limitNote`).
- At the cap, the gallery's **Fotos hinzufügen** and the project form's **Bilder hinzufügen** stay focusable with
  `aria-disabled="true"` and `aria-describedby` pointing to the full note (the gallery) or the count "6 von 6 Bildern"
  (the project), so focus never falls to the body. A show just added takes focus at its date.

**Many photos at once.**

- **Fotos hinzufügen** picks many files. Pictures are prepared and stored at most three at a time (`prepareAll`,
  `images.ts`), never all at once: decoding them together holds about 48 MB per 12 MP photo and ends the tab on a
  phone.
- Each picture is applied to the latest draft as soon as it and every picture picked before it are ready. A ref that
  ignores renders of drafts the form handed on itself (a `WeakSet`) keeps a late photo from replacing the one before
  it. Without it, 40 picked gave 37 rows in the browser.
- What the creator changes while a batch runs is put on the latest draft as well, not on the draft the change was
  drawn from (`latest-draft.ts`). In a list, the `Repeater` hands `onItems` a function besides the new list: it finds
  the item by identity in the list as it is now (or by what the item became since, for a picture that uploaded for
  seconds) and changes only that one. The gallery's title and the project form's other fields take the changed fields
  onto the latest draft (`onLatest`), and the pictures that arrived meanwhile follow. Before, a picture replaced or a
  title typed while photos landed dropped the photos that had landed since its render.
- Photos beyond the room left are never prepared. The status says how many were added, alerts say how many did not fit
  and how many failed, and the ones stored are kept. When none of the picked photos could be added, the alert says why
  in the words a single picture gets (`batchProblem`, `app.form.imageErrors.*`): "Das ist kein Bild. …" for a PDF,
  not "Versuch es noch einmal", which cannot help. The gallery and the project form say it alike.
- Save waits while a batch runs (`BlockEditor.busy`, `Sheet` `confirm.busy`).
- A batch starts only once the picker hands back files. Safari before 16.4 fires no `cancel` event when its picker is
  dismissed, so a pick there never answers; "Fotos hinzufügen" and "Bilder hinzufügen" still work after one (the lane
  gate found them doing nothing until the sheet was opened again).
- Cancel, or closing the sheet, stops a batch of the gallery's form or the project form's pictures. Pictures already
  uploading finish and stay in Storage unreferenced.
- In the demo, gallery photos are 480 px (`galleryImageKind`).
- The other callers prepare the same way, three at a time and in the picked order: the Add sheet's "Als Galerie" and
  "Als Projekt", the project form's pictures (`usePictureBatch`) and Arbeiten's "from photos". In the Add sheet a
  gallery (or a single image) goes on after the sheet closes and is added when it is ready, as the specification says;
  its capped and failed toasts then come after the close. "Als Projekt" stops with the sheet (see "Deviations").

**The gallery editor** shows the rights line (`app.portfolio.rights`) and how many photos still need a description,
with **Beschreibungen ergänzen**, which opens the first such photo at its description.

**Folded lists.** From 6 items (`FOLD_FROM`) the gallery and events editors fold their items (`Repeater` with
`fold`):

- each item is one toggle row with `aria-expanded`; `aria-controls` is set only while it is open, and its fields are
  mounted only then;
- below 6 items the rows look as before, but are built like the folded ones: the name, a group with up, down and
  remove, and the fields in their own group. When a batch takes the list to 6 or more, React keeps the open row's
  fields, the row whose field has focus stays open (`syncFold`'s `keep`), and a focused name hands focus to the
  row's toggle;
- the row's buttons wrap under its toggle where the row is narrow (320 px with the sheet's padding), so the name and
  the second line keep their width;
- its second line says what the item is, and a folded item says what it still needs ("Datum und Stadt fehlen");
- open are the item the creator chose, the one just added, and the first one with a problem at the last failed save,
  whose field takes focus;
- focus after a removal goes to the next item's toggle (below the fold, its name), then its up or down button, and to
  the Add button (or, in the gallery, **Fotos hinzufügen**) once the list is empty; never to a Remove, where a second
  Enter would remove the next item too;
- without `fold`, the `Repeater`'s markup is byte for byte as before.

**Sort by date.** Events sort by date in the editor (`byDate`): one draft change, "Nach Datum sortiert." in a status
region that is on the page with the button (empty until a sort, so the first one is read out), and the open row
follows its show.

**The Add sheet.**

- One picked photo becomes an image. "Als Galerie" stays a gallery for one survivor or more.
- 51 photos make a gallery of 50, with a toast "50 von 51 Fotos sind in der Galerie. Eine Galerie fasst 50."
- More than 100 pasted ticket links fill 100 shows, and the form says so (`app.add.ticketsCapped`).

**Demo storage, measured.** 50 photo-like JPEGs (1080 × 1350, quality 0.9, 331,752–333,472 B each, 16.6 MB in all)
became a gallery of 50 with no `storageFull`, still 50 after a reload. `linkyo.demo.v1` held 669,354 characters.

**The live preview: no memo.** The specification asked for the preview to draw a memoized copy of the page from a
deferred draft, kept only if it lowered the input delay's 75th percentile by at least 30 %.

- Slice 7 built it (`memo(PosterRenderer)`, `useDeferredValue`, stable props). The `@measure` case then timed it:
  - 20 keystrokes into show 87's name;
  - 100 shows and a 50-photo gallery on the page;
  - the CPU throttled 4×, Event Timing grouped by interaction;
  - five runs per build, one build after the other, on a 4-core machine that was running other test suites at the
    same time (so the single runs scatter: p75 248–352 ms with the memo, 384–448 ms without).

| ms (median of five runs) | p50 | p75 | max |
|---|---|---|---|
| with the memo | 232 | 312 | 424 |
| without it | 320 | 408 | 568 |

- p75 is 23.5 % lower with the memo (28.6 % on the mean of the five runs). That is under the bar, so `preview.tsx` is
  back to its slice-6 form, and the guard for it in `limits-guard.test.ts` is gone. The memo cost 44 B of `/app`'s
  first load.
- The delay is mostly the editor's own render of 100 rows, not the preview's: it stays above 200 ms with the memo.
  This is a follow-up.

### 5. Words

- The numbers are stated in the help article "Inhalte hinzufügen" (`help.articles.bloecke`), taken from code through
  `SITE_NUMBERS` (`galleryPhotos`, `eventDates`, `datesShown`).
- There is no change to the `/de` FAQ.
- The block is called "Events-Block" everywhere in German: the dashboard, the help article and the errors.
- The Arabic strings use ICU plurals with all six forms, and Latin text sits in `<bdi>`.

## Tests

- **Unit:**
  - `packages/blocks/test/schema-limits.test.ts`;
  - `validate.test.ts`, `block-form.test.ts`, `form.test.ts`, `gallery-fields.test.ts`, `add-sheet.test.ts`,
    `project-form.test.ts` and `work-screen.test.ts`;
  - the pure helpers: `pool.test.ts`, `repeater-fold.test.ts`, `show-order.test.ts`;
  - `poster/long-lists.test.ts`, `beacon.test.ts`, `client-messages.test.ts`, `search.test.ts`;
  - `limits-guard.test.ts`.
- **pgTAP:** `supabase/tests/limits.test.sql` (14 checks).
- **e2e, `apps/web/e2e/long-lists-app.spec.ts`** (demo build, desktop and mobile): all of the specification's §10.3
  points 1–5, and `@measure` (point 6, only with `MEASURE=1`). Added at the lane gate: a project's pictures (the Add
  sheet's "Als Projekt", the project form's "Bilder hinzufügen", Arbeiten's "Aus Fotos"), with every decode held so
  that exactly three wait at once, Save waiting, the failure said in the Pictures panel or as a toast over the
  opening sheet, and closing the Add sheet stopping "Als Projekt"; and a picker dismissed without a `cancel` event.
- **e2e, `apps/web/e2e/public-page-app.spec.ts`**, one `@real` case: 50 Storage pictures from `seedMedia` and 100
  dates. It checks:
  - every picture goes through `/_next/image`, with no request to the Storage host;
  - fewer than 50 distinct pictures are fetched once the gallery scrolls into view;
  - the fold;
  - axe;
  - the document stays at most 150 KB gzip.

The `@real` case passed against a build with the local Supabase stack, the lane's mock ports and
`flock /tmp/linkyo-db.lock`, once on desktop and once on the phone. Its numbers:

| | Desktop | Phone |
|---|---|---|
| Distinct `/_next/image` pictures fetched after the gallery scrolls into view | 3 of 50 | 2 of 50 |
| Requests to the Storage host from the page | 0 | 0 |
| The document (a page with only these two blocks) | 713,828 B raw, 30,144 B gzip | the same |

## Deviations from the specification

- **Weight.** See "Weight" above: the e2e holds the lists' share of the sample (at most 45 KB gzip) and a real page
  (at most 150 KB gzip), not the whole sample.
- **Reduced motion.** The chevron's computed `transition-duration` is not `0s`. `globals.css` sets every
  `[class*="transition"]` to `--duration-micro !important` under reduced motion. Its `transition-property` is `none`
  (`motion-reduce:transition-none`), so nothing turns; the e2e checks the property.
- **44 px.** The phone hit test covers what the specification names: every toggle and icon button of both sheets. All
  of them measure at least 44 × 44 px at 390 px. In an open gallery row, the picture field's own "Foto 2 ersetzen"
  button (`ImageInput`, `size="sm"`) is reached at 106 × 40 px. The e2e records it without failing; it is a
  follow-up for `ImageInput`.
- **Keyboard on a phone.** The e2e presses Enter on the focused **Fotos hinzufügen** with `locator.press`. Once,
  `keyboard.press` right after `focus()` opened no file chooser in the mobile project; it did not happen again.
- **Island data.** The island receives `fold`, `summary` and `classes` only when its list folds (13 dates or more); a
  list over two months or more that does not fold sends the months and the rows alone, as before. The contract had
  made `classes` required, which added about 300 B of flight data to every such page.
- **Message exclusion.** The whole `!creator.events` namespace is kept out of the client's messages, not only
  `.showAll`.
- **Long ticket addresses.** A folded row's detail line cuts a long ticket address at its start, so pasted shows can be
  told apart on a phone. `RepeaterFold.detail` returns a ReactNode so that it can wrap the address in a `<bdi>`.
- **The sort status.** Its region is mounted with the **Nach Datum sortieren** button, from two shows, and stays empty
  until a sort: a region that appears with its words is often not read out.
- **Rows below the fold.** Below 6 items a list with `fold` keeps today's look (every item open, the same small
  buttons), but not today's markup: the fields are in their own group and the name can take focus (`tabindex="-1"`),
  so the fields stay mounted when a batch folds the list. Lists without `fold` keep today's markup.
- **Closing the Add sheet during "Als Projekt".** §3.4 says a batch goes on after the sheet closes. For a project it
  stops: the project's form was that sheet, and before this change a late `create()` opened a form step that nothing
  belonged to any more. The at most three pictures in flight finish uploading and stay in Storage unreferenced (the
  sweep under "Storage" below). A gallery or an image goes on after the close, as §3.4 says, and its capped and failed
  toasts appear after the close.
- **Arabic wording.**
  - The problem lines read "التاريخ غير محدد" / "المدينة غير محددة" / "التاريخ والمدينة غير محددين".
  - Both progress lines (`app.fields.photosProgress`, `app.add.photosProgress`) read "جُهّزت {done} من أصل …", not the
    draft's "تم تجهيز".
  - `app.add.photosCapped` and `app.add.ticketsCapped` put their nouns in full ICU plurals on `{picked}` and `{max}`.
- **Run at the lane gate** (demo build of the final tree, `ANTHROPIC_BASE_URL` unset):
  - **The picture baseline** (§10.4 step 6). `/root/linkyo-s4m-baseline` is not on the machine, so the newest set,
    `/root/linkyo-w0-baseline` (`BASELINE_SET=s3`, written before wave 1), was compared through a copy: 103 passed,
    all 102 captures byte-equal, no `.actual.png`.
  - **Lighthouse** 13.6.0, mobile, on `/de/directions/poster?page=long-lists`, three runs: performance 0.74, 0.78
    and 0.87; accessibility 1.0; LCP 3.8–4.8 s, on the hero picture, which this change does not touch. That is under
    the specification's 0.9, and the usual sample does not reach it either: `/de/directions/poster` scored 0.83 and
    0.89 on the same build and 0.79 and 0.81 at `9e9472a`. The German page requests no Arabic face.
  - **The screenshot set of §10.3**, at 390 × 844, 1440 and 1920 in de and ar: the sample (the gallery, the closed and
    the open fold), the gallery's Edit sheet at 49 and 50 photos and during a batch, and the events Edit sheet with one
    show open and after the paste-20 save. Arabic is mirrored, nothing is cut off, there is no shadow and no underline,
    and the dashboard is black and grey. Chromium's own placeholder in an empty date field ("mm/dd/yyyy") is clipped
    at 390; the date and time columns are as they were at `9e9472a`.

## Merge gate (2026-12-03)

The lane went into `claude/amazing-ptolemy-yo5wp5` as a fast-forward: the branch was still at `9e9472a`, so the sync
merged nothing. The gate ran on the final tree, a demo build without any Supabase variable and with
`ANTHROPIC_BASE_URL` unset, served on the lane's port 3101 with the lane's mock ports.

- **Static checks.** `pnpm lint` (with the token guard), `pnpm typecheck` and `pnpm test` pass: 3,086 web tests
  (3 skipped), 388 in `@linkyo/blocks`, 87 in `@linkyo/tokens`, 48 in `@linkyo/ui`. The markup golden, written again,
  is unchanged.
- **Database.** `db:reset`, `db:test` (11 files, 1,001 checks), `db:lint` and `db:types` pass under
  `flock /tmp/linkyo-db.lock`; the generated types are unchanged.
- **Budgets.** See "Page code" above and [0008](0008-public-page-rendering.md): `/<locale>/p/<slug>` 34,226 B
  (+115 B), `/u/<username>` +116 B, `/app` +28 B, the HTML of `/de` 55,077 B. No Supabase chunk in the `/app` routes,
  and no secret in `.next/static`.
- **e2e**, desktop and mobile. The smoke filter `app.spec` matches every `*-app.spec.ts`, so the gate ran all of them
  with `long-lists-app.spec.ts`: 1,533 passed, 464 skipped (`@real`, `@measure` and the stub cases), 20 failed. None of
  the 20 comes from this change:
  - `cards-rails-app.spec.ts:100`, 18 cases ("every row keeps 12 px between its cards"): the sample shows four rails
    where the test expects three. It fails in the same way on a build of `9e9472a`.
  - `plan-app.spec.ts:204` on the phone: axe reports the colour contrast of one element. It fails in the same way at
    `9e9472a`, and passed on the lane's build when run again.
  - `portfolio-page-app.spec.ts:388`, Werkbogen in Arabic: axe reports the colour contrast of one control. It passed
    when run again, on the lane's build and at `9e9472a`.
- **Found in the screenshots and fixed.** On a 390 px phone a folded show's problem line ended in "…" beside the
  row's buttons ("Datum und Stadt f…", in Arabic cut inside a word), which the lane gate's "nothing is cut off" had
  missed. The line now wraps beside its icon (`FoldRow`), and `long-lists-app.spec.ts` checks after the paste-20 save
  that no problem line is clipped at 390 px.
- **After the fix**, on a new demo build: lint, types and unit tests pass again, the budgets are as above, and the
  specs that open the dashboard's sheets or the creator page (`long-lists-app`, `app`, `app-mode-app`,
  `dashboard-fixes-app`, `dashboard-layout-app`, `dashboard-polish`, `ui-fixes-app`, `touch-targets`,
  `portfolio-editor-app`, `console-theme-app`, `nav-panel-app`, `palette-app`, `design-system-v2-app`,
  `public-page-app`, `creator-privacy-app`, `security-headers-app`) pass on desktop and phone: 423 passed, 107 skipped,
  none failed. `stub-app.spec.ts`, on its own stub build (the stub on the lane's port 55401), passes: 46 of 46.
- **Screenshots** at 320, 390, 1440 and 1920 in de and ar, light and dark: the sample's gallery and its closed and
  open fold, the gallery's Edit sheet at 49 and 50 photos, the events Edit sheet at 100 shows and the paste-20 save.
  Arabic is mirrored, there is no shadow and no underline, and the dashboard is black and grey. At 320 px a venue line
  on the creator page ends in "…", as it did before this change.

## Consequences

- **Budgets.**
  - `/<locale>/p/<slug>` uses 34,226 of its 35,000 B, leaving 774 B for the next island change.
  - `/app` is unchanged within 28 B.
  - The input delay with 100 shows is 320 ms at p50 on a 4× slower CPU, which needs a follow-up in the editor.
- **Reuse.** The `past-events` and `ticketmaster` features reuse the fold, `byDate` and the constants.
- **Storage.**
  - A full gallery takes about 12.5 MB in Storage, by the specification's estimate (not measured here).
  - Pictures of a stopped batch, and of removed photos, stay until the account is deleted. The follow-up is a sweep
    through `storage_purge` that counts files referenced by any page version, proposal or draft as live.
- **History.** `site_versions` keeps up to 30 snapshots per account, so larger blocks grow the history accordingly: by
  the specification's estimate about 1.3 MB typical and about 6.6 MB worst case of raw JSON per account.
- **Moderation.** Moderation hides whole blocks, so one notice can hide 50 photos; the statement of reasons names the
  block. The follow-up is removing a single photo.
- **The demo.** Its gallery pictures are smaller than a real account's (480 px against 1080 px).
- **Known edges.**
  - The project form shows a batch failure only in its Pictures panel.
  - A description typed into a gallery photo while its replacement uploads is replaced by the description the photo
    had when **Foto ersetzen** was pressed (`ImageInput` hands back the picture it was drawn with).

## The hour of a show (programme D4.2, 2026-12-23)

The hour hung on the end of the venue ("Uber Arena · 20:00"), on a line that is cut with "…", so a long venue swallowed it. A row
now reads: the title, the venue on its line, "Sa · 20:00" on a line of its own that wraps and is never cut, then the status
(`poster/events.tsx`, `data-event-time`). The weekday comes from the show's date, in the page's language. It is a `<span>`: the row's
`<time datetime>` stays the one element machines read, and the specs count shows by it. A row with an hour is one line taller.
`e2e/event-time.spec.ts` holds it at 390 and 320 px, at 320 px with letters twice as large too.
