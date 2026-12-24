# 0098 — Manual publishing: a published copy beside the working copy

**Status.** Accepted (2026-12-03). Feature "drafts" of the wave-1 build plan, built in eight slices on lane B; this
file is written by slice 7 (tests and documents). Builds on [0067](0067-going-live.md) (public pages cached a
minute), [0088](0088-app-sync.md) (the row version as the save guard), [0091](0091-visibility-and-palette.md)
(settings in the page document) and [0095](0095-media-kit.md) ("settings, not content"), and on
[0062](0062-black-and-grey-dashboard.md) for the dashboard's palette. Amended by [0135](0135-one-notice-at-a-time.md)
(2026-12-23): the switch stands in Settings › Veröffentlichen, a pane of its own, not in Sichtbarkeit; Home's offer stands under
the next step and keeps its place there; Home's panel with changes is one of Home's notices.

**Context.**

- Every saved change is public at once (`features/account/visitor-news.ts`, `features/creator/revalidate.ts`).
- There is one page document per account (`sites.page` and `sites.theme`, `20261119100000_core.sql`).
- Other link-in-bio products keep changes private until the creator publishes them.
- What Linkyo had covered parts only, and none of them a redesign: the block switch, the schedule, the pause, and AI
  drafts and proposals that wait for Apply.

**Decision, in short.** A creator can switch on "Manuell veröffentlichen". From then on visitors see a copy of the
page taken when it was last published; the editor keeps saving the working copy exactly as before, and one button
("Änderungen veröffentlichen") makes the working copy the published one. New accounts start with it on.

## Decisions

1. **Default and switch.** The mode is on for accounts that finish the welcome flow after this release: the owner's
   answer to D1 (build plan OD-2, 2026-12-02) is "yes". `MANUAL_FOR_NEW_ACCOUNTS` in
   `features/publishing/release.ts` is the one constant (typed `boolean`, so turning it off is a one-word change and
   no dead-code warning). Existing accounts get a dismissible offer on Home (`PublishingIntro`, remembered per account
   in `localStorage`), and everyone has the switch in Settings › Sichtbarkeit. It is free on every plan.
2. **The working copy stays where it is.** `sites.page` and `sites.theme` and every writer are unchanged, and so are
   `sites_guard`, `sites_history` and the row version of ADR 0088. **`sites_guard` needs no change:**
   - the guard exists so that the badge and the address on a page come from `profiles`, and to version the row;
   - releases are never written by clients (no insert, update or delete grants). Security-definer functions copy
     them from the guarded `sites` row, so a release holds the badge and address the guard wrote at publish time;
   - `shown_page` and `public_page()` overlay both again at read time, from the working copy and from `profiles`
     (pgTAP case 7);
   - a guard on `site_releases` would protect against a writer that does not exist.
3. **The published copy is a row of its own**, `public.site_releases` (`profile_id` primary key and foreign key to
   `sites`, `page`, `theme`, `published_at`; 1 MB cap). There is one row per account, only while the mode is on. Owners
   read their own; nobody writes it but `start_manual_publishing()`, `publish_my_page(expected)` (refused with
   `linkyo:stale` when `expected` is not the row's `updated_at`) and `stop_manual_publishing(expected)`. All three are
   `security definer`, `authenticated` only.
4. **What visitors see is `shown_page(working, release)`**, inside `public_page()`:
   - the release's content (`release_copy()` leaves `profile.visibility` and `profile.mediaKit` out of it);
   - the working copy's live settings (`profile.visibility`: the pause, search engines, search texts and, since
     [0101](0101-desktop-qr.md), the QR code on computers `desktopQr`; `profile.mediaKit`) and server keys
     (`username`, `verified`). The owner-facing lists of what always applies at once (`app.publishing.setting.always`,
     `app.publishing.sheet.always`, `help.articles.veroeffentlichen.body[2]`) name each of them;
   - the live status of live blocks (`LIVE_BLOCK_FIELDS.live = ["isLive", "viewers"]`, matched by id). A player's
     `playback` is content and waits for "Veröffentlichen", like the video block's (build plan I-10);
   - **hide wins, one way:** a published block switched off in the working copy is hidden at once; switching it on
     again waits for a publish;
   - the badge and address are overlaid again from `profiles`; the legal notice is the working one;
   - `updatedAt` is the publish time.

   Without a release the answer is byte-identical to before (pgTAP, for every account without one).
   `features/publishing/release.ts` mirrors the key lists and the hide rule, and `mirror.test.ts` reads the migration.
