# Phase H3 rest: loading times, prepared pages on the server, the restore drill. Build contract

Written 2026-12-23 against the worktree `spec-h/tree` (HEAD `c22b5eb2`: the published site with D4, D5 and D6 as far as
they were built that day). Built after H1 and H2 rest; section 13 says what of it can start earlier and which files the
three phases share. Line numbers are of that tree; where a phase before this one moves a line, the quoted code counts.
Web paths without a prefix are below `apps/web/src/`.

Programme: `docs/PROGRAMME.md:1713-1733`. Three items: **H3.2** loading times (Web Vitals), **H3.4** prepared pages on
the server (phase 1 of ADR 0016), **H3.5** the restore drill. H3.1 (failure reports) and H3.3 (System card) are built
already (ADR 0128).

How to read it: section 2 is the design, section 3 the words, section 4 and the appendices hold the exact SQL, tests and
scripts. Copy those, do not write them again. All of them were **run** while this was written; after a review some lines
of the appendices D and E were changed and only checked for syntax. Section 12 names them: the first thing "ground" does
is to run E against D.

---

## 0. In short

| Item | What a builder makes | Live today without the owner? |
|---|---|---|
| H3.2 | One inline script of 1.3 KB, a branch in `/api/collect`, one table, one panel in "Analysen" | No. Off behind `LINKYO_WEB_VITALS` until the owner's privacy text is on the site |
| H3.4 | Two tables, eleven team functions, one Storage policy, a server loader for `/p/<slug>`, one route, a server-backed editor in the team area | It waits for its migration. Until then every screen and every page is what it is today |
| H3.5 | A script that dumps the local database, restores it into a fresh container and compares, and `docs/BACKUPS.md` | Yes, for the local proof. The drill on real backups needs the owner's paid Supabase plan |

New packages (npm): none. New environment variable: `LINKYO_WEB_VITALS`. New migrations: two, additive.

---

## 1. What is there today

### 1.1 Loading times

| Fact | Where |
|---|---|
| Nothing measures them. A search for "vitals" finds the programme and nothing in `src/` | `docs/PROGRAMME.md:1720` |
| `POST /api/collect` exists. `collect()` starts with `if (!analyticsEnabled() \|\| !supabaseEnabled) return nothing();`, then drops opt-outs (GPC, DNT), prefetches, other origins and bots, bodies over 1,024 bytes, and always answers 204 | `features/analytics/server/collect.ts:98-119` |
| `parseBeacon` answers `null` for every kind but `"v"` and `"c"`, so an old server ignores a new kind of report | `collect.ts:43-57` |
| The device class is `parseUserAgent(userAgent).type` (`mobile`, `tablet`, `desktop`) | `collect.ts:69`, `features/account/device` |
| Creator pages carry the counter as an inline script, `{found && analyticsEnabled() ? <script data-beacon … /> : null}` | `app/u/[username]/layout.tsx:48` |
| Every page under a language has one inline script in its head, four texts joined | `app/[locale]/layout.tsx`, `<script dangerouslySetInnerHTML={{ __html: themeInitScript + navPanelInitScript + installPromptInitScript + launchQueueInitScript }} />` |
| A paused creator page is marked `data-paused` | `features/creator/paused-page.tsx:21` |
| An address nobody has (`/de/mira`, `/de/app/nope`) is answered **inside** the language's layout, so with its inline script; the screen is `NotFoundScreen` everywhere under a language, `/de/p/<unknown>` included | `app/[locale]/[...rest]/page.tsx`, `app/[locale]/not-found.tsx`, `features/errors/error-screen.tsx:104` |
| A booking page of an example lies below its page, not at the front | `app/[locale]/p/[slug]/termin/page.tsx`, beside `app/[locale]/termin/page.tsx` |
| `/b/*` has its own root and no counter | `app/b/[key]` |
| The switch pattern: exactly `"on"`, read on the server | `lib/flags.ts`, `analyticsEnabled()` |
| Inline scripts are allowed (`script-src 'self' 'unsafe-inline'`), and so is a request to our own address | `lib/csp.ts:95` |
| The panel pattern of the console: a pure answer reader, `useLoad`, `LoadFailed`, `Panel` | `features/admin/client-errors-answer.ts`, `client-errors.tsx`, `orders/load.tsx:24,57` |

**The programme names `useReportWebVitals`. It is not used**, for three reasons found in the installed Next 16.4.6: the
hook brings 9,683 B (3,561 B gzip) of client code, while the page code of a creator page has 4 B left (32,096 of
32,100 B); its metrics carry an `id` and the navigation's URL; and it needs a client component in both layouts. An
inline script costs no page code at all and sends exactly the four fields below.

**Does the privacy policy cover it? No.** `statistik()` (`features/legal/texts.ts:93-134`) is a closed list of what a
visit to a creator page stores. It names neither loading times nor pages outside creator pages. The text is the owner's
and a lawyer's, so this phase writes only a draft for them (section 9) and the sending stays off.

### 1.2 Prepared pages

| Fact | Where |
|---|---|
| Published prepared pages are code: `PREVIEWS`, read by the synchronous `previewPage(slug, locale, now)` | `features/previews/registry.ts:297` |
| Six routes under `/p/[slug]` and the PDF route read it; `generateStaticParams` lists its entries | `app/[locale]/p/[slug]/**`, `features/documents/serve.ts:70` |
| Other slugs are rendered on request (`dynamicParams = true`) and end in `notFound()`; two of the picture routes say `dynamicParams = false` | `p/[slug]/page.tsx:48`, `p/[slug]/opengraph-image.tsx:24`, `p/[slug]/media-kit/opengraph-image.tsx:30` |
| Drafts live in one browser: `adminStore` over `localStorage`; with real accounts too | `features/admin/store.ts:80-116`; `session.tsx:95-102`: "Prepared pages are still kept in this browser and published by script" |
| Publishing is three steps: download a file, run `prepare-page.mjs --add`, commit and deploy | `creator-screen.tsx:379-446` |
| Who takes a page over is decided by the e-mail's SHA-256 against the code's list | `features/previews/claim.ts:36-53`; callers `app/api/auth/code/route.ts:63`, `app/api/username/route.ts:44`, `features/account/server/first-site.ts:28` |
| The address and the badge a visitor sees come from the **page's profile**; a draft keeps both beside its pages and writes them into every profile when it is saved and exported | `preview-chrome.tsx:83` (`page.profile.verified ? t("verifiedNote", …)`), `features/directions/poster/hero.tsx:149`; `creator-screen.tsx:248` (`profile: { ...doc.profile, username: current.username, verified: current.verified }`), `store.ts:127-130` |
| A picture goes into the signed-in account's folder of the public bucket `media` (`<account>/<yyyy>/<uuid>.<ext>`) unless `MediaOwnerProvider` names another folder; the proposal editor does. A browser may write only into its own folder, or a customer's with an open order, and may delete only in its own | `features/app/media-upload.ts:43`, `media-owner.tsx:12`, `features/admin/orders/proposal-editor-screen.tsx:375`; `20261123100100_media.sql:20-36`, `20261123100500_team_fixes.sql:445` |
| Roles: `pages.create`, `pages.edit` for editors; `pages.publish`, `invites.manage`, `creators.verify`, `pages.delete` for admins and owners | ADR 0016's table; `role_permissions` in `20261119100200_team.sql` |
| The team's log, `require_permission`, `require_step_up`, `audit` exist in SQL | `20261119100200_team.sql`, `20261224100000_team_mfa.sql` |
| The words already promise the button: `admin.creator.publish.phase1` "Mit der Datenbank (Phase 1) wird daraus ein Klick auf „Veröffentlichen“." | `messages/de.json`, drawn always (`creator-screen.tsx:443`) |
| The editor keeps the last change for 400 ms before it writes it, and writes it when it is closed or `flush()` is called; the download calls it first ("The last edit may still be waiting for autosave: save it, then export what is stored.") | `features/app/site-context.tsx` (`AUTOSAVE_DELAY`, `flush`), `creator-screen.tsx:388-391` |
| `GET /api/admin/prepared` does not list the examples, so the team area does not know their links | `app/api/admin/prepared/route.ts` (`.filter(([, preview]) => !preview.sample)`) |

Already done and not planned again: the permission table in SQL, the second step, the activity log's groups (`page.%`
and `invite.%` are in the group "pages", `features/admin/activity/groups.ts:14`, so new page actions need no change
there), the failed-read states of the list (D6).

A gap found on the way: an editor sees the e-mail field in "Neue Creator-Seite" although editors lack `invites.manage`
(`creators-screen.tsx:334-346`). The invites panel already hides its form from them. This phase hides the field too.

### 1.3 Backups

