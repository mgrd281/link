# Linkyo — Architecture

> Status: Phase 0 (foundations) plus v7 phase 1 (AI builder, selling flows and going live, all in test mode).
> Sections marked **(Phase n)**, "planned" or "later" describe the plan, not shipped code.
> Decisions with trade-offs live in [`DECISIONS/`](DECISIONS/).

## 1. System overview

```
             Visitors (public pages)                     Creators (dashboard · iOS app)
                      │                                              │
      username.linkyo.app · custom domains             linkyo.app/app  ·  Linkyo for iOS
                      │                                              │
┌─────────────────────▼──────────────────────────────────────────────▼──────────────────────┐
│ Vercel (Next.js 16, functions in fra1)                                                      │
│  • proxy.ts: locale routing; /<username> → app/u/[username] (own root layout, ISR 60 s)     │
│  • Public creator pages: static/ISR HTML, zero-runtime renderer, tiny islands (ADR 0008)    │
│  • Dashboard + marketing: App Router, Server Components, Server Actions, next-intl          │
│  • AI builder (ADR 0065): /api/ai/runs (Node, SSE) → safe fetcher → Claude API (one call)   │
│  • Payments (ADR 0066): /checkout/* (Stripe elements), /api/stripe/webhook, /widerruf,      │
│    /kuendigen; e-mail through one EmailSender (Scaleway TEM; capture file in tests)         │
│  • /api/maintenance/storage-purge: deletes queued Storage files (ADR 0067)                  │
│  • /api/maintenance/refresh-pages: Vercel Cron, daily 12:01 and 23:05 UTC; drops cached     │
│    pages whose shows just ended or whose release day turned at midnight in Berlin,          │
│    examples and /directions (ADR 0097, ADR 0099)                                            │
│  • /api/maintenance/event-feeds: Vercel Cron, daily 04:17 UTC; reads connected artists'     │
│    upcoming shows from Ticketmaster's Discovery API, server only, off without a key (0104)  │
│  • /api/collect: views, taps and loading times without cookies → Supabase (ADR 0081, 0141)  │
└──────────────┬───────────────────────────────────────────────────────────┬─────────────────┘
               │ supabase-js (RLS)                                          │ supabase-swift
┌──────────────▼────────────────────────────────────────────────────────────▼────────────────┐
│ Supabase · eu-central-1 (Frankfurt)                                                          │
│  Postgres + RLS · Auth (6-digit e-mail code) · Storage (media, briefing, deliverables)       │
│  AI limits and run log (ai_settings, ai_runs, ai_usage) · orders, entitlements, contracts    │
│  pg_cron (17 jobs, listed in docs/SUPABASE_SETUP.md)                                         │
│  Later: Edge Functions (image variants, feeds) · Realtime (live preview) · Vault (OAuth)      │
└──────────────┬──────────────────────────────────────────────────────────────────────────────┘
               │
   Anthropic Claude API (AI builder, USA: text only, no photos, contacts redacted; server only)
   Stripe (Payment Element on /checkout/* only, webhook) · Scaleway TEM (email, Paris)
   Mux (video, HLS) · App Store Server API · APNs
   Platform APIs: YouTube Data API, Twitch EventSub, RSS, Apple MusicKit, oEmbed (keyless)
   Ticketmaster Discovery API (tour dates, server only, Linkyo's own key; ADR 0104)
```

Phase 1 of v7 runs all of this in **test mode**: the AI and Stripe calls go only to local mocks, no
e-mail leaves the machine, and the live demo deployment has no Supabase keys, so none of the boxes
above the database is switched on there ([ADR 0065](DECISIONS/0065-ai-page-builder.md),
[ADR 0066](DECISIONS/0066-selling-in-germany.md), [ADR 0067](DECISIONS/0067-going-live.md)).

Data stays in the EU wherever a provider offers it (Supabase, Vercel functions, Sentry, PostHog, Scaleway).
US processors (Vercel CDN edge, Mux, Stripe, Apple) are covered by DPAs + SCCs/DPF and listed in the privacy policy
([ADR 0010](DECISIONS/0010-hosting-and-data-residency.md)).

## 2. Monorepo (final structure)

