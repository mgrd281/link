# 0125 — Custom domains for creator pages

**Status.** Accepted (2026-12-12) for the build; **switched off until `VERCEL_API_TOKEN` and `VERCEL_PROJECT_ID` are set**
on the deployment (and the migration is on the hosted database). Linkyo subdomains (`mila.linkyo.app`) are built
behind `LINKYO_SUBDOMAINS=on`, off by default. The migration is `20261212130000_custom_domains.sql`; it replaces no
function and changes no existing table, and **applying it alone changes nothing for any host**: the proxy looks at a
request's host only while a switch is on (decision 5). Builds on [0008](0008-public-page-rendering.md) (budgets),
[0062](0062-black-and-grey-dashboard.md) (the dashboard's palette), [0066](0066-selling-in-germany.md) (Pro),
[0067](0067-going-live.md) (ISR on `/u`, the proxy), [0087](0087-app-mode.md) (no word about Pro in the app) and
[0101](0101-desktop-qr.md) (the page's QR code).

**Context.**

- Creators who sell under their own name want their page at their own address (`www.mila-musik.de`), not only at
  `linkyo.app/mila`. Every link-in-bio product with a paid plan offers it there; it is the most-asked Pro feature
  after AI drafts.
- What makes it hard:
  - Vercel serves a domain, and issues its certificate, only once the domain is on the project. Adding one takes the
    Vercel REST API with a token that may manage the whole project, so it lives on the server only;
  - a domain must prove it is the creator's before anything is added to Vercel, or anyone could park someone else's
    domain on Linkyo;
  - the proxy runs on every request: a lookup per request would put the database in front of every page view;
  - creator pages are cached HTML (ISR), the same copy for every visitor, set no cookies and load nothing from third
    parties; that must stay so on every host;
  - the dashboard, the API and the marketing site must never answer on a creator's domain (phishing under a creator's
    name, cookies on a foreign host);
  - the container that builds this cannot reach Vercel or the internet's DNS: everything external has a local
    stand-in, and the feature stays off without its keys.

## Decisions

1. **One domain per account, in `public.custom_domains`.** `hostname` (lowercase, IDN as punycode, at most 253
   characters, the rules of `domain_hostname_ok()`, mirrored in `features/custom-domains/hostname.ts` and compared by
   a test), `status` (`pending` → `verified` → `active` / `failing`), `token` (32 hex characters made by the database,
   never chosen by the client), `vercel_records` (Vercel's own TXT challenge when it asks for one, at most four),
   `created_at`, `verified_at`, `active_at`, `last_checked_at`, `last_error` (`txt`, `route`, `vercel`, `vercelAdd`,
   `dns`, `taken`), `updated_at`. Refused hostnames: IP addresses, ports, paths, Linkyo's and the platforms' own
   (`linkyo.app`, `vercel.app`, `vercel-dns.com`, `supabase.co`, … and every subdomain of them), reserved endings
   (`localhost`, `local`, `internal`, `invalid`, `onion`, `arpa`, `home`, `lan`, `corp`, …), and the deployment's own
   hosts (`ownHostnames()`).
2. **Writes only through security-definer functions.** The owner reads its row (RLS, a column list in the app); the team
   reads with `customers.view`; nobody writes the table directly. `add_custom_domain(host)` (the signed-in account:
   `inactive`, `notPro`, `invalid`, `exists`, `taken`, `ok`; Pro and an active account are checked in SQL, not only in
   the route), `remove_custom_domain()` (answers what was removed, so the route can release it), and, for the service
   role only, `custom_domain_checked(account, domain, txt_ok, route_ok, problem, records)`, the one place that turns a
   check's outcome into a status. A pending claim blocks nobody: the first account whose TXT record is found verifies
   the domain (a partial unique index on verified rows), any other gets `taken`.
3. **Proof first, then Vercel.** "Jetzt prüfen" (`POST /api/domains/check`, 12 per account in 10 minutes, 60 per
   address an hour) reads `_linkyo.<host>` TXT; only once it holds the token does the server add the domain to the
   Vercel project, verify it there (Vercel's own TXT record when the domain was used on Vercel before; the pane lists
   it), and ask Vercel's config endpoint whether the DNS points at Vercel. The route records: CNAME to
   `LINKYO_DOMAIN_CNAME` for a subdomain (default `cname.vercel-dns.com`), A to `LINKYO_DOMAIN_A` for an apex
   (default `76.76.21.21`); the pane says "am besten mit www". Without Vercel (tests) the DNS alone decides. A lookup
   that cannot be made is `dns`, never "missing". The resolver is an interface: the system resolver (2.5 s, two tries)
   in production, a memory table in unit tests, the stand-in's table in the real-mode e2e suite (`LINKYO_FAKE_DNS`, read
   only on a loopback address, off Vercel, in a test run).
4. **Vercel only from the server, off without its keys.** `features/custom-domains/server/vercel.ts`: add, read,
   verify, config, remove, each answer parsed with zod, 8 s timeout, `?teamId=` when `VERCEL_TEAM_ID` is set.
   `VERCEL_API_BASE` may point at a loopback stand-in only off Vercel; anything else turns the feature off. Without
   `VERCEL_API_TOKEN` and `VERCEL_PROJECT_ID`: `GET /api/domains` answers `available: false` and the pane says
   "kommt bald", adding answers 503, the daily job 404, the pricing says "geplant", the plan pane does not list it and
   the Datenschutz does not describe it. Nothing is half there.
5. **Routing in `proxy.ts`, only while switched on.** The proxy reads a request's host only with real accounts and a
   switch on: the Vercel switch (`VERCEL_API_TOKEN` and `VERCEL_PROJECT_ID`, read by the same pure function as the
   server's `domainsEnabled()`, `features/custom-domains/switch.ts`) for creators' own domains, `LINKYO_SUBDOMAINS=on`
   for subdomains. **Switched off, `proxy.ts` answers every host and path exactly as before this ADR** (the same
   function body runs, `ownHost`; a test compares a foreign host's answers with linkyo.app's for the dashboard, sign-in,
   creator addresses, the media kit, prepared pages' PDFs and a subdomain, with no token, a token alone and a project
   alone), and nobody is asked: the migration alone, a stray DNS record pointing at Vercel or a forgotten alias change
   nothing. Switched on, a host is one of:
   - Linkyo's own: the site URL's host and its www/apex sibling, the creator domain's likewise,
     `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, every `*.vercel.app`, `LINKYO_APP_HOSTS`
     (each with its sibling), `localhost` (and every name under it), `127.0.0.1`, `::1` (bracketed or not) and any bare
     IP address: everything as before;
   - a subdomain of the creator domain, with `LINKYO_SUBDOMAINS=on` and a valid creator name: that page; any other
     name under the creator domain is a 404;
   - any other valid hostname, with the Vercel switch on: a custom domain (decision 6); a host that breaks the
     hostname rules: 404. With only subdomains on, every other host stays as before.

   On a creator's host only the page answers: `/` → `/u/<name>`, `/<project>` → its project page, `/cv`, `/letter`,
   `/application`, `/media-kit` → the kit (the query kept); `/<name>` and `/<name>/…` (the page's own Linkyo-style
   links) 308 to `/` and `/…`; `/<locale>/fans/sent` (where a sign-up without JavaScript lands: the fan list's form
   answers with a relative 303, [ADR 0122](0122-fan-list.md)) 307s to the same address on the site; every other path
   the proxy sees (the dashboard, the marketing site, sign-in, `/u/*`, three segments and more) is a bare 404 with no
   Linkyo route named. The demo never looks a host up. A page's languages on its host (`/en`, `/en/<project>`, `/` by Accept-Language, the
   switcher's `/en/<name>…` 308 to `/en…`, hreflang on the domain): [ADR 0124](0124-page-languages.md), decision 2.
5a. **The API on a creator's domain: the original matcher.** The matcher stays as it was (`/api`, `/_next`, `/_vercel`
   and files skipped), so `/api/*` on a creator's domain answers as on linkyo.app, and the fan list's form (which
   posts to `/api/fans/subscribe` from the page) works there. The risk looked at: the API's routes act on a bearer
   token (the dashboard's calls), a secret (cron, webhooks) or the request's own body (the beacon, reports, the fan
   form); Linkyo's session cookies are host-only on Linkyo's host, so a creator's domain never carries a session. Two
   routes read the request's address: `/api/auth/confirm` sets session cookies on the host it is called on, which on a
   creator's domain gives nobody anything (no dashboard answers there, and only a token issued for that host would
   sign anyone in); `/api/auth/code` names an origin in the e-mail link's `redirect_to`, which carries the sign-in
   token. It names the request's own origin only on Linkyo's own hosts (`linkOrigin` in `routing.ts` with the proxy's
   list, through `server/link-origin.ts`: a preview or a local server keeps its links) and the site URL for every
   other host, a creator's domain or subdomain included; switched off it names the request's origin as before. So a
   creator cannot have a sign-in link for someone else's address point at their domain and catch its token by moving
   the domain's DNS away from Vercel. Supabase Auth's Redirect URLs list stays a second fence (it accepts a
   `redirect_to` only when listed, else the Site URL): it holds Linkyo's own hosts only, never a pattern such as
   `https://**`, and go-live step 8i checks it. With that, widening the matcher (which this ADR's first build did,
   refusing `/api/*` on creators' hosts) would buy nothing and would break the fan form there.
6. **A lookup per host, cached.** The proxy asks `domain_page(host)` over PostgREST with the publishable key only (it
   answers `username` and `serve` or `forward` for an active or failing domain, nothing else); answers, the negative
   ones included, are cached 60 s in the function instance, at most 1,000 hosts, one request in flight per host; a
   failed lookup is not cached and answers 503. Before the migration (`PGRST202`) every host is treated as before.
7. **Pro lapses: forward, keep the domain.** Without Pro, `domain_page` answers `forward` and the host 307s to the
   Linkyo address with the same path; the domain stays on Vercel and comes back when Pro does. The pane says so.
   A temporary redirect, so search engines keep the domain.
8. **The page under its domain.** One cached copy of the page serves both hosts. `public_domain(handle)` (the hostname
   while the domain is active and its owner has Pro) gives `loadPublicPage` a `domain`; the canonical link, the link
   preview's URL and address, the desktop QR code (`https://<domain>?src=qr`), the media kit's printed address and the
   OG cards then name the domain. A failing domain is served but not canonical. `loadPublicPage` asks for the domain
   only while the Vercel switch is on, so switched off no page names one (the proxy would not serve it). Legal links in the footer and the
   report link stay absolute on Linkyo's host. No cookie and nothing from third parties, as on `linkyo.app`.
9. **Linkyo subdomains are every plan, behind a switch.** `LINKYO_SUBDOMAINS=on` serves `<name>.<creator domain>`
   without a database lookup (an unknown name is the page's own 404). It needs the wildcard `*.linkyo.app` on the
   Vercel project (Vercel's nameservers for the wildcard certificate). The canonical address stays `linkyo.app/<name>`.
10. **The dashboard pane.** Settings › Eigene Domain (`/app/settings/domain`, a route of its own; also in the command
    palette under "domain", "dns", "www"): what it is; with the switch off "kommt bald"; Free: one plain note and one
    row to the plan (in the iPhone app without the word "Pro", ADR 0087); Pro: the form (validated as in SQL), then the
    records with copy buttons (`<bdi dir="ltr">`, wrapping, never cut), "Jetzt prüfen" with the state in plain words
    and in a status region, "Seite öffnen" and "Adresse kopieren" once active, remove behind a ConfirmDialog. The demo
    is Free: the same note, then a sample marked "Beispiel" that runs the whole flow in the browser and sends nothing.
    Black and grey, phone first, de/en/ar.
11. **Daily re-check.** `/api/maintenance/custom-domains` (Vercel Cron `41 4 * * *`, `CRON_SECRET` or
    `MAINTENANCE_SECRET`) checks every verified domain whose last check is older than 20 hours, 120 a run, four at a
    time, within 45 s: an active domain that stops pointing at Linkyo turns failing (its canonical address goes back to
    Linkyo), a failing one that points back turns active.
12. **Privacy and contracts.** The Datenschutz describes the feature while it runs (`legalOptions().domains`,
    `#eigene-domain`: what is stored, the DNS lookups, what Vercel receives: the domain only) with its retention
    ("bis Sie sie entfernen oder Ihr Konto löschen"); a test compares the named parts with the table's columns. The
    AGB's § 4 item ("Bietet Linkyo Pro eine eigene Domain an, …": the domain stays the creator's, forwarding after Pro,
    no liability for the provider's DNS) stands in every build, as 0104's § 3 paragraph does, so contract terms do not
    change the day the token is set. Both carry `[vom Anwalt zu prüfen]`. The data export lists the domain with its
    check state; deleting the account (own or by the team) removes its domain from the Vercel project after the
    database deletion (the row cascades).
13. **Budgets.** Creator page code +0 B (the address helpers run on the server). The `/app` first load gains only the
    route entry in `features/app/routes.ts` (one `ROUTES` row, the pane in `SETTINGS_PANES` and `GROWN_PATHS`, a
    title key). Measured on the demo build stacked on ADR 0120–0123: `/[locale]/app` 335,293 B gzip, +21 B over the
    music link's 335,272 B (the same 25 chunks, none split), under the 335,368 B ceiling; every creator page +0 B. The
    pane, its client and the hostname rules load with the route.

**Follow-up, 25 December 2026: appointments on a creator's host.** Merged with the bookings (ADR 0110), a creator's host
also answers `/termin` and `/termine` with their booking flow, under the flow's own enforced policy
(`BOOKING_CSP_SOURCES` in `next.config.ts` lists `/termin`). `/<username>/termin` leads to `/termin`, a language in front
of the name into the query (`/en/<username>/termin` → `/termin?lang=en`), and `/<locale>/termin`, where a visitor manages
a booking, on to the site. Switched off, nothing of it answers.

## Consequences

- Nothing changes for any host until the Vercel token and project are set (or `LINKYO_SUBDOMAINS=on`). From then on, a
  production alias that is not in the list of own hosts is answered as a foreign host (a creator's domain or a 404):
  every alias goes into `LINKYO_APP_HOSTS` before the token is set.
- The API answers on a creator's domain as on linkyo.app (decision 5a); sign-in e-mails asked for there link to the
  site, and Supabase's Redirect URLs list keeps naming Linkyo's own hosts only.
- On a creator's host, static files (`/_next/*`, `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, anything with a dot)
  are served as on Linkyo's host: the sitemap and robots.txt are Linkyo's. A project whose slug equals the creator's
  username cannot be reached on that host (its path redirects to `/`).
- Dashboard Home's share card and QR keep the Linkyo address (its code is in the first load); the pane offers the
  domain's own copy and open rows.
- The Vercel API shapes are taken from its public documentation as remembered at build time and pinned by fixtures and
  the stand-in; the first run against the real API (with a throw-away test domain) is part of going live.

## Going live

1. Apply `20261212130000_custom_domains.sql` to the hosted database (after the migrations before it; go-live step 8h in
   `docs/SUPABASE_SETUP.md`). Nothing changes for visitors or creators: the switch is still off.
2. Before the switch (go-live step 8i): put every production alias into `LINKYO_APP_HOSTS` (comma-separated), and check
   that Supabase Auth's Redirect URLs list names Linkyo's own hosts only (no pattern that covers other hosts).
3. Create a Vercel access token scoped to the Linkyo team, with access to the one project; set `VERCEL_API_TOKEN`,
   `VERCEL_PROJECT_ID` and, for a team project, `VERCEL_TEAM_ID` (server only, Production), then redeploy: from then on
   foreign hosts are creators' domains or 404. Leave `VERCEL_API_BASE` unset. `LINKYO_DOMAIN_CNAME` /
   `LINKYO_DOMAIN_A` only when Vercel names other targets for the project.
4. Check one test domain end to end (TXT, CNAME, "Jetzt prüfen", the page, the certificate, remove).
5. The lawyer reviews the Datenschutz section and the AGB item; the review markers keep a launch build back until then.
6. Subdomains: add `*.linkyo.app` to the project (Vercel nameservers), then set `LINKYO_SUBDOMAINS=on`.

## Tests

- Unit: hostname rules (and their SQL twin), the switch, host classification (own hosts, siblings, Vercel's, this
  machine) and routing, the lookup cache (negatives, failures, in-flight), the proxy switched off (every foreign host
  answered exactly as linkyo.app, nobody asked), with subdomains only, and on creator hosts (served paths, redirects,
  refusals, the fan result, forward, 503, before the migration, demo), the matcher as before, a page naming no domain
  while switched off, the sign-in e-mail's link origin (`linkOrigin`; `/api/auth/code` on own hosts, on a creator's
  domain and switched off), DNS outcomes, the Vercel client against fixtures and against the stand-in, a whole check, the export,
  the legal texts, the release on deletion, pricing and the plan pane.
- pgTAP: `supabase/tests/custom_domains.test.sql` (84 tests: schema, hostname rules, add gating, RLS and grants,
  security definer, every check transition, `taken`, `domain_page` and `public_domain`, Pro lapse, remove, cascade).
- Playwright: `e2e/domains-app.spec.ts` (demo, de and ar, desktop and mobile, axe, screenshots into `DOMAINS_SHOTS`)
  and `e2e/domains-real.spec.ts` (`@real`: connect, check, a request with the domain's Host header served the page,
  refusals there, the API answering as on Linkyo's host, forward without Pro, Free refused) against `e2e/mocks/vercel.handler.mjs` (`MOCK_VERCEL_PORT`,
  default 54395, token `vercel-local-test`, fake DNS under `/__dns`).

## Rollback

First remove every connected domain from the Vercel project (their names: `select hostname from public.custom_domains
where verified_at is not null;`), and with subdomains on the `*.linkyo.app` wildcard: Vercel keeps routing a domain
that is on the project, and a switched-off proxy answers it as it answers linkyo.app (the site and the sign-in under a
creator's name). Then unset `VERCEL_API_TOKEN` (and `LINKYO_SUBDOMAINS`) and redeploy: the proxy answers every host as
before, no page names a domain, the pane says "kommt bald", the pricing "geplant". The migration's header lists its
rollback (drop the six functions, then the table and `domain_hostname_ok`).
