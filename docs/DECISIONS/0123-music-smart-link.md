# 0123 — The smart music link: one release link, the other stores suggested

**Status.** Accepted (2026-12-12) for the build. Deezer and Apple (iTunes) run without a key wherever real accounts run;
Spotify's search, YouTube Music and TIDAL stay **off until their server keys are set** (see "What is off"). No
migration. Builds on [0009](0009-music-smart-links.md) (our own resolver instead of Odesli, which this ADR implements
and narrows), [0026](0026-link-metadata.md) (oEmbed and pictures re-served by our optimizer), [0008](0008-public-page-rendering.md)
(budgets), [0062](0062-black-and-grey-dashboard.md) (the dashboard's palette), [0090](0090-csp-and-limits.md) (rate
limits) and [0098](0098-manual-publishing.md) (the published copy).

## Context

- A musician's release lives on five or six stores. Today the creator pastes each store's link into the music block by
  hand; most paste one and stop, so their fans on other stores find nothing.
- ADR 0009 proposed an own resolver (identify the release, take its ISRC or UPC, look it up elsewhere) and ruled out
  Odesli (keyless access ended; it belongs to a competitor). It was never built.
- What makes it hard:
  - creator pages load nothing from third parties and set no cookies, so the lookup can only happen at edit time, on
    our server, and its result must become ordinary links in the page;
  - the stores' APIs differ: some need no key (Deezer, Apple's iTunes Search), some need a key we do not have yet
    (Spotify Web API, YouTube Data API, TIDAL), one has no public search at all (Anghami);
  - a name match can be wrong (a cover version, a remaster, another artist with the same name), so a match is a
    suggestion the creator confirms, never a link we publish;
  - the `/app` first load had about 48 B of headroom (335,320 of 335,368 B gzip), so the sheet's new code must load
    lazily;
  - this container (and CI) cannot reach the stores, so every provider runs against fixtures and a local stand-in.

## Decision

1. **Edit time only, our server only.** `POST /api/music-links { url, artist? }` (signed-in creators, Bearer) reads the
   pasted release and looks for it on the other stores. `GET /api/music-links` says which stores this server asks.
   Creator pages never call it and change in nothing but one new glyph (Anghami).
2. **Codes first, then the exact name.** The pasted link is read from its own store (title, artist, kind, day, cover,
   ISRC for a song, UPC for an album or EP). Every other store is asked by that code; a store without a code search, or
   a source without codes, is matched by the exact title and artist, and such a match is marked **"Bitte prüfen"** and
   not preselected.
3. **One module per store behind one interface** (`StoreProvider`: `read?`, `find`, `confirm?`), in
   `apps/web/src/features/music-links/server/`. Each provider parses its store's answers with zod. The sheet promises only
   the stores this server asks (`GET` lists each as `on`, `off` or `manual`).
4. **Keyless stores on by default, keyed ones off until their key is set**; `MUSIC_LOOKUP=off` switches the whole
   lookup off (the sheet then says the search is off and the creator adds links by hand).