```
link/                                   pnpm workspaces + Turborepo, TypeScript strict, conventional commits
├─ apps/
│  ├─ web/                              Next.js 16 (App Router) — dashboard, marketing, public creator pages
│  │  ├─ src/app/[locale]/              routes: / (marketing home), /signup, /login, /app/* (dashboard), /design, /directions/*
│  │  ├─ src/features/
│  │  │  ├─ design-system/              the living /design page (tokens, components, states, theme engine)
│  │  │  ├─ creator/                    creator-page primitives shared by all renderers (theme vars, link buttons)
│  │  │  ├─ account/                    AccountStore contract + demo (browser) implementation, auth pages (ADR 0014)
│  │  │  ├─ app/                        the creator dashboard: shell, welcome, home, editor + sheets, design, analytics, settings
│  │  │  └─ directions/                 Phase 0: Poster (from the founder's references, ADR 0011) + 3 earlier directions + shared editor core
│  │  ├─ src/messages/{de,en,ar}.json   next-intl messages (de default, ar RTL); the browser reads the forms ADR 0137 names
│  │  ├─ src/assets/samples/            sample media (credits in CREDITS.md)
│  │  └─ e2e/                           Playwright: axe (WCAG 2.2 AA), editor flows, privacy, review captures
│  └─ ios/                              SwiftUI app — XcodeGen spec, app + Share Extension + Widgets
│     ├─ project.yml                    generates Linkyo.xcodeproj (not committed)
│     ├─ Linkyo/ · LinkyoShareExtension/ · LinkyoWidgets/
│     └─ Packages/LinkyoDesignSystem/   SPM package: generated tokens + colors + LinkyoSymbol, components, Design Gallery
├─ packages/
│  ├─ tokens/                           tokens.json (single source of truth) → CSS, Tailwind v4, TS, Swift, xcassets
│  │  ├─ src/creator/                   creator theme engine: OKLCH palette + WCAG guard, presets, image seed extraction
│  │  └─ brand/                         logo generator (geometry → SVG/TS/Swift), brand SVGs, app icons
│  ├─ ui/                               React component library (Radix + Tailwind), tokens only
│  ├─ blocks/                           block schemas (Zod) + smart link detection — shared by editor, renderer, API
│  ├─ api-client/                       typed client (OpenAPI-generated in Phase 1) for TS + Swift
│  └─ config/                           ESLint (incl. no-raw-design-values), Stylelint, tsconfig, Prettier, token guard
├─ supabase/                            migrations (+ RLS + pgTAP), Edge Functions, seed (Phase 1)
├─ docs/                                BRAND_IDENTITY, ARCHITECTURE, REFERENCE_ANALYSIS, COSTS, SETUP_ACCOUNTS,
│                                       DECISIONS/ (ADRs), reviews/phase-0/ (screenshots, Lighthouse, report)
└─ .github/workflows/                   ci.yml (lint · typecheck · test · build · e2e+axe · Lighthouse), ios.yml (macOS),
                                        browsers.yml (the enforced policy in WebKit and Firefox, started by hand)
```

## 3. Rendering