5. **Everything visitor-facing reads `public_page()` or `shown_page()`**, never `sites.page`: project pages, the media
   kit, documents, cards, the stats click check, the inviter's name and the team's moderation list (shown blocks
   first; blocks only in the working copy are marked `unpublished`), and past-events' daily refresh
   (`pages_due_refresh`, replaced at the merge, see "Deviations"). Future readers do the same: `public_header`,
   checkout, forms and booking blocks (for bookings, see the I-20 note below).
   **`public_page()` is one chain** (build plan I-2): media kit → drafts (`shown_page`, a lateral `v`) → hero
   (`public_header(v.page, …)`) → e-mail list → payments → bookings. Each writer copies the newest body.
   `features/creator/public-page-anatomy.test.ts` reads the newest definition (by file name order) and asserts one
   marker per landed feature (`shown_page(` and `site_releases` for this one); each later lane adds its line.
6. **Publishing is one server route**, `POST /api/account/publish` with `{ action: "start" | "publish" | "stop",
   expected }`:
   - Bearer token; 60 calls a minute per address before Auth is asked, 10 per account after it; 403 from a blocked
     address; a zod body of at most 1 KB, `expected` (1 to 64 characters) required to publish or stop;
   - it runs the RPC as the user and maps the database's refusals to 409 `stale` (with the current `updatedAt` as a
     hint), 409 `notManual`, 409 `notReady`, 404 `notFound` and 403 `suspended`; 409 `unavailable` without
     accounts, the flag or the secret key, and for a missing function (`PGRST202`, `42883`); an Auth outage is 503;
     an `expected` the database cannot read as a time (`22007`, `22008`) is 422 `invalidBody` (path `expected`);
   - a publish or a stop drops the cache of the page, its media kit and every project page of **both** copies, once
     the RPC has succeeded and before its answer's shape is checked (the database may have changed what visitors see
     even when the answer is odd); a start drops nothing. An ordinary save drops it only when visitors get something
     new by it (`visitorsGet`): with a release that is a hide, a live status or a live setting.
   - Server readers of the release use `readRelease(db, id)` (`features/publishing/server.ts`), the only one. It reads
     the row on its own (never as an embed), answers `none` while the flag is off or when the database has no such
     table (`PGRST200`, `PGRST205`, `42P01`), `unknown` on any other error, and never throws. `projectSlugsOf`
     unions the project addresses of both copies, so deleting, suspending or moving an account also drops project
     pages that only the release still shows.
   - `POST /api/app/page` (the iPhone app, ADR 0088) answers `published`: `true` without a release, `false` while the
     change waits for "Veröffentlichen", and leaves it out when the release cannot be read. A missing table never turns
     a write into a 502.
7. **Nothing unseen is published.** The store takes its `revision` before the flush and compares after it:
   - a revision that moved (a foreign version met by the flush) answers `stale` without posting;
   - otherwise it posts the flushed version. A `stale` answer gets one retry after another flush and
     `adoptServerVersion`, when only this tab's own late save or the server (badge, address) moved the row;
   - a foreign change after the flush reloads and answers `stale`. The toast follows `publishToastKind`, so `stale`
     never comes with "Veröffentlicht".
8. **Discard is a client-side replace** with what visitors see (`discardDoc`, one undo step, saved by autosave),
   after a forced release refresh for real accounts. There is no server call.
9. **The private preview is the dashboard's own "View my page"**, with "Mit Änderungen | Live" (`?show=live`,
   written with `history.replaceState`). There is no shareable link in this version. Surfaces outside the shell's
   frame carry `data-console="local"` themselves, only when their caller passes `console` (`consoleSurface()` in
   `packages/ui`, used by `Sheet`, `ConfirmDialog` and `Toaster`).
10. **Words:** Veröffentlichen / Änderungen veröffentlichen, Änderungen, Vorschau, Live (`app.publishing` in de, en
    and ar). Never "Entwurf": AI drafts own that word. The code says "release".
11. **Files:** nothing is deleted because it left the working copy. Any sweeper must count `site_releases` and delete
    only through `storage_purge`.
