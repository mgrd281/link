# Turning on real accounts (Supabase, Frankfurt)

What has to happen once, in order. Steps that need payment or accounts are the founder's; the rest
can be done by Claude with an access token given through the secure form, never in a chat.

## Where we are (2026-12-03)

| Step | State |
|---|---|
| 1. Project | **Done.** The real project exists in **Central EU (Frankfurt)**, on Supabase's Free plan for now. |
| 3. Schema | **Partly.** The first eight migrations (below) were applied with the Management API on 2026-11-22; `review_fixes` and `team_fixes` followed, then `reserved_portfolio`, `admin_money` and `page_stats` ([ADR 0081](DECISIONS/0081-cookie-free-analytics.md), update of 2026-11-25). `reports`, `media_kit`, `past_events`, `manual_publishing`, `release_countdown`, `event_feeds`, `feed_show_zones`, `event_feed_seen`, `version_history`, `hide_credit` and `fan_list` are local only: they wait for the founder's go-ahead, in the go-live order below. |
| 4. Auth e-mails | **Blocked.** Sign-in needs our code e-mails, and those need **custom SMTP**: on the Free plan the e-mail templates cannot be edited while the default mailer is used, and the default mailer only reaches the project's team. Custom SMTP needs a sending **domain**, which the founder has not chosen yet. |
| 2. Keys into Vercel | **Not done, on purpose.** Connecting the project switches the live deployment from demo to real accounts; without working sign-in e-mails nobody could sign up. It waits for step 4. |
| 5–6. First owner, deploy | Wait for step 2. |

Until then the live deployment stays in demo mode (no Supabase keys), and v7 phase 1 is tested only
against the local stack (`pnpm db:start`): AI and Stripe go to local mocks, no e-mail leaves the
machine ([ADR 0067](DECISIONS/0067-going-live.md)).

## 1. The project (founder) — done