| Surface | Strategy |
|---|---|
| **Public creator page** | **As built (v7, [ADR 0067](DECISIONS/0067-going-live.md)):** `linkyo.app/<username>`; with real accounts on, `proxy.ts` rewrites the one-segment path to `app/u/[username]` (skipping next-intl, so no cookie and no locale prefix; reserved names and locales never match), a second root layout whose `<html lang dir>` is the page's own language. The page is ISR with `revalidate = 60`; `public_page()` and the route both filter blocks (hidden, scheduled, newsletter); past shows leave the page in the renderer, not in SQL: a show has ended 36 h after its date's UTC midnight (its day over everywhere on Earth), an events block with nothing upcoming is not drawn, and a section title over nothing else goes with it unless it carries its own action (`blocksShownNow` in `@linkyo/blocks/events`, one `now` per render; [ADR 0097](DECISIONS/0097-past-events.md)); a daily refresh at 12:01 UTC (`/api/maintenance/refresh-pages`) drops the cached copy of every page whose show just ended (`pages_due_refresh()` reads the blocks visitors see, the published copy while manual publishing is on, [ADR 0098](DECISIONS/0098-manual-publishing.md)); an events block that names a connected artist (`feed`) gets that artist's upcoming shows merged in on the server, in date order among its own, with a text attribution: `public_event_feeds(handle, stale_days)` beside an unchanged `public_page()`, a feed missing or failing leaves the own dates ([ADR 0104](DECISIONS/0104-event-feeds.md)); day-relative words (a release's countdown, ended shows) are drawn on the server from the render's `now`, with no island and no timer (a release counts whole Berlin days to its date, `@linkyo/blocks/release`); the daily refresh drops cached pages after midnight in Berlin (23:05 UTC, for a release's day turn, [ADR 0099](DECISIONS/0099-release-countdown.md)) and at 12:01 UTC; on computers a server-drawn QR code of the page stands beside it where there is room, else at its end (`DesktopQrBox` after the renderer, no script; its `/u` codes carry `?src=qr`, switched off with `profile.visibility.desktopQr`; [ADR 0101](DECISIONS/0101-desktop-qr.md)); canonical `pageUrl()`; AI content marked with `ai-generated` meta and `data-ai-generated`. Pictures from Storage go through `/_next/image`. **Planned:** on-demand revalidation on publish; host-based routing (`username.linkyo.app`, custom domains via the Vercel Domains API). Phase 1 moves the renderer to a **zero-runtime pipeline** (HTML + CSS + ~3 KB vanilla islands for click-to-load embeds, newsletter, beacon) to meet the 70 KB JS budget — measured Phase 0 App Router baseline is 205 KB ([ADR 0008](DECISIONS/0008-public-page-rendering.md)). |
| **Project pages** | A `project` block with more to read than its card (`hasDetail` in `packages/blocks/src/project.ts`) gets a page of its own. Public: `linkyo.app/<username>/<slug>` → `app/u/[username]/[project]` (same root layout, ISR 60 s, canonical `projectUrl()`); a renamed project's old slugs (`was`) redirect; hidden or scheduled-out projects are a 404. Examples: `/<locale>/p/<slug>/<project>` (static, `noindex`, labelled "Beispiel"). Both have a link preview per project (`opengraph-image.tsx` beside the route). Pictures are links to their large file on our own origin (`data-viewer`, `data-total`); a press loads the viewer island on demand, which adds one history entry so Back closes it. Portfolio templates use the wide canvas (`layout.work`, 1120 px; `layout.wall`, 1680 px, for Leuchttisch's pictures) through container queries (`@work:`, `@wall:`), so the live preview shows the same layout as the page. |
| **Published copy** ([ADR 0098](DECISIONS/0098-manual-publishing.md)) | With "Manuell veröffentlichen" on, visitors see `site_releases` (the page as last published) through `public_page()`'s `shown_page(working, release)`: the release's content with the working copy's live settings (`profile.visibility`, `profile.mediaKit`), server keys (`username`, `verified`) and live status (`isLive`, `viewers`); a block switched off in the working copy is hidden at once (hide wins one way). Without a release the answer is byte-identical to before. `POST /api/account/publish` (start, publish, stop) drops the cache of the page, its media kit and the project pages of both copies; so does a save that changes what visitors get (`features/account/visitor-news.ts`). The dashboard's "View my page" is the private preview ("Mit Änderungen \| Live", `?show=live`). Server code reads a release only through `readRelease` (`features/publishing/server.ts`). The demo keeps the release beside the site in `localStorage`. |
| **Live preview** | The *same* renderer components rendered inside the dashboard at 390 px. Container queries (`@container`) make layout respond to the preview width, not the viewport; React state makes updates synchronous (< 50 ms, no network). iOS uses a WKWebView of the real renderer for the preview sheet (Phase 2). |
| **Dashboard / marketing** | Next.js App Router, Server Components by default; client islands for the editor. |
| **SEO** | Server-rendered HTML, per-page/article OG images (`next/og`), JSON-LD (Person / MusicGroup / Organization), sitemap per creator. Phase 0 pages are `noindex` on purpose. |

## 4. Data model (refined from master prompt §9)

All tables: `id uuid pk`, `created_at`, `updated_at`; **RLS enabled in the same migration** with a pgTAP test.