12. **Claims follow the build:** pricing (Free's line, after media; "planned" without the flag), `/funktionen` (a
    point after the page group's) and the help article `veroeffentlichen` say "now" only while
    `siteState().publishing`. The article carries `requires: "publishing"` (build plan I-19), the one field the wave-0
    scaffold added (I-21) and every later lane reuses. The three legal passages of the spec's §6 follow
    `LegalOptions.publishing`, and the launch guard reads `legalDocs()` in its fullest form, so they are checked too.
13. **Rollout:**
    1. the earlier local-only migrations (`reports`, `media_kit`, and any wave-1 migration before this one) go to the
       hosted project in name order, with the founder's go-ahead and a read-only `pg_proc` check after each;
    2. then this migration, with its own checks (`docs/SUPABASE_SETUP.md`, "Go-live order");
    3. then `NEXT_PUBLIC_MANUAL_PUBLISHING=1`.

    Every reader degrades if the flag comes first (the store's `PGRST200` fallback hides the controls,
    `readRelease` answers `none`, the route answers `unavailable`). The demo always has the feature, in
    `localStorage` (`linkyo.demo.v1`, the release beside the site).

    **Rolling back** is not "unset the flag". The flag steers only the dashboard and the route; `public_page()` serves
    a release whenever a row exists. Unset alone, every account with a release keeps its frozen page for visitors,
    while its owner loses the switch, the Publish button and the route (409 `unavailable`): no way to publish or to
    switch off. So a rollback is: unset `NEXT_PUBLIC_MANUAL_PUBLISHING` and redeploy (no new releases from then on),
    then at once, with the founder's go-ahead, `delete from public.site_releases;` on the hosted project, and check
    `select count(*) = 0 from public.site_releases;`. Visitors then see each working copy, including changes that were
    still private, within the one-minute cache window (a statement in the database tells no server).
    `docs/SUPABASE_SETUP.md` lists the same steps.

## Consequences

- Visitors never see half-finished pages of creators with the mode on.
- There is one more table and five functions (`release_copy`, `shown_page` and the three writers) to keep in the
  security review.
- Five `public_page()` writers this wave must coordinate (the anatomy test).
- The iPhone app needs its own Publish later; until then `published: false` tells it a change is private.
- Budgets: creator pages unchanged (no file under `app/u/**`, `app/[locale]/p/**` or the renderers changed). The
  dashboard's first load is measured below.

**Supersedes / amends:** none. It amends nothing in ADR 0088 (the row version stays the save guard; 0088 gains a
dated note on `published`) and extends ADR 0095's "settings, not content" to the published copy.

## How it was built

| Slice | Commit | What |
|---|---|---|
| 1 | `2eb74e4` | The pure rules: `release.ts` (mirror of `release_copy` and `shown_page`, `hasUnpublished`, `hiddenReleased`, `discardDoc`), `diff.ts`, `client.ts`, `outcome.ts`, `enrich-tracker.ts`; `canonical()` moved to `lib/canonical-json.ts`; `lib/flags.ts` gains `manualPublishingEnabled` (always on in the demo, exactly `"1"` with real accounts) |
| 2 | `3ad0d97` | Migration `20261204100000_manual_publishing.sql` (a precondition block that refuses to run before `reports` and `media_kit`), pgTAP `manual_publishing.test.sql` (cases 1–16), the generated types, `mirror.test.ts`, `public-page-anatomy.test.ts` |
| 3 | `8f28932` | The route, `readRelease`, `projectSlugsOf`, `published` on `/api/app/page`, the claims and the legal passages |
| 4 | `6ef4ed1` | The stores (below) |
| 5 | `9e8e167`, `3aa7d47` | `consoleSurface()` in the kit; `PublishingProvider`, the button, the panel, the status, the sheet |
| 6 | `868777d` | Settings, the private preview, Home's panel and offer, on for new accounts |
| 7 | `5659a2b`, `03a7ea6` | E2E with axe, the existing specs, this ADR and the documents |
| Lane gate | `90548b6`, `8e5cf53`, `faaf86d`, this one | `SwitchListRow` in its own module; Home's offer and the actions in lazy chunks (Budgets) |

**The stores (slice 4).** The demo store keeps the release with the site in `linkyo.demo.v1`; switching on needs a
finished welcome flow (`notReady`) and keeps an existing copy, switching off drops it, publishing replaces it, and none
of them moves the page's version; a full storage answers `serverError`. The Supabase store reads the row with the
release embedded (`SITE_SELECT`, only while the flag is on; the insert keeps `"*"`). A `PGRST200` answer is read again
without the embed and marks publishing unavailable for the session, as does the route's `unavailable`.
`fromRow(row, previous)` keeps the known release when a read has no release key. It compares releases by their exact
`publishedAt` and their content, keeps `baseContent` for the late-save check, counts `releaseSets`, answers
`serverError` without a token, and `readRow` keeps its guarded line. `refreshRelease` runs on focus and when the tab
comes back, at most every 30 s unless forced, after every switch-on (forced), and never puts back a copy older than
this tab's own publish; nor does a read of the whole row (`readSite`, review fix 2026-12-03).

**The dashboard (slices 5 and 6).** The provider and its actions use `next/navigation`'s path and router, not
`@/i18n/navigation`, so `site-context.tsx` stays loadable in Node unit tests; the toast's "Ansehen" pushes
`/${locale}/app/preview?show=live`. A publish control that disappears while focused hands focus to the screen's title
(`handOffFocus`; `publishReturnTarget` is the checked segment on `/app/preview`, else `main h1`). The phone bar has
one 44 px slot (`BarSlot`): a save error or an unsaved legal notice comes first (nothing can be published then);
otherwise, while changes wait, the Publish button, with the save status reduced to its words for screen readers. The
sheet loads through `next/dynamic` only, stays open only after `failed` or `tooMany`, and Enter on it confirms. The
welcome flow's `finish()` ends with `startByDefault()`, busy from its start, so Home never offers the switch
meanwhile; the offer hides while any publishing operation runs, and `rememberIntroDone` (an extra export of
`publishing-intro.tsx`, also called by Settings' switch) keeps it gone. `?show=live` is written with
`history.replaceState(null, …)` and read with `useSearchParams`, not `router.replace`, which would fetch the route
again. `HelpLink` takes a `label` (the Settings link reads `setting.label`); `SwitchListRow` takes `busy` and moved
into its own module (`settings/switch-list-row.tsx`), so the switch and the media kit's editor no longer import
Settings › Sichtbarkeit (`boundaries.test.ts`). In the demo, Settings' status line combines the mode's state (only
while on: there is no public page) with the demo note. On `/app/preview` the paused note and the strip stand in one
wrapper with `data-console="local"`, which also takes `bg-surface` while the owner's bar waits at the top, so the band
under the bar is dashboard chrome. While the privacy notice puts the bar at the top, the screen measures it into
`--owner-bar-h`, and `scroll-padding-top: calc(var(--owner-bar-h) + var(--spacing-2))` keeps the notes and a focused
control clear of it. The design-tokens rule "never `data-console` outside the shell" has one exception,
`consoleSurface()`; the team-area guard checks that the team console, the design system and the prototypes never pass
`console`.

## Budgets (measured 2026-12-03 at the lane gate, `apps/web/scripts/check-route-budgets.mjs`)

| Budget | Before (ADR 0095's final gate) | Demo build | Build with real accounts and the flag |
|---|---|---|---|
| `/[locale]/app` first load, 350 KB | 330.7 KB (330,697 B) | 333.3 KB (333,264 B) | 333.3 KB (333,253 B) |
| `/u/[username]`, `/u/[username]/[project]`, `/u/[username]/media-kit` | 32.3, 24.4, 29.2 KB | unchanged | unchanged |
| `/[locale]/p/[slug]`, `/[locale]/p/[slug]/[project]`, `/[locale]/p/[slug]/media-kit` | 34.1, 27.5, 30.7 KB | unchanged | unchanged |
| HTML `/de`, 60 KB | — | 55.2 KB | 56.2 KB |
| Largest link card, 300 KB | — | 233.1 KB | 233.1 KB |
| Supabase code in a demo `/app` chunk | 0 | 0 | — |

Every budget is met. Slice 7's builds put the dashboard at 335.1 KB (335,122 B), 4.4 KB over the base: above the
specification's target (≤ 334.5 KB) and the build plan's allowance for this feature (3.5 KB, so 334.2 KB). The lane
gate made two moves before the merge. Home's offer (`PublishingIntro`) loads through `publishing-intro-lazy.tsx`
(`next/dynamic`, `ssr: false`), and only for an account it could be offered to: the specification's own remedy. What
the controls do (publish, the switch, the discard's yes and the toasts they end with) left the provider for
`actions.ts` (`usePublishActions()`), which only the lazy sheet, the lazy offer and Settings' switch import; the
provider keeps what they share as `ops` (one operation at a time, what is true now, closing the sheet). The first
load is now 2.6 KB over the base (−1,858 B), within both. `publishing/boundaries.test.ts` holds both edges.

### At the merge (2026-12-03, on top of past events)

| Budget | Before (past events' merge) | Demo build | Build with real accounts and the flag |
|---|---|---|---|
| `/[locale]/app` first load, 350 KB | 331.1 KB (331,130 B) | 334.3 KB (334,339 B: +3,209 B of the 3.5 KB allowance) | 334.3 KB (334,322 B) |
| `/u/[username]`, `/u/[username]/[project]`, `/u/[username]/media-kit` | 32.5, 24.4, 29.2 KB | unchanged to the byte | unchanged |
| `/[locale]/p/[slug]`, `/[locale]/p/[slug]/[project]`, `/[locale]/p/[slug]/media-kit` | 34.2, 27.5, 30.7 KB | unchanged to the byte | unchanged (±1 B) |
| HTML `/de`, 60 KB | 55.1 KB (55,082 B) | 55.2 KB (55,196 B) | 56.2 KB (56,177 B) |
| Largest link card, 300 KB | 233.1 KB | 233.1 KB | 233.1 KB |
| Website words in Arabic (`SITE`), 9,000 B | 8,976 B | 8,976 B | — |
| Supabase code in a demo `/app` chunk | 0 | 0 | — |

`/de` grew by Free's "Manuell veröffentlichen" line (+114 B, 14 B over the build plan's 0.1 KB per pricing line; 4.8 KB
left). `app.preview.labelManual` would have put the Arabic `SITE` words at 8,990 B: only the dashboard reads it, under
the dashboard's provider, so `SITE_EXCLUDES` (`i18n/client-messages.ts`, PLAN I-15) leaves it out.

**Merge gate.** pgTAP: 13 files, 1,219 tests (case 17 is the daily refresh). Unit: web 3,431 passed (the 3 skips in
`limits.test.ts` were there before), blocks 484, tokens 87, ui 51, config 84; the golden did not change. No secret in
the static output of either build. Playwright on the demo build, desktop and mobile: this feature's specs, those its
specification's §10 names and the smoke set, 409 passed; two failed and were fixed. `app.spec.ts` and
`ui-fixes-app.spec.ts` named a new account's preview column "Live preview", which the account calls "Preview of your
changes" since it has the mode on (D1); and the offer's 44 px case probed the placeholder card (its buttons
`aria-disabled`) before the real one arrived. Those two, `ui-fixes-app` and the specs that open "View my page"
(`app-mode`, `brands-actions`, `creator-polish`, `link-code`, `media-kit-editor`, `portfolio-editor`) then passed
(207). The stub build's `stub-app` passed (46). On the build with real accounts and the flag, the `@real` cases of
`publishing-app`, `app-sync-app`, `past-events-app`, `public-page-app`, `reports-app`, `ai-build-app`, `plan-app`,
`creator-trust-app`, `not-found-app`, `analytics-real` and `long-lists-app` passed (135) but one `reports-app` case on
both projects: `/melden` is prerendered at build time and offers the form only when the build has
`SUPABASE_SECRET_KEY`, which the gate's build had not. Rebuilt with it, `reports-app` passed (6); nothing of this
feature is involved. `@global` passed (2).

**Seen on the screens.** The section panel's foot put "Demo" between "Gespeichert," and "nicht veröffentlicht" (German
and Arabic, 1440 and 1920 px). It wraps now (`nav.tsx`): the status keeps its words together, "Demo" goes under it.

## Deviations from the specification

- **E2E demo case 7 (hide wins), the second half.** Switching a published block on again makes the working copy equal
  to the release, so the button does not appear by itself and Live shows the block again. The spec's sentence ("the
  button appears, and Live still hides it until Publish") holds when the release itself has the block off. The test
  does that, as pgTAP case 15 does: hide, publish together with another change, then switch it on.
- **E2E `@real` case 4 (a badge-only change).** `admin_set_verified` needs a team permission, so the test does what it
  does with the service role between the flush and the RPC (`profiles.verified`, and `sites.updated_at` touched).
- **E2E `@real` case 9 (the console palette from `/app/preview`)** runs in the demo build, in
  `console-theme-app.spec.ts`, where it checks the sheet, the discard dialog and the toast in light and dark, and
  that the page under the strip keeps its own colours.
- **E2E `@real` case 8 (the team hides a block only the release has)** polls the visitor's page for up to 10 s.
  `public_page()` hides the block as soon as the decision is stored, but a visit sent the moment the console shows its
  toast still got the cached page on both projects of the first run: the decision's route drops the cache as it ends.
  `reports-app.spec.ts` waits for the card to go first and so never met it. The publish route has no such gap in
  these runs (case 1 reads the very next visit).
- **`pages_due_refresh`** (merge into the integration branch, 2026-12-03). At the lane gate past-events, which brings
  the function, was on no branch, so there was no body to copy. Past-events merged first, and at this merge the
  migration replaces it with the newest body, from `20261203100000_past_events.sql`, changed in one place: the blocks
  it checks are the ones visitors see, `public.shown_page(s.page, r.page)` through `left join public.site_releases r
  on r.profile_id = s.profile_id` (spec §4.4 box). A show that ends in the published copy makes the page due; one that
  only the working copy holds does not (it is private, and a publish drops the cache itself). Without a release the
  list is the same as before (`past_events.test.sql` runs unchanged). The first statement now also refuses to run
  without `pages_due_refresh` and `block_turns_between`. pgTAP case 17 (`manual_publishing.test.sql`) covers the
  cross-feature scenario of build plan §9.3 ("drafts × past-events: `pages_due_refresh` reads the published copy"):
  a published show still listed after the working copy dropped it, an unpublished one not listed, both following
  a publish, and an account without a release as before. `public-page-anatomy.test.ts` now requires the newest
  definition to be this migration's or a later one's, with `shown_page`, the join and past-events' markers. The stamp
  `20261204100000` already sorts after every migration on the branch, so it was not restamped.
- **Switching on is idempotent on the server, so the store reads the copy back.** `start_manual_publishing()` keeps a
  release that exists already (another tab or device switched on first, or a start whose answer was lost and is tried
  again) and answers that release's time. The store takes its saved page as the copy at once, then reads the
  server's copy with a forced `refreshRelease`, one read per switch-on. Two copies count as the same only with the same
  time **and** the same content (`sameRelease`), so that read, or any later refresh when it fails, replaces a wrong
  local copy. A read of the row that started before this tab published or switched (`releaseSets` moved meanwhile)
  no longer puts the older release it carries back (`readSite` drops it; `fromRow` keeps the one held).
- **"Nothing to publish" leaves out blocks that are switched off.** The spec's `hasUnpublished` compares the whole
  page; visitors never see a block whose `visible` is false. So `hasUnpublished` and `releaseDiff` both leave such
  blocks out where visitors see neither side: a new block that is off, an edit or a move of one, or removing one
  that was hidden, is nothing to publish, and the sheet never lists "1 neuer Block" for a block nobody will see.
  Switching a hidden block on is a change ("changed", as an unhide always was). `diff.test.ts` checks that the two
  agree.
- **Open, for a later decision: a string `"false"`.** SQL hides a block when `->> 'visible' = 'false'`, which a JSON
  string `"false"` also matches; `release.ts` hides only on a boolean `false`. `pageSchema` stores only booleans, so
  the two never differ in practice, and neither side was changed.
- **For the owner or the lawyer:** the Speicherdauer item on the published version has no "[vom Anwalt zu prüfen]"
  marker, exactly as the specification's §6 gives it; the other two passages carry one (`REVIEW.check`). Add it if
  all three should.

## Review fixes 2026-12-03 (the dashboard)

- **Nothing is published past a save that stands in the way.** `usePublishBlock()` (`save-block.ts`) answers why
  publishing cannot run: an unsaved legal notice, a failed save, or a page too large to save (the save status's order).
  The phone bar's slot already showed the save status then; now the toolbar's button, the strip's button and Home's
  panel read the same answer, stay `aria-disabled` and give the reason (`app.save.<reason>`, as text in the strip and
  the panel, as the description in the toolbar, where the rail's save status shows it).
- **The preview label is `app.preview.labelManual`**, as the spec names it (§8.2), not `app.publishing.previewLabel`.
- **"Vorschau ansehen" on "View my page" itself** closes the sheet and shows "Mit Änderungen" (a link to the page
  already open changed nothing). Elsewhere it stays a link.
- **Nothing left to publish:** the sheet's discard is `aria-disabled` like its confirm, and a discard that would change
  nothing (`sameContent`) adds no undo step and no toast.
- **Settings in the demo** says only `setting.demo` (spec §3.4); "Besucher sehen die Version vom …" contradicted it.
- **Home's offer reserves its place.** The wrapper decides from the first load (`useIntroDone`, the provider) whether
  the card will show, and shows the same card (`intro-card.tsx`, buttons `aria-disabled`) while the lazy chunk loads,
  so nothing below it moves.
- **The strip's status line** is centred and balanced when it wraps on a phone, as the segments above it.

## Update 2026-12-03: bookings and payments under manual publishing (build plan I-20)

The specification's §13 said that the services shown come from `public_page()` and that checkout reads the product and
its price from it. The build plan decided otherwise, and bookings' rule wins (ADR 0110 records it in full):

- **live data**, applied at once without "Veröffentlichen": services (title, duration, price, form), hours, closures,
  rules and bookings;
- **content**, waiting for "Veröffentlichen": the booking block itself (its presence, heading and position);
- `my_bookings_state().sectionPublished` reads the published page;
- the price charged is the service row's at hold time, which is the price the booking page showed;
- §13's payments row ("product blocks and prices from the published copy") applies only to a later products feature,
  which is out of scope (OD-11).

## Verified

- Demo build (no Supabase variables), port 3102: `npx playwright test publishing-app visibility-app console-theme-app
  icons-rtl-app compact-bar-app nav-panel-app dashboard-layout-app nav-fixes-app --project desktop --project mobile`:
  133 passed, 57 skipped (the `@real` tests, and the phone-only tests on the desktop project), zero axe violations.
- `e2e/publishing-app.spec.ts` covers demo cases 1–15 of the spec's §10.3 on both projects (axe with `wcag2a`,
  `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` in en and ar, light and dark; 44 px hit tests; the top bar at 320 and
  390 in de, also during a save; the strip with the privacy notice open; focus after Publish and after Discard;
  reduced motion; no request leaving the origin) and `@real` cases 1–8. `e2e/real.ts` gains `seedRelease`.
- Existing specs: `visibility-app` (the new group, between "Deine Seite" and the texts), `app-sync-app` (`published`),
  `console-theme-app` (the sheet, dialog and toast from `/app/preview`; the editor's preview is now "Preview of your
  changes"), `icons-rtl-app` (the sheet's chevron rows flip once). The welcome-flow `@real` specs (`ai-build-app`,
  `plan-app`, `reports-app`) read no public page after an edit made through the welcome flow, so they need no
  publish step; they pass unchanged.
- Real accounts (local stack reset with every migration, a build with the local keys, `NEXT_PUBLIC_PAYMENTS=test` and
  `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, the local AI and Stripe mocks): `--grep @real --grep-invert @global --project
  desktop --project mobile` on `publishing-app app-sync-app ai-build-app plan-app reports-app`: 78 passed, and the two
  failures (`reports-app`'s footer form, desktop and mobile) passed on a re-run: `/melden` is prerendered at build time
  and the build ran without `SUPABASE_SECRET_KEY`, so it says "not yet" until its 300 s revalidation has run once
  (the same as before this feature). An earlier run met one `app-sync-app` sign-in flake (an e-mail field emptied by
  hydration) that passed in the next run.
- `lib/flags.test.ts`: the flag is in `.env.example` and in CI's build with real accounts.
  `features/app-mode/adr-contract.test.ts` passes with ADR 0088's new note.

**Update, 19 Dec 2026 (programme D1.10).** The welcome flow starts the default (`publishing.startByDefault()`) as soon
as it makes the page, as well as on its last buttons, so an owner who leaves the done step another way (a link, the
address bar) still has manual publishing on and Home shows no intro card. `e2e/publishing-app.spec.ts`: the whole
flow, then `/en/app` straight from the done step (desktop and mobile).

**Update, 24 Dec 2026 (polish, point 2).** "Veröffentlichen" has one glyph on every button, the one of its settings row
(`icons.live`): the arrow up looked like "Teilen". On phones the top bar shows the glyph alone, from `md` the word stands
beside it; its name stays "Änderungen veröffentlichen".
