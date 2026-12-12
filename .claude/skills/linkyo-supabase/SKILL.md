---
name: linkyo-supabase
description: Work on Linkyo's real accounts and database (Supabase, Frankfurt). Use when changing tables, row-level security, team-console functions, sign-up/sign-in/email flows, the SupabaseAccountStore, or when a change must work both in demo mode and with real accounts. Covers migrations, pgTAP tests, generated types and the local stack.
---

# Linkyo on Supabase

Real accounts switch on when `NEXT_PUBLIC_SUPABASE_URL` and a publishable key are set; without
them the demo store runs. Both must keep working (ADR 0030).

## Map

| What | Where |
|---|---|
| Schema, RLS, functions | `supabase/migrations/*.sql`: core (profiles, sites, history, public_page), security (sign_ins, blocked_ips, retention), team (roles, audit, billing, notes, `admin_*` functions), referrals (the invite program, ADR 0064: codes, `referrals`, `rewards`, `verification_requests`, `settle_referral`, hourly cron); v7: `public_pages` (`block_is_public`, the filtered `public_page`, reserved names), `media` (Storage buckets `media`/`briefing`/`deliverables`, their policies, `storage_purge`), `billing` (entitlements, orders, proposals, checkout intents, Stripe events, withdrawals, cancellations, `has_pro`, two daily jobs; ADR 0066), `ai` (settings, runs, budget, usage, `ai_reserve_run`/`ai_settle_run`, 5-minute cleanup; ADR 0065); after the v7 review: `review_fixes` (`legal_is_complete`, the stricter `public_page`, `has_pro`, `record_refund`) and `team_fixes` (`admin_refund_order`, `settle_withdrawal`, the withdrawal and cancellation decisions, `team_may_upload_for`, `story_handed_to_me` and their Storage policies) |
| Notice and action | `20261128100000_reports.sql`: `reports`, `moderation_decisions`, `submit_report` (service role only), `admin_reports`, `admin_moderation_target`, `admin_moderate`, `admin_lift_moderation`, `admin_moderation_counts`, `my_moderation`, `moderation_digest`, the nightly `moderation_purge` (reporters' details after 180 days); `public_page()` without restricted content; tests `reports.test.sql` |
| Media kit (ADR 0095) | `20261201100000_media_kit.sql`: `public_page()` strips `profile.mediaKit` unless the kit is on (`on` is the boolean true), the page is not paused and no `hide_block` decision for `profile.mediaKit` is in force; the team's pseudo-target `profile.mediaKit` (type `mediaKit`, label `Media-Kit`, after the blocks) in `admin_moderation_target` and `admin_moderate`; tests `media_kit.test.sql`. The app names it in the reader's language (`MEDIA_KIT_TARGET` in `features/moderation/types.ts`); the kit is never a column or a table. **Go-live blocker:** this migration must reach the hosted project before real accounts go live |
| Past events (ADR 0097) | `20261203100000_past_events.sql`: `event_day_end(day)` (the date's UTC midnight + 36 h; null for anything that is not a real `YYYY-MM-DD`, never an error), `block_turns_between(block, since, until)` (a show ends or a schedule starts or ends in the window), `pages_due_refresh(since, until, after)` (active, onboarded pages that changed for visitors in a window of at most 7 days, 1000 names after the cursor, in name order; security definer, service role only; the two helpers revoked from every client role); tests `past_events.test.sql`; `event-end-sql.test.ts` compares the newest migration that defines `event_day_end` with `EVENT_END_HOURS` in `@linkyo/blocks/events`. `public_page()` is unchanged: ended shows are trimmed by the app, not in SQL. Read by `/api/maintenance/refresh-pages` (daily, `CRON_SECRET` or `MAINTENANCE_SECRET`); a database without it makes the route answer `creators: "skipped"`. Not applied to the hosted project (go-live order in `docs/SUPABASE_SETUP.md`) |
| Manual publishing (ADR 0098) | `20261204100000_manual_publishing.sql`: `site_releases` (the published copy, one row per account while the mode is on; owners read it, nobody writes it but `start_manual_publishing()`, `publish_my_page(expected)` and `stop_manual_publishing(expected)`), the internal `release_copy()` and `shown_page(working, release)`, and `public_page()`, `admin_moderation_target()`, `admin_moderate()`, `referral_inviter()`, `my_referrals()` and past-events' `pages_due_refresh()` reading what visitors see; tests `manual_publishing.test.sql` (cases 1–16, byte-equality without a release). App side: `features/publishing/` (`release.ts` mirrors the SQL, `server.ts` `readRelease` is the only server reader), `POST /api/account/publish`, the store's `SITE_SELECT`. **Go-live:** after `reports` and `media_kit`, then `NEXT_PUBLIC_MANUAL_PUBLISHING=1` (`docs/SUPABASE_SETUP.md`, "Go-live order") |
| Release countdown (ADR 0099) | `20261205100000_release_countdown.sql`: a precondition block (past events' `block_turns_between` and `pages_due_refresh` must exist), `release_turns_between(block, since, until)` (a music block's words change at a Berlin midnight in `[since, until)`: from 99 days before its `releaseDate` to the day after; false, never null or an error, for anything else; `stable`, `search_path = ''`, no exception block, revoked from every client role) and `block_turns_between` replaced (past events' whole body plus one call of it); tests `release_countdown.test.sql` (every case under UTC and America/Los_Angeles; a release only in the working copy does not make a page due until it is published); `release-turn-sql.test.ts` reads the newest definitions. `public_page()` and drafts' `pages_due_refresh()` are unchanged; no table, column, policy or grant. Read by the refresh's second daily run at 23:05 UTC. Not applied to the hosted project (go-live step 6 in `docs/SUPABASE_SETUP.md`) |
| Event feeds (ADR 0104) | `20261207100000_event_feeds.sql`: `event_feeds` (a feed cache keyed by account, provider and artist, not an account connection: no token, no OAuth; per-account OAuth is `public.connections`), `event_feed_calls` and `event_feed_account_calls` (the provider's daily quota: shares `sync` and `interactive`, and each account's day; service only), `page_names_feed` / `account_names_feed` (a page or the account's working **or** published copy names an artist; mirror `namedFeeds()` in `@linkyo/blocks/event-feeds`), `public_event_feeds(handle, stale_days)` (granted to `anon`: never a paused page, a `gone` feed or one read more than `stale_days` ago), `event_feed_connect` (the cap of 5: named feeds plus those connected in the last hour), `event_feeds_claim` / `event_feed_claim_one` (leases), `event_feed_store` (writes only under its claim), `event_feed_failed` (backoff; `notFound` → `gone`, `error` after 3), `event_feed_quota_take`, `event_feeds_sweep` (pg_cron `linkyo-event-feeds-sweep`, `33 3 * * *`); every write `security definer`, service role only; owners and the team read through a column grant (`FEED_COLUMNS` in `features/event-feeds/rows.ts`, `rows.test.ts` compares). `public_page()` is unchanged: the app merges (`loadPublicPage`). Tests `event_feeds.test.sql`. Read by `/api/event-feeds*` and the daily job `/api/maintenance/event-feeds` (Vercel Cron `17 4 * * *`); without the table the routes answer `unavailable` and the job `skipped: "migration"`. Not applied to the hosted project (go-live steps 7 and 8 in `docs/SUPABASE_SETUP.md`; the key only after E7). Skill `linkyo-event-feeds` |
| A show's own time zone (ADR 0104) | `20261210100000_feed_show_zones.sql`: a precondition block (event feeds' tables and helpers, `event_day_end`, `block_turns_between`, `pages_due_refresh` must exist), `feed_show_end(day, zone)` (a synced show's end: local midnight after `day` in `zone`, clamped to [`event_day_end(day)` − 26 h, `event_day_end(day)`]; `event_day_end` for a null zone, one not of `VENUE_ZONE_PATTERN`'s shape or longer than 64, or one this server does not know (an exception block: Postgres cannot ask whether a zone name is known short of using it, and `pg_timezone_names` reads every zone file per call); `stable`, `search_path = ''`, revoked from every client role), `feeds_turn_between(account, page, since, until)` (a feed the shown page names, not `gone`, has a show ending in `[since, until)`; only the dates from `since − 36 h` to `until − 10 h`, each end once) and `pages_due_refresh` replaced (drafts' whole body plus one call of it; signature and grants unchanged); tests `feed_show_zones.test.sql` (literal cases under three session zones, fallbacks, an unclamped sweep, the refresh's windows); `feed-end-sql.test.ts` reads the newest definitions and runs the literal cases through `feedShowEnd`. No table, `public_page()` and `public_event_feeds()` unchanged. Not applied to the hosted project (go-live step 9 in `docs/SUPABASE_SETUP.md`) |
| New shows (ADR 0104) | `20261211100000_event_feed_seen.sql`: a precondition block (`event_feeds` and the three functions it replaces must exist, and `pg_input_is_valid`, Postgres 16), table `event_feed_seen` (`feed_id` → `event_feeds` on delete cascade, `show_id` of `EVENT_FEED_ID`'s pattern, `show_date`, `first_seen_at`, `at_connect`; primary key `(feed_id, show_id)`; index on `show_date`; owners read their feeds' rows, the team with `customers.view` all; `select` on the five columns to `authenticated`; no client writes), a one-time backfill (every stored show as `at_connect`), and `event_feed_connect`, `event_feed_store` and `event_feeds_sweep` replaced (each whole body copied from `20261207100000_event_feeds.sql` plus one statement: the connect's shows as `at_connect`; a store whose hash changed adds ids never listed, first seen now, except, after a read cut at the provider's 100 (`upstream_total` above it), those dated from two days before that list's last date on, which are `at_connect` (never new; `pg_input_is_valid` guards the date casts, so it needs Postgres 16); an existing row keeps `first_seen_at` and `at_connect`, only `show_date` follows; the sweep deletes rows dated before its cutoff; `ON CONFLICT ON CONSTRAINT event_feed_seen_pkey`, because the connect's argument `feed_id` shadows the column; signatures and grants unchanged, no new function). Read by `/api/event-feeds*` as the account (`readFresh`, `SEEN_COLUMNS` through `event_feeds!inner`, filtered by the feed's `profile_id`; a missing table reads as nothing new) and by the export. `FRESH_DAYS` (7) is passed, not mirrored. Tests `event_feed_seen.test.sql`. Not applied to the hosted project (go-live step 10 in `docs/SUPABASE_SETUP.md`) |
| Page versions (ADR 0120) | `20261212100000_version_history.sql`: the history from core (`site_versions`, written only by the trigger `sites_history`: before a change of `page` or `theme`, `{page, theme, legal}` as it was, at most once per ten minutes, the newest 30 per account; owners read through RLS) gains `saved_at` (the kept state's `updated_at`; older rows have none, the app dates them by `created_at`); `sites_history()` replaced with core's whole body plus that column; `keep_my_page_version()` (the caller's page as it is now becomes the newest version unless the newest holds it already; `notFound`, `forbidden` for an inactive account; `authenticated` only); `anon` loses `select`. Publishing keeps no version (the published copy is `site_releases`). Restores are ordinary saves from the dashboard (`features/app/versions/`), never a server write. Export (`exportData`) and account deletion (cascade) cover the rows. Tests `version_history.test.sql`. Not applied to the hosted project (go-live step 11) |
| Hide the credit (ADR 0121) | `20261212100100_hide_credit.sql`: a precondition block (manual publishing's `public_page`, `site_releases`, `has_pro`), `public_page()` replaced (manual publishing's whole body plus `"hideCredit": true` while `shown_page`'s `profile.visibility.credit` is `false` and `has_pro(account)` is true at the read; every other page byte for byte as before). The app maps it to `PublicPage.credit: false` in `toPublicPage`; the switch alone never hides it. Tests `hide_credit.test.sql`; marker in `public-page-anatomy.test.ts`. Not applied to the hosted project (go-live step 12) |
| Fan list (ADR 0122) | `20261212110000_fan_list.sql`: a precondition block (`public_page`, `require_permission`), table `fan_subscribers` (one row per account and address while it has one: `email` lower case and null once unsubscribed, `status` `pending`/`confirmed`/`unsubscribed`, `source_block`, `locale`, the consent's version and sha256, the times, the two links' sha256 hashes, `confirm_until`, `mailed_at`; check constraints tie each state to its columns; owners select their **confirmed** rows through a column grant (never a hash) and delete their rows; no client writes), `fan_subscribe` (only for a page `public_page()` returns, not paused, that shows the block and has a complete legal notice; a per-account advisory lock; answers `mail`, `wait`, `listed`, `full`, `busy` or `unknown`; every number is an argument from `features/fans/limits.ts`), `fan_page_name`, `fan_link`, `fan_confirm`, `fan_unsubscribe` (service role only), `my_fan_counts()` (the owner), `admin_fan_counts(customer)` (`customers.view`: numbers only), `fans_sweep()` (pg_cron `linkyo-fans-sweep`, `23 3 * * *`: pending rows after `confirm_until`, unsubscribed rows after 30 days), and the page name `fans` reserved (`/<locale>/fans/*`). Read by `/api/fans/*` (subscribe, confirm, unsubscribe as the service role; `GET`/`DELETE /api/fans` as the creator) and by the export (`SupabaseAccountStore.fanList`); a missing function or table reads as not available. Switched by `fanListEnabled()` (`LINKYO_FANS=on` and a delivering `EMAIL_TRANSPORT`), which the website's pricing follows too (`siteState().fans`; on every plan). Tests `fan_list.test.sql`. Not applied to the hosted project (go-live steps 13 and 14 in `docs/SUPABASE_SETUP.md`) |
| AI assistants over MCP (ADR 0126) | `20261212140000_mcp.sql`: `mcp_clients` (self-registered public clients: `lkc_` id, self-given name, 1–5 exact redirect URIs), `mcp_requests` (an authorization waiting for consent: PKCE challenge, resource, scopes, `state`; bound to account, Supabase `session_id` and a nonce hash; ten minutes), `mcp_grants` (one live connection per account and client; owners select their own), `mcp_codes` and `mcp_tokens` (SHA-256 hashes only; codes single use, a reused one deletes its token family; refresh tokens rotate, a reused one revokes the grant), `mcp_suggestions` (one per grant, `ops` at most 50, `revision` for concurrent writes; owners select their own; `grant_id` set null when the grant goes), `mcp_limits` (counters); service-role functions `mcp_take`, `mcp_open_request`, `mcp_decide`, `mcp_exchange_code`, `mcp_refresh`, `mcp_revoke_token`, `mcp_access`, `mcp_save_suggestion`, `mcp_purge` (pg_cron `linkyo-purge-mcp`, `43 3 * * *`); owner functions `revoke_my_mcp_grant(connection)` and `close_my_mcp_suggestion(suggestion)` (`authenticated`, `linkyo:notFound` for another's row). Every table cascades with the profile. App side: `features/mcp/server/store.ts` (service client), `features/app/assistants/data.ts` (the owner, through RLS), the export's `assistants`. Tests `mcp.test.sql`; `ai.test.sql` lists the cron job. Not applied to the hosted project (go-live steps 18 and 19 in `docs/SUPABASE_SETUP.md`; the app touches the tables only with `LINKYO_MCP=on`) |
| Page languages (ADR 0124) | `20261212150000_page_languages.sql`: a precondition block (hide_credit's `public_page`), `shown_translations(page jsonb)` (pure, no grant to `anon` or `authenticated`: of `profile.translations` only de, en and ar, in each its `profile` texts, its `ai` mark and its `blocks` texts for the ids of the blocks the page still holds; a page without the key untouched) and `public_page()` replaced (hide_credit's whole body plus that one call on the `page` value). No table, no column: translations are page content. Mirrored in `features/creator/public-page.ts` (`withShownTranslations`); the next `public_page()` copies this body whole. Tests `supabase/tests/page_languages.test.sql`. Not applied to the hosted project (go-live step 20 in `docs/SUPABASE_SETUP.md`, migration item 27) |
| DB tests (pgTAP) | `supabase/tests/access.test.sql`, run as customer, visitor, server, owner and viewer; `supabase/tests/referrals.test.sql` (codes, sign-up attribution, the abuse checks, counting, rewards, verification, team writes, privacy); one file per v7 migration: `public_pages.test.sql`, `media.test.sql`, `billing.test.sql`, `ai.test.sql`; `limits.test.sql` (ADR 0096, no migration: a hard-to-compress full gallery and full date list fit `site_size` and `proposal_size`, and `public_page()` passes them whole) |
| Storage (v7, ADR 0067) | `features/app/media-upload.ts` (`uploadToBucket`, `storePreparedImage`), `features/account/media-migrate.ts` (data URLs → Storage on save), `lib/server/storage-purge.ts` (`removePrefix`, `drainStoragePurge`), `app/api/maintenance/storage-purge`, `app/api/account/delete`, `app/api/admin/customers/[id]/delete` |
| Server helpers (v7) | `lib/server/user.ts` (`requireUser`: RPCs as the user, so SQL enforces team permissions), `lib/server/ip-hash.ts` (daily-salted HMAC) |
| Public pages (v7) | `features/creator/public-page.ts`, `app/u/[username]/*`, `lib/creator-path.ts`, `proxy.ts`; a page's languages (ADR 0124): `lib/creator-language.ts` (the internal keys `<name>~<lang>` and `<name>~~<a>-<b>`, Accept-Language, `creatorKeys` for revalidation) and `features/creator/page-language.ts` (`loadCreatorView`, alternates on the origin of the page's canonical: its own domain while active, else linkyo.app; the switcher's links); on a creator's own host `features/custom-domains/routing.ts` (`domainRoute`: `/<lang>…` in that language, `/` and `/<part>` by Accept-Language, `/<lang>/<name>…` 308 to `/<lang>…`) |
| Real-mode e2e helpers | `apps/web/e2e/real.ts` (per-test IP and mock tag, `createRealAccount`, `signIn` without e-mail, `grantPro`, `addTeamMember`, `readCapturedMail`, `setAiEnabled`, `seedRelease` (a published copy of the page as it is, without its live settings)) |
| Email templates | `supabase/templates/{confirmation,magic_link,email_change}.html` (de/en/ar by `.Data.locale`; the first two carry the 6-digit `{{ .Token }}` and the one-click link), wired in `supabase/config.toml` |
| Clients | `apps/web/src/lib/supabase/{config,browser,server,json}.ts`, `database.types.ts` (generated) |
| Server routes | `app/api/auth/code` (sends the code; checks sign-ups), `app/api/auth/verify` (code → session, security log, first page), `app/api/auth/confirm` (the emailed link) + `features/account/server/{auth,first-site}.ts` |
| Store | `features/account/supabase-store.ts` (same contract as `local-store.ts`) |
| Console | `features/admin/{live,actions}.ts`; screens call `useConsoleActions()`, never `overrides` directly |
| E2E (real) | `apps/web/e2e/supabase.spec.ts` (skipped unless `E2E_SUPABASE=1`) |
| Founder setup | `docs/SUPABASE_SETUP.md` |

## Sign-in is a code, never a password (ADR 0035)

- `requestCode` → `/api/auth/code` → `signInWithOtp` (new accounts with `{ username, locale, invite, start }`
  as metadata; the `handle_new_user` trigger checks the name). Same answer whether or not the
  address has an account.
- `verifyCode` → `/api/auth/verify` → `verifyOtp({ type: "email" })`, then `ensureFirstSite` (the
  prepared page or a starter, from the metadata) and the security log.
- The demo store mirrors this: the code comes back as `demoCode` and is shown on screen.
- Real-account e2e reads codes from Mailpit (`clearMail` before asking, `mail()` to wait).

## Invite program (ADR 0064)

- **The word is "referral" in code, data and URLs** (`?ref=`, `referrals`, `features/referrals/*`).
  "invite" already means the team's prepared-page invite (`?invite=`, `SignUpInput.invite`,
  `invites.manage`, ADR 0015). Never mix them: `findPrepared()` reads `invite`, `handle_new_user`
  reads `ref`.
- **Sign-up:** `/i/<code>` → 307 to `/<locale>/signup?ref=<code>` (no cookie). The sign-up page
  sends any well-formed `ref` (the `referral_inviter` lookup only shows the "invited by" line);
  `/api/auth/code` drops a malformed one, puts it in the user metadata and in the emailed link
  (`/api/auth/confirm?…&ref=`); `handle_new_user` writes a `pending` referral for a new account only.
- **Settling:** after `recordSignIn` in `/api/auth/verify` (the code step sends `signUp.ref`) and in
  `/api/auth/confirm` (the link's `ref`; not for an email change), `settleReferral(service, id, ref)`
  (`features/account/server/referrals.ts`) calls `settle_referral(invitee, ref)`. **The confirming
  browser must carry the pending row's code**: without it, or with another one, the row is dropped
  (`'dropped'`), so nobody attaches their code to someone else's address by asking for its sign-up
  code first. It never throws and never fails a sign-in; the hourly `linkyo-settle-referrals` job
  drops pending rows confirmed over 15 minutes ago (no browser showed the code), clears
  `referrals.network` after `cluster_days` and gives rewards owed to inviters active again.
- **Checks** (`settle_referral`, in order): `self` (same `email_identity`), `repeat` (the same
  mailbox already has a row of this inviter: `referrals.mailbox_hash`, sha256 hex of
  `email_identity`, kept after the invitee is deleted), `sameDevice`, `disposable`,
  `inviteeSuspended` → rejected; `noSignals`, `sameNetwork` (network **and** signature), `cluster`
  (3rd from one network within 7 days, read from `referrals.network`, not the deleted invitees'
  sign-ins) → held. A suspended invitee that is deleted takes its row along (`referrals_forget`).
- **`rewards`**: customers may select only `profile_id, kind, source, granted_at, revoked_at`;
  `revoked_by` and `revoke_reason` are the team's (via `admin_customer_referrals`).
- **Rewards are not subscriptions.** `grant_referral_rewards()` writes `rewards` at
  `referral_rule('verification_at')` and `('pro_for_life_at')`. Nothing in the program writes
  `subscriptions` or `invoices`. A removed reward is never given again automatically.
- **The numbers live in `features/referrals/rules.ts`;** `referral_rule()` mirrors them and
  `rules.test.ts` reads the migration to compare.
- **Customers read only through functions** (`my_referrals`, `my_verification_requests`,
  `referral_inviter`, `request_verification`); the team through `admin_customer_referrals`,
  `admin_referral_queue`, `admin_set_referral`, `admin_set_reward`, `admin_review_verification`
  (`features/referrals/team.ts`). Both stores implement the same contract; the demo applies the
  self and repeat checks only, and its `teamReview` refuses the signed-in account's own request.

## Rules

- **RLS in the same migration** as the table. No table without policies or an explicit "functions
  only" note.
- **Functions that bypass RLS** are `security definer set search_path = ''`, name every object
  with its schema, check the caller first, and get an explicit `revoke … from public, anon` plus
  a `grant` to the role that may call them.
- **Team actions** go through one `admin_*` function each:
  - `perform public.require_permission('…')` first;
  - `perform public.audit(…)` after the change. A team action that moves money is recorded as the
    member **before** the route calls Stripe (`admin_refund_order`, `admin_resolve_withdrawal`).
  - Lock the contract first (order or entitlement), then the declaration: `record_refund` and the
    withdrawal functions take them in that order.
  - Mirror any change to roles in `role_permissions` and in `features/admin/types.ts`; the
    pgTAP role-count test catches drift.
- **The badge and the username on a page** come from `profiles` (the `sites_guard` trigger).
  Never trust page JSON for them.
- **The secret key only in server routes** (`serviceSupabase()`), never `NEXT_PUBLIC_`.
- **Optional function arguments get `default null`**, so generated types make them optional.
- **Production has the migrations now.** The real project (Central EU, Frankfurt) got the first
  eight migrations through the Management API on 2026-11-22; `20261123100400_review_fixes.sql` and
  `20261123100500_team_fixes.sql` are local only until the founder says go. **Never edit a migration
  in place any more**: every change is a new migration. The project is not connected to Vercel yet (Auth e-mails
  need custom SMTP, which needs a domain; `docs/SUPABASE_SETUP.md`). Never run anything against the
  hosted project without the founder's go-ahead.
- **Files are deleted only through the Storage API.** SQL never deletes from `storage.objects`;
  queue a folder or object in `public.storage_purge` (service only) and let
  `/api/maintenance/storage-purge` (bearer `MAINTENANCE_SECRET`) or the account-deletion routes
  remove it with `removePrefix`. Paths always start with the owner's account id
  (`media/<uid>/…`, `briefing/<uid>/<order>/…`, `deliverables/<customer>/<order>/…`), which is what
  the policies check.
- **A proposal's pictures are the customer's.** The team's proposal editor uploads page pictures
  into `media/<customer>/…` (`MediaOwnerProvider`, policy "media insert team for a customer's
  order"), never into the team member's folder: they are purged with the customer's account and
  stay when the member leaves. A customer reads only the story pictures of proposals that were
  handed over (`story_handed_to_me`); a story picture taken out of a draft is deleted through the
  Storage API unless a delivered round still lists it (`storyRemovable`).
- **Service-only tables** (`storage_purge`, `stripe_events`, `checkout_intents`, `ai_settings`,
  `ai_budget_days`, `ai_usage`, `form_limits`, `service_settings`) have RLS on, no policy and
  `revoke all` from `authenticated` and `anon`. Billing and AI tables revoke insert, update and
  delete from everyone but the service role: writes go through functions.
- **Mirrored numbers:** `ai_settings` ↔ `features/ai/limits.ts`, `RESERVED_USERNAMES` ↔ the
  `reserved_usernames` inserts, `referral_rule()` ↔ `features/referrals/rules.ts`,
  `legal_is_complete()` ↔ `missingLegalFields()` in `features/app/legal.ts`, the kit's moderation id
  and label ↔ `MEDIA_KIT_TARGET` and `MEDIA_KIT_LABEL` in `features/moderation/types.ts`, `release_copy()` and
  `shown_page()` ↔ `features/publishing/release.ts`, `RELEASE_COUNT_MAX_DAYS` in `@linkyo/blocks/release` ↔
  `release_turns_between`'s `between -1 and 99` (`release-turn-sql.test.ts`, which also checks that the newest
  `block_turns_between` still calls it), `FEED_SWEEP_DAYS` and `FEED_STALE_DAYS` in `features/event-feeds/limits.ts` ↔
  `event_feeds_sweep`'s `interval '7 days'` and `public_event_feeds`' clamp (`limits.test.ts`), `feedShowEnd`,
  `VENUE_ZONE_PATTERN` and `EARLIEST_END_HOURS` in `@linkyo/blocks/event-feeds` ↔ `feed_show_end`'s pattern, 64
  characters and `interval '26 hours'`, and `EVENT_END_HOURS` / `EARLIEST_END_HOURS` ↔ `feeds_turn_between`'s
  `interval '36 hours'` and `interval '10 hours'` band (`feed-end-sql.test.ts`, which also runs
  `feed_show_zones.test.sql`'s literal cases through `feedShowEnd`; those are `Etc/GMT` zones or past days only, so a
  newer zone database cannot break them), and `EVENT_FEED_ID` in `@linkyo/blocks/rules` ↔ `event_feed_seen`'s
  `show_id_format` and the `->> 'id'` filter before each of its inserts (`rows.test.ts`), and `MAX_EVENT_DATES` ↔
  `event_feed_store`'s two `> 100` (the provider's page, past which a read is cut; `limits.test.ts`), and
  `FAN_UNSUBSCRIBED_DAYS` in `features/fans/limits.ts` ↔ `fans_sweep`'s and `my_fan_counts`' `interval '30 days'`
  (`features/fans/limits.test.ts`; the fan list's other numbers are arguments, never copies). Each pair has a
  test that reads the migrations; change both sides together. A new mirror test finds the newest migration
  that defines its function by file-name order, never by a fixed file name. One mirror has no such test:
  `page_names_feed` ↔ `namedFeeds()` in `@linkyo/blocks/event-feeds` (which blocks name an artist; pgTAP
  `event_feeds.test.sql` and `packages/blocks/test/event-feeds.test.ts` each cover one side), so a change to either
  changes the other in the same commit.
- **Replacing a function** (`create or replace`): copy its whole current body from the newest
  migration that defines it, change only what the new migration is about, keep the signature,
  `security definer`, `search_path` and grants (so `db:types` does not change), and say in the
  header which migration it was copied from. Diff the bodies before committing.
- **Anything of a site that visitors must not see** is stripped in `public_page()`, the one function
  the public key may call for it: the legal notice (`sites.legal`) until it is complete, blocks that
  are off, scheduled or hidden by the team, and the media kit unless it is public. The app strips
  the same again (`toPublicPage`), never instead.
- **Visitors see the published copy (ADR 0098).** Anything visitor-facing reads `public_page()` or `shown_page()`,
  never `sites.page`: with manual publishing on, `sites` is the private working copy. `public_page()` is one chain
  that each feature replaces in turn (build plan I-2): copy the newest body, keep `shown_page(` and the lateral `v`,
  and add your marker to `features/creator/public-page-anatomy.test.ts`, which reads the newest definition. What
  `shown_page` takes from the working copy (the live settings `profile.visibility` and `profile.mediaKit`, the
  server keys `username` and `verified`, live blocks' `isLive` and `viewers`, and "hide wins") is mirrored in
  `features/publishing/release.ts`; `mirror.test.ts` reads the migration, so change both sides together. Server
  code reads a release only with `readRelease` (it answers `none` on a database without the table). The browser
  store embeds the release in its row reads (`SITE_SELECT`); a `PGRST200` answer reads again without it and hides
  publishing for the session, and `fromRow(row, previous)` keeps the known release when a read has none. A sweeper
  that deletes files must count `site_releases` too.
- **"Today" and "this month" are Europe/Berlin** (`(now() at time zone 'Europe/Berlin')::date`).
  **One exception: a show's end** (ADR 0097) is an absolute instant, the date's UTC midnight + 36 h (its day over
  everywhere on Earth), the same in SQL (`event_day_end`) and TypeScript (`eventDayEnd`): a show abroad must not
  vanish before it starts. **And a synced show with its venue's zone** (ADR 0104) ends at local midnight there
  (`feed_show_end` ↔ `feedShowEnd`), clamped between the end of its day in UTC+14 and the 36 hours; typed shows have no
  zone. Helpers that only read a date and the clock are `stable`, never `immutable` (they read `now()` or depend on
  the session's settings, or, for a zone, on the server's zone data), and never raise on a bad date.
- **Berlin days in SQL: with `date` bounds, cast to `timestamp` before `generate_series`** (ADR 0099). It has no
  `date` overload; two `date` bounds take the `timestamptz` one, whose values are UTC midnights in a UTC session. Write
  `generate_series((x at time zone 'Europe/Berlin')::date::timestamp, …, interval '1 day')`: then `g.day::date` is the
  Berlin day and `g.day at time zone 'Europe/Berlin'` the instant it starts (23:00 or 22:00 UTC the evening before).
  Guard a cast with a regex and `pg_input_is_valid`, not an exception block (a subtransaction per call; the one
  exception is a zone name, which neither can check: `feed_show_end` narrows by a regex first and its caller asks only
  the few days whose end can fall in the window), and run the
  pgTAP cases under two session zones (`set_config('timezone', …, true)`, UTC and America/Los_Angeles).
  `pg_input_is_valid` is new in **Postgres 16**: a migration that uses it refuses older servers in its precondition
  block (`to_regprocedure('pg_catalog.pg_input_is_valid(text, text)') is null` → raise), since a plpgsql body is
  resolved only when it first runs and would otherwise fail every call later (ADR 0099).

## Custom domains (ADR 0125)

- **`public.custom_domains`**, one row per account, read by the owner (a column list) and the team
  (`customers.view`); no client writes. `add_custom_domain(host)` (Pro and an active account checked in SQL) and
  `remove_custom_domain()` run as the user; `custom_domain_checked(…)` only as the service role, the one writer of
  `status`, `verified_at`, `active_at`, `last_checked_at` and `last_error`. Visitors (anon) only call
  `domain_page(host)` (the proxy, publishable key, cached 60 s) and `public_domain(handle)` (the page's canonical).
- **The hostname rules live twice:** `domain_hostname_ok()` in SQL and `features/custom-domains/hostname.ts`;
  `hostname-sql.test.ts` reads the migration and compares the pattern and the lists. Change both or neither.
- **A pending claim blocks nobody;** a partial unique index on verified rows decides who holds a domain. A test or a
  seed that writes a row directly must keep `pending_until_verified` and `active_once_routed`.
- **The export and the deletion cover it:** `exportData` reads the row (`customDomain`), both delete routes read the
  verified hostname before the deletion and release it on Vercel after (`server/release.ts`); the row cascades.
- **Go-live:** the migration alone changes nothing (`proxy.ts` reads hosts only while the Vercel token and project,
  or `LINKYO_SUBDOMAINS=on`, are set; `features/custom-domains/switch.ts` is the one switch for the proxy and the
  server). Then aliases into `LINKYO_APP_HOSTS` and Supabase's Redirect URLs checked, then the Vercel token (foreign
  hosts are creators' domains or 404 from then on; `docs/SUPABASE_SETUP.md`, steps 16 and 17).
- **Sign-in links never name a creator's host:** the API answers there too (outside the proxy's matcher), so
  `/api/auth/code` takes its `emailRedirectTo` origin from `emailLinkOrigin()` (`custom-domains/server/link-origin.ts`:
  the request's origin on Linkyo's own hosts, else the site URL; as before while switched off). A new route that puts
  the request's origin into an e-mail link does the same.

## Workflow

```bash
pnpm db:start        # local stack (Docker): Postgres, Auth, REST, Storage, Mailpit on :54324
pnpm db:reset        # apply migrations from scratch
pnpm db:test         # pgTAP
pnpm db:lint         # plpgsql_check (catches ambiguous names before they crash at runtime)
pnpm db:types        # regenerate apps/web/src/lib/supabase/database.types.ts
```

- **Storage now runs locally:** `db:start` no longer excludes `storage-api` (the bucket policies and
  uploads need it). `next.config.ts` allows the local `127.0.0.1:54321` Storage URL through
  `/_next/image` (`dangerouslyAllowLocalIP` only for a loopback Supabase URL).
- **Raised local Auth rate limits:** `supabase/config.toml` sets `sign_in_sign_ups = 1000` and
  `token_verifications = 1000` under `[auth.rate_limit]`, because the real-mode suites sign in far
  more than 30 accounts per 5 minutes from one address. The hosted project keeps its dashboard
  limits.
- Only one local stack runs per machine: when several worktrees work in parallel, only one of them
  may run `db:*` commands at a time.

Real-account e2e: build and start the app with the local keys printed by `db:start`, then run
`E2E_SUPABASE=1 SUPABASE_SECRET_KEY=… pnpm exec playwright test e2e/supabase.spec.ts --project desktop`.
The v7 real-mode suites (`@real`, `@global`) need more variables and the mocks: see the
`linkyo-qa-release` skill. Afterwards rebuild without the keys before running the regular (demo)
suite.

In cloud sessions Docker may need starting first (`dockerd &`). Images come from
public.ecr.aws.
