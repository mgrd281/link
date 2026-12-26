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
│    /<lang>/<username>: the page in that language; /<username> by Accept-Language (0124)     │
│  • Public creator pages: static/ISR HTML, zero-runtime renderer, tiny islands (ADR 0008)    │
│  • Dashboard + marketing: App Router, Server Components, Server Actions, next-intl          │
│  • AI builder (ADR 0065): /api/ai/runs (Node, SSE) → safe fetcher → Claude API (one call)   │
│  • Payments (ADR 0066): /checkout/* (Stripe elements), /api/stripe/webhook, /widerruf,      │
│    /kuendigen; e-mail through one EmailSender (Scaleway TEM; capture file in tests)         │
│  • /api/maintenance/storage-purge: deletes queued Storage files (ADR 0067)                  │
│  • /api/maintenance/refresh-pages: Vercel Cron, daily 12:01 and 23:05 UTC; drops cached     │
│    pages whose shows (own or synced) just ended or whose release day turned                 │
│    at midnight in Berlin, examples and /directions (ADR 0097, 0099, 0104)                   │
│  • /api/maintenance/event-feeds: Vercel Cron, daily 04:17 UTC; reads connected artists'     │
│    upcoming shows from Ticketmaster's Discovery API, server only, off without a key (0104)  │
│  • /api/music-links: the smart music link, edit time only; finds a pasted release on the    │
│    other stores (Deezer, iTunes keyless; Spotify, YouTube, TIDAL with keys) (0123)          │
│  • Custom domains (0125), only with the Vercel token: proxy.ts serves a creator's page on   │
│    its own host (domain_page, cached 60 s); /api/domains(/check) add and check through      │
│    Vercel's REST API, server only; /api/maintenance/custom-domains: daily at 04:41 UTC      │
│  • /api/collect: views, taps and loading times without cookies → Supabase (ADR 0081, 0141)  │
│  • /api/mcp: MCP server for AI assistants (read + suggest only) with our own OAuth 2.1      │
│    server (/api/mcp/oauth/*, /.well-known/*); off without LINKYO_MCP=on (ADR 0126)          │
└──────────────┬───────────────────────────────────────────────────────────┬─────────────────┘
               │ supabase-js (RLS)                                          │ supabase-swift
┌──────────────▼────────────────────────────────────────────────────────────▼────────────────┐
│ Supabase · eu-central-1 (Frankfurt)                                                          │
│  Postgres + RLS · Auth (6-digit e-mail code) · Storage (media, briefing, deliverables)       │
│  AI limits and run log (ai_settings, ai_runs, ai_usage) · orders, entitlements, contracts    │
│  pg_cron (19 jobs, listed in docs/SUPABASE_SETUP.md)                                         │
│  Later: Edge Functions (image variants, feeds) · Realtime (live preview) · Vault (OAuth)      │
└──────────────┬──────────────────────────────────────────────────────────────────────────────┘
               │
   Anthropic Claude API (AI builder and translation suggestions, USA: text only, no photos, contacts redacted; server only)
   Stripe (Payment Element on /checkout/* only, webhook) · Scaleway TEM (email, Paris)
   Mux (video, HLS) · App Store Server API · APNs
   Platform APIs: YouTube Data API, Twitch EventSub, RSS, Apple MusicKit, oEmbed (keyless)
   Ticketmaster Discovery API (tour dates, server only, Linkyo's own key; ADR 0104)
   Music stores (smart music link, server only, edit time; ADR 0123): Deezer API and iTunes Search (keyless),
   Spotify Web API (client credentials, else keyless oEmbed), YouTube Data API, TIDAL Open API (off until keys)
   Vercel REST API (project domains, server only, Linkyo's token; ADR 0125) · public DNS (domain checks)
   AI assistants (Claude, ChatGPT, any MCP client) call /api/mcp with a bearer token (ADR 0126)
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
| **Public creator page** | **As built (v7, [ADR 0067](DECISIONS/0067-going-live.md)):** `linkyo.app/<username>`; with real accounts on, `proxy.ts` rewrites the one-segment path to `app/u/[username]` (skipping next-intl, so no cookie and no locale prefix; reserved names and locales never match), a second root layout whose `<html lang dir>` is the page's own language. The page is ISR with `revalidate = 60`; `public_page()` and the route both filter blocks (hidden, scheduled); the route also drops sign-up blocks (`newsletter`) unless the fan list takes sign-ups (`LINKYO_FANS=on` with e-mail that goes out, and the page's legal notice complete), and then draws a first-party form that posts to `/api/fans/subscribe` without JavaScript, a privacy section `#fan-privacy` above the imprint, no cookie and nothing stored ([ADR 0122](DECISIONS/0122-fan-list.md)); past shows leave the page in the renderer, not in SQL: a show has ended 36 h after its date's UTC midnight (its day over everywhere on Earth), an events block with nothing upcoming is not drawn, and a section title over nothing else goes with it unless it carries its own action (`blocksShownNow` in `@linkyo/blocks/events`, one `now` per render; [ADR 0097](DECISIONS/0097-past-events.md)); a daily refresh at 12:01 UTC (`/api/maintenance/refresh-pages`) drops the cached copy of every page whose show just ended (`pages_due_refresh()` reads the blocks visitors see, the published copy while manual publishing is on, [ADR 0098](DECISIONS/0098-manual-publishing.md)); an events block that names a connected artist (`feed`) gets that artist's upcoming shows merged in on the server, in date order among its own, with a text attribution: `public_event_feeds(handle, stale_days)` beside an unchanged `public_page()`, a feed missing or failing leaves the own dates, and a synced show whose provider names its venue's zone leaves at local midnight after its date there (`feedShowEnded` in `@linkyo/blocks/event-feeds`, never later than the 36 h; the refresh's `feeds_turn_between` drops such pages' cached copies) ([ADR 0104](DECISIONS/0104-event-feeds.md)); day-relative words (a release's countdown, ended shows) are drawn on the server from the render's `now`, with no island and no timer (a release counts whole Berlin days to its date, `@linkyo/blocks/release`); the daily refresh drops cached pages after midnight in Berlin (23:05 UTC, for a release's day turn, [ADR 0099](DECISIONS/0099-release-countdown.md)) and at 12:01 UTC; on computers a server-drawn QR code of the page stands beside it where there is room, else at its end (`DesktopQrBox` after the renderer, no script; its `/u` codes carry `?src=qr`, switched off with `profile.visibility.desktopQr`; [ADR 0101](DECISIONS/0101-desktop-qr.md)); canonical `pageUrl()`, or the creator's own domain while it is active and they have Pro (`public_domain()`, [ADR 0125](DECISIONS/0125-custom-domains.md)); AI content marked with `ai-generated` meta and `data-ai-generated`. A page in several languages ([ADR 0124](DECISIONS/0124-page-languages.md)): each language at `/<lang>/<username>` (the proxy rewrites to `/u/<username>~<lang>`, the same for everyone), the plain address in the visitor's first language from Accept-Language among the page's (`/u/<username>~~<a>-<b>`, `Vary: Accept-Language`; each key its own ISR entry, at most 13 per page, all dropped on change), else the main language; texts from `profile.translations` replace the originals (`shownPage` in `@linkyo/blocks/translations`), untranslated ones stay in the main language; the chrome, `<html lang dir>`, the canonical, hreflang (`x-default`: the plain address) and the link card follow the language shown; a server-drawn language switcher in the footer; no cookie, no script. Pictures from Storage go through `/_next/image`. **Host-based routing (as built, [ADR 0125](DECISIONS/0125-custom-domains.md)):** only while the feature is switched on (`VERCEL_API_TOKEN` and `VERCEL_PROJECT_ID`, or `LINKYO_SUBDOMAINS=on` for subdomains; off, `proxy.ts` treats every host as before), with real accounts, `proxy.ts` classifies the host: Linkyo's own (site URL and its www/apex sibling, creator domain, Vercel's deployment hosts and every `*.vercel.app`, `LINKYO_APP_HOSTS`, localhost) as before; `<name>.linkyo.app` with `LINKYO_SUBDOMAINS=on`; any other valid hostname is looked up with `domain_page(host)` (PostgREST, publishable key, 60 s cache with negatives, 503 on a failed lookup, everything as before while the function is missing). On a creator's host only `/`, `/<project>` and `/media-kit` answer (rewritten to `/u/<name>…`), and the same under a page language (`/en…`, ADR 0124: `/` picks by Accept-Language as on linkyo.app, canonical and hreflang on the domain), the page's Linkyo-style paths 308 to `/` (`/en/<name>…` to `/en…`), everything else the proxy sees is a bare 404 (`/api/*` is outside the matcher and behaves as on linkyo.app); without Pro the host 307s to the Linkyo address. **Planned:** on-demand revalidation on publish. Phase 1 moves the renderer to a **zero-runtime pipeline** (HTML + CSS + ~3 KB vanilla islands for click-to-load embeds, newsletter, beacon) to meet the 70 KB JS budget — measured Phase 0 App Router baseline is 205 KB ([ADR 0008](DECISIONS/0008-public-page-rendering.md)). |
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
| `site_versions` (as built) | `profile_id`, `snapshot jsonb` (`{page, theme, legal}`), `created_at`, `saved_at` | History: the trigger `sites_history` keeps the page as it was before a change, at most once per ten minutes of editing, the newest 30 per account; owners read through RLS, visitors nothing. Settings › Versionen lists them and restores one into the working copy through the normal save, after `keep_my_page_version()` kept the page as it is now ([ADR 0120](DECISIONS/0120-version-history.md)). Undo within a session is the editor's own history. |
| `posts` | `profile_id`, `slug`, `content jsonb` (TipTap), `seo jsonb`, `published_at` | URL `username.linkyo.app/<slug>`. |
| `media_assets` | `profile_id`, `storage_key`, `kind`, `width`, `height`, `focal`, `thumbhash`, `variants jsonb`, `mux_asset_id`, `alt` | Variants generated **once at upload** (cost: [COSTS.md §5](COSTS.md#5-cost-levers)). |
| `connections` | `profile_id`, `provider`, `vault_secret_id`, `label`, `host`, `state`, `last_ok_at`, `scopes`, `refreshed_at` | **As built (plan B7, [ADR 0110](DECISIONS/0110-appointments.md) §13):** only `ics` rows, at most 3 per account: a creator's busy calendar, read by its secret iCal address. The address is in Supabase Vault; the row holds the label, the host and how the last read went. No client reads the table: owners see label, host and state through `my_booking_calendars()`. Later (B9): Google and Microsoft accounts, their tokens in Vault, least-privilege scopes. Per-account only (I-8): tour dates are not a connection, see `event_feeds` below. |
| `booking_busy` | `profile_id`, `connection_id`, `span tstzrange`, `all_day`, `synced_at` | When a connected calendar is busy: start and end only, never a title. Written by the read job and gone with its calendar; no client reads the table (owners through `my_booking_busy()`). Everything else of bookings is in ADR 0110 §3. |
| `feed_items` | `connection_id`, `external_id`, `kind`, `payload jsonb`, `published_at` | Filled by queue workers (YouTube RSS, Twitch EventSub, RSS). Not for tour dates ([ADR 0104](DECISIONS/0104-event-feeds.md)). |
| `products`, `subscribers`, `form_messages` | … | Subscribers: double opt-in, export + delete per creator. Inbox for forms/bookings. |
| `page_views`, `block_clicks` | `profile_id`, `day`, `visitor_hash`, `referrer_host`, `country`, `device` | **Cookie-free**: hash = SHA-256(daily salt ‖ IP ‖ UA ‖ profile), salt rotated and discarded daily (no persistent ID). Raw rows 30 days (partitioned), then daily rollups. Insert only via the beacon function. |
| `legal_docs` | … | Generated Impressum/Datenschutz from the legal wizard. |
| Media kit (no table) | `profile.mediaKit` in the page document | [ADR 0095](DECISIONS/0095-media-kit.md), replacing the `media_kits` table once planned here: settings and the creator's own figures beside the profile, everything else read from the page. `public_page()` strips it unless it is on, the page is not paused and the team has not hidden it. |
| Page languages (no table) | `profile.translations` in the page document | [ADR 0124](DECISIONS/0124-page-languages.md): per language (de, en, ar) the profile's and each block's translated texts, keyed by the fingerprint of the original, and `ai` once an AI suggestion was taken. Content like the rest of the page (published, versioned, exported, deleted with it). `public_page()` hands out a block's texts only with the block (`shown_translations`). |
| `entitlements` | **As built (v7):** `profile_id`, `product` (`'pro'`), `source` (`stripe` \| `team`; App Store later), `status` (`active`, `past_due`, `canceled`, `refunded`), `starts_at`, `current_period_end`, `cancel_at_period_end`, `cancel_at` (a scheduled end later than the period end), `stripe_customer_id`, `stripe_subscription_id` (unique), `confirmation_sent_at` | Owner selects own rows; team with `billing.view`. Written only by service functions from the Stripe webhook (`upsert_pro_subscription`, one row per subscription from its current state; `refunded` is final), mirrored into `subscriptions`. `has_pro()` = an active Stripe entitlement in its period, a "Pro für immer" reward, or team-set Pro without a Stripe entitlement. `public_page()` asks it at every read before it hides a page's "Mit Linkyo gemacht" ([ADR 0121](DECISIONS/0121-hide-credit.md)). |
| `reports`, `audit_log`, `reserved_usernames` | … | DSA notice-and-action, admin audit trail, brand/offensive username blocklist. |
| `team_members`, `team_settings`, `team_mail_proofs` | `user_id`, `role`, `mfa_factor_id`, `mfa_since`; `mfa_required`; `session_id`, `proven_at` | The team, its second step and the switch that makes it a must ([ADR 0128](DECISIONS/0128-before-the-bookings-flag.md)). The switch is off and only the SQL editor turns it; no client reads the last two tables. |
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
| `event_feeds` ([ADR 0104](DECISIONS/0104-event-feeds.md)) | `profile_id`, `provider` (`ticketmaster`), `external_id`, `name`, `url`, `items` (the upcoming shows, at most 100; a show may carry `providerStatus` `offsale` or `rescheduled`, the provider's word at the last read), `items_hash`, `status` (`ok`, `error`, `gone`), `fail_count`, `last_error`, `synced_at`, `attempted_at`, `next_sync_at`, `claim`/`claimed_until`, `connected_at`; one row per account and artist, a cache of public tour data with no credential (not a `connections` row, I-8). The page names it only as `feed` on an events block; visitors read it through `public_event_feeds()`. `event_feed_calls` and `event_feed_account_calls` count the quota per UTC day (30 days) | owner selects its own rows (a column list); team `customers.view`; no client writes: only the service functions (connect, claim, claim one, store, failed, quota take, sweep) |
| `event_feed_seen` ([ADR 0104](DECISIONS/0104-event-feeds.md), "new shows") | `feed_id` (→ `event_feeds`, cascade), `show_id`, `show_date`, `first_seen_at`, `at_connect`; one row per feed and show id: when Linkyo first read the show and whether it is never new (the connect's shows, and those a read cut at the provider's 100 brings in at its end). A show first read after the connect in the last 7 days is new (the dashboard's "Neu"; a later mailing reads the same rows). The daily sweep deletes rows dated before yesterday (UTC), as it trims the shows | owner selects the rows of its own feeds (a column list); team `customers.view`; no client writes: only `event_feed_connect`, `event_feed_store` and `event_feeds_sweep` |
| `fan_subscribers` ([ADR 0122](DECISIONS/0122-fan-list.md)) | `profile_id`, `email` (lower case; null once unsubscribed), `status` (`pending`, `confirmed`, `unsubscribed`), `source_block`, `locale`, `consent_version`, `consent_hash` (sha256 of the sentence as shown), `consented_at`, `confirmed_at`, `unsubscribed_at`, `confirm_hash` / `unsubscribe_hash` (sha256 of the links' tokens, never the tokens), `confirm_until`, `mailed_at`; one row per account and address while it has one. The creator is the controller, Linkyo the processor (the AGB's annex). Cap 10,000 per account, 100 new rows per page and hour; `fans_sweep` (pg_cron `linkyo-fans-sweep`) deletes unconfirmed rows after 7 days and unsubscribed ones after 30 | owner selects its confirmed rows (a column grant, never a hash) and deletes its rows; team `customers.view` only counts (`admin_fan_counts`); no client writes: only `fan_subscribe`, `fan_confirm`, `fan_unsubscribe` (service role) |
| `custom_domains` ([ADR 0125](DECISIONS/0125-custom-domains.md)) | `profile_id` (unique: one per account), `hostname` (`domain_hostname_ok()`: lowercase, punycode, no IP, port, path, Linkyo or platform host, reserved ending), `status` (`pending`, `verified`, `active`, `failing`), `token` (32 hex, made by the database), `vercel_records`, `verified_at`, `active_at`, `last_checked_at`, `last_error`; a verified hostname belongs to one account (partial unique index), pending claims block nobody. Visitors' hosts resolve through `domain_page(host)` (anon: `username`, `serve` or `forward` without Pro), pages name their domain through `public_domain(handle)` | owner selects its row; team `customers.view`; no client writes: `add_custom_domain` (Pro, active), `remove_custom_domain`, and `custom_domain_checked` for the service role |
| `mcp_clients`, `mcp_requests` ([ADR 0126](DECISIONS/0126-mcp-server.md)) | AI assistants that registered themselves (`client_id` `lkc_…`, self-given `client_name`, 1–5 exact `redirect_uris`; public clients, no secret) and authorizations waiting for the consent screen (PKCE challenge, resource, scopes, `state`; bound to the account, Supabase session and a nonce hash; an hour, [ADR 0144](DECISIONS/0144-assistants-with-pro.md)) | none (our server only, through functions) |
| `mcp_grants` ([ADR 0126](DECISIONS/0126-mcp-server.md)) | one connection per account and assistant: `client_name` and `redirect_host` as the creator allowed them, `scopes` (`page:read`, `page:suggest`), `created_at`, `last_used_at`, `revoked_at` | owner selects its own; ends one with `revoke_my_mcp_grant()` |
| `mcp_codes`, `mcp_tokens` ([ADR 0126](DECISIONS/0126-mcp-server.md)) | SHA-256 hashes only: codes (single use, ten minutes) and access (1 h) and refresh tokens (30 d, rotated; a reuse revokes the connection), each bound to the resource `<origin>/api/mcp` | none |
| `mcp_suggestions` ([ADR 0126](DECISIONS/0126-mcp-server.md)) | the one waiting suggestion per connection: `ops` (at most 50 changes, `features/mcp/ops.ts`), `revision`, `client_name`; the page never changes until the creator applies it in the dashboard (one undo step, then the normal save; manual publishing still waits for Publish) | owner selects its own; closes one with `close_my_mcp_suggestion()` |
| `mcp_limits` ([ADR 0126](DECISIONS/0126-mcp-server.md)) | counters per connection (30 tool calls a minute, 60 saved changes an hour) and for registrations (500 a day); the daily `linkyo-purge-mcp` clears them after two days | none |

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
- **AI translation suggestion ([ADR 0124](DECISIONS/0124-page-languages.md)):** `/app/languages` → `POST /api/ai/translate` (Node) → `ai_reserve_run` (`route` `dashboard`) → the empty texts of one language, contacts redacted, as `F1…Fn` → one streamed Claude call with structured output (`translations-v1`) → contacts put back, over-long or broken suggestions dropped → `ai_settle_run` (counted only with a usable suggestion; no draft stored) → suggestions under their fields → the owner takes them (one undoable step; never over a typed text). Off with the AI builder.
- **Selling (v7, [ADR 0066](DECISIONS/0066-selling-in-germany.md)):** `/service` → `/checkout/service|pro` (Stripe Payment Element; § 312j summary above "Zahlungspflichtig bestellen"; consent route fixes early start and the due date) → `/api/stripe/webhook` (idempotent by `processed_at`) → order + confirmation e-mail → briefing → team queue → proposal → customer review. `/widerruf` and `/kuendigen` record every declaration; refunds and contract ends are team actions.
- **Long lists ([ADR 0096](DECISIONS/0096-bigger-galleries-and-date-lists.md)):** a gallery holds `MAX_GALLERY_IMAGES` (50) photos and an events block `MAX_EVENT_DATES` (100) dates, the same on every plan, from `packages/blocks/src/rules.ts`; the schema, the editors, the Add sheet, the ticket paste, the concept pages and the help article read them (`limits-guard.test.ts` keeps literals out), and `site_size` stays the only page limit in SQL. Caps only go up: lowering one needs a trimming migration and a new ADR, because a saved block above the cap would drop out of public pages. Many picked pictures are prepared three at a time (`prepareAll`), each applied to the latest draft while Save waits; the creator page shows 10 of 13 or more dates and keeps the rest in a native `<details>`.
- **Music smart links ([ADR 0123](DECISIONS/0123-music-smart-link.md), building [ADR 0009](DECISIONS/0009-music-smart-links.md)):** our own resolver instead of Odesli, which is owned by Linktree. The music sheet's panel (lazy) sends one pasted release link to `POST /api/music-links` (signed in, rate-limited); the server reads it from its own store, takes its ISRC or UPC and asks every other store at once (`features/music-links/server/`: one `StoreProvider` per store, zod-parsed; Deezer and iTunes Search keyless, Spotify/YouTube/TIDAL only with their server keys, Anghami never searched), each within 6 s; exact title-and-artist matches are marked "Bitte prüfen". Answers are kept in the instance's memory (≤ 24 h), nothing per creator. The creator ticks what to add; the links, empty details and an optional cover (re-served by our optimizer) become one undoable change of the draft. The demo answers from a sample resolver in the browser.
- **Media:** direct upload to Storage (signed URL) → variants (AVIF/WebP, 3 widths, focal-point crop, thumbhash) → CDN. Video: Mux direct upload, HLS, poster frame, captions prompt.
- **Feeds (later phase):** `pg_cron` enqueues due connections into Supabase Queues; workers batch ~50 per invocation; **YouTube via the Data API** (an API key; the channel RSS is not used), Twitch via EventSub webhooks. In v7 phase 1 the AI builder only links a YouTube channel.
- **Team area (`/admin`):** the Linkyo team prepares pages for top creators in the same editor creators use, with roles → permissions (owner, admin, editor, viewer), invites stored only as SHA-256, a verified badge, Draft → Ready → publish, and an activity log ([ADR 0016](DECISIONS/0016-team-area.md)). Prepared pages live in the code (`features/previews`, added with `scripts/prepare-page.mjs --add`) or, since [ADR 0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md), in the database, for the whole team and online with one press; without its migration, and in the demo, drafts stay in the browser. **Second step (H2.1, [ADR 0128](DECISIONS/0128-before-the-bookings-flag.md)):** a code from an authenticator app, checked in SQL (`has_permission()`, `require_step_up()`), off until the owner switches it on ([TEAM_MFA.md](TEAM_MFA.md)). The owner's Übersicht shows whether the background jobs run (`admin_system_state()`).
- **AI assistants over MCP ([ADR 0126](DECISIONS/0126-mcp-server.md)):** an assistant reads `/.well-known/oauth-protected-resource/api/mcp` and `/.well-known/oauth-authorization-server`, registers (`/api/mcp/oauth/register`), sends the creator to `/api/mcp/oauth/authorize` (PKCE S256, `resource`) → the consent screen `/app/connect/[id]` in the signed-in dashboard → back at the assistant's exact redirect with a code → `/api/mcp/oauth/token` → `POST /api/mcp` with the bearer token: `get_page` (contacts, photos and the legal notice left out), `list_block_types`, `get_stats_summary`, and `propose_*` tools that add changes to one waiting suggestion (`propose_page`: a whole page at once), checked with the editor's own rules. Connecting and every call need Pro, asked in the database; someone without an account goes through the sign-up on the way and reviews before the welcome flow ([ADR 0144](DECISIONS/0144-assistants-with-pro.md)). The creator reviews it at `/app/suggestions/[id]` and applies the ticked changes as one undo step; nothing an assistant does is live before that. Settings › KI-Assistenten lists and ends connections.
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
- A creator's own domain answers only the creator page, its projects, documents and media kit (never the dashboard, the sign-in or the marketing site; the API, outside the proxy, answers as on linkyo.app and needs a bearer token); the Vercel token lives on the server only, and without it `proxy.ts` reads no host at all ([ADR 0125](DECISIONS/0125-custom-domains.md)).
- AI assistants (MCP, [ADR 0126](DECISIONS/0126-mcp-server.md)) get opaque bearer tokens for two scopes from our own OAuth 2.1 server, never a Supabase session; the endpoint ignores cookies and checks the browser `Origin`; the consent screen is never framed and needs a same-origin POST with a nonce bound to the session; tokens and codes are stored as hashes only.

## 9. Quality gates (CI)

| Gate | Tooling | Phase 0 status |
|---|---|---|
| Lint + token guard | ESLint (typed, jsx-a11y strict, better-tailwindcss), Stylelint, token guard (Swift) | ✅ 0 errors |
| Types | TypeScript 6 strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | ✅ |
| Unit | Vitest — tokens + contrast incl. vivid mode and templates (31), lint rules (62), blocks + detect (29), web incl. Poster sections, samples, account store, blank blocks, validation, sample analytics (30) | ✅ 152 passing |
| E2E + a11y | Playwright + axe (WCAG 2.2 AA) on 18 routes (incl. sign-up/log-in/reset, all 5 Poster templates) × 3 locales × light/dark × desktop/mobile; dashboard screens + sheets (en/ar × light/dark × desktop/mobile); account + dashboard journeys on desktop and phone; editor flows on all 4 directions | ✅ 273 passing, 0 violations |
| Performance | Lighthouse CI on creator pages | ⚠ 78–99, noisy on this machine (target ≥ 95 hard, 100 goal) — fixed by ADR 0008; see Phase 0 report |
| iOS | SwiftLint, Swift Testing, `xcodebuild` on macOS (Xcode Cloud in Phase 2) | ⚠ parse-checked on Linux; full build runs in `ios.yml` |
