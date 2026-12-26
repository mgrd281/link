# Turning on real accounts (Supabase, Frankfurt)

What has to happen once, in order. Steps that need payment or accounts are the founder's; the rest
can be done by Claude with an access token given through the secure form, never in a chat.

## Where we are (2026-12-23)

| Step | State |
|---|---|
| 1. Project | **Done.** The real project exists in **Central EU (Frankfurt)**, on Supabase's Free plan for now. |
| 3. Schema | **Partly.** The first eight migrations (below) were applied with the Management API on 2026-11-22; `review_fixes` and `team_fixes` followed, then `reserved_portfolio`, `admin_money` and `page_stats` ([ADR 0081](DECISIONS/0081-cookie-free-analytics.md), update of 2026-11-25). `reports`, `media_kit`, `past_events`, `manual_publishing`, `release_countdown`, `event_feeds`, the eight of the features merged on 2026-12-25 (`feed_show_zones`, `event_feed_seen`, `version_history`, `hide_credit`, `fan_list`, `custom_domains`, `mcp`, `page_languages`), the seven booking migrations ([ADR 0110](DECISIONS/0110-appointments.md)), `team_mfa`, `client_errors` and `system_state` ([ADR 0128](DECISIONS/0128-before-the-bookings-flag.md)), `booking_team`, `reserved_preise` ([ADR 0132](DECISIONS/0132-prices-and-promises.md)), `activity_pages`, `console_reads`, `rate_limits`, `web_vitals`, `prepared_pages` and `booking_ready` are local only: they wait for the founder's go-ahead, in the go-live order below. `rate_limits` also waits for a sentence in the privacy policy (step 24). The first booking migration also waits for the read-only counts of O.7a (below). |
| 4. Auth e-mails | **Open (owner, O.6b).** Whether custom SMTP is set up is not visible from outside. Sign-in needs our code e-mails, and those need **custom SMTP**: on the Free plan the e-mail templates cannot be edited while the default mailer is used, and the default mailer only reaches the project's team. Custom SMTP needs a sending **domain** (O.3). |
| 2. Keys into Vercel | **Done**, seen from outside on 2026-12-21 and 2026-12-22: the live pages name the hosted project in their `connect-src`, and `/app` asks for a real sign-in. So production runs with real accounts; whether the server key is set too is seen in Vercel only. |
| 5–6. First owner, deploy | **Open (owner, O.6b).** |

Everything that needs more than this (a waiting migration, a flag, a transport) shows nothing on the live site until its
own step. It is tested against the local stack (`pnpm db:start`): AI and Stripe go to local mocks, no e-mail leaves the
machine ([ADR 0067](DECISIONS/0067-going-live.md)).

## 1. The project (founder) — done