5. **The creator confirms, in one step.** The sheet lists each store with its glyph, name, the shortened address, a
   "Bitte prüfen" tag and a checkbox (code matches ticked, name matches not). "N Links hinzufügen" adds the ticked ones
   (at most 10 links in the block, no duplicate store or address, the creator's own links win), fills an empty title,
   artist, kind and release date, and offers the cover only if the block has none: one change, one Undo. Nothing goes
   live: the change is part of the sheet's draft, saved with Save; under manual publishing it waits for Publish.
6. **Covers only through our image optimizer.** A suggested cover is kept only when its host is one we already re-serve
   (`PROXIED_IMAGE_HOSTS`; Deezer's two CDN hosts are added); the sheet draws it through `/_next/image` and creator pages
   re-serve it the same way (`isOwnPicture`). No store picture is ever hot-linked into a creator page.
7. **Anghami is listed, never searched.** It joins `PLATFORMS`, `detectLink` recognises `*.anghami.com`, and it has an
   original glyph (a disc with a cut-out "A"). The sheet says "Anghami-Link selbst einfügen" and offers a row for it.
   Amazon Music is not added (no public search either; +26 B of first load for a platform nobody asked for yet).
8. **A demo resolver.** Without real accounts the sheet answers from `features/app/music-lookup/sample.ts`: two made-up
   links by the fictional "Mila Aurel", marked "Beispiel", no network call at all (not even to our route, which answers
   404 in a demo build).

## Details

### The stores

| Store | Module | Needs | Reads a pasted link | Finds by | Notes |
| --- | --- | --- | --- | --- | --- |
| Deezer | `deezer.ts` | nothing | yes (track also reads its album's UPC) | `track/isrc:`, `album/upc:` (with and without a leading zero), exact name | errors come as HTTP 200 (`code 800` none, `4` quota), so no data cache, memory only |
| Apple Music | `apple.ts` (iTunes Search/Lookup) | nothing | yes (`?i=` song, album, storefront kept) | `lookup?upc=` (and its other form), exact name | no ISRC lookup: a song is found through its album's UPC; `confirm()` checks a name anchor's barcode; artwork 600×600 |
| Spotify | `spotify.ts` | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` (client credentials) | yes | `isrc:`, `upc:` (both forms), exact name | token kept in memory until it expires, forgotten on 401; day-precision dates only |
| Spotify oEmbed | `oembed.ts` | nothing | title and picture only | — | used while Spotify's key is missing, so a pasted Spotify link still works; the release is then anchored by name on Deezer |
| YouTube Music | `youtube.ts` | `YOUTUBE_API_KEY` | yes (`watch?v=`, `OLAK5uy_` album playlists) | the artist's "– Topic" channel and the exact title only | always "Bitte prüfen"; a search costs 100 of the 10,000 daily units; `browse/MPREb_` album pages are refused with a clear message |
| TIDAL | `tidal.ts` (Open API v2, JSON:API) | `TIDAL_CLIENT_ID`, `TIDAL_CLIENT_SECRET` | yes | `filter[isrc]`, `filter[barcodeId]` (both forms) | codes only, no name search; the v2 shapes are from the documentation, not yet checked against the live API |
| Anghami | — | — | no | — | `manual`: the creator pastes it |

The base addresses come from server variables (`DEEZER_API_BASE`, `ITUNES_API_BASE`, `SPOTIFY_API_BASE`,
`SPOTIFY_ACCOUNTS_BASE`, `SPOTIFY_OEMBED_BASE`, `YOUTUBE_API_BASE`, `TIDAL_API_BASE`, `TIDAL_AUTH_BASE`; never
`NEXT_PUBLIC_`). Empty is the store's own address. A value is accepted only when it is the store's official https host,
or a loopback address off Vercel (the stand-in); anything else switches that store off, so a deployment can never send a
key or a release to a stray host (`musicBase()` in `server/config.ts`, as `ticketmasterBase()` in ADR 0104).

### Reading the link

`identify.ts` (shared by the sheet and the server, pure) turns a pasted address into a store, a type and an id, and
builds the canonical address from them (tracking parameters, `intl-xx`, `/embed`, `spotify:` URIs, Apple storefronts
and `itunes.apple.com`, Deezer language steps, `listen.tidal.com` all handled). It refuses with its own reason:
`shortLink` (spotify.link, spoti.fi, deezer.page.link, apple.co, tidal.link: we never follow redirects),
`notRelease` (an artist or playlist), `unsupportedLink` (SoundCloud, Bandcamp, Amazon Music, Anghami, anything else).
A refused link asks no store.

### Timeouts and failures

- Each call: 4 s, no redirects, no cookies, no referrer, `Accept: application/json`, at most 1 MB read.
- Each store: 6 s for its two or three calls (`STORE_DEADLINE_MS`); the whole lookup: 15 s (`LOOKUP_DEADLINE_MS`;
  the route's `maxDuration` is 20 s). Stores run at once; a slow store is cut at its deadline even if it ignores its
  signal.
- A store that fails, times out, is over its quota or answers 5xx "found nothing there"; the sheet lists it among
  "Nicht gefunden bei". Only the pasted link's own store failing refuses the lookup (502 `failed`, with a retry).
- Refusals: `invalid`, `shortLink`, `notRelease`, `unsupportedLink`, `sourceOff` (a YouTube or TIDAL link without
  that key), `needArtist` (a Spotify oEmbed without the artist: type it and search again) 400; `notFound` 404;
  `failed` 502; `unavailable` 503 (switched off); `rateLimited` 429; `unauthorized` 401. The browser adds `offline`.

### Limits

20 lookups per account and 40 per client address in 10 minutes (each lookup asks up to five stores), 120 status reads
per account; in-memory per instance like every route limiter (ADR 0090). `limits.test.ts` holds them.

### Caching (and why not Postgres)

- `server/cache.ts`: a memory per server instance. A store's answer for an id or a code is kept 24 hours, a name search
  6 hours, "this store has none" 30 minutes (a release goes live store by store), at most 2,000 entries (oldest out
  first), two identical questions at once share one request, failures are never kept.
- Apple's lookups and Spotify's oEmbed also use Next's data cache for one day (`next.revalidate`), which holds only 200
  answers. Deezer stays out of it because its errors come as 200. Calls with a key (Spotify, YouTube, TIDAL) are
  `no-store`.
- Why this is enough: the answers are public catalogue data, not about the creator; a lookup happens a few times per
  release, at edit time; the stores' limits are per address or key and far above that. A shared Postgres cache would add
  a table, its RLS, a sweep and a Datenschutz line about stored data for a gain only at a scale we do not have.
  Revisit when the Apple limit (about 20 a minute per address) or YouTube's daily units are hit (open point).

### Privacy

- The stores get the release only: its id or address, title, artist name, ISRC or UPC, and our key where one is
  needed. No e-mail address, no account, no IP address (nothing is forwarded; the stand-in records that no identifying
  header ever arrives), no cookie, no referrer.
- Nothing is stored per creator. Store answers live in memory (≤ 24 h) and partly in the data cache (≤ 1 day).
- The Datenschutz names it in "Musik-Links" (`#musik-links`, `features/legal/texts.ts`, with `REVIEW.check` and
  `REVIEW.transfer`), listing exactly the stores this build asks (`legalOptions().musicStores`, from
  `musicStoresAsked()`), what they get, what is kept and for how long; the retention list has its line. Without real
  accounts or with `MUSIC_LOOKUP=off` the section is absent. The legal pages are built statically: **redeploy after
  setting or removing a key** (the variables are build variables in `turbo.json`).
- No data export or deletion change: nothing about a person is stored.

### The sheet

- `features/app/music-lookup/panel.tsx`, the first part of the music sheet, loaded by `lookup-lazy.tsx`
  (`next/dynamic`, `ssr: false`, a skeleton while it loads). The wrapper passes `accessToken` and `supabaseEnabled`,
  which the dashboard has loaded already, so the panel adds no module to the first load.
- Console palette only (semantic classes, no palette or tint classes, no shadow, no underline). Phone first: one
  column, rows of at least 48 px on a phone, buttons with their 44 px hit areas.
- The field ("Füg den Link zu deinem Release ein") is a search landmark: Enter searches and never saves the sheet; a
  recognised release link pasted into it searches at once. Errors are the field's description (`aria-invalid`,
  `aria-describedby`); the busy state is `aria-busy` and a polite status line ("Suche bei …", "In 4 weiteren Stores
  gefunden.", "3 Links hinzugefügt. …"). After Add, focus moves to Undo; after Undo, back to the field. Motion follows
  `prefers-reduced-motion`.
- de, en and ar; Arabic mirrored, store names Latin in `<bdi>` (visible text) or between U+2068 and U+2069 (status lines
  and descriptions). The help article "Inhalte hinzufügen" has a paragraph on it.

## Tests

- Unit (vitest): `identify.test.ts` (59: every store's address forms, refusals), `server/providers.test.ts` (25: each
  provider against fixtures in `server/__fixtures__`, `callJson`, token keeping, Deezer's 200 errors),
  `server/resolve.test.ts` (24: the four releases against the stand-in in-process, off stores, oEmbed, `needArtist`,
  `sourceOff`, failures, quota, timeouts, 500, memory, what the stores receive, the switches and base rules,
  `musicStoresAsked`), `app/api/music-links/route.test.ts` (18: auth, demo 404, off switch, limits, refusals),
  `app/api/limits.test.ts` (both lookup limits), `music-lookup/apply.test.ts` and `sample.test.ts`, the legal texts
  (`texts.test.ts`), the messages' parity, `packages/blocks` (`detect.test.ts`: Anghami).
- The local stand-in `e2e/mocks/music.handler.mjs` (port `MOCK_MUSIC_PORT`, default 54396; started by `E2E_MOCKS=1`)
  serves Deezer, iTunes, Spotify (API, accounts, oEmbed), YouTube and TIDAL with four made-up releases: "Nachtstrom"
  (ISRC on every store), "Glasland" (an EP by its UPC, Spotify with a leading zero), "Kupferlicht" (only by name) and
  "Leerlauf" (only on Deezer); `/__music/fail`, `/__music/reset` (unit tests only) and `/__music/requests`.
- Playwright: `e2e/music-link-app.spec.ts` (demo; de and ar, desktop and mobile; axe light and dark on the sheet with
  results and with an error; no request leaves the origin and none reaches our route; `MUSIC_SHOTS=<dir>` saves the
  sheet) and `e2e/music-link-real.spec.ts` (`@real`, desktop: 401, the four releases, the cover through
  `/_next/image`, Save, a visitor's page without cookies or third-party requests, manual publishing holding the change
  back, no identifying header at the stand-in). CI runs the real one with the stand-in's bases and dummy keys
  (`.github/workflows/ci.yml`).

## Budgets

- `/app` first load: **+3 B gzip** (335,272 B against the fan list's 335,269 B; measured with
  `check-route-budgets.mjs` on a demo build). `"anghami"` in `PLATFORMS` (`rules.ts`) and its `detectLink` line
  (`detect.ts`) added about 100 B of minified code, but they also pushed one batch of the first load over Turbopack's
  `minChunkSize` (50,000 B of unminified code): the seven modules the dashboard shares with the team console and
  `/design` (`rules.ts`, `detect.ts`, `project.ts` and `release.ts` of the blocks package, `editor/state.ts`,
  `app/blocks.ts`, `app/metadata.ts`) left the dashboard's large chunk for a chunk of their own, which cost about
  245 B gzip in all (335,514 B, over the line).
  The offset: `detectLink` builds its id-less detections through one local `hit(type, platform, label)` (the same four
  keys in the same order; 309 addresses compared old against new, `detect.test.ts` unchanged), which takes about
  460 B of minified code out of that batch and keeps it under the threshold. The panel (about 7.6 KB gzip of its own
  code, estimated) loads only when a music sheet opens; the wrapper sits in the lazily loaded sheet chunk.
- `app.musicLookup` adds about 1.2–1.6 KB gzip of messages to the dashboard's server payload (not JavaScript).
- Creator pages: **+0 B** of page code (the same raw bytes; gzip −1 to +5 B from chunk names): no creator page chunk
  carries `detectLink`'s Anghami line or the glyph map. Nothing else changes for visitors.

## Rollback

- `MUSIC_LOOKUP=off` (then redeploy, so the Datenschutz drops its section): the route answers 503, the sheet says the
  search is off, everything else stays.
- Removing a key switches only that store off; the sheet lists it as not set up.
- Code rollback: remove the panel from `block-form.tsx`; the route, providers and messages can stay or go. Anghami in
  `PLATFORMS` must stay once any page has saved an Anghami link (the schema would refuse that page otherwise).

## Open points

- **Terms before the keyed stores go on.** Spotify (developer terms: no "competing" catalogue, attribution, the 2026
  quota rules for apps in development mode), YouTube (API Services terms; units: about 100 lookups a day on the default
  quota) and TIDAL (developer terms, whether the Open API v2 shapes match `tidal.ts`). Each key is set only after the
  founder has read them with the lawyer, like E7 for Ticketmaster.
- Apple's iTunes Search limit (about 20 calls a minute per address) is undocumented; the memory helps, a shared cache
  may be needed later (Postgres, or Vercel's data cache for Deezer once its errors are told apart).
- Amazon Music: no public search; add the platform when creators ask (+26 B of first load).
- YouTube Music album pages (`browse/MPREb_…`) cannot be read; the creator pastes a song or the album's playlist link.
- Apple's default storefront is `de`; a creator outside Germany may get a German Apple address for an album that is
  also sold elsewhere (the address works worldwide, the storefront redirects).
- The dashboard's ImageInput shows an existing remote cover unoptimized from its host (behaviour from before this ADR);
  the panel itself draws covers through the optimizer.
- The Datenschutz does not yet describe `/api/link-metadata` (oEmbed of pasted links, ADR 0026); that predates this
  ADR and needs its own section.
- Pasting a Spotify link while Spotify's key is missing reads only title and picture: the artist comes from the sheet
  (`needArtist` otherwise), and every match is "Bitte prüfen".