| Table | Key columns | Notes / RLS |
|---|---|---|
| `profiles` | `owner_id → auth.users`, `username citext unique`, `display_name`, `bio`, `locale`, `theme jsonb` (`CreatorThemeConfig`), `hero_media_id`, `plan`, `custom_domain`, `verified` | Owner read/write. Public reads only through `public_page(username)` (security-definer, returns visible + scheduled-active blocks). `username` checked against `reserved_usernames`. |
| `blocks` | `profile_id`, `type`, `rank text` (fractional index → reorder = 1 row update), `visible`, `schedule tstzrange`, `highlight`, `config jsonb`, `style jsonb` | `config` validated by JSON Schema generated from `@linkyo/blocks` Zod (`pg_jsonschema` CHECK). **Sections are `header` blocks** (simpler editor + renderer than a separate `sections` table). |
| `versions` | `profile_id`, `snapshot jsonb`, `reason` | Undo/history: trigger keeps the last 30 per profile. |
| `posts` | `profile_id`, `slug`, `content jsonb` (TipTap), `seo jsonb`, `published_at` | URL `username.linkyo.app/<slug>`. |
| `media_assets` | `profile_id`, `storage_key`, `kind`, `width`, `height`, `focal`, `thumbhash`, `variants jsonb`, `mux_asset_id`, `alt` | Variants generated **once at upload** (cost: [COSTS.md §5](COSTS.md#5-cost-levers)). |
| `connections` | `profile_id`, `provider`, `vault_secret_id`, `label`, `host`, `state`, `last_ok_at`, `scopes`, `refreshed_at` | **As built (plan B7, [ADR 0110](DECISIONS/0110-appointments.md) §13):** only `ics` rows, at most 3 per account: a creator's busy calendar, read by its secret iCal address. The address is in Supabase Vault; the row holds the label, the host and how the last read went. No client reads the table: owners see label, host and state through `my_booking_calendars()`. Later (B9): Google and Microsoft accounts, their tokens in Vault, least-privilege scopes. Per-account only (I-8): tour dates are not a connection, see `event_feeds` below. |
| `booking_busy` | `profile_id`, `connection_id`, `span tstzrange`, `all_day`, `synced_at` | When a connected calendar is busy: start and end only, never a title. Written by the read job and gone with its calendar; no client reads the table (owners through `my_booking_busy()`). Everything else of bookings is in ADR 0110 §3. |
| `booking_agreements`, `booking_withdrawals` ([ADR 0143](DECISIONS/0143-withdrawal-for-appointments.md)) | `reference`, `profile_id`, words, `price_cents`, `trader jsonb`, `terms jsonb`, `early_text`, `contract_at`, `withdraw_until`; `received_at`, `name`, `contract`, `email`, `sure`, `outcome`, `done_at` | What a paid appointment agreed, and every declaration of withdrawal: proof for 13 months, apart from the booking. No client reads the tables (creators through `my_booking_agreements()` and `my_booking_withdrawals()`); the server writes through `booking_create()` and `booking_withdraw()`. |
| `feed_items` | `connection_id`, `external_id`, `kind`, `payload jsonb`, `published_at` | Filled by queue workers (YouTube RSS, Twitch EventSub, RSS). Not for tour dates ([ADR 0104](DECISIONS/0104-event-feeds.md)). |
| `products`, `subscribers`, `form_messages` | … | Subscribers: double opt-in, export + delete per creator. Inbox for forms/bookings. |
| `page_views`, `block_clicks` | `profile_id`, `day`, `visitor_hash`, `referrer_host`, `country`, `device` | **Cookie-free**: hash = SHA-256(daily salt ‖ IP ‖ UA ‖ profile), salt rotated and discarded daily (no persistent ID). Raw rows 30 days (partitioned), then daily rollups. Insert only via the beacon function. |
| `legal_docs` | … | Generated Impressum/Datenschutz from the legal wizard. |
| Media kit (no table) | `profile.mediaKit` in the page document | [ADR 0095](DECISIONS/0095-media-kit.md), replacing the `media_kits` table once planned here: settings and the creator's own figures beside the profile, everything else read from the page. `public_page()` strips it unless it is on, the page is not paused and the team has not hidden it. |
| `entitlements` | **As built (v7):** `profile_id`, `product` (`'pro'`), `source` (`stripe` \| `team`; App Store later), `status` (`active`, `past_due`, `canceled`, `refunded`), `starts_at`, `current_period_end`, `cancel_at_period_end`, `cancel_at` (a scheduled end later than the period end), `stripe_customer_id`, `stripe_subscription_id` (unique), `confirmation_sent_at` | Owner selects own rows; team with `billing.view`. Written only by service functions from the Stripe webhook (`upsert_pro_subscription`, one row per subscription from its current state; `refunded` is final), mirrored into `subscriptions`. `has_pro()` = an active Stripe entitlement in its period, a "Pro für immer" reward, or team-set Pro without a Stripe entitlement. |
| `reports`, `audit_log`, `reserved_usernames` | … | DSA notice-and-action, admin audit trail, brand/offensive username blocklist. |
| `team_members`, `team_settings`, `team_mail_proofs` | `user_id`, `role`, `mfa_factor_id`, `mfa_since`; `mfa_required`, `bookings_stopped`; `session_id`, `proven_at` | The team, its second step and the switch that makes it a must ([ADR 0128](DECISIONS/0128-before-the-bookings-flag.md)). The switch is off and only the SQL editor turns it, as it does the one that stops new bookings (ADR 0143); no client reads the last two tables. |
| `client_errors` | `day`, `signature`, `kind`, `route`, `name`, `message`, `stack`, `release`, `browsers`, `devices`, `hits` | Failures of `/app` and `/admin`, one row per kind and Berlin day, 30 days, no person in it (ADR 0128). Written by the server alone (`POST /api/client-error`, behind `NEXT_PUBLIC_ERROR_REPORTS`), read by owners. |
| `web_vitals` ([ADR 0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md)) | `day`, `route` (a kind of page, never a page), `device`, `metric`, `value` (rounded), `samples` | How fast pages opened, counted: no row stands for a visit; 5,000 rows a day at the most, 90 days. The server alone writes, through `web_vitals_record()`; the team reads through `admin_web_vitals()` (`analytics.view`). Nothing comes in while `LINKYO_WEB_VITALS` is unset. |
| `prepared_pages`, `prepared_invites` (ADR 0141) | `slug`, `username`, `name`, `theme`, `pages`, `status`, `verified`, `version`, `published`; the page and the SHA-256 of an e-mail address | The pages the team prepares: the working copy, and a copy of what is online. Nobody reads or writes the tables directly: the team through `admin_prepared_*`, the server through `prepared_page()` and `prepared_claim()`. |

**Added in v7 phase 1** ([ADR 0065](DECISIONS/0065-ai-page-builder.md), [ADR 0066](DECISIONS/0066-selling-in-germany.md),
[ADR 0067](DECISIONS/0067-going-live.md)). Pages still live as one JSON document in `sites.page` (no `blocks` table yet);
blocks carry `origin` and the profile `aiFields`. Every table below has RLS on, and customers and the team cannot
insert, update or delete any of them directly: all writes go through `security definer` functions (service-only for the
webhook, the forms and the AI pipeline; owner and team functions check the caller inside).

| Table | Key columns | Read access (RLS) |
|---|---|---|
| `orders` | `number` (`LNK-YYYY-NNNNNN`), `profile_id`, `customer_email`, `package` (`start` \| `premium`), `status` (paid → awaiting_briefing/queued → in_progress → delivered → revision_requested → completed; refunded, withdrawn), `amount_cents`, `vat_mode`, `early_start` + `early_start_text`, `start_after`, `promised_due_at`, `briefing`, `due_at`, `assignee`, `revisions_allowed`/`_used`, `withdrawal_pending`, `refund_kind`, Stripe ids | owner; team `customers.view` |
| `order_events` | `order_id`, `at`, `actor`, `kind`, `details` | team `customers.view` |
| `site_proposals` | `order_id`, `round`, `status` (draft, delivered, applied, superseded), `page`, `theme`, `message`, `request`, `extras` (Premium kit), `story_paths` | owner once delivered; team `customers.view`. Never written to `sites`: only the customer's Apply changes the page |
| `checkout_intents` | `session_id`, `profile_id`, `product`, early-start consent and the promised dates | none (functions only) |
| `stripe_events` | `id`, `type`, `received_at`, `processed_at` | none (webhook idempotency) |
| `withdrawals`, `cancellations` | the declaration as typed, `received_at`, `matched`, `suspect`, `decision`, `handled_*` | team `billing.view` |
| `form_limits`, `service_settings` | per-IP-hash form counts (1 day); daily capacity | none |
| `rate_limits` ([ADR 0139](DECISIONS/0139-limits-for-the-whole-site.md)) | `name`, `key` (an HMAC of a client address, an e-mail address or an account, another one every day), `count`, `ends_at`; a day at most, purged every 5 minutes | none (the server counts through `rate_limit_take()` alone) |
| `invoices` (existing) | adds `subscription`, `payment_intent` (no longer top-level on a Stripe invoice since basil) | unchanged |
| `ai_settings` | the kill switch and every limit (budget, drafts, IP, concurrency, failures) | none |
| `ai_runs` | `profile_id` (the team member for a team run), `order_id`, `route`, `status`, `counted`, tokens and cost, `progress`, `result` (7 days) | owner selects a column list without `ip_hash`, actor, money or tokens |
| `ai_budget_days`, `ai_usage` | daily spend and runs; monthly counted drafts per account (kept after the run log is deleted) | none |
| `storage_purge` | `bucket`, `prefix`, `due_at`, `attempts`, `last_error` | none (service client only; drained through the Storage API) |
| `site_releases` ([ADR 0098](DECISIONS/0098-manual-publishing.md)) | `profile_id` (primary key, references `sites`), `page`, `theme`, `published_at`; one row per account, only while manual publishing is on; 1 MB cap | owner selects its own row; no client writes: only `start_manual_publishing()`, `publish_my_page(expected)` (refused when `sites.updated_at` moved on) and `stop_manual_publishing(expected)` write it. Visitors read it only through `public_page()` (`shown_page`) |
| `event_feeds` ([ADR 0104](DECISIONS/0104-event-feeds.md)) | `profile_id`, `provider` (`ticketmaster`), `external_id`, `name`, `url`, `items` (the upcoming shows, at most 100), `items_hash`, `status` (`ok`, `error`, `gone`), `fail_count`, `last_error`, `synced_at`, `attempted_at`, `next_sync_at`, `claim`/`claimed_until`, `connected_at`; one row per account and artist, a cache of public tour data with no credential (not a `connections` row, I-8). The page names it only as `feed` on an events block; visitors read it through `public_event_feeds()`. `event_feed_calls` and `event_feed_account_calls` count the quota per UTC day (30 days) | owner selects its own rows (a column list); team `customers.view`; no client writes: only the service functions (connect, claim, claim one, store, failed, quota take, sweep) |

The team console reads through functions that check the member's right and give one page of people or finished figures
([ADR 0140](DECISIONS/0140-console-asks-for-what-it-shows.md)): `admin_customers_page`, `admin_customer`,
`admin_customer_lookup`, `admin_overview`, `admin_analytics`, `admin_sign_ins_page` and `admin_activity_page`. Prices
stay in the web.

Storage buckets: `media` (public), `briefing` and `deliverables` (private), with owner-folder policies on
`storage.objects` and team read (`pages.edit`) where the service needs it. The pictures of a page the team prepares lie below
`media/prepared/<link>/`: whoever may edit pages adds there, the server alone removes.

## 5. Key flows

- **Universal Add (≤ 1 paste):** `detectLink()` (pure, < 1 ms, `@linkyo/blocks`) creates the right block optimistically → `/api/link-metadata` asks the platform's keyless oEmbed (fixed hosts only, never the pasted address; logic in `lib/link-metadata.ts`) → patches the block. Bulk paste = one block per URL.
- **Reading a website (AI builder and importer, v7):** a **Node route, not an Edge Function**. `features/ai/server/safe-fetch.ts`: https on port 443 only, every resolved address public unicast (IPv6 by allow-list), **connect-time pinning** (the socket's `lookup` answers only the validated address, so DNS rebinding cannot swap it), each redirect re-validated (≤ 3), robots.txt honoured per host (agent `LinkyoImport`), body streamed and cut at 1 MB, 3 s connect / 8 s total, no pictures downloaded. `/api/import-links` uses the same fetcher; Linktree is paste-only.
- **AI page builder (v7, [ADR 0065](DECISIONS/0065-ai-page-builder.md)):** `/app/build` → `POST /api/ai/runs` (SSE) → `ai_reserve_run` (once) → read sources → enrich media links → one streamed Claude call with structured output (PagePlan v1) → blocks streamed to the phone as their JSON closes → checks and at most one repair call → `ai_settle_run` → review → the owner's Apply (one undoable step). The team runs the same pipeline for a Start order and saves a proposal.
- **Selling (v7, [ADR 0066](DECISIONS/0066-selling-in-germany.md)):** `/service` → `/checkout/service|pro` (Stripe Payment Element; § 312j summary above "Zahlungspflichtig bestellen"; consent route fixes early start and the due date) → `/api/stripe/webhook` (idempotent by `processed_at`) → order + confirmation e-mail → briefing → team queue → proposal → customer review. `/widerruf` and `/kuendigen` record every declaration; refunds and contract ends are team actions.
- **Long lists ([ADR 0096](DECISIONS/0096-bigger-galleries-and-date-lists.md)):** a gallery holds `MAX_GALLERY_IMAGES` (50) photos and an events block `MAX_EVENT_DATES` (100) dates, the same on every plan, from `packages/blocks/src/rules.ts`; the schema, the editors, the Add sheet, the ticket paste, the concept pages and the help article read them (`limits-guard.test.ts` keeps literals out), and `site_size` stays the only page limit in SQL. Caps only go up: lowering one needs a trimming migration and a new ADR, because a saved block above the cap would drop out of public pages. Many picked pictures are prepared three at a time (`prepareAll`), each applied to the latest draft while Save waits; the creator page shows 10 of 13 or more dates and keeps the rest in a native `<details>`.
- **Music smart links:** own resolver (Apple MusicKit search by ISRC/UPC + Deezer public API + Spotify oEmbed/embeds) instead of Odesli, which is owned by Linktree ([ADR 0009](DECISIONS/0009-music-smart-links.md)).
- **Media:** direct upload to Storage (signed URL) → variants (AVIF/WebP, 3 widths, focal-point crop, thumbhash) → CDN. Video: Mux direct upload, HLS, poster frame, captions prompt.
- **Feeds (later phase):** `pg_cron` enqueues due connections into Supabase Queues; workers batch ~50 per invocation; **YouTube via the Data API** (an API key; the channel RSS is not used), Twitch via EventSub webhooks. In v7 phase 1 the AI builder only links a YouTube channel.
- **Team area (`/admin`):** the Linkyo team prepares pages for top creators in the same editor creators use, with roles → permissions (owner, admin, editor, viewer), invites stored only as SHA-256, a verified badge, Draft → Ready → publish, and an activity log ([ADR 0016](DECISIONS/0016-team-area.md)). Prepared pages live in the code (`features/previews`, added with `scripts/prepare-page.mjs --add`) or, since [ADR 0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md), in the database, for the whole team and online with one press; without its migration, and in the demo, drafts stay in the browser. **Second step (H2.1, [ADR 0128](DECISIONS/0128-before-the-bookings-flag.md)):** a code from an authenticator app, checked in SQL (`has_permission()`, `require_step_up()`), off until the owner switches it on ([TEAM_MFA.md](TEAM_MFA.md)). The owner's Übersicht shows whether the background jobs run (`admin_system_state()`).
- **Realtime:** dashboard ↔ iOS edits sync through Supabase Realtime (postgres changes on `blocks`), last-writer-wins per field with `updated_at` guards; iOS queues offline edits (SwiftData) and replays them.

## 6. Design system pipeline

`packages/tokens/tokens.json` (DTCG) → Style Dictionary 5 → `dist/css/tokens.css`, `dist/tailwind/theme.css` (Tailwind's
default theme is reset: only tokens produce utilities), `src/generated/tokens.ts` and `creator-tokens.ts` (the creator
designs, apart since [ADR 0137](DECISIONS/0137-what-a-page-loads-first.md)), and for iOS `DesignTokens.swift` +
`Colors.xcassets` (light/dark/Increase Contrast) + `LinkyoSymbol.swift` (committed; CI fails on drift).
The **token guard** fails the build on raw hex/px/fonts/motion values outside the tokens package: ESLint rule
`linkyo/no-raw-design-values`, Stylelint config, SwiftLint custom rules (mirrored on Linux CI), and a lint-coverage check
([ADR 0002](DECISIONS/0002-design-tokens-pipeline.md), [ADR 0003](DECISIONS/0003-token-guard.md)).
Creator pages use the **theme engine** (`packages/tokens/src/creator`): seed → OKLCH palette with a WCAG AA guarantee
([ADR 0005](DECISIONS/0005-creator-theme-engine.md)).

## 7. iOS

SwiftUI (iOS 17+, Swift 6 strict concurrency), Observation, SwiftData offline cache + edit queue, `supabase-swift`,
PhotosUI, AVKit, WidgetKit, App Intents, Share Extension (App Group `group.app.linkyo`), StoreKit 2, APNs, Sign in with Apple.
Zero third-party UI libraries. The design system is a local SPM package generated from the same tokens; the project is
generated by XcodeGen ([ADR 0004](DECISIONS/0004-ios-project.md)). Debug builds include the **Design Gallery**.

## 8. Security & privacy

- RLS on every table + pgTAP tests in CI; service-role key only in Edge Functions/server.
- One static Content-Security-Policy (`lib/csp.ts`; inline scripts allowed, no nonce, because the pages are cached),
  reported everywhere and enforced area by area: the booking routes today, then sign-in, the team area and the website
  ([ADR 0138](DECISIONS/0138-enforced-policy.md), `lib/csp-areas.ts`). A document keeps the policy it was loaded with
  while people go on inside the site, so a page that needs another one loads itself anew (`OwnDocument`). Creator pages
  have **no third-party requests and no cookies** by default (E2E-tested); embeds are click-to-load. Pages with players
  show a privacy notice in the creator's own colors ("No tracking, no cookies"), never at load: it comes once the
  visitor scrolls near a click-to-load video, with two equal choices, "Always ask" or "Allow YouTube" ([ADR
  0094](DECISIONS/0094-creator-page-conversion.md)). The choice is stored locally (strictly necessary, TTDSG § 25 (2))
  and can be changed from the footer ("Privacy settings").
- SSRF-safe metadata fetching; rate limits in each server's memory, and once for the whole site in Postgres where a
  request sends an e-mail or tries a code ([ADR 0139](DECISIONS/0139-limits-for-the-whole-site.md)); Turnstile-free bot
  defense (a hidden field and limits) to avoid third parties on public pages.
- OWASP Top 10 mapping per phase in the review report; secrets never in client bundles (`NEXT_PUBLIC_*` only for public keys).
- Account deletion + data export on web and iOS; Impressum/AGB/Datenschutz; DSA "Report" on every page.

## 9. Quality gates (CI)

| Gate | Tooling | Phase 0 status |
|---|---|---|
| Lint + token guard | ESLint (typed, jsx-a11y strict, better-tailwindcss), Stylelint, token guard (Swift) | ✅ 0 errors |
| Types | TypeScript 6 strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | ✅ |
| Unit | Vitest — tokens + contrast incl. vivid mode and templates (31), lint rules (62), blocks + detect (29), web incl. Poster sections, samples, account store, blank blocks, validation, sample analytics (30) | ✅ 152 passing |
| E2E + a11y | Playwright + axe (WCAG 2.2 AA) on 18 routes (incl. sign-up/log-in/reset, all 5 Poster templates) × 3 locales × light/dark × desktop/mobile; dashboard screens + sheets (en/ar × light/dark × desktop/mobile); account + dashboard journeys on desktop and phone; editor flows on all 4 directions | ✅ 273 passing, 0 violations |
| Performance | Lighthouse CI on creator pages | ⚠ 78–99, noisy on this machine (target ≥ 95 hard, 100 goal) — fixed by ADR 0008; see Phase 0 report |
| iOS | SwiftLint, Swift Testing, `xcodebuild` on macOS (Xcode Cloud in Phase 2) | ⚠ parse-checked on Linux; full build runs in `ios.yml` |
