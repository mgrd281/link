# H2 rest — security: build contract

Written 2026-12-23 against the worktree `spec-h/tree` (the published site with D4, D5 and D6 as far as they are built).
Paths without a prefix are under `apps/web/src/`; `web/` is `apps/web/`, `e2e/` is `apps/web/e2e/`, `admin/` is
`apps/web/src/features/admin/`. Programme: `docs/PROGRAMME.md:1680-1709`. Every line number was read in that tree; D4, D5,
D6 and H1 still move, so find the quoted name, not the number. H1 is built before this phase: where it changed a file named
here, the intent below stands and the newer code is the starting point (section 17 names every such file).

## 1. Goal

The team area and the accounts are as hard as the data they hold: a script or picture from somewhere else does not run on
the pages where people sign in, no console answer holds more than one page of customers, and somebody who guesses codes is
stopped by the whole site, not by one of its servers.

| Ships now, no answer needed | Waits for the owner (section 16) |
|---|---|
| H2.2 the policy enforced: first on sign-up, login, the team area and `/api/admin/*`, then on the website (two small releases of their own, 5.7) | H2.3 the viewer without the sign-in log (`security.view`) |
| H2.4 the console's lists and figures counted by the database, once its migration has run; until then as today | running the two migrations on the live database: the console's on any day, the limits' only once the privacy policy has its sentence |
| H2.5 "Alle anderen Geräte abmelden" | one sentence about check values in the privacy policy |
| H2.6 `/melden` below 750 KB, and a rule that keeps it there | the Vercel Firewall rules of ADR 0090 |
| H2.7 the limits on codes, passwords, reports and messages counted once for the whole site, once their migration has run | |

A page counts as enforced when it is **opened** there. Sign-up, login and the team area see to it themselves: whoever comes
from a page without the enforced policy gets the page loaded anew, once (5.4). A page of the website that somebody reaches by
a link from their dashboard keeps the dashboard's reporting policy; nobody types a code there.

Nothing here changes a creator page, the Chili page, the bookings flag, a legal text or the hosted project.

## 2. What is there today

### 2.1 Already done: do not build it again

| Programme item | Where it is done |
|---|---|
| H2.1 the team's second step | `admin/mfa/**`, `supabase/migrations/20261224100000_team_mfa.sql` (`docs/PROGRAMME.md:1265-1333`) |
| H2.2, the policy itself, its report route and a sweep over the site | `lib/csp.ts:90-112`, `app/api/csp-report/route.ts:26-43`, `e2e/security-headers-app.spec.ts` |
| H2.2, enforced on the booking addresses | `web/next.config.ts` `BOOKING_CSP_SOURCES` (`:79-86`) |
| H2.4, the activity log page by page | D6: `20261228100000_activity_pages.sql`, `admin/activity/{groups,read,use-activity}.ts`. **Only** the log; D6 names the customer reads as H2.4's |
| H2.4, failure states, skeletons, the address keeps filter and page | D6: `CustomersGate`, `KpiSkeleton`, `useRefresh` (`admin/customers/gate.tsx`), `useUrlState`, `useSearchText` (`admin/url-state.ts`) |
| H2.6, the kit's `TextArea` in the report form | `features/moderation/report-form.tsx:3` |
| H2.6, no import of `features/app` in the three folders | none in `features/moderation`, `features/legal`, `features/bookings/visitor` (searched); only the rule that keeps it so is missing |
| H2.7, limits in SQL | bookings (`booking_limits`), withdrawals and cancellations (`form_limits`), tour dates (quotas of `20261207100000_event_feeds.sql`) |

### 2.2 Still open

| # | Fact | Place |
|---|---|---|
| 1 | The site's policy only reports. The booking policy (`enforce: true`) is a stricter one: `frame-src 'none'`, `base-uri 'none'`. Enforcing the site means sending the **same** policy under the other header name, not `enforce: true` | `lib/csp.ts:40-42`, `:90-112`; `web/next.config.ts:65-72` |
| 2 | Reports leave one log line and are stored nowhere. A line does not say whether something was really blocked. Nobody has read a week of them | `app/api/csp-report/route.ts:38-41` |
| 3 | The suite's "0 violations in the team area" proves nothing: after the team code it waits for `networkidle`, while the answer takes 400 ms on purpose, so every screen it then visits is the code gate | `e2e/security-headers-app.spec.ts` (`#team-code` … `await take()`); `app/api/admin/verify/route.ts`; other specs wait for the heading, `e2e/admin.spec.ts:32-38` |
| 4 | Every browser test runs Chromium; Safari (every iPhone) and Firefox have engines of their own for this policy | `web/playwright.config.ts:27-34` (`desktop`, `mobile`, `review`, `production-shape`: all Chromium) |
| 5 | `/admin/creators` breaks the policy: `CreatorAvatar` gives platform addresses (`yt3.googleusercontent.com`, `cdn.shopify.com`) to a plain `<img>` | `admin/creators-screen.tsx:36-41` |
| 6 | A document keeps the policy it was loaded with while people go on inside the site. `/app` only reports, so the team area opened from the dashboard's rail (`features/app/nav.tsx:68`) and the login after a log-out (`features/app/gate.tsx:183`, `admin/session.tsx:62,130`) would run without the enforced header | Next's soft navigation |
| 7 | The other way round, the dashboard loads platform pictures straight from their hosts (`unoptimized`, or a plain `<img>`), and whoever comes from `/login` inside the same document keeps that page's **enforced** policy | `features/directions/shared/media.ts:88-90`, `:100-104`; users in section 5.3 |
| 8 | The same trap at the till: from `/preise` or `/service` to `/checkout/…` inside one document the policy names no Stripe host | `web/next.config.ts:85` names Stripe on `/checkout/*` documents only |
| 9 | Every console screen loads every customer with 30 days of sign-ins, invoices and notes | `admin/live-customers.ts:84-89` |
| 10 | `refreshLive()` reads every registered store again after each action, so the full list comes again and again | `admin/live.ts:107-112`, `refreshLive` |
| 11 | An account can only log out this device | `features/account/supabase-store.ts:537-544` `logOut()`: `signOut({ scope: "local" })` |
| 12 | `/melden` is 1,090,852 B uncompressed: `features/moderation/form.ts:1` imports `zod` and the form imports that file (389,628 B of the total) | `features/moderation/report-form.tsx:9` |
| 13 | The limits on codes, passwords, reports and messages count per server instance | `lib/rate-limit.ts:61`; table in section 9.1 |

## 3. Decisions

| Question | Decision | Why |
|---|---|---|
| No week for a report window | A browser suite replaces it: every listed address in three languages, on a phone and a laptop, with the states of section 5.6, in the engines of Chrome, Safari and Firefox. The report-only header carries the same policy and the browser fires the same event for it, so the walks find a violation even while a word is still `false`; on the release commits the whole ordinary e2e suite runs under the enforcing header, because `next build` sends it | A report window shows only what visitors happened to do; the suite shows the states on purpose, and a blocked thing fails a test |
| What is enforced first | The code ships with nothing enforced. Then sign-up, login and the team area with `/api/admin/*`. At the earliest a day later the website's fixed pages | Few pages with much to protect come first; a mistake on the website would be seen by every visitor |
| What stays report-only | `/app`, creator pages, example pages, checkout, `/kuendigen`, `/widerruf`, `/design`, `/directions`, the prepared pages and unknown addresses | The programme's list; creator pages carry strangers' content and stay as they are |
| `/service` | Enforced with the website | It is a fixed marketing page like `/preise` with no picture, frame or script from elsewhere (404 while payments are off) |
| Coming from a page without the enforced policy | Sign-up, login, the team area and the checkout load themselves anew, once (`OwnDocument`, 5.4). No link in the dashboard changes | One place instead of every link, and a new link cannot forget it |
| The way back | One word per area in `lib/csp-areas.ts` (`CSP_ENFORCED`) and a new release, some minutes; or Vercel's "Instant Rollback", which needs no build and, because each switch is a release of its own, takes back only the header | A line a tired person can change |
| Report-only stays beside the enforced header | Yes. A later rule cannot take a header away, and `web/scripts/check-bookings-live.mjs:267` reads the report-only one | Two reports per violation on enforced pages; the log line now says which |
| `next dev` | Not enforced: development needs `eval` for its overlay | Enforced only when `process.env.NODE_ENV === "production"` |
| Pictures from platforms in the dashboard | Through our own optimizer, as on creator pages, instead of adding hosts to `img-src` | No visitor's or creator's browser asks YouTube; the policy stays short |
| Console reads | Six functions that count in the database; the old full list stays as the way without the migration | The owner runs migrations by hand; the live console must stay right without them |
| A streamed CSV route | Dropped. The browser reads pages of 100 with the same function | No new route, no server timeout, the same rights check; section 18 |
| Lazy `ReportForm` | Dropped. Without Zod the page is at about 701 KB | A lazy chunk of a form that is the page would only make it appear later |
| Shared limits | A table of counters in Postgres behind the memory limit, for the routes that send e-mails or let somebody guess; memory alone for the rest | Section 9.1, per route |
| A stranger types somebody else's e-mail address | May never lock that person out for the whole site: what is counted per e-mail address alone either stays in one server's memory or stops only the e-mails, not the person (9.1) | A limit against strangers must not become their tool |
| The database does not answer | The memory limit's verdict stands, after at most 1.5 seconds once, then the database is left alone for 30 seconds | A limit must never lock people out or slow every sign-in |

## 4. Order, packages, files

One short step first, then three builders side by side, then one closes. No file is in two packages.

`base (one builder, small) → policy ∥ console ∥ limits → close`

