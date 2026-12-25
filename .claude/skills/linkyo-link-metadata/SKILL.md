---
name: linkyo-link-metadata
description: How pasted links get their real title, artist and picture in Linkyo (/api/link-metadata via platform oEmbed, pictures re-served by our image optimizer), and the smart music link that finds a pasted release on the other stores (/api/music-links, ADR 0123). Use when adding a platform or a music store, when a pasted song or video shows a placeholder, when a platform picture fails to load, or when touching detectLink, PLATFORMS, PROXIED_IMAGE_HOSTS, images.remotePatterns, features/music-links/** or features/app/music-lookup/**.
---

# Linkyo link metadata

See ADR 0026. A pasted link becomes a block right away (`detectLink` in `packages/blocks`). A moment
later the editor fills in the real details.

## Flow

1. `features/app/site-context.tsx` → `enrich(blocks)` after Add. The welcome flow calls it too.
2. `features/app/metadata.ts`:
   - `metadataUrl(block)` picks the URL: a video's page or a release's first link;
   - `fetchLinkMetadata(url)` calls our route;
   - `metadataPatch(current, added, meta)` only fills fields that still hold their placeholder.
3. `src/app/api/link-metadata/route.ts` calls `lookupLinkMetadata` (`src/lib/link-metadata.ts`),
   which asks the platform's oEmbed (`OEMBED` map). Apps and skills
   have their own sources (ADR 0055): `appStore()` uses Apple's public lookup
   (`itunes.apple.com/lookup?id=…&country=…`), `github()` uses GitHub's API plus the folder's
   `SKILL.md` front matter (`skillFrontMatter`; optional server-only `GITHUB_TOKEN`). Google Play has
   no keyless API. The route never fetches the pasted address itself. It has a 3 s timeout, a 200 kB
   cap and a one-day cache.
4. The `enrich` reducer action patches the block without an undo step of its own.

## Pictures stay private

- `features/directions/shared/remote-images.ts` → `PROXIED_IMAGE_HOSTS`, an exact host list.
  A shared host that serves many owners' files (cdn.shopify.com holds every Shopify shop) never goes
  on that list: add the one owner's folder to `PROXIED_IMAGE_FOLDERS` (host plus path prefix) instead.
- `next.config.ts` builds `images.remotePatterns` from it, and `MediaImage` sends those hosts
  through `/_next/image`. A visitor's browser never contacts YouTube or Spotify.
- The route returns a picture only if `isProxiedImage()` accepts it.
- A new picture host goes into `remote-images.ts` **and nowhere else**: not into the policy's `img-src` (`lib/csp.ts`),
  because the dashboard and the team area ask our own address for it too (`remoteImageProps`, `useOwnerPictureSrc`,
  `canvasImageSrc`; ADR 0138). A page under the enforced policy keeps it while people go on inside the site; what a page
  needs from another host must be allowed where they came from, too, or the page loads itself anew (`OwnDocument`).
- Whether an address is another server's is asked in one place, `onAnotherServer` (`foreign-address.ts`), with the
  browser's own parser.

## Access and the Datenschutz

- `/api/link-metadata` answers without a sign-in on purpose: the demo dashboard (no account) uses it too. It only
  ever asks the fixed platform endpoints above with the pasted link or its id, never the address itself, and is
  limited to 60 requests per address a minute (in memory), with answers cached a day at the CDN and an hour in the
  browser.
- The Datenschutz section `#link-details` (`linkDetails()` in `features/legal/texts.ts`, always present) names the
  platforms asked, what they receive and what is kept; `texts.test.ts` holds it to that. A new platform is named
  there too.

## Add a platform

1. Make sure `detectLink` recognises the address (`packages/blocks/src/detect.ts`, add a test in
   `test/detect.test.ts`).
2. Add its keyless oEmbed endpoint to `OEMBED` in `src/lib/link-metadata.ts`, keyed by
   `detection.platform` (or, with no oEmbed, a source function like `appStore()` that reads a fixed
   host, routed in `lookupLinkMetadata`). Check the real
   response first, for example with
   `curl -s "https://<platform>/oembed?url=<encoded>" | python3 -m json.tool`, and note which
   fields carry the title, author and thumbnail.
3. Add the exact thumbnail host(s) to `PROXIED_IMAGE_HOSTS`. Never use wildcards, and skip signed,
   expiring URLs (TikTok).
   Name the platform in the Datenschutz's `linkDetails()` and in its test.
4. If the platform formats titles oddly (SoundCloud's "Song by Artist", YouTube's "Artist -
   Topic"), normalise it in the route or in `metadataPatch`.
5. Tests:
   - extend `route.test.ts` (stub `fetch` with `vi.stubGlobal`);
   - extend `metadata.test.ts` when patch rules change;
   - e2e stubs `**/api/link-metadata**` with `page.route` (never call real platforms in tests).
6. Check it for real against the running app:
   `curl "localhost:3100/api/link-metadata?url=<encoded>"`.

## The smart music link (ADR 0123)

A second, separate path for music: the music sheet's panel (`features/app/music-lookup/panel.tsx`, loaded lazily by
`lookup-lazy.tsx`) sends ONE pasted release link to `POST /api/music-links`; the server finds the same release on the
other stores and the creator ticks what to add. It never touches `/api/link-metadata`.

- **Identify** (`features/music-links/identify.ts`, pure, shared by browser and server): store, type, id and the
  canonical address; short links (`spotify.link`, `apple.co`, …) are refused (`shortLink`), never followed.
- **Providers** (`features/music-links/server/`): one `StoreProvider` per store (`deezer.ts`, `apple.ts` (iTunes
  Search/Lookup), `spotify.ts`, `youtube.ts`, `tidal.ts`, plus `oembed.ts` for Spotify without its key), each parsing
  with zod; `provider.ts` decides which are on (`musicProviders(env)`), `resolve.ts` runs the lookup: the pasted
  release's own store, its ISRC/UPC, every other store at once by code, else by the exact title and artist
  ("Bitte prüfen"). Each store 6 s, all 15 s; a failing store is "not found there".
- **Switches** (server env only, never `NEXT_PUBLIC_`): `MUSIC_LOOKUP=off`; keys `SPOTIFY_CLIENT_ID`/`_SECRET`,
  `YOUTUBE_API_KEY`, `TIDAL_CLIENT_ID`/`_SECRET` (Deezer and Apple keyless); bases `*_API_BASE` etc. accept only the
  store's own https host or a loopback address off Vercel (`musicBase()` in `server/config.ts`).
- **Pictures:** a cover is kept only if `isProxiedImage()` accepts it (Deezer's `cdn-images.dzcdn.net` and
  `e-cdns-images.dzcdn.net` are on the list for it); the panel draws it through `/_next/image`.
- **Memory, not database:** `server/cache.ts` (24 h ids/codes, 6 h searches, 30 min "none"; failures never kept).
- **Demo:** `features/app/music-lookup/sample.ts`, two made-up links, no network.
- **Legal:** the Datenschutz section `#musik-links` names exactly the stores asked (`musicStoresAsked()` →
  `legalOptions().musicStores`); new store variables go into `turbo.json`'s build `env`.

