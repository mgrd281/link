# 0120 — Earlier versions of a page, and restoring one

**Status.** Accepted (2026-12-12). Built on lane A (`claude/wip-a`), not yet merged; the lead runs the build, the
Playwright specs and the commit. Migration `20261212100000_version_history.sql` is local only (go-live step 11 in
`docs/SUPABASE_SETUP.md`). Builds on [0008](0008-public-page-rendering.md) (budgets), [0087](0087-app-mode.md) (app
mode), [0088](0088-app-sync.md) (the store's revision check), [0096](0096-bigger-galleries-and-date-lists.md)
(page files stay while editing) and [0098](0098-manual-publishing.md) (the working copy and the published copy); flat
([0037](0037-no-shadows.md)), without underlines ([0041](0041-no-underlines.md)), black and grey
([0062](0062-black-and-grey-dashboard.md)).

## Context

- The schema has kept a page's history since the first migration: `public.site_versions`, written only by the trigger
  `sites_history` (before a change of `page` or `theme`, the row as it was, at most once per ten minutes of editing,
  the newest 30 per account), readable by the owner through row-level security. Nothing in the app read it.
- Creators asked for a way back after a bad edit, an AI draft they took too quickly, or a change they made on another
  device. Undo covers only the open session.
- Constraints: the dashboard's first load (`/[locale]/app`) had 48 B left; restoring must not bypass the save path
  (autosave, conflicts, manual publishing); nothing a restore brings back may unpause a page, change its address or
  republish it behind the creator's back; the demo keeps everything in one `localStorage` key (`linkyo.demo.v1`).

## Decision

1. **Where it lives: Settings › Versionen** (`/[locale]/app/settings/versions`), a Settings pane of its own
   (`SETTINGS_PANES`, a row in "Deine Seite" right after Sichtbarkeit, the rail's section panel, the palette word
   `versions`, a pushed screen on phones). It is about the whole page and its look, not one block, so it does not
   belong in the Page editor; a route of its own keeps every byte of it out of the first load. Rejected: a sheet in
   the Page screen (its code would join the editor's chunk), a card on Home (first load), a menu in the save status
   (too hidden, and no room for a list on phones).
2. **The list:** newest first, at most 30, each row a button with how long ago (relative, Latin digits in Arabic) and
   when (the absolute date and time in the browser's zone) in a `<time datetime>`. A version is dated by when its state
   was **saved** (`saved_at`, new), not when it was replaced (`created_at`, which can be days later); rows kept
   before this migration have no `saved_at` and are dated by `created_at`. Loading, failed (with "Erneut versuchen")
   and empty states.
3. **The preview:** a sheet (`detent="large"`, beside the preview on laptops) draws the version with the dashboard's
   own renderer (`PosterRenderer` with `preview`, loaded lazily as `preview.tsx` does), inert, inside a named region,
   with the connected tour dates merged as in the live preview (`useFeedMerge`). Read-only: nothing changes until the
   creator restores. When the version equals the page now, the sheet says so and Restore is disabled.
4. **Restoring** asks first (`ConfirmDialog`, not destructive, focus on Cancel): what comes back, that the page as it
   is now stays as a version, that it can be undone, and, under manual publishing, that visitors see it only once it
   is published (otherwise: at once). Then, in order:
   1. `accountStore.flush()`: a pending save lands first, so what is kept is what is stored;
   2. the page as it is now becomes the newest version: `keep_my_page_version()` (real) or `keepDemoVersion()`
      (demo), whatever the ten minutes say, unless the newest version holds it already. If this fails, nothing is
      restored and a toast says so. So the state a restore replaces is always in the list, and restoring it again
      undoes the restore, also after the session;
   3. one `replace` of the editor's document with `restoredDoc(version, now)`: **one undo step**, saved by autosave
      through the normal path (the store's revision check, conflicts as ADR 0088), and under manual publishing a
      change of the working copy like any other: it waits for "Veröffentlichen". With manual publishing off it is a
      normal save, public within the page's cache minute;
   4. a toast "Version wiederhergestellt" with Undo (which takes back the restore only while nothing was changed
      after it) and, under manual publishing, the usual "not public yet" note.
5. **What a restore never changes:** the visibility settings (pause, search, QR, the credit of ADR 0121) and the media
   kit (`withSettings`, as every `replace` does), the address and the blue check (server keys, taken from the page
   now), whether a live block is on air (`isLive`, `viewers` from the block now with the same id, else off), the legal
   notice (`sites.legal` is a column of its own; the version's copy is never read back) and the published copy.
6. **No version on publish.** Publishing does not change `sites.page`, so the trigger keeps nothing then
   (`manual_publishing.test.sql` already asserts it). The published copy is `site_releases`, and "Änderungen
   verwerfen" (ADR 0098) already brings it back into the working copy; a second copy in the history would only push
   older versions out. The ten minutes and the 30 stay as they are: about a working day of steady editing, small
   enough for the 1 MB page limit times 30, and the list fits one screen.

## Details

- **SQL** (`20261212100000_version_history.sql`):
  - `site_versions.saved_at timestamptz` (nullable, see 2);
  - `sites_history()` replaced with core's whole body plus `saved_at = old.updated_at` (same rule: ten minutes,
    30 versions, a change of the legal notice alone keeps nothing);
  - `keep_my_page_version() returns timestamptz`: security definer, `search_path = ''`, `authenticated` only; the
    caller's `{page, theme, legal}` dated by `updated_at`, deduplicated against the newest version's page and theme,
    trimmed to 30; `linkyo:notFound` without a user or page, `linkyo:forbidden` for an inactive account; it writes
    only the caller's history (the `sites` row, its `updated_at` and the release stay);
  - `anon` loses `select` on `site_versions` (RLS gave visitors no row already; now as `site_releases`).
- **Reads (real):** `site_versions` through RLS with the account named too, only `id, created_at, saved_at` for the
  list, `snapshot` for one version, read again after each save. A snapshot is checked like an imported file
  (`parseSite`, shared with `import.ts`); one that no longer parses says "lässt sich nicht mehr anzeigen".
- **The demo** keeps `versions[accountId]` in `linkyo.demo.v1` (`{id, createdAt, savedAt, snapshot: {page, theme}}`;
  no legal notice). `LocalAccountStore.updateSite` applies the same rule as the trigger (`withVersion`: ten minutes,
  page or theme changed, 30); on a full storage the oldest versions give way, half at a time, and only a save that
  does not fit without any fails as before. Everything else (the list, one version, keeping before a restore) is read
  and written by the lazy `features/app/versions/versions.ts` straight under the store's key, so the first-load store
  carries only the rule. Export and account deletion include them.
- **Pictures:** page files are not deleted while the account exists (ADR 0096), so a restored version's photos still
  load. A demo photo inside the page document is copied into each version; the halving above handles the quota.
- **Moderation:** the team hides blocks by id (`moderation_decisions`), so a restored block keeps its decision.
- **Privacy:** the Datenschutz names the versions under "Konten und Datenbank" (at most 30, with when they were saved,
  never shown to visitors) and the retention list ("die letzten 30; ältere löschen wir, sobald eine neue hinzukommt,
  alle beim Löschen Ihres Kontos"), both marked for the lawyer's review. The data export lists them
  (`versions: [{keptAt, savedAt, snapshot}]`); deleting the account deletes them (cascade, tested).
- **Words:** `app.versions.*`, `app.settings.panes.versions`, `app.settings.rows.versions`,
  `app.palette.words.versions` in de, en and ar ("Linkyo" in `<bdi>` in Arabic). No help article yet.
- **Not built:** the team console does not show versions; no diff between versions; no names or pins for a version.

## Tests

- `features/app/versions/versions.test.ts`: `restoredDoc` (what comes back, what stays, live status), `parseVersion`,
  `versionRows` (dated by `saved_at`, else `created_at`), the demo's list, read, keep (deduplicated, unique ids, 30,
  a full storage).
- `features/account/local-store.test.ts`, "earlier versions of the page (ADR 0120)": the ten minutes, nothing for a
  change outside page and look, 30, export and deletion, a full storage.
- `features/account/supabase-store.test.ts`: the export's versions, scoped to the account, empty on an error.
- `features/app/routes.test.ts`: the pane and its title; `features/legal/texts.test.ts`: the two Datenschutz passages.
- `supabase/tests/version_history.test.sql` (pgTAP): RLS and no client writes, no `anon` select; the trigger's
  `saved_at`; owners read only their own rows; `keep_my_page_version()` (keeps, deduplicates, ignores the ten minutes,
  refuses without a user, a page or an active account, 30); deletion with the account.
- `apps/web/e2e/versions-app.spec.ts` (demo build, desktop and mobile, de and ar): the list (order, `<time>`, Latin
  digits in Arabic), axe in light and dark, the sheet's preview (inert) and axe, the question (manual-publishing
  wording, Cancel focused) and axe, restore (visibility kept, the page now kept as the newest version, the restore's
  save keeps nothing more), Undo, "looks exactly like this" with Restore disabled; an empty list in German.
- No `@real` spec: real accounts differ only in the store (pgTAP and the store's unit tests cover the reads, the
  function and the export); the restore itself is the same editor code.

## Budgets

Measured on the module sources (swc minify + gzip, HEAD against this change); the lead's production build is the
authority.

| Module (first load of `/[locale]/app`) | Change |
|---|---|
| `features/account/local-store.ts` | −220 B: `+` the `withVersion` rule, the save loop, export and deletion; `−` the two demo team reads moved to `features/referrals/demo-team.ts` (only the team console loads them) |
| `features/app/routes.ts` | +19 B (the route, its grown width, the pane) |
| `packages/blocks/src/schema.ts` | +7 B (ADR 0121's `visibility.credit`) |
| Total | about −194 B |

The screen, its sheet and the helpers are a route of their own and the renderer is loaded lazily, as in the preview.
Creator pages: unchanged by this ADR.

## Rollback

`drop function public.keep_my_page_version();`, `sites_history()` again as `20261119100000_core.sql` has it,
`alter table public.site_versions drop column saved_at;`, `grant select on public.site_versions to anon;`. The app: take
the route, the Settings row and the pane out (`routes.ts`, `settings-screen.tsx`, `command-palette.tsx`). Without the
migration the screen shows its error and restores nothing, and the export lists no versions.

## Open points

- A help article ("Versionen") and a link from the editor's save status.
- Versions kept before `saved_at` are dated by when they were replaced; they leave the list within 30 versions.
- A restored version that names an artist whose tour-date feed was since swept shows those dates only after the next
  refresh (ADR 0104).
- Real-account behaviour is covered by pgTAP and unit tests only; an `@real` run of the e2e flow would confirm the
  timing of `flush()`, the function and the autosave against the hosted stack.