1. https://supabase.com/dashboard: sign up with the company email and turn on two-factor sign-in.
2. Create an organization. Free works for setting up; move to **Pro** ($25/month, includes the first
   project's compute) before real customers (backups, no pausing).
3. New project:
   - name `linkyo`;
   - region **Central EU (Frankfurt)**, which can't be changed later;
   - a strong database password, kept in a password manager.

## 2. Keys into Vercel (founder) — done

Pick one:

- **Recommended:** in Vercel, go to the project, then Integrations, then Supabase, and connect the
  existing project. The keys are synced into the project's environment variables automatically.
- Or add them by hand, in Vercel → project → Settings → Environment Variables (Production and
  Preview):

| Variable | Where in Supabase | Public? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → Data API → URL | yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → publishable | yes (works only within RLS) |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys → secret | **no**: server only, never `NEXT_PUBLIC_` |
| `LINKYO_ADMIN_CODE_SHA256` | (ours) SHA-256 of the team code | **no**. Required: with real accounts on and this unset, the team code fails closed |

The app also accepts the integration's names (`NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`).

Setting the keys turns on real accounts **and** the public creator pages (`/<username>`). It does
not turn on payments or AI: those need `NEXT_PUBLIC_PAYMENTS`, `AI_ENABLED` and their keys
(`.env.example`), which phase 1 never sets on Vercel. `NEXT_PUBLIC_PAYMENTS=live` fails the build
unless the company data in `apps/web/src/features/legal/company.ts` is complete and
`LEGAL_REVIEWED=1`.

The launch build sets `LAUNCH=1` on the Vercel project (Production): it fails while a legal text
still has a bracketed marker, the company data is missing or `LEGAL_REVIEWED` is not `1` (ADR
0074). `LAUNCH`, `LEGAL_REVIEWED` and `EMAIL_TRANSPORT` are read while building, so they are
declared under `tasks.build.env` in `turbo.json`: Turborepo's strict env mode hands a build only the
variables declared there (and `NEXT_PUBLIC_*`). A new variable read at build time goes there too
(`features/legal/build-env.test.ts` checks it).

## 3. Schema — partly done

The migrations in `supabase/migrations/`, in order (the hosted project has 1 to 13; check before applying, below):

1. `20261119100000_core.sql` (profiles, sites, history, `public_page`);
2. `20261119100100_security.sql` (sign-ins, blocked IPs, retention, `pg_cron`);
3. `20261119100200_team.sql` (roles, audit, billing, notes, `admin_*` functions);
4. `20261121120000_referrals.sql` (the invite program, ADR 0064);
5. `20261123100000_public_pages.sql` (block filter for public pages, reserved names);
6. `20261123100100_media.sql` (Storage buckets and policies, `storage_purge`);
7. `20261123100200_billing.sql` (entitlements, orders, proposals, withdrawals, cancellations);
8. `20261123100300_ai.sql` (AI settings, runs, budget, usage);
9. `20261123100400_review_fixes.sql` (the legal notice only when complete, `has_pro`, `record_refund`);
10. `20261123100500_team_fixes.sql` (team refunds, withdrawals, team uploads for an order);
11. `20261124100000_reserved_portfolio.sql` (reserved names for the portfolio and the website's pages);
12. `20261124100100_admin_money.sql` (team money only through Stripe, ADR 0073);
13. `20261125100000_page_stats.sql` (cookie-free page statistics, ADR 0081);
14. `20261128100000_reports.sql` (notice and action, ADR 0092) — local only;
15. `20261201100000_media_kit.sql` (the media kit's privacy and moderation, ADR 0095) — local only;
16. `20261203100000_past_events.sql` (what the daily refresh needs, ADR 0097: `event_day_end`,
    `block_turns_between`, `pages_due_refresh`; three functions, no table, `public_page()` unchanged) — local only.
    Rollback: drop the three functions;
17. `20261204100000_manual_publishing.sql` (the published copy, `site_releases`, ADR 0098; it replaces
    `pages_due_refresh` so the daily refresh reads the published copy) — local only;
18. `20261205100000_release_countdown.sql` (a release's day turns for the daily refresh, ADR 0099: the new
    `release_turns_between`, and `block_turns_between` replaced by past events' body plus one call of it; no table,
    `public_page()` and `pages_due_refresh()` unchanged) — local only. It refuses to run without migration 16 or on a
    server older than Postgres 16.
    Rollback: create `block_turns_between` again as `20261203100000_past_events.sql` has it (same revoke), then
    `drop function public.release_turns_between(jsonb, timestamptz, timestamptz);`;
19. `20261207100000_event_feeds.sql` (tour dates from ticket providers, ADR 0104: `event_feeds`, `event_feed_calls`,
    `event_feed_account_calls`, `public_event_feeds` for visitors and the service functions of the connect, the job and
    the quota; pg_cron `linkyo-event-feeds-sweep`; `public_page()` unchanged) — local only. It refuses to run without
    migration 17 (`shown_page`, `site_releases`). Rollback: the header of the file lists it (unschedule the job, drop the
    ten functions and the three tables).
20. `20261210100000_feed_show_zones.sql` (a synced show ends at the end of its own day at the venue, ADR 0104,
    "Follow-up: a show's own time zone": the new `feed_show_end` and `feeds_turn_between`, and `pages_due_refresh`
    replaced by manual publishing's body plus one call of `feeds_turn_between`; no table, `public_page()` and
    `public_event_feeds()` unchanged) — local only. It refuses to run without migration 19. Rollback: create
    `pages_due_refresh` again as `20261204100000_manual_publishing.sql` has it (same revoke and grant), then
    `drop function public.feeds_turn_between(uuid, jsonb, timestamptz, timestamptz);` and
    `drop function public.feed_show_end(text, text);`.
21. `20261211100000_event_feed_seen.sql` (new shows, ADR 0104, "Follow-up: new shows": the table `event_feed_seen`, one
    row per connected artist and show id with the date, when Linkyo first read it and whether that was the connect;
    a one-time backfill of every existing feed's shows as seen at connect; `event_feed_connect`, `event_feed_store` and
    `event_feeds_sweep` replaced with their whole body plus the rows they write or delete; no new function,
    `public_page()` and `public_event_feeds()` unchanged) — local only. It refuses to run without migration 19 or on a
    server older than Postgres 16.
    Rollback: run the three functions from `20261207100000_event_feeds.sql` again (same revoke and grant), then
    `drop table public.event_feed_seen;`.
22. `20261212100000_version_history.sql` (earlier versions of a page the creator can restore, ADR 0120: the column
    `site_versions.saved_at`, `sites_history()` replaced with its whole body plus that column (same rule: ten minutes,
    30 versions), the new `keep_my_page_version()` for the signed-in caller, and visitors lose `select` on
    `site_versions`; `public_page()` unchanged) — local only. Rollback: `drop function public.keep_my_page_version();`,
    `sites_history()` again as `20261119100000_core.sql` has it, `alter table public.site_versions drop column
    saved_at;` and `grant select on public.site_versions to anon;`.
23. `20261212100100_hide_credit.sql` (Pro can hide "Mit Linkyo gemacht", ADR 0121: `public_page()` replaced with the
    whole body of `20261204100000_manual_publishing.sql` plus `"hideCredit": true` while the page's switch is off and
    `has_pro()` is true) — local only. It refuses to run without migration 17 or `has_pro`. Rollback: create
    `public_page()` again as `20261204100000_manual_publishing.sql` has it (same grant); every page shows the credit
    again.
24. `20261212110000_fan_list.sql` (the fan list, [ADR 0122](DECISIONS/0122-fan-list.md): the table `fan_subscribers`
    with RLS (owners read their confirmed rows through a column grant and delete; no client writes), the service
    functions `fan_subscribe`, `fan_page_name`, `fan_link`, `fan_confirm` and `fan_unsubscribe`, `my_fan_counts()`,
    `admin_fan_counts(customer)` (the team with `customers.view`: numbers only), `fans_sweep()` with the pg_cron job
    `linkyo-fans-sweep` (`23 3 * * *`), and the page name `fans` reserved; `public_page()` unchanged) — local only. It
    refuses to run without `public_page` and `require_permission`. Rollback (the migration's header):
    `select cron.unschedule('linkyo-fans-sweep');`, drop the seven functions, then `drop table public.fan_subscribers;`
    (the reserved name may stay).
25. `20261212130000_custom_domains.sql` (custom domains for creator pages, ADR 0125: the table `custom_domains`,
    `domain_hostname_ok`, `add_custom_domain`, `remove_custom_domain`, `custom_domain_checked` (service role),
    `domain_page` and `public_domain` for visitors; no existing table or function changed; on its own it changes no
    host's answers, the switch is the Vercel token) — local only. It needs `moderation_decisions` (migration of go-live
    step 1), `has_pro` and `has_permission`. Rollback: the header of the file lists it (drop the six functions, then
    the table and `domain_hostname_ok`).
26. `20261212140000_mcp.sql` (editing a page from AI assistants over MCP, ADR 0126: the tables `mcp_clients`,
    `mcp_requests`, `mcp_grants`, `mcp_codes`, `mcp_tokens`, `mcp_suggestions`, `mcp_limits` with RLS, the service
    functions of our OAuth server and MCP endpoint, the owner's `revoke_my_mcp_grant()` and
    `close_my_mcp_suggestion()`, and the daily job `linkyo-purge-mcp`; no existing function changes) — local only.
    Rollback: `select cron.unschedule('linkyo-purge-mcp');`, drop the eleven functions, then the seven tables.
27. `20261212150000_page_languages.sql` (one page in several languages, [ADR 0124](DECISIONS/0124-page-languages.md):
    the pure helper `shown_translations(jsonb)` (no grant to `anon` or `authenticated`), and `public_page()` replaced
    with the whole body of `20261212100100_hide_credit.sql` plus one call of it, so visitors get a block's translated
    texts only with the block; no table, no column: translations live in the page document) — local only. It refuses
    to run without migration 23. Rollback: create `public_page()` again as `20261212100100_hide_credit.sql` has it
    (same grant), then `drop function public.shown_translations(jsonb);`.
28. `20261220100000_bookings.sql` (appointment booking, slice 1 of [ADR 0110](DECISIONS/0110-appointments.md): the
    `btree_gist` extension, 14 tables (`booking_settings`, `bookings`, `booking_notifications` and the rest, RLS on, no
    client writes), the visitor, owner and service functions, a `before delete` trigger on `profiles` that cancels an
    account's future bookings, the reserved usernames `termin`, `termine`, `appointments`, `booking` and `bookings`,
    projects at `termin` or `termine` renamed to `<slug>-2` with the old address kept in `was`, and the pg_cron jobs
    `linkyo-booking-tick` and `linkyo-booking-purge`; `public_page()` unchanged) — local only. It refuses to run without
    migrations 17 and 19, or while an account holds one of the five names (O.7a's counts come first). Rollback: the
    header of the file lists it (unschedule the two jobs, drop the trigger, the functions and the 14 tables;
    `btree_gist`, the reserved names and the renamed project addresses stay).
29. `20261220110000_booking_engine.sql` (ADR 0110 §6, plan B3 slice 2: `booking_availability` also lists the options of
    the active services with their duration, buffers plus travel, notice and window, which the slot engine
    `features/bookings/slots.ts` judges a start by; nothing else changes) — local only. Needs migration 28. Rollback:
    run the definition of `booking_availability` from migration 28 again.
30. `20261220120000_booking_review.sql` (the fixes of the B2 and B3 review, ADR 0110 "Merge notes": the six owner
    writes that send mail, `booking_owner_add`, `_move`, `_cancel`, `_decide`, `_resend` and
    `booking_notify_email_start`, take the account first and are granted to the service role only; `bookings` gains
    `email_global_hmac` and the partial index `bookings_visitor_created`, owners no longer select `idempotency_key` and
    `request_hash`; the per-address cap counts every owner mail, a booking's mails are resent at most 3 times a day;
    the visitor's move runs the offer gate and keeps its option; erasure zeroes the request hash; every writer takes the
    profile row before the settings row; the request margin of manual options in `booking_slot_allowed` and
    `booking_availability`) — local only. Needs migrations 28 and 29. Rollback: the header of the file lists it, in
    order.
31. `20261221100000_booking_home.sql` (ADR 0110 §14, plan B6 item 4: `my_bookings_state()` gains `next`, Home's card
    "Nächste Buchungen": the account's next two live bookings within 7 days; the function turns volatile, its grants
    stay) — local only. Needs migration 28. Rollback: run the definition of `my_bookings_state()` from migration 28
    again.
32. `20261221110000_booking_scheduler.sql` (ADR 0110 §12, plan B5: `pg_net`, the enum `worker_job` and `worker_call(job)`
    that wakes `/api/maintenance/bookings` from the Vault entries below, the outbox's sender side
    (`booking_notification_done`, the state `unknown`, the attempt marker of MAIL-1b, delivery polling, the heartbeat,
    `booking_job_fresh`), `booking_limit('send_tries')`, and the pg_cron jobs `linkyo-booking-notify` and
    `linkyo-cron-history`) — local only. Needs migrations 28 and 30; independent of 31 (it was written as
    `20261221100000_…`, the same version as 31, and renamed at the merge, since `schema_migrations` keys by version).
    Rollback: the header of the file lists it, in order (`pg_net` stays). Supabase grants schema `net` to `anon` and
    `authenticated` itself (as `supabase_admin`); the migration cannot revoke that, and the Data API does not expose
    `net` (PGRST106).
33. `20261222100000_booking_send_review.sql` (ADR 0110 §12, the B5 review: `booking_notification_start`, the sender's
    last word under the row's lock before each send; `sent_subject` and `previous_provider_ids` with
    `booking_notification_owned`, so settling matches the subject sent and never takes an earlier attempt's e-mail;
    the delivery polling's first minute; `booking_owner_resend` refuses an `unknown` row; the creator's copy of a
    visitor's cancellation carries the reason) — local only. Needs migration 32. Rollback: the header of the file
    lists it, in order.
34. `20261223100000_booking_calendars.sql` (ADR 0110 §3, §5 step 7, §12, §13, §14, plan B7 items 1–4: busy calendars
    without credentials. The tables `connections` (one row per secret iCal address; the address itself lives only in
    Vault as `calendar:<id>`, and a trigger empties it when the row goes, also inside an account's deletion) and
    `booking_busy` (the start and end of each busy time, nothing else), both reachable through functions only;
    `booking_settings.busy_all_day` and `feed_rotated_at`; for owners `booking_calendar_add`, `booking_calendar_remove`,
    `my_booking_calendars`, `my_booking_busy` and `booking_feed_stop`; for the server `booking_calendars_claim`,
    `booking_calendar_store`, `booking_calendar_not_modified`, `booking_calendar_failed` (with the 6-hour
    `calendar_stale` e-mail to the owner) and `booking_feed`; `busy` in `booking_slot_problems` and
    `booking_availability`; nine `booking_limit` names; the enum value `booking-calendars` and the pg_cron job
    `linkyo-booking-calendars`) — local only. Needs migrations 32 and 33. It adds the enum value inside its own
    transaction (fine on Postgres 12 or later, as nothing uses the value before the commit). Rollback: the header of the
    file lists it, in order (the enum value stays: Postgres cannot drop one).
35. `20261224100000_team_mfa.sql` ([ADR 0128](DECISIONS/0128-before-the-bookings-flag.md), programme H2.1: the team's
    second step. The tables `team_settings` (one row, the switch `mfa_required`, **off**) and `team_mail_proofs` (who
    typed the code from their mailbox, when and in which session), `team_members.mfa_factor_id` and `mfa_since`, and
    13 functions, two of them for the SQL editor alone: `team_mfa_require(true or false)` and
    `team_mfa_reset('<e-mail>')`. 15 functions are replaced whole, with the same names and rights: `has_permission`,
    `require_permission`, `admin_me`, `admin_team` and 11 team functions that move money, delete an account or change
    rights) — local only. It changes nobody's access while the switch is off; how to switch it on and every way back
    in: [TEAM_MFA.md](TEAM_MFA.md). Needs `20261121120000_referrals.sql`, `20261124100100_admin_money.sql`, migration
    17 and Supabase Auth with its MFA tables. It warns when the role that applies it may not delete from
    `auth.mfa_factors`: then never switch it on. Rollback: the header of the file lists it, in order (reset every
    member first, or their factor stays and Supabase refuses to change their address; the policy; the 15 functions as
    they were; then the 13 functions, the two tables and the two columns).
36. `20261224110000_client_errors.sql` (ADR 0128, programme H3.1: failure reports of the dashboard and the team area.
    The table `client_errors`, one row per kind of failure and Berlin day, `client_error_record()` and
    `client_errors_purge()` for the server, `admin_client_errors()` for the owner, and the pg_cron job
    `linkyo-purge-client-errors`) — local only. Needs `20261119100200_team.sql`, `20261123100300_ai.sql` and pg_cron.
    Nothing is sent before `NEXT_PUBLIC_ERROR_REPORTS=1` (O.7e2). Rollback: unschedule the job, drop the three functions
    and the table.
37. `20261224120000_system_state.sql` (ADR 0128, programme H3.3: `admin_system_state()`, what the owner's System card on
    the console's Übersicht reads: heartbeats, the booking e-mails by result, stale calendars, browser errors and the
    last run of every `linkyo-` job; counts and times only) — local only. Needs only `20261119100200_team.sql`: a part
    whose tables are missing is empty, so it may come before or after any other. Rollback: drop the function; the card
    then shows what the server knows by itself and says that the migration is missing.
38. `20261225100000_booking_team.sql` ([ADR 0110](DECISIONS/0110-appointments.md) §15, programme B8: the permissions
    `bookings.view` and `bookings.manage`; what the team reads of bookings, with the visitor masked; opening a contact,
    cancelling and searching by address with a code of the last 10 minutes; the bookings as something the team can hide;
    a deleted account's visitors still get the team's cancellation; an account with 500 future bookings is deleted in a
    third of the time) — local only. Needs 14, 17 and 20 to 27; its guard names what is missing. Rollback: the block in
    the file's header.
39. `20261226100000_reserved_preise.sql` ([ADR 0132](DECISIONS/0132-prices-and-promises.md): the reserved name `preise`, the
    word of the page with the prices) — local only. Needs only the first migration's table and adds one name, so it may come before or
    after any other. Until it is applied the page works, but a sign-up that goes around the website's own check could take the name.
    Rollback: `delete from public.reserved_usernames where username = 'preise';`.
40. `20261227100000_booking_opening.sql` ([ADR 0110](DECISIONS/0110-appointments.md) §7, programme D4 item 3: a creator
    page says whether the studio is open right now. New, for the database alone: `booking_opening_days()`, the real
    opening times of the next days, with holidays, days off, hours off and special days. Replaced whole, with the same
    name and rights: `booking_hours_for()`, which adds the next 14 days for an account that said its booking hours are
    its opening hours, has a studio and shows a booking block with its hours on the page (nobody else's days off are
    handed out); every other answer is the one it was) — local only. Needs 20. The website
    works without it: the booking block then lists the week as before and has no such line. Rollback: the block in the
    file's header (two statements, no web release).
41. `20261228100000_activity_pages.sql` (programme D6.7: `admin_activity_page()`, the team's whole activity log page by
    page, with the search, the kinds of entry and one customer's entries asked of the database) — local only. Needs only
    `20261119100200_team.sql`, so it may come before or after any other. It adds one function that reads; no table, no
    right and no other function changes. Until it is applied the console shows the last 300 entries, searches and filters
    those, and says so. Rollback:
    `drop function public.admin_activity_page(bigint, text[], text, text[], uuid, integer);`.
42. `20261230100000_console_reads.sql` ([ADR 0140](DECISIONS/0140-console-asks-for-what-it-shows.md), programme H2.4:
    the console's lists page by page and its figures counted by the database: `admin_customers_page()`,
    `admin_customer()`, `admin_customer_lookup()`, `admin_overview()`, `admin_analytics()` and `admin_sign_ins_page()`,
    each with its own right, and six internal functions nobody may call) — local only. Needs `20261119100200_team.sql`
    and what its guard names (`20261123100200_billing.sql`, `20261124100100_admin_money.sql`,
    `20261125100000_page_stats.sql`: the hosted project has all of them), and nothing from the files that wait beside
    it. Run it in its turn all the same (step 23): it adds functions that read and **replaces** one, so whatever
    replaces that one later has to come after it. That one is `admin_customers()` (the whole list the console reads
    today), copied from `admin_money` with one line changed: it counts the blocks of a page only where they are a list.
    No table and no right changes. Until it is applied the console reads the whole list of customers, as before.
    Rollback: the two statements in the file's header, no web release; `admin_customers()` keeps its new line.
43. `20261230110000_rate_limits.sql` ([ADR 0139](DECISIONS/0139-limits-for-the-whole-site.md), programme H2.7: the
    limits on codes, passwords, the app's hand-off, reports and messages counted once for the whole site. The table
    `rate_limits` (a limit's name, a key, a number and when its window ends), which nobody reads, `rate_limit_take()`
    and `rate_limits_purge()` for the server, and the pg_cron job `linkyo-purge-rate-limits`, every five minutes) —
    local only. Needs no other migration, only pg_cron, so it may come before or after any other; but **not before the
    privacy policy names the check values**: from then on they are stored, made from the IP address, the e-mail address
    or the account, for about a day and not readable back without the server's key. Until it is applied each server
    counts alone, as before. Rollback: the three statements in the file's header (unschedule the job, drop the two
    functions, drop the table), no web release.
44. `20261231100000_web_vitals.sql` ([ADR 0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md), programme H3.2:
    how fast pages open, counted without cookies and without anything about a person. The table `web_vitals` (a row per day,
    kind of page, class of device and rounded value, with how often it came), which nobody reads directly,
    `web_vitals_record()` and `web_vitals_purge()` for the server, `admin_web_vitals()` for the team's Analysen, and the
    pg_cron job `linkyo-purge-web-vitals`) — local only. At most 5,000 rows a day are kept for 90 days, about 75 MB. Needs
    `20261119100200_team.sql`, `20261123100300_ai.sql` (`berlin_today()`) and pg_cron, nothing later. Nothing is sent until the web's switch
    `LINKYO_WEB_VITALS` is on, and that waits for the privacy text. Rollback: the statements in the file's header, no web release.
45. `20261231110000_prepared_pages.sql` ([ADR 0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md), programme
    H3.4, phase 1 of [ADR 0016](DECISIONS/0016-team-area.md): prepared pages kept for the whole team, published with one button and taken over by the invited creator. The tables `prepared_pages` and
    `prepared_invites` (hashes of e-mail addresses, never the addresses), the team's `admin_prepared_*` functions,
    `prepared_page()`, `prepared_claim()` and `queue_prepared_orphans()` for the server, and one Storage policy for
    `media/prepared/<link>/`) — local only. `POST /api/maintenance/storage-purge` calls the last one first: folders there
    without a page, untouched for a day, go into the purge queue. Needs what its guard names (`core`, `team`, `media`,
    `team_mfa`), so it runs after step 16. It changes no table, function or policy that exists. Until it is applied drafts
    stay in the browser, as before; afterwards the team area offers "Für das Team speichern" for each browser's own. Rollback:
    the statements in the file's header; they delete every page prepared there (download them and empty `media/prepared/` first).
46. `20270101100000_booking_ready.sql` ([ADR 0110](DECISIONS/0110-appointments.md) §9, §17: what the database must do before
    anybody may book. New: the table `booking_dpa_acceptances` (every acceptance of the contract for data processing, which
    only grows and goes with its account; the owner and the server read it, the team does not), `booking_dpa_until()`,
    `bookings.retention_days` with the trigger `booking_keep_days`, and the trigger `booking_dpa_name` on `sites` (an
    acceptance gets the name and the address of the legal notice as soon as that has them). Replaced whole, with the same names and rights:
    `booking_owner_add()` and `booking_calendar_add()` (refused with `linkyo:agreement` until the contract is accepted and
    the health question answered "no"), `booking_dpa_accept()`, `booking_dpa_ok()` and `my_bookings_state()` (30 days of
    transition for every earlier version), `booking_forget()` (the e-mails' proofs and the counters go too), `booking_link_resend()`
    (takes the account's lock, so it never writes while such a deletion runs),
    `my_booking_export()` (history, language, time zone, proofs of the e-mails) and `booking_purge()` (the period of the time
    of booking; the team's log about bookings after 12 months, blocked IP addresses after 6)) — local only. Needs 26; its
    guard names what is missing. It deletes once: the e-mail rows of visitors whose details were deleted before it ran, and
    in the first night after it what the two periods of the purge name. Rollback: the block in the file's header, as one
    transaction at a quiet hour (copy `booking_dpa_acceptances` first); what was deleted does not come back.

#### The Vault entries of the bookings job (O.7d)

Run once in the SQL editor of the hosted project, after migration 32, with the site's address (`https://…`, no path,
no trailing slash) and the same `BOOKING_WORKER_SECRET` Vercel has (a value of its own, `openssl rand -base64 48`,
never `MAINTENANCE_SECRET`: only the booking routes accept it, B5 review R8: `/api/maintenance/bookings` and, from
migration 34 on, `/api/maintenance/booking-calendars`). Never add `worker_env` there:
only the local script (`apps/web/scripts/local-booking-vault.mjs`) writes it, and with it `worker_call` would post the
secret to an `http` address.

pg_net keeps each request it has not sent yet, with its `Authorization` header, in `net.http_request_queue`, and
Supabase grants `anon` and `authenticated` usage on schema `net` and select on its tables (as `supabase_admin`; a
migration cannot revoke that). Only the Data API's exposed schemas keep clients out. Before the Vault entries go in,
check in the dashboard (Project Settings › Data API › Exposed schemas) that `net` is not listed, and ask Supabase
support (or run as `supabase_admin` where the plan allows) `revoke usage on schema net from anon, authenticated;`.
A leaked worker secret opens the two booking jobs only (the outbox and, from migration 34 on, the calendars' reads).

```sql
select vault.create_secret('https://<site address>', 'worker_origin');
select vault.create_secret('<BOOKING_WORKER_SECRET>', 'worker_secret');
-- check (prints a request id; Database → Cron Jobs then shows linkyo-booking-notify succeeding every 5 minutes):
select public.worker_call('bookings');
```

**This works before bookings go live.** While `NEXT_PUBLIC_BOOKINGS` is off, both job routes answer 404 to everybody but
one: with real accounts, a caller holding `BOOKING_WORKER_SECRET` gets 202, and the job only rehearses
(`features/bookings/server/rehearsal.ts`). It writes one heartbeat and does nothing else: no e-mail, no calendar read,
no time zone comparison. The bookings heartbeat counts as good only when booking e-mails could go out:
`EMAIL_TRANSPORT=tem` with its settings, `BOOKING_EMAIL_FROM` and `BOOKING_TOKEN_SECRET`. So O.7d can be checked with
the flag still off:

- in the team area, Übersicht › System: the tile "Termin-Job, letzter guter Lauf" says "In Ordnung", and under "Alle
  Einzelheiten zeigen" the line "Kalender lesen, letzter guter Lauf" has a time (the calendars' job runs every 15
  minutes);
- or in the SQL editor: `select job, last_run_at, last_ok_at from public.booking_heartbeat;`.

No row at all: the secret in Vault and `BOOKING_WORKER_SECRET` in Vercel differ, Vercel was not redeployed after the
variable was added, or `worker_origin` is wrong. A run but no good one (`"ok":false` in the log line
`bookings_rehearsal`): one of the e-mail settings above is missing.

To change one later: `select vault.update_secret((select id from vault.decrypted_secrets where name = 'worker_origin'),
'https://<new address>');`.

Migration 34 needs nothing new in Vault: `linkyo-booking-calendars` wakes its route with the same `worker_origin` and
`worker_secret`. Check it once after the migration with `select public.worker_call('booking-calendars');` (a request
id; Database → Cron Jobs then shows `linkyo-booking-calendars` every 15 minutes). The creators' calendar addresses are
Vault entries of their own, named `calendar:<connection id>`, written only by `booking_calendar_add` and emptied (renamed
`calendar-removed:<id>`) when the calendar or the account goes; never read, copy or log them.

Applied either with `npx supabase@2.122.1 link --project-ref <ref>` and
`npx supabase@2.122.1 db push`, or with the Management API
(`POST /v1/projects/<ref>/database/query`, one file at a time; this is how they were applied). A
migration that production has is never edited again: changes go into a new migration. Then
`pnpm db:test` can run against a branch or staging copy.

### Go-live order

The hosted project gets the local-only migrations in name order, each only with the founder's go-ahead, through the
Management API as before. The Management API does not record versions in `supabase_migrations.schema_migrations`, so
each step starts and ends with a read-only check (`to_regclass`, `to_regprocedure`, `pg_proc.prosrc`). A step whose
check fails stops the order.

| Step | What | Read-only check (each must be `true`) |
|---|---|---|
| 0 | Confirm what the project has | one marker per applied migration, e.g. `select to_regclass('public.page_stats') is not null;` for `page_stats` |
| 1 | `20261128100000_reports.sql` | `select to_regclass('public.moderation_decisions') is not null;` |
| 2 | `20261201100000_media_kit.sql` | `select prosrc like '%{profile,mediaKit}%' from pg_proc where oid = 'public.public_page(text)'::regprocedure;` |
| 3 | `20261203100000_past_events.sql` ([ADR 0097](DECISIONS/0097-past-events.md)) | `select to_regprocedure('public.pages_due_refresh(timestamptz,timestamptz,text)') is not null;` |
| 4 | `20261204100000_manual_publishing.sql` ([ADR 0098](DECISIONS/0098-manual-publishing.md)); it refuses to run before steps 1, 2 and 3 | `select to_regclass('public.site_releases') is not null;`, `select prosrc like '%shown_page(%' from pg_proc where oid = 'public.public_page(text)'::regprocedure;` and the same for `'public.pages_due_refresh(timestamptz,timestamptz,text)'::regprocedure` |
| 5 | Vercel (Production): `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, then redeploy | the switch shows in Settings › Veröffentlichen; `POST /api/account/publish` no longer answers 409 `unavailable` |
| 6 | `20261205100000_release_countdown.sql` ([ADR 0099](DECISIONS/0099-release-countdown.md)); it refuses to run before step 3 or on a server older than Postgres 16 (its guard uses `pg_input_is_valid`), and it follows step 4 in name order | Before it: `select current_setting('server_version_num')::int >= 160000;` (true). After it: `select to_regprocedure('public.release_turns_between(jsonb,timestamptz,timestamptz)') is not null;` and `select prosrc like '%release_turns_between(%' from pg_proc where oid = 'public.block_turns_between(jsonb,timestamptz,timestamptz)'::regprocedure;` |
| 7 | `20261207100000_event_feeds.sql` ([ADR 0104](DECISIONS/0104-event-feeds.md)); it refuses to run before step 4 | `select to_regclass('public.event_feeds') is not null;`, `select to_regprocedure('public.public_event_feeds(text,integer)') is not null;` and `select to_regprocedure('public.event_feeds_claim(integer,integer)') is not null;`; `select count(*) = 1 from cron.job where jobname = 'linkyo-event-feeds-sweep';` |
| 8 | Only once E7 is answered (the provider's terms, `SETUP_ACCOUNTS.md`) and step 7's checks are true: Vercel (Production, server only) `TICKETMASTER_API_KEY`, then redeploy. Never `TICKETMASTER_API_BASE` (tests only) and no `NEXT_PUBLIC_` variable | `GET /api/event-feeds` (signed in) answers `available: true`; the events sheet searches instead of saying "Bald"; `/datenschutz#ticketmaster` is there |
| 8a | `20261210100000_feed_show_zones.sql` ([ADR 0104](DECISIONS/0104-event-feeds.md), "a show's own time zone"); it refuses to run before step 7 and may come before step 8 (without it the refresh drops no page for a synced show; pages are still correct after their next render) | `select to_regprocedure('public.feed_show_end(text,text)') is not null;`, `select prosrc like '%feeds_turn_between(%' from pg_proc where oid = 'public.pages_due_refresh(timestamptz,timestamptz,text)'::regprocedure;` and `select public.feed_show_end('2026-12-05', 'Europe/Berlin') = '2026-12-05 23:00+00' and public.feed_show_end('2026-12-05', 'Pacific/Kiritimati') = '2026-12-05 10:00+00';`; then record the zone data (below the table) |
| 8b | `20261211100000_event_feed_seen.sql` ([ADR 0104](DECISIONS/0104-event-feeds.md), "new shows"); it refuses to run before step 7 or on a server older than Postgres 16 (`event_feed_store` guards its date casts with `pg_input_is_valid`), does not need step 8a and may come before step 8 (the app reads a missing table as "nothing new"; the dashboard then marks no show "Neu") | Before it: `select current_setting('server_version_num')::int >= 160000;` (true). After it: `select to_regclass('public.event_feed_seen') is not null;`, `select prosrc like '%event_feed_seen%' from pg_proc where oid = 'public.event_feed_connect(uuid,text,text,text,jsonb,text,integer,integer,integer,integer,text)'::regprocedure;` and the same for `'public.event_feed_store(uuid,uuid,jsonb,text,integer,integer)'::regprocedure` (there also `prosrc like '%upstream_total, 0) > 100%'`: a list cut at the provider's 100) and `'public.event_feeds_sweep()'::regprocedure`; while step 8 is not done, also `select not exists (select 1 from public.event_feed_seen where not at_connect);` (the backfill marks every show it wrote as seen at connect, and without the key nothing reads) |
| 8c | `20261212100000_version_history.sql` ([ADR 0120](DECISIONS/0120-version-history.md)); needs none of steps 1 to 8b (it changes only the core migration's history). Until it runs, the dashboard's Versionen screen cannot read its list (`saved_at` is missing: it shows its error with "Erneut versuchen" and restores nothing) and the data export lists no versions, so it goes before real accounts open | `select to_regprocedure('public.keep_my_page_version()') is not null;`, `select prosrc like '%saved_at%' from pg_proc where oid = 'public.sites_history()'::regprocedure;` and `select not has_table_privilege('anon', 'public.site_versions', 'select');` |
| 8d | `20261212100100_hide_credit.sql` ([ADR 0121](DECISIONS/0121-hide-credit.md)); it refuses to run before step 4. Until it runs every page shows the credit, whatever Pro creators switched (the switch is stored and does nothing yet) | `select prosrc like '%hideCredit%' and prosrc like '%shown_page(%' from pg_proc where oid = 'public.public_page(text)'::regprocedure;` |
| 8e | `20261212110000_fan_list.sql` ([ADR 0122](DECISIONS/0122-fan-list.md)); independent of steps 1 to 8d (it needs only the core and team migrations). Without it the app reads the fan list as not available, and with it nothing changes for visitors until step 8d | `select to_regclass('public.fan_subscribers') is not null;`, `select to_regprocedure('public.fan_subscribe(text,text,text,text,text,text,text,text,integer,integer,integer,integer)') is not null;`, `select to_regprocedure('public.fans_sweep()') is not null;`, `select count(*) = 1 from cron.job where jobname = 'linkyo-fans-sweep';` and `select exists (select 1 from public.reserved_usernames where username = 'fans');` |
| 8f | Only once e-mail goes out from production (`EMAIL_TRANSPORT=tem` with a verified sending domain on Scaleway TEM: the domain the status table's step 4 waits for), the lawyer has reviewed the AGB annex, the Datenschutz section and the creator page's notice (ADR 0122, open points) and step 8e's checks are true: Vercel (Production, server only) `LINKYO_FANS=on`, then redeploy (the Datenschutz is built with it). Never a `NEXT_PUBLIC_` variable | `GET /api/fans/status` answers `available: true`; a creator page with a sign-up block and a complete legal notice shows the form and `#fan-privacy`; `/datenschutz#fan-list` and `/agb#avv` are there; `/preise` lists the fan list on Free without "geplant"; a test sign-up to an inbox you own arrives in the page's language, confirms, shows in `/app/fans` and unsubscribes through its link |
| 8g | The smart music link ([ADR 0123](DECISIONS/0123-music-smart-link.md)): no migration and nothing to set for Deezer and Apple, which run keyless with real accounts. Vercel (Production, server only): `MUSIC_LOOKUP=off` only to switch it off. Each keyed store only after the founder has read its terms with the lawyer (ADR 0123, "Open points"): `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`, `YOUTUBE_API_KEY`, `TIDAL_CLIENT_ID` and `TIDAL_CLIENT_SECRET`; then redeploy (the Datenschutz names the stores asked when it is built). Never the `*_API_BASE`/`*_ACCOUNTS_BASE`/`*_OEMBED_BASE`/`TIDAL_AUTH_BASE` variables (tests only) and no `NEXT_PUBLIC_` variable | Signed in, `GET /api/music-links` answers `ok: true` and lists each store `on` (Deezer, Apple Music, and each store whose key is set), `off` or `manual` (Anghami); `/datenschutz#musik-links` names exactly the stores that are `on` (Spotify also while only its oEmbed reads pasted links) |
| 8h | `20261212130000_custom_domains.sql` ([ADR 0125](DECISIONS/0125-custom-domains.md)); independent of steps 1 to 8g (it needs `moderation_decisions` from step 1, `has_pro` and `has_permission`). On its own it changes nothing for any host or account: the proxy looks at hosts only once step 8i sets the switch, and the pane says "kommt bald" until then | `select to_regclass('public.custom_domains') is not null;`, `select to_regprocedure('public.domain_page(text)') is not null;`, `select to_regprocedure('public.custom_domain_checked(uuid,uuid,boolean,boolean,text,jsonb)') is not null;`, `select not has_function_privilege('anon', 'public.custom_domain_checked(uuid,uuid,boolean,boolean,text,jsonb)', 'execute');` and `select not exists (select 1 from public.domain_page('nobody.example.test'));`; every own host still answers its pages |
| 8i | Only once step 8h's checks are true and the founder says go. First: every alias of the production deployment (each host the site answers on besides `NEXT_PUBLIC_SITE_URL`'s and its www/apex sibling, the creator domain and Vercel's own `*.vercel.app` hosts) in `LINKYO_APP_HOSTS` (Vercel, Production, comma-separated), and Supabase Auth's Redirect URLs list names Linkyo's own hosts only (no pattern such as `https://**` that covers other hosts: the second fence behind `/api/auth/code`, which links sign-in e-mails asked for on a creator's domain to the site; ADR 0125, decision 5a). Then Vercel (Production, server only) `VERCEL_API_TOKEN` (a token scoped to the Linkyo team, for this project), `VERCEL_PROJECT_ID` and, for a team project, `VERCEL_TEAM_ID`, and redeploy: from then on any other host is a creator's domain or a 404. Never `VERCEL_API_BASE` or `LINKYO_FAKE_DNS` (tests only) and no `NEXT_PUBLIC_` variable | Every alias still answers its pages; an unconnected host pointed at the project answers a bare 404; `GET /api/domains` (signed in) answers `available: true`; Settings › Eigene Domain shows the form for a Pro account; the pricing lists the domain under Pro; `/datenschutz#eigene-domain` is there; one throw-away test domain goes from TXT to active and is removed again |
| 8j | `20261212140000_mcp.sql` ([ADR 0126](DECISIONS/0126-mcp-server.md)); needs none of steps 1 to 8i. Harmless while `LINKYO_MCP` is unset (nothing reads the tables) | `select to_regclass('public.mcp_grants') is not null and to_regclass('public.mcp_suggestions') is not null;`, `select to_regprocedure('public.mcp_access(text,text)') is not null;`, `select count(*) = 1 from cron.job where jobname = 'linkyo-purge-mcp';` and `select not has_table_privilege('authenticated', 'public.mcp_tokens', 'select');` |
| 8k | Only after steps 8j and 8m, with Pro on sale (`NEXT_PUBLIC_PAYMENTS=live`; without it only accounts the team or a reward gave Pro can connect), the lawyer's look at the Datenschutz passage "KI-Assistenten" and the AGB item in § 4 (`REVIEW.check`) and a staging round trip with a real assistant (ADR 0126, "Open points"): Vercel (Production, server only) `LINKYO_MCP=on`, then redeploy (the help and the Datenschutz are built with it). `NEXT_PUBLIC_SITE_URL` must be the address assistants reach. Never `NEXT_PUBLIC_` for this switch | `GET /.well-known/oauth-authorization-server` answers 200 with `"issuer"` equal to the site address; `POST /api/mcp` without a token answers 401 with `WWW-Authenticate: Bearer resource_metadata=…`; Settings › KI-Assistenten shows the address, and the note about Pro to an account without it; `/preise` lists AI assistants under Pro without "geplant"; `/datenschutz#ki-assistenten` is there |
| 8l | `20261212150000_page_languages.sql` ([ADR 0124](DECISIONS/0124-page-languages.md)); it refuses to run before step 8d. Until it runs, pages with a second language still work (the route prunes translations itself, `withShownTranslations`), but `public_page()` hands out a hidden block's translated texts to anyone who calls it directly, so it goes in with the deploy that offers languages. Before that deploy, run ADR 0089's read-only query with `'de', 'en', 'ar'` in place of its six words against `sites.page` and `site_releases.page`: `de`, `en` and `ar` become reserved project addresses (ADR 0124), so each project found must be renamed by its owner first (its next save would fail otherwise). No variable: the languages need no key; the AI suggestion follows the AI builder's `AI_ENABLED` and `ANTHROPIC_API_KEY` | `select to_regprocedure('public.shown_translations(jsonb)') is not null;`, `select prosrc like '%shown_translations(%' and prosrc like '%hideCredit%' from pg_proc where oid = 'public.public_page(text)'::regprocedure;` and `select not has_function_privilege('anon', 'public.shown_translations(jsonb)', 'execute');`; then a page with an English translation answers `/en/<name>` in English with hreflang, and `/<name>` with `Accept-Language: en` too, its `vary` naming `Accept-Language` (`curl -sI -H 'Accept-Language: en' https://linkyo.app/<name>`; if it does not, record it in ADR 0124: the pages stay correct, only caches outside Vercel are not told) |
| 8m | `20270105100000_mcp_pro.sql` ([ADR 0144](DECISIONS/0144-assistants-with-pro.md)), after step 8j and `has_pro()` (`20261123100400_review_fixes.sql`, item 9 of the list above); it needs none of steps 9 and later. Before step 8k: without it the web app reads every account as one without Pro, so no assistant connects (closed, not open). Safe to run again | `select to_regprocedure('public.my_mcp_pro()') is not null;`, `select prosrc like '%notPro%' from pg_proc where oid = 'public.mcp_decide(text,uuid,text,text,boolean,text)'::regprocedure;` and `select not has_function_privilege('anon', 'public.my_mcp_pro()', 'execute');` |
| 9 | `20261220100000_bookings.sql` ([ADR 0110](DECISIONS/0110-appointments.md)), only in O.7b's order (after phase B8, with every pending migration before it, in timestamp order); it refuses to run before steps 4 and 7 or while an account holds one of the five names. O.7a's counts (below) come first | Before it: O.7a's query answers `accounts = 0`. After it: `select to_regclass('public.bookings') is not null;`, `select to_regprocedure('public.booking_create(jsonb)') is not null;`, `select count(*) = 2 from cron.job where jobname in ('linkyo-booking-tick', 'linkyo-booking-purge');`, `select count(*) = 5 from public.reserved_usernames where username in ('termin', 'termine', 'appointments', 'booking', 'bookings');` and `select count(*) = 1 from pg_trigger where tgname = 'bookings_cancel_on_account_delete' and tgrelid = 'public.profiles'::regclass;`; O.7a's query then answers 0 for both kinds of projects |
| 10 | `20261220110000_booking_engine.sql` (ADR 0110 §6), right after step 9 in the same O.7b window | `select prosrc like '%''options''%' from pg_proc where oid = 'public.booking_availability(text,date,date,uuid)'::regprocedure;` |
| 11 | `20261220120000_booking_review.sql` (ADR 0110, the B2 and B3 review), right after step 10 in the same O.7b window; pending (phase O) | `select to_regprocedure('public.booking_owner_add(uuid,jsonb)') is not null;`, `select to_regprocedure('public.booking_owner_add(jsonb)') is null;`, `select not has_function_privilege('authenticated', 'public.booking_owner_add(uuid,jsonb)', 'execute');`, `select to_regclass('public.bookings_visitor_created') is not null;` and `select not has_column_privilege('authenticated', 'public.bookings', 'request_hash', 'select');` |
| 12 | `20261221100000_booking_home.sql` (ADR 0110 §14, plan B6 item 4), right after step 11 in the same O.7b window | `select prosrc like '%''next''%' from pg_proc where oid = 'public.my_bookings_state()'::regprocedure;` and `select provolatile = 'v' from pg_proc where oid = 'public.my_bookings_state()'::regprocedure;` |
| 13 | `20261221110000_booking_scheduler.sql` (ADR 0110 §12, plan B5), right after step 12 in the same O.7b window; then O.7d's Vault entries (below) | `select to_regprocedure('public.worker_call(public.worker_job)') is not null;`, `select to_regprocedure('public.booking_notification_done(uuid,uuid,text,text,text,boolean)') is not null;`, `select not has_function_privilege('service_role', 'public.worker_call(public.worker_job)', 'execute');`, `select public.booking_limit('send_tries') = 6;` and `select count(*) = 2 from cron.job where jobname in ('linkyo-booking-notify', 'linkyo-cron-history');` |
| 14 | `20261222100000_booking_send_review.sql` (ADR 0110 §12, the B5 review), right after step 13 in the same O.7b window | `select to_regprocedure('public.booking_notification_start(uuid,uuid,text,integer)') is not null;`, `select to_regprocedure('public.booking_notification_owned(text[])') is not null;`, `select not has_function_privilege('anon', 'public.booking_notification_start(uuid,uuid,text,integer)', 'execute');` and `select prosrc like '%interval ''1 minute''%' from pg_proc where oid = 'public.booking_notifications_polling(integer)'::regprocedure;` |
| 15 | `20261223100000_booking_calendars.sql` (ADR 0110 §13, plan B7), right after step 14 in the same O.7b window; it refuses to run before step 14. Nothing new in Vault (O.7d's two entries serve its job too) | `select to_regclass('public.connections') is not null;`, `select not has_table_privilege('authenticated', 'public.connections', 'select');`, `select to_regprocedure('public.booking_calendars_claim(integer,integer,integer,text,uuid,uuid)') is not null;`, `select not has_function_privilege('authenticated', 'public.booking_feed(text)', 'execute');`, `select 'booking-calendars' = any (enum_range(null::public.worker_job)::text[]);`, `select public.booking_limit('max_calendars') = 3;` and `select count(*) = 1 from cron.job where jobname = 'linkyo-booking-calendars';`; then `select public.worker_call('booking-calendars');` prints a request id |
| 16 | `20261224100000_team_mfa.sql` ([ADR 0128](DECISIONS/0128-before-the-bookings-flag.md), programme H2.1), right after step 15 in the same O.7b window. It changes nobody's access: the switch comes later, by hand ([TEAM_MFA.md](TEAM_MFA.md), O.7e). In the Auth settings TOTP is on (section 4) | `select mfa_required = false from public.team_settings;`, `select not has_table_privilege('authenticated', 'public.team_settings', 'select') and not has_table_privilege('service_role', 'public.team_mail_proofs', 'select');`, `select not has_function_privilege('service_role', 'public.team_mfa_require(boolean)', 'execute');`, `select prosrc like '%team_mfa_ok%' from pg_proc where oid = 'public.has_permission(text)'::regprocedure;` and, **before the switch may go on**, `select has_table_privilege('postgres', 'auth.mfa_factors', 'delete') and has_table_privilege('postgres', 'auth.sessions', 'delete');`. If only the last one is `false`, go on with step 17 and leave the switch off: a reset could not remove a lost phone |
| 17 | `20261224110000_client_errors.sql` (ADR 0128, programme H3.1), right after step 16 in the same O.7b window. Nothing is sent before O.7e2 | `select to_regclass('public.client_errors') is not null and not has_table_privilege('authenticated', 'public.client_errors', 'select');`, `select not has_function_privilege('authenticated', 'public.client_error_record(jsonb)', 'execute');` and `select count(*) = 1 from cron.job where jobname = 'linkyo-purge-client-errors';` |
| 18 | `20261224120000_system_state.sql` (ADR 0128, programme H3.3), right after step 17 in the same O.7b window | `select has_function_privilege('authenticated', 'public.admin_system_state()', 'execute') and not has_function_privilege('anon', 'public.admin_system_state()', 'execute');`; then the owner's Übersicht shows the System card without "Der Datenbank fehlt die Migration für diese Karte" |
| 19 | `20261225100000_booking_team.sql` ([ADR 0110](DECISIONS/0110-appointments.md) §15, programme B8 item 1), right after step 18 in the same O.7b window | `select count(*) = 5 from public.role_permissions where permission in ('bookings.view', 'bookings.manage');`, `select has_function_privilege('authenticated', 'public.admin_booking(text)', 'execute') and not has_function_privilege('anon', 'public.admin_booking(text)', 'execute');`, `select not has_function_privilege('service_role', 'public.admin_booking_contact(text, text)', 'execute');` and `select to_regclass('public.bookings_visitor_address') is not null;` |
| 20 | `20261226100000_reserved_preise.sql` ([ADR 0132](DECISIONS/0132-prices-and-promises.md)); it adds one reserved name and waits for nothing. First: `select count(*) = 0 from public.profiles where username = 'preise';` | `select count(*) = 1 from public.reserved_usernames where username = 'preise';` |
| 21 | `20261227100000_booking_opening.sql` ([ADR 0110](DECISIONS/0110-appointments.md) §7, programme D4 item 3), right after step 20 in the same O.7b window; it refuses to run before step 9 | `select to_regprocedure('public.booking_opening_days(uuid,date,integer)') is not null;`, `select not has_function_privilege('anon', 'public.booking_opening_days(uuid,date,integer)', 'execute') and not has_function_privilege('authenticated', 'public.booking_opening_days(uuid,date,integer)', 'execute');` and `select prosrc like '%''opening''%' from pg_proc where oid = 'public.booking_hours_for(uuid,jsonb)'::regprocedure;`. Until it has been run the launch check of the bookings ("The launch check") says FIX, because it compares the database with the files here |
| 22 | `20261228100000_activity_pages.sql` (programme D6.7); it adds one function that reads and waits for nothing but the team's first migration. Until it has been run, the launch check of the bookings (below) names it as missing, because it compares the project with the files here | `select has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute') from (select 'public.admin_activity_page(bigint, text[], text, text[], uuid, integer)'::regprocedure as f) x;`; then the console's Aktivität offers "Mehr laden" and no longer says that only the last entries are shown |
| 23 | `20261230100000_console_reads.sql` ([ADR 0140](DECISIONS/0140-console-asks-for-what-it-shows.md)), with a backup first. It adds functions that read and mends one line of `admin_customers()`, so it may run while the site is in use, and it needs nothing from the steps above. Before it, note how many customers the console's Kunden shows | `select bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')) from unnest(array['public.admin_customers_page(text, text[], text[], text, text, integer, integer, uuid)', 'public.admin_customer(uuid)', 'public.admin_customer_lookup(uuid, text)', 'public.admin_overview(integer, integer)', 'public.admin_analytics()', 'public.admin_sign_ins_page(text, integer, integer)']) f;` and `select prosrc like '%jsonb_typeof(s.page -> ''blocks'')%' from pg_proc where oid = 'public.admin_customers()'::regprocedure;`; then the console's Kunden shows the same number of customers as before |
| 24 | `20261230110000_rate_limits.sql` ([ADR 0139](DECISIONS/0139-limits-for-the-whole-site.md)), **only when `/datenschutz` on the live site names the check values against abuse** (the text is the owner's); until then leave it out, no later step waits for it. It only adds, so it may run while the site is in use | `select has_function_privilege('service_role', 'public.rate_limit_take(text, text, integer, integer)', 'execute') and not has_function_privilege('anon', 'public.rate_limit_take(text, text, integer, integer)', 'execute');`, `select not has_table_privilege('service_role', 'public.rate_limits', 'select') and not has_table_privilege('authenticated', 'public.rate_limits', 'select');` and `select count(*) = 1 from cron.job where jobname = 'linkyo-purge-rate-limits';` |
| 25 | `20261231100000_web_vitals.sql` ([ADR 0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md), programme H3.2). It only adds, so it may run while the site is in use; nothing is counted until the web's switch is on (O.7e3) | `select has_function_privilege('service_role', 'public.web_vitals_record(jsonb)', 'execute') and not has_function_privilege('anon', 'public.web_vitals_record(jsonb)', 'execute');`, `select not has_table_privilege('authenticated', 'public.web_vitals', 'select');`, `select has_function_privilege('authenticated', 'public.admin_web_vitals(integer)', 'execute') and not has_function_privilege('anon', 'public.admin_web_vitals(integer)', 'execute');` and `select count(*) = 1 from cron.job where jobname = 'linkyo-purge-web-vitals';` |
| 26 | `20261231110000_prepared_pages.sql` (ADR 0141, programme H3.4), after step 16. It only adds, so it may run while the site is in use | `select has_function_privilege('authenticated', 'public.admin_prepared_pages()', 'execute') and not has_function_privilege('anon', 'public.admin_prepared_pages()', 'execute');`, `select has_function_privilege('service_role', 'public.prepared_claim(text, text, text)', 'execute') and not has_function_privilege('authenticated', 'public.prepared_claim(text, text, text)', 'execute');`, the same with `'public.queue_prepared_orphans(integer)'`, `select not has_table_privilege('authenticated', 'public.prepared_pages', 'select') and not has_table_privilege('service_role', 'public.prepared_invites', 'select');` and `select count(*) = 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'media insert prepared';`. A look by hand once somebody has time, no reason to stop: make a page under "Vorbereitete Seiten" in the team area, or press "Für das Team speichern" on a draft; then it stands under "In Arbeit", in a colleague's browser too |
| 27 | `20270101100000_booking_ready.sql` ([ADR 0110](DECISIONS/0110-appointments.md) §9, §17), with a backup first, after step 15 and before `NEXT_PUBLIC_BOOKINGS=1`. It may run while the site is in use, best at a quiet hour: until it is through (well under a second, or up to 5 seconds each while a page or a booking is being saved) nobody can sign up, save a page, change a profile or delete an account, bookings or not; those wait and then go on, and reading is never held up but for bookings. If it stops with a lock timeout nothing has changed: run it again. From the next night on, blocked IP addresses end 6 months after they were last blocked, for the whole site; the console says so once bookings are on. First note how many that would be: `select count(*) from public.blocked_ips where created_at < now() - interval '6 months';` | `select has_table_privilege('authenticated', 'public.booking_dpa_acceptances', 'select') and not has_table_privilege('authenticated', 'public.booking_dpa_acceptances', 'insert,update,delete') and not has_table_privilege('anon', 'public.booking_dpa_acceptances', 'select') and not has_table_privilege('service_role', 'public.booking_dpa_acceptances', 'insert,update,delete,truncate');`, `select bool_and(prosrc like '%linkyo:agreement%') from pg_proc where oid in ('public.booking_owner_add(uuid,jsonb)'::regprocedure, 'public.booking_calendar_add(text,text)'::regprocedure);`, `select count(*) = 0 from public.bookings b join public.booking_settings s on s.profile_id = b.profile_id where b.retention_days is null;`, `select count(*) = 0 from public.booking_settings s where s.dpa_version is not null and not exists (select 1 from public.booking_dpa_acceptances a where a.profile_id = s.profile_id and a.version = s.dpa_version);` (false: somebody accepted the contract in the moment the file ran. Copy those acceptances too with `insert into public.booking_dpa_acceptances (profile_id, version, accepted_at) select s.profile_id, s.dpa_version, s.dpa_accepted_at from public.booking_settings s where s.dpa_version is not null and s.dpa_accepted_at is not null on conflict do nothing;`, which may run any number of times), `select prosrc like '%for key share%' from pg_proc where oid = 'public.booking_link_resend(text,text,text)'::regprocedure;`, `select count(*) = 1 from pg_trigger where tgname = 'booking_keep_days' and tgrelid = 'public.bookings'::regclass;`, `select count(*) = 1 from pg_trigger where tgname = 'booking_dpa_name' and tgrelid = 'public.sites'::regclass;` and `select prosrc like '%booking.\%%' from pg_proc where oid = 'public.booking_purge()'::regprocedure;` |

**Step 8a also records the hosted zone data** (a note, not a check: no answer stops the order). Run
`select public.feed_show_end('2026-12-05', 'America/Winnipeg');` and write the answer, with the date and the server
version, into ADR 0104's "Parity, measured" next to the local measurement: the local image
(`supabase/postgres:17.11.0.006`) answers `2026-12-06 06:00:00+00` (Winnipeg at UTC−6 in winter), Node 22.23.5 (ICU
78.3, tz 2026e) `2026-12-06 05:00:00+00` (UTC−5 from 2026-11-01). Either answer is accepted: the refresh's 26-hour
windows hold a one-hour skew (ADR 0104, "What holds instead"). The answer says only which zone data the hosted
database has: where it differs from the server's Node, the refresh computes such a show's end an hour away from the
end a render computes, and a later run still covers it.

Steps 13 to 15 come before `NEXT_PUBLIC_BOOKINGS=1` on production. Without 13 and 14 no booking e-mail leaves, not even
a hold's code: `siteState().bookings` probes `booking_job_fresh()` (step 13) besides `booking_offer()` and keeps every
booking line off until both answer (B5 review R9), and the job and the inline sends stop with `db_missing`, releasing
every row untried, until step 14 is there. Without 15 bookings would work but Optionen would show no Kalender group: no
calendar could be connected and no feed made, so a time already taken in a creator's own calendar would still be
offered. Nothing probes step 15.

Steps 16 to 21 come in the same O.7b window, in timestamp order like every other. The site and the console work without
them: no card of the second step appears, a failure report is dropped, the System card shows only what the server
knows by itself, the team has no "Buchungen", and no page says whether a studio is open right now. Bookings still wait
for what 16 to 19 prepare: the second step as a must (O.7e) and the green heartbeat on the System card (O.7d).

Steps 23 and 24 do not know each other, and the site and the console work without them. `npx supabase db push` would run
both at once: while the privacy policy lacks its sentence, step 23 goes through the SQL editor or the Management API, as one
file. Until both have run, the launch check of the bookings (below) marks what is missing with FIX and does not say `ready`,
because it compares the project with the files here, as at step 22: so the sentence is needed before O.7h too.

Steps 25 and 26 do not know each other either, and the site and the team area work without them. The launch check misses them in
the same way, so they are due before O.7h as well.

Step 27 holds the protections that the texts on bookings promise (they are with the owner), so it comes before the texts are
released and before the flag. Until it has run the site works as before, only without them.

"With a backup first" (step 23): on the Free plan there is none. Until Supabase Pro is booked that is the copy by hand of
[BACKUPS.md](BACKUPS.md), section 1.

The check also calls a missing file "out of order" once a later one is there, and says not to run it, because an old file
could put its old functions back. So take step 23 in its turn, although it needs none of the steps above: it replaces
`admin_customers()`. A missing file that only creates new names it calls "independent, any time after …" and names the last
file it builds on: steps 7, 17, 18, 20, 22, 24 and 25 put nothing old back, so they may come after later ones. Step 26 does
not either, but the check cannot tell (the file adds a policy to Storage's own table): take it in its turn. Step 27 replaces
functions of steps 9, 11, 12 and 15: always after them. What else a step
waits for (step 24: the sentence in the privacy policy) is in its row above; the check cannot know it.

The flag never comes before step 4. If it does, nothing breaks: the dashboard hides the switch (the store's `PGRST200`
fallback), server readers treat the release as absent, the route answers `unavailable`, and only the website's claims
say "now" too early.

### Read-only counts before the booking words are reserved (O.7a)

Bookings reserve five usernames and two project addresses (ADR 0110 §1). The migration refuses to run while an account
holds one of the names, and renames projects at `termin` or `termine` to `<slug>-2` (the old address stays in `was` and
redirects). `packages/blocks/src/rules.ts` refuses those names and addresses as soon as its change is deployed, so a
page that still holds such a project could no longer be saved, and an account already named so would lose its page's
address: that change reaches the default branch only once the counts below are recorded and are zero, or the migration
has run on the hosted project.

The owner runs this once, when the build team says phase B2 is merged (SQL editor or the Management API; it only reads
and works with or without migration 17's `site_releases`), and sends the three numbers, never the names:

```sql
select
  (select count(*) from public.profiles
    where username::text in ('termin', 'termine', 'appointments', 'booking', 'bookings')) as accounts,
  (select count(*) from public.sites s,
    jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array'
      then s.page -> 'blocks' else '[]'::jsonb end) b
    where b ->> 'type' = 'project' and b ->> 'slug' in ('termin', 'termine')) as projects,
  case when to_regclass('public.site_releases') is null then 0
    else (xpath('/row/n/text()', query_to_xml($q$select count(*) as n from public.site_releases r,
      jsonb_array_elements(case when jsonb_typeof(r.page -> 'blocks') = 'array'
        then r.page -> 'blocks' else '[]'::jsonb end) b
      where b ->> 'type' = 'project' and b ->> 'slug' in ('termin', 'termine')$q$, false, true, '')))[1]::text::bigint
  end as published_projects;
```

`accounts` above zero: decide what to tell each owner first (ADR 0110 owner decision 15); the migration stays refused
until those accounts have other names. Projects above zero: nothing to decide, the migration renames them.

| Counted | Result |
|---|---|
| Local stack (2026-12-20, every migration applied) | `accounts` 0, `projects` 0, `published_projects` 0 |
| Hosted project | **Pending (owner, O.7a).** Not run by the build team, which never queries the hosted project |

### The launch check (O.7f)

`apps/web/scripts/check-bookings-live.mjs` checks everything the bookings need before the flag, and once more after it.
It only reads: five public pages of the live site (seven once bookings are on, one on a demo build), and SELECTs on the
hosted project as Supabase's read-only user. Run it from an up-to-date checkout of the default branch, since it compares
the project with that checkout's migrations. It can run after any step from O.7b on: each step has its line, and the
lines of later steps still say "FIX". One run names every cause it can see, not only the first; a line without a mark says
what it could not judge yet, because something before it is missing.

1. Make a key: https://supabase.com/dashboard/account/tokens, "Generate new token", **scoped** to the one project, every
   permission "No access" except **Database**, which gets "Read" (never "Read-write"), with an expiry that just covers
   your go-live days. The key can read every table, so treat it like a password and keep it in your password manager,
   nowhere else.
2. Type it into the shell without it being shown or kept in the history, run the check, and forget it:

   ```bash
   read -rs SUPABASE_ACCESS_TOKEN; export SUPABASE_ACCESS_TOKEN
   node apps/web/scripts/check-bookings-live.mjs --site=https://<the live site>
   unset SUPABASE_ACCESS_TOKEN
   ```

3. After O.7i, delete the key on the same page.

Never paste the key into a chat, a ticket or the command itself: the script refuses a key on the command line. It prints
no key, no Vault value and nothing about a person, so its output may be sent to the build team. Which project it reads it
takes from the live site itself.

| Last line | Exit | Means |
|---|---|---|
| `ready` | 0 | the flag may go on (O.7h) |
| `waiting: everything technical is ready, …` | 3 | only the lines marked OWNER are left: what the owner and a lawyer supply (O.7g) |
| `not ready: … to fix` | 1 | the lines marked FIX, each with the step that fixes it |
| `not checked: …` | 2 | the check could not judge: a wrong address, no key or a refused one, no answer from Supabase, a page of the site that does not answer, a key whose user does not see every row, or an error nobody expected. It never means "not ready" |

It cannot see an emptied Vault entry (it reads names only) or a wrong worker secret: the heartbeats prove those. Of the
team it reads whether a registered second step still exists at Supabase Auth (its kind and state, never a secret). It
checks the time zones for 400 days, so it takes about half a minute. Of the legal texts it reads both sides, this checkout
and the live pages: approved words that are merged but not deployed are a FIX line, never "ready". Locally: `--local`, with the stack and a build
running (`e2e/launch-bookings-real.spec.ts` and `e2e/launch-check.spec.ts` do it in CI).

**Recorded before the flag.** Three things no script can see, or that happen once:

| What | Where it is described | Result |
|---|---|---|
| The e-mails in real mail programs, light and dark, the invite accepted, moved and cancelled, one corporate link rewriter | B5's client matrix (`docs/PROGRAMME.md`, B5 "Owner"; ADR 0110 §25) | **Pending (O.3).** |
| Scaleway passes `text/calendar; method=REQUEST` on unchanged | B1.4 (`docs/PROGRAMME.md`; ADR 0110 §11, "Pending (O.3)") | **Pending (O.3).** |
| Time zones, Node against the hosted Postgres, 400 days | the line "Time zones" of the launch check | **Pending (O.7f).** |

**Rolling manual publishing back.** Never by unsetting the flag alone: `public_page()` serves a published copy whenever
`public.site_releases` has a row for the account, flag or not. With the flag gone, those creators keep a frozen page
for visitors and lose every control to publish or switch off (the route answers 409 `unavailable`). The order, each
step with the founder's go-ahead:

| Step | What | Read-only check |
|---|---|---|
| R1 | Vercel (Production): remove `NEXT_PUBLIC_MANUAL_PUBLISHING`, then redeploy. No account can switch on from then on | the switch is gone from Settings › Veröffentlichen; `POST /api/account/publish` answers 409 `unavailable` |
| R2 | At once after R1, through the Management API: `delete from public.site_releases;` Visitors see each working copy, changes that were still private included, within the one-minute cache window | `select count(*) = 0 from public.site_releases;` |

The migration itself stays (its functions serve the working copy without a release). Turning the feature on again later
is step 5 above; new accounts then start with it on again, and existing ones get Home's offer where they have not
used it on that device.

### Scheduled jobs (19 once every migration has run)

The migrations schedule them with pg_cron (enabled by the security migration); a job without a migration's number in the
table is there since the first eight. Check them under Database → Cron Jobs, or with
`select jobname, schedule from cron.job;`:

| Job | When (UTC) | What |
|---|---|---|
| `linkyo-purge-sign-ins` | daily 03:17 | deletes sign-ins older than 30 days |
| `linkyo-purge-unconfirmed` | daily 03:27 | deletes sign-ups nobody confirmed within 7 days |
| `linkyo-settle-referrals` | hourly at :41 | the invite program (ADR 0064): settles invites the sign-in routes missed, and gives rewards an inviter reached while suspended |
| `linkyo-purge-form-limits` | daily 03:37 | deletes the withdrawal and cancellation form counters older than 1 day |
| `linkyo-service-maintenance` | daily 03:47 | completes delivered orders after 14 days, queues briefing photos for deletion and clears briefing text 30 days after an order ends, deletes withdrawal and cancellation records after 3 years |
| `linkyo-ai-cleanup` | every 5 minutes | fails AI runs stuck for 10 minutes and releases their budget, drops drafts after 7 days and the run log after 30 days, budget days after 90 |
| `linkyo-purge-page-stats` (migration 13) | hourly at :05 | page statistics (ADR 0081): deletes every visitor hash and the day's salt once the Berlin day is over, so nobody can be recognised again; the daily counts stay |
| `linkyo-purge-reports` (migration 14) | daily 03:53 | reports of pages (ADR 0092): 180 days after the decision the reporter's name, e-mail address, words and link are emptied; the row stays, so the counts do |
| `linkyo-event-feeds-sweep` (migration 19) | daily 03:33 | tour dates (ADR 0104): deletes a connected artist no page has named for 7 days, drops past shows from the cached lists and (migration 21) from the record of when each show was first read, and the quota counters after 30 days; pure SQL, it calls no provider |
| `linkyo-fans-sweep` (migration 24) | daily 03:23 | the fan list (ADR 0122): deletes sign-ups nobody confirmed once their link expired, and unsubscribed rows after 30 days |
| `linkyo-purge-mcp` (migration 26) | daily 03:43 | AI assistants (ADR 0126): deletes answered or expired authorizations and codes a day after they expire, expired tokens, connections revoked 30 days ago, suggestions untouched for 30 days, assistants without a connection for 90 days and the counters after two days |
| `linkyo-booking-tick` (migration 28) | every minute | bookings (ADR 0110 §12): holds whose code was never confirmed expire, requests nobody answered in time are declined (with the visitor's e-mail queued), confirmed bookings that have ended become completed; pure SQL, it sends nothing itself |
| `linkyo-booking-purge` (migration 28; its rules as migration 46 replaced them) | daily 03:57 | bookings (ADR 0110 §17). **Clears the personal fields** of bookings that ended longer ago than their retention period and of cancelled ones 30 days after the cancellation. The period is the account's setting when the booking was made (default 90 days); a longer setting later holds for new bookings only, a shorter one for all. **Deletes** holds that were never confirmed after 1 day, and declined and expired bookings 30 days after they closed; cancelled ones too, but only once their date is past: until then the empty row stays, because the creator's own calendar may still hold the event, known only by the booking's id. E-mail rows past their expiry stop waiting; the content of every finished one is emptied; those without a booking go 7 days after they finished, the limits' counters after 1 day. **Busy times** go 2 days after they ended, and all of a calendar's once it has had no good read for 30 days (bookings off, the account suspended or the calendar broken); its next read is then a full one. Outside bookings it **deletes** the team's log entries about bookings (`booking.…`) after 12 months, every other entry stays, and blocked IP addresses 6 months after they were last blocked |
| `linkyo-booking-notify` (migration 32) | every 5 minutes | bookings (ADR 0110 §12): `worker_call('bookings')` posts to `/api/maintenance/bookings` (5 s timeout; the route answers 202 and sends the outbox, polls delivery and writes the heartbeat); posts nothing until the Vault entries above exist |
| `linkyo-cron-history` (migration 32) | daily 04:13 | deletes `cron.job_run_details` rows older than 7 days (the tick alone writes 1,440 a day) |
| `linkyo-booking-calendars` (migration 34) | every 15 minutes | busy calendars (ADR 0110 §13): `worker_call('booking-calendars')` posts to `/api/maintenance/booking-calendars` with the same worker secret (5 s timeout; the route answers 202, reads the due calendars of accounts with bookings on, stores their busy times and writes the heartbeat `booking-calendars`); posts nothing until the Vault entries above exist |
| `linkyo-purge-client-errors` (migration 36) | daily 04:07 | failure reports (ADR 0128): deletes the rows of 30 days ago and older, by Berlin days |
| `linkyo-purge-rate-limits` (migration 43) | every 5 minutes | the limits of the whole site (ADR 0139): deletes the counters whose window has ended |
| `linkyo-purge-web-vitals` (migration 44) | daily 04:17 | loading times (ADR 0141): deletes what was counted 90 days ago and earlier |

The System card on the console's Übersicht (owners only, migration 37) shows the last run of each and says when one is
late, switched off or failed last time.

### Storage buckets

The media migration creates three buckets with their policies (no dashboard step):

| Bucket | Public | Limit | For |
|---|---|---|---|
| `media` | yes | 5 MB; JPEG, WebP, PNG | page pictures, `media/<uid>/<yyyy>/<uuid>.<ext>`; those of pages the team prepares, `media/prepared/<link>/<yyyy>/<uuid>.<ext>` (migration 45) |
| `briefing` | no | 10 MB; JPEG, WebP, PNG, HEIC | photos a customer sends with an order |
| `deliverables` | no | 10 MB; JPEG, WebP, PNG | Premium story pictures |

Pictures are shown through the app's image optimizer (`/_next/image`); `next.config.ts` allows the
project's `/storage/v1/object/public/media/**` path from `NEXT_PUBLIC_SUPABASE_URL`.

A creator puts pictures into the folder of their own account only; the team also into the folder of a customer whose order
it works on (`team_may_upload_for`). Migration 45 adds one more policy, `media insert prepared`: whoever may edit prepared
pages may also put pictures below `prepared/<link>/`. Nobody changes or deletes one there from a browser; the server does.

**Files are deleted only through the Storage API**, never with SQL. SQL puts what should go into
`public.storage_purge`; `POST /api/maintenance/storage-purge` drains it. The route answers 404
unless `MAINTENANCE_SECRET` is set (server only, a long random value) and the request carries
`Authorization: Bearer <MAINTENANCE_SECRET>`. First it queues the folders below `media/prepared/` that
have had no page for a day (none without migration 45), then it drains the queue, 100 of each at the most. It answers
`{ ok, orphans, removed, failed }`, or 500 when it could not look or could not read the queue.
**Nothing calls it yet.** It is due once a day, from pg_cron like the booking jobs (owner decision 24 in
[PROGRAMME.md](PROGRAMME.md); Vercel Cron sends a GET, which this route does not take). Two runs at once never remove the
same folder, and one that Storage says nothing about ends after 30 seconds and waits for the next run.

Deleting an account removes its folders at once and queues only what failed. Deleting a prepared page queues its folder in
the same step and removes it right after, so its link is free again only once the files are gone.

### Daily refresh of creator pages (Vercel Cron)

Past shows leave a creator page by themselves once their day is over everywhere on Earth, 36 hours
after the date's UTC midnight ([ADR 0097](DECISIONS/0097-past-events.md)). The page applies the rule
whenever it is rendered; a cached copy rendered before a show ended is served once more to the first
visitor after it went stale. A daily job closes that gap:

- **Route:** `/api/maintenance/refresh-pages` (GET for Vercel Cron, POST by hand). It drops the
  cached example pages and `/directions` routes, then asks `pages_due_refresh(since, until, after)`
  for the pages whose show ended or whose block schedule turned in the last 26 hours (1000 names at
  a time, within 45 seconds) and drops one `/u/<name>` per page. Answer `200 { ok, pages, capped }`;
  a database without the function answers 200 with `creators: "skipped"`.
- **Schedule:** two daily entries on the same plain path in `apps/web/vercel.json` → `"crons": [{ "path":
  "/api/maintenance/refresh-pages", "schedule": "1 12 * * *" }, { "path": "/api/maintenance/refresh-pages",
  "schedule": "5 23 * * *" }]`:
  - `1 12 * * *`, daily at 12:01 UTC, right after every show of the day before has ended (ADR 0097);
  - `5 23 * * *`, daily at 23:05 UTC, the first run after midnight in Berlin in both seasons (00:05 in winter, 01:05
    in summer), when a release's count turns ([ADR 0099](DECISIONS/0099-release-countdown.md)). Hobby promises only
    the hour, so it may run anywhere from 23:00 to 23:59 UTC; that is never before midnight in Berlin (23:00 UTC is
    already midnight in winter, 22:00 UTC in summer). A 22:xx UTC time would run before it in winter.

  The path takes no query (`vercel-crons.test.ts` refuses one); entries are told apart by path and schedule. Only
  production deployments run crons; previews never do.
- **Secret:** `CRON_SECRET` in the Vercel project (Production; server only, a long random value, it
  may equal `MAINTENANCE_SECRET`). Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`; a
  manual call may use either secret. Without `CRON_SECRET` the scheduled Vercel call answers 404
  and the daily refresh does not run; a manual call with `MAINTENANCE_SECRET` still works. Pages
  stay correct after their next re-render (60 s on `/u`) either way. Nothing in this repository
  sets it on Vercel.
- **The Hobby cron rule:** the Vercel plan is treated as **Hobby** until the founder confirms Pro
  (`PLAN = "hobby"` in `apps/web/src/lib/server/vercel-crons.test.ts`). On Hobby every `crons`
  entry must run at most once a day, or Vercel fails the whole **deployment**, not only the job;
  Hobby may also run a daily job at any minute of its hour. The test keeps every entry daily at
  most, on a GET route that accepts `CRON_SECRET`. Anything more frequent goes through pg_cron, or
  waits for Pro.
- **Needs:** migration 16 (`20261203100000_past_events.sql`) on the hosted project, else the
  creator part is skipped and only examples and `/directions` refresh.
- **Manual publishing:** migration 17 (`20261204100000_manual_publishing.sql`) replaces
  `pages_due_refresh` so it reads what visitors see: the published copy while an account has one
  ([ADR 0098](DECISIONS/0098-manual-publishing.md)). A show that only the private working copy holds
  never makes a page due; publishing drops the page's cache by itself.
- **Release countdown:** migration 18 (`20261205100000_release_countdown.sql`) makes `pages_due_refresh` also list
  pages with a music block whose words change at a Berlin midnight in the window (99 days before its release date to
  the day after). Without it, such a page is still correct after its next re-render; a quiet one may show its previous
  count once, to its first visitor after midnight.
- **Tour dates:** migration 20 (`20261210100000_feed_show_zones.sql`) makes `pages_due_refresh` also list pages whose
  synced show ended at its venue in the window: at local midnight after its date where the provider names the venue's
  zone, else after the 36 hours (`feeds_turn_between`, [ADR 0104](DECISIONS/0104-event-feeds.md)). The 23:05 UTC run
  catches a show at a venue from UTC+1 to about UTC+11 (Berlin in either season, Tokyo, Sydney) the day it ends;
  venues at UTC+12 to UTC+14 end by 12:00 UTC on the date and the same day's 12:01 run catches them; venues at UTC+0
  and west of it wait for the next day's 12:01 run. Without the migration, such a page is still correct after its next
  re-render; a quiet one may show an ended synced show once, to its first visitor.

### Tour dates from Ticketmaster (Vercel Cron)

A connected artist's upcoming shows are read by our server only ([ADR 0104](DECISIONS/0104-event-feeds.md)):

- **Route:** `/api/maintenance/event-feeds` (GET for Vercel Cron, POST by hand), bearer `CRON_SECRET` or
  `MAINTENANCE_SECRET`. It claims due feeds 12 at a time, reads 3 at once behind 4 starts a second, stops claiming after
  45 s, and drops the cache of the pages whose shows changed. Answer `200 { ok, claimed, synced, changed, failed,
  skipped, quota }`; a database without migration 19 answers 200 with `skipped: "migration"`; without
  `TICKETMASTER_API_KEY` (or a wrong secret) the route answers 404.
- **Schedule:** `{ "path": "/api/maintenance/event-feeds", "schedule": "17 4 * * *" }` in `apps/web/vercel.json`,
  **daily**, like every entry while the plan is treated as Hobby. Hourly later in one of two ways (OD-8): `17 * * * *`
  once the founder confirms Vercel Pro, or pg_cron waking the same route through the shared `worker_call()` (I-4, wave 2)
  with the Vercel entry left daily.
- **Key:** `TICKETMASTER_API_KEY` (Vercel, Production, server only) is the switch. It is set only after go-live step 7's
  checks and E7's answers (step 8). Removing it switches the feature off again: the sheet says "Bald", pages keep their
  own dates, and synced shows leave them 14 days after the last successful read.
- **Quota:** held in SQL per UTC day (sync 4,000, interactive 500, 100 per account). Check the day with
  `select share, calls from public.event_feed_calls where day = (now() at time zone 'UTC')::date;`.

### The smart music link (ADR 0123)

A pasted release is looked up on the other stores by our server, at edit time only ([ADR 0123](DECISIONS/0123-music-smart-link.md)):

- **Route:** `/api/music-links` (GET: which stores are on; POST `{ url, artist? }`: the lookup), Bearer of a signed-in
  account, 20 lookups per account and 40 per address in 10 minutes. 404 in a demo build, 503 with `MUSIC_LOOKUP=off`.
- **Keys** (Vercel, Production, server only; go-live step 8g): none for Deezer and Apple. `SPOTIFY_CLIENT_ID` and
  `SPOTIFY_CLIENT_SECRET` (Spotify search; without them a pasted Spotify link is read through Spotify's keyless oEmbed),
  `YOUTUBE_API_KEY` (YouTube Music; a search costs 100 of the default 10,000 daily units), `TIDAL_CLIENT_ID` and
  `TIDAL_CLIENT_SECRET`. Removing a key switches that store off; the sheet then lists it as not set up. Redeploy after
  any change so the Datenschutz names the stores asked.
- **No database:** answers are kept in each server instance's memory for at most a day; nothing per creator.
### Custom domains (Vercel Cron)

A creator's own domain is checked by our server only ([ADR 0125](DECISIONS/0125-custom-domains.md)):

- **Route:** `/api/maintenance/custom-domains` (GET for Vercel Cron, POST by hand), bearer `CRON_SECRET` or
  `MAINTENANCE_SECRET`. It checks every verified domain whose last check is older than 20 hours, 120 a run, four at a
  time, no new one after 45 s. Answer `200 { ok, checked, active, failing, failed }`; without the Vercel token (or a
  wrong secret) the route answers 404.
- **Schedule:** `{ "path": "/api/maintenance/custom-domains", "schedule": "41 4 * * *" }` in `apps/web/vercel.json`,
  daily like every entry while the plan is treated as Hobby.
- **Token:** `VERCEL_API_TOKEN` with `VERCEL_PROJECT_ID` (Vercel, Production, server only) is the switch (go-live step
  17), for the dashboard and for `proxy.ts` alike. Without it the proxy answers every host as before custom domains.
  To switch off again, first remove the connected domains from the Vercel project (`select hostname from
  public.custom_domains where verified_at is not null;`): Vercel keeps routing a domain that is on the project, and the
  switched-off proxy would answer it like linkyo.app. Then unset the token and redeploy.
- **Targets:** `LINKYO_DOMAIN_CNAME` (default `cname.vercel-dns.com`) and `LINKYO_DOMAIN_A` (default `76.76.21.21`,
  comma-separated) only when Vercel names other targets for the project.
- **Subdomains:** `mila.linkyo.app` needs `*.linkyo.app` on the project (Vercel's nameservers for the wildcard
  certificate), every alias under `linkyo.app` in `LINKYO_APP_HOSTS`, then `LINKYO_SUBDOMAINS=on`. Off by default;
  with it alone, hosts outside `linkyo.app` stay as before.
- **Look at it:** `select status, count(*) from public.custom_domains group by status;`.

### Other settings

The invite program needs no setting of its own. Invite links use `NEXT_PUBLIC_SITE_URL` when it is
set, otherwise the address the app is served from; set it once `linkyo.app` is live. The throwaway
domains the checks refuse are in `public.disposable_domains` (48 seeded); the team adds more with
SQL (`insert into public.disposable_domains values ('example.org');`).

The local stack raises the Auth rate limits (`sign_in_sign_ups`, `token_verifications` = 1000 in
`supabase/config.toml`) for the real-mode test suites. The hosted project keeps the limits set in
its dashboard.

## 4. Auth settings — waits for the domain

In Authentication → URL Configuration, or with `PATCH /v1/projects/<ref>/config/auth`:

- **Site URL:** the production address (today `https://link-web-one.vercel.app`, later the chosen
  domain).
- **Redirect URLs:** `https://link-web-one.vercel.app/**` (and the chosen domain's `/**` later).
- **Email (sign-in is a 6-digit code, no passwords, ADR 0035):**
  - email provider on, confirm email on;
  - secure email change on;
  - email OTP length 6, OTP expiry 600 seconds (10 minutes);
  - minimum interval between emails per user: 30 seconds (the app offers a new code after 30 s).
- **Rate limits (Authentication → Rate Limits).** Our own limits (ADR 0139) belong to our routes. Supabase Auth has
  numbers of its own, which hold beside them: e-mails an hour, sign-ups and sign-ins, and checks of a code per address.
  The founder chooses them once SMTP works. A captcha there would load a third party on the sign-in pages: it needs a
  decision and a line in the privacy policy first.
- **The team's second step** ([TEAM_MFA.md](TEAM_MFA.md); Authentication → Multi-Factor): the authenticator app (TOTP)
  on, for setting it up and for checking codes; the phone factor off. "Secure email change" above matters here too:
  without it, one open session is enough to move a member's address to another mailbox. Supabase can write to an account
  when a factor is added or removed; that is worth switching on once SMTP works, as Linkyo sends no such e-mail itself.
- **SMTP (first):** the built-in mailer sends only to the project's team, a few e-mails per hour,
  and on the Free plan it does not allow template edits. Set up custom SMTP with Scaleway TEM
  (`docs/SETUP_ACCOUNTS.md` row 5):
  1. the founder chooses the domain;
  2. verify it in Scaleway TEM (SPF, DKIM, DMARC, MX);
  3. Authentication → SMTP: host `smtp.tem.scaleway.com`, port 587 (STARTTLS), user = the Scaleway
     project ID, password = the secret key of an IAM API key, sender on the domain;
  4. raise the Auth e-mail rate limit (custom SMTP starts at 30 per hour).
- **Templates (after SMTP):** the three files in `supabase/templates/`, with the subjects from
  `supabase/config.toml`:
  - Confirm signup: `confirmation.html` (new accounts: the code and a one-click link);
  - Magic Link: `magic_link.html` (returning accounts: the same);
  - Change Email Address: `email_change.html`.

## 5. First owner

Sign up on the site with your own email and confirm it. Then, once, in the SQL editor:

```sql
select public.make_owner('you@example.com');
```

Everyone else is added in the console (Team), after they have signed up.

## 6. Deploy and check

Redeploy on Vercel (environment variables apply to new deployments). Then check:

- sign up, the email arrives, and the link opens the welcome flow;
- the page saves, and a picture uploaded in the editor is served from `/_next/image`;
- the page is public at `/<username>` once the welcome flow is finished;
- sign out, then sign in, and Settings → Recent sign-ins shows the device;
- `/admin` opens for the owner and shows the account under Customers and Security;
- an invite link (`/i/<code>`, the code is in `profiles.referral_code`) opened in a private
  window leads to the sign-up with "You were invited to Linkyo" (or the inviter's page name), and
  after the code is entered `select state from public.referrals order by created_at desc limit 1;`
  says `qualified`;
- `select jobname from cron.job;` lists the jobs above whose migrations this database has.
