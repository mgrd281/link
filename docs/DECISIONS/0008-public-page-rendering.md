# 0008 — Public creator page rendering (Phase 1 spike)

**Context.** Spec: JS < 70 KB, LCP < 1.5 s on 4G, CLS 0, Lighthouse ≥ 95. Phase 0 prototypes render through the App
Router with client islands: Lighthouse mobile 90–99, CLS ≤ 0.03, but **205 KB JS** (React + Next runtime + islands).
The reference analysis shows competitors at 39 KB–1.7 MB.

**Proposal.** Render public pages with the same React renderer components to **static HTML on the server**
(`react-dom/server` in a Route Handler or build step, cached as ISR with tag revalidation), inline critical CSS
(Tailwind compiled per renderer), and ship ~3 KB of vanilla islands: click-to-load embeds, newsletter form, analytics
beacon (`sendBeacon`). Fonts: only the active pairing, preloaded, `size-adjust` fallbacks. The dashboard preview keeps
using the React components directly → still "the real renderer".

**Spike exit criteria.** JS ≤ 10 KB, Lighthouse 100/100/100/100 on the three direction pages, identical HTML output in
dashboard preview and public page (snapshot test).

## Revision (Stage 4, WP4.3, 2026-11-25): the budget restated as page code

**What changed.** The spike's separate static renderer was never built: creator pages render through the App Router
with the same React components as the dashboard preview. The 10 KB and 70 KB figures counted all script, the
framework included (React, React DOM and Next's router, about 136 KB gzip that every route loads and the browser
caches), so they could not be met by any App Router page. The audit (E-01 to E-04, E-07) measured 157.6 KB of page
code on `/u/<name>` and 180.9 KB on `/<locale>/p/<slug>`, a 605 KB first load on `/app` with Supabase's library in a
demo build, 119 KB of HTML on `/de` and link preview cards of up to 995 KB, and nothing stopped them from growing. The
budgets are now stated as page code and checked on every build.

**Page code** is the gzip size of the JavaScript a route's HTML loads (the client entry chunks of its layouts, page
and boundaries) minus the framework (`rootMainFiles` in Next's build manifest and Next's own client entries).

**Decision.**