| Package | What | Files |
|---|---|---|
| **base** | the two migrations with their tests and types, the words of section 11, the new job in the demo's System card. All of it is written out in sections 11 and 12; one package, because a test holds the job's name in three languages against the migrations | `supabase/migrations/20261230100000_console_reads.sql` (new), `supabase/migrations/20261230110000_rate_limits.sql` (new), `supabase/tests/rate_limits.test.sql` (new), `supabase/tests/console_reads.test.sql` (new), `supabase/tests/ai.test.sql`, `lib/supabase/database.types.ts`, `messages/de.json`, `messages/en.json`, `messages/ar.json`, `admin/system/sample.ts`, `admin/system/sample.test.ts`, `admin/system/card.test.tsx` |
| **policy** | section 5 | `lib/csp.ts`, `lib/csp.test.ts`, `lib/csp-areas.ts` with test (new), `lib/csp-config.test.ts`, `web/next.config.ts`, `components/own-document.tsx` with test (new), `app/[locale]/(auth)/layout.tsx`, `app/[locale]/admin/layout.tsx`, `app/[locale]/checkout/layout.tsx`, `lib/supabase/browser-client.ts` with test (new), `app/api/csp-report/route.ts`, `app/api/csp-report/route.test.ts` (new), `features/directions/shared/own-image.ts` with test (new), `features/directions/shared/{media,remote-images}.ts` and their tests, `features/app/owner-picture.ts` (H1's) with its test, `features/app/form.test.ts`, only without H1 also `features/app/share-image-sheet.tsx` and `admin/creators-screen.tsx`, `web/playwright.config.ts`, `.github/workflows/ci.yml`, `e2e/csp.ts` (new), `e2e/csp-enforced-app.spec.ts` (new), `e2e/csp-enforced-stub-app.spec.ts` (new), `e2e/csp-enforced-real-app.spec.ts` (new), `e2e/security-headers-app.spec.ts` |
| **console** | section 6 | `admin/live-customers.ts`, `admin/live.test.ts`, `admin/activity/use-activity.ts` (one word, `export`), `admin/customers/{data,model,stats,trends}.ts`, `admin/customers/customers.test.ts`, `admin/customers/{questions,queries,figures,pages}.ts` with tests (new), `admin/{overview,customers-list,customer-detail,security,subscriptions,analytics}-screen.tsx`, `admin/{overview-screen,lists,customer-detail-screen}.test.tsx`, `admin/console-controls.test.ts`, `admin/bookings/{bookings-screen,booking-screen}.tsx`, `e2e/stub/supabase-stub.mjs`, `e2e/admin-hosted-app.spec.ts`, `e2e/bookings-admin-real-app.spec.ts`, `e2e/admin-reads-app.spec.ts` (new), `e2e/admin-reads-real-app.spec.ts` (new) |
| **limits** | sections 7, 8, 9 | `lib/server/shared-limit.ts` with test (new), `lib/rate-limit.ts` (its header comment), `app/api/auth/{code,verify,password,handoff}/route.ts`, `app/api/reports/route.ts`, `app/api/reports/route.test.ts`, `app/api/contact/route.ts`, `app/api/contact/route.test.ts`, `app/api/limits.test.ts`, `features/account/sign-out-others.ts` with test (new), `features/account/{types,local-store,deferred-store,supabase-store}.ts`, `features/app/settings/account-screen.tsx`, `e2e/rate-limit.spec.ts`, `e2e/sign-out-others-app.spec.ts` (new), `e2e/rate-limit-real.spec.ts` (new), `features/moderation/form.ts`, `features/moderation/form.test.ts`, `features/moderation/server/input.ts` (new, unless H1 made it), `packages/config/eslint/index.js`, `packages/config/eslint/visitor-imports.js` (new), `packages/config/test/visitor-imports.test.js` (new), `web/scripts/check-route-budgets.{mjs,d.mts}`, `lib/route-budgets.test.ts` |
| **close** | sections 14, 15 and 20, then the two release commits of 5.7 | `docs/**`, `.claude/skills/**`, the measured numbers, the final run of every gate; for the releases only `lib/csp-areas.ts` |

"policy" needs nothing from "base" and may start with it. It may be cut in two when a fourth builder is free: the pictures (5.3) before the rest, never after it.
Each package merges on its own and every merge in between works: "policy" merges with nothing enforced, and the two
others work without their migrations. `messages/*.json` and `database.types.ts` belong to "base": who needs a word that is
not in section 11 asks its owner, and does not add it.

## 5. H2.2 The enforcing policy

### 5.1 The header

New **`lib/csp-areas.ts`**. `web/next.config.ts` loads it, so it takes relative imports only; `lib/csp.ts` stays the policy
and nothing else.

```ts
import { SITE_PATHNAMES } from "../i18n/pathnames";
import { routing } from "../i18n/routing";

/** The areas whose policy (./csp) is enforced one by one. */
export type CspArea = "website" | "signIn" | "team";

/**
 * Where the site's policy is enforced (ADR next free). Everywhere else it only reports. The way back is one word: `false`
 * sends the area's pages report-only again with the next release; without a build, Vercel's "Instant Rollback".
 */
export const CSP_ENFORCED: Readonly<Record<CspArea, boolean>> = { website: false, signIn: false, team: false };

/**
 * The areas' pages, without the language; "/*" takes everything below as well. The website's are its fixed pages; the ones
 * whose address is a word of its language come from `SITE_PATHNAMES`. csp-areas.test.ts compares the list with app/[locale].
 */
const PAGES: Readonly<Record<CspArea, readonly string[]>> = {
  website: [
    "", "/portfolio", "/templates", "/changelog", "/service", "/melden", "/impressum", "/datenschutz", "/agb", "/i/*",
    ...new Set(Object.values(SITE_PATHNAMES).flatMap((names) => Object.values(names))),
  ],
  signIn: ["/login", "/signup"],
  team: ["/admin/*"],
};
const AREAS = Object.keys(PAGES) as CspArea[];
const LOCALES = routing.locales.join("|");

/** The addresses whose documents carry the enforced policy, as `source` patterns for next.config.ts. */
export function enforcedSources(on = CSP_ENFORCED): string[] {
  return AREAS.filter((area) => on[area]).flatMap((area) => [
    ...PAGES[area].map((page) => `/:locale(${LOCALES})${page.replace("/*", "/:path*")}`),
    ...(area === "team" ? ["/api/admin/:path*"] : []),
  ]);
}

/** Every address of some areas as the text of a RegExp. */
const addresses = (areas: readonly CspArea[]): string =>
  `/(?:${LOCALES})(?:${areas.flatMap((area) => PAGES[area]).map((page) => page.replace("/*", "(?:/.*)?")).join("|")})/?`;

/**
 * Where a document may have begun to be the right one for an area, as the text of a RegExp for `OwnDocument`
 * (components/own-document.tsx); null: anywhere. The team area: under the enforced policy. Sign-in: the same, or on the
 * website, also while the website only reports, because a sign-up must not load twice for everybody who came from the home
 * page. The checkout: not under the enforced policy, which names no payment provider.
 */
export function fittingStart(area: "signIn" | "team" | "checkout", on = CSP_ENFORCED, production = process.env.NODE_ENV === "production"): string | null {
  const strict = AREAS.filter((name) => on[name]);
  if (!production || strict.length === 0) return null;
  if (area === "checkout") return `^(?!${addresses(strict)}$)`;
  if (!on[area]) return null;
  return `^${addresses(area === "signIn" ? [...new Set<CspArea>([...strict, "website"])] : strict)}$`;
}
```

`web/next.config.ts` (the import of `:11` also takes `CSP_ENFORCED_HEADER`; a new one, `enforcedSources` from
`./src/lib/csp-areas`), after the checkout rule and before the spread of `BOOKING_CSP_SOURCES`:

```ts
// Next's development server needs eval for its error overlay: the policy is enforced in builds only.
const enforced = process.env.NODE_ENV === "production" ? enforcedSources() : [];
…
  ...enforced.map((source) => ({ source, headers: [{ key: CSP_ENFORCED_HEADER, value: contentSecurityPolicy(cspOptions) }] })),
```

The header comment of `lib/csp.ts` (`:5-7`) is rewritten: report-only everywhere, enforced as well on `enforcedSources`;
the sentence about a week of reports goes.

- `headers()` compares the address as it comes in, before `src/proxy.ts` rewrites it; that is why the words of every
  language stand in the list. A word of another language (`/en/preise`) redirects first.
- No new source is added to the policy, none is taken away. `'unsafe-inline'` for scripts stays (static headers, no
  nonce; ADR 0090 decision 1). So the gain is honest and limited, and the ADR says it: no script **file**, frame, form
  target, connection or picture from anywhere else; an injected inline script would still run.
- `frame-ancestors 'none'` now counts on these pages. The only frame of our own pages is the templates gallery
  (`features/examples/gallery.tsx:913`), which shows `/<locale>/p/…`; those keep `frame-ancestors 'self'` and stay
  report-only. The only other frame is the YouTube player (`features/directions/shared/players.tsx:47`), allowed.
- Vercel's comment bar on preview addresses is blocked by it. Production has none.

### 5.2 The log line

`violation()` (`lib/csp.ts:138`) also returns `mode: "enforce" | "report" | ""`, read from `disposition` of either format
(any other text → `""`). The route writes it: `csp-report img-src mode=enforce blocked=… page=…`; without a mode the
word is left out, as `source` today. On an enforced page a violation gives two lines, one per header: count only
`mode=enforce`. Nothing is stored, the limits stay.

### 5.3 Pictures that came from other hosts (before the header)

Creator pages already ask our optimizer (`MediaImage`, `features/directions/shared/creator-kit.tsx:40-80`), and the
optimizer refuses every host that is not on the list (`400 "url" parameter is not allowed`,
`next/dist/server/image-optimizer.js`). The dashboard and the team area now do the same.

1. New **`features/directions/shared/own-image.ts`**, for the two places that have no `next/image`:

```ts
/**
 * Pictures for a plain `<img>` and for a canvas on the owner's and the team's screens. The policy of these pages (lib/csp.ts)
 * allows pictures from this site and from our own Storage only, so one on another server is asked of our own image
 * optimizer, at the address next/image itself would make; a host that is not on remote-images.ts' list gets no picture.
 * No import on purpose: the dashboard's first load has no room for next/image or for the list of hosts. The widths and the
 * quality are ones next.config.ts allows (own-image.test.ts).
 */
const STORAGE_FOLDER = "/storage/v1/object/public/media/";
/** http(s), "//host" and "/\host" as browsers read it (`ABSOLUTE` in remote-images.ts). */
const onAnotherServer = (address: string): boolean => /^(?:https?:)?[/\\]{2}/i.test(address.trim());
const optimized = (address: string, width: 256 | 1920): string => `/_next/image?url=${encodeURIComponent(address.trim())}&w=${String(width)}&q=75`;

/** For an `<img>` of at most 64 px: our own files, `data:`, `blob:` and our Storage as they are, everything else through the optimizer. */
export function ownImageSrc(address: string): string {
  const project = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  const ours = project !== "" && address.startsWith(`${project}${STORAGE_FOLDER}`);
  return ours || !onAnotherServer(address) ? address : optimized(address, 256);
}

/** For a canvas: every picture on another server, our Storage included, comes from our own address, so the canvas can be saved afterwards. */
export const canvasImageSrc = (address: string): string => (onAnotherServer(address) ? optimized(address, 1920) : address);
```

   256 px serves the largest avatar in use here (`avatar-lg`, 64 px) at three device pixels; 1920 px is the height of the
   picture for a story. The whole folder with its slash is compared, so `https://<project>.supabase.co.evil.example/…` is
   somebody else's server.
2. The avatars and the picture for a story, after H1 (its item D): only `features/app/owner-picture.ts` changes.
   - `useOwnerPictureSrc` (used by `shell.tsx`, `settings/visibility-screen.tsx`, `CreatorAvatar` in `admin/creators-screen.tsx`):
     `if (found === undefined) return undefined; return typeof found === "object" ? found.src : ownImageSrc(found);`
   - `ownerPictureFile` (used by `share-image-sheet.tsx` alone): `if (!src.startsWith("sample:")) return canvasImageSrc(src);`

   Without H1: `plainImageSrc` (`media.ts:100-104`) ends with `return resolved.startsWith("sample:") ? undefined : ownImageSrc(resolved);`,
   `CreatorAvatar` (`admin/creators-screen.tsx:36-41`) calls it, and `share-image-sheet.tsx:62-63` says
   `loadImage(typeof resolved === "string" ? canvasImageSrc(resolved) : resolved.src)`; H1 then moves these three lines into its new file.
3. `remoteImageProps` changes where it stands: in `features/directions/shared/remote-images.ts` after H1's item D, without H1
   still in `media.ts:88` (H1 then moves the new one). None of its users changes
   (`features/app/{form,project-form,work-screen,editor-screen,focal-input}.tsx`, `media-kit/work-list.tsx`). It becomes:

```ts
/** next/image props for a picture in the dashboard: a platform's goes through our optimizer, as on the creator page; Storage and any other address as it is, without a referrer. */
export function remoteImageProps(resolved: StaticImageData | string) {
  if (typeof resolved !== "string" || !/^https?:/.test(resolved)) return {};
  return isProxiedImage(resolved) && !isStorageImage(resolved) ? {} : { unoptimized: true, referrerPolicy: "no-referrer" as const };
}
```

   `StaticImageData` comes by `import type` (`web/next.config.ts` loads `remote-images.ts` by a relative path).
4. Why the picture for a story goes through our own address: besides the policy this mends a fault that is there today: a picture from another host
   without CORS spoils the canvas,
   and `canvas.toBlob` (`:89-93`) then throws, so "download" and "share" do nothing for a creator whose photo lives in
   Storage. From our own address the canvas stays readable. (Read from the code, not tried in a browser: the first test
   of 13.2 row 6 must fail before the change.)

An address on a host outside the list (nothing writes one today: `lib/link-metadata.ts:121,139` stores proxied pictures,
uploads go to Storage) shows the empty round of the avatar instead of a stranger's server being asked.

### 5.4 A document of its own: sign-in, the team area, the checkout

Going from page to page inside the site keeps the document, and a document keeps the policy it was loaded with. New
**`components/own-document.tsx`**:

```tsx
"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

/**
 * Whether this document began on a page whose policy does not fit the one it shows now. `started` is the address the
 * document was loaded from (the browser's own navigation entry). The page's own address always fits, so a page that loaded
 * itself anew never does it again; a browser without the entry is left alone.
 */
export function startedElsewhere(fits: string | null, started: string | undefined, here: string): boolean {
  if (fits === null || started === undefined) return false;
  let from: string;
  try {
    from = new URL(started).pathname;
  } catch {
    return false;
  }
  return from !== here && !new RegExp(fits, "i").test(from);
}

const noSubscribe = () => () => undefined;

/**
 * Going from page to page keeps the document, and a document keeps the policy it was loaded with (lib/csp.ts). So a page
 * that needs another policy than the one people came with loads itself anew, once. `fits` comes from `fittingStart`
 * (lib/csp-areas.ts), written by the server, so the list of pages never reaches the browser. Until the new document is here
 * only `fallback` is drawn: nothing inside starts, no form can be filled in and no request goes out twice.
 */
export function OwnDocument({ fits, fallback = null, children }: { fits: string | null; fallback?: ReactNode; children: ReactNode }) {
  // The router's address, not `window.location`: Next writes that one only after the new page is drawn.
  const here = usePathname();
  const elsewhere = useSyncExternalStore(noSubscribe, () => startedElsewhere(fits, performance.getEntriesByType("navigation")[0]?.name, here), () => false);
  useEffect(() => {
    if (elsewhere) window.location.reload();
  }, [elsewhere]);
  return elsewhere ? fallback : children;
}
```

| Layout | Where | Seen meanwhile |
|---|---|---|
| `app/[locale]/(auth)/layout.tsx` | `<AuthShell><OwnDocument fits={fittingStart("signIn")}>{children}</OwnDocument></AuthShell>` | the logo and the wall of pages stand, the form comes with the new document |
| `app/[locale]/admin/layout.tsx` | around `<AdminGate>`, inside `Providers`: `fits={fittingStart("team")} fallback={<BrandSplash />}` | the splash the gate shows anyway (`features/app/gate.tsx:17-28`; after H1 `features/app/brand-splash.tsx`) |
| `app/[locale]/checkout/layout.tsx` | around `children` in `<main>`: `fits={fittingStart("checkout")}` | the header and the footer of the checkout |

- The address stays, `?next=…` and `?package=…` included; the reload replaces no entry of the history.
- With the areas off, in development and for a page opened by its address, `OwnDocument` is `children` and nothing else.
- Who loads a page twice: people who log out in the dashboard and a team member who opens the team area from the rail. From
  the website to the sign-up nobody does; from a creator's or an example page the way there is a plain `<a>`
  (`features/directions/shared/dock.tsx:20`), a new document anyway.
- The checkout is why no order can start twice: `checkout-pro.tsx:44-60` posts to `/api/checkout/pro` as soon as it is
  drawn; it is not drawn in the document that goes. The links to `/checkout/*` stay as they are (`pro-sheet.tsx:43`,
  `plan-screen.tsx:345`, `pricing-summary.tsx:98`, `pages/pricing-page.tsx:91`, `service-page.tsx:67`, and the way back from the
  sign-in). Payments are off on production; this keeps them working on the day they are switched on.
- **Logging out must outlive the reload.** `auth.signOut({ scope: "local" })` forgets the session in the browser first and
  only then tells the server (`GoTrueClient.js` `_signOut`, auth-js 2.119.0), so the request can be cut off by the login page that
  loads itself. `lib/supabase/browser-client.ts` hands the client a `fetch` that lets it finish:

```ts
/** Logging out may be followed at once by a page that loads itself anew (components/own-document.tsx): the request that ends the session on the server outlives it. */
const fetchToTheEnd: typeof fetch = (input, init) => fetch(input, typeof input === "string" && input.includes("/auth/v1/logout") ? { ...init, keepalive: true } : init);
```

  as `global: { fetch: fetchToTheEnd }` beside `cookieOptions` (`createBrowserClient` passes `global` on; the auth client takes
  `settings.global.fetch`). In a Firefox older than 133, which knows no `keepalive`, the browser has forgotten the session all
  the same; only its row on the server stays until it ends by itself.

### 5.5 What the policy allows that these pages use

Checked in the code, so that nobody has to search again: no `WebSocket`, no Realtime channel, no `Worker`; the service
worker belongs to `/app` and is our own file; `EventSource` is not used; `fetch` goes to our own routes and to the
Supabase project (in `connect-src`); `fetch` of a `blob:` or `data:` address does not occur; the second step's QR code is
a `data:` picture (allowed); order photos are signed addresses of the Supabase project (allowed by `cspOptions`, which
`next.config.ts:62` fills only with real accounts); downloads use `blob:` links, which no directive governs; Zod's
`new Function` probe is switched off in `instrumentation-client.ts`.

### 5.6 The evidence

`e2e/csp.ts` (new) takes `Violation`, `collectViolations`, `expectNone`, `sweep` out of `security-headers-app.spec.ts`,
adds `disposition` to a violation, and three helpers:

- `isEnforced(page)`: asks the open document to load `https://csp-probe.invalid/x.png` and answers whether a
  `securitypolicyviolation` with `disposition === "enforce"` came within two seconds. Reports whose `blocked` names
  `csp-probe.invalid` never count as violations. Without this a green run could mean "no header".
- `mark(page)` sets a value on `window` before a click, `sameDocument(page)` says whether it is still there: a test about
  going from page to page cannot pass by a full load, and one about a new document cannot pass without it.
- `on`: `CSP_ENFORCED`, imported from `../src/lib/csp-areas`. The specs expect the header exactly where the code says so:
  they are green with every word `false` (then they prove that nothing is enforced and that the walks violate nothing), and
  they are the evidence once a word is `true`.

`e2e/csp-enforced-app.spec.ts` (demo build, projects `desktop` and `mobile`; every test ends with `expectNone`):

| Test | Pages and states |
|---|---|
| headers | every address of `enforcedSources` for the areas that are on, in de, en, ar, has both headers with the same value (the header comes with a 404 as well: `/de/service` in this build); every address of an area that is off, `/de/app`, `/de/p/ronja-feldkamp`, `/u/mira`, `/mira`, `/de/checkout/pro`, `/de/design`, `/de/nothing-here`, `/api/collect` have the report-only one alone |
| it really blocks | `isEnforced` on `/de`, `/ar/pricing`, `/de/login`, `/de/admin` as their area says; never on `/de/app`, never on `/de/p/ronja-feldkamp` |
| the website, three languages | each address opened, scrolled to the end, plus: home with the phone menu open, the people search with a name typed, the playground with another look and a typed name, the deck turned, the story picture drawn, a question opened, light/dark switched, the language switched; `/templates` with a filter and the preview dialog (wait for the heading **inside** the frame); `/portfolio`; `/kontakt` and `/melden` sent empty, and `/melden` sent (its route answered in the browser) |
| sign-up and login | `/signup?name=…`, `/signup?template=pulse&accent=ff7a00&display=Juno`, `/signup?kind=music&look=nocturne`, the code step, a wrong code, the code, on into `/app/welcome` through every step (`sameDocument`); `/login` to the code step and in |
| the team area | the gate, a wrong code, the code; **wait for the heading of each screen**: Overview, `/admin/creators` (its pictures come from `/_next/image`, none from another host), one creator's editor, `/admin/preview/<slug>` with a YouTube card tapped, customers, one customer with every tab, subscriptions, analytics, activity, security, team with its dialog, templates, referrals, reports, orders; ⌘K with a word typed; the account menu |
| from the login into the dashboard | sign in at `/de/login`, `sameDocument`; Home, the page editor with a YouTube video in it, Work, the media kit, the share sheet with the QR code and the picture for a story (`download` gives a PNG), a photo chosen in the editor, settings |
| a document of its own | signed in as a member of the team: `/de/app`, `mark`, the rail's "Teambereich" → `/de/admin`; `/de/app/settings`, `mark`, "Abmelden" → `/de/login?next=…`. With the area on: a new document, `isEnforced`, the address unchanged, the form takes a typed address, one load and no second; with it off: the same document. From `/de` to `/de/signup`: always the same document |
| from the website to a page | the hero deck's page in front, one of `/de/portfolio`: these links are plain `<a>` (`hero-deck.tsx:227`, `strip.tsx:41`, `portfolio/landing.tsx:197-252`), so a new document without the enforced header; the YouTube card there plays |

No test asks the internet: pictures through `/_next/image?url=https…` and the platforms' own hosts are answered by the test
with a small PNG (`page.route`), and the second kind is written down, because none may be asked. The browser applies the
policy before `page.route` sees a request, so a blocked one still shows as blocked.

**The other engines.** `web/playwright.config.ts` gets, only with `E2E_OTHER_BROWSERS=1`, three more projects that run
`csp-enforced-app.spec` alone: `webkit` (`devices["Desktop Safari"]`), `webkit-phone` (`devices["iPhone 15"]`) and `firefox`
(`devices["Desktop Firefox"]`), each with `launchOptions: {}`, because `PW_CHROMIUM_PATH` names a Chromium.
`.github/workflows/ci.yml` gets the job `e2e-csp-browsers` ("Enforced policy in WebKit and Firefox"), built like `e2e` (`:58-82`) but for
three things: `env: E2E_OTHER_BROWSERS: "1"`, `playwright install --with-deps webkit firefox`, and the run
`playwright test e2e/csp-enforced-app.spec.ts --project webkit --project webkit-phone --project firefox`. The build machine here has
only Chromium, so this job is where Safari's and Firefox' engines are asked; it must be green on both release commits. A
case one engine cannot run for a reason that is not the policy (say, a download on the phone) is skipped by name with
the reason beside it, never the whole test.

`e2e/csp-enforced-stub-app.spec.ts` (`E2E_STUB=1`, a build with payments in test mode, by hand like every stub spec): `/de/preise` → "Pro" →
`/de/checkout/pro` and `/de/service` → a package → `/de/checkout/service?package=…`, with Stripe.js answered in the browser as in
`security-headers-app.spec.ts` ("no violation on a real creator page…"): the field of the payment form is visible,
`/api/checkout/pro` (or `/service`) was asked exactly once, and with the website on it is a new document; the same through
the sign-in on the way. `/de/service` itself is walked here, scrolled to the end.

`e2e/csp-enforced-real-app.spec.ts` (`@real`): setting up the second step (the QR picture), an order with photos
(`naturalWidth > 0`: a signed address), one customer, bookings and one booking, reports with a hidden block, the System
card; `/de/login` by e-mail code and on into `/de/app` with a picture uploaded; "Abmelden" in the dashboard: the request
`/auth/v1/logout?scope=local` was answered although the login page loaded itself anew.

### 5.7 The releases and the way back

| Release | What changes | Before it | After it |
|---|---|---|---|
| **0** | everything of this phase, the three words `false`: no browser blocks anything new | the gates of section 15 | the pictures of section 5.3 stand in the dashboard and in "Creators" |
| **1** | one commit, one line: `signIn: true, team: true` | every gate of section 15 on that commit, `e2e-csp-browsers` green | the next day: the look below |
| **2** | one commit, one word: `website: true`, at the earliest a day after 1 | the same on that commit, and a day of log lines without one of ours | the next day and a week later: the look below |

"close" makes both commits at once, on two branches, so that CI runs on them while release 0 goes out. Each release holds
nothing else: "Instant Rollback" then takes back the header and nothing besides.

**The look** (whoever releases): `/de`, `/en/pricing`, `/ar`, `/de/login`, `/de/signup`, `/de/admin` on the live address with the browser's
console open, on a laptop **and on a real iPhone in Safari** (there: every page looks as before, a code can be asked for and
typed); then Vercel's log for `csp-report` with `mode=enforce`. A line with an address of ours in it that a visitor needs is a
reason to go back; lines about browser extensions (`chrome-extension`, `moz-extension`, unknown hosts on one visitor's
page) are not.

**The way back:** first "Instant Rollback" in Vercel (seconds, no build), then the word back to `false` in `lib/csp-areas.ts`
and a release, so that the next one does not bring the header again.

## 6. H2.4 The console asks for what it shows

### 6.1 The functions

Section 12.2 holds the SQL. All six are for signed-in team members and check the member's right first.

| Function | Right | Answers | Asked by |
|---|---|---|---|
| `admin_customers_page(search_text, plans, statuses, place, sort, page, size)` | `customers.view` | one page (25 rows, 100 at most), the total, the page it is, all countries | Customers, the list in Subscriptions, the CSV file |
| `admin_customer(target)` | `customers.view` | one customer, as `admin_customers()` gives them | one customer |
| `admin_customer_lookup(target, page_name)` | `customers.view` or `bookings.view` | id, name, address, status | Bookings |
| `admin_overview(range_days, months)` | `customers.view` or `analytics.view` | counts, the five newest | Overview, Subscriptions |
| `admin_analytics()` | `analytics.view` | counts | Analytics |
| `admin_sign_ins_page(pane, page, size)` | `security.view` | one page of the sign-in log with its flags, the tiles' numbers | Security |

Prices stay in the web: the database says how many pay, `PLAN_PRICE.pro` (`admin/customers/model.ts:18`) makes the money.
`admin_blocked_ips()` stays as it is (addresses, no customers). `admin_customers()` and `admin_page_stats()` stay in the
database and in the code as the way without the migration.

### 6.2 Files

**`admin/customers/questions.ts`** (new, no React): the way to ask.

```ts
export interface Answer<T> { value: T | null; failed: boolean }

/** Answers by question, for as long as somebody looks or shortly after: `liveStore` (../live.ts), one per question. */
export function liveQuestions<Q, T>(load: (question: Q) => Promise<T>)
// → withTeam({ subscribe(question, listener), get(question), refresh(), forget() })
```

- One `liveStore<Answer<T>>` per `JSON.stringify(question)`; the first subscriber starts the read. `load` that throws →
  `{ ...shown, failed: true }`, caught inside the store's loader (`liveStore` has no catch): the figures from before stay.
- `refresh()` reads again what somebody looks at and throws the rest away; `forget()` empties everything (sign-out,
  through `withTeam`). At most 20 answers: the oldest one nobody looks at goes first. Who comes back to a kept answer sees it
  at once and it is not read again: like the whole list today, it is as old as the last refresh.
- `askConsole(name, args)`: `browserSupabase().rpc(name, args)`; `missingFunction(error)` (`admin/billing.ts`) → `listMode.on()` and throw;
  `mfaRefusal(error) === "mfaRequired"` → `void backToGate()` and throw; any other error → throw. The same order as
  `admin/activity/read.ts` (`refused`).
- `listMode`: a store with `get()`, `subscribe()`, `on()`; off at each page load, on for the rest of it once one of the six
  is missing. Then every hook below works from the old list. It is switched on before the read throws, so the screen goes from
  "reading" to the list's own "reading" and never shows the failure between them. A database that has the functions never
  loads the list.
- Every question carries the member's account id (`liveTeam()`, `account`), so that an answer to one account is never
  shown to another.

**`admin/customers/pages.ts`** (new, pure): the rules of the list and the log, taken out of the screens for the demo and
the list mode, with the very same behaviour: `customersPage(customers, query, now)` from
`customers-list-screen.tsx:111-138`, `signInsPage(customers, blocked, { pane, page }, now)` from
`security-screen.tsx:211-230`. Types:

```ts
export interface CustomerQuery { search: string; plans: readonly Plan[]; statuses: readonly Status[]; country: string; sort: Sort | "started"; page: number }
export interface CustomersPage { rows: Customer[]; total: number; page: number; countries: string[] }
export interface SignInRow { login: LoginEvent; customer: Pick<Customer, "id" | "name">; flags: RiskFlag[] }
export interface SignInsPage { rows: SignInRow[]; total: number; page: number; counts: Record<"all" | "failed" | "risky", number>; figures: { signIns: number; failed: number; burst: boolean; newDevices: number } }
```

**`admin/customers/figures.ts`** (new, pure): one shape for the screens, two ways to it.

```ts
export interface Figures {
  numbers: Pick<Kpis, "customers" | "active7" | "suspended" | "trialing" | "pastDue" | "views">;
  trends: KpiTrends;                       // customers/trends.ts, unchanged
  signups: DayCount[];                     // one per day of the range
  mrrMonths: DayCount[];                   // oldest first; empty without billing.view
  invoiceMonths: number[];                 // cents of paid invoices per month, as many as mrrMonths
  invoicesBefore: number;                  // the same span of the month before
  states: Record<"pro" | SubscriptionStatus, number>;
  trialsEnding: number;
  risky: number | null;                    // null without security.view
  countries: Share[];                      // every key; the screen folds them
  devices: Share[];
  newest: Customer[];
}
export function figuresOf(customers, blocked, now, rangeDays, months): Figures       // demo and list mode: kpis, kpiTrends, signupsPerDay, mrrByMonth, shares, riskFlags as today
export function figuresFrom(answer: unknown): Figures                                 // admin_overview; throws on an answer it cannot read
export function revenueFrom(figures: Figures, orders: readonly OrderMoney[], now: number): Trend
export type Cohort = ReturnType<typeof cohorts>[number];                                // customers/stats.ts:128
export interface AnalyticsFigures { customers; weeks: DayCount[]; funnel: Share[]; cohorts: Cohort[]; countries; kinds; templates; languages; systems; browsers; views; clicks; visited }
export function analyticsOf(customers, now): AnalyticsFigures
export function analyticsFrom(answer: unknown): AnalyticsFigures
```

How the answer becomes the numbers: `mrr` = `paying × PLAN_PRICE.pro`; `conversion` = `paying ÷ customers` (0 without
customers); of the twelve `moments` the first is the start of the range (`previous`) and the last is now (`value`);
`churn` = `ended ÷ base`, 0 where `base` is 0, the first of the two for the range, the second for the one before;
`revenueFrom` adds the orders' part (`revenueThisMonth([], orders, now, months)`, `customers/trends.ts:169`) to
`invoiceMonths`, `invoicesBefore`. `cohorts[].cells` = `kept ÷ size`, `null` stays `null`, 0 where `size` is 0.
In `customers/stats.ts`, `shares(values, top)` is cut in two: `foldShares(list, top)` is its second half and is exported,
because the database gives the counts and the screen folds them into `REST`. `customers/trends.ts` exports `trend`.

**`admin/customers/queries.ts`** (new, `"use client"`): the hooks. Each has a demo half and a real half, chosen once by
`supabaseEnabled` as `useCustomers` is (`customers/data.ts:194`).

```ts
export interface Shown<T> { ready: boolean; failed: boolean; busy: boolean; now: number; value: T | null; viewsMeasured: boolean; viewsFailed: boolean; withheld: (role: Role) => boolean }
export function useCustomersPage(query: CustomerQuery): Shown<CustomersPage>
export function useCustomer(id: string): Shown<Customer | "none"> & { signedOut: readonly string[] }
export function useFigures(question: { range: number; months: number }): Shown<Figures>
export function useAnalytics(): Shown<AnalyticsFigures>
export type LogPane = "all" | "failed" | "risky";
export function useSignInsPage(question: { pane: LogPane; page: number }): Shown<SignInsPage>
export function useBlockedIps(): { ready: boolean; failed: boolean; list: BlockedIp[] }
export type KnownCustomer = Pick<Customer, "id" | "name" | "username" | "status">;
export function useCustomerLookup(): (page: string) => Promise<KnownCustomer | "none" | null>      // null: could not be read
export function useKnownCustomer(id: string | null): { ready: boolean; failed: boolean; now: number; customer: KnownCustomer | null }
export function readCustomersForExport(query: CustomerQuery): Promise<{ rows: Customer[]; now: number; viewsMeasured: boolean } | null>
```

- **Another question is on its way:** the rows shown stay, `busy` is true. The first answer ever → `ready: false`.
- **It failed:** when only `page` differs from what is shown, the rows stay with `failed: true` (the notice `admin.customers.stale`, "Das sind die
  Zahlen von vorhin. …", of `CustomersGate` stands above them); when a filter, the search or the range differs, `ready: false`,
  `failed: true`: rows of another filter never stand under this one.
- **`now`** is the database's `now`, parsed; the demo's and the list's as today.
- `withheld`: in list mode `figuresWithheld(access, role)` as today (`customers/data.ts:177`), else always `false`: the six
  functions stand only on a database with `orders.view` (the guard in 12.2), which is what `figuresWithheld` asks about, and
  they leave out themselves what the **signed-in member** may not see. That is not the same as the role an owner has chosen
  under "view as": the owner's own answer is whole. So every `can(…)` and `moneyShown` in the screens stays exactly where it
  is, and `null` comes in addition (an editor's own answer has no people, no money and no risk count).
- `viewsMeasured` from the answer, `false` until the first one; `viewsFailed` in list mode as today, else `false`: the views
  are part of the same answer.
- **The order of the list** goes into the question as it stands in the address, with one exception: "revenue" without
  `billing` is "newest", as today (`customers-list-screen.tsx:107`). "views" is asked for before anybody knows whether views
  are measured, so the database decides (it falls back to the newest, 12.2) and the list half does the same: `views` becomes
  `newest` while its `viewsMeasured` is false. The answer's `viewsMeasured` then only decides what the order menu offers and
  shows: until the first answer the order of the address, after it "newest" where views are not measured.
- Rewards: rows and the customer go through `withRewards(rows, queue.rewards)` with `useReferralQueue()` as today
  (`customers/data.ts:166-171`).
- `signedOut` for one customer: the rule of `customers/data.ts:178-183` on that customer's sign-ins.
- In question mode `useLiveCustomers()` must not run, or its first subscriber loads everything. `live-customers.ts` gets
  `useLiveCustomers(wanted: boolean)`: not wanted → no subscription and the empty state. Its store registers itself so
  that a refresh after an action does not load the list either:

```ts
const customers = liveStore<LiveCustomers>(NO_CUSTOMERS, …);
withTeam({ refresh: () => (listMode.get() ? customers.refresh() : Promise.resolve()), forget: customers.forget });
```

  `askCustomers()` stays for list mode. `useCustomers()` stays exported from `customers/data.ts` for the two halves above
  and for nothing else (`console-controls.test.ts` says so, section 13.3).

### 6.3 The screens

No layout, class or word changes except those named here.

| Screen | Reads now | Changes |
|---|---|---|
| Overview (`overview-screen.tsx:117-157`) | `useFigures({ range, months: 6 })` | the nine `useMemo` go; `countries` and `devices` through `foldShares(…, 6)`; `newest` from the answer; `risky` null → no row, also where `can("security.view")` is true for the chosen role. While another range is read the tiles keep the old numbers with `aria-busy` on the `<dl data-kpis>`; the range control stays usable. **When that read fails**, the gate says so in place of the tiles, but the control stays (`:309` today draws it only for `ready \|\| loading`): the screen remembers that it has shown figures once (`const [seen, setSeen] = useState(false); if (ready && !seen) setSeen(true);`) and draws it for `ready \|\| loading \|\| seen`. Choosing the former range shows its kept answer at once |
| Subscriptions (`subscriptions-screen.tsx:60-73`) | `useFigures({ range: 30, months: 12 })` and `useCustomersPage({ plans: ["pro"], statuses: filter === "all" ? [] : [filter], sort: "started", page, search: "", country: "" })` | filter counts from `states`; "Rechnungen" shows `sub.invoiceCount ?? sub.invoices.length` (`invoiceCount?: number \| undefined` joins `Subscription` in `customers/model.ts:37`); "Pro auf Lebenszeit" counts `queue.rewards` with the kind `pro_for_life` that are not revoked. `arpu` = `trends.mrr.value ÷ trends.paying.value`. Two reads, one gate: `ready` when both are, `failed` when either is |
| Analytics (`analytics-screen.tsx:35-57`) | `useAnalytics()` | the memos go; `breakdown` folds with `foldShares`, 8 / 8 / 6 as today |
| Security (`security-screen.tsx:211-230`) | `useSignInsPage(…)`, `useBlockedIps()` | The pane "Gesperrt" needs the tiles' numbers and no page of the log. It asks the question that was asked last, and when the screen opens on it (a link, a reload) the first page of "Alle": `const [kept, setKept] = useState<{ pane: LogPane; page: number }>({ pane: "all", page: 0 });`, during render `if (pane !== "blocked" && (kept.pane !== pane \|\| kept.page !== page)) setKept({ pane, page });`, and `useSignInsPage(pane === "blocked" ? kept : { pane, page })`. `LogRow` takes `customer: Pick<Customer, "id" \| "name">` |
| Customers (`customers-list-screen.tsx:100-164`) | `useCustomersPage(…)`, the search after 300 ms (`useSettled`, exported from `activity/use-activity.ts`, D6) | the sheet's button "… anzeigen" shows the number only when not `busy`, else `ui("filter.done")`; the CSV file: 6.4 |
| one customer (`customer-detail-screen.tsx:166-207`) | `useCustomer(id)`, `useBlockedIps()` | `"none"` → the screen for a customer who is not there; not read → the gate; both as today |
| Bookings (`bookings/bookings-screen.tsx:56-94`, `:237-249`; `booking-screen.tsx:83`, `:125`) | `useCustomerLookup()`, `useKnownCustomer(id)` | a page that is not there → "unknown", not read → "failed", exactly as today; the booking's creator is a link once `useKnownCustomer` knows them |

**Turning a page.** "Zurück" and "Weiter" change the address at once; the page number and the rows change with the answer.
The button that was pressed gets `loading` (it keeps its focus: the kit's `loading` sets `aria-busy` and
`data-loading`, not `disabled`; `packages/ui/src/button.tsx:156,171`), the other one is `disabled` meanwhile, the list has
`aria-busy`. Number, total and page come from the answer, so a page past the end shows the last one and the address is put
right with `history.replaceState` through `set({ page })`. The line with the count is a `role="status"` already and speaks
the new number. No motion, no skeleton over rows that are there. Phone, laptop, Arabic, light and dark: as today, because no
element is added.

### 6.4 The CSV file

`exportCsv` (`customers-list-screen.tsx:152-164`): the button gets `loading`; `readCustomersForExport(query)` asks pages of
100 one after the other until it has `total` rows (each id once; a customer who signs up meanwhile cannot make it run on:
it stops after `ceil(total ÷ 100) + 1` pages) → `null` when one page failed → toast `exportUnread`, no log entry, no file.
Then the log, then the file, as today ("Log first; no log, no file"). In the demo and in list mode the rows are the ones in
this browser. The rights are those of today: the button needs `customers.export`, the rows need `customers.view`, the log
is written by `admin_customers_exported`.

### 6.5 Before the migration has run

`admin_overview` answers `PGRST202` (function not found) → `listMode.on()` → the screen reads `admin_customers()` as
today. One small question more per page load, nothing else changes: the rule for editors on an old database
(`customers/access.ts`) stands in the list's own read. After the migration the list is never asked for again, without a new
release.

## 7. H2.5 Log out every other device

New **`features/account/sign-out-others.ts`**. `auth.signOut({ scope: "others" })` of auth-js 2.119.0 may not be used: it
answers `{ error: null }` also when the server said 401, 403 or 404, that is when **this** device is not signed in any more
and nothing was ended (`GoTrueClient.js:3488-3510`), and the screen would say "Erledigt". The call below it says the truth
(`GoTrueAdminApi.js:67-85`; it needs the member's own token and no key).

```ts
import type { SupabaseClient } from "@supabase/supabase-js";

export type SignedOutOthers = { ok: true } | { ok: false; error: "signedOutHere" | "serverError" };

/** The answers with which Supabase says that this session is over: ended from another device, or the account is gone. */
const OVER = new Set([401, 403, 404]);

/**
 * Ends every other session of the account; this one stays. `signedOutHere`: this device is not signed in any more, so nothing
 * was ended. Not `auth.signOut({ scope: "others" })`: that one reports success in this very case (auth-js 2.119.0).
 */
export async function endOtherSessions(auth: SupabaseClient["auth"]): Promise<SignedOutOthers> {
  const { data, error: unread } = await auth.getSession();
  // The token had to be renewed and the server was not reached: nobody knows. Without a session there is nothing to ask with.
  if (!data.session) return { ok: false, error: unread?.name === "AuthRetryableFetchError" ? "serverError" : "signedOutHere" };
  const { error } = await auth.admin.signOut(data.session.access_token, "others");
  if (!error) return { ok: true };
  // "session_not_found" arrives as AuthSessionMissingError, with a status of its own.
  return { ok: false, error: error.name === "AuthSessionMissingError" || OVER.has(error.status ?? 0) ? "signedOutHere" : "serverError" };
}
```

- `features/account/types.ts`, beside `logOut()`: `/** Ends every other session of this account; this device stays signed in. Real accounts only. */ signOutOthers(): Promise<SignedOutOthers>;`
  - `supabase-store.ts`: `signOutOthers(): Promise<SignedOutOthers> { return endOtherSessions(this.client().auth); }`.
  - `deferred-store.ts` (the library may not load on a bad line; the button must not stay busy for that):
    `signOutOthers = async (): Promise<SignedOutOthers> => { try { return await (await this.load()).signOutOthers(); } catch { return { ok: false, error: "serverError" }; } };`
  - `local-store.ts`: `signOutOthers(): Promise<SignedOutOthers> { return Promise.resolve({ ok: true }); }` (never offered there).
- `features/app/settings/account-screen.tsx`, `SignInsGroup`: after the list, inside the same `FieldGroup id="signins"`,
  only when `!accountStore.demo && !useAppMode()` (`features/app-mode/use-app-mode.ts`, called at the top of the component). In Linkyo's iPhone app the dashboard's session and the app's own are two
  (ADR 0088): "every other device" would log the app itself out.

```tsx
<Button variant="secondary" size="md" className="pointer-coarse:h-control-lg justify-self-start" loading={ending} onClick={() => setAsked(true)}>
  {t("signOutOthers")}
</Button>
<ConfirmDialog open={asked} onOpenChange={setAsked} title={t("signOutOthersTitle")} description={t("signOutOthersBody")}
  confirmLabel={t("signOutOthers")} cancelLabel={t("cancel")} destructive={false} onConfirm={() => void end()} />
<ConfirmDialog open={over} onOpenChange={setOver} title={t("signInAgainTitle")} description={t("signInAgainBody")}
  confirmLabel={t("signInAgain")} cancelLabel={t("cancel")} destructive={false} onConfirm={() => accountStore.logOut()} />
```

- `ending`, `asked` and `over` are three `useState(false)`, `tAuth = useTranslations("auth")`, `toast` as in the other groups of this
  file. `end()`: `setEnding(true)`; `const done = await accountStore.signOutOthers()`; `setEnding(false)`. Then:
  - ok → `toast({ title: t("signOutOthersDone"), tone: "success" })`;
  - `serverError` → `toast({ title: tAuth("errors.serverError"), tone: "danger" })`;
  - `signedOutHere` → `setOver(true)`. A dialog and no message at the edge, because "Neu anmelden" leaves the page: `logOut()`
    forgets the session of this browser, the gate leads to `/login?next=/app/settings/account`, and after the code they stand
    here again.
- `destructive={false}`, because nothing is lost (the kit's default is `true`, `packages/ui/src/dialog.tsx:49`). Both dialogs
  start on "Abbrechen", Escape closes them, focus goes back to the button: all of it the kit's.
- It shows also when the list of sign-ins is empty: sign-ins older than 30 days are gone from the list, their sessions are not.
- Honest words: a device that is open keeps its access until its token ends, one hour at most (`supabase/config.toml`
  `jwt_expiry = 3600`). The dialog and the message say so.
- Black and grey like the rest of `/app`; the button is as high as "Konto löschen" (44 px to a finger). Arabic: the button
  stands at the right edge by `justify-self-start`.
- D5 owns this file until it is merged; build on its result.

## 8. H2.6 `/melden`

H1 (its items C1 and C3) takes `zod` out of `form.ts` and makes `lib/is-email.ts` and `features/moderation/server/input.ts`.
When it is in, item 1 is done and 2, 3 and 4 remain. Otherwise:

1. `features/moderation/form.ts` keeps the rules and loses `zod`: `isEmail` comes from `lib/is-email.ts` (make it as H1's C1
   writes it: `export const isEmail = (value: string): boolean => isKitEmail(value.trim());`, `isKitEmail` from
   `@linkyo/blocks/rules`), still with `value.length <= LIMITS.email.max`. `reportInputSchema`, `ReportInput` and `trimmed` move
   unchanged to **`features/moderation/server/input.ts`** (first line `import "server-only";`). Importers:
   `app/api/reports/route.ts:2`, `features/moderation/form.test.ts:3`.
2. The rule: `packages/config/eslint/visitor-imports.js` exports

```js
/** Pages strangers open never load the dashboard's code. */
export const VISITOR_FOLDERS = ["**/features/moderation/**", "**/features/legal/**", "**/features/bookings/visitor/**"];
export const visitorImportOptions = {
  ...lucideAliasOptions,
  patterns: [{ regex: "^(?:@/|(?:\\.{1,2}/)+)(?:features/)?app(?:/|$)", message: "Pages strangers open must not load the dashboard's code (features/app). Move the shared part to @linkyo/ui or lib." }],
};
```

   and `packages/config/eslint/index.js` adds, after the Laufbahn entry (`:61-64`),
   `{ files: VISITOR_FOLDERS, rules: { "no-restricted-imports": [LUCIDE_ALIAS_SEVERITY, visitorImportOptions] } }`: a second
   entry replaces the first one's options, so the icon rule is repeated in it. `features/app-mode/*` stays allowed. ESLint
   9.39.5 knows `regex` in `patterns` (`lib/rules/no-restricted-imports.js:97`).
3. The budget: a row `"/[locale]/melden": 750_000` in `RAW_BUDGETS` of `web/scripts/check-route-budgets.mjs`. H1's item K makes
   that list; if it is not there yet, make it as H1 describes it: `export const RAW_BUDGETS = Object.freeze({ … });` beside
   `PAGE_CODE_RATCHETS`, checked in `ratchetResults` (`:518-532`) against `routes[route].total.raw` in a row named
   `first load <route> (uncompressed)`, a missing route fails; in `check-route-budgets.d.mts` the constant, and `raw: number`
   beside `gzip` in the type of `total`.
4. `features/legal/**` is only read by the rule; no file in it changes.

## 9. H2.7 Limits for the whole site

### 9.1 Per route

"Memory" is `lib/rate-limit.ts`: per server instance, gone with it. "Whole site" is the new table.

| Route | Today in memory | What else stands behind it | Now | Why |
|---|---|---|---|---|
| `POST /api/auth/code` | 30 per address, 10 per e-mail in 15 min (`:30-31`) | Supabase's own limit on e-mails and its wait between two; blocked addresses | **whole site**, three counts: 30 per address in 15 min; 10 per e-mail **together with** the address in 15 min; 20 e-mails to one address in 10 min (below) | every answer sends an e-mail |
| `POST /api/auth/verify` | 40 / 10 in 15 min (`:30-31`) | 8 logged failures per account in 15 min, counted in the database (`recent_failures`) | **whole site** for the address; memory for the e-mail | somebody guesses six digits; per account the database counts already |
| `POST /api/auth/password` | 40 / 10 in 15 min (`:20-21`) | the same | the same | the few accounts that have a password; no screen offers one (ADR 0035), the address answers anyway |
| `POST /api/auth/handoff` | 60 per address, 10 per account in 10 min (`:25-26`) | needs a valid token | **whole site** for the account; memory for the address | each answer makes a way into an account |
| `POST /api/reports` | 10 per address, 5 per e-mail an hour (`:20-21`) | the same report twice is one (`submit_report`) | **whole site**, both | sends an e-mail to an address somebody typed |
| `POST /api/contact` | 5 per address, 3 per e-mail an hour, 100 a day (`:24-26`) | none; the form is closed without mail | **whole site**, all three | sends an e-mail; "100 a day" is meant for the site, not per server |
| `POST /api/admin/verify` | 5 per address in 10 min | 400 ms; with real accounts the code is off and the team has its second step | memory | exists in the demo only |
| `POST /api/admin/bookings` | 120 per address, 30 per member a minute (`:17-18`) | team right, second step; hourly limits of the bookings in SQL | memory | a member's own work |
| `POST /api/import-links` | 10 per address in 10 min | safe fetch, one page, size cap | memory | costs one request; Firewall if it is ever abused |
| `GET /api/link-metadata` | 60 per address a minute | answers are kept a day at the edge | memory | reads only |
| `POST /api/csp-report` | 60 per address a minute | nothing is stored | memory | a counter in the database would cost more than the line |
| `POST /api/client-error` | 20 per address a minute | own pages only; one row per kind of failure | memory | the same |
| `GET /api/username` | 60 per address in 10 min | answers yes or no | memory | asked while typing |
| `POST /api/app/page` | 120 per address, 30 per account a minute | needs a valid token; the row's own rights | memory | writes one's own page only |
| `POST /api/account/publish` | 60 / 10 a minute | needs a valid token | memory | the same |
| `/api/event-feeds`, `/lookup` | 30 / 10 an hour, 60 / 30 in 10 min | daily quotas in SQL | as today | counted in SQL already |
| `/api/event-feeds/sync` | none | gap, lease and quota in SQL | as today | the same |
| `/api/bookings/**`, `/api/booking-feed/[token]` | per route (`features/bookings/server/guard.ts:28-40`); the owner's 120 / 60 a minute | `booking_limits` | as today | the same |
| `/api/withdrawals`, `/api/cancellations` | none | `form_limits` | as today | the same |
| `/api/ai/runs/**`, `/api/ai/quota` | none | a signed-in account; quotas and the day's budget in SQL | as today | the same |
| `GET /api/auth/confirm` | none | a long token that works once, from an e-mail; Supabase's own limit | none | nothing to guess |
| `POST /api/collect` | none | own pages only, robots left out | none | counts a visit; ADR 0081 |
| `/api/checkout/{pro,service,consent}`, `/api/billing/portal`, `/api/orders/[id]/briefing`, `/api/proposals/[id]/revision`, `/api/prepared`, `/api/account/{delete,revalidate}` | none | a signed-in account, its own things only | none | nothing to guess, no e-mail to a typed address |
| `/api/checkout/plan`, `/api/session/context`, `/api/people/[locale]` | none | a day of the month; the caller's own address; a file | none | read only, nothing private |
| the other `/api/admin/**` | none | the member's right and the second step | none | team only |
| `/api/maintenance/**`, `/api/stripe/webhook` | none | a secret, a signature | none | machines only |

**Somebody else's e-mail address.** A limit per e-mail address alone, counted for the whole site, would let a stranger lock
a person out: ten requests in their name, and they wait. So:

- *A code is asked for.* The person who asks again and again is counted by e-mail **and** address together; they get today's
  answer (429 "tooManyAttempts"). The e-mails to one address are counted as well, whoever asks: 20 within ten minutes, a
  code's life (`supabase/config.toml` `otp_expiry = 600`). Above that no e-mail goes out, and the answer is the usual one,
  `{ ok: true, pending: "code" }`: the last e-mail's code is still good, a new one would only replace it. The route writes one
  line to the log, without the address.
- *A code or a password is tried.* The count per e-mail address stays in one server's memory, as today. What holds for the
  whole site is the count per address and the database's own (`recent_failures`).
- *A report, a message.* The counts per e-mail address do hold for the whole site: they keep a stranger from filling
  somebody's mailbox with receipts, and being refused costs an hour, not an account.
- What remains, and is so today: whoever types eight wrong codes for somebody's address stops the typing of codes for that
  account for 15 minutes. The link in the e-mail still signs in.

**100 messages a day.** Counted for the whole site, twenty addresses can use the contact form's day up; until midnight in
Berlin it then refuses everybody. Kept, because the sender's quota is shared with booking and contract e-mails. The
form's sentence for it names our e-mail address already (`features/contact/contact-form.tsx` `tooMany`), and the route writes
`console.warn("contact form: the day's messages are used up")`, so that whoever reads the log knows.

### 9.2 The counter

`lib/server/shared-limit.ts` (new):

```ts
import "server-only";

import { createHmac, hkdfSync } from "node:crypto";

import { berlinDay } from "@/features/analytics/days";
import { addressPart, rateLimit, valueKey, type RateLimitOptions, type Verdict } from "@/lib/rate-limit";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

/** How long the database may take before this server's own count decides. */
const ANSWER_MS = 1_500;
/** After no answer: how long it is not asked again, so that an outage slows one request and not all of them. */
const PAUSE_MS = 30_000;
/** A database without the table (20261230110000_rate_limits.sql) is asked again after this. */
const MISSING_MS = 10 * 60_000;

let pausedUntil = 0;

const serverKey = () => process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/**
 * The key one value is counted under: an HMAC with a key made from the server's own, over the Berlin day, so that nobody
 * without that key can read anything back from it and nothing links one day to the next (as lib/server/ip-hash.ts). 43
 * characters, as the table asks.
 */
export function sharedKey(name: string, kind: string, value: string, now: Date = new Date()): string {
  const key = Buffer.from(hkdfSync("sha256", serverKey(), "", "linkyo-rate-limits", 32));
  return createHmac("sha256", key).update([berlinDay(now), name, kind, value].join("\n")).digest("base64url");
}

export type LimitKind = "address" | "pair" | "email" | "account" | "contact";

export interface SharedLimit {
  /**
   * Counts one request. "address" takes a client's address as `requestPlace` gives it; "pair" a value and that address,
   * counted together; every other kind the value itself. Without a client address (or with this machine's own) "address" and
   * "pair" are never counted, as in lib/rate-limit.ts.
   */
  take(kind: LimitKind, value: string, ip?: string): Promise<Verdict>;
}

/** What is counted for a request; null: nothing to count. */
function counted(kind: LimitKind, value: string, ip: string): string | null {
  if (kind === "address") return addressPart(value);
  if (kind !== "pair") return value;
  const part = addressPart(ip);
  return part === null ? null : `${value}\n${part}`;
}

/**
 * A limit counted once for the whole site (ADR next free). This server's own count comes first (lib/rate-limit.ts): what it
 * refuses never reaches the database, and it alone decides while the database is silent, has no such table, or is not there
 * (the demo). So the limit is never weaker than before, and never the reason nobody can sign in.
 */
export function sharedLimit(options: RateLimitOptions): SharedLimit {
  const own = rateLimit(options);
  return {
    async take(kind, value, ip = "") {
      const part = counted(kind, value, ip);
      const here = own.take(part === null ? null : valueKey(kind, part));
      if (!here.ok || part === null || !supabaseEnabled || serverKey() === "" || Date.now() < pausedUntil) return here;
      try {
        const { data, error } = await serviceSupabase()
          .rpc("rate_limit_take", { limit_name: options.name, limit_key: sharedKey(options.name, kind, part), max_count: options.max, window_seconds: Math.ceil(options.windowMs / 1000) })
          .abortSignal(AbortSignal.timeout(ANSWER_MS));
        const answer = data as { ok?: unknown; retryAfter?: unknown } | null;
        if (error === null && typeof answer?.ok === "boolean" && typeof answer.retryAfter === "number") return answer.ok ? here : { ok: false, retryAfter: Math.max(1, answer.retryAfter) };
        pausedUntil = Date.now() + (missingInDatabase(error) ? MISSING_MS : PAUSE_MS);
        if (error !== null && !missingInDatabase(error)) console.warn("shared limit: no answer", error.code);
      } catch {
        pausedUntil = Date.now() + PAUSE_MS;
      }
      return here;
    },
  };
}
```

- In the six routes `rateLimit({…})` becomes `sharedLimit({…})` for the counts marked "whole site", with the same names and
  numbers; the others keep `rateLimit`. `.take(addressKey(place.ip))` becomes `await ….take("address", place.ip)`,
  `.take(valueKey("email", email))` becomes `await ….take("email", email)` (`reports`, `contact`: the address in lower case as
  today), `valueKey("account", id)` → `take("account", id)`, `valueKey("contact", "day")` → `take("contact", "day")`. Answers, words,
  `Retry-After` and the order of the checks stay (`tooMany(verdict)`).
- `app/api/auth/code/route.ts` alone changes more. The comment above the limits (it still says "5 per e-mail address") says
  what 9.1 says, and:

```ts
const ADDRESS_LIMIT = sharedLimit({ name: "auth-code-address", max: 30, windowMs: 15 * MINUTE });
const PAIR_LIMIT = sharedLimit({ name: "auth-code-pair", max: 10, windowMs: 15 * MINUTE });
const EMAIL_LIMIT = sharedLimit({ name: "auth-code-email", max: 20, windowMs: 10 * MINUTE });

/**
 * Whether an address has had its e-mails, whoever asked for them. The answer is then the usual one: the last e-mail's code is
 * still good, and nobody has to wait because a stranger typed their address.
 */
async function hadEnough(email: string): Promise<boolean> {
  const verdict = await EMAIL_LIMIT.take("email", email);
  if (!verdict.ok) console.warn("auth code: no further e-mail to one address");
  return !verdict.ok;
}
```

  `PAIR_LIMIT.take("pair", email, place.ip)` stands where `EMAIL_LIMIT` is asked today (429 as today);
  `if (await hadEnough(email)) return json({ ok: true, pending: "code" });` stands right before each of the two
  `auth.signInWithOtp` calls, so that only requests that would send an e-mail are counted.
- `lib/rate-limit.ts`, header comment: "It is a FIRST layer only" now names two more, `lib/server/shared-limit.ts` for the
  routes of 9.1 and the firewall; "Nothing is written anywhere" becomes "Nothing is written by this file". The comments of
  `app/api/reports/route.ts:29-30` ("nothing stored about the sender's address (the limit keys are in-memory HMACs, ADR 0090)")
  and `app/api/contact/route.ts:56` ("Nothing is stored") say after this phase: "the limits keep a check value of the sender's
  address and e-mail address for a day at most (lib/server/shared-limit.ts); nothing else is stored".
- **Never weaker, never the reason for a failure.** Refused by memory → no question to the database, so one server asks at
  most `max` times per key and window. The questions of one request come one after the other (three when a code is asked for);
  on an outage the first one costs at most 1.5 s, the next none, and for 30 s nobody is slowed down.
- The key changes at midnight in Berlin, so a window that crosses it starts anew. Accepted: at most twice the number in one
  window a day.
- A `23514` or `22023` from the database would be a mistake of ours; it pauses and warns like an outage.
- E2e: the demo build never asks the table. The stub build has a server key and asks the stand-in, which answers a function it
  does not know with `null`: no verdict, so memory decides and the numbers are those of one server; `rate-limit.spec.ts` stays
  true there but for one case (13.3). `real.ts` gives every test its own `x-forwarded-for`. Against the local stack a count now
  outlives the server: `contact-day` allows 100 messages a day over all runs of one day. A run that needs more starts with
  `pnpm db:reset`.

## 10. H2.3 The viewer

Nothing is built. The viewer keeps `security.view` and `customers.view` (`admin/types.ts` `ROLE_PERMISSIONS`; ADR 0016). If the
owner agrees (section 16, question 1), one small change: a migration with
`delete from public.role_permissions where role = 'viewer' and permission = 'security.view';`, the same line taken out of
`ROLE_PERMISSIONS`, the count in the pgTAP case that lists the roles, the words of the role's description if they name
sign-ins. The new functions need no change: they leave out sign-ins, devices and the risk count for a role without the
right (12.2).

## 11. Words

All of them come with **base**. No other sentence on the site changes; when the server does not answer, the log-out uses the existing
`auth.errors.serverError`, "Abbrechen" the existing `app.settings.cancel`.

| Key | de | en | ar | Used by |
|---|---|---|---|---|
| `app.settings.signOutOthers` | Alle anderen Geräte abmelden | Log out all other devices | تسجيل الخروج من كل الأجهزة الأخرى | limits |
| `app.settings.signOutOthersTitle` | Alle anderen Geräte abmelden? | Log out all other devices? | هل تريد تسجيل الخروج من كل الأجهزة الأخرى؟ | limits |
| `app.settings.signOutOthersBody` | Dieses Gerät bleibt angemeldet. Auf allen anderen brauchst du danach wieder einen Code aus deinem E-Mail-Postfach. Wo Linkyo gerade offen ist, kann es bis zu einer Stunde dauern. | This device stays logged in. Every other one will need a new code from your email inbox. Where Linkyo is open right now, it can take up to an hour. | يبقى هذا الجهاز مسجّل الدخول. أما الأجهزة الأخرى فستحتاج كلها إلى رمز جديد من بريدك الإلكتروني. وحيث يكون Linkyo مفتوحًا الآن قد يستغرق ذلك حتى ساعة. | limits |
| `app.settings.signOutOthersDone` | Erledigt. Spätestens in einer Stunde sind alle anderen Geräte abgemeldet. | Done. All other devices are logged out within an hour at the latest. | تم. سيُسجَّل الخروج من كل الأجهزة الأخرى خلال ساعة على الأكثر. | limits |
| `app.settings.signInAgainTitle` | Dieses Gerät ist nicht mehr angemeldet | This device is no longer logged in | لم يعد هذا الجهاز مسجّل الدخول | limits |
| `app.settings.signInAgainBody` | Es wurde schon abgemeldet, zum Beispiel von einem anderen Gerät aus. Melde dich neu an, danach kannst du es noch einmal versuchen. | It was already logged out, for example from another device. Log in again, then you can try once more. | سبق أن سُجّل خروجه، مثلًا من جهاز آخر. سجّل الدخول من جديد، ثم يمكنك المحاولة مرة أخرى. | limits |
| `app.settings.signInAgain` | Neu anmelden | Log in again | تسجيل الدخول من جديد | limits |
| `admin.customers.exportUnread` | Die Kunden ließen sich nicht vollständig lesen, darum wurde keine Datei erstellt. | The customers couldn't be read completely, so no file was made. | تعذّرت قراءة بيانات العملاء كاملة، فلم يُنشأ أي ملف. | console |
| `admin.overview.system.jobs."linkyo-purge-rate-limits"` | Zähler gegen Missbrauch löschen | Delete counters against abuse | حذف عدادات الحماية من إساءة الاستخدام | base: the owner's System card names every nightly or hourly task, and `admin/system/words.test.ts` compares its names with the migrations in all three languages |

"Brauchst du danach wieder einen Code" is right for creators: Linkyo offers no password (ADR 0035). `messages/parity.test.ts`, `console-words.test.ts`,
and `line-breaks.test.ts` run over the new words without a change. A person who reads Arabic looks at the
Arabic sentences on the phone picture (SA-2).

## 12. Data and SQL

Two migrations, both only adding. Both files below ran on the local stack in a transaction that was rolled back
(section 19 says what was tried and what not). Neither needs the other and each may run on any day. Their numbers follow the
newest file of the tree (`20261228100000_activity_pages.sql`, D6) and stand before the two of H3 (`20261231100000_web_vitals.sql`,
`20261231110000_prepared_pages.sql`); H1 brings no migration. The console's comes first by name, because the other one waits
for a sentence in the privacy policy (section 16, questions 3 and 4). If another file has taken a number by the time "base"
merges, take the next free ones, in every place: the file name, the comment in `shared-limit.ts`, the first line of the pgTAP
file, `docs/SUPABASE_SETUP.md`.

### 12.1 `supabase/migrations/20261230110000_rate_limits.sql`

```sql
-- Limits counted once for the whole site (programme H2.7; docs/PROGRAMME.md). `lib/rate-limit.ts` counts in one server's
-- memory, so somebody spread over several servers gets several times the limit; the routes that send e-mails or let
-- somebody guess a code count here as well.
--
-- What is kept: the limit's name, a key and a number until the window ends, a day at most, then until the next hourly
-- purge. The key is an HMAC the app server makes of an address, an e-mail address or an account (lib/server/shared-limit.ts):
-- pseudonymous. Without the server's key nobody can read anything back from it, and it is another one every day.
--
-- New: the table rate_limits (row level security, no policy, functions only); rate_limit_take(limit_name, limit_key,
-- max_count, window_seconds) and rate_limits_purge() for the server; the cron job 'linkyo-purge-rate-limits' (every hour
-- at minute 23 UTC). Changes nothing that exists.
--
-- Tests: supabase/tests/rate_limits.test.sql; ai.test.sql knows the job. Hosted: docs/SUPABASE_SETUP.md. Never apply it
-- to the hosted project without the founder's go-ahead, and not before the privacy policy names these check values. The app
-- behaves without it (missingInDatabase): each server then counts alone, as before.
--
-- Rollback:
--   select cron.unschedule('linkyo-purge-rate-limits');
--   drop function public.rate_limit_take(text, text, integer, integer), public.rate_limits_purge();
--   drop table public.rate_limits;

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regnamespace('cron') is null then
    raise exception 'rate_limits needs pg_cron (schema cron)';
  end if;
  if to_regclass('public.rate_limits') is not null then
    raise exception 'rate_limits: public.rate_limits exists already';
  end if;
end;
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
create table public.rate_limits (
  name text not null constraint rate_limits_name check (name ~ '^[a-z][a-z-]{0,39}$'),
  key text not null constraint rate_limits_key check (key ~ '^[A-Za-z0-9_-]{43}$'),
  count integer not null constraint rate_limits_count check (count >= 1),
  ends_at timestamptz not null,
  primary key (name, key)
);
comment on table public.rate_limits is 'How often a key was counted in its window, a day at most. Keys are HMACs made by the app server: pseudonymous, not readable back without its key.';
create index rate_limits_ends on public.rate_limits (ends_at);

alter table public.rate_limits enable row level security;
-- No policies: only the functions below touch it.
revoke all on public.rate_limits from public, anon, authenticated, service_role;

/**
 * Counts one request and says whether it is within the limit (service only): {"ok": boolean, "retryAfter": seconds}.
 * A window starts with a key's first request and ends after `window_seconds`; what is refused neither counts nor makes
 * the window longer. One statement, so two servers at the same moment never both get the last place.
 */
create function public.rate_limit_take(limit_name text, limit_key text, max_count integer, window_seconds integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  moment timestamptz := clock_timestamp();
  taken integer;
  until timestamptz;
begin
  if max_count is null or max_count < 1 or window_seconds is null or window_seconds not between 1 and 86400 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  insert into public.rate_limits as r (name, key, count, ends_at)
  values (limit_name, limit_key, 1, moment + make_interval(secs => window_seconds))
  on conflict (name, key) do update
    set count = case when r.ends_at <= moment then 1 else r.count + 1 end,
        ends_at = case when r.ends_at <= moment then excluded.ends_at else r.ends_at end
    where r.ends_at <= moment or r.count < max_count
  returning r.count, r.ends_at into taken, until;
  if taken is not null then
    return jsonb_build_object('ok', true, 'retryAfter', 0);
  end if;
  select r.ends_at into until from public.rate_limits r where r.name = limit_name and r.key = limit_key;
  return jsonb_build_object('ok', false,
    'retryAfter', greatest(1, ceil(extract(epoch from coalesce(until, moment) - moment))::integer));
end;
$$;
revoke execute on function public.rate_limit_take(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_take(text, text, integer, integer) to service_role;

/** Deletes the windows that are over. */
create function public.rate_limits_purge() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.rate_limits where ends_at <= now();
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.rate_limits_purge() from public, anon, authenticated;
grant execute on function public.rate_limits_purge() to service_role;

select cron.schedule('linkyo-purge-rate-limits', '23 * * * *', 'select public.rate_limits_purge()');
```

### 12.2 `supabase/migrations/20261230100000_console_reads.sql`

```sql
-- The team console's reads, page by page and counted by the database (programme H2.4; docs/PROGRAMME.md). Until now a
-- console screen loaded every customer with every sign-in of 30 days, invoices and notes (admin_customers) and counted in
-- the browser.
--
-- New, for signed-in team members (each checks its own right first):
--   admin_customers_page(search_text, plans, statuses, place, sort, page, size)  -- customers.view: one page of the list
--   admin_customer(target)                                                       -- customers.view: one customer, whole
--   admin_customer_lookup(target, page_name)                                     -- customers.view or bookings.view: a name
--   admin_overview(range_days, months)                                           -- customers.view or analytics.view: figures
--   admin_analytics()                                                            -- analytics.view: figures
--   admin_sign_ins_page(pane, page, size)                                        -- security.view: one page of the log
-- Internal, callable by nobody: customer_base(), customer_pays(…), sign_in_flags(), page_views30().
-- admin_customers(), admin_page_stats() and admin_blocked_ips() stay as they are: the console of before reads them, and the
-- new one while this migration is missing. Nothing is changed or deleted.
--
-- The rules are those of the console (features/admin/customers/{model,stats,trends}.ts); console_reads.test.sql compares
-- the answers with admin_customers(). Prices stay in the web: the database says who pays, not how much.
--
-- No new index: a page reads profiles once and each account's newest sign-in through sign_ins_profile. Past about 20,000
-- accounts, measure and add a trigram index for the search.
--
-- Tests: supabase/tests/console_reads.test.sql. Hosted: docs/SUPABASE_SETUP.md. Never apply it to the hosted project
-- without the founder's go-ahead.
--
-- Rollback (the console then loads the whole list again):
--   drop function public.admin_customers_page(text, text[], text[], text, text, integer, integer),
--     public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
--     public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer);
--   drop function public.sign_in_flags(), public.customer_base(), public.page_views30(),
--     public.customer_pays(text, text, boolean, timestamptz, timestamptz, timestamptz, timestamptz);

-- ── What this migration builds on ───────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.require_permission(text)') is null
    or to_regprocedure('public.has_permission(text)') is null
    or to_regprocedure('public.admin_customers()') is null then
    raise exception 'console_reads needs 20261119100200_team.sql first';
  end if;
  if to_regclass('public.entitlements') is null or to_regclass('public.cancellations') is null then
    raise exception 'console_reads needs 20261123100200_billing.sql first';
  end if;
  if to_regclass('public.page_stats') is null or to_regprocedure('public.berlin_today()') is null then
    raise exception 'console_reads needs 20261125100000_page_stats.sql first';
  end if;
  if not exists (select 1 from public.role_permissions r where r.permission = 'orders.view') then
    raise exception 'console_reads needs 20261124100100_admin_money.sql first';
  end if;
end;
$$;

-- ── The rules every read shares (internal) ──────────────────────────────────────────────────
/** Whether a customer pays Linkyo at `moment` (`revenueAt`): Pro through Stripe, begun, no trial, not over yet. */
create function public.customer_pays(plan text, status text, stripe boolean, started_at timestamptz, canceled_at timestamptz,
  created_at timestamptz, moment timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(plan = 'pro' and stripe and status in ('active', 'past_due', 'canceled')
    and coalesce(started_at, created_at) <= moment
    and (status <> 'canceled' or canceled_at > moment), false);
$$;

/** Views and taps of every page in the last 30 Berlin days (the 'page' rows, as admin_page_stats). */
create function public.page_views30() returns table (profile_id uuid, views bigint, clicks bigint)
language sql stable security definer set search_path = '' as $$
  select s.profile_id, sum(s.views), sum(s.clicks)
  from public.page_stats s
  where s.dimension = 'page' and s.day between public.berlin_today() - 29 and public.berlin_today()
  group by s.profile_id;
$$;

/** Every account with what the figures and the list are made of; no address, no note, no sign-in. */
create function public.customer_base() returns table (
  id uuid, username text, locale text, created_at timestamptz, last_seen_at timestamptz, status text, verified boolean,
  plan text, sub_status text, stripe boolean, started_at timestamptz, renews_at timestamptz, trial_ends_at timestamptz,
  canceled_at timestamptz, country text, device jsonb, kind text, template text, blocks integer, onboarded boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username::text, p.locale, p.created_at, coalesce(p.last_seen_at, p.created_at), p.status::text, p.verified,
    coalesce(sub.plan::text, 'free'), sub.status::text,
    exists (select 1 from public.entitlements e where e.profile_id = p.id and e.source = 'stripe'
      and e.status in ('active', 'past_due') and e.stripe_subscription_id is not null),
    sub.started_at, sub.renews_at, sub.trial_ends_at, sub.canceled_at,
    coalesce(latest.country, ''), latest.device,
    coalesce(s.kind, 'other'), coalesce(s.theme ->> 'template', ''), coalesce(jsonb_array_length(s.page -> 'blocks'), 0),
    coalesce(s.onboarded, false)
  from public.profiles p
  left join public.sites s on s.profile_id = p.id
  left join public.subscriptions sub on sub.profile_id = p.id
  left join lateral (
    select l.country, l.device from public.sign_ins l
    where l.profile_id = p.id and l.result = 'success'
    order by l.at desc limit 1
  ) latest on true;
$$;

/**
 * Every sign-in of the log with what is odd about it (`riskFlags`), seen from the account's earlier ones: a blocked
 * address; a device or a country it never signed in with before; three failures in the hour before, or a failure after
 * two of them.
 */
create function public.sign_in_flags() returns table (id uuid, profile_id uuid, at timestamptz, result text, flags text[])
language sql stable security definer set search_path = '' as $$
  select l.id, l.profile_id, l.at, l.result, array_remove(array[
    case when exists (select 1 from public.blocked_ips b where b.ip = l.ip) then 'blocked-ip' end,
    case when l.result = 'success' and earlier.any_success and not earlier.same_device then 'new-device' end,
    case when l.result = 'success' and earlier.any_success and l.country is not null and not earlier.same_country then 'new-country' end,
    case when earlier.failed_hour >= 3 or (l.result = 'failed' and earlier.failed_hour >= 2) then 'failed-burst' end
  ], null)
  from public.sign_ins l
  cross join lateral (
    select
      coalesce(bool_or(o.result = 'success'), false) as any_success,
      coalesce(bool_or(o.result = 'success' and (o.device_id = l.device_id or (l.signature is not null and o.signature = l.signature))), false) as same_device,
      coalesce(bool_or(o.result = 'success' and o.country = l.country), false) as same_country,
      count(*) filter (where o.result = 'failed' and o.at >= l.at - interval '1 hour') as failed_hour
    from public.sign_ins o
    where o.profile_id = l.profile_id and o.at < l.at
  ) earlier;
$$;

revoke execute on function public.customer_pays(text, text, boolean, timestamptz, timestamptz, timestamptz, timestamptz),
  public.page_views30(), public.customer_base(), public.sign_in_flags()
  from public, anon, authenticated, service_role;

-- ── One page of the customers ───────────────────────────────────────────────────────────────
/**
 * {"now", "total", "page", "countries", "viewsMeasured", "rows"}: the customers a search and the filters leave, `size` (1
 * to 100) of them. A page past the end is the last one, and "page" says which was given. A row has the keys of an
 * admin_customers() element, without city, sign-ins, notes and invoices, which stay empty; "invoiceCount" says how many
 * there are. "countries" are those of all customers (the filter's list). `sort`: newest, lastSeen, revenue, views, or
 * started (the plans' newest first; the list of the subscriptions).
 */
create function public.admin_customers_page(
  search_text text default null,
  plans text[] default null,
  statuses text[] default null,
  place text default null,
  sort text default 'newest',
  page integer default 0,
  size integer default 25
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  billing boolean;
  security boolean;
  measured boolean;
  needle text := lower(left(btrim(coalesce(search_text, '')), 80));
  wanted integer := least(greatest(coalesce(size, 25), 1), 100);
  answer jsonb;
begin
  perform public.require_permission('customers.view');
  billing := public.has_permission('billing.view');
  security := public.has_permission('security.view');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  with base as materialized (
    select b.*, u.email, coalesce(nullif(s.page #>> '{profile,displayName}', ''), b.username) as name,
      coalesce(v.views, 0) as views30, coalesce(v.clicks, 0) as clicks30
    from public.customer_base() b
    join auth.users u on u.id = b.id
    left join public.sites s on s.profile_id = b.id
    left join public.page_views30() v on v.profile_id = b.id
  ), hit as (
    select b.*, billing and public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, now()) as pays
    from base b
    where (plans is null or cardinality(plans) = 0 or b.plan = any (plans[1:10]))
      and (statuses is null or cardinality(statuses) = 0
        or (billing and b.sub_status = any (statuses[1:10]))
        or (b.status = 'suspended' and 'suspended' = any (statuses[1:10])))
      and (coalesce(place, '') = '' or b.country = place)
      and (needle = ''
        or strpos(lower(b.name), needle) > 0
        or strpos(lower(b.email), needle) > 0
        or strpos(b.username, needle) > 0
        or (security and needle ~ '^[0-9a-f:.]+$'
          and exists (select 1 from public.sign_ins l where l.profile_id = b.id and starts_with(host(l.ip), needle))))
  ), counted as (
    select count(*)::integer as total from hit
  ), placed as (
    select h.*, row_number() over (order by
        case when sort = 'lastSeen' then h.last_seen_at end desc nulls last,
        case when sort = 'revenue' then h.pays end desc nulls last,
        case when sort = 'views' and measured then h.views30 end desc nulls last,
        case when sort = 'started' and billing then h.started_at end desc nulls last,
        h.created_at desc, h.id) - 1 as at_place
    from hit h
  ), chosen as (
    select least(greatest(coalesce(admin_customers_page.page, 0), 0), greatest(ceil(c.total::numeric / wanted)::integer - 1, 0)) as page
    from counted c
  )
  select jsonb_build_object(
    'now', now(),
    'total', (select total from counted),
    'page', (select c.page from chosen c),
    'viewsMeasured', measured,
    'countries', coalesce((select jsonb_agg(distinct b.country) filter (where b.country <> '') from base b), '[]'::jsonb),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'email', p.email, 'username', p.username, 'locale', p.locale, 'country', p.country,
        'createdAt', p.created_at, 'lastSeenAt', p.last_seen_at, 'status', p.status, 'verified', p.verified,
        'subscription', jsonb_build_object(
          'plan', p.plan,
          'status', case when billing then p.sub_status end,
          'source', case when billing then case when p.stripe then 'stripe' when p.plan = 'pro' then 'team' end end,
          'startedAt', case when billing then p.started_at end,
          'renewsAt', case when billing then p.renews_at end,
          'trialEndsAt', case when billing then p.trial_ends_at end,
          'canceledAt', case when billing then p.canceled_at end,
          'invoiceCount', case when billing then (select count(*) from public.invoices i where i.profile_id = p.id) else 0 end,
          'invoices', '[]'::jsonb),
        'usage', jsonb_build_object('kind', p.kind, 'template', p.template, 'blocks', p.blocks, 'onboarded', p.onboarded,
          'views30', case when measured then p.views30 else 0 end, 'clicks30', case when measured then p.clicks30 else 0 end),
        'logins', '[]'::jsonb, 'notes', '[]'::jsonb) order by p.at_place)
      from placed p, chosen c
      where p.at_place >= c.page * wanted and p.at_place < (c.page + 1) * wanted), '[]'::jsonb)
  ) into answer;
  return answer;
end;
$$;

-- ── One customer, whole ─────────────────────────────────────────────────────────────────────
/**
 * {"now", "viewsMeasured", "customer"}: the customer as admin_customers() gives them, with the page's views and taps of 30
 * days where they are measured; "customer" is null when there is no such account.
 */
create function public.admin_customer(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  billing boolean;
  security boolean;
  measured boolean;
begin
  perform public.require_permission('customers.view');
  billing := public.has_permission('billing.view');
  security := public.has_permission('security.view');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  return jsonb_build_object('now', now(), 'viewsMeasured', measured, 'customer', (
    select jsonb_build_object(
      'id', p.id,
      'name', coalesce(nullif(s.page #>> '{profile,displayName}', ''), p.username::text),
      'email', u.email,
      'username', p.username::text,
      'locale', p.locale,
      'country', coalesce(latest.country, ''),
      'city', latest.city,
      'createdAt', p.created_at,
      'lastSeenAt', coalesce(p.last_seen_at, p.created_at),
      'status', p.status,
      'verified', p.verified,
      'subscription', jsonb_build_object(
        'plan', coalesce(sub.plan, 'free'),
        'status', case when billing then sub.status end,
        'source', case when billing then
          case when stripe.subscription is not null then 'stripe' when sub.plan = 'pro' then 'team' end end,
        'cancelAtPeriodEnd', case when billing and stripe.subscription is not null
          then stripe.cancel_at_period_end or stripe.cancel_at is not null end,
        'endsAt', case when billing and stripe.subscription is not null
          then coalesce(stripe.cancel_at, case when stripe.cancel_at_period_end then stripe.current_period_end end) end,
        'cancelledByCustomer', case when billing and stripe.subscription is not null then exists (
          select 1 from public.cancellations c
          where c.entitlement_id = stripe.id
            and (c.decision = 'scheduled' or (c.decision is null and c.handled_at is null))) end,
        'startedAt', case when billing then sub.started_at end,
        'renewsAt', case when billing then sub.renews_at end,
        'trialEndsAt', case when billing then sub.trial_ends_at end,
        'canceledAt', case when billing then sub.canceled_at end,
        'invoices', case when billing then coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'at', i.at, 'amount', i.amount_cents, 'status', i.status) order by i.at desc)
          from public.invoices i where i.profile_id = p.id), '[]'::jsonb) else '[]'::jsonb end),
      'usage', jsonb_build_object(
        'kind', coalesce(s.kind, 'other'),
        'template', coalesce(s.theme ->> 'template', ''),
        'blocks', coalesce(jsonb_array_length(s.page -> 'blocks'), 0),
        'onboarded', coalesce(s.onboarded, false),
        'views30', case when measured then coalesce(v.views, 0) else 0 end,
        'clicks30', case when measured then coalesce(v.clicks, 0) else 0 end),
      'logins', case when security then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'at', l.at, 'ip', host(l.ip), 'country', l.country, 'city', l.city,
          'device', l.device, 'deviceId', l.device_id, 'signature', l.signature, 'result', l.result,
          'active', l.session_id is not null and exists (select 1 from auth.sessions x where x.id = l.session_id)
        ) order by l.at desc)
        from public.sign_ins l where l.profile_id = p.id), '[]'::jsonb) else '[]'::jsonb end,
      'notes', coalesce((
        select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'author', n.author, 'text', n.body) order by n.at desc)
        from public.customer_notes n where n.customer_id = p.id), '[]'::jsonb))
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.sites s on s.profile_id = p.id
    left join public.subscriptions sub on sub.profile_id = p.id
    left join public.page_views30() v on v.profile_id = p.id
    left join lateral (
      select e.id, e.stripe_subscription_id as subscription, e.cancel_at_period_end, e.cancel_at, e.current_period_end
      from public.entitlements e
      where e.profile_id = p.id and e.source = 'stripe' and e.status in ('active', 'past_due')
      order by e.created_at desc limit 1
    ) stripe on true
    left join lateral (
      select l.country, l.city from public.sign_ins l
      where l.profile_id = p.id and l.result = 'success'
      order by l.at desc limit 1
    ) latest on true
    where p.id = target));
end;
$$;

/**
 * {"id", "name", "username", "status"} of the account with this id, or of the page with this address; null when there is none. For
 * the bookings' look-up. Without customers.view the name is the page's address.
 */
create function public.admin_customer_lookup(target uuid default null, page_name text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  people boolean := public.has_permission('customers.view');
begin
  if not people then
    perform public.require_permission('bookings.view');
  end if;
  return (
    select jsonb_build_object('id', p.id, 'username', p.username::text, 'status', p.status,
      'name', case when people then coalesce(nullif(s.page #>> '{profile,displayName}', ''), p.username::text) else p.username::text end)
    from public.profiles p
    left join public.sites s on s.profile_id = p.id
    where p.id = target or (target is null and p.username::text = lower(btrim(page_name))));
end;
$$;

-- ── The figures of Overview and Subscriptions ───────────────────────────────────────────────
/**
 * Counts for the last `range_days` (1 to 366) and `months` (1 to 24) calendar months (UTC), at now(). Money appears as the
 * number of paying customers and as cents of paid invoices, only with billing.view; "risky" and "devices" only with
 * security.view; "newest" (five rows as in admin_customers_page) only with customers.view; else null.
 */
create function public.admin_overview(range_days integer default 30, months integer default 6) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  people boolean := public.has_permission('customers.view');
  billing boolean := public.has_permission('billing.view');
  security boolean := public.has_permission('security.view');
  measured boolean;
  span interval;
  first_month timestamp;
  answer jsonb;
begin
  if not people then
    perform public.require_permission('analytics.view');
  end if;
  if range_days is null or range_days not between 1 and 366 or months is null or months not between 1 and 24 then
    raise exception 'linkyo:invalid' using errcode = '22023';
  end if;
  span := make_interval(hours => range_days * 24);
  first_month := date_trunc('month', moment at time zone 'UTC');
  measured := public.has_permission('analytics.view')
    and exists (select 1 from public.page_stats s where s.dimension = 'page');
  with base as materialized (
    select b.* from public.customer_base() b
  ), instants as (
    select n, moment - span + span * n / 11 as at from generate_series(0, 11) n
  ), month_ends as (
    select n, first_month - make_interval(months => months - 1 - n) as starts,
      least(moment, (first_month - make_interval(months => months - 2 - n)) at time zone 'UTC' - interval '1 millisecond') as at
    from generate_series(0, months - 1) n
  )
  select jsonb_build_object(
    'now', moment,
    'customers', (select count(*) from base),
    'active7', (select count(*) from base b where b.last_seen_at >= moment - interval '168 hours'),
    'suspended', (select count(*) from base b where b.status = 'suspended'),
    'moments', (select jsonb_agg(jsonb_build_object(
        'customers', (select count(*) from base b where b.created_at <= i.at),
        'paying', case when billing then (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, i.at)) end)
      order by i.n) from instants i),
    'signups', jsonb_build_object(
      'now', (select count(*) from base b where b.created_at > moment - span and b.created_at <= moment),
      'before', (select count(*) from base b where b.created_at > moment - 2 * span and b.created_at <= moment - span),
      'slices', (select jsonb_agg((select count(*) from base b
          where b.created_at > moment - span + span * n / 12 and b.created_at <= moment - span + span * (n + 1) / 12) order by n)
        from generate_series(0, 11) n)),
    'days', (select jsonb_agg(jsonb_build_object('date', d.day, 'value',
        (select count(*) from base b where (b.created_at at time zone 'UTC')::date = d.day)) order by d.day)
      from (select ((moment at time zone 'UTC')::date - n) as day from generate_series(0, range_days - 1) n) d),
    'churn', case when billing then (
      select jsonb_agg(jsonb_build_object(
        'base', (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, w.from_at)),
        'ended', (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, w.from_at)
            and b.sub_status = 'canceled' and b.canceled_at > w.from_at and b.canceled_at <= w.from_at + span)) order by w.from_at desc)
      from (values (moment - span), (moment - 2 * span)) w(from_at)) end,
    'months', case when billing then (
      select jsonb_agg(jsonb_build_object('date', (m.at at time zone 'UTC')::date,
        'paying', (select count(*) from base b
          where public.customer_pays(b.plan, b.sub_status, b.stripe, b.started_at, b.canceled_at, b.created_at, m.at)),
        'cents', (select coalesce(sum(i.amount_cents), 0) from public.invoices i
          where i.status = 'paid' and i.at >= m.starts at time zone 'UTC' and i.at < m.at + interval '1 millisecond')) order by m.n)
      from month_ends m) end,
    'centsBefore', case when billing then (
      select coalesce(sum(i.amount_cents), 0) from public.invoices i
      where i.status = 'paid' and i.at >= (first_month - interval '1 month') at time zone 'UTC'
        and i.at < least(first_month at time zone 'UTC',
          (first_month - interval '1 month') at time zone 'UTC' + (moment - first_month at time zone 'UTC'))) end,
    'states', case when billing then (
      select jsonb_build_object('pro', count(*) filter (where b.plan <> 'free'),
        'active', count(*) filter (where b.plan <> 'free' and b.sub_status = 'active'),
        'trialing', count(*) filter (where b.plan <> 'free' and b.sub_status = 'trialing'),
        'past_due', count(*) filter (where b.plan <> 'free' and b.sub_status = 'past_due'),
        'canceled', count(*) filter (where b.plan <> 'free' and b.sub_status = 'canceled'),
        'trialsEnding', count(*) filter (where b.sub_status = 'trialing' and b.trial_ends_at <= moment + interval '72 hours'))
      from base b) end,
    'risky', case when security then (
      select count(distinct f.profile_id) from public.sign_in_flags() f
      where f.at >= moment - interval '24 hours' and cardinality(f.flags) > 0) end,
    'countries', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key), '[]'::jsonb)
      from (select coalesce(nullif(b.country, ''), 'unknown') as key, count(*) as value from base b group by 1) c),
    'devices', case when security then (
      select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key), '[]'::jsonb)
      from (select b.device ->> 'type' as key, count(*) as value from base b where b.device ->> 'type' is not null group by 1) c) end,
    'newest', case when people then public.admin_customers_page(size => 5) -> 'rows' end,
    'views', jsonb_build_object('measured', measured,
      'views', case when measured then (select coalesce(sum(v.views), 0) from public.page_views30() v) else 0 end)
  ) into answer;
  return answer;
end;
$$;

-- ── The figures of Analytics ────────────────────────────────────────────────────────────────
/**
 * Growth, activation, retention and who the customers are, at now(): sign-ups of 84 UTC days in 12 weeks, the four steps
 * from sign-up to Pro, eight weekly cohorts ("kept": how many were still seen n weeks later; null while the week is not
 * over for all of them), and counts per country, kind, template, language, system and browser (the last two only with
 * security.view), largest first.
 */
create function public.admin_analytics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  billing boolean := public.has_permission('billing.view');
  security boolean := public.has_permission('security.view');
  measured boolean;
  answer jsonb;
begin
  perform public.require_permission('analytics.view');
  measured := exists (select 1 from public.page_stats s where s.dimension = 'page');
  with base as materialized (
    select b.*, coalesce(v.views, 0) as views30, coalesce(v.clicks, 0) as clicks30
    from public.customer_base() b left join public.page_views30() v on v.profile_id = b.id
  ), counted as (
    select c.dimension, c.key, count(*) as value
    from base b
    cross join lateral (values
      ('countries', coalesce(nullif(b.country, ''), 'unknown')),
      ('kinds', b.kind),
      ('templates', coalesce(nullif(b.template, ''), 'none')),
      ('languages', b.locale),
      ('systems', case when security then b.device ->> 'os' end),
      ('browsers', case when security then b.device ->> 'browser' end)) c(dimension, key)
    where c.key is not null
    group by c.dimension, c.key
  ), listed as (
    select c.dimension, jsonb_agg(jsonb_build_object('key', c.key, 'value', c.value) order by c.value desc, c.key) as list
    from counted c group by c.dimension
  )
  select jsonb_build_object(
    'now', moment,
    'customers', (select count(*) from base),
    'weeks', (select jsonb_agg(jsonb_build_object('date', w.first_day, 'value', (select count(*) from base b
        where (b.created_at at time zone 'UTC')::date between w.first_day and w.first_day + 6)) order by w.first_day)
      from (select (moment at time zone 'UTC')::date - 83 + 7 * n as first_day from generate_series(0, 11) n) w),
    'funnel', (select jsonb_build_object('onboarded', count(*) filter (where b.onboarded),
        'built', count(*) filter (where b.onboarded and b.blocks >= 3),
        'paid', count(*) filter (where b.onboarded and b.blocks >= 3 and b.plan = 'pro'
          and (not billing or b.sub_status is distinct from 'canceled')))
      from base b),
    'cohorts', (select jsonb_agg(jsonb_build_object('start', (c.starts at time zone 'UTC')::date,
        'size', (select count(*) from base b where b.created_at >= c.starts and b.created_at < c.starts + interval '168 hours'),
        'kept', (select jsonb_agg(case when n = 0 or c.starts + (n + 1) * interval '168 hours' <= moment then (
            select count(*) from base b where b.created_at >= c.starts and b.created_at < c.starts + interval '168 hours'
              and b.last_seen_at >= b.created_at + n * interval '168 hours') end order by n)
          from generate_series(0, 7) n)) order by c.starts)
      from (select moment - (8 - i) * interval '168 hours' as starts from generate_series(0, 7) i) c),
    'countries', coalesce((select l.list from listed l where l.dimension = 'countries'), '[]'::jsonb),
    'kinds', coalesce((select l.list from listed l where l.dimension = 'kinds'), '[]'::jsonb),
    'templates', coalesce((select l.list from listed l where l.dimension = 'templates'), '[]'::jsonb),
    'languages', coalesce((select l.list from listed l where l.dimension = 'languages'), '[]'::jsonb),
    'systems', coalesce((select l.list from listed l where l.dimension = 'systems'), '[]'::jsonb),
    'browsers', coalesce((select l.list from listed l where l.dimension = 'browsers'), '[]'::jsonb),
    'views', (select jsonb_build_object('measured', measured, 'views', case when measured then coalesce(sum(b.views30), 0) else 0 end,
        'clicks', case when measured then coalesce(sum(b.clicks30), 0) else 0 end,
        'visited', case when measured then count(*) filter (where b.views30 > 0) else 0 end) from base b)
  ) into answer;
  return answer;
end;
$$;

-- ── One page of the sign-in log ─────────────────────────────────────────────────────────────
/**
 * {"now", "page", "total", "counts", "figures", "rows"}: the sign-ins of all accounts, newest first, `size` (1 to 100) of
 * them. `pane`: all, failed or risky. "counts" are the panes' totals, "figures" the tiles' numbers (24 hours; new devices
 * of 7 days). A row is {"login", "customer": {"id", "name"}, "flags"}; without customers.view the name is the page's address.
 */
create function public.admin_sign_ins_page(pane text default 'all', page integer default 0, size integer default 25) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  moment timestamptz := now();
  people boolean;
  wanted integer := least(greatest(coalesce(size, 25), 1), 100);
  answer jsonb;
begin
  perform public.require_permission('security.view');
  people := public.has_permission('customers.view');
  with log as materialized (
    select f.*, cardinality(f.flags) > 0 as risky from public.sign_in_flags() f
  ), hit as (
    select l.*, row_number() over (order by l.at desc, l.id) - 1 as at_place
    from log l
    where case pane when 'failed' then l.result = 'failed' when 'risky' then l.risky else true end
  ), chosen as (
    select count(*)::integer as total,
      least(greatest(coalesce(admin_sign_ins_page.page, 0), 0), greatest(ceil(count(*)::numeric / wanted)::integer - 1, 0)) as page
    from hit
  )
  select jsonb_build_object(
    'now', moment,
    'page', (select c.page from chosen c),
    'total', (select c.total from chosen c),
    'counts', (select jsonb_build_object('all', count(*), 'failed', count(*) filter (where l.result = 'failed'),
        'risky', count(*) filter (where l.risky)) from log l),
    'figures', (select jsonb_build_object(
        'signIns', count(*) filter (where l.result = 'success' and l.at >= moment - interval '24 hours'),
        'failed', count(*) filter (where l.result = 'failed' and l.at >= moment - interval '24 hours'),
        'burst', coalesce(bool_or('failed-burst' = any (l.flags) and l.at >= moment - interval '24 hours'), false),
        'newDevices', count(*) filter (where 'new-device' = any (l.flags) and l.at >= moment - interval '168 hours')) from log l),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'login', jsonb_build_object('id', s.id, 'at', s.at, 'ip', host(s.ip), 'country', s.country, 'city', s.city,
          'device', s.device, 'deviceId', s.device_id, 'signature', s.signature, 'result', s.result),
        'customer', jsonb_build_object('id', p.id, 'name', case when people
          then coalesce(nullif(t.page #>> '{profile,displayName}', ''), p.username::text) else p.username::text end),
        'flags', to_jsonb(h.flags)) order by h.at_place)
      from hit h
      cross join chosen c
      join public.sign_ins s on s.id = h.id
      join public.profiles p on p.id = h.profile_id
      left join public.sites t on t.profile_id = p.id
      where h.at_place >= c.page * wanted and h.at_place < (c.page + 1) * wanted), '[]'::jsonb)
  ) into answer;
  return answer;
end;
$$;

revoke execute on function public.admin_customers_page(text, text[], text[], text, text, integer, integer),
  public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
  public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_customers_page(text, text[], text[], text, text, integer, integer),
  public.admin_customer(uuid), public.admin_customer_lookup(uuid, text), public.admin_overview(integer, integer),
  public.admin_analytics(), public.admin_sign_ins_page(text, integer, integer)
  to authenticated;
```

### 12.3 What the live site does before they have run

| Without | What happens |
|---|---|
| `rate_limits.sql` | `rate_limit_take` answers `PGRST202`; each server counts alone as today and asks again after ten minutes. Nobody sees a difference |
| `console_reads.sql` | the console reads the whole list as today (6.5) |
| one of the two | nothing: they do not know each other, and nothing on the public site reads either |

Rollback: the statement in each header, no web release needed; the web then behaves as before.

`lib/supabase/database.types.ts` ("base" runs `pnpm db:types` on the local stack and commits what it writes; it must hold): in `Tables`,
`rate_limits` in the form of `booking_limits` (`:493`) with `count: number; ends_at: string; key: string; name: string`; in
`Functions`, in alphabetical order:

```ts
admin_analytics: { Args: Record<PropertyKey, never>; Returns: Json };
admin_customer: { Args: { target: string }; Returns: Json };
admin_customer_lookup: { Args: { page_name?: string; target?: string }; Returns: Json };
admin_customers_page: { Args: { page?: number; place?: string; plans?: string[]; search_text?: string; size?: number; sort?: string; statuses?: string[] }; Returns: Json };
admin_overview: { Args: { months?: number; range_days?: number }; Returns: Json };
admin_sign_ins_page: { Args: { page?: number; pane?: string; size?: number }; Returns: Json };
rate_limit_take: { Args: { limit_key: string; limit_name: string; max_count: number; window_seconds: number }; Returns: Json };
rate_limits_purge: { Args: Record<PropertyKey, never>; Returns: number };
```

and the internal ones the generator also lists (`customer_base`, `customer_pays`, `page_views30`, `sign_in_flags`) as it writes
them.

### 12.4 pgTAP

`supabase/tests/rate_limits.test.sql` (new; `limits.test.sql` is another feature's):

```sql
-- The limits counted for the whole site (20261230110000_rate_limits.sql). All of it in one rolled-back transaction.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.k(letter text) returns text language sql immutable as $$ select repeat(letter, 43); $$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate;
end;
$$;

-- ── 1–2 Rights ──────────────────────────────────────────────────────────────────────────────
select ok(not has_table_privilege(r, 'public.rate_limits', 'select, insert, update, delete, truncate'), '1 ' || r || ' has no right on rate_limits')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.rate_limits'::regclass)
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'rate_limits'), '1 row level security, no policy');
select ok(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('authenticated', f, 'execute'), '2 only the server: ' || f)
  from unnest(array['public.rate_limit_take(text, text, integer, integer)', 'public.rate_limits_purge()']) f;
select ok(p.prosecdef and 'search_path=""' = any (p.proconfig), '2 security definer, empty search_path: ' || p.proname)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('rate_limit_take', 'rate_limits_purge');

-- ── 3–5 Counting ────────────────────────────────────────────────────────────────────────────
create temporary table t as
  select n, public.rate_limit_take('auth-code-email', pg_temp.k('a'), 3, 900) as answer from generate_series(1, 5) n;
select is((select array_agg((answer ->> 'ok')::boolean order by n) from t), array[true, true, true, false, false], '3 three of three, then refused');
select ok((select bool_and((answer ->> 'retryAfter')::integer between 1 and 900) from t where n > 3), '3 a refusal says how long');
select is((select r.count from public.rate_limits r where r.name = 'auth-code-email'), 3, '3 what is refused is not counted');
select is(public.rate_limit_take('auth-code-email', pg_temp.k('b'), 3, 900) ->> 'ok', 'true', '4 another key counts for itself');
select is(public.rate_limit_take('auth-verify-email', pg_temp.k('a'), 1, 900) ->> 'ok', 'true', '4 another limit counts for itself');
update public.rate_limits set ends_at = clock_timestamp() - interval '1 second' where name = 'auth-code-email' and key = pg_temp.k('a');
select is(public.rate_limit_take('auth-code-email', pg_temp.k('a'), 3, 900) ->> 'ok', 'true', '5 a new window after the end');
select is((select r.count from public.rate_limits r where r.name = 'auth-code-email' and r.key = pg_temp.k('a')), 1, '5 and it starts at one');
select ok((select r.ends_at > clock_timestamp() + interval '14 minutes' from public.rate_limits r where r.name = 'auth-code-email' and r.key = pg_temp.k('a')), '5 with its whole length');

-- ── 6 What it does not take ─────────────────────────────────────────────────────────────────
select is(pg_temp.error_of(format('select public.rate_limit_take(%L, %L, %s, %s)', 'auth-code-email', pg_temp.k('c'), x.most, x.seconds)), '22023', '6 refused: ' || x.most || ' in ' || x.seconds)
  from (values ('null', '900'), ('0', '900'), ('3', 'null'), ('3', '0'), ('3', '86401')) x(most, seconds);
select is(pg_temp.error_of(format('select public.rate_limit_take(%L, %L, 3, 900)', x.name, x.key)), '23514', '6 no raw value fits: ' || x.name)
  from (values ('auth-code-email', 'mira@example.com'), ('Auth Code', repeat('a', 43))) x(name, key);

-- ── 7 Purge ─────────────────────────────────────────────────────────────────────────────────
update public.rate_limits set ends_at = clock_timestamp() - interval '1 second' where key = pg_temp.k('b');
select is(public.rate_limits_purge(), 1, '7 the ended windows go');
select is((select count(*)::integer from public.rate_limits), 2, '7 the running ones stay');
select is((select j.schedule from cron.job j where j.jobname = 'linkyo-purge-rate-limits'), '23 * * * *', '7 once an hour');

select * from finish();
rollback;
```

`supabase/tests/console_reads.test.sql` (new):

```sql
-- The console's reads, page by page (20261230100000_console_reads.sql). Thirty accounts of its own; all of it in one
-- rolled-back transaction. What the figures mean is compared with admin_customers(), which the console counted from before.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

delete from public.team_members;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
  select ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid, 'authenticated', 'authenticated', 'cr-' || n || '@example.com', jsonb_build_object('username', 'cr-' || n)
  from generate_series(1, 30) n;
insert into public.team_members (user_id, role) values
  ('00000000-0000-4000-9000-000000000001', 'owner'), ('00000000-0000-4000-9000-000000000002', 'admin'),
  ('00000000-0000-4000-9000-000000000003', 'viewer'), ('00000000-0000-4000-9000-000000000004', 'editor');
create function pg_temp.id(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid; $$;
create function pg_temp.act(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
/** The ids of an answer's rows as the numbers above, in the order it gives them; other accounts of the database left out. */
create function pg_temp.ns(rows jsonb) returns integer[] language sql stable as $$
  select coalesce(array_agg(right(r ->> 'id', 12)::integer order by n), '{}')
  from jsonb_array_elements(rows) with ordinality x(r, n) where r ->> 'id' like '00000000-0000-4000-9000-%';
$$;

-- Account n signed up n days ago. 10 pays, 11 is on trial, 12 is past due, 13 has cancelled and is over, 14 has the team's
-- Pro; 15 is suspended. 20 signs in from a second device and country; 21 fails three times and then gets in.
update public.profiles set created_at = now() - right(id::text, 12)::integer * interval '1 day', last_seen_at = null where id between pg_temp.id(1) and pg_temp.id(30);
update public.profiles set status = 'suspended' where id = pg_temp.id(15);
insert into public.sites (profile_id, kind, onboarded, theme, page)
  select pg_temp.id(n), 'music', true, '{"template": "nocturne"}', jsonb_build_object('profile', jsonb_build_object('displayName', 'Ärla ' || n), 'blocks', '[{"id": "a"}, {"id": "b"}, {"id": "c"}]'::jsonb)
  from generate_series(10, 21) n on conflict do nothing;
insert into public.subscriptions (profile_id, plan, status, started_at, trial_ends_at, canceled_at) values
  (pg_temp.id(10), 'pro', 'active', now() - interval '9 days', null, null),
  (pg_temp.id(11), 'pro', 'trialing', now() - interval '8 days', now() + interval '2 days', null),
  (pg_temp.id(12), 'pro', 'past_due', now() - interval '7 days', null, null),
  (pg_temp.id(13), 'pro', 'canceled', now() - interval '12 days', null, now() - interval '1 day'),
  (pg_temp.id(14), 'pro', 'active', now() - interval '5 days', null, null)
  on conflict (profile_id) do update set plan = excluded.plan, status = excluded.status, started_at = excluded.started_at, trial_ends_at = excluded.trial_ends_at, canceled_at = excluded.canceled_at;
insert into public.entitlements (profile_id, product, source, status, stripe_subscription_id)
  select pg_temp.id(n), 'pro', 'stripe', case n when 12 then 'past_due' else 'active' end::public.entitlement_status, 'sub_cr_' || n from unnest(array[10, 11, 12]) n;
insert into public.invoices (id, profile_id, at, amount_cents, status) values
  ('in_cr_1', pg_temp.id(10), now() - interval '1 second', 900, 'paid'), ('in_cr_2', pg_temp.id(12), now() - interval '1 second', 900, 'failed');
delete from public.blocked_ips where ip in ('198.51.100.21', '203.0.113.10');
insert into public.sign_ins (profile_id, at, result, ip, country, city, device, device_id) values
  (pg_temp.id(20), now() - interval '9 days', 'success', '198.51.100.20', 'DE', 'Kiel', '{"type": "desktop", "os": "macOS", "browser": "Safari"}', 'dev_a'),
  (pg_temp.id(20), now() - interval '2 hours', 'success', '203.0.113.20', 'AT', 'Wien', '{"type": "mobile", "os": "iOS", "browser": "Safari"}', 'dev_b'),
  (pg_temp.id(21), now() - interval '50 minutes', 'failed', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c'),
  (pg_temp.id(21), now() - interval '40 minutes', 'failed', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c'),
  (pg_temp.id(21), now() - interval '30 minutes', 'failed', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c'),
  (pg_temp.id(21), now() - interval '20 minutes', 'success', '198.51.100.21', 'DE', null, '{"type": "desktop"}', 'dev_c');

-- ── 1–2 Rights and shape ────────────────────────────────────────────────────────────────────
create temporary table f as select unnest(array['public.admin_customers_page(text, text[], text[], text, text, integer, integer)', 'public.admin_customer(uuid)',
  'public.admin_customer_lookup(uuid, text)', 'public.admin_overview(integer, integer)', 'public.admin_analytics()', 'public.admin_sign_ins_page(text, integer, integer)']) as name;
select ok(has_function_privilege('authenticated', f.name, 'execute') and not has_function_privilege('anon', f.name, 'execute')
  and not has_function_privilege('service_role', f.name, 'execute'), '1 for signed-in accounts only: ' || f.name) from f;
select ok(p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig), '1 stable, security definer, empty search_path: ' || p.proname)
  from f join pg_proc p on p.oid = f.name::regprocedure;
select ok(not has_function_privilege(r, i, 'execute'), '1 nobody calls ' || i || ': ' || r)
  from unnest(array['public.customer_base()', 'public.sign_in_flags()', 'public.page_views30()',
    'public.customer_pays(text, text, boolean, timestamptz, timestamptz, timestamptz, timestamptz)']) i, unnest(array['anon', 'authenticated', 'service_role']) r;

-- ── 2 Who gets an answer ────────────────────────────────────────────────────────────────────
create temporary table c as select * from (values
  ('page', 'select public.admin_customers_page()', array[1, 2, 3]), ('customer', 'select public.admin_customer(null)', array[1, 2, 3]),
  ('lookup', 'select public.admin_customer_lookup()', array[1, 2, 3]), ('overview', 'select public.admin_overview()', array[1, 2, 3, 4]),
  ('analytics', 'select public.admin_analytics()', array[1, 2, 3, 4]), ('sign-ins', 'select public.admin_sign_ins_page()', array[1, 2, 3])) x(name, call, may);
create function pg_temp.asked(n integer, call text) returns text language plpgsql as $$
begin
  perform pg_temp.act(n);
  return pg_temp.error_of(call);
end;
$$;
select is(pg_temp.asked(n, c.call), case when n = any (c.may) then 'none' else '42501 linkyo:forbidden' end, '2 ' || c.name || ', account ' || n)
  from c, unnest(array[1, 2, 3, 4, 9]) n;

-- An editor sees figures, no people and no money.
select pg_temp.act(4);
select ok(o -> 'newest' = 'null' and o -> 'months' = 'null' and o -> 'churn' = 'null' and o -> 'states' = 'null' and o -> 'risky' = 'null' and o -> 'devices' = 'null'
  and o #> '{moments,0,paying}' = 'null' and (o ->> 'customers')::integer >= 30, '2 an editor''s overview') from (select public.admin_overview() as o) x;
select ok(a -> 'systems' = '[]' and a -> 'browsers' = '[]' and a::text !~ 'example\.com|Ärla', '2 an editor''s analytics') from (select public.admin_analytics() as a) x;

-- ── 3 One page of the customers ─────────────────────────────────────────────────────────────
select pg_temp.act(1);
create temporary table full_list as select e as customer from jsonb_array_elements(public.admin_customers()) e;
select is(pg_temp.ns(public.admin_customers_page(search_text => 'cr-', size => 5) -> 'rows'), array[1, 2, 3, 4, 5], '3 newest first, five');
select is(public.admin_customers_page(search_text => 'cr-', size => 5) ->> 'total', '30', '3 the total of the search');
select is(pg_temp.ns(p -> 'rows') || (p ->> 'page')::integer, array[26, 27, 28, 29, 30, 5], '3 a page past the end is the last one, and says so')
  from (select public.admin_customers_page(search_text => 'cr-', size => 5, page => 99) as p) x;
select is(jsonb_array_length(public.admin_customers_page(size => 1000) -> 'rows') <= 100, true, '3 never more than a hundred');
select is(pg_temp.ns(public.admin_customers_page(search_text => ' äRLA 1') -> 'rows'), array[10, 11, 12, 13, 14, 15, 16, 17, 18, 19], '3 a name in any case');
select is(pg_temp.ns(public.admin_customers_page(search_text => 'cr-7@example') -> 'rows'), array[7], '3 an e-mail address');
select is(pg_temp.ns(public.admin_customers_page(search_text => '%') -> 'rows'), '{}'::integer[], '3 a percent sign is a percent sign');
select is(pg_temp.ns(public.admin_customers_page(search_text => '203.0.113.20') -> 'rows'), array[20], '3 a sign-in''s address');
select is(pg_temp.ns(public.admin_customers_page(plans => '{pro}', statuses => '{past_due,trialing}') -> 'rows'), array[11, 12], '3 plans and states');
select is(pg_temp.ns(public.admin_customers_page(statuses => '{suspended}') -> 'rows') @> array[15], true, '3 suspended');
select is(pg_temp.ns(public.admin_customers_page(place => 'AT') -> 'rows') @> array[20], true, '3 the country of the last sign-in');
select is(pg_temp.ns(public.admin_customers_page(plans => '{pro}', search_text => 'cr-', sort => 'started') -> 'rows'), array[14, 12, 11, 10, 13], '3 the newest plans first');
select is((pg_temp.ns(public.admin_customers_page(sort => 'revenue', search_text => 'cr-') -> 'rows'))[1:2], array[10, 12], '3 who pays first');
select ok(r -> 'logins' = '[]' and r -> 'notes' = '[]' and r #> '{subscription,invoices}' = '[]' and r #>> '{subscription,invoiceCount}' = '1', '3 a row holds no log, note or invoice')
  from (select public.admin_customers_page(search_text => 'cr-10@') #> '{rows,0}' as r) x;
select is((r - 'subscription' - 'logins' - 'notes' - 'city' - 'usage'), (l.customer - 'subscription' - 'logins' - 'notes' - 'city' - 'usage'), '3 a row says what the list says: ' || (r ->> 'username'))
  from jsonb_array_elements(public.admin_customers_page(search_text => 'cr-', size => 30) -> 'rows') r join full_list l on l.customer ->> 'id' = r ->> 'id';

-- ── 4 One customer ──────────────────────────────────────────────────────────────────────────
select is(public.admin_customer(pg_temp.id(n)) #> '{customer}' #- '{usage,views30}' #- '{usage,clicks30}', l.customer #- '{usage,views30}' #- '{usage,clicks30}', '4 the same as in the list: ' || n)
  from unnest(array[10, 13, 20, 21]) n join full_list l on l.customer ->> 'id' = pg_temp.id(n)::text;
select is(public.admin_customer('00000000-0000-4000-9000-999999999999') -> 'customer', 'null'::jsonb, '4 nobody');
select is(public.admin_customer_lookup(page_name => ' CR-15 '), jsonb_build_object('id', pg_temp.id(15), 'name', 'Ärla 15', 'username', 'cr-15', 'status', 'suspended'), '4 looked up by the page');
select is(public.admin_customer_lookup(target => pg_temp.id(15)) ->> 'username', 'cr-15', '4 and by the id');
select is(public.admin_customer_lookup(page_name => 'cr-nobody'), null, '4 no such page');

-- ── 5 The figures ───────────────────────────────────────────────────────────────────────────
select is(pg_temp.error_of(format('select public.admin_overview(%s, %s)', x.days, x.months)), '22023 linkyo:invalid', '5 refused: ' || x.days || ', ' || x.months)
  from (values ('null', '6'), ('0', '6'), ('367', '6'), ('30', 'null'), ('30', '0'), ('30', '25')) x(days, months);
create temporary table o as select public.admin_overview(30, 6) as v;
select is((select (v ->> 'customers')::integer from o), (select count(*)::integer from full_list), '5 all customers');
select is((select v #>> '{states,trialsEnding}' from o), (select count(*)::text from full_list where customer #>> '{subscription,status}' = 'trialing'
  and (customer #>> '{subscription,trialEndsAt}')::timestamptz <= now() + interval '72 hours'), '5 trials that end soon');
select is((select jsonb_array_length(v -> 'moments') || ',' || jsonb_array_length(v -> 'days') || ',' || jsonb_array_length(v -> 'months') || ',' || jsonb_array_length(v -> 'newest') from o), '12,30,6,5', '5 the length of every row of numbers');
select is((select (v #>> '{moments,11,paying}')::integer from o), (select count(*)::integer from full_list where customer #>> '{subscription,plan}' = 'pro' and customer #>> '{subscription,source}' = 'stripe'
  and customer #>> '{subscription,status}' in ('active', 'past_due')), '5 who pays now: not a trial, not the team''s Pro, not who has left');
select is((select v #>> '{months,5,paying}' from o), (select v #>> '{moments,11,paying}' from o), '5 this month''s last bar is now');
select is((select (v #>> '{months,5,cents}')::integer from o), (select coalesce(sum((i ->> 'amount')::integer), 0)::integer from full_list, jsonb_array_elements(customer #> '{subscription,invoices}') i
  where i ->> 'status' = 'paid' and (i ->> 'at')::timestamptz >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'), '5 this month''s paid invoices');

create temporary table a as select public.admin_analytics() as v;
select is((select jsonb_array_length(v -> 'weeks') || ',' || jsonb_array_length(v -> 'cohorts') || ',' || jsonb_array_length(v #> '{cohorts,0,kept}') from a), '12,8,8', '5 weeks and cohorts');
select is((select (v #>> '{funnel,paid}')::integer from a), (select count(*)::integer from full_list where (customer #>> '{usage,onboarded}')::boolean and (customer #>> '{usage,blocks}')::integer >= 3
  and customer #>> '{subscription,plan}' = 'pro' and customer #>> '{subscription,status}' is distinct from 'canceled'), '5 the last step of the funnel');
select is((select sum((s ->> 'value')::integer)::integer from a, jsonb_array_elements(v -> 'countries') s), (select count(*)::integer from full_list), '5 every customer has one country, or none');

-- ── 6 The sign-in log ───────────────────────────────────────────────────────────────────────
create function pg_temp.flags(n integer) returns text[] language sql as $$
  select array_agg((r #>> '{login,result}') || ':' || (select coalesce(string_agg(g, '+' order by g), '') from jsonb_array_elements_text(r -> 'flags') g) order by (r #>> '{login,at}')::timestamptz)
  from jsonb_array_elements(public.admin_sign_ins_page('all', 0, 100) -> 'rows') r where r #>> '{customer,id}' = pg_temp.id(n)::text;
$$;
select is(pg_temp.flags(20), array['success:', 'success:new-country+new-device'], '6 the first sign-in is never odd; a new device and country are');
select is(pg_temp.flags(21), array['failed:', 'failed:', 'failed:failed-burst', 'success:failed-burst'], '6 a burst of failures, and who gets in after it');
insert into public.blocked_ips (ip) values ('203.0.113.20');
select is(pg_temp.flags(20), array['success:', 'success:blocked-ip+new-country+new-device'], '6 a blocked address');
select ok((s #>> '{counts,failed}')::integer >= 3 and (s #>> '{counts,risky}')::integer >= 3 and (s #>> '{figures,burst}')::boolean and s ->> 'total' = s #>> '{counts,failed}'
  and not jsonb_path_exists(s, '$.rows[*] ? (@.login.result != "failed")'), '6 the pane''s own rows and total') from (select public.admin_sign_ins_page('failed') as s) x;
select ok((s ->> 'page')::integer = greatest(ceil((s ->> 'total')::numeric / 2)::integer - 1, 0) and jsonb_array_length(s -> 'rows') between 1 and 2, '6 a page past the end is the last one')
  from (select public.admin_sign_ins_page('all', 9999, 2) as s) x;

select * from finish();
rollback;
```

`supabase/tests/ai.test.sql:298-302`: `'linkyo-purge-rate-limits'` joins the list between `'linkyo-purge-page-stats'` and
`'linkyo-purge-reports'`; the text says "sixteen nightly or frequent jobs in all" (H3 adds one of its own later and counts
again). The demo's System card knows it too: `["linkyo-purge-rate-limits", "23 * * * *"]` in `TASKS` of
`admin/system/sample.ts`, after `linkyo-purge-page-stats`; its name is in section 11.
`supabase/tests/team_mfa.test.sql:68-75` calls every function named `admin_…` without the second step by itself and expects a
refusal: the six new ones must pass it unchanged.

## 13. Tests

### 13.1 Units

| File | Cases |
|---|---|
| `lib/csp-areas.test.ts` (new) | `enforcedSources`: everything on, each area off alone (the way back), all off → `[]`; every page of `app/[locale]` outside `app`, `checkout`, `p`, `design`, `directions`, `kuendigen`, `(legal)/widerruf*`, `termin`, `[...rest]` is in the list, in every word it has (read from the folder, so a new website page is a decision, not an accident); `fittingStart`: null in development, with everything off, and for an area that is off; the team area's text matches `/de/admin`, `/ar/admin/customers`, `/en/login` and, with the website on, `/de/preise`, never `/de/app`, `/u/mira`, `/de/administrator`; sign-in matches `/en/pricing` also while the website is off; the checkout's refuses exactly the enforced addresses |
| `components/own-document.test.tsx` (new) | `startedElsewhere`: no pattern, no entry, no address → false; the page's own address → false even when the pattern does not match; `/de/app` for the team area → true, `/de/admin` → false; `renderToStaticMarkup` draws the children, never the fallback |
| `lib/csp.test.ts` | `violation()` gives `mode` for both formats and `""` for anything else; the changes of 13.3 |
| `lib/csp-config.test.ts` | with `NODE_ENV=production` and `enforcedSources` standing in with everything on, the real config has a rule for each source with `Content-Security-Policy` equal to the report-only value; none on `/app`, `/p`, `/checkout`, `/:username`; none at all in development, and none with the words as they stand while they are `false`; the booking rules are what they were |
| `app/api/csp-report/route.test.ts` (new) | the line with `mode=enforce`, without a mode, ten lines at most, 413, 429, no query of an address in the line |
| `lib/supabase/browser-client.test.ts` (new) | `createBrowserClient` stood in for: the `fetch` it is given sends `/auth/v1/logout?scope=local` with `keepalive: true` and every other address as it came |
| `features/directions/shared/own-image.test.ts` (new) | `ownImageSrc`: a file of ours, `data:`, `blob:` and an address of our Storage folder as they are; `yt3.googleusercontent.com` → the exact address `getImageProps` (next/image) gives for 256 and 75; through the optimizer, so never asked by the browser: `https://<project>.supabase.co.evil.example/storage/v1/object/public/media/a.jpg`, another bucket of the project, `//host/a.jpg`, `/\host/a.jpg`, any address while no project is set; `canvasImageSrc`: Storage too, 1920; the folder is `STORAGE_MEDIA_PATH`; 256 and 1920 are among the sizes and 75 among the qualities the real config allows |
| `features/directions/shared/remote-images.test.ts` | `remoteImageProps`: platform picture → `{}`, Storage and other addresses → unoptimized and no referrer, a file of ours → `{}` |
| `features/account/sign-out-others.test.ts` (new) | the **real** client (`createClient` of `@supabase/supabase-js`, a session in a storage of its own, `autoRefreshToken: false`, `global.fetch` stood in for): 204 → ok, and the request was `…/logout?scope=others` with this session's token; 403 with `session_not_found`, 401, 404, no session at all → `signedOutHere`; 500 and a `fetch` that throws → `serverError` |
| `admin/customers/pages.test.ts`, `figures.test.ts` (new) | the lists and numbers of the sample customers equal what the screens showed (numbers written down before the change); an answer of `admin_overview` and `admin_analytics` (one recorded from the local stack, with the shape of 12.2) gives the same `Figures` as the same customers through `figuresOf`; an answer without a field throws; an editor's own answer (`null` for people, money, risk) is read; a list ordered by views without measured views is the newest first |
| `admin/customers/questions.test.ts` (new) | one question is asked once; another account does not see it; `refresh()` asks only what is looked at; `forget()`; 20 kept; missing → list mode, only one question asked, no failure shown; second step missing → back to the gate; the former answer stays while the next is on its way, a failed page keeps it, a failed filter does not |
| `admin/live.test.ts` | the console's sign-out empties the new stores; after an action the full list is not loaded in question mode |
| `admin/overview-screen.test.tsx` | the range control is there after a range whose read failed, once figures were shown, and not after a first failure; an owner's whole answer under "view as" editor shows no money, no risk and no newest customers, as today |
| `admin/lists.test.tsx` | "Sicherheit" opened on `?filter=blocked`: the question asked is the first page of "Alle", the tiles have its numbers, no row of the log is drawn; "Kunden" with `?sort=views`: the question says views before and after the first answer |
| `lib/server/shared-limit.test.ts` (new) | refused by memory → the database is not asked; refused by the database → its `retryAfter`; error, throw, a broken answer → memory's verdict, and no second question for 30 s; missing → none for 10 minutes; a loopback address and a missing server key → memory only; `pair`: the same e-mail from another address counts for itself, without an address it is never counted; `sharedKey` has 43 characters, contains nothing of the value, differs by name, kind and day. **Silence, for real:** a TCP server of `node:net` that takes the connection and never answers, and the real Supabase client pointed at it (settings stubbed before the import): the first `take` comes back after 1.5 s and within 3 s, the second at once, and the number still holds |
| `features/account/supabase-store.test.ts` | unchanged: the store only hands its `auth` on; TypeScript holds the rest |
| `app/api/limits.test.ts` | the case "/api/auth/code (per e-mail address)" becomes "(per client and e-mail)": one client, one e-mail, 10 in 900 s (without the words "e-mail address", because `perValue` (`:316`) reads them as a limit that holds for every client); new: ten requests from one address do not stop the same e-mail from another; after 20 in ten minutes, each from a new address, the answer is still 200 and `signInWithOtp` was called 20 times; the shared limit's 429 has the body and the `Retry-After` of today |
| `app/api/contact/route.test.ts` | the 101st message of a day: 429, one warning in the log, no e-mail |
| `features/moderation/form.test.ts` | the schema's cases read `server/input.ts`; the file `form.ts` does not name `zod` |
| `packages/config/test/visitor-imports.test.js` (new) | refused: `@/features/app/form`, `../app/screen`, `../../features/app/list`, `../../app`; allowed: `@/features/app-mode/use-app-mode`, `@/features/apple`, `@linkyo/ui`; the icon rule still holds in these folders; each of `VISITOR_FOLDERS` is in `createConfig()`'s last matching entry |
| `lib/route-budgets.test.ts` | the raw row passes, fails one byte above, fails when the route is missing |

### 13.2 Acceptance: one test per line

Every test is red before the change, except rows 9, 14 and 16: they guard what must not break and can only be red while the
new code is wrong. Rows 1 to 5 are the evidence on a build with the words of 5.7 at `true`.

| # | Line | Test | Why it fails today |
|---|---|---|---|
| 1 | Enforcing `Content-Security-Policy` on the listed paths | `csp-enforced-app.spec.ts` "headers" and "it really blocks", in Chromium, WebKit and Firefox | no address has the header |
| 2 | No violation on them, in every state of 5.6 | `csp-enforced-app.spec.ts`, the walks, in the same engines | `/admin/creators` loads `yt3.googleusercontent.com`; and the old sweep never got past the gate |
| 3 | The console's pictures and the dashboard's come from us | the same spec: no request of `/admin/creators` and of the editor goes to a host of `PROXIED_IMAGE_HOSTS` | they do |
| 4 | Sign-in and the team area are enforced however one gets there, and nothing breaks on the way on into the dashboard | the same spec: "a document of its own" and "from the login into the dashboard" (pictures have `naturalWidth > 0`, no violation) | with the header alone, the team area opened from the rail has none, and platform pictures stay empty |
| 5 | From the website to the till nothing breaks, and one order is begun once | `csp-enforced-stub-app.spec.ts` | with the header alone, the payment form never appears |
| 6 | The picture for a story can be saved with a photo from another host | `csp-enforced-app.spec.ts`: the page's photo is a platform's address, the test answers it without CORS headers → the download is a PNG 1080 px wide and the photo is asked from `/_next/image` | `toBlob` throws on a spoiled canvas |
| 7 | No answer to the console holds more than one page of customers | `admin-reads-real-app.spec.ts` (`@real`, 60 seeded customers): opens all console screens, records every answer of `/rest/v1/rpc/*`, counts distinct customer ids: at most 25, in the CSV file's reads at most 100; `admin_customers` is never asked | every screen asks `admin_customers` |
| 8 | The numbers are the same as before | `console_reads.test.sql`; `figures.test.ts` | the functions do not exist |
| 9 | The console works without the migration | `admin-hosted-app.spec.ts` (the stub answers "missing" for the six) | a guard |
| 10 | "Alle anderen Geräte abmelden", real accounts only, and never "Erledigt" when nothing was done | `sign-out-others-app.spec.ts` (`@real`): two browsers signed in; the first presses it; the request carries `scope=others`; the first stays; the second's refresh is refused and it lands on the login; the request answered with 403 `session_not_found` (in the browser): the dialog "Dieses Gerät ist nicht mehr angemeldet", no "Erledigt", "Neu anmelden" leads to `/de/login?next=…`; answered with 500: the message, the button works again; the demo and the iPhone app show no button; de, en, ar; axe; keyboard: Enter opens, focus on "Abbrechen", Escape closes and the focus is on the button again | no button |
| 11 | `/de/melden` ≤ 750 KB uncompressed | the raw row in `check-route-budgets.mjs` | 1,090,852 B (green already if H1's C3 is in: then the row keeps it so) |
| 12 | The rule for the three folders | `visitor-imports.test.js` | no rule |
| 13 | A limit holds for the whole site | `rate_limits.test.sql`; `rate-limit-real.spec.ts` (`@real`): five reports from one e-mail address pass, the count is then in the table under a key that names nothing; the sixth is refused with 429 after the web server's memory was emptied by starting a second `next start` on another port | a second server starts at zero |
| 14 | The limit works while the database is silent, answers with an error, or lacks the function; nobody is locked out by it | `shared-limit.test.ts` (the silent server above) | a guard: no such path exists |
| 15 | A stranger cannot lock somebody out by typing their e-mail address | `limits.test.ts`; `rate-limit.spec.ts` (stub) | eleven requests in somebody's name, from any address, and they wait |
| 16 | The console opens on the blocked addresses with its numbers | `admin-reads-app.spec.ts`: `/de/admin/security?filter=blocked` opened by its address: four tiles with numbers, the blocked addresses, no failure | a guard: red as soon as the pane asks nothing |

Every new and changed screen test runs axe (wcag2a … wcag22aa) and ends with "no underline, no shadow" from the shared
helpers where the file has them. Reduced motion: nothing new moves.

### 13.3 Existing tests that change

| File | Change | Why |
|---|---|---|
| `lib/csp.test.ts` | the case "ships report-only first (the lead's decision …)" becomes "report-only everywhere, enforced on the listed areas"; the two `toEqual` of "reads both formats" (`:105-112`) gain `mode` (`""`, there is no `disposition` in them) | the decision changed; 5.2 |
| `e2e/security-headers-app.spec.ts` | the first test expects the enforced header where `CSP_ENFORCED` says so and none on the others; its helpers come from `e2e/csp.ts`; the team area's walk waits for the heading "Hi" and for each screen's heading | 2.2 #3 |
| `features/directions/shared/media.test.ts:12-15` | the Storage address stays as it is only with `NEXT_PUBLIC_SUPABASE_URL` set to its project (`vi.stubEnv`); one more case for a platform picture. Only without H1: after it `plainImageSrc` stays as it is and the two cases go into `features/app/owner-picture.test.tsx`, one of them for `ownerPictureFile` | 5.3 |
| `features/app/form.test.ts:229-230` | an address outside the list keeps `referrerPolicy="no-referrer"`; one more case for a platform picture through `/_next/image` | 5.3 |
| `admin/system/sample.test.ts:23`, `card.test.tsx:56` | 15 tasks become 16 | the new job |
| `admin/console-controls.test.ts:40-48` | the four screens take `viewsMeasured` from a hook of `customers/queries.ts`; one more line: no `*-screen.tsx` names `useCustomers(` | the full list is the fallback only |
| `admin/overview-screen.test.tsx:83`, `lists.test.tsx:44`, `customer-detail-screen.test.tsx:72` | they stand in for `./customers/queries` instead of `./customers/data` | the screens read there now |
| `admin/live.test.ts:203-355` | "looking one customer up by hand" goes through the look-up; the full list's cases switch list mode on first | 6.2 |
| `e2e/stub/supabase-stub.mjs` | `state.missing` starts, and after a reset is, the six names; a seed may give `answers: { [name]: value }` | today's stub specs keep testing the console without the migration |
| `e2e/bookings-admin-real-app.spec.ts:494-530` (R17) | it holds back `admin_customer_lookup` instead of `admin_customers` | that is what the screen asks |
| `e2e/rate-limit.spec.ts:105-115` (stub) | "10 per e-mail address" becomes: the eleventh request for one e-mail **from one address** is refused, the same e-mail from another address is not | 9.1 |
| `app/api/reports/route.test.ts:18-22` | its stand-in counts only `submit_report` | the limit asks the database too |
| `supabase/tests/ai.test.sql` | one more job | 12.4 |

Unchanged and to be run: `admin-team-failures-app` (its reads fail in list mode, as before), `admin-orders-phone-app`,
`admin-money-app`, `team-mfa-global-app`, `admin.spec`, `settings-fixes-app`, `settings-panes-app`, `not-found-app`,
`templates.spec`, `checkout-app`, `admin-system-app`, the whole `chili*` set; and, because they log out and the login page then loads itself
anew once `signIn` is on, `admin.spec`, `app-mode-app`, `app-sync-app`, `invite-app` and `pwa-app` on a build with the three words `true`
(15, gate 4). `e2e/production-shape.spec.ts` gets **no** row: each row there must fail when
the build's flags are forced on (`web/scripts/check-production-shape-forced.mjs:107-119`), and nothing here depends on a flag. That
the header does not depend on one either is `csp-config.test.ts`' case.

## 14. Budgets

Basis: the uncompressed and the gzip size of a route's first load as `web/scripts/check-route-budgets.mjs` counts them, in
the demo build of this tree that was made for H1 on 2026-12-23.

| Route | Before (raw / gzip) | After | Basis |
|---|---|---|---|
| `/[locale]/melden` | 1,090,852 / 305,951 | ≤ 750,000 raw; about 701,000 / 215,000 | the Zod chunk alone is 389,628 / 90,998 and only this file asks for it; `/[locale]/kontakt` without Zod is 692,442 |
| `/[locale]/app` | 1,298,829 / 335,563 | + 0.3 KB at most | one short file without an import (5.3). The route is at its limit today (335,500) and 28 KB below after H1's item D: measure right after 5.3 |
| `/[locale]/login`, `/signup`, `/admin/**`, `/checkout/**` | — | + 0.6 KB at most each | `own-document.tsx`; the list of pages stays on the server, the page's HTML carries one text of at most 400 characters |
| `/[locale]/admin/customers`, `/analytics`, `/security`, `/subscriptions` | 1,480,638 · 1,460,802 · 1,468,961 · 1,472,410 raw | + 10 KB raw at most each | four small files; the counting of the old way stays for the demo. H1.7's 1.0 MB for list screens is H1's work; this phase may not take more than the 10 KB from it |
| `/[locale]/app/settings/account` | 1,841,587 / 484,024 | + 0.5 KB | one button and one dialog the page has already |
| a console screen's data, 462 accounts | 1,074,029 characters | 16,370 (list) · 5,744 (Overview) · 1,971 (Analytics) · 9,882 (Security) | measured on the local stack, one rolled-back transaction |
| the same, 3,062 accounts and 17,213 sign-ins | 7,717,374 characters, 1,084 ms | 16,371 in 109 ms · 5,836 in 632 ms · 2,036 in 92 ms · 9,982 in 287 ms | the same |
| a code request | no database call for the limit | three short calls more (one when a code is tried), a few ms each in Frankfurt; 1.5 s once in 30 s when the database is silent | function and database both stand in `fra1` / Frankfurt |

Ratchets: a new raw row for `/[locale]/melden` (750,000). No existing number is raised. "close" writes the measured numbers
into the ADR and the baseline table (`docs/PROGRAMME.md:91-110`).

## 15. Gates

For release 0, in "close":

1. SA-1: `pnpm lint`, `pnpm typecheck`, `pnpm test`, a production build, `node apps/web/scripts/check-route-budgets.mjs`, no
   secret in `.next/static` (also not the words `linkyo-rate-limits`).
2. Database, on the local stack only, each command under `flock /tmp/linkyo-db.lock -c "…"`: `pnpm db:reset`, `pnpm db:test`,
   `pnpm db:lint`, `pnpm db:types` with no difference. Each of the two migrations also **without the other one**, and the
   rollback of each followed by the migration again. "base" runs all of this before it merges.
3. Playwright `desktop` and `mobile`, the whole suite on the demo build; the stub specs; `@real` with `--workers=2`.
4. **The policy, tried on.** "policy" runs `csp-enforced-app.spec.ts`, `security-headers-app.spec.ts` and
   `csp-enforced-stub-app.spec.ts` twice: on the code as it is, and on a build with the three words `true` that is not committed.
   On that second build also `admin.spec`, `app-mode-app`, `app-sync-app`, `invite-app`, `pwa-app` (they log out).
5. SA-2, SA-3 for `/de/app/settings/account`, Customers, Overview, Subscriptions, Security, Analytics, `/de/melden`: 390 and
   1440 px at least, de and ar, light and dark where the area has it. Before and after must look the same but for the button.
6. SA-7: the production-shape build stays green; it gets no new row (13.3).
7. SA-8: the page baselines and every `chili*` spec, byte-equal and green: nothing here reaches a creator page.

For releases 1 and 2, on the commit that is released (it holds the one line and nothing else):

8. 1, 3, 6 and 7 again: this is the policy's real test, because every spec that opens a listed address now runs under it.
9. The CI job `e2e-csp-browsers` green: WebKit, WebKit as a phone, Firefox.
10. The way back is tried once, before release 1: `team: false` in `CSP_ENFORCED`, `csp-areas.test.ts` and the "headers" test
    show exactly the team area without the header, back to `true`. Not committed.
11. After the release: the look of 5.7.

## 16. Questions for the owner

| # | Question | Built until then | Recommendation, in one sentence |
|---|---|---|---|
| 1 | Should team members who may only look still see the customers' sign-in log with IP addresses? | yes, as today | No: somebody who only looks does not need to know from where customers sign in. |
| 2 | And the customers' names and e-mail addresses? | yes, as today | Leave it: without them that role has little to look at. |
| 3 | Should the privacy policy name the check values against abuse (made from the IP address or the e-mail address, kept for about a day, not readable back without our key)? | nothing; the texts are yours | Yes, one sentence beside the one about the statistics, read together with the other texts. |
| 4 | When do the two migrations run on the live database (steps 23 and 24 of the go-live table)? | the site works without them | `console_reads.sql` soon, with a backup first; `rate_limits.sql` only on the day the sentence of question 3 is live, because from then on such values are stored. |
| 5 | Does the Vercel plan allow rate-limit rules in its firewall, and may they cost something? | the limits in the code | One rule for the sign-in addresses is enough; ADR 0090 lists it. |
| 6 | Who opens the site on a real iPhone after release 1 and again after release 2, and who looks into Vercel's log for `csp-report … mode=enforce`? | whoever releases | You with your iPhone, five minutes with the list of 5.7; the log is for whoever releases, on the next day and after a week. |

No builder writes the sentence of question 3: `features/legal` is the owner's.

## 17. Beside the other phases

The order is D4, D5, D6, then H1, H2 rest, H3 rest, as much side by side as possible. The later branch rebases on the earlier
one; nobody edits on the branch of another phase.

| This package | May start when these are merged | Why |
|---|---|---|
| **base** | D6 | the newest migration, its types and its job list |
| **limits** | base, D5 (the settings screen), H1 "public" (the account stores, the report form) | the same files |
| **console** | base, D6, H1 "dashboard" (imports of every admin screen, `live.ts`) | the same files |
| **policy** | H1 "base" and "dashboard" (`next.config.ts`, `owner-picture.ts`, `brand-splash.tsx`) | the same files; `lib/csp-areas.ts`, `components/own-document.tsx`, `own-image.ts`, `browser-client.ts`, `e2e/csp.ts` have no neighbour and can be written before |
| **close** | H1 "close" | one phase at a time writes the records |

If H1 is late, each package can go first: the text above says at every place what holds without H1, and H1 then rebases.

**Files D4 to D6 change too.** D5 owns `features/app/settings/**` and lowers ratchets; D6 owns the role dialog, the log,
`admin/live.ts` and `admin/activity/use-activity.ts`. Build on their merged state; nothing here changes `live.ts`.

**Files H1 changes too** (its contract, section 7):

| File | H1 | Here | Rule |
|---|---|---|---|
| `web/next.config.ts` | base: the `turbopack` key | policy: one import, one constant, one line in `headers()` | both stay. `images.qualities` keeps **75**: the addresses of 5.3 carry it (`own-image.test.ts` goes red otherwise) |
| `features/directions/shared/{media,remote-images}.ts` | dashboard: `remoteImageProps` moves to `remote-images.ts` | policy: its new body, and the end of `plainImageSrc` | the function's new body at the place where it stands |
| `features/app/owner-picture.ts` | dashboard: new, with the late list; its users change to it | policy: two lines (5.3) | after H1 nothing else in the dashboard or in "Creators" changes here. H1's section 9 still says `optimizedSrc(src, 1080)`: the functions are `ownImageSrc` and `canvasImageSrc` of `own-image.ts`, and the width is 1920, because a landscape photo has to fill 1080 × 1120 px |
| `app/[locale]/admin/layout.tsx` | `BrandSplash` moves to `features/app/brand-splash.tsx` | policy: `OwnDocument` around the gate | import it from where it is |
| `admin/{overview,customers-list,customer-detail,security,subscriptions,analytics}-screen.tsx`, `admin/bookings/**`, `admin/customers/**` | dashboard: imports (`plain-screen`, `useNow`) | console: what they ask | different lines |
| `admin/{overview-screen,lists}.test.tsx`, `admin/live.test.ts` | dashboard: paths of stood-in modules; `readTeamFor` | console: `./customers/queries` instead of `./customers/data` | keep both |
| `admin/live-customers.ts` | — (its item I leaves it to this phase) | console | H1's `readTeamFor` ends in `refreshLive()`, which reads the list only in list mode (6.2) |
| `features/account/{deferred-store,supabase-store}.ts` | public: signed out without a cookie, requests without the library | limits: one method each | add it behind H1's methods; it loads the real store like `logOut()` |
| `features/moderation/{form.ts,form.test.ts,server/input.ts}`, `lib/is-email.ts`, `app/api/reports/route.ts` | base and public: Zod out | limits: item 1 of section 8 is then done; in the route the limits | H1's names win |
| `web/scripts/check-route-budgets.{mjs,d.mts}`, `lib/route-budgets.test.ts` | base and close: `RAW_BUDGETS`, new numbers | limits: one row | append only; nobody raises a number |
| `docs/**`, `.claude/skills/**`, ADR numbers | close | close | one after the other, the next free number at the merge |

H1's test that no first load carries Zod or our picture list (`features/app/first-load.test.ts`) also reads the new console files and `own-image.ts`:
none of them imports either. H1's limit for the console's lists leaves the 10 KB of section 14.

**Files H3 changes too** (its contract, section 13; its "ground" waits for base, console and limits here, release 0 is
enough):

| File | Here | H3 | Rule |
|---|---|---|---|
| `messages/{de,en,ar}.json`, `lib/supabase/database.types.ts` | base | ground | words: both sides stay; types: `pnpm db:types` after the merge, never by hand |
| `supabase/migrations/` | `20261230100000`, `20261230110000` | `20261231100000`, `20261231110000` | where H3's text names the two of this phase the other way round, 12 is right; nothing hangs on it |
| `supabase/tests/ai.test.sql`, `admin/system/{sample.ts,sample.test.ts,card.test.tsx}` | base: sixteen jobs | ground: seventeen | the later one counts again |
| `e2e/stub/supabase-stub.mjs` | console: six names missing at the start, `answers` | ground: thirteen names more, `prepared` | one start list |
| `e2e/admin-hosted-app.spec.ts` | console | prepared-console | H3 adds a test at the end |
| `app/api/auth/{code,verify,password}/route.ts` | limits: the counts at the top | prepared-server: who the page is prepared for | the counts stay first |
| `admin/{overview,analytics,creators}-screen.tsx` with their tests | console (`overview`, `analytics`), policy (`creators`, only without H1) | prepared-console, vitals | H3 adds panels; what the screens ask stays |
| `features/account/**` | limits: the stores | prepared-server: `server/first-site.ts` alone | no shared file |
| `.github/workflows/ci.yml` | policy: the job `e2e-csp-browsers` | vitals: its switch in a job that exists | different jobs |
| `docs/SUPABASE_SETUP.md` | close: entries 34, 35, rows 23, 24, one job | ground: the ones after them | in this order |

`e2e/production-shape.spec.ts`, `admin/session.tsx` and `app/u/**` are H3's and H1's alone: nothing here touches them. H3's
measuring script is inline and sends to our own address: both allowed by the policy as it is, no hash needed.

## 18. Left out, and why

- H2.1, H2.4's log, the kit's `TextArea`: done (2.1).
- H2.3: waits for the owner (section 10).
- **The streamed CSV route.** The point of H2.4 is that no answer holds more than a page; pages of 100 do that with a right
  that is checked already. A route would need the member's token, a time limit on Vercel and a second place for the rights.
- **The lazy `ReportForm`.** Section 3.
- **`/app`, creator pages, example pages, checkout under the enforced policy.** `/app` takes pictures and embeds from more
  places and is the next step once this has stood for a while: after 5.3 the only known gap there is closed. The checkout
  loads Stripe's own frames and waits for payments to be on. Creator pages stay as they are by order.
- **An enforced policy for a website page reached from inside the dashboard.** Nobody types a code there; loading a price list
  twice would cost people more than it gives them.
- **Nonces instead of `'unsafe-inline'`.** Needs a page made for every visit; the site's pages are static (ADR 0090).
- **The other routes in the shared limits.** Section 9.1 says why for each.
- **The invite queue in Rewards** stays one list (`referral-queue`): it holds people who invited, not all customers;
  acceptance test 7 has 60 customers and no invites, so it does not count it.
- **An index for the search.** At 3,062 accounts a page takes 109 ms; past about 20,000 measure again (header of 12.2).

## 19. Risks, and what was not checked

- **A blocked thing nobody walked past.** The suite walks the known states; an odd one (an old browser, a page kept open over
  a release) can remain. It then shows in the log with `mode=enforce`. "Instant Rollback" takes seconds and takes back the
  header alone; the word in the code needs a build of some minutes.
- **WebKit on Linux is not an iPhone**, and the browsers inside Instagram and TikTok are walked by nobody. That is why the
  website comes last, after a look with a real iPhone.
- **A document keeps its policy.** Three traps were found by reading (the dashboard's pictures, the till, the way into the team
  area and back to the login). A fourth would be a new soft link from a listed page to one that needs another host: the rule
  goes into the skills (section 20).
- **One load more** for people who log out in the dashboard and for a team member who opens the team area from the rail. In
  Linkyo's iPhone app the login page is seen for a moment in the web view after a log-out, as today; the app's own hand-off
  (ADR 0088) watches the address, which stays the same.
- **The contact form's day.** Twenty addresses can use up the 100 messages; the form then refuses until midnight in Berlin and
  names our e-mail address (9.1).
- **Eight wrong codes** typed for somebody's address stop the typing of codes for that account for 15 minutes. That is so
  today; the link in the e-mail still works.
- **Supabase has a wait of its own between two e-mails to one address**, set in the project's Auth settings; it stands in front
  of the 20 in ten minutes and was not looked at.
- **The optimizer refuses a host that is not listed**: such a picture is an empty round, not a broken page. Vercel's plan
  counts optimized pictures; the dashboard adds small ones (256 px, one per account) and none on the public site.
- **Equal values in a sorted list** may stand in another order than in the browser's sort (the same second, the same number
  of views); the database orders by id then, so pages never repeat a customer. A total can change between two pages.
- **At midnight in Berlin** a window starts anew.
- **Three short questions to the database per code request**, bounded by the memory limit and by the pause.
- **Checked here**, on the local stack, always in one transaction that was rolled back: `rate_limits.sql` without its cron line;
  `console_reads.sql` against copies of the console's own counting for 400 random customers ("all equal"); the roles; the
  sizes and times of section 14; every line of both pgTAP files with stand-ins for `ok()` and `is()` (25 and 128, all ok).
- **Not checked here**: pgTAP itself, the cron line, `db:lint`, any browser, any build (all forbidden or busy). The size numbers
  come from the H1 build; the sizes of `own-document.tsx` and `own-image.ts` are estimates. That `canvas.toBlob` fails today for a photo
  from Storage, that the three engines treat `reload()` alike and that `keepalive` lets the log-out finish are read from code
  and standards, not tried: the tests of 5.6 are where they are tried. The Arabic sentences were not read by a native
  speaker. Whether Vercel's plan charges for firewall rules is question 5.

## 20. Records

- **ADR "next free" (a): the enforced policy.** Extends 0090: which areas, in which order and in releases of their own,
  why report-only stays beside it, what replaced the week and in which engines (5.6), that sign-up, login, the team area and the
  checkout load themselves anew when the document came with another policy while a website page reached from the
  dashboard does not (5.4), what the policy does not do (`'unsafe-inline'`), the way back. 0090's status line and its
  decision 1 get a dated note; so do its limits table and "in-memory only" (9.1).
- **ADR "next free" (b): limits for the whole site.** The table of 9.1, the key, what happens without an answer, what is
  kept (pseudonymous check values, about a day), why a limit per e-mail address alone never refuses a person. ADR 0092 (reports)
  and 0131 (contact form) get a dated note where they name their limits.
- **ADR "next free" (c): the console asks for what it shows.** Extends 0016 and D6's; six functions, prices in the web, the way
  without the migration, no CSV route.
- `docs/DECISIONS/README.md`: three lines; line for 0090.
- `docs/SUPABASE_SETUP.md`:
  - entries 34 (`console_reads`: needs `20261119100200_team.sql` and what its guard names) and 35 (`rate_limits`: needs nothing)
    after `:191-197`, each "may come before or after any other"; the list of local-only migrations in the table at the top (`:11`);
  - go-live rows 23 and 24 after `:283` with read-only checks. **23, `console_reads`:**
    `select bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')) from unnest(array['public.admin_customers_page(text, text[], text[], text, text, integer, integer)', 'public.admin_customer(uuid)', 'public.admin_customer_lookup(uuid, text)', 'public.admin_overview(integer, integer)', 'public.admin_analytics()', 'public.admin_sign_ins_page(text, integer, integer)']) f;`,
    then the console's Kunden shows the same number of customers as before. **24, `rate_limits`, only when `/datenschutz` on the live
    site names the check values against abuse:** `select has_function_privilege('service_role', 'public.rate_limit_take(text, text, integer, integer)', 'execute') and not has_function_privilege('anon', 'public.rate_limit_take(text, text, integer, integer)', 'execute');`
    and `select count(*) = 1 from cron.job where jobname = 'linkyo-purge-rate-limits';`. `db push` would run both at once: while the
    sentence is missing, step 23 goes through the SQL editor or the Management API. Until both have run, the launch check of the
    bookings names them as missing (it compares the project with the files here), as it says at row 22;
  - "Scheduled jobs" (`:399-420`): the heading's count and a row `linkyo-purge-rate-limits` (migration 35), hourly at :23, deletes
    counters whose window has ended.
- `docs/ARCHITECTURE.md`: `rate_limits` in the list of tables; the console's reads.
- `docs/PROGRAMME.md`: a "Status" note under H2 rest with what differs, the baseline rows for the policy and `/melden`, the
  owner's questions beside row 21.
- Skills: `linkyo-team-console` (real-account reads: which hook for which screen, "a new screen never calls `useCustomers()`",
  the CSV file), `linkyo-supabase` (the two migrations, `rate_limit_take`), `linkyo-qa-release` (`e2e/csp.ts`, `isEnforced`,
  the three specs, `E2E_OTHER_BROWSERS=1`, the raw budget row, "a new website page goes into `lib/csp-areas.ts`"), `linkyo-creator-dashboard` (pictures from platforms through `remoteImageProps`,
  `useOwnerPictureSrc` and, for a canvas, `canvasImageSrc`; `signOutOthers`), `linkyo-payments` (`OwnDocument` in the checkout's layout; a new
  way to the till needs nothing more),
  `linkyo-link-metadata` (a new picture host goes into `remote-images.ts` and nowhere else).
- A rule for all of them, one sentence: "A page under the enforced policy keeps it while people go on inside the site; what a
  page needs from another host must be allowed where they came from, too, or the page loads itself anew (`OwnDocument`)."

## 21. What "base" left for the packages after it (23 December; wins over the sections above)

Built and closed: 686a4526; b1dc4d72; a0905b16; a2b8baa1; 993c7c0e; 8e983aae; 44de23fd. The tree every package starts from is `trial/h` (bcd91400): the live site, D5, D6 (closed 26072494), H1 "base" and H2 "base" joined.

**From the builder**

- limits: rate_limit_take(limit_name, limit_key, max_count, window_seconds) returns {ok, retryAfter}. It accepts names of a-z and hyphens up to 40 characters, keys of exactly 43 base64url characters and windows of 1 to 86400 seconds. Otherwise it raises 22023 or 23514. Only service_role may call it. The seven app.settings words are in place.
- console: admin_customers_page, admin_customer, admin_customer_lookup, admin_overview, admin_analytics and admin_sign_ins_page are in database.types.ts with the arguments of section 12.3. admin.customers.exportUnread is in place. A ready comparison of SQL and TypeScript for 400 customers can serve figures.test.ts: script /tmp/claude-0/s/479666850261/scratchpad/h2-base/cmp/cmp.ts, answers /tmp/claude-0/s/479666850261/scratchpad/h2-base/out.txt.
- close: the SUPABASE_SETUP.md items of section 20 are done (entries 34 and 35, steps 23 and 24, the job row, the table at the top). Check them against the ADR numbers once those exist; the entries name the programme items for now.
- close or owner: until rate_limits.sql has run on the hosted project, the launch check of the bookings never says 'ready'. The privacy sentence of question 3 is therefore needed before the bookings flag (O.7h) too. The docs say so.
- Whoever owns check-bookings-live.mjs: its advice 'out of order, do not run this one now' is wrong for migrations that replace nothing, such as rate_limits and activity_pages. The docs explain it for step 24; the script is unchanged.
- Older gap, not mended: the 'Scheduled jobs' table in docs/SUPABASE_SETUP.md has no rows for linkyo-purge-page-stats (migration 13) and linkyo-purge-reports (migration 14), so its count is two short.
- H3 ground: the job list now has sixteen entries (ai.test.sql, sample.ts, sample.test.ts, card.test.tsx). Count again when you add yours.

**From the closer**

- console: the CSV export must read with `after`, not with contract 6.4's page loop. Start with 00000000-0000-0000-0000-000000000000, then pass the last id of each answer, and stop when an answer has fewer rows than `size` (at most 100). That answer has only now, viewsMeasured and rows (no total, page or countries), in id order; `sort` and `page` are ignored. Sort the finished rows in the browser.
- console: the six function names are unchanged. Kinds and templates that are no key arrive as 'other' from the list, Overview's newest and Analytics; admin_customer() gives the raw kind and the template cut at 40. Names are cut at 120. The old admin_customers() still gives all of these raw and whole.
- console: 57014 (timeout) and 22023 do not mean that a function is missing, so they must not switch to the old list; show them as a failure.
- console: until step 23 has run on the hosted project, one page with odd `blocks` still makes admin_customers(), the fallback, fail.
- limits: rate_limit_take() is unchanged. Every new key leaves a row (about 245 bytes, measured by the reviewer) until its window ends plus at most 5 minutes, so do not count on keys a stranger can vary freely without a second, coarser limit.
- limits: the details of a 23514 error repeat the value that was passed. Log only the error code.
- close: the records should say that step 23 replaces admin_customers() and must run in its turn, and that linkyo-purge-rate-limits runs every 5 minutes. docs/PROGRAMME.md was not touched.
- H3: the job list stays at sixteen entries; only the schedule of linkyo-purge-rate-limits changed. Anything that later replaces admin_customers() must start from the body in 20261230100000_console_reads.sql, or the guard is lost.

**Open**

- Not done: no production build, no browser suite, nothing on the hosted project (as ordered).
- The log (Security) reaches the 8 s limit at roughly a million sign-ins in 30 days; that is an estimate between the two measured sizes. The way out named in the header is to store a sign-in's flags in a column when it is recorded. All times come from a shared local machine.
- With plan_cache_mode forced to generic at 200,000 accounts, Overview did not finish within my 100 s limit for the whole script. In the normal mode it stayed at 6-7 s over nine calls in one session, so I changed nothing.
- Deviation from the contract: console_reads replaces admin_customers(), which the contract leaves as it is. Its rollback keeps the new line.
- Deviation from the contract: admin_customers_page has the extra argument `after`, and docs/SUPABASE_SETUP.md was changed although it is not in the package's list.
- The commit message of 993c7c0e says the list, Overview and one customer take 'a tenth of the time'. Measured, it is about a fifth to an eighth for the list and an eighth or less for Overview.
- By my reading, older migrations also compare `username` with ::citext under an empty search_path, which would not use the name's index. Not measured, not changed.
- prettier --check warns about sample.ts; it did so before this work too, and I did not reformat it.

- (20:15) `console_reads.test.sql` "11 a page is looked up by its index" can fail in the full run (statistics of an empty table from an earlier file). Repaired in 3655050e on work/h2-base (`analyze public.profiles;` before `set local enable_seqscan = off;`): do not repair it again; it comes with the merge. If it is red in your full run, that is the only reason.

## 22. Decisions after the review of "policy" (24 December, 04:50 UTC; wins over the sections above)

Findings with evidence: `h2-rest/policy-findings.json` in the scratchpad (first list F1–F7, second P1–P6). A browser walk by a stranger on another machine is under
way; its findings come as `h2-rest/policy-browser-findings.md`: look for it before you finish, and once more at the end.

| Finding | Decision |
|---|---|
| P1 odd spellings escape the header | Repair in `proxy()`: letters, digits and `-._~` written as `%xx` are decoded, encoded white space and control characters dropped, then 308 to the plain address with the query kept. Never a loop (the answer's own address must never be redirected again: prove it for every address in the tests), never for `/api`, files or addresses with other encodings (Arabic, `%2F`, `%25`). |
| P2 the booking document's stricter policy goes along | Repair as proposed, both nets: full loads out of `/termin` pages (logo, not-found page) and `fittingStart("checkout")` refuses these addresses in every state. This is a fault of today's site too: with bookings off, `/de/termin` shows the not-found page under a policy that forbids Supabase, and somebody who goes on to the log-in from there cannot sign in. |
| P3, F5 unsaved words lost on the way into the team area or to the till | Plain document links from the dashboard to the team area and to `/checkout/*`, always (not only while enforced): one behaviour, one load, `beforeunload` asks. |
| P4 foreign picture addresses in odd spellings | Repair with one shared function that parses, used by both files. Creator pages' bytes stay inside their budget. |
| P5 reports about other websites | Repair as proposed. |
| P6 `script-src-attr 'none'`, `base-uri 'none'` | Into the one policy now, so it only reports with release 0 and is enforced from release 1 on. First show by a search and a unit test that no page of ours writes an event-handler attribute or a `<base>` (Next's own HTML, e-mails are not meant). If something of ours does, leave it out and say so. |
| F1 an owner's own MP4 link in previews | `media-src 'self' https:` for `signIn` and `team` only; behaviour stays as ADR 0024 says. Walk as proposed. That visitors never see such a clip while the field offers it is an older contradiction: a question for the owner, not for this package. |
| F2 nobody can read a day of log lines | 5.7 becomes: watch the live log during the first hour after each release and repeat the walk by hand; the proof before release 2 is that walk plus the specs, not a day of lines. A small daily count in the database (day, directive, mode, origin, number) goes on the list of later work, not now: it needs a migration. |
| F3 the way back | The five steps of the finding go into the ADR, the skill and the comment. |
| F4 the job in Safari's and Firefox' engines never starts | A workflow file of its own, `.github/workflows/browsers.yml`: `workflow_dispatch`, and `push` on `claude/gate-*` only when the head commit's message contains `[browsers]`; a `timeout-minutes`; the job leaves `ci.yml` or is called from there, so that it exists once. Whoever releases starts it. Expect to repair the spec after its first run; that run is started by the main session, not by you. |
| F6 no `mode=` from older Safari | `mode=unknown`. |
| F7 who loads sign-up twice | Sign-in also accepts our own report-only pages as a start (`/widerruf`, `/widerrufsbelehrung`, `/design`, `/kuendigen`, the not-found page), if that is one list in one place; the dashboard and the booking pages stay out. Correct the sentence in 5.5 by what is true then. |

Numbers of the decision records: 0138 (a) the enforced policy, 0139 (b) limits for the whole site, 0140 (c) the console asks for what it shows.