### Add a music store

1. `PLATFORMS` (`packages/blocks/src/rules.ts`; it is in the dashboard's first load: measure the bytes) and
   `detectLink`; a glyph in `features/directions/shared/platforms.tsx` (an original one in `link-icons.tsx` when
   simple-icons has none).
2. `MUSIC_STORES` in `features/music-links/types.ts`; its address forms in `identify.ts` (+ `identify.test.ts`).
3. A provider module with zod schemas and fixtures in `server/__fixtures__`; its base in `MUSIC_BASES` and its key
   check in `config.ts`; wire it in `provider.ts` and `musicStoresAsked()`.
4. The stand-in `e2e/mocks/music.handler.mjs` (a prefix, the four releases), `resolve.test.ts`, `providers.test.ts`.
5. Its name in the Datenschutz (`MUSIC_SERVICE_NAMES` in `features/legal/texts.ts`), `.env.example`, `turbo.json`,
   CI's real-mode env, `SUPABASE_SETUP.md` (go-live step 8g), `SETUP_ACCOUNTS.md`, ADR 0123.
6. A store with no public search (Anghami) goes in `MANUAL_STORES` instead: listed, never asked.

## Shared with the AI builder

The oEmbed, App Store and GitHub logic lives in `apps/web/src/lib/link-metadata.ts`
(`lookupLinkMetadata(url)`); `/api/link-metadata` and the AI builder's `details` step both call it
(the builder enriches up to 10 media links, 3 s each; `AI_ENRICH_OFF=1` skips it in e2e). A change
here changes both. See the `linkyo-ai-builder` skill.

## Not here

- **Generic websites** (any URL, title, description, links) are read only by the **Node safe
  fetcher** `apps/web/src/features/ai/server/safe-fetch.ts`, never by this route: https on port 443,
  every resolved address public (IPv6 by allow-list), the connection pinned to the validated address,
  each redirect re-checked, robots.txt honoured (`LinkyoImport`), 1 MB streamed cap, 3 s connect and
  8 s total. It is a Node route, not an Edge Function. The AI builder and `/api/import-links` use it
  (ADR 0065). Never add a plain `fetch` of a user-supplied address anywhere.
- **No pictures are downloaded from websites.** Page pictures the owner uploads go to Supabase
  Storage (`media` bucket) and are served through `/_next/image` (`isStorageImage` in
  `remote-images.ts`, ADR 0067); platform thumbnails stay on the `PROXIED_IMAGE_HOSTS` list above.