1. **Budgets** (gzip at zlib's default level; 1 KB = 1,000 bytes):
   - creator pages (`/u/<name>`, `/u/<name>/<project>`, `/<locale>/p/<slug>`, `/<locale>/p/<slug>/<project>`, and the
     media kits `/u/<name>/media-kit` and `/<locale>/p/<slug>/media-kit`, [0095](0095-media-kit.md)): page code at most
     35 KB;
   - the dashboard (`/<locale>/app`): first load (framework and page code) at most 350 KB, and a demo build ships no
     Supabase code to any `/app` route;
   - the home page (`/de`): its HTML at most 60 KB;
   - every prerendered link preview card: at most 300 KB.
2. **Creator pages are server components with small islands.** Only the parts that need the browser ship script: the
   picture viewer (on its first press), the rail buttons, the privacy notice, the players, share, copy, the live
   badge and events, the motion toggle, the Linkyo bar, and `Unblur` (next/image's after-load clean-up). Islands join
   class names with `cx`, not `cn` (tailwind-merge and the token object stay on the server); pictures are next/image's
   attributes without its client component (`PlainImage`); Laufbahn's client parts load with Laufbahn's pages only.
   In Turbopack a `next/dynamic` in a server component does not split client code off: a lazily loaded part needs a
   client module that imports it.
3. **Words per route group.** A layout passes its client components only the namespaces they read
   (`CLIENT_NAMESPACES` in `src/i18n/client-messages.ts`, one constant to extend; e2e/portfolio-perf-app.spec.ts fails on
   a missing message).
4. **The dashboard** loads the Supabase store and client only with real accounts, the QR code, the story picture, the
   profile form and the sheets when they open, and keeps Zod out of its first load.
5. **Link preview cards** with photos are JPEG at quality 80 (`features/share/jpeg.ts`; next/og writes PNG only).
6. **Gates.** `apps/web/scripts/check-route-budgets.mjs` reads the build and fails on any budget above; CI runs it after the demo
   build and after the build with real accounts. `lighthouserc.json` measures `/de/p/ronja-feldkamp`,
   `/de/p/ronja-feldkamp/hafenlicht` and `/ar/p/elena-novak` on the mobile preset with performance at least 0.9 as an error, `/de`
   at least 0.84 as an error and `/de/templates` at 0.9 as a warning (since 2026-12-24, [0137](0137-what-a-page-loads-first.md);
   more addresses since, in the file). e2e/portfolio-perf-app.spec.ts measures what a creator page really loads (the same page
   code, from the browser) and that its islands still work.

**Measured** (demo build; before restated with the final counting, see the script's header):

| | before | after | budget |
|---|---|---|---|
| page code `/u/<name>` | 157.6 KB | 29.9 KB | 35 KB |
| page code `/u/<name>/<project>` | 102.9 KB | 23.0 KB | 35 KB |
| page code `/<locale>/p/<slug>` | 180.9 KB | 31.7 KB | 35 KB |
| page code `/<locale>/p/<slug>/<project>` | 127.6 KB | 26.1 KB | 35 KB |
| page code `/<locale>/p/<slug>/media-kit` ([0095](0095-media-kit.md), 2026-12-01) | – | 30.7 KB | 35 KB |
| page code `/u/<name>/media-kit` ([0095](0095-media-kit.md), 2026-12-01) | – | 29.2 KB | 35 KB |
| page code `/<locale>/p/<slug>`, long date lists ([0096](0096-bigger-galleries-and-date-lists.md), 2026-12-03) | 34.1 KB | 34.2 KB (+115 B) | 35 KB |
| page code `/u/<name>`, long date lists ([0096](0096-bigger-galleries-and-date-lists.md), 2026-12-03) | 32.3 KB | 32.5 KB (+116 B) | 35 KB |
| first load `/<locale>/app`, long lists ([0096](0096-bigger-galleries-and-date-lists.md), 2026-12-03) | 330.8 KB | 330.8 KB (+28 B) | 350 KB |
| first load `/<locale>/app` | 605.3 KB | 319.6 KB | 350 KB |
| `/app` routes with Supabase code (demo) | 16 | 0 | 0 |
| HTML `/de` | 119.2 KB | 53.5 KB (after [0085](0085-home-page-speed.md); 72.2 KB with the site pages before it) | 60 KB |
| largest link preview card | 994.8 KB | 233.1 KB | 300 KB |

**Update (2026-12-24, [0137](0137-what-a-page-loads-first.md), phase H1).** The budgets of the decision above stay. Measured on the
demo build before (`03772c17`) and after: page code `/u/<name>` 32,070 → 22,747 B, `/u/<name>/<project>` 24,342 → 14,930 B,
`/u/<name>/media-kit` 29,097 → 19,745 B, `/<locale>/p/<slug>` 34,946 → 25,622 B, `/<locale>/p/<slug>/<project>` 27,429 → 18,011 B,
`/<locale>/p/<slug>/media-kit` 30,539 → 21,186 B; first load `/<locale>/app` 335,143 → 300,062 B. The script checks more than
decision 6 lists, on every route it names:

| Kind | Where | Limit |
|---|---|---|
| first load, gzip | `/signup`, `/login` | 200 KB |
| | `/app/editor`, `/app/design`, `/app/settings`, `/app/media-kit` | 420 KB |
| | the four panes of `/app/bookings` ([0110](0110-appointments.md)) | 420 KB |
| first load, uncompressed (`RAW_BUDGETS`) | `/melden` (programme phase H2, item 5) | 750 KB |
| | the team area's customers, orders, activity, creators and team | 1.0 MB |
| | its overview, reports, bookings and templates | what they weighed and 15 KB |
| first load | every route | no Zod |
| | every route outside the dashboard and the team area | no crash event; and nowhere the address failure reports go to ([0128](0128-before-the-bookings-flag.md)) |
| page code, gzip | the booking flow, the examples' flows, the manage page ([0110](0110-appointments.md)) | 35 KB, each step's island 12 KB |
| scripts of the page, gzip | `/de/p/jonas-brandt` (Laufbahn, programme phase L) | 200 KB |
| HTML, gzip | `/de`, `/de/preise` ([0132](0132-prices-and-promises.md)) | 60 KB |
| style sheets, brotli (`STYLE_PAGES`) | `/u/<name>`, its projects, its media kit | 20 KB |
| | the booking flow | 21 KB |

A creator's page or the booking flow also fails when the creator sheet is not among the sheets it loads.

Ratchets hold a page at what it weighed at its last deliberate change: `FIRST_LOAD_RATCHETS` at 2 % more, `PAGE_CODE_RATCHETS`
(`/u/<name>`) at 100 B more, and never above the limit of the route: sign-up's ratchet is its 200 KB. Two per cent are 4 to 7 KB,
so a ratchet stops a drift, not a kilobyte: compare the numbers of `--json` before and after a change. A ratchet goes down with a
lighter page and up only with a decision that says why.

**Allowances of the 2026-12 build program.** Six features share the 889 B left on `/<locale>/p/<slug>` and the
19.2 KB left on the `/app` first load (wave-0 scaffold `9e9472a`: 34,111 B and 330,752 B). Each feature adds its row
here when it lands, measured on the tree it lands on with `node scripts/check-route-budgets.mjs --json` (gzip,
1 KB = 1,000 B), so the next one knows what is left:

| Feature (ADR, landed) | `/<locale>/p/<slug>` allowance | measured | after (left) | `/<locale>/app` allowance | measured | after (left) |
|---|---|---|---|---|---|---|
| long lists ([0096](0096-bigger-galleries-and-date-lists.md), 2026-12-03) | ≤ 160 B | +115 B | 34,226 B (774 B) | ≤ 1.5 KB | +28 B | 330,780 B (19,220 B) |
| past events ([0097](0097-past-events.md), 2026-12-03) | 0 B | +0 B | 34,226 B (774 B) | ≤ 1.8 KB | +350 B | 331,130 B (18,870 B) |
| drafts ([0098](0098-manual-publishing.md), 2026-12-03) | 0 B | +0 B | 34,226 B (774 B) | ≤ 3.5 KB | +3,209 B | 334,339 B (15,661 B) |
| release countdown ([0099](0099-release-countdown.md), 2026-12-03) | 0 B | +0 B | 34,226 B (774 B) | 0 B | +29 B (+4 B the feature, +25 B the preview's `Suspense` fix for every sheet) | 334,368 B (15,632 B) |
| desktop QR ([0101](0101-desktop-qr.md), 2026-12-03; measured on the integration branch after the release countdown) | 0 B | +0 B raw (−1 B gzip, chunk names) | 34,225 B (775 B) | 0 B | +0 B raw (−2 B gzip, chunk names) | 334,366 B (15,634 B) |
| tour dates ([0104](0104-event-feeds.md), 2026-12-03; measured on the integration branch after desktop QR) | 0 B | +0 B over `3635fd7` (+1 B over `a5000dd`, chunk names) | 34,226 B (774 B) | ≤ 0.6 KB, raised to ≤ 1 KB over `3635fd7` by the build lead (0104, "The lane gate"; replaces the open owner decision) | +943 B over `3635fd7` (+945 B over `a5000dd`) | 335,311 B (14,689 B) |

**Consequences.**

- A change that makes a creator page, the dashboard or the home page heavier fails CI; the budget is raised only by
  a decision here.
- `/de` was over its budget at this revision (67.4 KB, then 72.2 KB with the site pages of [0084](0084-site-pages.md));
  [0085](0085-home-page-speed.md) brought it to 53.5 KB without a visible change.
- A new island on creator pages counts against 35 KB; a client component that starts reading a namespace adds it to
  its route group's list.
- A segment's picture files count too: whatever client component an `opengraph-image.tsx` imports, even only through
  a module it reads for one helper, joins the route's script (`opengraph-image--metadata` in the client manifest).
  The media kit's first card brought the preview dock that way, 4.7 KB ([0095](0095-media-kit.md)); cards import
  only server code.

**Status.** Revised (Stage 4, WP4.3); the spike's proposal above is superseded by this revision.