1. https://supabase.com/dashboard: sign up with the company email and turn on two-factor sign-in.
2. Create an organization. Free works for setting up; move to **Pro** ($25/month, includes the first
   project's compute) before real customers (backups, no pausing).
3. New project:
   - name `linkyo`;
   - region **Central EU (Frankfurt)**, which can't be changed later;
   - a strong database password, kept in a password manager.

## 2. Keys into Vercel (founder) — after step 4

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
| 5 | Vercel (Production): `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, then redeploy | the switch shows in Settings › Sichtbarkeit; `POST /api/account/publish` no longer answers 409 `unavailable` |
| 6 | `20261205100000_release_countdown.sql` ([ADR 0099](DECISIONS/0099-release-countdown.md)); it refuses to run before step 3 or on a server older than Postgres 16 (its guard uses `pg_input_is_valid`), and it follows step 4 in name order | Before it: `select current_setting('server_version_num')::int >= 160000;` (true). After it: `select to_regprocedure('public.release_turns_between(jsonb,timestamptz,timestamptz)') is not null;` and `select prosrc like '%release_turns_between(%' from pg_proc where oid = 'public.block_turns_between(jsonb,timestamptz,timestamptz)'::regprocedure;` |
| 7 | `20261207100000_event_feeds.sql` ([ADR 0104](DECISIONS/0104-event-feeds.md)); it refuses to run before step 4 | `select to_regclass('public.event_feeds') is not null;`, `select to_regprocedure('public.public_event_feeds(text,integer)') is not null;` and `select to_regprocedure('public.event_feeds_claim(integer,integer)') is not null;`; `select count(*) = 1 from cron.job where jobname = 'linkyo-event-feeds-sweep';` |
| 8 | Only once E7 is answered (the provider's terms, `SETUP_ACCOUNTS.md`) and step 7's checks are true: Vercel (Production, server only) `TICKETMASTER_API_KEY`, then redeploy. Never `TICKETMASTER_API_BASE` (tests only) and no `NEXT_PUBLIC_` variable | `GET /api/event-feeds` (signed in) answers `available: true`; the events sheet searches instead of saying "Bald"; `/datenschutz#ticketmaster` is there |
| 9 | `20261210100000_feed_show_zones.sql` ([ADR 0104](DECISIONS/0104-event-feeds.md), "a show's own time zone"); it refuses to run before step 7 and may come before step 8 (without it the refresh drops no page for a synced show; pages are still correct after their next render) | `select to_regprocedure('public.feed_show_end(text,text)') is not null;`, `select prosrc like '%feeds_turn_between(%' from pg_proc where oid = 'public.pages_due_refresh(timestamptz,timestamptz,text)'::regprocedure;` and `select public.feed_show_end('2026-12-05', 'Europe/Berlin') = '2026-12-05 23:00+00' and public.feed_show_end('2026-12-05', 'Pacific/Kiritimati') = '2026-12-05 10:00+00';`; then record the zone data (below the table) |
| 10 | `20261211100000_event_feed_seen.sql` ([ADR 0104](DECISIONS/0104-event-feeds.md), "new shows"); it refuses to run before step 7 or on a server older than Postgres 16 (`event_feed_store` guards its date casts with `pg_input_is_valid`), does not need step 9 and may come before step 8 (the app reads a missing table as "nothing new"; the dashboard then marks no show "Neu") | Before it: `select current_setting('server_version_num')::int >= 160000;` (true). After it: `select to_regclass('public.event_feed_seen') is not null;`, `select prosrc like '%event_feed_seen%' from pg_proc where oid = 'public.event_feed_connect(uuid,text,text,text,jsonb,text,integer,integer,integer,integer,text)'::regprocedure;` and the same for `'public.event_feed_store(uuid,uuid,jsonb,text,integer,integer)'::regprocedure` (there also `prosrc like '%upstream_total, 0) > 100%'`: a list cut at the provider's 100) and `'public.event_feeds_sweep()'::regprocedure`; while step 8 is not done, also `select not exists (select 1 from public.event_feed_seen where not at_connect);` (the backfill marks every show it wrote as seen at connect, and without the key nothing reads) |
| 11 | `20261212100000_version_history.sql` ([ADR 0120](DECISIONS/0120-version-history.md)); needs none of steps 1 to 10 (it changes only the core migration's history). Until it runs, the dashboard's Versionen screen cannot read its list (`saved_at` is missing: it shows its error with "Erneut versuchen" and restores nothing) and the data export lists no versions, so it goes before real accounts open | `select to_regprocedure('public.keep_my_page_version()') is not null;`, `select prosrc like '%saved_at%' from pg_proc where oid = 'public.sites_history()'::regprocedure;` and `select not has_table_privilege('anon', 'public.site_versions', 'select');` |
| 12 | `20261212100100_hide_credit.sql` ([ADR 0121](DECISIONS/0121-hide-credit.md)); it refuses to run before step 4. Until it runs every page shows the credit, whatever Pro creators switched (the switch is stored and does nothing yet) | `select prosrc like '%hideCredit%' and prosrc like '%shown_page(%' from pg_proc where oid = 'public.public_page(text)'::regprocedure;` |
| 13 | `20261212110000_fan_list.sql` ([ADR 0122](DECISIONS/0122-fan-list.md)); independent of steps 1 to 12 (it needs only the core and team migrations). Without it the app reads the fan list as not available, and with it nothing changes for visitors until step 12 | `select to_regclass('public.fan_subscribers') is not null;`, `select to_regprocedure('public.fan_subscribe(text,text,text,text,text,text,text,text,integer,integer,integer,integer)') is not null;`, `select to_regprocedure('public.fans_sweep()') is not null;`, `select count(*) = 1 from cron.job where jobname = 'linkyo-fans-sweep';` and `select exists (select 1 from public.reserved_usernames where username = 'fans');` |
| 14 | Only once e-mail goes out from production (`EMAIL_TRANSPORT=tem` with a verified sending domain on Scaleway TEM: the domain the status table's step 4 waits for), the lawyer has reviewed the AGB annex, the Datenschutz section and the creator page's notice (ADR 0122, open points) and step 13's checks are true: Vercel (Production, server only) `LINKYO_FANS=on`, then redeploy (the Datenschutz is built with it). Never a `NEXT_PUBLIC_` variable | `GET /api/fans/status` answers `available: true`; a creator page with a sign-up block and a complete legal notice shows the form and `#fan-privacy`; `/datenschutz#fan-list` and `/agb#avv` are there; `/preise` lists the fan list on Free without "geplant"; a test sign-up to an inbox you own arrives in the page's language, confirms, shows in `/app/fans` and unsubscribes through its link |
| 15 | The smart music link ([ADR 0123](DECISIONS/0123-music-smart-link.md)): no migration and nothing to set for Deezer and Apple, which run keyless with real accounts. Vercel (Production, server only): `MUSIC_LOOKUP=off` only to switch it off. Each keyed store only after the founder has read its terms with the lawyer (ADR 0123, "Open points"): `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`, `YOUTUBE_API_KEY`, `TIDAL_CLIENT_ID` and `TIDAL_CLIENT_SECRET`; then redeploy (the Datenschutz names the stores asked when it is built). Never the `*_API_BASE`/`*_ACCOUNTS_BASE`/`*_OEMBED_BASE`/`TIDAL_AUTH_BASE` variables (tests only) and no `NEXT_PUBLIC_` variable | Signed in, `GET /api/music-links` answers `ok: true` and lists each store `on` (Deezer, Apple Music, and each store whose key is set), `off` or `manual` (Anghami); `/datenschutz#musik-links` names exactly the stores that are `on` (Spotify also while only its oEmbed reads pasted links) |
| 16 | `20261212130000_custom_domains.sql` ([ADR 0125](DECISIONS/0125-custom-domains.md)); independent of steps 1 to 15 (it needs `moderation_decisions` from step 1, `has_pro` and `has_permission`). On its own it changes nothing for any host or account: the proxy looks at hosts only once step 17 sets the switch, and the pane says "kommt bald" until then | `select to_regclass('public.custom_domains') is not null;`, `select to_regprocedure('public.domain_page(text)') is not null;`, `select to_regprocedure('public.custom_domain_checked(uuid,uuid,boolean,boolean,text,jsonb)') is not null;`, `select not has_function_privilege('anon', 'public.custom_domain_checked(uuid,uuid,boolean,boolean,text,jsonb)', 'execute');` and `select not exists (select 1 from public.domain_page('nobody.example.test'));`; every own host still answers its pages |
| 17 | Only once step 16's checks are true and the founder says go. First: every alias of the production deployment (each host the site answers on besides `NEXT_PUBLIC_SITE_URL`'s and its www/apex sibling, the creator domain and Vercel's own `*.vercel.app` hosts) in `LINKYO_APP_HOSTS` (Vercel, Production, comma-separated), and Supabase Auth's Redirect URLs list names Linkyo's own hosts only (no pattern such as `https://**` that covers other hosts: the second fence behind `/api/auth/code`, which links sign-in e-mails asked for on a creator's domain to the site; ADR 0125, decision 5a). Then Vercel (Production, server only) `VERCEL_API_TOKEN` (a token scoped to the Linkyo team, for this project), `VERCEL_PROJECT_ID` and, for a team project, `VERCEL_TEAM_ID`, and redeploy: from then on any other host is a creator's domain or a 404. Never `VERCEL_API_BASE` or `LINKYO_FAKE_DNS` (tests only) and no `NEXT_PUBLIC_` variable | Every alias still answers its pages; an unconnected host pointed at the project answers a bare 404; `GET /api/domains` (signed in) answers `available: true`; Settings › Eigene Domain shows the form for a Pro account; the pricing lists the domain under Pro; `/datenschutz#eigene-domain` is there; one throw-away test domain goes from TXT to active and is removed again |
| 18 | `20261212140000_mcp.sql` ([ADR 0126](DECISIONS/0126-mcp-server.md)); needs none of steps 1 to 17. Harmless while `LINKYO_MCP` is unset (nothing reads the tables) | `select to_regclass('public.mcp_grants') is not null and to_regclass('public.mcp_suggestions') is not null;`, `select to_regprocedure('public.mcp_access(text,text)') is not null;`, `select count(*) = 1 from cron.job where jobname = 'linkyo-purge-mcp';` and `select not has_table_privilege('authenticated', 'public.mcp_tokens', 'select');` |
| 19 | Only after step 18, the lawyer's look at the Datenschutz passage "KI-Assistenten" (`REVIEW.check`) and a staging round trip with a real assistant (ADR 0126, "Open points"): Vercel (Production, server only) `LINKYO_MCP=on`, then redeploy (the help and the Datenschutz are built with it). `NEXT_PUBLIC_SITE_URL` must be the address assistants reach. Never `NEXT_PUBLIC_` for this switch | `GET /.well-known/oauth-authorization-server` answers 200 with `"issuer"` equal to the site address; `POST /api/mcp` without a token answers 401 with `WWW-Authenticate: Bearer resource_metadata=…`; Settings › KI-Assistenten shows the address; `/datenschutz#ki-assistenten` is there |
| 20 | `20261212150000_page_languages.sql` ([ADR 0124](DECISIONS/0124-page-languages.md)); it refuses to run before step 12. Until it runs, pages with a second language still work (the route prunes translations itself, `withShownTranslations`), but `public_page()` hands out a hidden block's translated texts to anyone who calls it directly, so it goes in with the deploy that offers languages. Before that deploy, run ADR 0089's read-only query with `'de', 'en', 'ar'` in place of its six words against `sites.page` and `site_releases.page`: `de`, `en` and `ar` become reserved project addresses (ADR 0124), so each project found must be renamed by its owner first (its next save would fail otherwise). No variable: the languages need no key; the AI suggestion follows the AI builder's `AI_ENABLED` and `ANTHROPIC_API_KEY` | `select to_regprocedure('public.shown_translations(jsonb)') is not null;`, `select prosrc like '%shown_translations(%' and prosrc like '%hideCredit%' from pg_proc where oid = 'public.public_page(text)'::regprocedure;` and `select not has_function_privilege('anon', 'public.shown_translations(jsonb)', 'execute');`; then a page with an English translation answers `/en/<name>` in English with hreflang, and `/<name>` with `Accept-Language: en` too, its `vary` naming `Accept-Language` (`curl -sI -H 'Accept-Language: en' https://linkyo.app/<name>`; if it does not, record it in ADR 0124: the pages stay correct, only caches outside Vercel are not told) |

**Step 9 also records the hosted zone data** (a note, not a check: no answer stops the order). Run
`select public.feed_show_end('2026-12-05', 'America/Winnipeg');` and write the answer, with the date and the server
version, into ADR 0104's "Parity, measured" next to the local measurement: the local image
(`supabase/postgres:17.11.0.006`) answers `2026-12-06 06:00:00+00` (Winnipeg at UTC−6 in winter), Node 22.23.5 (ICU
78.3, tz 2026e) `2026-12-06 05:00:00+00` (UTC−5 from 2026-11-01). Either answer is accepted: the refresh's 26-hour
windows hold a one-hour skew (ADR 0104, "What holds instead"). The answer says only which zone data the hosted
database has: where it differs from the server's Node, the refresh computes such a show's end an hour away from the
end a render computes, and a later run still covers it.

The flag never comes before step 4. If it does, nothing breaks: the dashboard hides the switch (the store's `PGRST200`
fallback), server readers treat the release as absent, the route answers `unavailable`, and only the website's claims
say "now" too early.

**Rolling manual publishing back.** Never by unsetting the flag alone: `public_page()` serves a published copy whenever
`public.site_releases` has a row for the account, flag or not. With the flag gone, those creators keep a frozen page
for visitors and lose every control to publish or switch off (the route answers 409 `unavailable`). The order, each
step with the founder's go-ahead:

| Step | What | Read-only check |
|---|---|---|
| R1 | Vercel (Production): remove `NEXT_PUBLIC_MANUAL_PUBLISHING`, then redeploy. No account can switch on from then on | the switch is gone from Settings › Sichtbarkeit; `POST /api/account/publish` answers 409 `unavailable` |
| R2 | At once after R1, through the Management API: `delete from public.site_releases;` Visitors see each working copy, changes that were still private included, within the one-minute cache window | `select count(*) = 0 from public.site_releases;` |

The migration itself stays (its functions serve the working copy without a release). Turning the feature on again later
is step 5 above; new accounts then start with it on again, and existing ones get Home's offer where they have not
used it on that device.

### Scheduled jobs (6, and 1 more each with migrations 19, 24 and 26)

The migrations schedule six jobs with pg_cron (enabled by the security migration); check them under
Database → Cron Jobs, or with `select jobname, schedule from cron.job;`:

| Job | When (UTC) | What |
|---|---|---|
| `linkyo-purge-sign-ins` | daily 03:17 | deletes sign-ins older than 30 days |
| `linkyo-purge-unconfirmed` | daily 03:27 | deletes sign-ups nobody confirmed within 7 days |
| `linkyo-settle-referrals` | hourly at :41 | the invite program (ADR 0064): settles invites the sign-in routes missed, and gives rewards an inviter reached while suspended |
| `linkyo-purge-form-limits` | daily 03:37 | deletes the withdrawal and cancellation form counters older than 1 day |
| `linkyo-service-maintenance` | daily 03:47 | completes delivered orders after 14 days, queues briefing photos for deletion and clears briefing text 30 days after an order ends, deletes withdrawal and cancellation records after 3 years |
| `linkyo-ai-cleanup` | every 5 minutes | fails AI runs stuck for 10 minutes and releases their budget, drops drafts after 7 days and the run log after 30 days, budget days after 90 |
| `linkyo-event-feeds-sweep` (migration 19) | daily 03:33 | tour dates (ADR 0104): deletes a connected artist no page has named for 7 days, drops past shows from the cached lists and (migration 21) from the record of when each show was first read, and the quota counters after 30 days; pure SQL, it calls no provider |
| `linkyo-fans-sweep` (migration 24) | daily 03:23 | the fan list (ADR 0122): deletes sign-ups nobody confirmed once their link expired, and unsubscribed rows after 30 days |
| `linkyo-purge-mcp` (migration 26) | daily 03:43 | AI assistants (ADR 0126): deletes answered or expired authorizations and codes a day after they expire, expired tokens, connections revoked 30 days ago, suggestions untouched for 30 days, assistants without a connection for 90 days and the counters after two days |

### Storage buckets

The media migration creates three buckets with their policies (no dashboard step):

| Bucket | Public | Limit | For |
|---|---|---|---|
| `media` | yes | 5 MB; JPEG, WebP, PNG | page pictures, `media/<uid>/<yyyy>/<uuid>.<ext>` |
| `briefing` | no | 10 MB; JPEG, WebP, PNG, HEIC | photos a customer sends with an order |
| `deliverables` | no | 10 MB; JPEG, WebP, PNG | Premium story pictures |

Pictures are shown through the app's image optimizer (`/_next/image`); `next.config.ts` allows the
project's `/storage/v1/object/public/media/**` path from `NEXT_PUBLIC_SUPABASE_URL`.

**Files are deleted only through the Storage API**, never with SQL. SQL puts what should go into
`public.storage_purge`; `POST /api/maintenance/storage-purge` drains it. The route answers 404
unless `MAINTENANCE_SECRET` is set (server only, a long random value) and the request carries
`Authorization: Bearer <MAINTENANCE_SECRET>`. Phase 1 has no scheduler for it: at go-live, add a
daily Vercel Cron that calls it with the secret. Deleting an account removes its three folders at
once and queues only what failed.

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
- **Keys** (Vercel, Production, server only; go-live step 15): none for Deezer and Apple. `SPOTIFY_CLIENT_ID` and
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
- `select jobname from cron.job;` lists the six jobs above.