| Fact | Where |
|---|---|
| The hosted project is on the Free plan: no backups. Pro includes daily backups kept for 7 days | `docs/COSTS.md:57`, `docs/PROGRAMME.md:165` (O.4, the owner's) |
| Files in Storage are in no database backup | `docs/COSTS.md:60` |
| No script or page about restoring exists | |
| The hosted project has no complete list of its migrations: they were applied through the Management API, which records none | `docs/SUPABASE_SETUP.md:253-255`, `docs/PROGRAMME.md:176-178` |

---

## 2. Design

### 2.1 H3.2 Loading times

**What a visitor sees:** nothing. **What the team sees:** a section "Wie schnell Seiten laden" in Analysen.

#### The switch

`lib/flags.ts` gets, beside `analyticsEnabled()`:

```ts
/**
 * Loading times of real visits (H3.2): a server switch like `analyticsEnabled`. Only the exact value "on", and only with
 * real accounts, turns it on; production leaves it unset until the Datenschutz has the owner's passage on it. The pages
 * under a language are prerendered, so a change needs a new deployment. Off: no page carries the script and
 * /api/collect stores no loading time.
 */
export function webVitalsEnabled(): boolean {
  return process.env.LINKYO_WEB_VITALS === "on" && supabaseEnabled;
}
```

The demo has no real accounts, so it has neither the script nor the panel. `turbo.json` lists the variable beside
`LINKYO_ANALYTICS`; `.env.example` documents it. `vercel.json` does not name it. `build-production-shape.mjs` drops a value
from the shell (`DROPPED` gets `/^LINKYO_WEB_VITALS$/`). `playwright.config.ts` stays as it is: Playwright hands the shell's
environment to its server.

#### What a page sends

One request when the page is left, at most one per opened page:

`POST /api/collect` with `{"t":"w","p":"/preise","l":1800,"i":75,"c":4}`, no cookie (`credentials: "omit"`), referrer cut
to the origin, `keepalive`.

| Field | What | Rounded to |
|---|---|---|
| `p` | the kind of page: names and numbers are `*` | see the list below |
| `l` | LCP, when the biggest thing was visible, in ms | 100 ms, at most 10,000 |
| `i` | INP, how long an answer to a tap took, in ms | 25 ms, at most 1,000 |
| `c` | CLS, how much the page jumped, times 100 | whole numbers, at most 50 |

A field is missing when the browser cannot measure it or it did not happen. With none of the three nothing is sent. No
identifier, no time, no address, no language, no browser name, nothing written to the device.

It sends nothing at all: with Global Privacy Control or Do Not Track, for a page opened in the background, on
`/checkout/*`, on every booking page (`/termin`, `/p/<slug>/termin`), on a paused creator page, on an address nobody has
(its words could be anybody's name: `/de/mira`), and under `/b` (which has a root of its own). It measures the page
that was opened; steps inside the dashboard that load no new document are not measured, and what comes after the first
such step is not added to it.

The script is **appendix A** (2,502 B, 1,257 B gzip). It becomes the template text of
`features/vitals/script.ts`:

```ts
/** `own` 1: a creator page (its address has no language in front, and every word of it is a name). */
export const vitalsScript = (own: 0 | 1): string => `(function(own){…})(${own});`;
```

It holds no back-tick, no `${` and no backslash, so it goes into a template literal as it is. The policy H2 rest enforces
allows it without a hash (`script-src 'self' 'unsafe-inline'`, `connect-src 'self'`).

#### Where it is put

- `app/[locale]/layout.tsx`: `+ (webVitalsEnabled() ? vitalsScript(0) : "")` at the end of the joined texts. Off, the
  text and the page are byte for byte what they are today, the Chili page included. On, the Chili page gets what every
  `/p` page gets: the same script.
- `features/errors/error-screen.tsx`, `NotFoundScreen`: `<div className={actionsRow}>` becomes
  `<div data-missing className={actionsRow}>`. The script looks for the mark when it is about to send, as it does for
  `data-paused`. The attribute stands there whatever the switch says; it draws nothing.
- `app/u/[username]/layout.tsx`, after the counter:
  `{found && !found.paused && webVitalsEnabled() ? <script data-vitals dangerouslySetInnerHTML={{ __html: vitalsScript(1) }} /> : null}`.
- Nowhere else: not `/b`, not `global-error.tsx`, not `global-not-found.tsx`. A creator's address nobody has carries no
  script (`found` is empty there).

#### The list of page kinds

`features/vitals/routes.ts` exports `VITALS_ROUTES` (62 entries) and `vitalsRoute(sent: string): string | null`, which
turns an English or Arabic address word into the German folder word with `internalPath("en", sent)` (the words of
`i18n/pathnames.ts` name one page each, so no language is needed) and answers `null` for anything not in the list:

```
/  /admin  /admin/activity  /admin/analytics  /admin/bookings  /admin/bookings/*  /admin/creators  /admin/creators/*
/admin/customers  /admin/customers/*  /admin/orders  /admin/orders/*  /admin/preview/*  /admin/referrals
/admin/reports  /admin/security  /admin/subscriptions  /admin/team  /admin/templates  /agb  /app  /app/analytics
/app/bookings  /app/bookings/*  /app/build  /app/design  /app/editor  /app/invite  /app/media-kit  /app/orders/*
/app/preview  /app/preview/media-kit  /app/proposals/*  /app/settings  /app/settings/*  /app/welcome  /app/work
/changelog  /datenschutz  /funktionen  /hilfe  /i/*  /impressum  /kontakt  /kuendigen  /login  /melden  /p/*  /p/*/*
/p/*/media-kit  /portfolio  /preise  /service  /sicherheit  /signup  /templates  /ueber-uns  /widerruf
/widerrufsbelehrung  /u/*  /u/*/*  /u/*/media-kit
```

`features/vitals/routes.test.ts` compares the list with the folders of `app/[locale]` that have a `page.tsx`, as
`features/errors/client-error/shape.test.ts:13-31` does, and writes the three entries of `/u` down by hand. Left out by
name in that test: `checkout`, both `termin`, `design` and `directions` (showcases), `[...rest]`, and
`/admin/orders/[id]/proposal`, the only address of four parts.

#### The server

`features/vitals/report.ts` (pure): `parseVitals(text: string): VitalsReport | null`. Valid JSON object with
`t === "w"`, `p` a string that `vitalsRoute` knows, and `l`, `i`, `c` each absent or a whole number on its step and
inside its limits; at least one present; anything else is `null`. `VitalsReport` = `{ route, lcp?, inp?, cls? }`.
`LIMITS = { lcp: { step: 100, most: 10_000 }, inp: { step: 25, most: 1_000 }, cls: { step: 1, most: 50 } }` lives here;
`report.test.ts` compares it with the numbers in the script's text and in the migration's check.

`features/vitals/server/receive.ts`: `storeVitals(report, { address, userAgent }): Promise<void>`

1. `rateLimit({ name: "vitals", max: 30, windowMs: MINUTE })` by `addressKey(address)`. Over it: nothing is stored.
   Take the limiter in the form H2 rest leaves it (H2.7 adds a shared table for some limits); this one may stay in the
   server's memory.
2. `serviceSupabase().rpc("web_vitals_record", { report: { route, device: parseUserAgent(userAgent).type, …values } })`
   with `.abortSignal(AbortSignal.timeout(3000))`.
3. `missingInDatabase(error)`: silent. Any other error: `console.error("vitals: not stored", error.code)`, never the
   report.

`features/analytics/server/collect.ts`: only the start changes.

```ts
export async function collect(request: Request): Promise<Response> {
  const counting = analyticsEnabled();
  const measuring = webVitalsEnabled();
  if (!supabaseEnabled || (!counting && !measuring)) return nothing();
  // … the same filters, in the same order …
  const text = await request.text().catch(() => "");
  const vitals = measuring ? parseVitals(text) : null;
  if (vitals) {
    await storeVitals(vitals, { address: requestPlace(headers).ip, userAgent });
    return nothing();
  }
  const beacon = counting ? parseBeacon(text) : null;
```

`storeVitals` catches everything itself: the answer is always 204. Its order against `parseBeacon` does not matter, the
kinds are different.

Bots: `isBot` and the origin check are in front. A flood from one address stops at 30 a minute, a flood of made-up
values at the closed route list and at 20,000 different rows a day in SQL. No sampling is built (section 11).

#### The console

`app/[locale]/admin/(shell)/analytics/page.tsx` passes `vitals={webVitalsEnabled()}`; `AdminAnalyticsScreen` hands it
on, and `Screen` in `features/admin/analytics-screen.tsx` gets, after the customers' part and outside its gate:
`{vitals ? <LoadingTimes /> : null}`. It does not depend on the customers' figures, so a role without `customers.view`
sees it too.

`features/admin/loading-times.tsx` (new, `"use client"`), beside `loading-times-answer.ts` (pure,
`readLoadingTimes(raw): LoadingTimes | null`, field by field like `client-errors-answer.ts`):

- `readTimes()` calls `browserSupabase().rpc("admin_web_vitals", { days: 7 })`. `mfaRefusal(error) === "mfaRequired"`
  → `void backToGate()`, then throw; `missingFunction(error)` → `{ status: "missing" }`; other error or an answer that
  does not read → throw.
- `useLoad(readTimes, "loading-times")`.

```
<Panel title={t("title")} id="loading-times-title">
  <p className="text-small text-fg-secondary">{t("lead")}</p>
  loading:  two <Skeleton className="h-control-xl rounded-lg" /> in <div className="grid gap-2" aria-busy>
  failed:   <LoadFailed title={t("failed")} onRetry={reload} />
  missing:  <p className="text-small text-fg-secondary">{tKpi("notMeasured")}</p>
  empty:    <p className="text-small text-fg-secondary">{t("empty", { days: 7 })}</p>
  ready:
    <Segmented label={t("device.label")} value options={all, mobile, tablet, desktop} className={touchSegmented} />
    <ul aria-labelledby="loading-times-title" className="grid grid-cols-1">
      one <li className="grid grid-cols-1 gap-2 border-t border-line py-4 first:border-t-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start lg:gap-6"> per kind of page
        name  <p className="text-small font-semibold"> … <span className="block text-caption font-normal text-fg-secondary">{t("samples", { count })}</span>
        <dl className="grid grid-cols-3 gap-3"> lcp, inp, cls: <dt className="text-caption text-fg-secondary">, <dd className="grid justify-items-start gap-1 text-small font-medium tabular-nums"> value and rating
    <Button variant="ghost" aria-expanded> "Alle {count} Arten von Seiten zeigen" when there are more than 8
  <p className="text-caption text-fg-tertiary">{t("note")}</p>
```

- **Order**: most measurements first (the LCP's `samples`, else the largest of the three), then the address. Eight are
  shown, the button shows the rest in place and keeps the focus.
- **Name**: `t("page.<key>")` for `/`, `/u/*`, `/u/*/*`, `/u/*/media-kit`, `/p/*`, `/p/*/*`, `/p/*/media-kit`; every other
  route as its address: `<bdi dir="ltr">{route}</bdi>` with `wrap-anywhere`.
- **Values**: LCP `Intl.NumberFormat(locale, { style: "unit", unit: "second", maximumFractionDigits: 1 })`, INP the same
  with `millisecond`, CLS `value / 100` with two digits. Each inside `<bdi>`.
- **Rating**: a `Badge size="sm"` with a word, never a colour alone. `loading-times-answer.ts` holds the limits:
  LCP good to 2,500 ms, fair to 4,000; INP 200 and 500; CLS 0.1 and 0.25. Tones `success`, `warning`, `danger`.
- **Under 20 measurements** the value is "–" and in the badge's place stands `t("few")` as plain text. Never a 0 for
  "not measured".
- Phone: three values side by side at 320 px hold because each is one number and one word; the word may wrap. Laptop:
  name on the start side, values on the end side. Arabic mirrors through the logical grid. The panel is teal like the
  rest of the team area; dark mode comes from the semantic classes.

### 2.2 H3.4 Prepared pages: the server

#### Rules

1. **What is in the code wins and never asks the database.** `chilimassage`, `elijahbuchan`, `nizar`, Sevag's page and
   every example are read as today: same function, same bytes, no request.
2. **A database without the migration is today.** Every new call is behind `missingInDatabase()`.
3. The database keeps the working copy and the online version apart. An edit after publishing changes nothing online
   until it is published again.
4. An e-mail address never reaches the database. The browser or the server hashes it first (`emailHash`,
   `sha256`: trimmed, lower case, the same in both).
5. **The address and the badge are the page's, not the document's.** `username` and `verified` are columns with a right of
   their own; what stands in a language's profile is only a copy. Whoever shows, publishes, imports or exports a page
   writes the columns into every profile first, with one function (below). A page whose document says `verified: true`
   while the column says no has no badge.
6. **A prepared page's pictures belong to the page.** They lie in `media/prepared/<slug>/`, never in a member's folder.

#### `features/previews/identity.ts` (new, pure)

```ts
type Pages = Partial<Record<"de" | "en" | "ar", Page>>;
/** The pages with the prepared page's own address and badge in every language's profile. */
export function withIdentity(pages: Pages, own: { username: string; verified: boolean }): Pages
```

The map `exportPrepared` has today (`store.ts:126-128`), moved here; `exportPrepared` calls it and its file stays the same.

#### `features/previews/server/load.ts` (new, with `import "server-only"` like `features/admin/system/server.ts`)

```ts
/** A page under /p/<slug> in one language: the one in the code, else the one the team has put online; null when there is none. */
export const loadPreview: (slug: string, locale: string, now?: Date) => Promise<ReturnType<typeof previewPage>>
```

1. `Object.hasOwn(PREVIEWS, slug)` → `previewPage(slug, locale, now)` (also when that is `null`: a page of the code that
   does not have this language stays "not found").
2. `!supabaseEnabled`, or the slug does not match `^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$` → `null`.
3. `readOnline(slug)`, wrapped in React's `cache`: `serviceSupabase().rpc("prepared_page", { page_slug: slug })` with a
   4 s limit. `missingInDatabase(error)` → `null`. Any other error **throws**: with ISR a page that was seen before keeps
   its last copy, and a new one answers 500. A "not found" would be cached for five minutes and would be a lie.
4. The answer goes through `parsePage` (per language; one that does not read is dropped; none left or not this language →
   `null`), `parseTheme`, `withIdentity(pages, { username, verified })` with the values the answer has beside the pages, then
   `filterPublic(page, now)` and `withoutThirdParties` (all four of `features/creator/public-page.ts`), so hidden blocks and
   foreign pictures never reach a visitor. Result: `{ preview: { name, username, theme, pages, verified, invite: invited ? { emailSha256: [] } : undefined }, page }`.
   The hashes never leave the database; `preview-chrome.tsx` only asks whether `invite` is there.

#### The routes under `/p`

Every `previewPage(…)` in these files becomes `await loadPreview(…)`, nothing else: `page.tsx` (three places),
`opengraph-image.tsx`, `[project]/page.tsx` (`load()`), `[project]/opengraph-image.tsx`, `media-kit/page.tsx` (`load()`),
`media-kit/opengraph-image.tsx`; `features/documents/serve.ts` (`find` may answer a promise; the default is
`loadPreview`). The two picture routes with `dynamicParams = false` change to `true` and answer an unknown slug with
`notFound()` as the third already does. `media-kit/opengraph-image.tsx` must not gain an import with client components
(its own comment); `load.ts` has none.

Unchanged on purpose: `p/[slug]/termin/**`, `features/search/people-index.ts`, `features/examples/gallery-items.ts`,
`app/api/prepared/route.ts`, `proxy.ts`, `sitemap`, and `noindex` on every `/p` page.

#### Taking a page over: `features/previews/server/claim-anywhere.ts` (new)

```ts
type Wanted = Parameters<typeof findPrepared>[0];
export type AnywhereClaim = ClaimResult | { kind: "unanswered" };
/** What the pages in the database say; "none" on a database without them. `signal`: when to stop waiting (default 4 s). */
export async function claimInDatabase(input: Wanted, signal?: AbortSignal): Promise<AnywhereClaim>
/** The code's pages first, then the database's. */
export async function findPreparedAnywhere(input: Wanted): Promise<AnywhereClaim>
```

`findPreparedAnywhere`: `const own = findPrepared(input)`; anything but `"none"` is the answer; without real accounts `own`;
else `claimInDatabase(input)`.

`claimInDatabase`:

1. `serviceSupabase().rpc("prepared_claim", { invite: input.invite ?? "", email_sha256: emailHash(input.email), wanted:
   input.username })`. Missing in the database → `none`. Another error, no answer in time, or an answer that does not read
   → `unanswered`.
2. `match`: the page in `input.locale`, else the first in the order de, en, ar, with `username` in its profile as
   `findPrepared` does; `forClaim(page, { verified })` with the answer's `verified`. A match without a readable page is
   `unanswered`, never `none`: the invited person must not get an empty page.

| Caller | Change |
|---|---|
| `app/api/auth/code/route.ts:63` | `await findPreparedAnywhere(…)`; `unanswered` → `fail("serverError")` |
| `app/api/username/route.ts:42-45` | see below |
| `features/account/server/first-site.ts:28` | `ensureFirstSite` answers `Promise<boolean>`: `false` when the claim is `unanswered` or its pictures could not be copied, with nothing written; `true` in every other case, a failed insert included (as today: logged) |
| `auth/verify`, `auth/password`, `auth/confirm` | `false` → exactly the branch they have for `readError`: end this one session, 502 `serverError`, or `login?link=retry` |

**The address check** promises that the time an answer takes does not tell a prepared page's name from any other taken
one ("The database is asked about its name all the same, so the time the answer takes does not say it either"). So both
questions go out together for every name that passes the local check, under one limit of `DATABASE_MS`, and only then is
anything decided:

```ts
  const signal = AbortSignal.timeout(DATABASE_MS);
  const wanted = { email: "", username: name, locale: "de" };
  const [{ data, error }, prepared] = await Promise.all([
    anonServerSupabase().rpc("username_status", { candidate: name }).abortSignal(signal),
    claimInDatabase(wanted, signal),
  ]);
  if (error || (data !== "ok" && …)) return answer(502, { error: "unavailable" });
  if (data === "ok" && (findPrepared(wanted).kind === "reserved" || prepared.kind === "reserved")) return answer(200, { status: "usernameTaken" });
  // Nobody knows whether the name is kept for somebody: no answer, never "free".
  if (data === "ok" && prepared.kind === "unanswered") return answer(502, { error: "unavailable" });
  return answer(200, { status: data });
```

A creator who has taken a page over owns a copy. Nothing the team does later touches it.

#### Pictures

**Where they lie.** The bucket `media` is public, and a prepared page is often about somebody who has no account yet. So
its pictures lie together, `media/prepared/<slug>/…`: they do not go when the member who uploaded them goes, and all of
them go with the page. The editor of a database page stands inside
`<MediaOwnerProvider value={`prepared/${slug}`}>`, as the proposal editor stands inside the customer's
(`orders/proposal-editor-screen.tsx:375`). Every field that uploads reads it already (`form.tsx:164`, `project-form.tsx:561`,
`add-sheet.tsx:468`, `gallery-fields.tsx:150`, `work-screen.tsx:222`), and `mediaObjectPath` puts it in front. The Storage
policy `media insert prepared` (appendix D) lets it through for who may edit pages. A link never changes after the page
was made, so neither does the folder.

**Moving them.** `features/previews/move-pictures.ts` (new, pure: the copying is passed in, so the browser and the server
use the same function):

```ts
export type Copied = "done" | "gone" | "failed";
/** What Storage's error says: the file is there already ("done"), it is not there any more ("gone"), or nobody knows. */
export function copyVerdict(error: { status?: number | undefined; statusCode?: string | undefined } | null): Copied
/**
 * The pages with every picture `from` accepts copied into `folder` (ending in "/") and its address rewritten. `left`: the
 * paths that could not be copied; their addresses stay.
 */
export async function movePictures(pages: Pages, folder: string, from: (path: string) => boolean, copy: (from: string, to: string) => Promise<Copied>): Promise<{ pages: Pages; left: string[] }>
```

- Finds sources with `mapSources` (`features/account/media-migrate.ts:23`, complete by its types) where
  `isStorageImage(src)`; the object's path is what follows `STORAGE_MEDIA_PATH` without a query; a path with `..` or an
  empty part is left alone.
- Copies to `folder + basename(path)`, six at a time with `inPool` (`features/app/pool.ts`), each path once. The name is the
  upload's own uuid, so a second try after a failure finds what is there.
- `copyVerdict`: no error → `done`; `status === 409` or `statusCode === "409"` ("exists already") → `done`; `status === 404` or
  `statusCode === "404"` → `gone`: the address stays and the page shows its calm placeholder. **Everything else is `failed`**:
  403, 429, 5xx, a timeout, an error without either field. A picture that was only refused for a moment must not be lost.
  Both fields are asked because Storage answers HTTP 400 with `"statusCode": "404"` in the body (`e2e/public-page-app.spec.ts:45-52`;
  `@supabase/storage-js` 2.119.0 keeps the two apart, `dist/index.mjs:320-332`).

`features/previews/server/pictures.ts` (new, server only): `copyInMedia(from, to)` = `serviceSupabase().storage.from("media").copy(from,
to)` through `copyVerdict`, and `movePicturesOnServer(pages, folder, from): Promise<Pages | null>`, `null` as soon as `left` is
not empty: the caller answers "try again". Used twice:

- at publish into `prepared/<slug>/`, for pictures of ours outside that folder. There should be none (new uploads go
  there, an import takes its pictures along); it is the net for a picture an import could not read;
- at takeover into `<account>/<yyyy>/`, for pictures below `prepared/`.

#### The route `app/api/admin/prepared/route.ts`

`GET` answers its pages as today and one thing more: `taken: string[]`, every link the code uses, examples and earlier
links included (`[...Object.keys(PREVIEWS), ...Object.keys(PREVIEW_ALIASES)]`, slugs only). `usePublished` hands it on
(`{ status: "ready"; pages; taken }`), so the sheet and the import can say "taken" before a page is made that could never
go online.

New: `POST`, body `{ action: "publish" | "unpublish" | "delete", slug, version? }` (zod; `version` is a must for publish).

| Step | publish | unpublish | delete |
|---|---|---|---|
| no real accounts | 404 | 404 | 404 |
| `requireUser` | 401 | 401 | 401 |
| slug in `PREVIEWS` or `PREVIEW_ALIASES` | 409 `builtIn` | 409 `builtIn` | 409 `builtIn` |
| read, as the member | `admin_prepared_page` | — | — |
| not there / other version / not ready | 404 `notFound` / 409 `conflict` / 409 `notReady` | | |
| `has_permission({ wanted: "pages.publish" })` is not `true` | 403 `forbidden`, before any file is copied | | |
| a language does not read, or holds a `data:` picture | 422 `invalid`, 422 `pictures` | | |
| the username belongs to a page of the code | 409 `usernameTaken` | | |
| what is online now, for the addresses to refresh | `prepared_page` (service) | the same | the same |
| act | `withIdentity(row.pages, row)`, `movePicturesOnServer` (null → 502 `pictures`), then `admin_prepared_publish(slug, version, pages)` | `admin_prepared_unpublish` | `admin_prepared_delete`, then `removePrefix("media", "prepared/<slug>/")`; if that fails `supabasePurgeQueue(db).add("media", …)` |
| answer | `{ ok: true, page: <row> }` | `{ ok: true }` | `{ ok: true }` |

"The username belongs to a page of the code": `findPrepared({ email: "", username, locale: "de" }).kind === "reserved"`.

Database errors: `mfaRefusal` → 403 with its word; `linkyo:<word>` → `forbidden` 403, `notFound` 404, `conflict`,
`notReady`, `usernameTaken` 409, `invalid` 422; anything else 500 `server`. Every answer `no-store`.

After it acted the route drops the cached copies with `revalidatePath`, for every language the old or the new version
has: `/<l>/p/<slug>`, its `opengraph-image`, `media-kit`, its `opengraph-image`, and each project (`projectSlugs(page)`)
with its `opengraph-image`.

`app/api/admin/second-step.test.ts` gets three rows: publish (`decides: "admin_prepared_page"`), unpublish
(`admin_prepared_unpublish`), delete (`admin_prepared_delete`); the first two join `NO_STEP_UP`.

### 2.3 H3.4 Prepared pages: the team area

#### One rule for every screen

`PreparedDraft` (`features/admin/types.ts`) gets one optional field:

```ts
/** Kept in the database for the whole team; absent: a draft of this browser. */
server?: {
  /** The newest version this browser knows: of the last read, save, badge or publish. The next save starts from it. */
  version: number;
  /** False: the row of the list; its pages hold the profile and no blocks, and must never be written back. */
  whole: boolean;
  /** The version the open editor was filled from; it changes only when the page is read again (`readWhole`): the editor's `revision`. */
  read: number;
  /** Something differs from what is online. */
  changed: boolean;
  online: { at: string; by: string | null; username: string } | null;
  invites: { id: string; at: string; by: string | null }[];
};
```

**`draft.server` decides, page by page.** With it, an action goes to the database. Without it, `adminStore` does what it
does today. So the demo, a database without the migration, and a copy of a page that lives in the code all keep today's
code path without a mode of their own. A page of the code (`/api/admin/prepared` lists it) is still edited as a copy in
this browser and published with the three steps: its invites are part of the code. Such a copy is a draft with
`publishedInvites` set (`creator-screen.tsx:173`, `page.copy`); every other draft of this browser was made here.

**Two pages never share a link.** The screens know a page by its link (`db.drafts[slug]`, `/admin/creators/<slug>`,
`/admin/preview/<slug>`), so a browser draft and a page of the team with the same link would hide each other. It can
happen once: a member has a draft on this device from before, and somebody makes a page for the same creator in the
database. Therefore: **before a list of the team's pages is shown**, `prepared/store.ts` calls
`adminStore.rekey(slugs)`, and every browser draft that was made here and whose link a team page has moves to
`withEnding(slug)`. Nothing else about it changes, no log entry is written, and no link breaks: a draft of this browser
was never online. The panel "Links zum Verschicken" shows the new link; both rows stand in the list, in their own parts,
and both can be opened and deleted, the browser's own one downloaded as today. `/admin/creators/<slug>` is the team's page.
A copy of a page of the code keeps its link; no page of the team can have that one (the sheet, the import and the route
refuse it). `CreatorScreen` waits for the first answer before it shows a browser draft, so no open editor loses its draft
that way.

#### `features/admin/prepared/` (new)

| File | What |
|---|---|
| `answers.ts` | `readPrepared(raw): PreparedDraft \| null`: a row of SQL to a draft; statuses, dates and versions checked field by field, every language through `profileSchema` and `blockSchema` of `@linkyo/blocks`. A document with a block that does not read is **not opened** (`null` → `LoadFailed`): opening it without the block and saving would delete the block for everybody. **Loaded with `await import("./answers")` inside the two reads, never at the top of a file**: it brings the rule book (zod), and H1's `client-zod.test.ts` fails when a client file of the console reaches it |
| `ending.ts` | `withEnding(slug)`: at most 57 characters of the slug without a dash at the end, `-`, six letters or digits from `crypto.getRandomValues`; used by the sheet, the import and `rekey` |
| `saver.ts` | the queue, pure, with its `send` passed in |
| `store.ts` | `usePrepared(wanted)`, `refreshPrepared()`, `readWhole(slug)`, `readOf(slug)`; `liveStore` + `withTeam` as `live-customers.ts` does. It holds the one `saver` |
| `actions.ts` | `usePageActions()` |
| `import.ts` | drafts of this browser to the team |
| `use-page.ts` | `usePreparedPage(slug)`: a draft with everything on it; `useStored(slug)`: what every panel calls before it acts (below) |
| `publish-panel.tsx`, `invites-panel.tsx`, `save-line.tsx`, `device-drafts.tsx` | the four changed parts of the screens |

**`store.ts`.** `type Prepared = { status: "loading" } | { status: "missing" } | { status: "failed" } | { status: "team"; pages: Record<string, PreparedDraft> }`.
`admin_prepared_pages()` fills it; `missingFunction(error)` → `missing`, remembered while the tab lives. A second failure
keeps what was shown. When the list is read again, status, `online`, `changed` and `invites` always come from the new row. A
page that is `whole` keeps its document if its version is unchanged or it has changes that are not stored yet; with a
higher version it becomes light again and an open screen reads it anew; a row with a lower version than the store's was
read before our own last save and is ignored. (Saving, the badge and a publish that rewrote a picture's address raise the
version; status, invites and "offline" do not.) `usePrepared(wanted)` reads only while `wanted`, like
`useLiveCustomers(wanted)`: on the Overview, under `/admin/creators` and `/admin/preview`, and in the activity log. It reads
on the first of these visits, after every action except `edit`, and when the tab is seen again after a minute or more.

`readWhole(slug)` reads one page and puts it in the place of what is there, in this order and in one step: `saver.drop(slug)`
(what was waiting is gone and the answer of a save still on its way is ignored), then the page with `whole: true` and
`read` = `version` = the version read. Null from `admin_prepared_page` takes the page out of the list ("not found").

**`session.tsx`.** The end of `LiveTeamGate` becomes an inner component `TeamConsole`, rendered only once the gate is open
(a read before the second step would be refused). It calls `usePrepared(wanted)` with `wanted` from the address
(`usePathname()` of `@/i18n/navigation`: `/admin`, or it starts with `/admin/creators`, `/admin/preview`, `/admin/activity`;
everywhere else nothing is asked) and builds `drafts: { ...local.drafts, ...(prepared.status === "team" ? prepared.pages : {}) }`
(no link stands in both, above). `AdminValue` gets one more field, `prepared: "device" | "loading" | "failed" | "team"`
(`missing` and the demo are `"device"`). The browser's own page entries stay merged into the log (`:96`,
`use-activity.ts`): they are about drafts of this browser, the database's about the team's pages, so nothing appears twice.

**`saver.ts`.** One queue for each page, one request at a time.

```ts
type Saving = "saved" | "saving" | "failed" | "conflict" | "tooLarge";
createSaver({ send, onState, onStored }): {
  change(slug, version, changes: { username?; name?; theme?; pages? }): void;  // later ones win, field by field
  settled(slug): Promise<boolean>;   // true once nothing waits and all is stored; false on failed, conflict, tooLarge
  retry(slug): void;
  drop(slug): void;                  // before a page is read anew, deleted, or on sign-out: forgets the queue, ignores what is on its way
  waiting(): boolean;
}
```

`send` is `admin_prepared_save(slug, version, changes)`. The first request of a queue names the version `change` was given
(`draft.server.version`), every later one the `version` of the answer before it. `onStored(slug, { version, status,
updatedAt })` writes the three into the store; `read` stays. While one is on its way, what comes is joined into one next
request. `linkyo:conflict` → `conflict`: nothing more is sent, nothing is
lost from the screen. `linkyo:invalid` → `tooLarge`. No answer, 5xx, `mfaRequired` (also `void backToGate()`) → `failed`;
the next change or "Erneut versuchen" sends again. `pages` is always the whole object of all languages, because SQL
replaces the column.

**`actions.ts`.**

| Action | Database page | Browser draft |
|---|---|---|
| `create(draft)` | `admin_prepared_create`, invites hashed with `sha256`; `slugTaken` → the sheet's own error | `adminStore.createDraft` |
| `edit(draft, change, action)` | the store at once, then `saver.change` with the fields that differ | `adminStore.updateDraft` |
| `status(draft, next)` | the page is stored first (below), then `admin_prepared_status` | `updateDraft` |
| `verify(draft, on)` | stored first, then `admin_prepared_verify`; its `{ version }` goes into the store, `read` stays, so the open editor goes on typing and saving | `updateDraft` |
| `invite(draft, email)`, `uninvite(draft, id)` | `admin_prepared_invite(slug, hash)`; `alreadyDone` → `duplicate`, `limit` → `limit`; `admin_prepared_uninvite` | `updateDraft` |
| `publish(draft)`, `unpublish(draft)` | stored first, then `POST /api/admin/prepared`, publish with `draft.server.version` | — |
| `remove(draft)` | `saver.drop`, then `POST … delete` through `withStepUp` | `adminStore.deleteDraft` |

Each goes through `withStepUp` like every action of the console (`features/admin/actions.ts`) and answers `Done` or a
word; `STEP_UP_CANCELLED` says nothing more on the screen. After an action other than `edit` the list is read again, and
the log is refreshed as `ok()` does. Publish answers the whole page: it goes into the store at once with `read` as it was,
so the open editor and the focus stay (its document differs from the stored one at most in a picture's address, and the
next publish finds that copy again).

**Stored first.** The editor holds the last change back for 400 ms (1.2), so an action that only waits for the queue would
go out without it: the page would go online without the last sentence, and the sentence would be saved a moment later.
`useStored(slug)` answers one function for every panel of the Settings tab:

```ts
/** Stores what was typed last, waits until the page is stored, and answers it as it now is; null when something is not stored. */
() => Promise<PreparedDraft | null>
```

It calls `useSite().flush()` (as the download does today), waits for `saver.settled(slug)` and answers the page out of the
store, so an action always works with the version that is really stored, never with the one of the last drawing. On
`null` the action does nothing: the save line already says what is wrong. Status, badge, address and name, languages,
publish and "Offline nehmen" go through it; for a browser draft it flushes and answers `adminStore.draft(slug)`.

#### The list (`creators-screen.tsx`, `data.ts`)

`CreatorRow.status` for a database page is `"published"` when it is online and unchanged, else the draft's status.
Three parts instead of two:

1. **In Arbeit** (`teamTitle`, `teamLead`): database pages that are not `"published"`. `prepared === "loading"` →
   two skeleton rows; `"failed"` → `LoadFailed title={t("teamError")}` with `refreshPrepared`; `"team"` with none → no part.
2. **Entwürfe auf diesem Gerät**: drafts without `server`, title and lead as today. While `prepared === "team"` and at
   least one of them was made here (no `publishedInvites`), and the role has `pages.create`, `DeviceDrafts` stands between
   the part's lead and its rows: `<Button icon={icons.upload}>` "Für das Team speichern".
3. **Veröffentlichte Seiten**: the pages of the code, and database pages that are `"published"`.

With `prepared === "device"` the first part does not exist and the screen is today's, byte for byte.
`Row`'s second badge `t("live")` and the editor's `t("liveVersion")` stand, as today, for a browser copy of an online page,
and now also for a database page that is online and has changes. "Neue Seite" is disabled while `prepared` is `"loading"`
or `"failed"`, as it is today until the list is read. All counts of the filter, "Noch keine vorbereiteten Seiten" and
"Nichts gefunden." wait for both reads. `CreatorRow.published` stays what it is, the page of the code; `CreatorRow.invites`
is `draft.server.invites.length` for a database page.

**The sheet "Neue Creator-Seite".** The e-mail field shows only with `can("invites.manage")` (both kinds of draft). While
`prepared === "team"` the preview link is prefilled as `withEnding(<address>)`, with one ending for as long as the sheet is
open, and its hint is `slugHintTeam`: the link is all that protects a page that is online. It can still be changed. The
check under the field (`slugError`) then also knows the links of the code: `taken.some(…) || published.taken.includes(address)`
→ the existing "Dieser Link ist schon vergeben." Without it a page called `mira` like an example could be made, invited and
approved, and only the publish button would refuse it, for ever, because a link cannot be changed. Submit shows
`loading`; on `slugTaken` the slug field gets that same error and the focus; on another failure a toast `create.failed`
and the sheet stays open with everything typed. With `prepared === "device"` the sheet is today's, but for the e-mail field.

#### Saving device drafts for the team (`import.ts`)

For each draft that was made in this browser (no `server`, no `publishedInvites`), one after the other:

1. **A free link first**: the draft's own, or `withEnding(it)` when `published.taken` or the team's list has it. It comes
   first because the pictures' folder carries it.
2. **Take the pictures along** into `prepared/<link>/`, for all languages with one memory of what went up:
   `migrateDataUrls(page, (url) => uploadDataUrl(url, mediaDepsFor("prepared/<link>")), { uploaded })`; one `data:` picture
   left → stop at this draft, it counts as not saved. Then `movePictures(pages, "prepared/<link>/<yyyy>/", (path) =>
   !path.startsWith("prepared/<link>/"), copy)` with the browser's own rights (`browserSupabase().storage.from("media").copy(…)`).
   What is `left` or gone keeps its address: a picture of another member's folder, which this member may not read. The
   server copies it at publish.
3. `withIdentity(pages, draft)`, then `admin_prepared_create({ slug: link, username, name, theme, pages, verified, invites: hashes }, "import")`.
4. `slugTaken` (somebody was faster): once more from step 1 with a new ending and the draft **as it is on this device**,
   so its pictures are copied into the new folder; what lies in the other page's folder goes with that page. Any other
   answer: this draft stays where it is and counts as not saved.
5. Only after the answer: `adminStore.forget(slug)` (new: removes the draft without a log entry), and the originals this
   member uploaded for it are removed: every path below `<own account>/` that step 2 copied and no other draft of this
   browser names, with `storage.from("media").remove(paths)` (the policy "media delete own" allows it). When that fails
   nothing is said and nothing stops; the copies are what counts.

A member without `invites.manage` imports without the invites, and the note `toTeamNoInvites` stands under the button
before they press it. The button shows `loading`; the end is a toast with the numbers (`toTeamDone`, or `toTeamSome` when
some stayed).

#### The editor (`creator-screen.tsx`)

- `CreatorScreen` takes its draft from `usePreparedPage(slug)`: a light page is read whole first (the skeleton that
  exists), a failed read shows `LoadFailed`. "Not found" waits until neither `published` nor `prepared` is loading; with
  `prepared === "team"` its lead is `notFoundTeam`.
- `EditorProvider` keeps its key and gets `revision={draft.server?.read}`, the prop the creator's own page uses for the same
  thing ("The store replaced the page with a newer version … start over from it", `site-context.tsx:268-277`): when a page
  is read again, the editor starts from the new version; own saves do not change `read`, so typing is never interrupted.
- **`write` belongs to the version its editor was filled from.** An editor writes its last change once more when it is
  closed or its page is hidden, and after "Neueste Fassung laden" that would be the old document on top of the new one,
  saved under the new version: somebody else's work would be gone without a word. `SiteProvider` guards against it with
  `storeRevision() === revision ? writeDoc(doc) : { ok: true }`, and `write` here does the same: it keeps `read` from the
  drawing it was made in (`useCallback` with `read` in its list) and starts with
  `if (readOf(slug) !== read) return { ok: true };`. `readOf` (`store.ts`) answers `undefined` for a browser draft; the old
  document is dropped. Then it calls `actions.edit` and answers `{ ok: true }` for a database page: the save line tells the
  rest.
- For a database page the provider's children stand inside `<MediaOwnerProvider value={`prepared/${slug}`}>` (2.2).
- The stand-in account's `email` is `draft.invites[0] ?? ""` as today (empty for database pages).
- **The save line** (`save-line.tsx`), only for database pages, at the end of `data-editor-status`:
  `<span role="status">` with `t("save.saving")` or `t("save.saved")`. When an answer says `status: "draft"` for a page
  that was `ready` (a change by somebody who may not publish ends the approval, appendix D), a line under the header row
  says so once, in the same box as below but `role="status"`, with `icons.info` in `text-fg-secondary`, `t("save.draftAgain")`
  and no button; it stays until the page is approved again or the editor is left. For `failed`, `conflict` and `tooLarge` a
  line of its own inside the sticky bar, under the header row (it takes the place of the other one):
  `<div role="alert" className="mx-auto flex max-w-content flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 text-small md:px-8">`,
  an `Icon icon={icons.error} className="text-danger-strong"`, the sentence, and one `Button variant="secondary"`:
  "Erneut versuchen", or for a conflict "Neueste Fassung laden" (`saver.drop`, `readWhole`). `tooLarge` has no button.
- While `saver.waiting()`, `beforeunload` asks before the tab is closed.
- `SettingsTab`, `IdentityPanel`, `LanguagesPanel`, the verify switch and `DeletePanel` call the actions, each after
  `useStored` (above) but the last, which throws everything away. `IdentityPanel` says "Gespeichert" only when its own
  change is stored, too.
- The address check in `IdentityPanel` (`Object.values(db.drafts).some(…)`, `:536`) compares pages of the same kind only:
  `Boolean(other.server) === Boolean(draft.server)`. A draft that lies on this device and is about the same creator must
  not stop a member from saving the team's page. In the sheet for a new page the check stays as it is, over all rows.

**The panel "Freigabe & Veröffentlichen"** (`publish-panel.tsx`) for a database page. The panel with the three steps stays
for browser drafts, but its last line `phase1` ("Mit der Datenbank (Phase 1) wird daraus ein Klick …") only while
`prepared === "device"`: once the team's pages are in the database, it would promise what is already there to somebody who
edits a copy of a page of the code.

| State | What stands there |
|---|---|
| never online | the status control (Entwurf, Bereit), `draftBody` or `readyBody`, "Veröffentlichen" |
| online, unchanged | `publish.online` with date and member, `publish.current`, "Offline nehmen". No status control |
| online, changed | the same line, `publish.pending`, the status control, "Neue Fassung veröffentlichen", "Offline nehmen" |
| role without `pages.publish` | the badge, the sentence, `Locked` as today |

- The publish button: `<Button variant="primary" icon={icons.upload} loading={busy} disabled={draft.status !== "ready"}>`
  with `readyFirst` below it while it is disabled, tied by `aria-describedby`. It goes through `useStored`; `null` → nothing
  is sent.
- "Offline nehmen": `<Button variant="secondary">` with a `ConfirmDialog` (`offlineTitle`, `offlineBody`).
- Success: a toast, `publish.done` or `publish.offlineDone`; the focus stays on the button's place (the panel's heading, `tabIndex={-1}`, when the
  button is gone). Failure: the sentence of its word in `role="alert"` under the button: `conflict`, `usernameTaken`,
  `pictures`, `builtIn` → `publish.errors.<word>`; `notReady` → `readyFirst`; every other word and no answer →
  `publish.errors.failed`. `conflict` also loads the newest version; `notFound` reads the list again, and the screen says
  `notFoundTeam`.

**The panel "Einladungen"** (`invites-panel.tsx`): database pages list each invite as "Hinzugefügt am {date} von
{member}" with a remove button named `removeAt`; the address itself is nowhere. Adding clears the field and says
`invited` as a toast. `duplicate` and `limit` are errors of the field. Below: `effective` and `privacyTeam`.

**Links**: `CreatorLinks` is `live` when `draft.server.online` is set. **Delete**: `bodyTeam` or `bodyTeamOnline`,
`confirmBodyTeam`; it asks for a fresh code (`admin_prepared_delete` always does); a failure is the toast `delete.failed`;
afterwards the list opens, as today. **Overview**: the line `draftsHere` shows only with `prepared === "device"`; its counts
of pages wait for both reads. **Activity**: the note is `noteTeam` with `prepared === "team"`. **Full-screen preview**
(`preview-screen.tsx`): `usePreparedPage(slug)` instead of `db.drafts[slug]`.

Phone, laptop, Arabic: no new layout; every part sits in the grids these screens have. All targets are 44 px on touch
(`touchSegmented`, default button size). New focus targets: the slug field after `slugTaken`, the panel's heading after
publishing and going offline. Dark mode through the same semantic classes.

### 2.4 H3.5 The restore drill

#### What is built: `apps/web/scripts/restore-drill.mjs` and `apps/web/scripts/restore-check.sql`

`node apps/web/scripts/restore-drill.mjs [--keep]`. It proves on the local stack that a dump of our database becomes a
complete copy. It copies nothing to or from a hosted project, takes no address as an argument, and stops with a sentence
when the container `supabase_db_linkyo` is not running. The local stack is only read.

| Step | Command (as run and timed) |
|---|---|
| image | `docker inspect -f '{{.Config.Image}}' supabase_db_linkyo` (today `ghcr.io/supabase/postgres:17.11.0.006`) |
| a fresh copy's container | `docker run -d --rm --name linkyo-restore-<pid>-<time> --network none --cpus 2 --memory 1500m -e POSTGRES_PASSWORD=postgres -e POSTGRES_HOST=/var/run/postgresql -e JWT_SECRET=drill -e JWT_EXP=3600 <image> postgres -D /etc/postgresql -c cron.launch_active_jobs=off`; ready when the log has "PostgreSQL init process complete" **and** `pg_isready -h 127.0.0.1` says so |
| roles | in the stack: `pg_dumpall -U supabase_admin --roles-only --no-role-passwords` |
| dump | in the stack: `pg_dump -U supabase_admin -d postgres -Fc` |
| what is there | in the stack: `restore-check.sql` with `PGOPTIONS='-c search_path= -c default_transaction_read_only=on'` and `psql -XqAt -v ON_ERROR_STOP=1` |
| restore | in the copy: the roles into `template1` ("already exists" lines are expected), `drop database postgres with (force)` from `template1`, `pg_restore -h 127.0.0.1 -U supabase_admin -d template1 --create --exit-on-error` |
| compare | `restore-check.sql` in the copy; every line must be equal. A difference prints both lines and ends with 1 |
| can the jobs be stopped | only now, after the comparison (it changes `active`): as `postgres`, the role of the hosted SQL editor, the two statements the owner's drill has (section 9, step 3): `psql -h 127.0.0.1 -U postgres -d postgres -XqAt -v ON_ERROR_STOP=1 -c 'select cron.alter_job(jobid, active := false) from cron.job;' -c 'select count(*) = 0 from cron.job where active;'`; the last line must be `t` |
| does it behave | `supabase/tests/access.test.sql` in the copy (77 checks: who may read what): `psql -h 127.0.0.1 -U postgres -d postgres -XqAt -c 'create extension if not exists pgtap with schema extensions' -c 'set search_path = public, extensions' -f -`; no line may begin with `not ok` |
| end | the container is stopped, also after an error (unless `--keep`); the dump is in `mkdtemp` and deleted; the times are printed |

Notes a builder needs: the host's `pg_dump` is version 16 and cannot read 17, so everything runs with `docker exec`. The
password goes in as `PGPASSWORD=postgres`, the local stack's public default. `--create --clean` does not work: pg_cron and
pg_net hold the database. The roles are a must: without them 39 statements fail (`supabase_realtime_admin`,
`supabase_functions_admin`). A second database in the same server is no way out: pg_cron lives only in `postgres`. With
`launch_active_jobs` on, the copy ran our scheduled jobs; that is why it is off, and why the page tells the owner to
pause them. `update cron.job set active = false;` is no way to do that: `postgres` may only read the table and is refused;
it may call `cron.alter_job`, and all our jobs are its own. The whole of `supabase/tests` is not run on the copy:
`media.test.sql` counts files and fails on any database that has some.

The dump is taken under the test lock like every other use of the stack:
`flock /tmp/linkyo-db.lock -c 'node apps/web/scripts/restore-drill.mjs'`.

Pure parts, exported for a unit test: `compareLines(before, after)` → `{ missing, extra }`, and `summary(lines)` → the
count of each kind (extension, table, rows, function, policy, job, migration, bucket).

`restore-check.sql` (**appendix F**) is one `select`, so it can also be pasted into the hosted project's SQL editor. It
reads names, counts and checksums; it shows no content. The hosted project has no complete list of its migrations, perhaps
not even the table (1.3), so the query names `supabase_migrations.schema_migrations` only inside `query_to_xml`, and only
when `to_regclass` finds it: without the table there are simply no `migration` lines.

**Measured on 2026-12-23** on this machine: container ready 3.6 s, dumped after 4.7 s, restored after 7.9 s, compared and
equal after 8.2 s. 604 lines: 9 extensions, 96 tables, 96 row counts, 296 functions, 57 policies, 15 jobs, 32 migrations, 3
buckets. The local database is tiny; the hosted one will take longer.

#### `docs/BACKUPS.md` (new)

1. **What is backed up and what is not.** In a database backup: accounts, pages, orders, prepared pages, statistics, the
   job list, and what the hosted project knows of its migrations. That is not all of them: they were applied without being
   recorded. What is applied is shown by the checks of the go-live table in `docs/SUPABASE_SETUP.md`; run them after a
   restore, never `db push` on the strength of that list. Not in it: files in Storage, Auth settings and e-mail
   templates, the key of the Vault, every environment variable. For each: where it comes from after a loss
   (`supabase/config.toml`, `supabase/templates`, Vercel, the owner's password manager). Files in Storage have no copy
   today: say so plainly.
2. **The local proof**: the command, what it does, the last run's date and times.
3. **The drill on a real backup** (the owner, after O.4): the steps of section 9, with the boxes to fill in: date, size,
   minutes until the scratch project answered, differences found.
4. **If it is real**: stop writing (Vercel: the previous deployment stays; stop the jobs with the statement of step 3), restore, run the check, write
   down what was lost, tell the people concerned within the legal time (a pointer to Art. 33 GDPR, no legal text).

---

## 3. The words

All in `messages/{de,en,ar}.json`. `{…}` are filled in by the code; `<bdi>` is a tag of the message (`t.rich` with `bdi`,
as these screens do). Arabic plurals carry all six forms.

### 3.1 `admin.analytics.vitals`

| Key | de | en | ar |
|---|---|---|---|
| `title` | Wie schnell Seiten laden | How fast pages open | سرعة فتح الصفحات |
| `lead` | Drei von vier Besuchen waren mindestens so schnell. Gezählt wird nur die Art der Seite, nie wer sie öffnet. | Three out of four visits were at least this fast. We only count the kind of page, never who opens it. | ثلاث من كل أربع زيارات كانت بهذه السرعة أو أسرع. نحسب نوع الصفحة فقط، ولا نعرف من يفتحها. |
| `device.label` | Gerät | Device | الجهاز |
| `device.all` | Alle | All | الكل |
| `device.mobile` | Handy | Phone | الهاتف |
| `device.tablet` | Tablet | Tablet | الجهاز اللوحي |
| `device.desktop` | Computer | Computer | الكمبيوتر |
| `metric.lcp` | Hauptinhalt zu sehen | Main content visible | ظهور المحتوى الرئيسي |
| `metric.inp` | Antwort auf Tippen | Answer to a tap | الاستجابة للّمس |
| `metric.cls` | Seite springt | Page jumps | اهتزاز الصفحة |
| `rating.good` | Gut | Good | جيد |
| `rating.fair` | Geht besser | Could be better | يمكن تحسينه |
| `rating.poor` | Zu schlecht | Poor | ضعيف |
| `few` | Zu wenige Messungen | Too few measurements | القياسات قليلة جدًا |
| `samples` | {count, plural, one {# Messung} other {# Messungen}} | {count, plural, one {# measurement} other {# measurements}} | {count, plural, zero {لا قياسات} one {قياس واحد} two {قياسان} few {# قياسات} many {# قياسًا} other {# قياس}} |
| `empty` | In den letzten {days} Tagen wurde noch nichts gemessen. | Nothing was measured in the last {days} days. | لم يُقَس شيء في آخر {days} أيام. |
| `failed` | Die Ladezeiten ließen sich nicht laden. | The loading times could not be loaded. | تعذّر تحميل أزمنة الفتح. |
| `more` | Alle {count} Arten von Seiten zeigen | Show all {count} kinds of pages | عرض كل أنواع الصفحات ({count}) |
| `less` | Weniger zeigen | Show less | عرض أقل |
| `note` | Letzte 7 Tage. „Seite springt“: 0 heißt, beim Laden verrutscht nichts. Browser, die etwas nicht messen, fehlen hier. | Last 7 days. “Page jumps”: 0 means nothing moves while loading. Browsers that cannot measure something are missing here. | آخر 7 أيام. «اهتزاز الصفحة»: 0 يعني أن شيئًا لا يتحرك أثناء التحميل. المتصفحات التي لا تقيس قيمة ما لا تظهر هنا. |
| `page.home` | Startseite | Home page | الصفحة الرئيسية |
| `page.creator` | Seiten der Creator | Creators’ pages | صفحات صنّاع المحتوى |
| `page.creatorProject` | Projekte auf Creator-Seiten | Projects on creators’ pages | المشاريع في صفحات صنّاع المحتوى |
| `page.creatorKit` | Media-Kits der Creator | Creators’ media kits | الملفات الإعلامية لصنّاع المحتوى |
| `page.prepared` | Beispiele und vorbereitete Seiten | Examples and prepared pages | الأمثلة والصفحات المجهّزة |
| `page.preparedProject` | Projekte darauf | Projects on them | المشاريع فيها |
| `page.preparedKit` | Media-Kits darauf | Media kits on them | الملفات الإعلامية فيها |

`admin.overview.system.jobs."linkyo-purge-web-vitals"`: **de** Alte Ladezeiten löschen · **en** Delete old loading times ·
**ar** حذف أزمنة الفتح القديمة

### 3.2 `admin.creators`

| Key | de | en | ar |
|---|---|---|---|
| `teamTitle` | In Arbeit | In progress | قيد العمل |
| `teamLead` | Das ganze Team sieht diese Seiten und kann daran arbeiten. | The whole team sees these pages and can work on them. | يرى الفريق كله هذه الصفحات ويمكنه العمل عليها. |
| `teamError` | Die Seiten des Teams ließen sich nicht laden. | The team’s pages could not be loaded. | تعذّر تحميل صفحات الفريق. |
| `toTeam` | Für das Team speichern | Save for the team | احفظها للفريق |
| `toTeamDone` | {count, plural, one {# Entwurf liegt jetzt beim Team.} other {# Entwürfe liegen jetzt beim Team.}} | {count, plural, one {# draft is now with the team.} other {# drafts are now with the team.}} | {count, plural, zero {لم تُحفظ أي مسودة.} one {حُفظت مسودة واحدة للفريق.} two {حُفظت مسودتان للفريق.} few {حُفظت # مسودات للفريق.} many {حُفظت # مسودة للفريق.} other {حُفظت # مسودة للفريق.}} |
| `toTeamSome` | {done} von {all} gespeichert. Die anderen liegen weiter nur auf diesem Gerät. Versuch es noch einmal. | {done} of {all} saved. The others are still only on this device. Try again. | حُفظت {done} من {all}. الباقي ما زال على هذا الجهاز فقط. حاول مرة أخرى. |
| `toTeamNoInvites` | Einladungen kommen nicht mit: Die fügt ein Admin hinzu. | Invites are not included: an admin adds them. | لا تنتقل الدعوات: يضيفها أحد المديرين. |
| `create.failed` | Das Anlegen hat nicht geklappt. Versuch es noch einmal. | The page could not be created. Try again. | تعذّر إنشاء الصفحة. حاول مرة أخرى. |
| `create.slugHintTeam` | Wird Teil des Links, den du schickst. Die Zeichen am Ende sorgen dafür, dass ihn niemand errät. | Becomes part of the link you send. The letters at the end make sure nobody can guess it. | يصبح جزءًا من الرابط الذي ترسله. الأحرف في آخره تمنع أي شخص من تخمينه. |

### 3.3 `admin.creator`

| Key | de | en | ar |
|---|---|---|---|
| `notFoundTeam` | Diese Seite gibt es nicht mehr. Vielleicht hat sie jemand gelöscht. | This page no longer exists. Someone may have deleted it. | لم تعد هذه الصفحة موجودة. ربما حذفها أحد. |
| `save.saving` | Wird gespeichert … | Saving … | جارٍ الحفظ… |
| `save.saved` | Gespeichert | Saved | حُفظت |
| `save.failed` | Deine letzte Änderung ist nicht gespeichert. | Your last change is not saved. | لم يُحفظ آخر تعديل لك. |
| `save.retry` | Erneut versuchen | Try again | حاول مرة أخرى |
| `save.conflict` | Jemand anderes hat die Seite inzwischen geändert. Deine letzte Änderung ist nicht gespeichert. | Someone else has changed the page in the meantime. Your last change is not saved. | غيّر شخص آخر الصفحة في هذه الأثناء. لم يُحفظ آخر تعديل لك. |
| `save.newest` | Neueste Fassung laden | Load the newest version | تحميل أحدث نسخة |
| `save.tooLarge` | Die Seite ist zu groß zum Speichern. Lösche einen Teil des Inhalts. | The page is too large to save. Remove some of the content. | الصفحة أكبر من أن تُحفظ. احذف جزءًا من المحتوى. |
| `save.draftAgain` | Gespeichert. Durch deine Änderung ist die Seite wieder ein Entwurf. Ein Admin muss sie neu auf „Bereit“ setzen. | Saved. Your change made the page a draft again. An admin has to set it to “Ready” once more. | حُفظت. بعد تعديلك عادت الصفحة مسودة، ويجب أن يضعها أحد المديرين على «جاهزة» من جديد. |
| `publish.now` | Veröffentlichen | Publish | انشر |
| `publish.again` | Neue Fassung veröffentlichen | Publish the new version | انشر النسخة الجديدة |
| `publish.online` | Online seit {date}, veröffentlicht von <bdi>{member}</bdi>. | Online since {date}, published by <bdi>{member}</bdi>. | على الإنترنت منذ {date}، نشرها <bdi>{member}</bdi>. |
| `publish.onlineUnknown` | Online seit {date}. | Online since {date}. | على الإنترنت منذ {date}. |
| `publish.current` | Online ist genau die Fassung, die du hier siehst. | What is online is exactly what you see here. | النسخة على الإنترنت هي نفسها التي تراها هنا. |
| `publish.pending` | Es gibt Änderungen, die noch nicht online sind. | There are changes that are not online yet. | توجد تعديلات لم تُنشر بعد. |
| `publish.done` | Veröffentlicht. Die Links funktionieren jetzt. | Published. The links work now. | نُشرت الصفحة. الروابط تعمل الآن. |
| `publish.offline` | Offline nehmen | Take offline | أوقف النشر |
| `publish.offlineTitle` | Seite offline nehmen? | Take the page offline? | هل توقف نشر الصفحة؟ |
| `publish.offlineBody` | Ihre Links führen dann ins Leere, und niemand kann sie übernehmen. Der Entwurf bleibt. | Its links will then lead nowhere and nobody can take the page over. The draft stays. | لن تعمل روابطها بعد ذلك، ولن يستطيع أحد استلامها. تبقى المسودة. |
| `publish.offlineDone` | Die Seite ist offline. | The page is offline. | الصفحة لم تعد على الإنترنت. |
| `publish.errors.conflict` | Jemand anderes hat die Seite inzwischen geändert. Sieh dir die neue Fassung an und versuch es noch einmal. | Someone else has changed the page in the meantime. Look at the new version and try again. | غيّر شخص آخر الصفحة في هذه الأثناء. راجع النسخة الجديدة ثم حاول مرة أخرى. |
| `publish.errors.usernameTaken` | Die Adresse hat inzwischen jemand anderes. Wähl unter „Creator“ eine andere. | Someone else has this address by now. Choose another one under “Creator”. | أصبح هذا العنوان لشخص آخر. اختر عنوانًا آخر ضمن «صانع المحتوى». |
| `publish.errors.pictures` | Ein Bild ließ sich nicht übertragen. Versuch es noch einmal. | One picture could not be transferred. Try again. | تعذّر نقل إحدى الصور. حاول مرة أخرى. |
| `publish.errors.builtIn` | Diesen Link nutzt schon eine feste Seite von Linkyo. Leg die Seite unter einem anderen Link neu an. | A fixed page of Linkyo already uses this link. Create the page again under another link. | هذا الرابط مستخدم في صفحة ثابتة من Linkyo. أنشئ الصفحة من جديد برابط آخر. |
| `publish.errors.failed` | Das hat nicht geklappt. Versuch es noch einmal. | That did not work. Try again. | لم تنجح العملية. حاول مرة أخرى. |
| `invites.at` | Hinzugefügt am {date} von <bdi>{member}</bdi> | Added on {date} by <bdi>{member}</bdi> | أُضيفت في {date} بواسطة <bdi>{member}</bdi> |
| `invites.atUnknown` | Hinzugefügt am {date} | Added on {date} | أُضيفت في {date} |
| `invites.removeAt` | Einladung vom {date} entfernen | Remove the invite of {date} | إزالة دعوة {date} |
| `invites.invited` | Einladung hinzugefügt | Invite added | أُضيفت الدعوة |
| `invites.effective` | Einladungen gelten, sobald die Seite online ist. Ist sie es schon, gelten sie sofort. | Invites count as soon as the page is online. If it already is, they count at once. | تصبح الدعوات سارية عند نشر الصفحة. وإذا كانت منشورة فهي سارية فورًا. |
| `invites.privacyTeam` | Wir speichern nur eine Prüfsumme, nie die E-Mail selbst. Darum steht hier nur, wann eine Einladung dazukam. | We only store a checksum, never the e-mail address itself. That is why you only see when an invite was added. | نحفظ بصمة رقمية فقط، ولا نحفظ البريد نفسه أبدًا. لذلك ترى هنا وقت إضافة الدعوة فقط. |
| `invites.errors.limit` | Mehr als 20 Einladungen gehen nicht. Entferne erst eine alte. | No more than 20 invites are possible. Remove an old one first. | لا يمكن إضافة أكثر من 20 دعوة. أزل دعوة قديمة أولًا. |
| `invites.errors.failed` | Das hat nicht geklappt. Versuch es noch einmal. | That did not work. Try again. | لم تنجح العملية. حاول مرة أخرى. |
| `delete.bodyTeam` | Löscht die Seite mit Bildern und Einladungen für das ganze Team. | Deletes the page with its pictures and invites for the whole team. | يحذف الصفحة مع صورها ودعواتها للفريق كله. |
| `delete.bodyTeamOnline` | Löscht die Seite für das ganze Team. Ihre Links führen danach ins Leere. | Deletes the page for the whole team. Its links lead nowhere after that. | يحذف الصفحة للفريق كله. لن تعمل روابطها بعد ذلك. |
| `delete.confirmBodyTeam` | Die Seite für <bdi>linkyo.app/{name}</bdi> wird für alle gelöscht. Das lässt sich nicht rückgängig machen. Hat der Creator sie schon übernommen, behält er seine Seite. | The page for <bdi>linkyo.app/{name}</bdi> is deleted for everyone. This cannot be undone. If the creator has already taken it over, they keep their page. | ستُحذف صفحة <bdi>linkyo.app/{name}</bdi> للجميع، ولا يمكن التراجع عن ذلك. إذا كان صانع المحتوى قد استلمها، تبقى صفحته لديه. |
| `delete.failed` | Das Löschen hat nicht geklappt. Versuch es noch einmal. | The page could not be deleted. Try again. | تعذّر الحذف. حاول مرة أخرى. |

Words that exist and are used again: `admin.creators.live` and `admin.creator.liveVersion` (the second badge of a database
page that is online and has changes), `publish.readyFirst` (also for the answer `notReady`), `invites.errors.invalid`,
`invites.errors.duplicate`, `delete.button`, `create.slugErrors.taken` (also for a link the code uses). `publish.phase1`
keeps its text and is shown only with `prepared === "device"`. `{date}` is `Intl.DateTimeFormat(locale, { dateStyle:
"medium" })`; `{member}` is the member's e-mail address as in the log; when that account is gone (`by` is null) the
`…Unknown` line stands there.

### 3.4 Log and notes

| Key | de | en | ar |
|---|---|---|---|
| `admin.activity.actions.page_publish` | {actor} hat {target} veröffentlicht | {actor} published {target} | {actor} نشر {target} |
| `admin.activity.actions.page_unpublish` | {actor} hat {target} offline genommen | {actor} took {target} offline | {actor} أوقف نشر {target} |
| `admin.activity.actions.page_import` | {actor} hat den Entwurf {target} für das Team gespeichert | {actor} saved the draft {target} for the team | {actor} حفظ المسودة {target} للفريق |
| `admin.activity.noteTeam` | E-Mails von Creators stehen hier nie. Änderungen an Entwürfen, die nur auf einem Gerät liegen, siehst du nur dort. | Creators’ e-mail addresses never appear here. Changes to drafts that are only on one device show only there. | لا تظهر هنا عناوين بريد صنّاع المحتوى أبدًا. تعديلات المسودات المحفوظة على جهاز واحد تظهر على ذلك الجهاز فقط. |

`features/admin/types.ts`, `ActivityEvent.action`: add `"page.publish" | "page.unpublish" | "page.import"`.

---

## 4. Data

### 4.1 The two migrations

| File | New | Changes something that exists? |
|---|---|---|
| `supabase/migrations/20261231100000_web_vitals.sql` (**appendix B**) | table `web_vitals`; `web_vitals_record(jsonb)`, `web_vitals_purge()` (server), `admin_web_vitals(integer)` (team, `analytics.view`); cron job `linkyo-purge-web-vitals`, daily 04:17 UTC | no |
| `supabase/migrations/20261231110000_prepared_pages.sql` (**appendix D**) | tables `prepared_pages`, `prepared_invites`; eleven `admin_prepared_*` functions (team), `prepared_page`, `prepared_claim` (server), two helpers nobody may call; the policy `media insert prepared` on `storage.objects` | it adds one policy to a table that exists. It lets members with `pages.edit` put files into `media/prepared/`, a folder no other policy names; nothing that worked before changes |

**The numbers** follow those H2 rest takes (`20261230100000_rate_limits.sql`, `20261230110000_console_reads.sql`; H1 has no
migration). If something else came in between, take the next free day at merge time and rename both files
(`migrations.test.ts` fails on a double number). Their order does not matter to each other. Appendices B and D are the
files; C and E are their pgTAP files, `supabase/tests/web_vitals.test.sql` (74 checks) and
`supabase/tests/prepared_pages.test.sql` (229 checks by counting; see section 12).

Rules both keep: row level security on, no policy, all rights on the tables revoked from everybody; every function
`security definer set search_path = ''` with its grants spelled out; a guard at the top; the rollback in the header.

What is kept about people: `web_vitals` nothing at all (its `route` check refuses a creator's name:
`route !~ '^/(u|p|i)/[^*]'`). `prepared_pages` what the team writes about a creator before they have an account, and which
member did it; `prepared_invites` a checksum of an e-mail address. Section 9, question 3 is about how long.

### 4.2 Existing pgTAP files that change

Found by running every candidate against a database with both migrations, and by reading what H2 rest changes in them:

| File | Change | By |
|---|---|---|
| `supabase/tests/ai.test.sql:298-302` | add `linkyo-purge-web-vitals` to the list (after `linkyo-purge-unconfirmed`: it is sorted). Fifteen jobs today, sixteen with H2's `linkyo-purge-rate-limits`, so the text says "seventeen … jobs in all" | ground |
| `supabase/tests/team_mfa.test.sql:183-186` | add `admin_prepared_delete` to the list (after `admin_delete_customer`: it is sorted), "seventeen" | ground |
| the same, `step_calls` below it | add `('admin_prepared_delete(null)')` | ground |

### 4.3 What the site does while the hosted project has not run them

| Missing | What happens |
|---|---|
| `web_vitals.sql` | With the switch off (today): nothing is sent. With the switch on by mistake: reports are dropped in silence, the panel says "Noch nicht gemessen" |
| `prepared_pages.sql` | `/p/<slug>`: pages of the code as today, everything else 404 as today. Sign-up and the address check: as today. Team area: drafts in this browser, three steps to publish, exactly today's screens and words; pictures go where they go today, because no editor names the new folder. The new route answers 404 `notFound` for a page it cannot read |
| either | No error on any screen, nothing in the log. The launch check (O.7f) says FIX for a migration that is not applied, as for every other |

Both can be applied on any day, in any order, without a deployment: the first request after it finds the functions.
Rolling back `prepared_pages` deletes the team's pages; its header says to download them and to empty `media/prepared/`
first.

---

## 5. Packages

"Ground" first and alone (about a tenth of the work); then four packages side by side, for two or three builders; "close"
last. Every file has one owner. A builder who needs a change in somebody else's file asks its owner.

| Package | Files | Waits for |
|---|---|---|
| **ground** | the two migrations, `supabase/tests/{web_vitals,prepared_pages}.test.sql`, `supabase/tests/{ai,team_mfa}.test.sql`, `src/lib/supabase/database.types.ts` (generated), `src/messages/{de,en,ar}.json` (every word of section 3), `src/features/admin/types.ts` (`server?`, three actions), `src/features/admin/system/sample.ts` (the new job, `17 4 * * *`), `src/features/previews/identity.ts` + test (new), `src/features/previews/move-pictures.ts` + test (new), `e2e/stub/supabase-stub.mjs` (6.3), `src/features/admin/{creators-screen,creator-screen}.test.tsx` + their snapshots (new; only the case of today, 6.2), `docs/SUPABASE_SETUP.md` | H1 "dashboard" and H2 rest merged |
| **vitals** | `src/features/vitals/**` (new), `src/features/analytics/server/collect.ts` + `collect.test.ts`, `src/app/[locale]/layout.tsx`, `src/app/u/[username]/layout.tsx`, `src/features/errors/error-screen.tsx`, `src/lib/flags.ts` + `flags.test.ts`, `turbo.json`, `.env.example`, `.github/workflows/ci.yml`, `apps/web/scripts/{build-production-shape,check-production-shape-forced}.mjs`, `e2e/production-shape.spec.ts`, `src/app/[locale]/admin/(shell)/analytics/page.tsx`, `src/features/admin/analytics-screen.tsx` + test (new), `src/features/admin/loading-times.tsx`, `loading-times-answer.ts` + tests (new), `e2e/analytics-real.spec.ts`, `e2e/vitals-real.spec.ts` (new), `docs/drafts/datenschutz-ladezeiten.md` (new) | ground; H1 "creator" |
| **prepared-server** | `src/features/previews/server/{load,claim-anywhere,pictures}.ts` + tests (new), the six files under `src/app/[locale]/p/[slug]/` named in 2.2, `src/features/documents/serve.ts` + test, `src/app/api/auth/{code,verify,confirm,password}/route.ts` + tests (`code/route.test.ts` is new, the others exist), `src/app/api/username/route.ts` + test, `src/features/account/server/first-site.ts` + test (new), `src/app/api/admin/prepared/route.ts` + test, `src/app/api/admin/second-step.test.ts`, `e2e/prepared-pages-app.spec.ts` (new, stub) | ground |
| **prepared-console** | `src/features/admin/prepared/**` + tests (new), `src/features/admin/{session,data,store,creators-screen,creator-screen,preview-screen,overview-screen,activity-screen}.ts(x)`, their tests (`session`, `overview-screen`, `activity-screen` exist; `data`, `store`, `preview-screen` are new; the two of ground go on from there), `e2e/admin-hosted-app.spec.ts`, `e2e/storage.ts` (new), `e2e/public-page-app.spec.ts` (one import), `e2e/prepared-pages-real.spec.ts` (new) | ground; for the last spec also prepared-server |
| **backups** | `apps/web/scripts/restore-drill.mjs`, `apps/web/scripts/restore-check.sql`, `src/lib/restore-drill.test.ts`, `docs/BACKUPS.md` (all new), root `package.json` (`"db:drill"`) | nothing |
| **close** | the new ADR, the notes in ADR 0016, 0081 and 0085, `docs/DECISIONS/README.md`, `docs/PROGRAMME.md` (status), `docs/COSTS.md` (a link), the four skills | all |

Two builders: A takes ground, vitals, backups, close; B prepared-server, then prepared-console. Three: C takes
prepared-console and starts when ground is in: the shapes it needs are SQL's (appendix D) and the table of the route in
2.2, so it can build against a stand-in of the route until prepared-server is merged.

What ground does first, in this order: (1) run appendix E against appendix D (section 12) and correct the count; (2) draw
the snapshots of 6.2 on the code as it is, before anything else of H3 is in it. Which files H1 and H2 rest change as well,
and what to do about each: **section 13**.

Never touched by any package: every file and block named `chili*`, `atelier`, their sample data,
`features/previews/registry.ts`, `features/legal/**`, `NEXT_PUBLIC_BOOKINGS`, anything hosted.

Root script: `"db:drill": "node apps/web/scripts/restore-drill.mjs"`, run as
`flock /tmp/linkyo-db.lock -c 'pnpm db:drill'`.

---

## 6. Tests

### 6.1 One test for each acceptance line; each fails on today's code

| Programme line | Test | Fails today because |
|---|---|---|
| Web Vitals visible per route | `e2e/vitals-real.spec.ts` @real "a visit shows up in the team's list": opens `/de/preise` and a creator's page, taps once, leaves; as an owner opens `/de/admin/analytics` and finds "/preise" and "Seiten der Creator" with "1 Messung" | there is no script, no table and no panel |
| … for a week; p75 recorded in ADR 0085 | not a test: seven days of live numbers after the owner's switch. "close" writes the empty lines with the date they wait for | the owner's step |
| prepared pages in demo | `e2e/admin.spec.ts:107`, unchanged: the demo keeps its flow | it passes today and must stay so |
| … in real mode | `e2e/prepared-pages-real.spec.ts` @real, the whole way (6.3) | the page would stay in one browser |
| … with pgTAP | `prepared_pages.test.sql` | no table |
| hidden on a production-like build until its migration is applied (SA-7) | `e2e/admin-hosted-app.spec.ts`, new test "without the migration the prepared pages are today's": the stand-in answers `admin_prepared_pages` as a database without it does (PGRST202); the list, the sheet, the three steps and `phase1` are there, no "In Arbeit", no "Veröffentlichen" button, and the function is asked once | the new code path does not exist; written first, it fails on a build that shows the new parts regardless |
| … and Web Vitals | `e2e/production-shape.spec.ts`: "no page carries the loading-time script": `/de`, `/de/preise`, `/de/p/ronja-feldkamp`, `/de/login` have no `"/api/collect"` in their HTML. `check-production-shape-forced.mjs` gets `LINKYO_WEB_VITALS=on` in `FORCED`, and this row must then fail | proves the switch, by the forced run |
| the drill documented with its time | `restore-drill.test.ts`: `docs/BACKUPS.md` exists, names the script and holds a dated line with minutes | no such file |

### 6.2 Units (vitest)

- `features/vitals/script.test.ts`: runs the text of `vitalsScript` in `node:vm` with a small stand-in for the browser
  (the harness that was used here is **appendix G**; turn its lines into cases). Cases: the three values, rounded and sent
  once although two events end the page; the pattern of `/ar/app/orders/x`, `/mira/projekt-1`, `/mira/media-kit`,
  `/de/p/x`; an entry still waiting in the observer is taken; a step to another address ends the measurement and what
  comes later is not counted; GPC, DNT, a background tab, `/checkout`, `/termin`, `/p/<slug>/termin`, a paused page, an
  address nobody has (`/de/mira`: `data-missing` stands on the page) and a browser that measures nothing send nothing; the
  third worst of 120 interactions; the request's options; the text holds no `</script`, no back-tick and no backslash; at
  most 1,300 B gzip. One more case draws `NotFoundScreen` and finds `data-missing` in it.
- `features/vitals/routes.test.ts`, `report.test.ts`: section 2.1. Made-up names, `/u/mira`, wrong steps, negative
  numbers, strings, arrays, more than the limit: `null`.
- `features/vitals/server/receive.test.ts`: the call's arguments hold no address and no browser string; a missing function
  is silent; an error logs its code only; the 31st in a minute is not stored.
- `collect.test.ts`: the four combinations of the two switches; with counting off and measuring on a view is not counted;
  the old cases unchanged; always 204.
- `flags.test.ts`: the same tests as for `LINKYO_ANALYTICS` (`:160-192`): exactly `on`, only with real accounts, in
  `turbo.json` and `.env.example`, not in `vercel.json`, not in the production shape's job, in `FORCED`.
- `loading-times-answer.test.ts`, `loading-times.test.tsx` (de and ar): order, ratings at and beside each limit, 19 and 20
  measurements, a missing metric, an unknown route shown as an address in `<bdi>`, more than eight, the four states.
- `features/previews/identity.test.ts`: every language gets address and badge; a document that says `verified: true` under a
  column that says no comes out `false`; nothing else changes. `features/admin/store.test.ts`: `exportPrepared` writes the
  same file as before; `rekey` and `forget`.
- `features/previews/move-pictures.test.ts`: copies and rewrites, one copy for a path that stands in three languages;
  `copyVerdict` for `status` 409 and 404, for HTTP 400 with `statusCode` "409" and "404", and `failed` for 403, 429, 500, a
  timeout and an error without either field; `gone` and `left` keep the address; foreign and bundled pictures and a path
  with `..` untouched.
- `features/previews/server/load.test.ts`: a slug of the code never asks (the client is a function that throws); every
  slug of `PREVIEWS` answers exactly `previewPage`; missing function → `null`; other error → throws; hidden blocks and
  foreign pictures are gone; `invited` without hashes; the badge and the address come from the answer's columns: on with a
  document that says no, off with a document that says yes.
- `claim-anywhere.test.ts`: the code's answer wins; match, mismatch, reserved, none; missing → none; error, an aborted
  signal and an unreadable match → unanswered; the call holds a hash and never the address.
- `pictures.test.ts` (the server's): one refused copy (403, 429) → `null` and nothing is published.
- `api/username/route.test.ts`: a name that is taken, a reserved one and a free one each ask **both** functions; `reserved` of
  either side → `usernameTaken`; `prepared_claim` without an answer → 502 only when the name would be `ok`; missing → as today.
- `api/admin/prepared/route.test.ts`: every cell of the table in 2.2; without `pages.publish` no file is copied; the pages
  handed to `admin_prepared_publish` carry the row's address and badge, not the document's; the refreshed addresses;
  delete queues the folder when Storage fails; `GET` names every link of the code, an example's and an alias's too.
  `second-step.test.ts`: three rows.
- `first-site.test.ts` and the three auth routes: `false` writes nothing and answers like a failed read.
- `features/admin/prepared/{answers,ending,saver,store,actions,import}.test.ts`: two quick changes make one request; a second
  editor's save gives `conflict` and sends nothing more; `failed` and `retry`; `settled`; the answer of a save that was
  dropped changes nothing; a light page is never written; a refresh does not replace unsaved work; the badge's new version
  is what the next save starts from; `status: "draft"` in a save's answer ends "Bereit" in the store; `rekey` moves a draft
  made here and leaves a copy of a page of the code; `withEnding` stays within 64 characters. An import: removes the local
  draft and its originals only after the answer, keeps an original another draft uses, takes a new ending for a link the
  team or the code has and copies the pictures into that folder, stops at a picture that does not upload, keeps the
  address of one it may not read.
- `creators-screen.test.tsx`, `creator-screen.test.tsx` (new; `renderToStaticMarkup` with the hooks replaced, as
  `overview-screen.test.tsx` does): **ground** draws the list, the sheet's fields and the Settings tab of one browser draft and
  of one copy of a page of the code on today's code, as an owner, and keeps them as snapshots; with `prepared: "device"` they must stay
  exactly that. prepared-console adds: one device draft and one team page that had the same link, both in the list; a link
  of an example is refused in the sheet; `phase1` is there with `"device"` and gone with `"team"`; the states of the publish
  panel; the line `draftAgain`; an editor sees no e-mail field.
- **Typed and pressed at once** (`actions.test.ts` with the real `saver`): a change, then `useStored`'s function before 400 ms
  are over: one save, then the publish with the version that save answered. A change, then "Neueste Fassung laden" before
  400 ms are over: `write` is called by the closing editor and nothing is sent.
- `restore-drill.test.ts`: `compareLines`, `summary`, that the script's text names no host but `127.0.0.1` and reads no
  `.env`, and that the two statements about the jobs in `docs/BACKUPS.md` are the ones the script runs.
- `messages` parity, `console-words`, `system/words.test.ts`, `groups.test.ts` and `migrations.test.ts` run as they are;
  they check the new words, the job's name, the new actions and the numbers.

### 6.3 End to end

- **`prepared-pages-real.spec.ts`** (@real, desktop and phone, own accounts from `real.ts`/`team-mfa.ts`): an owner makes a
  page with an invite; `/de/p/<slug>` is 404; the editor's change is in the database after the save line says
  "Gespeichert"; a picture it uploads lies below `prepared/<slug>/`; a second session (an admin) sees the page, changes it,
  and the first one gets the conflict line, types on, loads the newest version within 400 ms, and the second one's change is
  still there; the badge on, "Bereit", then a word typed and "Veröffentlichen" pressed at once; `/de/p/<slug>` answers 200,
  `noindex`, with that word, the badge's sentence and the picture, its card picture 200; the address changed under "Creator"
  and published again stands on the page; a later change is not online; another address with the invite link is refused;
  the invited address signs up and finds the page as its own, its pictures below its own folder; "Offline nehmen" → 404;
  delete asks for the code, then row and invites are gone, the picture's address below `prepared/` answers "gone" (the
  helper `storageGone` of `public-page-app.spec.ts:45-52`, moved to `e2e/storage.ts`), and the creator's own page still
  shows its pictures. An editor changes a page that is "Bereit": it says "Entwurf" and the line `draftAgain`.
  Test addresses end in `@example.com`; everything it made is removed at the end.
- The same file: import of three drafts (one with a data picture, one with a link the team already has, one with a link of an
  example), all three in "In Arbeit" with their pictures below their own folder; and an editor without the invite field and
  the publish button.
- **The stand-in** (`e2e/stub/supabase-stub.mjs`, package ground, before any other package calls a new function). It answers a
  function it does not know with `null` and 200 (`:214`), which our readers rightly take for a failed read; so the names of
  all thirteen functions of `prepared_pages.sql` a caller may use join the list `state.missing` starts with and goes back to
  after a reset (H2 rest's six are in it already): PGRST202, a database without the migration. A test may seed
  `prepared: { "<slug>": <answer of prepared_page> }`; then `prepared_page` and `prepared_claim` leave that list and answer
  from it (`prepared_claim`: `none` unless the test seeds `claim` with an answer).
- **`prepared-pages-app.spec.ts`** (stub, E2E_STUB=1). Not seeded: an unknown slug is 404 and a sign-up goes on. Seeded: the
  page shows, `noindex`, in its language, 404 in another. A page of the code asks nothing: `GET /__stub/calls` answers the
  names of all calls so far, and `prepared_page` is not among them.
- **`vitals-real.spec.ts`** (@real, needs `LINKYO_WEB_VITALS=on` in the build and the server; skips otherwise): 6.1's test;
  the request has no cookie and exactly the keys `t`, `p` and of `l`, `i`, `c`; nothing in cookies, `localStorage`,
  `sessionStorage`; a page with GPC sends nothing; a paused page, `/b/<key>` and an address nobody has (`/de/mira`) send
  nothing; the table holds no name of the creator.
- **axe** (SA-3) and screenshots (SA-2: 320, 360, 390, 768, 1024, 1440, 1920; de, en, ar; light and dark) of: the
  loading-times panel (ready, empty, failed), the list with three parts, the editor with each save line, the publish
  panel's four states, invites, the import. Forced colours (SA-4) for the status control and the ratings: each has its
  word.

### 6.4 Existing specs that change, and why

| File | Change | Why |
|---|---|---|
| `e2e/analytics-real.spec.ts:168, 206, 248-256` | count only posts whose body has no `"t":"w"`; count the counter's copies in the HTML by `"auxclick"`, a word only its script has, instead of `"/api/collect"` (the test divides by how often the word stands in the script, so the sum stays right) | with the new switch on in CI a second script and a second request exist |
| the same, `:292, :304-323` (counter off) | the same filter, and "no `/api/collect` in the HTML" only without `LINKYO_WEB_VITALS` | the two switches are independent |
| `e2e/production-shape.spec.ts`, `check-production-shape-forced.mjs` | one row, one forced setting | 6.1 |
| `supabase/tests/ai.test.sql`, `team_mfa.test.sql` | section 4.2 | new job, new function with a fresh code |
| `features/admin/activity-screen.test.tsx`, `overview-screen.test.tsx` | the notes depend on `prepared` | 2.3 |
| `e2e/public-page-app.spec.ts:45-52` | `storageGone` moves to `e2e/storage.ts` (new) and is imported; both files belong to prepared-console | the new real spec asks the same |

Unchanged, because the stub and demo builds leave the switch off: `stub-app.spec.ts`, `portfolio-perf-app.spec.ts`,
`visibility-app.spec.ts`, `chili-page-app.spec.ts`. Unchanged for the prepared pages: `admin.spec.ts`, `admin-phone-app`,
`admin-polish-app` and `console-tabs-app` run on the demo build, where the list is never asked; `admin-hosted-app`,
`admin-team-failures-app` and `claim-stub-app` meet the stand-in, where the functions are missing until a test seeds
`prepared`, so they keep testing what the hosted site shows today.

---

## 7. Budgets

Basis for "today": the build of D6's snapshot measured for H1 on 2026-12-23 (page code, first loads, HTML), and the
published build in `/home/user/link-prod/apps/web/.next` for the HTML simulation (the script put into both places where
the page carries it, then gzip level 9; it gave +2,439 for `/de`, and the lines added to the script since then are worth
about 40 B more). "After" is an estimate until a builder has measured it.

| What | Today | After | Limit |
|---|---|---|---|
| Page code of `/u/[username]` | 32,096 B | the same (inline scripts and server code cost none) | 32,100 today; H1 brings the page to about 23,300 and the limit to 100 B above what it measures: H3 may add nothing |
| Page code of `/p/[slug]` | 34,974 B | the same; **no client import may be added** | 35,000; with H1 also its measured value + 3,000, which is meant for Chili's page and not for us |
| HTML of `/de`, gzip, switch off (production) | 56,039 B | the same bytes | 60,000 |
| HTML of `/de`, switch on | 56,039 B | about 58,520 (+2,480: the script stands there twice, as the element and in React's data) | 60,000 |
| HTML of `/de/preise`, switch on | 31,988 B | about 34,380 | 60,000 |
| HTML of `/de/p/chilimassage`, switch on | 47,051 B | about 49,580, as every `/p` page | none |
| HTML of a creator page, switch on | | about +1.3 KB for each copy | none |
| First load of `/app` | 335,563 B | the same: nothing of the console is in it (`live.ts` and `types.ts` are; add no code there) | 335,500, already over; H1 brings it to about 296,000 and the limit after it |
| First load of `/admin/creators/[slug]` | 670,773 B | at most +8 KB | none today; a ratchet of H1 (measured + 2 %) if it has one by then |
| First load of `/admin/creators` | 480.0 KB; about 318 (1,020 uncompressed) after H1 | at most +3 KB gzip, +9 KB uncompressed (`prepared/{store,saver,actions,ending}.ts`, `device-drafts.tsx`) | H1's list limit: 1,000,000 B uncompressed, or its measured value + 1 % |
| First load of the other screens of the team area | | at most +1.5 KB gzip, +5 KB uncompressed: `session.tsx` imports `prepared/store.ts` and nothing else of the folder | the same |
| First load of `/admin/analytics` | 389,870 B | at most +4 KB | the same |
| Script requests, cookies, third parties on creator pages | 0 new | 0 new; one request to ourselves when leaving, switch on | — |

What keeps the team area inside H1's limits: `answers.ts` (zod) and `import.ts` (it brings the picture code) are loaded with
`import()` when they are needed, never with the screen; the panels come with the editor only. If `/admin/creators` still
misses its limit, the sheet "Neue Creator-Seite" moves into a file of its own that is loaded on the first click on "Neue
Seite" (`lazy`, as H1 does with its sheets). The limit is not raised.

If H1 leaves less than 2,600 B between `/de` and its limit, the switch must not be turned on before the budget is decided
again: CI measures the budget on the real build with the switch on, so it says so by itself.

Function calls: one more per opened page. At Linkyo's traffic this is far below what the Vercel plan includes; at about
30,000 opened pages a day somebody should look again (section 11, sampling).

---

## 8. Gates

In this order, each package its own part, "close" all of them, with real numbers in the report:

1. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @linkyo/blocks test`, `pnpm --filter @linkyo/tokens test`.
2. `flock /tmp/linkyo-db.lock -c 'pnpm db:reset && pnpm db:lint && pnpm db:test && pnpm db:types && git diff --exit-code apps/web/src/lib/supabase/database.types.ts'`.
   Once, on the local stack: the rollback of each header, then the migration again; and the two in the other order.
3. `flock /tmp/linkyo-db.lock -c 'pnpm db:drill'`: equal, 77 checks green, the times into `docs/BACKUPS.md`.
4. Demo build: budgets; `playwright test` desktop and mobile. The picture baselines against a copy of the stored set
   (SA-8): byte-equal, no exception named.
5. Stub build (`E2E_STUB=1`): `prepared-pages-app`, `admin-hosted-app`, `stub-app`, `visibility-app`, `portfolio-perf-app`.
6. Real build with `LINKYO_WEB_VITALS=on`: budgets; the @real suite under the lock, `EMAIL_TRANSPORT=capture`. Then the
   real build without it: `analytics-real.spec.ts` and the Chili page's HTML compared with the build before this phase
   (`cmp`, after build ids and chunk names are taken out): equal.
7. Production shape: all rows green; `check-production-shape-forced.mjs`: the new row fails when forced.
8. No secret in `.next/static`; no e-mail address in `prepared_invites` (the e2e reads the table).
9. H1's guard `features/app/client-zod.test.ts` stays green: no client file of the console reaches zod without `import()`.

`ci.yml`: the job `real-e2e` gets `LINKYO_WEB_VITALS: "on"` beside `NEXT_PUBLIC_ERROR_REPORTS` in its `env` (it covers the
build and Playwright's server). The production-shape job does not. The drill does not run in CI: it needs a second
Postgres container and proves nothing about a commit.

---

## 9. Questions for the owner

Built is always the default; none of the questions stops a builder.

1. **May we measure how fast our pages open, and may this text go into the privacy policy?** Built: everything, switched
   off. Recommendation: yes; have the draft `docs/drafts/datenschutz-ladezeiten.md` checked by a lawyer, together with the
   question whether § 25 TDDDG asks for consent when a page reads the browser's own timing. Then: the text on the site,
   the migration, `LINKYO_WEB_VITALS=on` in Vercel, a new deployment, in this order.
2. **Do you book Supabase Pro (25 US dollars a month)?** It is O.4 of your list and the only way to daily backups; today
   there is no copy of the hosted database at all. Recommendation: yes, before real customers. Then the drill below, once
   now and once every half year.
3. **How long may we keep a prepared page that nobody takes over?** Built: until a team member deletes it, then with all its
   pictures. The pages hold facts and pictures about people who have no account yet, and the privacy policy does not
   mention them. Recommendation: delete after
   six months without a takeover, and ask the lawyer about the information these people must get (Art. 14 GDPR).
4. **When do we apply the two migrations?** Built: the site works without them. Recommendation: together with the other
   waiting ones, in the order of their numbers.

**The owner's drill (needs O.4).** These steps are written from the documented features of Supabase and could not be tried
without the paid plan; whoever does it corrects the page:

1. In the hosted project's SQL editor run `apps/web/scripts/restore-check.sql` and save the result as CSV.
2. Database › Backups: restore the newest daily backup **into a new project** (never over the live one). Note the start.
3. In the new project, before anything else, stop our jobs; otherwise `worker_call` could call the live site. Run
   `select cron.alter_job(jobid, active := false) from cron.job;` and then
   `select count(*) = 0 from cron.job where active;`: it must say `true` (`t`). If it does not, delete the new project at
   once and note what it said. (`update cron.job …` is refused: the editor's role may only read that table.)
4. When it answers, note the time. Run the same query there and compare. Different are only what happened since the
   backup (row counts) and the jobs' `active`.
5. Look at one account, one order and one prepared page. Write date, minutes and differences into `docs/BACKUPS.md`.
6. Delete the new project the same day: it holds real people's data.

Draft of the privacy text (`docs/drafts/datenschutz-ladezeiten.md`; first lines in English as in
`datenschutz-fehlerberichte.md`: a draft, not checked by a lawyer, not on the site, the switch stays off until it is; the
retention list would gain "Ladezeiten: 90 Tage."):

> ## Ladezeiten unserer Seiten
>
> Damit wir merken, wenn unsere Seiten langsam werden, misst Ihr Browser beim Öffnen einer Seite drei Werte: wann der
> größte Inhalt zu sehen war, wie lange die Seite nach einem Tippen oder Klicken brauchte, und wie stark sich ihr Inhalt
> beim Laden verschoben hat. Verlassen Sie die Seite, sendet er diese drei gerundeten Werte einmal an unseren eigenen
> Server. Das gilt für unsere Website, das Dashboard und die Seiten der Creator, nicht für Bezahl- und Terminseiten.
>
> Gespeichert werden nur Zählwerte je Tag: die Art der Seite (zum Beispiel „Seite eines Creators“, nie welche), die
> Geräteart (Smartphone, Tablet oder Computer), der gerundete Wert und wie oft er vorkam. Ihr Konto, Ihre IP-Adresse, die
> Angaben Ihres Browsers und die Adresse der Seite speichern wir dabei nicht. Die IP-Adresse nutzen wir nur kurz im
> Arbeitsspeicher des Servers, um Missbrauch zu begrenzen. Wir setzen dafür keine Cookies und speichern nichts auf Ihrem
> Gerät. Nach 90 Tagen löschen wir die Zählwerte.
>
> Rechtsgrundlage ist unser berechtigtes Interesse an schnellen Seiten (Art. 6 Abs. 1 lit. f DSGVO). Sie können dem
> jederzeit widersprechen (Art. 21 DSGVO), am einfachsten, indem Sie „Do Not Track“ oder „Global Privacy Control“ in Ihrem
> Browser einschalten: Dann misst und sendet er nichts.

---

## 10. Records

- **One new ADR, "next free"**, for the whole phase, in the form of 0128: loading times as an inline script and why not the
  hook; the code's pages first, then the database; the working copy apart from the online version; a page in the database
  decides for itself, so there is no second mode; the drill in a container of its own. It lists the questions of
  section 9 as open.
- **ADR 0016**: status line "phase 1 built (<new ADR>); waits for its migration". **ADR 0081**: an update: the same route
  also takes loading times, with a switch of its own; "nothing else" of the counter stays true. **ADR 0085**: an update with
  an empty table for the seven-day p75 of LCP and INP and what it waits for.
- `docs/SUPABASE_SETUP.md` (ground): the two entries after the last numbered migration, the two rows in the go-live table
  with a check each (`select to_regclass('public.web_vitals') is not null;`,
  `select to_regclass('public.prepared_pages') is not null and to_regprocedure('public.prepared_claim(text,text,text)') is not null;`),
  the job in "Scheduled jobs", `media/prepared/<slug>/` and the policy `media insert prepared` in "Storage buckets", a link
  to `docs/BACKUPS.md`. Today's last numbers are 33 and 22; H2 rest takes 34, 35 and 23, 24; so ours are 36, 37 and 25, 26
  (count again at the merge).
- `docs/PROGRAMME.md`: status of H3 rest, what differs (no hook; no sampling; the drill's owner part open), O-steps for the
  switch and the drill.
- Skills: `linkyo-analytics` (the second kind of report, its rules, "never a name in a route"), `linkyo-team-console`
  (prepared pages: `draft.server` decides; stored first, then the action; the address and the badge are columns; pictures
  below `prepared/<slug>/`; the save line; the panel), `linkyo-supabase` (the two migrations' map lines,
  `pnpm db:drill`), `linkyo-qa-release` (the switch in the real build, the drill as a gate for database changes that
  alter extensions or roles).
- `docs/README`-style indexes that list drafts or scripts, if any exist at that time.

---

## 11. Left out, and why

- **`useReportWebVitals`**: too large and too talkative for creator pages (1.1).
- **Sampling**: not built. The limits per address, the closed list of pages and 20,000 rows a day hold a flood; sampling
  would make a small site's numbers useless. If the calls ever cost too much, one line at the top of the script
  (`if(Math.random()>=…)return;`) is the whole change.
- **TTFB, FCP and the time of day**: nobody asked for them, and every value more is one more that needs a reason.
- **Measuring steps inside the dashboard**: the browser gives no LCP for them.
- **Moving the pages of the code into the database**: they work, some belong to another tool, and their invites are in the
  code's history. New pages go to the database.
- **A mark "taken over by …" on a prepared page**: it would need a link from an account to a page about a person; ask first.
- **History and undo across versions, editing at the same time**: one member at a time, the second one is told.
- **A copy of the Storage files**: no plan of Supabase does it. `docs/BACKUPS.md` says so; a script for it is a phase of
  its own.
- **Restoring the hosted project in CI**: a real backup holds real people.

---

## 12. What was checked, what was not, and the risks

**Run while this was written** (outside every checkout, nothing hosted):

- the inline script of appendix A in `node:vm` with nineteen cases (appendix G) and its sizes; the HTML simulation with a
  version of it that was 32 B shorter (the published build it used is gone by now; the difference was measured apart);
- both migrations and both pgTAP files, **as they were before the review**, in a fresh container of the local stack's
  Postgres 17.11 restored from a dump of the local stack: 74 and 205 checks, all green; the existing files `access`,
  `client_errors`, `system_state`, `activity_page` stay green, `ai` and `team_mfa` need exactly the changes of 4.2;
- the whole drill, twice, with the times above, and the comparison query of appendix F against the local stack, read only
  (604 lines; without a migrations table no error and no migration line).

**Changed after a review and not run yet.** In appendix D: `_create` (`coalesce` around the badge), `_save` (a change by
somebody who may not publish ends "Bereit", and the answer carries the status), `_verify` (raises and answers the version)
and the new Storage policy. In appendix E: the sections 9 and 10 with 24 checks, so 229 by counting. The bodies of the four
functions were only parsed. In 2.4: the step that stops the jobs in the copy (that `postgres` may call `cron.alter_job` and
may not update the table was read from the rights of the local stack). **The builder of "ground" runs appendix E against
appendix D before anything else, and corrects the number of checks here and in 4.1 if it differs.** Should a check fail,
the text of section 2 decides what is right, not the SQL.

**Not run**: no build, no browser, no unit test of the repository, no type check of the TypeScript in this contract. What
Storage answers for `copy` ("exists already", "not there") was read in storage-js 2.119.0 and in an existing e2e, for one of
the two only; that is why both fields are asked. The dashboard steps in section 9 are from documentation, not from a paid
project. The Arabic words were not read by a native speaker.

| Risk | What holds it |
|---|---|
| The script breaks a page | everything that can throw is inside `try`, it touches no element and adds no global; `script.test.ts`; the switch |
| `/de` grows over its HTML budget with the switch on | CI measures that build; about 1.5 KB would be left |
| A page of the code changes by accident | `load.test.ts` over every slug, `cmp` of the Chili page's HTML, the picture baselines |
| A database failure turns a creator's prepared page into "not found" | only "function is missing" and an empty answer are "not found"; everything else throws and the last copy stays |
| Two members overwrite each other | the version in every save; `read` and `write` (2.3); the test with two sessions |
| The last words typed are missing online | `useStored` before every action; the test that types and publishes at once |
| A badge or an address nobody approved goes online | the columns decide (`withIdentity`), at publish and again when the page is shown; pgTAP section 9 |
| A light list entry is saved over a whole page | `whole: false` is never written; its own test |
| A picture is lost | the copy at publish and at takeover stops everything when one copy fails; only "not there" lets it pass. New pictures never lie in a member's folder |
| A picture of a page imported from another member's device lies in that member's folder until the page is published | the server copies it at publish; if that account is deleted before, the picture is lost. Accepted, written into the skill |
| Somebody makes a page under the link of a deleted one while its folder still waits for deletion | the random ending of new links; the queue is emptied by the next upkeep run |
| H1 or H2 rest changes the same lines | section 13; quoted code counts, not line numbers |
| Somebody guesses a prepared page's link | the random ending of new links; pages stay `noindex` |

---

## 13. Beside the other phases

Order: H1, H2 rest, H3 rest, with as much side by side as possible. H1's and H2's contracts are `H1-BUILD-SPEC.md` (section 7
lists its packages) and `H2-BUILD-SPEC.md` (section 4). What can start when:

| Package of H3 | May start when these are merged | Why |
|---|---|---|
| **backups** | nothing: today | it shares no file with anybody but the root `package.json` (one new line) |
| **ground** | H1 "base" and "dashboard", H2 "base", "console" and "limits" | types, words, the stand-in, `ai.test.sql`, and the snapshots of "today" must be of the screens those phases leave |
| **vitals** | ground, H1 "creator", H2 "policy" and "console" | the `/u` layout, the production-shape spec, the Analytics screen |
| **prepared-server** | ground | "limits" has changed the sign-in routes before (ground waits for it) |
| **prepared-console** | ground, H2 "policy" | `creators-screen.tsx` |
| **close** | all of H3; after H1's and H2's "close" | docs and skills are written by one phase at a time |

If a builder is free earlier, these parts have no neighbour and can be written before ground: `features/vitals/**`,
`features/previews/{identity,move-pictures}.ts`, `features/admin/prepared/{saver,ending,answers}.ts`,
`loading-times-answer.ts`, all with their tests, on a branch of their own that is merged after ground.

**Every file two phases change.** The later one rebases; nobody edits on a branch of another phase.

| File | H1 | H2 rest | H3 rest | Rule |
|---|---|---|---|---|
| `src/messages/{de,en,ar}.json` | — | base | ground | both sides stay. H3 only adds keys: new objects `admin.analytics.vitals`, `admin.creator.save`, single keys beside today's; no text of H2 is touched |
| `src/lib/supabase/database.types.ts` | — | base | ground | never merged by hand: `pnpm db:types` after the merge |
| `supabase/migrations/` | — | `20261230100000`, `20261230110000` | `20261231100000`, `20261231110000` | taken numbers move H3's, never H2's |
| `supabase/tests/ai.test.sql` | — | limits (`linkyo-purge-rate-limits`) | ground (`linkyo-purge-web-vitals`) | both names stay, sorted; seventeen jobs |
| `e2e/stub/supabase-stub.mjs` | — | console (`state.missing` starts with six names; `answers`) | ground | the same start list, thirteen names more, used at the start and after a reset; `prepared` is a seed of its own |
| `e2e/admin-hosted-app.spec.ts` | — | console | prepared-console | H3 adds one test at the end |
| `e2e/production-shape.spec.ts` | — | policy (two rows) | vitals | H3 adds one row |
| `src/app/api/auth/{code,verify,password}/route.ts` | — | limits (the limit at the top) | prepared-server (`findPrepared` → `findPreparedAnywhere`; the answer of `ensureFirstSite`) | different lines of the same function: H2's checks stay first. No limit of H2 is counted twice |
| `src/features/admin/session.tsx` | dashboard (`refreshLive()` → `readTeamFor(account.id)`, `:77`) | — | prepared-console (`:95-102`) | different lines |
| `src/features/admin/live.ts` | dashboard | — | — | H3 changes nothing here: its store is `prepared/store.ts` and only uses `withTeam`, `liveStore` |
| `src/features/admin/creators-screen.tsx` | dashboard (`isEmail`, `isUsernameFormat`, `useOwnerPictureSrc`, `plain-screen`) | policy (one picture's props) | prepared-console | keep what they put there; new code uses `isEmail` and `isUsernameFormat`, never `z.email()` |
| `src/features/admin/creator-screen.tsx` | dashboard (the same; the kit's sheets load late) | — | prepared-console | the same. `profileSchema` is no longer there for the address check |
| `src/features/admin/{overview,activity,preview,analytics}-screen.tsx` | dashboard (imports) | console (`overview`, `analytics`: what they ask) | prepared-console (`overview`, `activity`, `preview`), vitals (`analytics`: one panel) | H3 adds; it changes no reading of customers |
| `src/features/admin/{session,activity-screen,overview-screen}.test.tsx` | dashboard (paths of modules) | console (`overview-screen`) | prepared-console | add cases, keep their replaced modules |
| `src/app/u/[username]/layout.tsx` | creator (`creator.css`) | — | vitals (one line beside the counter's) | different lines; the script's file has no class names, so H1's test about `@source` lines stays green |
| `features/account/**` | public (the sign-up, the browser's store) | limits (the browser's store) | prepared-server (`server/first-site.ts` alone) | neither H1 nor H2 changes `first-site.ts` or `media-migrate.ts`; tell their builders that the first one is taken |
| `packages/blocks`, `lib/is-email.ts`, `lib/client-closure.ts` | base | limits (`form.ts` uses it) | — | H3 only imports |
| `apps/web/scripts/check-route-budgets.mjs` | base, close | limits | — | H3 changes no limit; it reports numbers |
| `docs/**`, `.claude/skills/**`, ADR numbers | close | close | close, ground (`SUPABASE_SETUP.md`) | each phase after the other; the next free ADR number at the merge; entries 34, 35 and rows 23, 24 are H2's |

Files that look shared and are not: `app/[locale]/layout.tsx`, `lib/flags.ts`, `turbo.json`, `.env.example`, `ci.yml`,
`features/analytics/server/collect.ts`, the two production-shape **scripts**, `app/api/auth/confirm/route.ts`,
`app/api/username/route.ts`, `features/errors/**` and `app/[locale]/p/**` are changed by H3 alone.

What the other phases build and H3 must keep true: H2's policy allows the inline script and its request as they are (`'self'`,
`'unsafe-inline'`); H1's guard about zod (2.3, `answers.ts`); H1's one reading of the team (`readTeamFor`): H3 asks for the
prepared pages only on screens that show them, never in the gate; H1's page-code limits (section 7).

What to know if the order changes: H3 without H1 works (use `z.email()` and `profileSchema.shape.username` as the file does
then, and keep `answers.ts` loaded late all the same). H3 without H2 rest works too, with sixteen jobs and the stand-in's
start list made here.

---

## Appendix A: the loading-time script (`features/vitals/script.ts`)

The text of the template literal, in front of `(${own});`. Run as shown.

```js
(function(own){
var doc=document,nav=navigator,Observer=window.PerformanceObserver,start=location.pathname;
var parts=start.split("/").slice(own?1:2).filter(Boolean),known=Observer&&Observer.supportedEntryTypes||[];
if(nav.globalPrivacyControl===true||nav.doNotTrack==="1"||doc.visibilityState!=="visible")return;
if(!own&&parts[0]==="checkout"||parts.indexOf("termin",own)>-1)return;
var route=(own?"/u/":"/")+parts.map(function(part,at){return part==="media-kit"||!own&&(!at||at<2&&/^(app|admin)$/.test(parts[0]))?part:"*"}).join("/");
var lcp=-1,slow={},met=false,moves=false,cls=0,shift=0,first=0,last=0,watched=[],sent=false,closing=false;
function watch(type,take,least){
if(known.indexOf(type)<0)return false;
try{var one=new Observer(function(list){list.getEntries().forEach(take)});
one.observe({type:type,buffered:true,durationThreshold:least});watched.push([one,take]);return true}catch(e){return false}
}
function away(){if(location.pathname!==start)send();return sent&&!closing}
function paint(entry){if(!away())lcp=entry.startTime}
function act(entry){if(!away()&&entry.interactionId){met=true;slow[entry.interactionId]=Math.max(slow[entry.interactionId]||0,entry.duration)}}
function move(entry){
if(away()||entry.hadRecentInput)return;
if(entry.startTime-last>1e3||entry.startTime-first>5e3){shift=0;first=entry.startTime}
last=entry.startTime;shift+=entry.value;cls=Math.max(cls,shift);
}
function step(value,by,most){return Math.min(Math.round(value/by),most/by)*by}
function send(){
if(sent)return;
sent=closing=true;
watched.forEach(function(one){if(location.pathname===start)one[0].takeRecords().forEach(one[1]);one[0].disconnect()});
closing=false;
if(doc.querySelector("[data-paused],[data-missing]"))return;
var event={t:"w",p:route},times=Object.keys(slow).map(function(id){return slow[id]}).sort(function(a,b){return b-a});
if(lcp>=0)event.l=step(lcp,100,1e4);
if(met)event.i=step(times[Math.min(times.length-1,Math.floor((performance.interactionCount||times.length)/50))],25,1e3);
if(moves)event.c=step(cls*100,1,50);
if(Object.keys(event).length<3)return;
try{fetch("/api/collect",{method:"POST",body:JSON.stringify(event),keepalive:true,credentials:"omit",referrerPolicy:"origin"}).catch(function(){})}catch(e){}
}
watch("largest-contentful-paint",paint);
if(watch("event",act,40))watch("first-input",act);
moves=watch("layout-shift",move);
doc.addEventListener("visibilitychange",function(){if(doc.visibilityState==="hidden")send()});
addEventListener("pagehide",send);
})
```

---

## Appendix B: `supabase/migrations/20261231100000_web_vitals.sql`

The whole file. If the number is taken by then: the next free one (4.1).

```sql
-- How fast Linkyo's pages open for real visitors (Web Vitals, programme H3.2). While LINKYO_WEB_VITALS is on, a page
-- sends one short report when it is left; the server rounds it and calls web_vitals_record().
--
-- What is kept: per Berlin day, kind of page, device class, metric and rounded value one number, how often it was
-- measured. Never an account, a creator's page name, an IP address, a browser string, a full address, a visit of its own
-- or a cookie.
--
-- New: the table web_vitals (row level security, no policy, functions only); web_vitals_record(report) and
-- web_vitals_purge() for the server; admin_web_vitals(days) for the team (analytics.view); the cron job
-- 'linkyo-purge-web-vitals' (daily 04:17 UTC, days 90 days ago and older). Changes nothing that exists.
--
-- Tests: supabase/tests/web_vitals.test.sql; ai.test.sql knows the job. Hosted: docs/SUPABASE_SETUP.md. Never apply it
-- to the hosted project without the founder's go-ahead. The app behaves without it (missingInDatabase).
--
-- Rollback:
--   select cron.unschedule('linkyo-purge-web-vitals');
--   drop function public.web_vitals_record(jsonb), public.web_vitals_purge(), public.admin_web_vitals(integer);
--   drop table public.web_vitals;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null then
    raise exception 'web_vitals needs 20261119100200_team.sql first (public.require_permission)';
  end if;
  if to_regprocedure('public.berlin_today()') is null then
    raise exception 'web_vitals needs 20261123100300_ai.sql first (public.berlin_today)';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'web_vitals needs pg_cron (schema cron)';
  end if;
  if to_regclass('public.web_vitals') is not null then
    raise exception 'web_vitals: public.web_vitals exists already';
  end if;
end;
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
create table public.web_vitals (
  day date not null,
  -- A kind of page, never a page: names and numbers are "*" ("/u/*", "/app/orders/*").
  route text not null constraint web_vitals_route check (
    char_length(route) <= 40 and route ~ '^/([a-z][a-z-]{0,24}(/([a-z][a-z-]{0,24}|[*])){0,2})?$'
    and route !~ '^/(u|p|i)/[^*]'),
  device text not null constraint web_vitals_device check (device in ('mobile', 'tablet', 'desktop')),
  metric text not null constraint web_vitals_metric check (metric in ('lcp', 'inp', 'cls')),
  -- Rounded: lcp in steps of 100 ms up to 10 s, inp in steps of 25 ms up to 1 s, cls in hundredths up to 0.5.
  value integer not null,
  samples bigint not null default 1 constraint web_vitals_samples check (samples >= 1),
  primary key (day, route, device, metric, value),
  constraint web_vitals_value check (case metric
    when 'lcp' then value between 0 and 10000 and value % 100 = 0
    when 'inp' then value between 0 and 1000 and value % 25 = 0
    else value between 0 and 50 end)
);
comment on table public.web_vitals is 'How fast kinds of pages open: counts per Berlin day, kind of page, device class and rounded value, 90 days. Nothing about a visitor or a creator.';

alter table public.web_vitals enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.web_vitals from public, anon, authenticated, service_role;

/**
 * One page left, as the app server checked and rounded it (service only): { route, device, lcp?, inp?, cls? }. Answers
 * 'stored', 'capped' (20,000 different rows today: only known ones count on) or 'invalid' (nothing written).
 */
create function public.web_vitals_record(report jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
  capped boolean;
begin
  if jsonb_typeof(report) is distinct from 'object' or not (report ?| array['lcp', 'inp', 'cls']) then
    return 'invalid';
  end if;
  -- Not exact under parallel calls, and it need not be: a few rows more are no harm.
  capped := (select count(*) from public.web_vitals v where v.day = today) >= 20000;
  -- One statement in one order, so two reports never wait for each other.
  insert into public.web_vitals as v (day, route, device, metric, value)
  select today, report ->> 'route', report ->> 'device', m.metric, (report ->> m.metric)::integer
  from unnest(array['cls', 'inp', 'lcp']) as m(metric)
  where report ? m.metric
    and (not capped or exists (
      select 1 from public.web_vitals k
      where k.day = today and k.route = report ->> 'route' and k.device = report ->> 'device'
        and k.metric = m.metric and k.value = (report ->> m.metric)::integer))
  order by m.metric
  on conflict (day, route, device, metric, value) do update set samples = v.samples + 1;
  return case when capped then 'capped' else 'stored' end;
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    return 'invalid';
end;
$$;
revoke execute on function public.web_vitals_record(jsonb) from public, anon, authenticated;
grant execute on function public.web_vitals_record(jsonb) to service_role;

/** Deletes the days of 90 days ago and older (Berlin days). */
create function public.web_vitals_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.web_vitals where day <= public.berlin_today() - 90;
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.web_vitals_purge() from public, anon, authenticated;
grant execute on function public.web_vitals_purge() to service_role;

select cron.schedule('linkyo-purge-web-vitals', '17 4 * * *', 'select public.web_vitals_purge()');

/**
 * The last days (Berlin, today included) for the team: { from, to, rows: [{ route, device, metric, p75, samples }] }.
 * `device` is a class or 'all'; p75 is the rounded value that three of four measurements stay under or meet, in the
 * table's units.
 */
create function public.admin_web_vitals(days integer default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := public.berlin_today();
begin
  perform public.require_permission('analytics.view');
  if days is null or days < 1 or days > 90 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  return (
    with counted as (
      select v.route, d.device, v.metric, v.value, sum(v.samples) as n
      from public.web_vitals v
      cross join lateral (values (v.device), ('all')) as d(device)
      where v.day > today - days
      group by v.route, d.device, v.metric, v.value
    ), placed as (
      select c.*, sum(c.n) over (partition by c.route, c.device, c.metric order by c.value) as upto,
        sum(c.n) over (partition by c.route, c.device, c.metric) as total
      from counted c
    ), answered as (
      select p.route, p.device, p.metric, min(p.value) filter (where p.upto >= 0.75 * p.total) as p75, max(p.total) as samples
      from placed p
      group by p.route, p.device, p.metric
    )
    select jsonb_build_object('from', today - days + 1, 'to', today, 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'route', a.route, 'device', a.device, 'metric', a.metric, 'p75', a.p75, 'samples', a.samples)
      order by a.route, a.device, a.metric), '[]'::jsonb))
    from answered a);
end;
$$;
revoke execute on function public.admin_web_vitals(integer) from public, anon;
grant execute on function public.admin_web_vitals(integer) to authenticated;
```

---

## Appendix C: `supabase/tests/web_vitals.test.sql`

The whole file; 74 checks.

```sql
-- How fast pages open (web_vitals). One rolled-back transaction, so now() stands still.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.web_vitals;
delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
  select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'authenticated', 'authenticated', 'wv-' || who || '@example.com', jsonb_build_object('username', 'wv-' || who)
  from (values ('c1', 'owner'), ('a1', 'admin'), ('e1', 'editor'), ('d1', 'viewer'), ('b1', 'creator')) x(n, who);
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u where u.email ~ '^wv-(owner|admin|editor|viewer)@';
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'wv-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.say(changes jsonb) returns text language sql as $$
  select public.web_vitals_record('{"route": "/preise", "device": "mobile"}'::jsonb || changes);
$$;

-- ── 1–2 Shape and rights ────────────────────────────────────────────────────────────────────
select columns_are('public', 'web_vitals', array['day', 'route', 'device', 'metric', 'value', 'samples'], '1 the six columns');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.web_vitals'::regclass)
  and not exists (select 1 from pg_policy where polrelid = 'public.web_vitals'::regclass), '1 RLS on, no policy');
select ok(not has_table_privilege(r, 'public.web_vitals', p), '1 ' || r || ' may not ' || p)
  from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p;
select ok(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('authenticated', f, 'execute'), '2 the server only: ' || f)
  from unnest(array['public.web_vitals_record(jsonb)', 'public.web_vitals_purge()']) f;
select ok(has_function_privilege('authenticated', 'public.admin_web_vitals(integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_web_vitals(integer)', 'execute'), '2 admin_web_vitals for signed-in accounts');
select ok(bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)) and count(*) = 3, '2 security definer, empty search_path')
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('web_vitals_record', 'web_vitals_purge', 'admin_web_vitals');

-- ── 3–5 Recording ───────────────────────────────────────────────────────────────────────────
select is(pg_temp.say('{"lcp": 1200, "inp": 100, "cls": 2}'), 'stored', '3 three metrics');
select is(pg_temp.say('{"lcp": 1200}'), 'stored', '3 the same value once more');
select results_eq('select metric, value, samples from public.web_vitals order by metric', $$ values ('cls', 2, 1::bigint), ('inp', 100, 1::bigint), ('lcp', 1200, 2::bigint) $$, '3 counted, never listed');
select is(pg_temp.say(c), 'invalid', '4 refused: ' || c::text)
  from unnest(array['{}', '{"lcp": 1250}', '{"lcp": 10100}', '{"lcp": -100}', '{"lcp": "x"}', '{"lcp": 12.5}', '{"lcp": null}', '{"lcp": 99999999999}', '{"inp": 30}', '{"inp": 1025}',
    '{"cls": 51}', '{"lcp": 100, "device": "tv"}', '{"lcp": 100, "device": null}', '{"lcp": 100, "route": null}', '{"lcp": 100, "route": "/u/mira"}', '{"lcp": 100, "route": "/p/ronja-feldkamp"}',
    '{"lcp": 100, "route": "/i/abc"}', '{"lcp": 100, "route": "/Preise"}', '{"lcp": 100, "route": "/app/orders/3f2a"}', '{"lcp": 100, "route": "/preise?x=1"}', '{"lcp": 100, "route": "preise"}']::jsonb[]) c;
select is(public.web_vitals_record('[]'), 'invalid', '4 refused: no object');
select is(public.web_vitals_record(null), 'invalid', '4 refused: null');
select is((select count(*)::int from public.web_vitals), 3, '4 and nothing was written');
select is(pg_temp.say(jsonb_build_object('route', r, 'lcp', 100)), 'stored', '4 taken: ' || r)
  from unnest(array['/', '/u/*', '/u/*/*', '/u/*/media-kit', '/p/*', '/app', '/app/orders/*', '/admin/orders/*', '/ueber-uns']) r;

delete from public.web_vitals;
insert into public.web_vitals (day, route, device, metric, value)
  select public.berlin_today(), '/a' || translate(to_char(n, 'FM00000'), '0123456789', 'abcdefghij'), 'mobile', 'lcp', 100 from generate_series(1, 20000) n;
select is(pg_temp.say('{"lcp": 300}'), 'capped', '5 a new row over the cap');
select is(pg_temp.say('{"route": "/aaaaab", "lcp": 100}'), 'capped', '5 a known row over the cap');
select results_eq($$ select count(*), max(samples) from public.web_vitals $$, $$ values (20000::bigint, 2::bigint) $$, '5 the known one counts on, no new row');

-- ── 6 Keeping ───────────────────────────────────────────────────────────────────────────────
delete from public.web_vitals;
insert into public.web_vitals (day, route, device, metric, value) select public.berlin_today() - d, '/', 'mobile', 'lcp', 100 from unnest(array[0, 89, 90, 120]) d;
select is(public.web_vitals_purge(), 2, '6 the days of 90 days ago and older go');
select is((select min(day) from public.web_vitals), public.berlin_today() - 89, '6 the others stay');
select results_eq($$ select schedule::text, command::text from cron.job where jobname = 'linkyo-purge-web-vitals' $$,
  $$ values ('17 4 * * *', 'select public.web_vitals_purge()') $$, '6 every night');

-- ── 7–8 Reading ─────────────────────────────────────────────────────────────────────────────
delete from public.web_vitals;
insert into public.web_vitals (day, route, device, metric, value, samples) values
  (public.berlin_today(), '/preise', 'mobile', 'lcp', 1000, 50), (public.berlin_today() - 6, '/preise', 'mobile', 'lcp', 2000, 25),
  (public.berlin_today(), '/preise', 'desktop', 'lcp', 9000, 25), (public.berlin_today() - 7, '/preise', 'mobile', 'lcp', 100, 1000);
create function pg_temp.said(days integer default 7) returns jsonb language sql as $$ select public.admin_web_vitals(days); $$;
select set_config('test.today', public.berlin_today()::text, true);
select pg_temp.act('viewer');
set local role authenticated;
select results_eq($$ select r ->> 'route', r ->> 'device', r ->> 'metric', (r ->> 'p75')::int, (r ->> 'samples')::int from jsonb_array_elements(public.admin_web_vitals(7) -> 'rows') r $$,
  $$ values ('/preise', 'all', 'lcp', 2000, 100), ('/preise', 'desktop', 'lcp', 9000, 25), ('/preise', 'mobile', 'lcp', 2000, 75) $$, '7 p75 per device and for all, seven days');
select is(public.admin_web_vitals(1) -> 'from', to_jsonb(current_setting('test.today')), '7 one day is today');
select throws_ok('select public.admin_web_vitals(' || d || ')', '22023', 'linkyo:invalid', '7 refused: ' || d || ' days') from unnest(array['0', '91', 'null']) d;
reset role;
delete from public.web_vitals;
select is(pg_temp.said() -> 'rows', '[]'::jsonb, '7 nothing measured is an empty list');
create function pg_temp.may(who text) returns boolean language plpgsql as $$
begin
  perform pg_temp.act(who);
  perform public.admin_web_vitals(7);
  return true;
exception when insufficient_privilege then
  return false;
end;
$$;
select is(pg_temp.may(w), w <> 'creator', '8 ' || w) from unnest(array['owner', 'admin', 'editor', 'viewer', 'creator']) w;

select * from finish();
rollback;
```

---

## Appendix D: `supabase/migrations/20261231110000_prepared_pages.sql`

The whole file. If the number is taken by then: the next free one (4.1).

```sql
-- Prepared pages on the server (programme H3.4, phase 1 of ADR 0016): the pages the team builds for a creator are kept
-- for the whole team, published with one button and taken over by the invited creator.
--
-- What is kept: prepared_pages holds a page's working copy and, apart from it, the version that is online;
-- prepared_invites holds who may take it over, as the SHA-256 of the e-mail address (as in the repository today), never
-- the address. Pages prepared in the repository (features/previews) keep working and always come first.
--
-- New: the tables prepared_pages and prepared_invites (row level security, no policy, functions only); eleven functions
-- for the team, admin_prepared_*, each with its permission from role_permissions; prepared_page(slug) and
-- prepared_claim(invite, email_sha256, wanted) for the server; one policy on storage.objects, so that who edits pages may
-- put pictures into media/prepared/<slug>/. Changes no table, function or policy that exists.
--
-- Tests: supabase/tests/prepared_pages.test.sql; team_mfa.test.sql knows that admin_prepared_delete asks for a fresh
-- code. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project without the founder's go-ahead. The app
-- behaves without it (missingInDatabase): drafts then stay in the browser, as before.
--
-- Rollback (deletes every page prepared here, not its pictures: empty media/prepared/ through the Storage API or in the
-- dashboard first; download the pages in the team area first):
--   drop policy "media insert prepared" on storage.objects;
--   drop function public.admin_prepared_pages(), public.admin_prepared_page(text), public.admin_prepared_create(jsonb, text),
--     public.admin_prepared_save(text, integer, jsonb), public.admin_prepared_status(text, text),
--     public.admin_prepared_verify(text, boolean), public.admin_prepared_invite(text, text),
--     public.admin_prepared_uninvite(text, uuid), public.admin_prepared_publish(text, integer, jsonb),
--     public.admin_prepared_unpublish(text), public.admin_prepared_delete(text), public.prepared_page(text),
--     public.prepared_claim(text, text, text), public.prepared_row(public.prepared_pages, boolean), public.prepared_documents(jsonb);
--   drop table public.prepared_invites, public.prepared_pages;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null or to_regprocedure('public.audit(text,uuid,text,jsonb)') is null then
    raise exception 'prepared_pages needs 20261119100200_team.sql first (public.require_permission, public.audit)';
  end if;
  if to_regprocedure('public.require_step_up(boolean)') is null then
    raise exception 'prepared_pages needs 20261224100000_team_mfa.sql first (public.require_step_up)';
  end if;
  if to_regprocedure('public.username_status(text)') is null then
    raise exception 'prepared_pages needs 20261119100000_core.sql first (public.username_status)';
  end if;
  if not exists (select 1 from storage.buckets b where b.id = 'media') then
    raise exception 'prepared_pages needs 20261123100100_media.sql first (the bucket media)';
  end if;
  if to_regclass('public.prepared_pages') is not null then
    raise exception 'prepared_pages: public.prepared_pages exists already';
  end if;
end;
$$;

-- ── The tables ──────────────────────────────────────────────────────────────────────────────
/** One page per language: an object of de, en, ar, at least one, each { profile, blocks }. */
create function public.prepared_documents(pages jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(pages) is distinct from 'object' then false else
    pages <> '{}'::jsonb and pages - array['de', 'en', 'ar'] = '{}'::jsonb
    and not exists (
      select 1 from jsonb_each(pages) p
      where jsonb_typeof(p.value -> 'profile') is distinct from 'object' or jsonb_typeof(p.value -> 'blocks') is distinct from 'array')
  end;
$$;

create table public.prepared_pages (
  slug text primary key constraint prepared_pages_slug check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  username text not null constraint prepared_pages_username check (username ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'),
  -- Who it is for, per language.
  name jsonb not null default '{}'::jsonb constraint prepared_pages_name check (
    case when jsonb_typeof(name) = 'object' then name - array['de', 'en', 'ar'] = '{}'::jsonb and octet_length(name::text) <= 1000 else false end),
  theme jsonb not null constraint prepared_pages_theme check (jsonb_typeof(theme) = 'object'),
  pages jsonb not null constraint prepared_pages_pages check (public.prepared_documents(pages)),
  status text not null default 'draft' constraint prepared_pages_status check (status in ('draft', 'ready')),
  verified boolean not null default false,
  -- One more with every change to name, username, theme, pages or the badge; a save and a publish name the version they
  -- started from.
  version integer not null default 1,
  -- The version that is online: { username, name, theme, pages, verified }; null while the page is not.
  published jsonb,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  -- The working copy differs from what is online.
  changed boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  constraint prepared_pages_online check ((published is null) = (published_at is null)),
  constraint prepared_pages_size check (pg_column_size(pages) + pg_column_size(theme) < 1000000)
);
comment on table public.prepared_pages is 'Pages the team prepares for creators: the working copy and the version online under /p/<slug>. Team functions only.';
-- Two pages online never promise the same address.
create unique index prepared_pages_online_username on public.prepared_pages ((published ->> 'username')) where published is not null;

create table public.prepared_invites (
  id uuid primary key default gen_random_uuid(),
  slug text not null references public.prepared_pages (slug) on delete cascade,
  -- SHA-256 of the trimmed, lower-case address (features/previews/private.ts). Never the address.
  email_sha256 text not null constraint prepared_invites_hash check (email_sha256 ~ '^[0-9a-f]{64}$'),
  added_at timestamptz not null default now(),
  added_by uuid references auth.users (id) on delete set null,
  constraint prepared_invites_once unique (slug, email_sha256)
);
comment on table public.prepared_invites is 'Who may take a prepared page over: hashes of e-mail addresses, never the addresses.';
create index prepared_invites_hash_idx on public.prepared_invites (email_sha256);

alter table public.prepared_pages enable row level security;
alter table public.prepared_invites enable row level security;
-- No policies: only the functions below touch them.
revoke all on public.prepared_pages, public.prepared_invites from public, anon, authenticated, service_role;

-- ── Reading, for the team ───────────────────────────────────────────────────────────────────
/** A page as the console reads it; without `whole` each language has its profile only and no blocks (the list). */
create function public.prepared_row(p public.prepared_pages, whole boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug, 'username', p.username, 'name', p.name, 'theme', p.theme, 'status', p.status, 'verified', p.verified,
    'version', p.version, 'changed', p.changed, 'whole', whole,
    'pages', case when whole then p.pages else (
      select jsonb_object_agg(l.key, jsonb_build_object('profile', l.value -> 'profile', 'blocks', '[]'::jsonb)) from jsonb_each(p.pages) l) end,
    'createdBy', (select u.email from auth.users u where u.id = p.created_by),
    'updatedAt', p.updated_at,
    'updatedBy', (select u.email from auth.users u where u.id = p.updated_by),
    'published', case when p.published is null then null else jsonb_build_object(
      'at', p.published_at, 'by', (select u.email from auth.users u where u.id = p.published_by),
      'username', p.published ->> 'username',
      'locales', (select jsonb_agg(k order by k) from jsonb_object_keys(p.published -> 'pages') k)) end,
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'at', i.added_at, 'by', (select u.email from auth.users u where u.id = i.added_by))
        order by i.added_at, i.id)
      from public.prepared_invites i where i.slug = p.slug), '[]'::jsonb));
$$;
revoke execute on function public.prepared_row(public.prepared_pages, boolean), public.prepared_documents(jsonb) from public, anon, authenticated, service_role;

/** Every prepared page, the one changed last first, without blocks. `activity.view` is the right every role has. */
create function public.admin_prepared_pages() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_permission('activity.view');
  return (select coalesce(jsonb_agg(public.prepared_row(p, false) order by p.updated_at desc, p.slug), '[]'::jsonb) from public.prepared_pages p);
end;
$$;

/** One prepared page with everything on it; null when there is none. */
create function public.admin_prepared_page(page_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_permission('activity.view');
  return (select public.prepared_row(p, true) from public.prepared_pages p where p.slug = page_slug);
end;
$$;

-- ── Changing, for the team ──────────────────────────────────────────────────────────────────
/**
 * A new page: { slug, username, name, theme, pages, verified?, invites?: [hash, …] }. `origin` says where from: 'new', or
 * 'import' (a draft from this browser). Invites and the badge need their own permissions. Answers the page.
 */
create function public.admin_prepared_create(draft jsonb, origin text default 'new') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  made public.prepared_pages;
  hashes text[];
begin
  perform public.require_permission('pages.create');
  if jsonb_typeof(draft) is distinct from 'object' or origin is null or origin not in ('new', 'import') then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  if draft ? 'invites' and draft -> 'invites' <> '[]'::jsonb then
    perform public.require_permission('invites.manage');
    if jsonb_typeof(draft -> 'invites') <> 'array' or jsonb_array_length(draft -> 'invites') > 20 then
      raise exception 'linkyo:invalid' using errcode = 'P0001';
    end if;
    select array_agg(distinct h) into hashes from jsonb_array_elements_text(draft -> 'invites') h;
  end if;
  insert into public.prepared_pages (slug, username, name, theme, pages, verified, created_by, updated_by)
  values (draft ->> 'slug', draft ->> 'username', coalesce(draft -> 'name', '{}'::jsonb), draft -> 'theme', draft -> 'pages',
    coalesce(draft -> 'verified' = 'true'::jsonb, false) and public.has_permission('creators.verify'), me, me)
  on conflict (slug) do nothing
  returning * into made;
  if made.slug is null then
    raise exception 'linkyo:slugTaken' using errcode = 'P0001';
  end if;
  insert into public.prepared_invites (slug, email_sha256, added_by) select made.slug, h, me from unnest(hashes) h;
  perform public.audit(case origin when 'import' then 'page.import' else 'page.create' end, null, made.slug);
  return public.prepared_row(made, true);
exception
  when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/**
 * Saves what `changes` holds of username, name, theme and pages. `expected` is the version the editor started from:
 * somebody else's save in between is 'linkyo:conflict' and nothing is written. What was approved is what somebody with
 * pages.publish has seen: a change by anybody else takes a page that is 'ready' back to 'draft'. The log gets one entry
 * per member and page in 15 minutes, and one whenever a language came or went or the approval ended. Answers { version,
 * status, updatedAt }.
 */
create function public.admin_prepared_save(page_slug text, expected integer, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  old public.prepared_pages;
  saved public.prepared_pages;
begin
  perform public.require_permission('pages.edit');
  if (case when jsonb_typeof(changes) = 'object' then changes - array['username', 'name', 'theme', 'pages'] <> '{}'::jsonb else true end) then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  select * into old from public.prepared_pages p where p.slug = page_slug for update;
  if old.slug is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if old.version is distinct from expected then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  update public.prepared_pages p set
    username = case when changes ? 'username' then changes ->> 'username' else p.username end,
    name = case when changes ? 'name' then changes -> 'name' else p.name end,
    theme = case when changes ? 'theme' then changes -> 'theme' else p.theme end,
    pages = case when changes ? 'pages' then changes -> 'pages' else p.pages end,
    status = case when p.status = 'ready' and not public.has_permission('pages.publish') then 'draft' else p.status end,
    version = p.version + 1, changed = true, updated_at = clock_timestamp(), updated_by = me
  where p.slug = page_slug
  returning * into saved;
  if (select array_agg(k order by k) from jsonb_object_keys(old.pages) k) <> (select array_agg(k order by k) from jsonb_object_keys(saved.pages) k) then
    perform public.audit('page.language', null, page_slug);
  elsif not exists (
    select 1 from public.audit_log l
    where l.action = 'page.edit' and l.target = page_slug and l.actor_id = me and l.at > now() - interval '15 minutes') then
    perform public.audit('page.edit', null, page_slug);
  end if;
  if saved.status <> old.status then
    perform public.audit('page.draft', null, page_slug);
  end if;
  return jsonb_build_object('version', saved.version, 'status', saved.status, 'updatedAt', saved.updated_at);
exception
  when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/** 'ready' (may go online) or 'draft'. */
create function public.admin_prepared_status(page_slug text, next_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('pages.publish');
  if next_status is null or next_status not in ('draft', 'ready') then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  update public.prepared_pages p set status = next_status, updated_at = clock_timestamp(), updated_by = auth.uid()
    where p.slug = page_slug and p.status <> next_status;
  if found then
    perform public.audit(case next_status when 'ready' then 'page.ready' else 'page.draft' end, null, page_slug);
  elsif not exists (select 1 from public.prepared_pages p where p.slug = page_slug) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
end;
$$;

/**
 * The badge the creator keeps when they take the page over. Online with the next publish, so it is a new version: nobody
 * publishes it without having seen it. Answers { version }.
 */
create function public.admin_prepared_verify(page_slug text, is_verified boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved public.prepared_pages;
begin
  perform public.require_permission('creators.verify');
  if is_verified is null then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  update public.prepared_pages p set verified = is_verified, version = p.version + 1, changed = true,
      updated_at = clock_timestamp(), updated_by = auth.uid()
    where p.slug = page_slug and p.verified <> is_verified
    returning * into saved;
  if found then
    perform public.audit(case when is_verified then 'page.verify' else 'page.unverify' end, null, page_slug);
  else
    select * into saved from public.prepared_pages p where p.slug = page_slug;
    if not found then
      raise exception 'linkyo:notFound' using errcode = 'P0001';
    end if;
  end if;
  return jsonb_build_object('version', saved.version);
end;
$$;

/** One more address that may take the page over; at once, also while the page is online. */
create function public.admin_prepared_invite(page_slug text, email_sha256 text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('invites.manage');
  perform 1 from public.prepared_pages p where p.slug = page_slug for update;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if (select count(*) from public.prepared_invites i where i.slug = page_slug) >= 20 then
    raise exception 'linkyo:limit' using errcode = 'P0001';
  end if;
  insert into public.prepared_invites (slug, email_sha256, added_by) values (page_slug, admin_prepared_invite.email_sha256, auth.uid());
  perform public.audit('invite.add', null, page_slug);
exception
  when unique_violation then
    raise exception 'linkyo:alreadyDone' using errcode = 'P0001';
  when check_violation or not_null_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/** Takes an invite back, at once. Who has taken the page over keeps it. */
create function public.admin_prepared_uninvite(page_slug text, invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('invites.manage');
  delete from public.prepared_invites i where i.slug = page_slug and i.id = invite_id;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('invite.remove', null, page_slug);
end;
$$;

/**
 * Puts the page online under /p/<slug>. Only a page that is 'ready', and only the version the member saw. `final_pages` is
 * the same page with its pictures' lasting addresses (the server copied them); it becomes the working copy too. The page
 * goes back to 'draft', so its next version is approved again. Answers the page.
 */
create function public.admin_prepared_publish(page_slug text, expected integer, final_pages jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  old public.prepared_pages;
  saved public.prepared_pages;
begin
  perform public.require_permission('pages.publish');
  select * into old from public.prepared_pages p where p.slug = page_slug for update;
  if old.slug is null then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  if old.version is distinct from expected then
    raise exception 'linkyo:conflict' using errcode = 'P0001';
  end if;
  if old.status <> 'ready' then
    raise exception 'linkyo:notReady' using errcode = 'P0001';
  end if;
  if not public.prepared_documents(final_pages)
    or (select array_agg(k order by k) from jsonb_object_keys(final_pages) k) <> (select array_agg(k order by k) from jsonb_object_keys(old.pages) k) then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
  end if;
  -- An address somebody has, or that is reserved, can not be promised. One that is online already is: its creator may have it.
  if old.published ->> 'username' is distinct from old.username and public.username_status(old.username) <> 'ok' then
    raise exception 'linkyo:usernameTaken' using errcode = 'P0001';
  end if;
  update public.prepared_pages p set
    pages = final_pages,
    version = case when final_pages = p.pages then p.version else p.version + 1 end,
    published = jsonb_build_object('username', p.username, 'name', p.name, 'theme', p.theme, 'pages', final_pages, 'verified', p.verified),
    published_at = clock_timestamp(), published_by = me, changed = false, status = 'draft', updated_at = clock_timestamp(), updated_by = me
  where p.slug = page_slug
  returning * into saved;
  perform public.audit('page.publish', null, page_slug);
  return public.prepared_row(saved, true);
exception
  when unique_violation then
    raise exception 'linkyo:usernameTaken' using errcode = 'P0001';
  when check_violation then
    raise exception 'linkyo:invalid' using errcode = 'P0001';
end;
$$;

/** Takes the page offline: its link leads nowhere and nobody can take it over until it is published again. */
create function public.admin_prepared_unpublish(page_slug text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('pages.publish');
  update public.prepared_pages p set published = null, published_at = null, published_by = null, changed = true,
      updated_at = clock_timestamp(), updated_by = auth.uid()
    where p.slug = page_slug and p.published is not null;
  if found then
    perform public.audit('page.unpublish', null, page_slug);
  elsif not exists (select 1 from public.prepared_pages p where p.slug = page_slug) then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
end;
$$;

/** Deletes the page and its invites for good. The server then removes its pictures through the Storage API. */
create function public.admin_prepared_delete(page_slug text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_permission('pages.delete');
  perform public.require_step_up();
  delete from public.prepared_pages p where p.slug = page_slug;
  if not found then
    raise exception 'linkyo:notFound' using errcode = 'P0001';
  end if;
  perform public.audit('page.delete', null, page_slug);
end;
$$;

revoke execute on function public.admin_prepared_pages(), public.admin_prepared_page(text), public.admin_prepared_create(jsonb, text),
  public.admin_prepared_save(text, integer, jsonb), public.admin_prepared_status(text, text), public.admin_prepared_verify(text, boolean),
  public.admin_prepared_invite(text, text), public.admin_prepared_uninvite(text, uuid), public.admin_prepared_publish(text, integer, jsonb),
  public.admin_prepared_unpublish(text), public.admin_prepared_delete(text) from public, anon;
grant execute on function public.admin_prepared_pages(), public.admin_prepared_page(text), public.admin_prepared_create(jsonb, text),
  public.admin_prepared_save(text, integer, jsonb), public.admin_prepared_status(text, text), public.admin_prepared_verify(text, boolean),
  public.admin_prepared_invite(text, text), public.admin_prepared_uninvite(text, uuid), public.admin_prepared_publish(text, integer, jsonb),
  public.admin_prepared_unpublish(text), public.admin_prepared_delete(text) to authenticated;

-- ── The page online and the takeover, for the server ────────────────────────────────────────
/** The version online under /p/<slug>: { slug, username, name, theme, pages, verified, invited }; null when there is none. */
create function public.prepared_page(page_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select p.published || jsonb_build_object('slug', p.slug, 'invited', exists (select 1 from public.prepared_invites i where i.slug = p.slug))
  from public.prepared_pages p where p.slug = page_slug and p.published is not null;
$$;

/**
 * What a new account gets, as features/previews/claim.ts decides it for the pages in the repository: { kind: 'mismatch' }
 * for an invite of a page this address was not invited to; { kind: 'match', … } with the page that invited it; { kind:
 * 'reserved' } when the wanted name belongs to a page made for somebody; else { kind: 'none' }. Pages online only.
 */
create function public.prepared_claim(invite text, email_sha256 text, wanted text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('kind', 'mismatch') from public.prepared_pages p
      where p.slug = prepared_claim.invite and p.published is not null
        and not exists (select 1 from public.prepared_invites i where i.slug = p.slug and i.email_sha256 = prepared_claim.email_sha256)),
    (select p.published || jsonb_build_object('kind', 'match', 'slug', p.slug)
      from public.prepared_invites i join public.prepared_pages p on p.slug = i.slug and p.published is not null
      where i.email_sha256 = prepared_claim.email_sha256
      order by (p.slug is not distinct from prepared_claim.invite) desc, p.published_at, p.slug limit 1),
    (select jsonb_build_object('kind', 'reserved') from public.prepared_pages p
      where p.published ->> 'username' = lower(btrim(prepared_claim.wanted))
        and exists (select 1 from public.prepared_invites i where i.slug = p.slug)),
    jsonb_build_object('kind', 'none'));
$$;
revoke execute on function public.prepared_page(text), public.prepared_claim(text, text, text) from public, anon, authenticated;
grant execute on function public.prepared_page(text), public.prepared_claim(text, text, text) to service_role;

-- ── Pictures ────────────────────────────────────────────────────────────────────────────────
-- A prepared page's pictures belong to the page, not to the member who uploaded them: media/prepared/<slug>/<yyyy>/….
-- They stay when the member goes, and all of them go with the page (the server removes the folder through the Storage
-- API). Nobody may change or delete there with a browser's rights.
create policy "media insert prepared" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'media' and (storage.foldername(name))[1] = 'prepared' and public.has_permission('pages.edit')
  );
```

---

## Appendix E: `supabase/tests/prepared_pages.test.sql`

The whole file; 229 checks by counting. The sections 9 and 10 are new since the last run (section 12): run it first.

```sql
-- Prepared pages on the server (prepared_pages). One rolled-back transaction.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.prepared_pages;
delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
  select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'authenticated', 'authenticated', 'pp-' || who || '@example.com', jsonb_build_object('username', 'pp-' || who)
  from (values ('c1', 'owner'), ('a1', 'admin'), ('e1', 'editor'), ('d1', 'viewer'), ('b1', 'creator')) x(n, who);
insert into public.team_members (user_id, role)
  select u.id, split_part(split_part(u.email, '@', 1), '-', 2)::public.team_role from auth.users u where u.email ~ '^pp-(owner|admin|editor|viewer)@';
create function pg_temp.act(who text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'pp-' || who || '@example.com'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.hash(address text) returns text language sql as $$ select encode(extensions.digest(address, 'sha256'), 'hex'); $$;
create function pg_temp.page(said text) returns jsonb language sql as $$
  select jsonb_build_object('profile', jsonb_build_object('displayName', said), 'blocks', jsonb_build_array(jsonb_build_object('id', 'one', 'title', said)));
$$;
create function pg_temp.draft(changes jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('slug', 'mila-k3x9', 'username', 'mila-koch', 'name', '{"de": "Mila Koch"}'::jsonb, 'theme', '{"template": "nocturne"}'::jsonb,
    'pages', jsonb_build_object('de', pg_temp.page('eins'))) || changes;
$$;
/** What a call says: its error, or 'ok'. */
create function pg_temp.said(call text) returns text language plpgsql as $$
begin
  execute 'select ' || call;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;

-- ── 1–2 Shape and rights ────────────────────────────────────────────────────────────────────
select ok(c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid), '1 ' || c.relname || ': RLS on, no policy')
  from pg_class c where c.oid in ('public.prepared_pages'::regclass, 'public.prepared_invites'::regclass);
select ok(not has_table_privilege(r, t, p), '1 ' || r || ' may not ' || p || ' ' || t)
  from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array['public.prepared_pages', 'public.prepared_invites']) t
  cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p;
select is_empty($$ select column_name from information_schema.columns where table_schema = 'public' and table_name = 'prepared_invites' and column_name ~ '^(email|address|mail)$' $$, '1 no plain address');
create temporary table calls as select p.oid::regprocedure::text as f, p.proname::text as name, p.oid from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(admin_)?prepared_';
select is((select count(*)::int from calls where name like 'admin\_%'), 11, '2 eleven functions for the team');
select ok(has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute'), '2 signed-in accounts only: ' || f) from calls where name like 'admin\_%';
select ok(has_function_privilege('service_role', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute')
  and not has_function_privilege('anon', oid, 'execute'), '2 the server only: ' || f) from calls where name in ('prepared_page', 'prepared_claim');
select ok(not has_function_privilege(r, oid, 'execute'), '2 nobody: ' || r || ' ' || f) from calls cross join unnest(array['anon', 'authenticated', 'service_role']) r
  where name in ('prepared_row', 'prepared_documents');
select ok(bool_and('search_path=""' = any (p.proconfig)), '2 an empty search_path everywhere') from pg_proc p join calls c on c.oid = p.oid;

-- ── 3 Who may do what (ADR 0016) ────────────────────────────────────────────────────────────
create function pg_temp.may(who text, call text) returns boolean language plpgsql as $$
begin
  perform pg_temp.act(who);
  execute 'select ' || call;
  return true;
exception when insufficient_privilege then return false;
when others then return true;
end;
$$;
create temporary table rights (call text, least text);
insert into rights values
  ('public.admin_prepared_pages()', 'viewer'), ('public.admin_prepared_page(''none'')', 'viewer'),
  ('public.admin_prepared_create(''{}'', ''new'')', 'editor'), ('public.admin_prepared_save(''none'', 1, ''{}'')', 'editor'),
  ('public.admin_prepared_status(''none'', ''ready'')', 'admin'), ('public.admin_prepared_verify(''none'', true)', 'admin'),
  ('public.admin_prepared_invite(''none'', ''x'')', 'admin'), ('public.admin_prepared_uninvite(''none'', gen_random_uuid())', 'admin'),
  ('public.admin_prepared_publish(''none'', 1, ''{}'')', 'admin'), ('public.admin_prepared_unpublish(''none'')', 'admin'),
  ('public.admin_prepared_delete(''none'')', 'admin');
select is((select count(*)::int from rights), 11, '3 every one is checked');
select is(pg_temp.may(w.who, r.call), w.rank >= (case r.least when 'viewer' then 1 when 'editor' then 2 else 3 end), '3 ' || w.who || ': ' || r.call)
  from rights r cross join (values ('creator', 0), ('viewer', 1), ('editor', 2), ('admin', 3), ('owner', 4)) w(who, rank);

-- ── 4 Creating ──────────────────────────────────────────────────────────────────────────────
select pg_temp.act('editor');
select is(public.admin_prepared_create(pg_temp.draft('{"verified": true}')) - array['createdBy', 'updatedAt', 'updatedBy', 'theme', 'pages', 'name'],
  '{"slug": "mila-k3x9", "username": "mila-koch", "status": "draft", "verified": false, "version": 1, "changed": true, "whole": true, "published": null, "invites": []}'::jsonb,
  '4 made by an editor: a draft, and no badge from somebody who may not give it');
select is(pg_temp.said('public.admin_prepared_create(pg_temp.draft())'), 'P0001 linkyo:slugTaken', '4 the address is taken');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "other-page", "invites": ["x"]}')) $$), '42501 linkyo:forbidden', '4 an editor may not invite');
select pg_temp.act('admin');
select is(pg_temp.said(format('public.admin_prepared_create(pg_temp.draft(%L))', '{"slug": "other-page"}'::jsonb || c)), 'P0001 linkyo:invalid', '4 refused: ' || c::text)
  from unnest(array['{"slug": "No"}', '{"slug": "-a-"}', '{"slug": null}', '{"username": "Mila"}', '{"username": "a"}', '{"username": null}', '{"theme": null}', '{"theme": []}', '{"pages": {}}', '{"pages": []}',
    '{"pages": {"fr": {"profile": {}, "blocks": []}}}', '{"pages": {"de": {"profile": {}}}}', '{"pages": {"de": 1}}', '{"name": "Mila"}', '{"name": {"fr": "Mila"}}', '{"invites": "x"}', '{"invites": ["mila@example.com"]}']::jsonb[]) c;
select is(pg_temp.said('public.admin_prepared_create(null)'), 'P0001 linkyo:invalid', '4 refused: null');
select is(pg_temp.said($$ public.admin_prepared_create(pg_temp.draft('{"slug": "other-page"}'), 'elsewhere') $$), 'P0001 linkyo:invalid', '4 refused: an origin nobody knows');
select is(pg_temp.said(format('public.admin_prepared_create(pg_temp.draft(%L))', jsonb_build_object('slug', 'big-page', 'theme', jsonb_build_object('x', repeat('a', 1000001))))), 'P0001 linkyo:invalid', '4 refused: over a megabyte');
select is(jsonb_array_length(public.admin_prepared_create(pg_temp.draft(jsonb_build_object('slug', 'nora-import', 'username', 'nora-lind', 'verified', true,
  'invites', jsonb_build_array(pg_temp.hash('nora@example.com'), pg_temp.hash('nora@example.com')))), 'import') -> 'invites'), 1, '4 an import with an invite, counted once');
select is((select verified from public.prepared_pages where slug = 'nora-import'), true, '4 an admin may give the badge');
select results_eq($$ select action, target, actor from public.audit_log where action like 'page.%' order by id $$,
  $$ values ('page.create', 'mila-k3x9', 'pp-editor@example.com'), ('page.import', 'nora-import', 'pp-admin@example.com') $$, '4 the log');

-- ── 5 Reading ───────────────────────────────────────────────────────────────────────────────
select pg_temp.act('viewer');
select is(jsonb_array_length(public.admin_prepared_pages()), 2, '5 the whole list');
select is((select r -> 'pages' from jsonb_array_elements(public.admin_prepared_pages()) r where r ->> 'slug' = 'mila-k3x9'),
  '{"de": {"profile": {"displayName": "eins"}, "blocks": []}}'::jsonb, '5 the list has no blocks');
select is(public.admin_prepared_page('mila-k3x9') -> 'pages', jsonb_build_object('de', pg_temp.page('eins')), '5 one page has everything');
select is(public.admin_prepared_page('nobody'), null, '5 none');
select ok(position('nora@' in public.admin_prepared_pages()::text) = 0 and position(pg_temp.hash('nora@example.com') in public.admin_prepared_pages()::text) = 0, '5 neither address nor hash leaves the database');

-- ── 6 Saving ────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('editor');
select is(public.admin_prepared_save('mila-k3x9', 1, jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page('zwei')))) -> 'version', '2'::jsonb, '6 saved');
select is(pg_temp.said($$ public.admin_prepared_save('mila-k3x9', 1, '{"theme": {"template": "pulse"}}') $$), 'P0001 linkyo:conflict', '6 an older version is refused');
select is((select theme ->> 'template' from public.prepared_pages where slug = 'mila-k3x9'), 'nocturne', '6 and nothing changed');
select is(pg_temp.said('public.admin_prepared_save(''mila-k3x9'', 2, ' || quote_nullable(c) || ')'), 'P0001 linkyo:invalid', '6 refused: ' || coalesce(c, 'null'))
  from unnest(array['{"slug": "x"}', '{"verified": true}', '{"status": "ready"}', '[]', '1', null, '{"pages": {}}', '{"username": "A"}', '{"theme": null}', '{"pages": {"de": {"profile": {}}}}']) c;
select is(pg_temp.said($$ public.admin_prepared_save('nobody', 1, '{}') $$), 'P0001 linkyo:notFound', '6 no such page');
select is((select count(*)::int from public.audit_log where action = 'page.edit'), 1, '6 one entry');
select is(public.admin_prepared_save('mila-k3x9', 2, '{"theme": {"template": "pulse"}}') -> 'version', '3'::jsonb, '6 saved again');
select is((select count(*)::int from public.audit_log where action = 'page.edit'), 1, '6 still one within 15 minutes');
select is(public.admin_prepared_save('mila-k3x9', 3, jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page('zwei'), 'en', pg_temp.page('two')))) -> 'version', '4'::jsonb, '6 a language more');
select is((select count(*)::int from public.audit_log where action = 'page.language'), 1, '6 which the log names');

-- ── 7 Approving, inviting, publishing ───────────────────────────────────────────────────────
select pg_temp.act('admin');
create function pg_temp.online() returns text language sql as $$
  select pg_temp.said(format('public.admin_prepared_publish(%L, %s, %L)', p.slug, p.version, p.pages)) from public.prepared_pages p where p.slug = 'mila-k3x9';
$$;
select is(pg_temp.online(), 'P0001 linkyo:notReady', '7 not approved');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', 'ready') $$), 'ok', '7 approved');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', 'ready') $$), 'ok', '7 twice is no error');
select is((select count(*)::int from public.audit_log where action = 'page.ready'), 1, '7 and one entry');
select is(pg_temp.said($$ public.admin_prepared_status('nobody', 'ready') $$), 'P0001 linkyo:notFound', '7 no such page');
select is(pg_temp.said($$ public.admin_prepared_status('mila-k3x9', 'published') $$), 'P0001 linkyo:invalid', '7 no such status');
select is(pg_temp.said(format('public.admin_prepared_invite(''mila-k3x9'', %L)', pg_temp.hash('mila@example.com'))), 'ok', '7 invited');
select is(pg_temp.said(format('public.admin_prepared_invite(''mila-k3x9'', %L)', pg_temp.hash('mila@example.com'))), 'P0001 linkyo:alreadyDone', '7 once');
select is(pg_temp.said($$ public.admin_prepared_invite('mila-k3x9', 'mila@example.com') $$), 'P0001 linkyo:invalid', '7 never an address');
select is(public.prepared_page('mila-k3x9'), null, '7 not online yet');
select is(public.prepared_claim('mila-k3x9', pg_temp.hash('mila@example.com'), 'mila-koch') ->> 'kind', 'none', '7 nor to be taken over');
insert into auth.users (id, aud, role, email, raw_user_meta_data) values ('00000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'pp-first@example.com', '{"username":"mila-koch"}');
select is(pg_temp.online(), 'P0001 linkyo:usernameTaken', '7 somebody has the name');
delete from auth.users where email = 'pp-first@example.com';
select is(pg_temp.said(format('public.admin_prepared_publish(''mila-k3x9'', 4, %L)', c)), 'P0001 linkyo:invalid', '7 other languages than the page: ' || c)
  from unnest(array['{}', '{"de": {"profile": {}, "blocks": []}}']) c;
select is(pg_temp.said($$ public.admin_prepared_publish('mila-k3x9', 3, '{}') $$), 'P0001 linkyo:conflict', '7 an older version');
select is(pg_temp.online(), 'ok', '7 online');
select results_eq($$ select status, changed, version, published ->> 'username', published_by is not null from public.prepared_pages where slug = 'mila-k3x9' $$,
  $$ values ('draft', false, 4, 'mila-koch', true) $$, '7 the next version wants a new approval');
select is(public.prepared_page('mila-k3x9') - 'pages', '{"slug": "mila-k3x9", "username": "mila-koch", "name": {"de": "Mila Koch"}, "theme": {"template": "pulse"}, "verified": false, "invited": true}'::jsonb, '7 what the page shows');
select is(public.admin_prepared_page('mila-k3x9') -> 'published' -> 'locales', '["de", "en"]'::jsonb, '7 the console knows its languages');
select is(public.admin_prepared_save('mila-k3x9', 4, jsonb_build_object('pages', jsonb_build_object('de', pg_temp.page('drei')))) -> 'version', '5'::jsonb, '7 the working copy goes on');
select is(public.prepared_page('mila-k3x9') -> 'pages' -> 'de', pg_temp.page('zwei'), '7 and what is online stays');
select is(public.admin_prepared_page('mila-k3x9') -> 'changed', 'true'::jsonb, '7 which the console says');
select public.admin_prepared_status('nora-import', 'ready');
update public.prepared_pages set username = 'mila-koch' where slug = 'nora-import';
select is(pg_temp.said(format('public.admin_prepared_publish(''nora-import'', 1, %L)', (select pages from public.prepared_pages where slug = 'nora-import'))), 'P0001 linkyo:usernameTaken', '7 two pages online never promise one address');
update public.prepared_pages set username = 'nora-lind' where slug = 'nora-import';
select is(public.admin_prepared_publish('nora-import', 1, jsonb_build_object('de', pg_temp.page('lasting'))) -> 'version', '2'::jsonb, '7 lasting addresses become the working copy');

-- ── 8 Taking over ───────────────────────────────────────────────────────────────────────────
create function pg_temp.claim(invite text, address text, wanted text default '') returns text language sql as $$
  select concat_ws(' ', c ->> 'kind', c ->> 'slug') from public.prepared_claim(invite, pg_temp.hash(address), wanted) c;
$$;
select is(pg_temp.claim('mila-k3x9', 'mila@example.com'), 'match mila-k3x9', '8 the invited address with its link');
select is(pg_temp.claim(null, 'mila@example.com'), 'match mila-k3x9', '8 and without it');
select is(pg_temp.claim('mila-k3x9', 'other@example.com'), 'mismatch', '8 the link with another address');
select is(pg_temp.claim('nobody', 'other@example.com'), 'none', '8 a link nobody knows');
select is(pg_temp.claim(null, 'other@example.com', ' Mila-Koch '), 'reserved', '8 the name of a page made for somebody');
select is(pg_temp.claim(null, 'other@example.com', 'someone'), 'none', '8 anybody else');
select public.admin_prepared_invite('nora-import', pg_temp.hash('mila@example.com'));
select is(pg_temp.claim('nora-import', 'mila@example.com'), 'match nora-import', '8 invited twice: the link decides');
select is(pg_temp.said(format('public.admin_prepared_uninvite(''mila-k3x9'', %L)', (select id from public.prepared_invites where slug = 'mila-k3x9'))), 'ok', '8 an invite taken back');
select is(pg_temp.claim('mila-k3x9', 'mila@example.com'), 'mismatch', '8 counts at once');
select is(pg_temp.claim(null, 'other@example.com', 'mila-koch'), 'none', '8 without invites the name is free');
select is(pg_temp.said($$ public.admin_prepared_uninvite('mila-k3x9', gen_random_uuid()) $$), 'P0001 linkyo:notFound', '8 no such invite');

-- ── 9 The approval and the badge ────────────────────────────────────────────────────────────
select is(public.admin_prepared_create(pg_temp.draft('{"slug": "lena-q7w2", "username": "lena-marsch"}')) -> 'verified', 'false'::jsonb, '9 an admin who says nothing about the badge gives none');
select is(public.admin_prepared_create(pg_temp.draft(c)) -> 'verified', 'false'::jsonb, '9 nor with ' || c::text)
  from unnest(array['{"slug": "lena-null", "verified": null}', '{"slug": "lena-text", "verified": "true"}']::jsonb[]) c;
select public.admin_prepared_status('lena-q7w2', 'ready');
select is(public.admin_prepared_save('lena-q7w2', 1, '{"theme": {"template": "pulse"}}') - 'updatedAt', '{"version": 2, "status": "ready"}'::jsonb, '9 changed by somebody who may publish, it stays approved');
select pg_temp.act('editor');
select is(public.admin_prepared_save('lena-q7w2', 2, '{"theme": {"template": "nocturne"}}') - 'updatedAt', '{"version": 3, "status": "draft"}'::jsonb, '9 changed by an editor, it wants a new approval');
select is(public.admin_prepared_save('lena-q7w2', 3, '{"theme": {"template": "pulse"}}') - 'updatedAt', '{"version": 4, "status": "draft"}'::jsonb, '9 a draft stays one');
select is((select count(*)::int from public.audit_log where action = 'page.draft' and target = 'lena-q7w2'), 1, '9 and the log says so once');
select pg_temp.act('admin');
select is(public.admin_prepared_verify('lena-q7w2', true), '{"version": 5}'::jsonb, '9 the badge is a new version');
select is(public.admin_prepared_verify('lena-q7w2', true), '{"version": 5}'::jsonb, '9 twice is one');
select is(pg_temp.said($$ public.admin_prepared_verify('nobody', true) $$), 'P0001 linkyo:notFound', '9 no such page');
select is(pg_temp.said($$ public.admin_prepared_verify('lena-q7w2', null) $$), 'P0001 linkyo:invalid', '9 yes or no');
select public.admin_prepared_status('lena-q7w2', 'ready');
select is(pg_temp.said($$ public.admin_prepared_publish('lena-q7w2', 4, (select pages from public.prepared_pages where slug = 'lena-q7w2')) $$), 'P0001 linkyo:conflict', '9 who has not seen the badge does not publish it');
select is(pg_temp.said($$ public.admin_prepared_publish('lena-q7w2', 5, (select pages from public.prepared_pages where slug = 'lena-q7w2')) $$), 'ok', '9 who has seen it does');
select is(public.prepared_page('lena-q7w2') -> 'verified', 'true'::jsonb, '9 and it is online');
select public.admin_prepared_delete(s) from unnest(array['lena-q7w2', 'lena-null', 'lena-text']) s;

-- ── 10 Pictures ─────────────────────────────────────────────────────────────────────────────
create function pg_temp.puts(who text, bucket text, path text) returns text language plpgsql as $$
begin
  perform pg_temp.act(who);
  set local role authenticated;
  insert into storage.objects (bucket_id, name) values (bucket, path);
  reset role;
  return 'ok';
exception when insufficient_privilege then
  reset role;
  return 'refused';
end;
$$;
select is(pg_temp.puts(w, 'media', 'prepared/mila-k3x9/2026/' || w || '.webp'), case when w in ('owner', 'admin', 'editor') then 'ok' else 'refused' end, '10 a picture of the page: ' || w)
  from unnest(array['owner', 'admin', 'editor', 'viewer', 'creator']) w;
select is(pg_temp.puts('editor', b, n), 'refused', '10 nowhere else: ' || b || '/' || n)
  from (values ('media', 'prepared.webp'), ('media', 'mila-k3x9/2026/a.webp'), ('media', '00000000-0000-4000-8000-0000000000b1/2026/a.webp'), ('briefing', 'prepared/mila-k3x9/2026/a.webp')) x(b, n);
select ok(not exists (select 1 from pg_policy p where p.polrelid = 'storage.objects'::regclass and p.polcmd <> 'a'
  and concat(pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) ~ '''prepared'''), '10 nobody changes, reads through the table or deletes there with a browser''s rights');

-- ── 11 Offline, gone ────────────────────────────────────────────────────────────────────────
select pg_temp.act('admin');
select is(pg_temp.said($$ public.admin_prepared_unpublish('nora-import') $$), 'ok', '11 offline');
select is(public.prepared_page('nora-import'), null, '11 the link leads nowhere');
select is(pg_temp.claim(null, 'nora@example.com'), 'none', '11 nobody takes it over');
select is(pg_temp.said($$ public.admin_prepared_unpublish('nora-import') $$), 'ok', '11 twice is no error');
select is((select count(*)::int from public.audit_log where action = 'page.unpublish'), 1, '11 and one entry');
select is(pg_temp.said($$ public.admin_prepared_delete('nora-import') $$), 'ok', '11 deleted');
select is((select count(*)::int from public.prepared_invites where slug = 'nora-import'), 0, '11 with its invites');
select is(pg_temp.said($$ public.admin_prepared_delete('nora-import') $$), 'P0001 linkyo:notFound', '11 once');
insert into public.prepared_invites (slug, email_sha256) select 'mila-k3x9', pg_temp.hash('n' || n) from generate_series(1, 20) n;
select is(pg_temp.said(format('public.admin_prepared_invite(''mila-k3x9'', %L)', pg_temp.hash('n21'))), 'P0001 linkyo:limit', '11 twenty invites at most');
delete from auth.users where email in ('pp-admin@example.com', 'pp-editor@example.com');
select results_eq($$ select slug, created_by is null, published_by is null from public.prepared_pages $$, $$ values ('mila-k3x9', true, true) $$, '11 a page stays when a member goes');

select * from finish();
rollback;
```

---

## Appendix F: `apps/web/scripts/restore-check.sql`

One statement, read only. The builder puts a comment of three lines on top: what it is, that it shows names, counts and checksums and no content, and `docs/BACKUPS.md`.

```sql
select format('extension|%s|%s', extname, extversion) from pg_catalog.pg_extension
union all
select format('table|%s.%s|rls=%s|force=%s|columns=%s|constraints=%s|indexes=%s|triggers=%s', n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity,
  (select count(*) from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
  (select count(*) from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.convalidated),
  (select count(*) from pg_catalog.pg_index i where i.indrelid = c.oid and i.indisvalid),
  (select count(*) from pg_catalog.pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgenabled <> 'D'))
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth', 'storage')
union all
select format('rows|%s.%s|%s', n.nspname, c.relname,
  (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth', 'storage')
union all
select format('function|%s(%s)|definer=%s|%s', p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid), p.prosecdef,
  pg_catalog.md5(p.prosrc || coalesce(p.proconfig::text, '') || coalesce((select string_agg(x::text, ',' order by x::text) from pg_catalog.unnest(p.proacl) as x), '')))
  from pg_catalog.pg_proc p where p.pronamespace = 'public'::pg_catalog.regnamespace
union all
select format('policy|%s.%s|%s|%s|%s', schemaname, tablename, policyname, cmd, pg_catalog.md5(coalesce(qual, '') || '|' || coalesce(with_check, '') || roles::text)) from pg_catalog.pg_policies
  where schemaname in ('public', 'storage')
union all
select format('job|%s|%s|%s', jobname, schedule, active) from cron.job
union all
select format('migration|%s', m.version) from pg_catalog.unnest(pg_catalog.xpath('/table/row/version/text()',
  case when pg_catalog.to_regclass('supabase_migrations.schema_migrations') is null then '<table/>'::xml
    else pg_catalog.query_to_xml('select version from supabase_migrations.schema_migrations', false, false, '') end)) as m(version)
union all
select format('bucket|%s|public=%s', id, public) from storage.buckets
order by 1;
```

---

## Appendix G: how the script was tried

Not a file of the repository: the harness behind the cases of `features/vitals/script.test.ts` (6.2).

```js
import { readFileSync } from "node:fs"; import vm from "node:vm"; import { gzipSync } from "node:zlib";
const src = readFileSync("vitals.js","utf8").trim();
console.log("raw", src.length, "gzip", gzipSync(src).length);
function browser({path="/de/preise", own=0, types=["largest-contentful-paint","event","first-input","layout-shift"], gpc, dnt, vis="visible", paused=false, missing=false, count}={}){
  const obs={}, on={}, sent=[]; const pending={};
  class PO{constructor(cb){this.cb=cb} observe(o){this.t=o.type;this.o=o;obs[o.type]=this} takeRecords(){const p=pending[this.t]??[];pending[this.t]=[];return p} disconnect(){delete obs[this.t]}}
  PO.supportedEntryTypes=types??[];
  const document={visibilityState:vis,querySelector:(q)=>(paused&&q.split(",").includes("[data-paused]"))||(missing&&q.split(",").includes("[data-missing]"))?{}:null,addEventListener:(t,f)=>{on[t]=f}};
  const g={document,navigator:{globalPrivacyControl:gpc,doNotTrack:dnt},location:{pathname:path},performance:{interactionCount:count},fetch:(u,o)=>{sent.push([u,JSON.parse(o.body),o]);return Promise.resolve()},addEventListener:(t,f)=>{on[t]=f},Object,Math,JSON};
  g.window={PerformanceObserver:types?PO:undefined}; g.g=g;
  vm.runInNewContext(`${src}(${own});`,g);
  return {sent,obs,pending,emit:(t,...e)=>obs[t]?.cb({getEntries:()=>e}),hide(){document.visibilityState="hidden";on.visibilitychange?.()},leave(){on.pagehide?.()},g};
}
const show=(n,b)=>console.log(n.padEnd(34),JSON.stringify(b.sent.map(x=>x[1])));
let b=browser(); b.emit("largest-contentful-paint",{startTime:800}); b.emit("largest-contentful-paint",{startTime:1234}); b.emit("event",{interactionId:1,duration:48},{interactionId:1,duration:112},{interactionId:0,duration:900}); b.emit("layout-shift",{startTime:100,value:.05},{startTime:900,value:.03},{startTime:3000,value:.06},{startTime:3100,value:.5,hadRecentInput:true}); b.hide(); b.leave(); show("all three, once",b);
b=browser({path:"/de"}); b.leave(); show("home, nothing measured but cls",b);
b=browser({path:"/ar/app/orders/3f2a"}); b.pending["largest-contentful-paint"]=[{startTime:12e4}]; b.hide(); show("pattern, waiting entry, cap",b);
b=browser({path:"/mira/projekt-1",own:1}); b.hide(); show("/u project",b);
b=browser({path:"/mira/media-kit",own:1}); b.hide(); show("/u media kit",b);
b=browser({path:"/de/p/ronja-feldkamp"}); b.hide(); show("/p",b);
b=browser(); b.emit("largest-contentful-paint",{startTime:500}); b.g.location.pathname="/de/hilfe"; b.emit("layout-shift",{startTime:9000,value:.4}); b.emit("largest-contentful-paint",{startTime:7000}); b.hide(); show("step to another page",b);
for (const [n,o] of Object.entries({gpc:{gpc:true},dnt:{dnt:"1"},background:{vis:"hidden"},checkout:{path:"/de/checkout/pro"},termin:{path:"/de/termin"},"termin of a prepared page":{path:"/de/p/ronja-feldkamp/termin"},"termin of a creator":{path:"/mira/termin",own:1},paused:{paused:true},"an address nobody has":{path:"/de/mira",missing:true}})){b=browser(o);b.hide();show(n,b)}
b=browser({types:["largest-contentful-paint","first-input"]}); b.emit("first-input",{interactionId:1,duration:300}); b.hide(); show("Safari of old: no inp, no cls",b);
b=browser({types:null}); b.hide(); show("no observer at all",b);
b=browser({count:120}); b.emit("event",...Array.from({length:5},(_,i)=>({interactionId:i+1,duration:100*(i+1)}))); b.hide(); show("120 interactions: the third worst",b);
b=browser({types:undefined,path:"/de"}); b.hide(); console.log(b.sent[0]?.[2]);
```
