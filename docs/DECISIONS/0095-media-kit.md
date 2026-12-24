# 0095 — Media kit

**Status.** Accepted (2026-12-01). Built in seven packages, P1 to P7; each adds its own section below, as ADR
0094 does. Builds on [0015](0015-prepared-pages.md) (prepared pages and their handover),
[0089](0089-laufbahn-pdfs.md) (documents as static siblings of the project segment, reserved project words, the
pre-release query), [0091](0091-visibility-and-palette.md) (settings in the page document, kept when a page is
replaced), [0092](0092-notice-and-action.md) (notice and action), [0093](0093-desktop-canvas.md) and
[0094](0094-creator-page-conversion.md).

**Context.** A creator who works with brands answers their first questions today with screenshots, or with a PDF
that went stale months ago. A brand marketer, agency booker or PR person opens the link from a DM, often inside
an in-app browser, or from an e-mail on a laptop, and wants to: judge the fit in seconds (who, how big) and in
half a minute (which audience, what work); trust the figures (dates, sources, a way to check each number); see
whether it fits the budget; reach the right address with the right questions; keep a copy that still leads to a
live version.

**Decision, in short.** Every creator page can have a media kit at `/<username>/media-kit`, rendered by the
creator theme engine in the page's own look (all templates, the accent and the spot), phone first, printable as a
real A4 PDF in de, en and ar.

- It is **off until its owner switches it on**. A handover never switches it on, an import never does, the
  database strips a kit that is off, and the kit is never indexed, counted or sent to a third party.
- **Every number is the creator's own,** dated, linked to the profile where it can be checked, and labelled as
  theirs. Linkyo never computes, estimates or fills in a figure. The cover repeats only the page's own headline
  numbers, as written.
- **It references the page and copies nothing:** the photo, name, bio, e-mail, videos and projects are read from
  the page, so the kit stays current without a second editor.
- **Contact is mailto plus copy:** an enquiry e-mail pre-written in the page's language, and the address as text
  with a copy button. A form that e-mails the creator is a later version with its own ADR.
- **The PDF is the browser's own print,** so Arabic is shaped by the browser and the route stays static. A PDF made
  on the server was rejected: Linkyo's own PDF writer is WinAnsi-only and cannot set Arabic (ADR 0089), and a
  headless browser on the server would add a running cost per file, the kit's fonts in `DOCUMENT_ROUTES` and a third
  address segment for the file. Browser print costs nothing and keeps the route static.

**Wording to avoid.** All of this is original work. A competitor (ONFYRE) markets its kit with these lines, so
none of them may appear in Linkyo's interface, marketing or announcements: "always up to date", "always
current", "same link", "branded media kit", "Insights", "Show brands who you are".

## Not in v1

### Deferred: numbers measured by Linkyo (v2)

A line such as "measured by Linkyo" beside the creator's own numbers is **deferred to v2**; v1 has none. Why:

1. **Nothing honest to show today.** Real accounts are not live, and the demo has only labelled sample numbers, which
   must never reach a brand.
2. **They are not reach.** Linkyo counts visits to the creator's Linkyo page, not their audience on a platform; a
   brand would read any figure beside the follower counts as reach.
3. **It needs its own groundwork:** a new SQL function the publishable key may call, with privacy floors; a change
   to the privacy notice's statistics part (`statistik()` in `features/legal/texts.ts`, already marked "[vom Anwalt
   zu prüfen]"); and a lawyer's review.

**Laid in v1:** the kit's root carries `data-uncounted` (P4, P5 "Counting"), so brands reading the kit never count as
page views and a later figure is not inflated by them.

**The v2 shape, as decided now:**
- an opt-in, `mediaKit.measured: true`, off by default and never set by a handover or an import;
- `public_reach(handle)`, `SECURITY DEFINER`, granted to anon. It answers null unless the creator opted in and the
  page is public (the kit's own rule: on, not paused, not hidden). It covers the last 30 complete days in Berlin time
  and returns totals and shares only: views, the average of daily visitors, taps and the click rate;
- countries only once the window has at least 100 views, and a country only with at least 10 of them;
- the label "Measured by Linkyo, without cookies · {from}–{to}", never "verified" and never "reach".

It gets its own ADR when it is built.

### Out of scope (v1)

- Numbers measured by Linkyo (above).
- An enquiry form or inbox: contact is mailto plus copy (v2, its own ADR).
- A PDF rendered on the server (rejected above).
- Brand logos (no trademark artwork; collaborations are names).
- Follower counts fetched from the platforms' APIs or through OAuth: every number is typed by the creator.
- Counting kit views (`data-uncounted`).
- Several kits per creator, or a kit per brand.
- Kits behind a password or with an expiry date.
- Subdomains and custom domains.
- AI drafting of the kit (later, through a separate plan of its own, never with numbers).
- A native iOS editor.
- Example kits in the `/templates` gallery.
- A kit in a language other than the page's on `/u`.
- Cross-document view transitions from the page into the kit (v1.1: they touch every creator page and the goldens).
- Fixing the project pages' hard `index: true` (noted in P1, "Addresses, reserved words and caching").

## Data, rules and addresses (P1)

### Storage: `profile.mediaKit`

The kit lives in the page document, on the profile (`mediaKitSchema`, `packages/blocks/src/schema.ts`). It is
settings plus the creator's own figures; everything else is read from the page.

| | Option | Verdict |
|---|---|---|
| **A** | `profile.mediaKit` in `sites.page` | **Chosen.** It rides every path that already carries the profile: the parse and the paused page (which drops it), `withoutThirdParties`, export and import, the demo and real stores, the claim handover, prepared files, `site_versions` and `site_size`, and undo through `{type: "profile"}`. No column, no regenerated types, no Swift. |
| B | A top-level `page.kit` beside `profile` and `blocks` | Rejected: at least twelve places rebuild `{profile, blocks}` and would drop it without a sound. |
| C | A column on `sites` | Rejected: a large migration plus changes to `Site`, `toRow`/`fromRow`, the drafts and the export, for no gain over A. |
| D | A `media_kits` table with its own `public_kit()` function (the table `docs/ARCHITECTURE.md` once planned) | Rejected for v1: a second source of truth for a page's content, its own row-level security, moderation and cache paths, and nothing it can do that A cannot. |

**Tolerant by construction.** Nothing in the kit can fail the profile (a failed profile is a 404 for the whole
page, `public-page.ts`):

- a kit that is not an object is dropped;
- a top-level field that does not parse is dropped on its own (`.optional().catch(undefined)`);
- each list (`lenientList`) drops the entries that do not parse, then later duplicates (by id, topics whatever
  their case), and keeps its first entries up to the limit;
- an entry itself is strict, so the dashboard's validation can name the field (P6);
- the audience's countries and age bands (`shareList`) are dropped whole when their shares add up to more than
  100.5 %, and women and men are dropped together on the same rule; an empty share list is absent.

**Limits** (`MEDIA_KIT_LIMITS`, `packages/blocks/src/rules.ts`): 8 accounts, 12 collaborations, 6 services, 8
pieces of work, 5 topics of 24 characters, 4 languages, 5 countries; handle 40, group 32, note 32, brand 80, what
it was 80, service 60 and its detail 140, intro 280, "bookings via" 60, reply time 80, availability 40; addresses
http(s) only and at most 2,048 characters; whole numbers up to 10 billion, prices up to 1,000,000. A kit at every
limit is about 60 KB, a typical one under 6 KB.

**Fields.** `on`, `footerLink`, `headline` (absent: off, the footer link and the headline numbers shown),
`intro` (empty: the bio), `topics`, `languages` (ISO 639-1), `reachAsOf`, `reach` (platform from
`MEDIA_KIT_PLATFORMS`, handle, profile address, an optional `group` for accounts that are not the creator's own,
the metric, the value, a second number, a note), `audience` (source platform and date, countries, age bands,
women, men, engagement), `collabs` (brand, what it was, year, proof address), `work` (block ids, and a shorts
item's address), `offers` (title, detail, "from" in whole units, absent: on request), `currency` (absent: EUR),
`vat` (absent: plus VAT), `quotes` (a quotes block id), `email` (absent: the page's own), `representedBy`,
`reply`, `status`, `statusUntil`. An account without a value is "not filled in yet" and is shown only to its
owner.

**Stored values are minimal** (`storedKit`, `packages/blocks/src/media-kit.ts`): no empty texts or lists, no
entry that would not parse for an empty text it needs, and none of the defaults (`on: false`, `footerLink: true`,
`headline: true`, `currency: "EUR"`, `vat: "plus"`), as with `profile.visibility`.

**Related schema changes.**
- `CURRENCIES` (EUR, USD, GBP, CHF) is now the one list: the product block's `currency` reads it, unchanged.
- `pageSchema` (examples, imports, prepared files, tests) refuses a block id that starts with `profile.`, so no
  block can share the kit's moderation id `profile.mediaKit` (P2).
- `project.ts` exports `blockActive(block, now)`, the Zod-free twin of `isBlockActive` (one function under both names since
  [ADR 0137](0137-what-a-page-loads-first.md)).

**The rules as pure functions** (`@linkyo/blocks/media-kit`, no Zod at runtime): `isKitOn` (on and not paused),
`kitEmail` (the first well-formed address of: the kit's own, the active contact block's mailto action, its
e-mail links, the active mailto link blocks; percent-decoded, without its query, tested with the schema's own
pattern `KIT_EMAIL`), `kitContactAction` (the contact block's action when it is not an e-mail), `kitWork` (videos,
one shorts item with the focal point `[0.5, 0.35]` when it has none, projects leading where their card leads,
cards with a picture; gone, hidden, scheduled, picture-less, unnamed, nowhere-leading and repeated references
skipped), `kitQuotes`, `kitStatus`, `kitReadiness` (an address and an account with its number), `kitStale` (more
than 90 Berlin days since `reachAsOf`), `kitChecklist`, `reachGroups` (once any shown account has a group, the
creator's own accounts come first under the page's name, then each group as it first appears, names matched
whatever their case), `suggestReach` and `handleFromUrl` (the page's social profiles, never with a number),
`suggestCollabs` (brands blocks and projects with a client, never a confidential one, once per brand), `storedKit`.

### Privacy: off means gone

- **SQL first (P2).** `public_page(handle)` is granted to anon and returns all of `sites.page`
  (`20261128100000_reports.sql`). P2's migration strips `profile.mediaKit` there unless the kit is on, the page
  is not paused and no moderation decision hides it. **Go-live blocker:** the hosted project runs only the first
  migrations and real accounts are not live yet; this migration must reach production before they are.
- **TypeScript second.** `toPublicPage` (`features/creator/public-page.ts`) removes a kit whose `on` is not
  `true` before anything else reads the page; a paused page already keeps only its name and photo
  (`pausedPage`). The kit holds no picture, so `withoutThirdParties` changes nothing in it, and the work it names
  still loses foreign pictures in its blocks.
- **The handover never publishes.** `forClaim` (`features/previews/claim.ts`) drops `mediaKit.on` and keeps every
  other value: a prepared kit is public on the creator's own page only once they have checked it and switch it on.
- **An import never publishes, and never takes a kit down.** Applying an import (`settings-screen.tsx`) takes the
  file's kit content (the page's own kit when the file has none) with the page's current switch (`importedKit`,
  `features/app/import.ts`) and dispatches `{type: "replace", kit: "incoming"}`.
- **AI drafts and proposals never touch it.** The reducer's `replace` keeps the page's settings
  (`withSettings`, `features/app/site-context.tsx`, formerly `withVisibility`): always the current visibility, and
  the current kit unless the action says `kit: "incoming"`. It returns the very same document when nothing
  changes, which the import's Undo relies on (`latest() === imported`). The AI plan never mirrors the kit
  (`PAGE_PLAN_VERSION` stays plan-v6).

### Addresses, reserved words and caching

- **Real creators:** `linkyo.app/<username>/media-kit` (`MEDIA_KIT_SEGMENT`, undotted). The proxy rewrites it to
  `/u/<username>/media-kit` (`isSecondPart` in `lib/creator-path.ts` now takes the kit's segment too). No
  subdomain or custom domain. The route itself comes with P5; until then the address is a 404, and the demo build
  has the rewrite off.
- **Words people type** (`MEDIA_KIT_ALIASES`: kit, mediakit, press-kit, presskit, presse, pressemappe) answer with
  a permanent redirect to `/<username>/media-kit`, whatever their case (`/mila/kit`, `/Mila/MediaKit`). The check
  comes before the all-lowercase early return of `creatorRedirect`, which would otherwise let `/mila/kit` through
  to a 404. `/Mila/Media-Kit` lowercases as any address does.
- **Reserved project addresses:** `media-kit` and the six words join `RESERVED_PROJECT_SLUGS`, so the schema
  refuses projects there and the editor's `slugProblem` already explains it.
- **Prepared pages:** `/<locale>/p/<slug>/media-kit`, a static folder beside `[project]` and the documents (P4).
- **Helpers:** `kitUrl(username)` and `kitAddress(username)` in `lib/page-url.ts`; `previewKitAddress(locale,
  slug)` in `lib/site-url.ts` (see the deviations below).
- **Robots:** the kit is never indexed (P4, P5): little search value, it would compete with the main page for the
  creator's name, expose rates and audience figures to scrapers and keep stale self-reported numbers in snippets.
  Not in the sitemap and not disallowed in robots.txt, so crawlers can read the noindex. **Known bug, not fixed
  here:** project pages (`app/u/[username]/[project]/page.tsx`, `generateMetadata`) always say `index: true, follow:
  true`, even when the creator turned search engines off for the page, while the page itself reads `index` from its
  visibility setting (`app/u/[username]/page.tsx`). It is outside this feature (out of scope, above) and the kit does
  not copy it.
- **Caching:** `creatorPaths` (`features/creator/revalidate.ts`) always names `/u/<n>/media-kit` and its link
  preview after the page's own two, so every caller (account deletion, suspension, moderation, an address change,
  `api/account/revalidate`) drops the kit with the page. The dashboard's refresh after a saved switch is P6
  (`useKitRefresh`); content edits keep the one-minute window.

**Pre-release check (live database).** A real project already at one of the seven words is cut off as in ADR
0089: the proxy no longer sends `/<username>/<word>` to the project route, a former address in `was` stops
forwarding, and the owner's next save of that page fails the schema. Before this goes live, the lead runs this
read-only query against the live database (SQL editor or `psql`, never from the app) and lists every row here:

```sql
-- Projects whose address, or a former address that forwards to it, is the media kit's or a word for it.
select p.username, b ->> 'slug' as slug, b -> 'was' as former
from public.sites s
join public.profiles p on p.id = s.profile_id,
  jsonb_array_elements(case when jsonb_typeof(s.page -> 'blocks') = 'array' then s.page -> 'blocks' else '[]'::jsonb end) b
where b ->> 'type' = 'project'
  and (
    b ->> 'slug' in ('media-kit', 'kit', 'mediakit', 'press-kit', 'presskit', 'presse', 'pressemappe')
    or (jsonb_typeof(b -> 'was') = 'array'
      and b -> 'was' ?| array['media-kit', 'kit', 'mediakit', 'press-kit', 'presskit', 'presse', 'pressemappe'])
  )
order by p.username, slug;
```

For each row: tell the owner, change the project's address in its form, and note the account and the new address
here. **Not run yet** (2026-12-01): real accounts are not live.

### Elijah Buchan's kit

His prepared page (`features/previews/elijah.ts`) carries a kit built only from the facts in the file's header
comment (read on 29 Nov 2026), switched on for the preview (`/<l>/p/elijahbuchan/media-kit`, P4):

- **Reach, as of 29 Nov 2026:** TikTok @elijah_buchan 83,117 followers and 2.5M likes, Instagram @elijah_buchan
  68,000; under "BUCHAN", the brand's Instagram @buchan 678,000 and TikTok @buchan 102,700. His YouTube channel
  (@elijahbuchan) is listed without a number: its subscriber count was not recorded, and it is never derived by
  subtracting the other two from his Linktree's total. It shows only to him, and the prepared kit names it in its
  "still to add" panel.
- **Past collaborations:** America Today (a capsule collection in 13 stores, 2025), KBC (a sponsored post, 2026),
  Joost Klein and ACID (custom shoes, each with his short about it as proof; their years are not on record, so
  none is shown). `Copy` gains only `kit.capsule`: the page's role for America Today carries "· 2025", which the
  kit shows in its own year column; the other three reuse the page's roles.
- **Selected work:** three of his own shorts (the waterproof test, the print when wet, "I made your next rain
  jacket") and the rain card. Not the two collaboration shorts: they are their rows' proof already.
- **Left empty, his to fill:** intro (the bio shows), topics, languages, audience, services and rates, the e-mail
  (his link block "contact" gives info@buchan-official.com), "bookings via", reply time, availability,
  testimonials. `headline` stays absent: the cover repeats his page's own three numbers. The sketch's "Open to
  brand collaborations" and its list of services are not used: they do not come from his channels.
- **The handover** carries every value with `on` removed, so his kit is not public until he switches it on.
- **A data fix while there:** his second headline number ("2.5M TikTok likes") now names his TikTok as its source
  (it named his Instagram), and the third ("780K Brand followers") the brand's Instagram (it named his own
  TikTok). No markup changes: the hero never draws these links, and the kit draws the headline numbers without
  links (a total has no single place to check it).

### Deviations from the specification (P1)

- **`previewKitAddress` lives in `lib/site-url.ts`, not `lib/page-url.ts`.** It is an address on this site, built
  from `siteUrl()`, which reads server settings. `page-url.ts` ships in client bundles of the marketing pages and
  the sign-up, and importing `siteUrl` there would carry server environment reads into them. For the same reason
  `kitUrl` and `kitAddress` write the segment out instead of importing `@linkyo/blocks/rules`; a test keeps it
  equal to `MEDIA_KIT_SEGMENT`.
- **`importedKit` lives in `features/app/import.ts`, beside `parseImport`,** and `settings-screen.tsx` uses it:
  the helper is pure, so it is tested without loading the client screen (`blocks.test.ts`, where the import's
  other tests are).
- **The e-mail pattern is named** (`KIT_EMAIL`, `rules.ts`, Zod's own e-mail pattern), and the schema uses it
  (`z.email({ pattern: KIT_EMAIL })`), so `kitEmail` in the browser tests exactly what the schema does, whatever a
  later Zod changes in its default.
- **Small additions the dashboard and renderer will need:** `isMediaKitPlatform`, `hasAudience`, the types
  `MediaKitReach`, `MediaKitCollab`, `MediaKitOffer`, `MediaKitAudience`, `MediaKitWork`, `KitWorkItem`,
  `ReachGroup`, `ReachSuggestion`, `CollabSuggestion` and `KitMode`, and an optional `suffix` for `kitWork` (the
  query of the sample routes, as `projectTarget` has).
- **`kitWork` also skips** a reference without a title (a shorts item without a title or alt text, in a block
  without a title) and a card or short whose address is not http(s) or a path on this site: a tile names its link
  with its title and always leads out.
- **Pre-existing lint error fixed in passing:** the raw hex `top` of his hero photo (commit 06c2fdc) is data, a
  colour measured in the photo, and now carries an `eslint-disable-next-line linkyo/no-raw-design-values` with
  that reason, as `lib/link-metadata.ts` does for a host name.

**Verified (P1).** `pnpm --filter @linkyo/blocks test` and `typecheck`; the web tests of the touched areas
(creator, site reducer, import, settings, previews, lib, proxy) and the full web Vitest suite; the poster markup
golden unchanged; ESLint on every touched file; `pnpm check:tokens`.

## Privacy and moderation (P2)

### The database strips a kit that is not public

`public_page(handle)` is the one function the publishable key may call for a page, and that key ships in every
browser bundle: anyone can call it for any address, past the app. So the privacy line is in SQL, and
`toPublicPage` (P1) is the second line, never the only one.

`supabase/migrations/20261201100000_media_kit.sql` (one migration, no table, no column) replaces `public_page`
with the body of `20261128100000_reports.sql` and one change: `profile.mediaKit` stays in the answer only while
all three hold, and is removed otherwise, with every figure, rate, audience share and address in it.

1. **Its owner switched it on:** `on` is the JSON boolean `true`. Absent, `false` or the word `"true"` is off,
   as the app's schema reads it.
2. **The page is not paused:** `profile.visibility.paused` is not `true`.
3. **The team has not hidden it:** no `hide_block` decision for `profile.mediaKit` is in force.

A kit that is not an object (a string, a list) is removed as well: it cannot be read as a kit, and whatever it
holds stays private. A page without a kit is passed on untouched (the kit is looked up first, so the page is not
rewritten and `#-` never meets a `profile` that is not an object). The answer keeps its four keys; the block
filter, the legal notice and the offline check are unchanged. The creator's own row and its history
(`site_versions`) keep the kit: only visitors miss it.

### The team can hide a kit like a block

The kit is not a block, so it gets a pseudo-target: `profile.mediaKit`. No block can carry that id: `pageSchema`
refuses block ids that start with `profile.` (P1).

- **`admin_moderation_target`** lists the kit after the page's blocks whenever the stored page has a kit object,
  on or off: `{id: "profile.mediaKit", type: "mediaKit", label: "Media-Kit", visible: <on>, hidden}`. `visible`
  is the owner's switch (`false` when it was never set), as it is for a block.
- **`admin_moderate('hide_block', …, 'profile.mediaKit')`** finds the kit while the stored page has a kit object
  and labels the decision `Media-Kit`; without a kit it is `blockNotFound`, and a second time `alreadyDone`, as
  for a block. The function is copied whole from its newest definition (`20261128100000_reports.sql`) with only
  this branch added; the three bodies were diffed against the earlier ones before the commit.
- **What a hidden kit means:** visitors get no kit, the page and its blocks stay online. Hiding a block leaves
  the kit alone. A kit hidden while off stays hidden when its owner switches it on. Lifting the decision
  (`admin_lift_moderation`) brings it back. Taking the page offline or suspending the account takes the kit
  with it, as before (`public_page` answers null).
- **The cache:** the moderation route drops `/u/<name>/media-kit` and its link preview with the page
  (`creatorPaths`, P1), so a hidden kit is gone on the next visit.
- **Names, translated.** The database stores the label `Media-Kit` (the decision and the activity log). The
  console's decision sheet names the kit row with `admin.reports.dialog.mediaKit` in the console's language. The
  statement of reasons names it with `email.statement.mediaKit` in the creator's language: `decide.ts` passes
  `target: "mediaKit"` when a `hide_block` names `MEDIA_KIT_TARGET` (`features/moderation/types.ts`), so an
  English creator reads "we hid the content “Media kit” on your page …". A block that only carries the same name
  keeps its own. The queue's outcome line and the lift dialog show the stored label, as they do for every block:
  they read `admin_reports`, which carries a decision's label, not its target id.
- **Demo:** the sample page `studio-wellen` has a kit row (`features/moderation/sample.ts`), so the demo console
  shows and hides it as the database would. `team.ts` needs no change: its demo decision reads the row like a
  block's.
- **The creator's side:** `my_moderation()` already answers `blockId: "profile.mediaKit"`; the dashboard can say
  so from P6 on.

### Before real accounts go live

1. Apply `20261201100000_media_kit.sql` to the hosted project, after the local-only migrations before it. Then
   check, read-only: `select prosrc like '%{profile,mediaKit}%' from pg_proc where oid =
   'public.public_page(text)'::regprocedure;` answers `true`.
2. Run the reserved-address query in the P1 section above (one copy of it) and handle each row there.
3. Go through the lawyer list and make the manual print check, both in the P7 section below.

### Deviations from the specification (P2)

- **The demo's kit row** is in `features/moderation/sample.ts`, where the demo's targets live, not in `team.ts`.
- **Added:** the contract constants `MEDIA_KIT_TARGET` and `MEDIA_KIT_LABEL` (`features/moderation/types.ts`),
  which `types.test.ts` compares with the migration, as it does for the reports migration; a demo e2e case in
  `e2e/reports-app.spec.ts` (the sheet offers the kit last, in the console's words, and hides it); a note in the
  `linkyo-supabase` skill on replacing functions and on what `public_page` strips.
- **`public_page` passes a page without a kit untouched** before it tests the three conditions (the spec's
  `case` had two branches): no rewrite of every page, and no `#-` through a `profile` that is not an object
  (that raises an error on a list; `sites_guard` makes such a profile impossible today, and the guard costs
  nothing).
- **`visible` is `coalesce(on = true, false)`,** so a kit without a switch reads `false`, never null.
- **`pnpm db:types` itself was not run:** it calls `prettier --write`, which this run does not use. Instead the
  types were generated raw from the local database before and after this migration: identical; and the
  committed `database.types.ts` equals the generated types, formatting aside.

**Verified (P2).** `pnpm db:start`, `pnpm db:reset`, `pnpm db:test` (10 files, 987 tests, 48 of them in
`media_kit.test.sql`; `public_pages.test.sql` and `reports.test.sql` unchanged and green), `pnpm db:lint` (no
errors); the new test run against the three old function bodies fails (12 failed assertions, then
`blockNotFound`), so it tests the change. Vitest for moderation, admin, e-mail and messages; the poster markup
golden unchanged; `pnpm --filter @linkyo/web typecheck`; ESLint on every touched file; `pnpm check:tokens`;
`e2e/reports-app.spec.ts` on desktop and mobile (the demo cases, the new one included; the `@real` cases need a
real-accounts build and were skipped).

## Words, formatting, paper (P3)

The renderer's foundations, without markup: what the kit says in three languages, how it writes a figure, what
its enquiry and its paper look like, and which parts it shows in which mode. The page (P4) draws exactly this.

### Words: `mediaKit.*`, rendered on the server

- A new top-level namespace in `messages/{de,en,ar}.json`, with every public word of the kit: the bar, the
  section titles, metrics, units, the notes and captions, the audience, services and VAT, the contact panel, the
  PDF button and its fallback, the enquiry, the disclaimers, the footer link, the facts, the placeholders, the
  "still to add" panel and the not-found page.
- **It never travels to creator pages or the website.** It is not in `CREATOR_ISLANDS` or `SITE`;
  `client-messages.test.ts` holds both groups free of any `mediaKit` key, at any depth. Public kits render it on
  the server; the dashboard's aside reads it through `app: ["*"]` (and P6's `kitMessages` subset).
- **Natural, not literal.** German and Arabic were written for their readers, not translated line by line (the
  differences from the specification's table are listed below). Arabic uses Latin digits and never genders a verb
  for the creator's name (a name may be anyone's): "ملف {name} الإعلامي" instead of a prefix glued to a Latin name,
  "وما زال بانتظار مراجعة {name}" instead of a passive with "من قِبل".
- `parity.test.ts` now holds the kit's words to the v7 checks (they format without an ICU error in every language,
  Arabic has no Arabic-Indic digits) and to their placeholders: a translation that drops or renames `{date}`,
  `{name}`, `{price}` … fails.

### Formatting (`features/media-kit/format.ts`)

- `fmtLocale`: Arabic as `ar-u-nu-latn`, German and English as they are.
- `compactParts(value, locale, thousands)`: exact and grouped below 10,000 in every language ("8,311", "8.311":
  an exact small number reads as more credible than "8.3K"); from 10,000 Intl's compact notation in English and
  Arabic ("83.1K", "83.1 ألف", "2.5M"); in German thousands as "Tsd." with one decimal ("83,1 Tsd.", German's short
  compact notation does not shorten thousands), and Intl's millions once the value rounds to 1,000 Tsd., so
  999,950 is "1 Mio.", never "1.000 Tsd.". The space before a unit is the no-break space Intl writes.
  `figureRuns` joins the parts into the runs the page draws (the number never broken, the unit apart), `compact`
  into one string (the dashboard's hint, a card).
- `percent`, `price` (whole units, never cents: the kit's prices are guide prices), `kitDate` (an ISO day or a
  page's timestamp, in Berlin; `long` or `monthYear`), `countryName`, `languageName`, `languageList` and `ageBand`
  ("18–24").
- The editor's lists: `countries.ts` (every ISO 3166-1 alpha-2 code, 249) and `languages.ts` (every ISO 639-1
  code, 183), names never stored; a test checks that Intl names every code in all three languages.

### The enquiry (`features/media-kit/enquiry.ts`)

`enquiryHref({ email, subject, body })` is `mailto:<email>?subject=…&body=…`: every line break CRLF and
percent-encoded, under 2,000 characters (the body goes first when it would not fit). The address is placed as it
is, so it must pass the schema's own pattern (`isKitEmail`), which has no "?", "&", "%" or line break to carry a
header; anything else gives null. The words are `mediaKit.enquiry.*` in the page's language.

### Paper (`features/media-kit/paper.ts`, `print-exact`)

`paperStyle(config, locale, address?)` is one `@media print{…}` block:

- `@page{size:A4;margin:20mm 20mm}` from `tokens.print.margin` (top and end);
- a running footer in the bottom margin boxes: the kit's address at the start and "1 / 2" at the end, swapped in
  Arabic (margin boxes are physical), at `tokens.print.type.footer.size` pt in the paper's muted colour. The
  address is printed only when it is lowercase host and path parts (`/^[a-z0-9.-]+(\/[a-z0-9._-]+)*$/`), so it can
  never leave the CSS string; a development host with a port is left out. Margin boxes are a progressive
  enhancement (Chromium 131 and later); the cover's kicker prints the address everywhere;
- on a dark or vivid page (the resolved mode, the page's own choice included), paper in the page's own hue: the
  document's background and the twelve colours the kit reads (the spot pair only when the paper palette keeps
  one), from the theme in light mode, each `!important`, because `themeStyle()` writes the theme inline on the
  kit's root. A light page gets the sheet and the footer only. A test runs every template.

`@utility print-exact` (`globals.css`) keeps a fill on paper whatever the dialog's "Background graphics" says;
only the audience bars and the availability chip use it.

### What the kit shows (`features/media-kit/view.ts`)

`kitView(page, { mode, base, now, updatedAt })` decides, without words or markup:

- **Sections** in one order (reach, audience, collaborations, work, testimonials, services), each with its address
  (`/media-kit#services`) and title, numbered "01", "02" … over the sections shown, so there are no gaps; the
  contact panel follows, unnumbered. Empty parts are left out for brands and in a preview; the owner sees every
  part but the testimonials, with a placeholder (its title from `KIT_FILL`) where one is empty.
- **Reach:** `reachGroups` with count-based columns (`gridColumns`: never more than three from layout.prose, four
  from layout.work and on paper only when the count divides by four), and two groups of at most two accounts side
  by side from layout.work and on paper (Elijah's preview). An account without its number shows only to its
  owner.
- **The "still to add" panel** (preview only), in the kit's order: each account without its number ("Subscribers
  on YouTube"), then audience, collaborations, work and services where they are missing.
- **Services:** "from {price}" or "Rate on request" per service and one VAT and guide-price caption when any price
  is shown; when none is, no price line, no caption, and the section's meta says "Rates on request".
- **Audience:** countries by share, age bands by age, women, men and "other or not stated" (100 − women − men, in
  tenths, from 0.5 on, only when both are given), the engagement rate, and its source line.
- **Cover and contact:** the kicker's date (the reach's, else the page's last change), the intro (the kit's, else
  the bio), the facts, the availability while it is current, the headline numbers as written; the address brands
  write to (without one, no enquiry and no e-mail row, the panel stays; the owner sees a placeholder line), the
  contact block's own way in when it is not an e-mail, "bookings via" and the reply time.
- **The disclaimer:** the creator's in public and owner mode; Linkyo's in a preview, dated by the reach.
- `sectionHead(headings)` mirrors the wide canvas's section heads per heading style (the number in the accent, set
  small in the body face, after "//", or muted; a hairline above, or `rule`'s trailing rule) without sharing
  `PosterSection`, so the pages' markup never moves for the kit.

`sample.ts` (`sampleKitPage(locale)`): a fictional creator (Mila Aurel in German and English, Nour Haddad in
Arabic, the directions' sample creators) at every limit: 8 accounts in two groups, the full audience, 12
collaborations, 8 pieces of work of every kind, 6 services with and without prices, testimonials, figures that
cover each way a number is written (8,311; 128.4K; 999,950; 12.4M). Every brand, person, address and figure in
it is invented. It parses with `pageSchema` with nothing dropped, in all three languages.

The console guard reads `features/media-kit` as part of the page renderer (rule 5: no app role the dashboard
recolours) and adds rule 6: the kit's renderer takes only `cn` and `Icon` from `@linkyo/ui`, no Linkyo component.

### Deviations from the specification (P3)

- **English dates put the day first** ("29 November 2026", `en-GB`), as the specification's own example and the
  application documents do; numbers keep `en`. German and Arabic as specified.
- **`percent` writes the unit "percent"** (`style: "unit"`) instead of `style: "percent"` of `share / 100`: the
  same text in all three languages, without the division's binary error (4.85 read as "4.8%").
- **The footer's face is the theme's resolved body stack, written out,** not `var(--creator-font-body)`: the
  margin boxes belong to the page context, which inherits from the document's root, where that variable is not
  set (it is set on the kit's root), so the variable would always fall back. The line carries an ESLint disable
  with that reason (the token guard reads any "font-family:" in a string as a raw face).
- **One key added:** `mediaKit.disclaimerPreparedUndated`, for a prepared kit without a reach date (the prepared
  disclaimer names a date, and inventing one, or falling back to the creator's own disclaimer, would be untrue).
- **The "still to add" panel names the reach** (`sections.reach`) when a prepared kit has no account at all; the
  specification lists only accounts without their number.
- **`enquiryHref` returns null** for an address that is not well formed, rather than a string: a page then draws
  no enquiry, as it does without an address.
- **Side-by-side reach groups keep their gap on paper** (`print:gap-x-6` beside the specified classes).
- **Wording, against the specification's table** (all three files keep the same keys):
  - English: the enquiry's first sentence starts with a capital ("We saw your media kit"); VAT none reads "(small
    business exemption)".
  - German: "Standort" for the location ("Sitz" is a company's seat); "Buchung über {agency}"; "Richtpreise"
    (prices, not "Richtwerte"); the small-business note in its usual legal form, "Gemäß § 19 UStG wird keine
    Umsatzsteuer berechnet." (on the lawyer list with the other VAT lines); "Laut {platform}-Statistik, Stand
    {date}."; numbers "verlinken auf ihr Profil"/"ihre Quelle"; "Alle Angaben stammen von {name}."; "Noch zu
    ergänzen, sobald du die Seite übernimmst"; "PDF wird vorbereitet…" without a space, as elsewhere in the app.
  - Arabic: "ملف {name} الإعلامي" in the description and the image's text; "يرتبط كل رقم بمصدره/بحسابه" instead of
    the literal "يقود إلى حيث"; the prepared disclaimer without a passive calque or a gendered verb; "الفئات
    العمرية" for the age bands; "الموقع" for the location; "المحتوى المطلوب" for deliverables in the enquiry; the
    small-business note "(إعفاء المشاريع الصغيرة)"; "بانتظار {name} لإضافتها" and "ما تبقّى لتضيفه بعد استلام صفحتك"
    without a gendered verb.
- **Added:** `figureRuns`, `compact`, `languageList`, `ageBand`, `isCountryCode`, `isLanguageCode`, `audienceView`,
  `offerView`, `sectionHead`, `KIT_SECTIONS`, `KIT_FILL` and `REACH_SIDE_BY_SIDE` (the page and the dashboard read
  them); the console guard's rule 6; the placeholder check in `parity.test.ts`.
- **For P6 and P7:** the dashboard's German metric words should match the page's ("Abonnenten", "monatliche
  Hörer"), and the kit's disclaimer says each number links to where it can be checked: the editor should ask for
  an account's profile address, which the schema leaves optional.

**Verified (P3).** `pnpm --filter @linkyo/web exec vitest run src/features/media-kit
src/features/app/console-guard.test.ts src/i18n src/messages` (every format expectation of the specification,
999,950 in German and the Arabic marks included; `paperStyle` over every template); `stylelint "src/**/*.css"`;
the poster markup golden unchanged; `pnpm --filter @linkyo/web typecheck`; ESLint on every touched file;
`pnpm check:tokens`.

## Renderer and print (P4)

The kit's page and its first route: `/<locale>/p/<slug>/media-kit` for prepared and example pages, Elijah Buchan's
in de, en and ar. It draws exactly what `kitView` (P3) decides, in the creator's own look.

### The page (`features/media-kit/page.tsx`, `MediaKitPage`)

- **One component for every place.** The route renders it with `mode` (`public` for an example, `preview` for a page
  prepared for a person), the dashboard's aside (P6) with `mode="owner"` and `inDashboard` (the main landmark a plain
  box, no section ids, ids `mkp-*`, no style emitted, no Share, the way back plain text). It is isomorphic: hooks of
  `next-intl` and server HTML only, so the dashboard can load it lazily.
- **In reading order:** the bar (`bar.tsx`: the owner's photo and name back to the page, "Media kit" after a hairline
  from layout.prose, the enquiry as an icon on phones and with its label from layout.prose, Share); Linkyo's label
  under it on a prepared page; the cover (`cover.tsx`: avatar beside the kicker, the page's own `Name` unchanged, the
  role, the introduction, one line of facts, the availability chip, the headline numbers (`headline.tsx`), and from
  layout.prose "Write an enquiry" and "Save as PDF"; from layout.work the words in seven columns and a 4:5 portrait
  in the last four); the numbered sections (`section.tsx`, heads in the template's own heading style); the "still
  to add" panel of a prepared kit (`invite.tsx`); the contact panel (`contact.tsx`); the disclaimer; the page's footer.
- **Sections:** reach (`reach.tsx`, subgrid cells that keep handles, figures, metrics and notes on the same lines,
  each a link named by what it shows, never by an `aria-label`; two small groups side by side from layout.work),
  audience (`audience.tsx`, the percentage first and a decorative bar on a hairline), past collaborations
  (`collabs.tsx`, a client list set in the display face, a row with proof a link), selected work (`work.tsx`, 4:5
  tiles that link out, nothing embedded), testimonials (`quotes.tsx`, the page's own `QuotesSection`), services
  (`offer.tsx`, "from {price}" with the price isolated left to right inside the sentence, one VAT and guide-price
  caption only when a price is shown). The owner sees a dashed placeholder where a part is empty
  (`placeholder.tsx`), and a dashed "Number to come" cell for an account without its number.
- **Contact without a program:** the e-mail as text with the page's copy button; "Write an enquiry" opens the
  pre-written mail (`enquiryHref`); without an address no enquiry anywhere and no e-mail row, the panel keeps its
  title, the contact block's own way in and the PDF.
- **No motion** but hover and press (`pressable`, guarded colour changes, `deskZoom` on work tiles from layout.work).
  No shadow, no underline (a test reads every class). Arabic mirrors through logical classes and `Icon`; handles,
  e-mails, prices and percentages are isolated left to right, age ranges in the page's direction.

### "Save as PDF" (`print-button.tsx`, `print-island.tsx`)

The island loads the kit's lazy pictures (at most 3 s), waits for the faces, and calls `print()`. Its label never
changes (WCAG 2.5.3); "Preparing the PDF…" is said in a polite live region. When no `beforeprint` followed within a
second (an in-app browser ignores `print()`), a status line says so and offers "Copy link" (the line then says "Link
copied"). Ctrl/Cmd+P loads the pictures too, as far as it can. Hidden without script, on paper and in Linkyo's iPhone
app (`data-app-hide`). Its words come from the page as props, so no `mediaKit` message enters a client group.

### Paper

- **`print:` classes only, never the container queries for paper.** Tailwind writes `print:` utilities after the
  `@prose:` and `@work:` blocks, so a single `print:` class wins over a container class of the same property; the
  print screenshots confirm it (the name at `display-sm`, the avatar at `avatar-lg`, the cover's actions hidden). No
  important modifier was needed.
- **Print sizes.** On paper one rem is the letters' smallest body size (`tokens.print.type.letterBodyMin`, 10 pt;
  `paperStyle` writes `html{font-size:10pt}` in its print block). On screen 1 rem is 16 px, 12 pt on paper, larger
  than any of Linkyo's documents. Every size and space of the kit is in rem, so all of it steps down together.
- **Elijah's kit prints on one A4 page** in de, en and ar (it was two before the print sizes). The sample kit at every
  limit (8 accounts in two groups, the audience, 12 collaborations, 8 pieces of work, 3 testimonials, 6 services)
  prints on **three pages under all 17 templates in de, en and ar** (51 PDFs, Chromium, measured by injecting the
  sample's server markup into the built kit route). On paper: collaborations three across, work tiles square with
  caption-size titles, testimonials three across in small type (styled from a wrapper, `QuotesSection` untouched),
  section titles in the display face (display, headline) at `h3`, the contact panel in a hairline frame with its
  title at `h3` and without its buttons, service details at caption size. Audience rows never split; its groups may
  continue on the next page, so the audience never leaves half a page empty.
- The kicker prints the kit's address on paper (every browser); the running footer prints it with "1 / 2" where the
  browser draws margin boxes (Chromium). A development address with a port is left out of the margin box only.

### The route (`app/[locale]/p/[slug]/media-kit/`)

- `generateStaticParams`: every language of every prepared or example page whose kit is on, never a concept.
  Prerendered, refreshed every five minutes; it never reads the request. Mode `preview` for a page prepared for a
  person (`invite` and not `sample`), `public` for an example.
- Metadata: "{name} · Media kit" (absolute), the description, Open Graph (`profile`, the page's locale), and never
  indexed (`index: false, follow: false, nocache`). The card and its image follow with P5.
- Viewport: the theme's background and colour scheme; `html,body` take the page's background, so the bar opens solid.
- Not found (`not-found.tsx`): Linkyo's calm page with the way to the page (`KitNotFound`, loaded lazily).
- **Budget (ADR 0008).** Measured first, at `46965fa` before any P4 change: page code of `/[locale]/p/[slug]`
  34,868 B of 35,000 (132 B headroom), `/u/[username]` 33,552 B, `/u/[username]/[project]` 24,370 B,
  `/[locale]/p/[slug]/[project]` 27,452 B, first load of `/[locale]/app` 328,756 B. After P4: the kit's route
  30,683 B of 35,000 (in `CREATOR_ROUTES`, recorded in ADR 0008); the four creator routes unchanged (34,867 B for
  `/[locale]/p/[slug]`, 1 B less from chunk naming); `/[locale]/app` 328,754 B.

### Deviations from the specification (P4)

- **The not-found page reads nothing from the request.** Next renders a segment's not-found element with every page
  of the segment, so `getLocale()` there turned the whole kit route dynamic (`ƒ`, no prerender; observed in the
  build), as `app/[locale]/not-found.tsx` warns. `not-found.tsx` passes the two lines in each language (`words`), and
  `KitNotFound` picks the address's own (`fallback` the default language). P5's `/u` not-found must do the same.
- **`KitNotFound` loads through its own `kit-not-found-lazy.tsx`,** not `not-found-lazy.tsx`: that module is read by
  the not-found files of `/u/<name>`, its projects and the example projects, and one more loader there would add
  bytes to each of those routes.
- **Headline numbers on phones are fitted, not `text-h2`.** German and Arabic values ("161,9 Tsd. · 2,5 Mio. ·
  780 Tsd.", "161.9 ألف") ran past the screen at `h2`. Below layout.prose each column is as wide as its value
  (`grid-flow-col` with auto columns, not `auto-cols-fr`) and the values are set as large as the line allows (per
  character like the name, `nameEms`), between `body` and `h2`; `h2` from layout.prose, `h1` on the canvas. Values
  align at the top (`justify-end` in the reversed column), the last column has no end padding.
- **Reach figures keep the space Intl writes before a unit** ("83,1 Tsd.") and set no gap of their own: `gap-x-1`
  beside that space doubled it, and English ("83.1K") has none.
- **Handles wrap at their own seams:** a break point after "_" and ".", then `wrap-anywhere` (the specification:
  `break-all`, which broke "@elijah_buc|han" on a 320 px phone).
- **An account still without its number has no arrow** (owner's view): there is nothing to check yet, and the arrow
  took the room the handle needed in the dashed cell.
- **Engagement:** one h3 ("Engagement rate") over the figure; the label is not repeated under it.
- **The "still to add" panel's title is a paragraph,** not a heading: the outline stays one h1, an h2 per section and
  the contact title (§11).
- **The cover's `print:flex print:items-center print:gap-6`** is read as the avatar and kicker row on paper (avatar
  `avatar-lg` beside the kicker with the address), the words below it.
- **Paper layout beyond the specification's classes** (to keep a full kit on three pages, above): the print rem,
  collaborations three across (`print:grid-cols-3`, the specification: two), square work tiles, the testimonials'
  wrapper, smaller print titles, and audience groups that may break across pages (rows may not; the specification:
  whole groups).
- **The contact column of the actions** is left off paper when nothing in it prints (no contact block's own way in),
  so the frame has no empty row. The contact title hyphenates in the page's language and its column fills the panel:
  "Zusammenarbeit" alone was wider than a 320 px phone.
- **Work for a project page on this site** shows no place line (the specification names a platform; a page of this
  site has none, and its title names the link).
- **The bar's avatar** falls back to the creator's initials (`Monogram`) without a photo; in the dashboard the way
  back is plain text without an `aria-label` (a name on a `span` is not allowed).
- **Added:** `island.tsx` (`islandIn`, a part isolated inside a translated sentence), `kitPrimaryButton` and
  `kitSecondaryButton`, and `data-kit-*` hooks for the tests (`data-kit-bar`, `-enquiry`, `-reach`, `-figure`,
  `-invite`, `-placeholder`, `-copy-link`, `-back`).
- **Not in P4:** the kit's card image and `kitCardImage` (P5), the `/u` route (P5), the dashboard's aside (P6).

**Verified (P4).** `pnpm --filter @linkyo/web exec vitest run src/features/media-kit src/features/creator` (with
`render.test.ts`: Elijah in three languages and three modes, and the sample kit; `kit-golden.test.ts`: 34 sample
fingerprints and 9 of Elijah, written once and stable); the poster markup golden unchanged; console guard;
`pnpm --filter @linkyo/web build` and `node apps/web/scripts/check-route-budgets.mjs` (all budgets met, above);
`e2e/media-kit-app.spec.ts` on desktop and mobile; typecheck, ESLint on every touched file, `pnpm check:tokens`.
Reviewed by eye: screenshots at 390 × 844 and 1440 × 900 and print emulation in de, en and ar, 320 px in de and
ar, 768 px in en, the owner's view at 390 px, and the PDFs.

## Review of P1 to P4

A second engineer read P1 to P4 against the specification: the schema with hostile input (null, lists, strings,
out-of-range figures, unsafe addresses: every one leaves the profile parsing), the SQL strip and its three gates,
the handover, the import and its Undo, the redirects, the words in three languages, the outline and link names in
Chromium's accessibility tree, keyboard order and focus at 390 px in en and ar, 320, 768 and 1024 px, print in en
and ar, and the route budgets. Two faults were found and fixed; nothing else was changed.

- **The Undo of an applied AI draft or proposal lost track of it on a page with a kit (P1).** `replace` keeps the
  page's own settings (`withSettings`), so for a page with a media kit the reducer stored a copy of the draft, and
  the toast's `latest() === applied` never held: Undo replaced the page with the one before as a new step instead of
  stepping back (⌘Z then brought the draft back, and redo was gone). Before the kit this happened only on a page with
  visibility settings. The AI and proposal screens now prepare the draft with the page's settings (`withSettings`,
  exported), and the reducer takes that very object. `site-reducer.test.ts` covers it.
- **The PDF hint stayed where its button was hidden (P4).** "Save as PDF" is hidden in Linkyo's iPhone app
  (`data-app-hide`: its web view cannot print), but the line under it ("Opens your browser's print dialog …") was
  not. The hint now carries `data-app-hide` like its button; `render.test.ts` checks the two hide together, and
  `kit-golden.json` was written again for this one change (every kit has the line).

## Real addresses, cards, counting (P5)

The kit of a real creator, the way into it from the page, its link preview card, and what is (not) counted.

### `/<username>/media-kit` (`app/u/[username]/media-kit/`)

- **The route.** The proxy already rewrites `/<username>/media-kit` to `/u/<username>/media-kit` (P1). Rendered on the
  first visit, then served from the cache and refreshed at most once a minute, as the page itself
  (`revalidate = 60`, no static params). It shows the kit while `public_page()` answers the page, the page is not
  paused and the kit is on (`isKitOn`); a kit the team hid never arrives (P2). Brands see it as it is (`public`: no
  placeholder, the creator's own disclaimer), dated by the reach, else by the page's last change (`updatedAt`).
- **Language.** The `/u` layout sets the request's language to the page's (`setRequestLocale(profile.locale)`), and
  the kit's route does too: its text and its words are the page's language, whatever the reader's browser prefers
  (the review's note for P5).
- **Addresses.** The way back leads to `/<username>`; the kicker and the paper's running footer print `kitAddress`
  ("linkyo.app/mila/media-kit"); the report form names the kit's own address (`kitUrl`, DSA Art. 16); the imprint
  lives on the page (`/<username>#imprint`, as on project pages); paper takes the page's own hue (`paperStyle` of the
  page's theme).
- **Metadata.** "{name} · Media kit" and the kit's description; `metadataBase`, the canonical `kitUrl(username)`,
  Open Graph (`profile`, the page's locale) with the kit's own card, `summary_large_image`, the favicon, no format
  detection. **Never indexed** (`noindex, nofollow`), not in the sitemap, not disallowed in robots.txt. The project
  pages' hard `index: true` is not copied (the known bug noted in P1, "Addresses, reserved words and caching" under
  Robots, stays as it is).
- **Viewport.** Device width, `viewport-fit=cover`, the theme's background and colour scheme; `html` and `body` take
  the page's background, so the kit opens with a solid bar.
- **Not found** (`not-found.tsx`): a kit switched off, never made, hidden, on a paused page, or a name nobody has.
  Linkyo's calm page with the way to `/<username>`, status 404. As on `/p` it reads nothing from the request: its two
  lines come in each language, and `KitNotFound` picks the one the layout's provider speaks (the page's).
- **Caching.** `creatorPaths` (P1) already names `/u/<n>/media-kit` and its card, so deleting or suspending an
  account, a moderation decision and a change of address drop the kit with the page at once (the stub e2e checks the
  deletion). The refresh after its owner switches it off is P6's `useKitRefresh`.

### The card (`features/share/og-card.tsx` `ogMediaKitCard`, `features/media-kit/card.ts`)

- **A document's card, in the page's own look:** the page's colours and display face; the kicker "Media kit · As of
  November 2026" (dated as the kit's own kicker: the reach's date, else the page's last change); the name on one
  line; the role line; then a hairline and up to three figures in one row, in the order the kit shows them (the
  creator's own accounts first, then each group: `reachGroups`), each written exactly as the kit writes it ("83.1K",
  "83,1 Tsd.", "83.1 ألف": the number in the display face, the unit at half size in the body face), with its
  platform and what it counts. An account that is not the creator's own carries its group ("Instagram · BUCHAN"), so
  a brand's followers are never read as the creator's. No total is ever added up, and an account without its number
  is left out (never a zero). Then `CardFoot` with the kit's address and Linkyo's mark. No photo: the page's own card
  has it, and this one reads as the document it leads to.
- **Arabic** is set word by word (`RtlText`, `ArabicWord`): the figure's number to the right of its unit, the row
  of figures from the right.
- **Examples** carry their badge ("Beispiel · Musik") at the far end of the kicker's line, so the figures keep their
  room. Concepts never get a kit, so never a kit card.
- **Where:** `app/u/[username]/media-kit/opengraph-image.tsx` (refreshed every minute, the same guards as the page:
  found, not paused, kit on) and `app/[locale]/p/[slug]/media-kit/opengraph-image.tsx` (prerendered for the same
  kits as the page, `dynamicParams = false`; the address is the one the kit will have on the creator domain, as the
  page's own card shows its future address). Both pages name their card with `kitCardImage(url, alt)`
  (`features/share/og-meta.ts`), the alt from `mediaKit.meta.imageAlt` ("Elijah Buchan's media kit").
- **Weight:** Elijah's three cards are 54 to 60 KB; `card.test.ts` draws them, and the sample kit at its limits
  under all 17 templates in German and Arabic with a badge, each under 300 KB (the build's card check covers the
  prerendered ones too).

### The way in (`features/media-kit/entry.ts`)

- `kitFooterLink({ page, base, locale })` (server only) answers `{ href: "<base>/media-kit", label }` while the kit is
  public and its owner keeps the link (`footerLink`, absent: kept); its words are `mediaKit.footerLink` ("Media kit
  for brands"), read on the server.
- `CreatorFooterLinks.kit` (`features/directions/shared/footer-links.ts`); `creatorFooterLinks()` and
  `previewFooterLinks()` (`features/previews/credit.ts`) pass it through. `CreatorFooter`
  (`features/directions/shared/creator-footer.tsx`) draws it first, above "Made
  with Linkyo": the page's accent text, semibold, the `FileUser` icon (hidden from screen readers, the words name the
  link), a 44 px target, `hover:text-creator-fg`, no underline; in Laufbahn's ink band the band's own link tone.
- Passed by the page and its project pages, on `/u` and `/p` (never on a concept, which has no kit). The kit itself
  leads back through its bar, not through its footer. The dashboard's previews pass no footer links, so they show
  none.
- **No script on the main pages:** the link is server HTML; the routes' page code did not grow (below).
- **The goldens stay put.** The link shares the credit's place in React's tree (one slot, a fragment only when there
  is a kit), so a footer without a kit renders exactly as before, down to the ids React gives the logo's mask: the
  poster markup golden and `kit-golden.json` are unchanged.

### Counting

The beacon (`features/analytics/beacon-script.ts`) stops at `[data-page-paused],[data-uncounted]`: the kit's root carries
`data-uncounted` (P4), so a kit counts no view and no tap, though the `/u` layout writes the counter into every page
it serves. A brand that goes from the kit to the page is one visit: that view is a step inside the page (`s: "page"`,
the referrer's first path segment is the page's). The script stays under 1 KB gzip (`beacon.test.ts`). This is also
the groundwork for v2's measured numbers ("Not in v1" above): brands reading the kit never inflate a later figure.

### Budgets (ADR 0008)

`/u/[username]/media-kit` joins `CREATOR_ROUTES` (35 KB of page code). Measured with the same script, demo build,
before this package (at `5de0a33`) and after it:

| page code (gzip) | before (`5de0a33`) | after | budget |
|---|---|---|---|
| `/u/[username]` | 33,552 B | 32,346 B | 35 KB |
| `/u/[username]/[project]` | 24,370 B | 24,370 B | 35 KB |
| `/u/[username]/media-kit` (new) | – | 29,248 B | 35 KB |
| `/[locale]/p/[slug]` | 34,867 B | 34,115 B | 35 KB |
| `/[locale]/p/[slug]/[project]` | 27,452 B | 27,452 B | 35 KB |
| `/[locale]/p/[slug]/media-kit` | 30,683 B | 30,684 B | 35 KB |
| first load `/[locale]/app` | 328,763 B | 328,771 B | 350 KB |

- **The main pages did not grow;** they lost gzip bytes without losing code: their raw script is byte for byte
  the same size (49,607 B of the two chunks that changed on `/p`, 46,998 B on `/u`), but with the footer out of
  Laufbahn's client parts the bundler groups those modules into one larger chunk, which compresses better. The
  kit's link adds no client code to either.
- **The kit's cards:** Elijah's 57,608 B (en), 58,639 B (de), 54,803 B (ar); the largest card of the build is
  still 233.1 KB, all 181 prerendered cards under 300 KB.
- `/[locale]/p/[slug]/media-kit` moved by 1 B and `/app` by 8 B: chunk names (content hashes), no code.

### Deviations from the specification (P5)

- **The `/u` kit's not-found page does not call `getLocale()`** (the specification: `getLocale()` and `{title,
  back}`). It follows P4's `/p` page: no request read, every language's two lines passed, and `KitNotFound` now
  takes the language of the layout's `NextIntlClientProvider` when the address names none (the `/u` layout speaks
  the page's language). A `getLocale()` there risked the route's caching, as P4 observed on `/p`.
- **The card, beyond the specification's list:** the kicker is dated (a figure on a card cached in a chat should say
  when it was true); a figure from a grouped account names its group; no photo (the list names none); an example's
  badge stands on the kicker's line; the unit is drawn at half size, as on the kit. The card's words are read by
  `kitCard` (`features/media-kit/card.ts`, server only) and its figures by the pure `kitCardFigures`.
- **The `/u` kit's e2e cases are in `e2e/stub-app.spec.ts`,** not `e2e/public-page-app.spec.ts`. The specification
  asks for them "with the stub", which answers `public_page()` verbatim and so tests the app's own strip; the stub's
  real-mode specs live in `stub-app.spec.ts`, while `public-page-app.spec.ts`'s `@real` cases need the local
  database (whose strip pgTAP covers). The cases: off is a 404 (page and card) with no way in and none of its
  figures, rates or address in the page's HTML; on, the footer leads to it, in the page's language and direction,
  `noindex, nofollow`, the canonical `kitUrl`, its card (JPEG under 300 KB) with its alt, no `POST /api/collect`
  for a view or a tap while the page itself counts one view, axe clean; a paused page has no kit; `footerLink:
  false` keeps the kit without the link; a deleted account's kit and card are gone on the next visit.
- **`CreatorFooter` moved to its own module** (`features/directions/shared/creator-footer.tsx`; the specification
  names `shared/creator-kit.tsx`). Laufbahn's client parts read `creator-kit.tsx` for its pictures and glyphs, and a
  module rides along whole: the footer, its privacy link and now the kit's link and icon were in Laufbahn's lazily
  loaded script, and the extra bytes made the bundler split one of those lazy chunks in two, which lengthened the
  loader list inside the page code of `/[locale]/p/[slug]` and `/u/[username]` (+10 B gzip each, measured). The
  footer is drawn on the server only, so it now lives apart; its markup is unchanged (both goldens hold).
- **A kit card imports no client component.** A picture file's client references join its route's script
  (`opengraph-image--metadata` in the route's client manifest): the first build of the `/p` card brought the dock
  and the privacy notice through `previewChrome`'s module (+4.7 KB, over the kit route's budget), and the platform
  names through the icon components' client context. The `/p` card now writes its example badge as the page's own
  card does, and the card takes its platform names from the icon data (`KIT_PLATFORM_NAMES`, held equal to
  `platformName` by `card.test.ts`).
- **Added:** the kit's card on the `/p` kit's metadata (P4 had none yet); `data-kit-link` on the footer link for the
  tests; a beacon test for the step from the kit to the page; the kit in `creator-privacy` (Elijah's kit in three
  languages, and the `/u` kit in its stub case), `focus-not-obscured` (Tab through the kit at 390 px in en and ar,
  nothing under its bar), `icons-rtl` (the Arabic kit's arrows mirrored once), `portfolio-perf` (Elijah's kit in de
  and ar, and the `/u` kit in the stub: within budget, no missing word, nothing counted) and `elijah-content` (the
  footer leads to his kit, which names the page's partners with their proof).

**Seen, not changed:** on a card, `RtlText` can draw an Arabic word wider than it measured it (the fictional
sample's role line "منسّقة موسيقى" lost its word space on the kit card; probably the `TUCK` estimate for a final alef
maksura after qaf, not measured). It is the cards' shared Arabic layout (any card with such a word), not the
kit's; Elijah's cards are not affected. Left for the share-images owner to measure with the skill's probe scripts.

**Verified (P5).** Vitest for analytics, share, directions (both markup goldens unchanged: the poster golden and
`kit-golden.json`), previews, media-kit, creator, app-mode, i18n, messages and the console guard (84 files, 1,074
tests, `kit-not-found.test.ts` among them: the `/u` 404 speaks the page's language); `pnpm --filter @linkyo/web
typecheck`; ESLint on every touched file; `pnpm check:tokens`. The demo build and
`node apps/web/scripts/check-route-budgets.mjs` (every budget met, the table above), and the same on a build with real
accounts (the stand-in's configuration, as CI's second budget run: every budget met). Playwright on desktop and
mobile against the demo build: `media-kit`, `public-page`, `creator-privacy`, `focus-not-obscured`, `icons-rtl`,
`portfolio-perf`, `elijah-content` and `creator-trust` (161 passed; the failures are listed in the package's report:
`elijah-content`'s Shop and shorts counts, which predate this package, and `creator-trust`'s privacy-link click on
desktop, which followed a page prerendered for port 3100 while the run served 3300, and passed on a second run). On
the real-accounts build with the stand-in: the `/u` kit cases of `stub-app`, `creator-privacy` and `portfolio-perf`
(all passed; the stub's suspension case and an axe finding on a hero link of the "api" case fail without any part of
this package). The cards and the Arabic `/u` kit reviewed by eye.

## Design pass (after P5)

The public kit read as an editorial designer reads a document: Elijah Buchan's kit in de, en and ar at 320, 390, 768
and 1440 px, its first screen at 390 × 844, print emulation and A4 PDFs, his main page beside it, and the sample kit
at every limit under a light, a dark (`tiefdruck`, `signal`) and the vivid (`pulse`) template. The kit was already
sound; these were the places where it fell short of a calm, precise document, and what changed.

- **Section numbers like the page's own.** The page's wide canvas numbers its sections in the title's own face and
  size, lighter and muted ("01  SHOP"); the kit set the number small and semibold in the body face, so beside an
  uppercase or display title it read as a footnote's mark. The `muted` number (sans, sans-upper, display, signpost,
  rule) now inherits the title's face and size at `font-medium`, at every width. The accent, headline and mono numbers
  are unchanged; both kinds of page now head their sections alike.
- **Every rule opens what follows it.** Reach cells, collaboration rows and service cells drew a hairline under each
  item, so a section ended on a line and the next section's head drew another a gap later (two rules 48 px apart on a
  phone). Each item now has its hairline above it, as the page's own collaborations and facts do; a section ends on
  its last figure, row or price, and the only line between two sections is the head's.
- **No line starts with a separator.** The cover's facts and the "still to add" list put a " · " before each item, so
  a wrapped line began with a stray dot (the "still to add" line at 390 px in all three languages, the sample's
  facts). Each fact now carries its own glyph (a pin for the place, a hash for the topics, the languages glyph),
  centred on its first line, with a hanging indent when it wraps; topics keep their dots, each bound to the word
  before it by a no-break space, as is the dot before a reach cell's second number ("followers · 2.5M likes"). Each
  item still to add has an open ring (still to do) instead of a separator.
- **Collaborations side by side keep their own top.** Two rows in one grid row stretched to the taller one, and the
  shorter row spread its brand and its work apart ("Dünenwerk" … "Remix"); rows now keep their content at the top.
- **The contact panel's actions on the canvas.** "Write an enquiry" and "Save as PDF" stacked at their own width at
  the start of columns 8–12, with the hint running past them. They now share those five columns in one row, flush
  with both edges, at the panel's foot beside the address; a language whose labels need more width than half the
  column gives each its own row, full width (a label never wraps inside a button).
- **Paper.** Up to four collaborations print two across (four in a square, not three and a lone fourth; the
  specification's `print:grid-cols-2`); more print three across, as P4 set them. A testimonial no longer splits
  across two sheets: Chromium drew the split card's lines over each other (seen on the sample under `tiefdruck`).
  Each quote now stays whole and, on paper, is framed by a hairline instead of its fill, as the contact panel is, so
  the sheet looks the same with or without background graphics.

What did not change, after looking: the cover's order and its first screen (the first headline figure ends at 469,
463 and 465 px of 664 in en, de and ar); the figures' faces, units and fitted headline numbers; the work tiles; the
bar; the colours; Arabic mirroring (age ranges read right to left in Arabic, the specification's choice); the main
page's way in.

### Departures from the specification's §2 (design pass)

- Section number (`muted`): the title's face and size at `font-medium`, not `font-creator-body text-small
  font-semibold`.
- Reach cell, collaboration row and service cell: `border-t`, not `border-b`. Collaboration row: `content-start`.
- Facts line: a glyph per fact (`MapPin`, `Hash`, `Languages`) with `gap-x-5`, not " · " separators; the topics
  joined with a no-break space before each dot.
- "Still to add": an open ring per item, `gap-x-5`, not " · " separators.
- Contact panel from layout.work: the two buttons in one row (`@work:flex-1 @work:px-4 @work:whitespace-nowrap`,
  wrapping to a row each), not stacked at their own width (P4).
- Collaborations on paper: `print:grid-cols-2` up to four rows, `print:grid-cols-3` beyond (P4: three always).
- Testimonials on paper: `break-inside-avoid` and a hairline frame per quote, styled from the kit's wrapper
  (`QuotesSection` untouched).

**Verified (design pass).** `pnpm --filter @linkyo/web exec vitest run src/features/media-kit src/features/creator
src/features/share src/features/directions/shared src/features/directions/poster/markup-golden.test.ts
src/features/app/console-guard.test.ts` (32 files, 370 tests; the poster markup golden unchanged; `kit-golden.json`
written again for these deliberate changes; `render.test.ts` now checks that no row draws a line under itself, that
no wrapped fact or item still to add can start with a separator, and that testimonials stay whole and framed on
paper); `pnpm --filter @linkyo/web typecheck`; ESLint on `src/features/media-kit`; `pnpm check:tokens`. The demo build
and `node apps/web/scripts/check-route-budgets.mjs`: every budget met and none moved (the kit's routes 30.7 KB and
29.2 KB, `/[locale]/p/[slug]` 34.1 KB, `/u/[username]` 32.3 KB, first load of `/[locale]/app` 328.8 KB). Playwright on
desktop and mobile: `media-kit`, `creator-privacy`, `focus-not-obscured`, `icons-rtl`, `portfolio-perf`,
`creator-trust` and `elijah-content` (155 passed; failing without any part of this pass: `elijah-content`'s Shop and
shorts counts, 18 cases, which predate the kit, and `creator-trust`'s privacy-link click, 5 cases, which followed a
page prerendered for port 3100 and passed 16 of 16 on a second run). On paper: Elijah's kit is one A4 page in en, de
and ar; the sample kit at every limit is three pages or fewer under all 17 templates in de, en and ar (51 PDFs); dark
and vivid templates print dark text in their own hue on light paper. Reviewed by eye at 320, 390, 768 and 1440 px in
de, en and ar, the first screen at 390 × 844, print emulation and the PDFs.

## Dashboard (P6)

The kit's editor: its place in the dashboard, its status and the ways to it, the reach, the business contact, the
kit beside them in the page's own language, and the owner's full view. The introduction, audience, collaborations,
work, services, testimonials and the Home and Settings doors follow in P7.

### The place

- **Laptops:** a rail place between Stats and Invite (`FileUser`; `Handshake` and `FileText` mean other things),
  with a section panel (`hasSectionPanel("mediaKit")`): Status, Reach, Business contact so far, each an anchor
  (`NAV_ANCHORS.kit*`, `kit-*`, never the renderer's `mk-*`/`mkp-*`). The loading frame draws the place too
  (`SPLASH_NAV`).
- **Phones:** a pushed screen (`tab: null`, `parent: "origin"`): no tab is marked, back leads to the tab it was opened
  from. The way in is ⌘K (the top bar's search): "Media kit", and words people use for it ("brands", "press kit",
  "Pressemappe", "ملف إعلامي"; `app.palette.words.mediaKit`). Home's row and Settings' row come with P7.
- **Routes:** `app/[locale]/app/(shell)/media-kit/page.tsx` (`grow`) and `app/[locale]/app/preview/media-kit/page.tsx`
  (outside the shell, not a return path for "Done"). Both pass the kit's words in all three languages
  (`kitMessages`: `mediaKit` and the eleven creator words the renderer reads, `KIT_MESSAGE_PATHS`).

### The screen (`features/app/media-kit/`)

Grouped lists in the console's black and grey, as Settings › Visibility: from `layout.column-wide` (1920) two columns
(`ColumnGroups`): the status and the ways to the kit, then its content; at 1440 one column between the panel and the
kit. Every change is one `{type: "profile", patch: {mediaKit: storedKit(…)}}`: one undo step, ⌘Z included, saved by
the usual autosave.

- **Status** (`status-panel.tsx`): "Show my media kit". While there is no address to write to or no account with its
  number (`kitReadiness`), a tap leaves it off and a `role="alert"` says what is missing, with a button to each (the
  e-mail field; the first account still without its number, else "Add account"); it disappears as each is added.
  Switched on: a toast, with "Copy link" where brands can open the kit (below). On but no longer ready (an address
  deleted later): the same alert in the "broken" words ("switched on but …"), persistent. A kit that is ready but off (a handover) says so under the group. Old
  numbers (`kitStale`, 90 days) get a note with "Update numbers". "What brands look for" lists reach,
  collaborations, work, services and audience, each done or open in words and shape (no score). Without a complete
  legal notice a row leads to it ("Complete your legal notice", "Brands expect a legal notice"). The group's head says
  "Public" only while brands can open the kit (`kitLive`: `isKitOn`, the public routes' own rule, and not hidden by
  the team), "On" while it is switched on without that (and in the demo, which has no public page), or "Off".
- **A paused page:** a kit switched on while the page is paused (Settings › Visibility) gets a note, "Your page is
  paused, so brands can't open your media kit either", with a button to Visibility; the switch's line says it is on
  but closed for now, and the toast on switching on says the same instead of offering "Copy link".
- **The team's decision:** a real account whose kit the team hid (`my_moderation()`, `hide_block` on
  `profile.mediaKit`, `moderation.ts`) is told at the top of the status: brands cannot open it, even switched on, and
  the e-mail gives the reasons.
- **Address** (real accounts): `linkyo.app/<name>/media-kit` with Copy, Share, its QR code (`<name>-media-kit`) and
  "Open media kit" in a new tab, while brands can open the kit (`kitLive`); off, on a paused page or hidden by the
  team, the address is shown but not handed out and "Open" shows the owner's full view. The address wraps at its
  seams (`wrap-anywhere`), never cut off, here and on Home's door. "Open media kit" tells screen readers that it opens
  a new tab (`app.newTab`, an sr-only line in `ListRow`'s external branch). The demo has no address: a note and the
  full view.
- **On your page:** the footer link's switch (`footerLink`), and for real accounts, while the kit is on and not hidden
  and no button visitors see leads to it (`kitButtons`), "Add a button to my page": a link block at the end of the
  page, titled in the page's language, one undo step, with a toast that takes it back; a button to the kit switched
  off on the page is switched on again, never added twice. Focus moves to the footer link's switch, since the row goes
  away. While the kit is off or hidden, a button to it that visitors still see gets a note and "Hide the button" (one
  undo step, with a toast): it would lead to "not found".
- **Reach** (`reach-list.tsx`, `reach-sheet.tsx`, `update-numbers-sheet.tsx`): a row per account (the platform's
  glyph, the handle left to right, platform, what it counts and its group, the number as the dashboard writes it or
  "–"), a ⋯ menu named by the handle and the platform ("More for @mila.aurel (Instagram)": one handle often stands on
  several platforms; the removal's toast names both too) (Edit, Move up, Move down, Remove with Undo), "Add account",
  "Import accounts from my page"
  (`suggestReach`: the page's profiles, never with a number; one step, with Undo) and "Update numbers" (every number
  in one form, one step, dated today). The account's sheet follows the edit sheet's pattern (discard dialog, the kit
  beside it, an error summary, the first field to fix focused, Enter saves): platform (which sets what is counted),
  handle (an "@" added to a typed name where the platform writes one; never to a platform's id, and a handle the
  account came with stays as it is: see the completeness pass), the profile address, what is counted, the number with "Shown
  as 83.1K" in the page's own way of writing it, and under "More options" a second number, a group and a note. A
  changed number dates the reach today (`berlinDay`). The handle's 40 characters count the "@" the sheet adds, so a
  bare name stops at 39 (`handleMax`). An error folded into "More options" opens the fold and takes focus
  (`focusFirstInvalid`, moved from the profile sheet to `disclosure.tsx`). "Shown as …" is a `note` of the field
  (`TextField`'s new prop): part of its description, outside its live message, so it is read with the field and not
  on every keystroke (a refinement of the specification's "live hint", which stays visually live).
- **Numbers as people type them** (`parse-count.ts`): "83117", "83,117", "83.117", "83 117", "83'117", "83.1K",
  "2,5M", the kit's own "83,1 Tsd.", "2,5 Mio.", "83.1 ألف", Arabic-Indic and Persian digits with the Arabic
  separators. Never guessed: "83.1" and "8,31" are refused in words ("Enter a whole number, like 83117 or 83.1K").
  With a unit, a fraction of one or two digits is a decimal ("1.25M"); three digits could be a group of thousands
  ("1.500 Tsd." is 1.5 million in German, "1,200K" 1.2 million in English), so they are refused too (the specification
  read any fraction as a decimal; `parseAmount` follows).
- **Business contact** (`contact-group.tsx`): the e-mail (the page's own as placeholder, "From your page: …"), a badly
  formed one said under its field and kept out of the page; "Bookings via", reply time, availability and the day it
  ends; the enquiry's subject as brands receive it ("Subject of enquiries: …"), in the page's language. Written on
  blur, Enter and when the screen is left. The fields follow saved changes (undo, redo, another device) one field at a
  time: a field takes the saved value only when that value moved, so a badly formed address stays as typed, with its
  error, while another field is written.
- **Checks** (`validate-kit.ts`): the schema's own problems in the dashboard's words (`zodFieldErrors`, exported from
  `validate.ts`, generalised from its private reader), plus `mediaKit.count` and `mediaKit.urlForNumber` (keys under
  `app.mediaKit.errors`).

### The kit beside it, in the page's language

- `Screen` takes `previewAside`; `PreviewColumn` (`preview.tsx`) is the column, and `PreviewAside` is that column with
  the page (its markup unchanged). On phones the toolbar's `PreviewButton` (now with `title` and `children`) shows the
  kit full height; sheets show it beside them (`besidePreview`).
- The renderer loads through `next/dynamic`, `mode="owner"`, `inDashboard`, inert: every part with dashed
  placeholders where empty, the open sheet's draft live (`setProfileDraft`), and the part being edited scrolled into
  view (the renderer's `mkp-*` heading ids).
- **The page's language, not the dashboard's:** `KitWords` (`kit-words.tsx`) nests a `NextIntlClientProvider` with
  the page's locale and `kitMessages`; the editor's own lines that quote the kit use `PageWords`.
  `kit-preview.test.ts` draws Elijah's kit and the sample kit under every pair of dashboard and page language, as the
  aside and as the full view, and fails on any missing word; it also holds the kit's ids apart from the editor's.
- **Quoted page words carry the page's language** (WCAG 3.1.2): the five messages that quote the kit in a dashboard
  sentence (`status.footerLinkHint`, `status.addButtonHint`, `contact.subject`, `reach.valueHint`,
  `offer.amountHint`) wrap it in a `<page>` tag, drawn by `pagePart` (`kit-words.tsx`) as a span with the page's
  `lang` and `dir`, which also isolates it (no more U+2068/U+2069 there). `status-panel.test.ts` checks a German
  dashboard on an Arabic page.
- **The kit's frame** is a region of its own name ("How brands see your media kit"), apart from the column or dialog
  around it; "View only. "Open" shows the full page." describes it only in the column, where "Open" is.

### The owner's full view (`/app/preview/media-kit`)

Modelled on "View my page": the kit exactly as brands see it (`mode="public"`, no placeholders, the creator's own
disclaimer, no Share: `share={false}`), its PDF working with the page's paper and, for real accounts whose kit
brands can open (`kitLive`: switched on, the page not paused, not hidden by the team), the kit's public address
printed in the cover and the running footer. Any other kit prints none, and neither does a real account's kit until
the team's answer (`my_moderation()`, `useKitModeration`) is in: a PDF never carries an address that answers "not
found" (the specification printed it for every real account; `owner-kit-screen.test.ts`). Its title is the
preview's ("Media kit preview", apart from the editor's "Media kit"); above it a grey bar (`data-console="local"`,
never on paper) with "Done" and "Edit". The kit's way back leads to the public page (real accounts) or to "View my
page" (demo).

### The cache follows the switch

`useKitRefresh()` (`use-kit-refresh.ts`, mounted once in `shell.tsx`): once a change of `on` or `footerLink` is saved,
from any screen and by any means (the switch, ⌘Z, an import), the cached `/u` page, kit and cards are dropped
(`refreshPublicPage`, `creatorPaths`). Content edits keep the one-minute window; the demo sends nothing. A switch
flipped and flipped back before its save was confirmed still refreshes once at the next saved state (the database
may have held "on" for a moment, and a visit then cached it). `use-kit-refresh.test.ts` covers the switch, its undo,
the quick flip back, the footer link, content edits and the demo. Known limit: a tab closed before its save is
confirmed sends no refresh, so the cache keeps its one-minute window, as with the Visibility pause.

### Budgets

First load of `/[locale]/app`: 328,771 B before this package, 329,800 B after (+1,029 B; 350 KB budget): the rail's
place, the palette's entry and the refresh hook. The editor and the kit's renderer are their own chunks. The creator
routes did not move (−4 to 0 B, chunk naming). A first build used next-intl's `createTranslator` for the page's
words: it grew the next-intl chunk every creator page shares by about 110 B gzip; the render prop under the kit's own
provider (`PageWords`) costs nothing there.

### Deviations from the specification (P6)

- **Status, address and "On your page" are grouped lists,** not one `Panel`: `SwitchListRow` is a list row, and the
  screen reads like Settings › Visibility. The anchor `kit-status` is the first group's title.
- **Copy, Share and the QR code show only while brands can open the kit** (switched on, the page not paused, not hidden
  by the team): a link that answers "not found" is never handed out. "Public" means the same, everywhere in the
  dashboard; Home's door knows the pause but not the team's decision (`my_moderation()` is asked by the editor, not
  on every Home visit), so a hidden kit can still read "Public" there.
- **"What brands look for" is one row of the status group** (wrapped items, a ring or a tick each), not a group of its
  own: five rows pushed the reach below the first screen on phones. **The imprint** is a row that links to the legal
  notice (its words the specification's two lines), so the link stands on its own, never in running text.
- **The demo says "On", not "Public",** and its switch says the kit stays in this browser (`status.on`,
  `status.switchHintDemo`): the demo has no public page.
- **The page's button is titled in the page's language** (`mediaKit.label`, read through `PageWords`), not in the
  dashboard's (`status.buttonTitle`, not added): visitors read it.
- **An account with a number needs its profile address** (`mediaKit.urlForNumber`; the schema keeps it optional): the
  kit tells brands that each number links to where it can be checked. "Update numbers" asks the same, and shows the
  profile-address field for each account that has none, so it can be filled in the same save (the error stands at
  that field, which `useFocusFirstError` then focuses; a `mailto:` or `javascript:` address is refused by the schema's
  own rule).
- **The account's sheet** uses `SelectField` for the platform and a labelled `Segmented` for what is counted (the
  specification's `PickerRow` and `SegmentedRow` are rows of a grouped list); the row's menu uses the editor's short
  words (Edit, Move up, Move down) and "Remove account".
- **`parseCount` also reads the kit's own units** (Tsd., Mio., ألف, مليون) and Persian digits.
- **The kit beside the editor has the dark bezel** of every preview column (Page, Design, Visibility), not a hairline.
- **The owner's full view has "Edit"** beside "Done", as "View my page" has. In the demo its project tiles lead to
  addresses the dashboard does not have (the demo has no public page to send them to); real accounts' lead to the
  public project pages.
- **`validateCollab`, `validateOffer` and `validateAudience`** come with their sheets in P7.
- **The legal check** reads `legalStatus` (`features/app/legal.ts`): `hasCreatorLegal` lives in a server module.
- **`dashboard-polish.spec.ts`:** the kit joins D3's 44 px list on phones, but not D5's "one start edge" list (Home,
  Seite, Arbeiten, Design), as the specification asked: the kit opens with a section panel, so its column starts
  after the panel, like Settings and Invite, which are not in that list either. D5 checks instead that the kit's
  column starts at the same edge as Settings' at 1440 and 1920 (added in the completeness pass), and the kit is in
  D5's two-column check with Plan and Konto.
- **Small additions:** `ListRow` takes `external` and `id`, `FieldGroup`'s heading is a jump target like
  `ListGroup`'s, `useShareLink` takes the kit's address and title, `SwitchListRow` takes an `id`; keys added beyond
  the specification's table: `status.on`, `status.switchHintOn`, `status.switchHintDemo`, `status.hidden`,
  `status.onPage`, `status.addButtonHint`, `status.turnedOff`, `reach.updated`, `reach.footerUndated`, `reach.noValue`,
  `reach.urlHint`, `reach.extraValue`, `reach.remove`, `reach.removed`, `contact.emailHint`, `errors.urlForNumber`.
- **A fix in the renderer (P4):** without a photo, the bar's initials were text inside the way back, so its visible
  words ("MA Mila Aurel") were not inside its name ("Mila Aurel · Page"; WCAG 2.5.3, axe's
  `label-content-name-mismatch` on the demo's full view). They are now drawn as generated content
  (`data-initials`); the goldens do not change (their pages have photos). `MediaKitPage` also takes `share`.

### Looked at, and changed after looking

Screenshots of `/de`, `/en` and `/ar` `/app/media-kit` at 390 × 844 and 1440 × 900 (and 1920 × 1080 in English), with the
account's sheet and "Update numbers" open, the kit beside the editor, the empty kit's alert and the owner's full view,
read beside Settings, Visibility and Stats. Changed after looking: the demo no longer says "Public" or "anyone with the
address"; "Open media kit" carries a chevron, not a second eye; the kit beside the editor took the dark bezel of the
page's preview column; an account's figure and its line read in the dashboard's direction ("128.4 ألف" as the kit
writes it, "المتابعون · Instagram" from the right); "Update numbers" heads each account with its glyph and name and
parts them with hairlines instead of framed fieldsets; the full view's bar got "Edit" and wraps its line on a phone
instead of cutting it.

**Verified (P6).** `pnpm --filter @linkyo/web exec vitest run src/features/app src/features/app-mode src/features/media-kit
src/messages src/i18n src/features/directions/poster/markup-golden.test.ts` (61 files, 730 tests: `parse-count`,
`validate-kit`, `use-kit-refresh`, `moderation` and `kit-preview` among them; the poster markup golden and
`kit-golden.json` unchanged; the missing-word test fails when a path is taken out of `KIT_MESSAGE_PATHS`);
`pnpm --filter @linkyo/web typecheck`; ESLint on every touched file; `pnpm check:tokens`. `pnpm --filter @linkyo/web
build` and `node apps/web/scripts/check-route-budgets.mjs`: every budget met (above). Playwright on desktop and mobile
against the demo build: `media-kit-editor-app` (steps 1–10 and "take from my page"), `dashboard-polish` (the 44 px
hit test at 390 with the kit's screen, and its two columns at 1920), `nav-panel-app` (the kit's panel walked),
`palette-app` (the kit found in three languages), `console-theme-app` and `media-kit-app`: 164 passed, 17 skipped by
the specs' own phone or laptop guards, none failed.

## Dashboard II and docs (P7)

The rest of the editor (the introduction, the audience, past collaborations, selected work, services, testimonials),
the ways to it from Home and Settings, the documents, and this record's last pass before real accounts.

### The rest of the editor (`features/app/media-kit/`)

The screen follows the kit's own order: status and the ways to it, then the introduction, reach, audience,
collaborations, work, services, testimonials and the business contact. The section panel lists the same parts (all
but the testimonials, a single row). From `layout.column-wide` the second column starts at the audience. Every change
is still one `{type: "profile", patch: {mediaKit: storedKit(…)}}`, one undo step, ⌘Z included; the kit beside the
editor follows every open sheet's draft (`useKitDraft`) and scrolls to the part being edited.

- **Introduction** (`intro-group.tsx`): the kit's own lines for brands (280 characters; empty, the bio is shown and is
  the placeholder), topics as chips (5 × 24), the languages the creator makes their work in (four, named in the
  dashboard's language, added from the full ISO 639-1 list), and "Show my page's headline numbers" while the page has
  any. The text is written when it is left and when the screen is left; chips, languages and the switch at once.
- **Audience** (`audience-panel.tsx`, `audience-sheet.tsx`): folded until "Add audience facts"; then a row per part as
  the kit will read it ("Germany 42 % · Austria 18 %", the age groups, women and men, the engagement rate), each opening
  the sheet, the source and date under the group, and "Remove audience facts" (asked first, with Undo). The sheet: the
  platform (the kit's first account's, or none named), the day (today for a new one; required once there is a fact),
  up to five countries (every ISO 3166-1 code, named in the dashboard's language, alphabetically), the six age groups,
  women and men, the engagement rate. Shares are read as the platforms show them ("42,5 %", Arabic digits), kept in
  tenths, each from 0 to 100, and each group's shares together at most 100 % (100.5, the schema's own limit for rounded
  figures); a country needs its share and is listed once. A sheet left without a fact takes the audience out. A group
  over 100 % marks its share fields invalid and describes each with the group's message (the first takes focus). Each
  country row is a group named by its country; its errors hang under their own fields and its ✕ stays level with the
  boxes. Focus keeps its place: a new row's country takes it, the row before takes it when the last ✕ goes, and "Add
  audience facts" when the facts are removed.
- **Past collaborations** (`collabs-list.tsx`, `collab-sheet.tsx`): rows of brand (led by its first letter: the kit
  has no logos), what it was and the year, in the creator's order; "Add collaboration" (brand 80, what it was 80, a
  year of four digits from 1950 to 2100, the proof link); "Take from my page" (`seedCollabs`: the brands blocks and the
  projects with a client, never a confidential one, once per brand, one step with Undo). The footer: name only partners
  you may name.
- **Selected work** (`work-list.tsx`, `work-sheet.tsx`, `work-choices.ts`): the tiles the kit shows, in its order, a
  small 4:5 picture each; "Choose from my page" opens a checklist of every piece the kit can show as a tile (the
  renderer's own `kitWork` decides: videos, each short with a web address, projects that lead somewhere, cards with a
  picture), each numbered by its place in the kit as it is ticked, eight at most (the others wait, with "8 of 8
  chosen"). Moving keeps the place of a reference whose block is hidden for now; choosing again saves what is ticked
  and keeps such a reference after it (eight at most, the ticked ones first: `savedWork`); a save with nothing changed
  writes nothing. Each ticked box's name ends with its place ("No. 1 in the media kit"): the circle is drawn for the
  eye; its unticked frame is `border-line-input` (3:1, WCAG 1.4.11).
- **Services** (`offer-list.tsx`, `offer-sheet.tsx`): rows of title, detail and rate ("from €1,200", "On request");
  the sheet's rate is on request or "From" an amount typed as people write prices ("1.200", "€1,200", "1,2K"; whole
  units up to 1,000,000), shown back as the kit will write it in the page's language ("Shown as ab 1.200 €"). A rate on
  request stores no amount. Once a service has a price, the currency and how VAT is noted follow as rows (the kit
  prints its VAT and guide-price line only then).
- **Testimonials** (`quotes-row.tsx`): while the page has a quotes section, one row to show one of them (or none); a
  hidden section is named as hidden (the kit leaves it out until it is shown).
- **Lists and sheets:** `KitItemRow` and `useKitEntries` (`kit-list.tsx`: a ⋯ menu to edit, move and remove; a removal
  says so with Undo; a move is said to screen readers in the page editor's words, "Dünenwerk moved to position 2.",
  through the shell's live region, in every kit list; removing through the ⋯ menu moves focus to the next row, else
  the previous one, else the group's heading, `focusAfterRemoval`, WCAG 2.4.3, as the page editor does) and `KitSheet` (`kit-sheet.tsx`: the edit sheet's pattern, as the account's sheet in P6).
- **Checks** (`validate-kit.ts`): `validateCollab`, `validateOffer` and `validateAudience` beside `validateReach`;
  the schema's own problems in the dashboard's words, plus `mediaKit.year`, `mediaKit.amount`, `mediaKit.share`,
  `mediaKit.sharesOver` and `mediaKit.countryTwice`. Typed values: `parseAmount`, `parseShare` and `parseYear` beside
  `parseCount` (`parse-count.ts`).

### The doors

- **Home** (`kit-door.tsx`): once the page is ready, or once the kit was started (a handed-over kit too), a row "Media
  kit" in one group with Invite: its value says Public (`isKitOn`, now in `@linkyo/blocks/rules` beside `kitStale`),
  On (in the demo, or switched on while the page is paused) or Off, its line the freshness reminder ("Your numbers are
  from …") or, for a public kit, its address, wrapped rather than cut off.
- **Settings › Your page:** a row "Media kit" with the same value, after Visibility.
- Phones reach the editor from both and from ⌘K; laptops from the rail too.

### Budgets

Measured on the demo build with `check-route-budgets.mjs`, against P6's final build:

| gzip | P6 | P7 | budget |
|---|---|---|---|
| first load `/[locale]/app` | 329,800 B | 330,436 B (+636 B: the Home row) | 350 KB |
| page code `/[locale]/p/[slug]` | 34,111 B | 34,111 B | 35 KB |
| page code `/u/[username]` | 32,346 B | 32,343 B | 35 KB |
| page code of the two kit routes | 30,684 B, 29,247 B | unchanged | 35 KB |
| `/[locale]/app/media-kit` (the editor, its own route) | 467,959 B | 480,864 B | – |

A first build grew `/app`'s first load by 3.1 KB: the Home row imported `kitStale` from `@linkyo/blocks/media-kit` and
`kitDate` from `features/media-kit/format.ts`, and the bundler carried both modules whole. `kitStale` now lives in
`@linkyo/blocks/rules` (re-exported by `./media-kit`, so every other import stands), and `fmtLocale` and `kitDate` in
`features/media-kit/dates.ts` (re-exported by `format.ts`).

### Deviations from the specification (P7)

- **The audience is edited in a sheet,** not in fields of an unfolded panel: its shares are checked together, group by
  group, and a field written on blur would save a group half typed. The screen shows the audience as the kit reads it,
  a row per part; a sheet saves it in one step, as accounts are.
- **Languages are chips added from a list** (the system's own select), not a `Repeater` of `PickerRow`s: the same look
  as the topics above them, and no empty rows to manage. A language is added with "Add language", never on the list's
  change event (arrow keys and type-ahead change a closed select on Windows, Linux and ChromeOS: choosing must not
  act, WCAG G80/F37); the list stays mounted, disabled at four, so its label always has its field; focus returns as
  in `ChipsInput` (to the list after an addition, to the new chip's ✕ at four, to the next chip's ✕ or the list after
  a removal).
- **The year is checked, not only read:** four digits from 1950 to 2100, Arabic digits read too (`parseYear`, error
  `mediaKit.year`); `yearOf` alone reads "20x5" as 20. `yearOf` moved to `features/app/year.ts` (the block form imports
  it there; the specification: export it from `block-form.tsx`), so the kit's editor does not load the block form.
- **Testimonials are a group of one row** with no panel anchor (the specification lists none either); the picker marks a
  hidden section.
- **Currency and VAT show once a price does** (the specification: always under the services); without a price the kit
  prints neither.
- **Work thumbnails are 4:5, 32 px wide and 40 tall** (the specification: 40 px): the kit's own crop, and the row's
  hairline still meets the text as on every other row.
- **The Home row shows once the page is ready or the kit was started,** not on a page still being built, where Home
  offers one next step; Settings and ⌘K always lead to the kit.
- **Rows of collaborations lead with the brand's first letter;** services with a tag tile.
- **`SelectField` takes an `error`** (a country still to choose), drawn as a text field's.
- **A service's amount opens the decimal keypad** (`inputMode="decimal"`; the specification: `numeric`), so a phone
  offers the separator people write prices with ("1.200", "1,200"); `parseAmount` reads it, and refuses "1.2" rather
  than guess.
- **Keys beyond the specification's table:** `languages.choose`; `collabs.nothingToTake`, `urlHint`, `remove`,
  `removed`; `work.project`, `remove`, `removed`; `offer.titleHint`, `fromPrice`, `amountHint`, `remove`, `removed`;
  `audience.title`, `edit`, `sourceNone`, `chooseCountry`, `agesHint`, `gender`, `inPercent`, `removed`, `sourceLine`,
  `dateLine`; `quotes.label`, `quotes.hint`; `errors.year`, `errors.amount`, `errors.countryTwice`. "Women", "Men" and
  "Engagement rate" are names (the audience rows use them) and the fields read "{label} in %"; optional fields say so
  ("What it was (optional)", "Year (optional)", "Details (optional)").
- **The install screen's lead was reworded** (`app.install.lead`, three languages): it said "always up to date" (de "immer
  auf dem neuesten Stand", ar "محدّثة دائمًا"), a line on the list below.
- **Pre-existing lint errors fixed in passing** (from 06c2fdc, before the kit): `browser-top.ts` wrote the phone
  breakpoint of the `theme-color` queries as raw lengths ("639.98px", "640px"); they now come from `tokens.layout.prose`,
  with the same values, so the root `pnpm lint` passes.

### The lawyer list (before real accounts)

None of these blocks the demo or a prepared page; each is for a lawyer to confirm before real accounts sell through
their kit. Until then they are warnings in the editor, never gates.

1. **VAT lines** on the kit (`mediaKit.offer.vat.*`: "Prices plus VAT.", "Prices include VAT.", German "Gemäß § 19
   UStG wird keine Umsatzsteuer berechnet.", the Arabic lines) and the editor's choices (`app.mediaKit.offer.vat*`,
   German "Keine USt. (§ 19 UStG)").
2. **Net prices on a public page.** The kit speaks to businesses, but anyone can open it: are "from" prices plus VAT
   allowed there, or must a page a consumer can reach show gross prices (PAngV)? Today the creator chooses.
3. **Guide prices** (`mediaKit.offer.guide`: "Guide prices. A binding quote follows the brief."): that the line keeps
   the "from" prices an invitation to make an offer, not an offer.
4. **The imprint duty** (§ 5 DDG) for a creator who offers paid services in their kit: the editor warns while the
   legal notice is incomplete ("Brands expect a legal notice", a row to it) and the kit links the page's imprint when there
   is one; whether a kit with prices must not go public without one (a gate) is the lawyer's call (the specification
   chose a warning).
5. **The disclaimers** (`mediaKit.disclaimer`, `disclaimerPrepared`): self-reported figures, "Linkyo does not verify
   them"; a prepared kit "from public sources … has not reviewed it yet"; each number under "Reach" links to its
   profile (the cover's headline numbers and the audience figures have no link, so the promise names the reach).
6. **Naming partners:** brand names as plain text (no logos), the editor's line "Name only partners you may name"
   (`app.mediaKit.collabs.footer`); prepared kits name only partners on record.
7. **Audience figures** copied from a platform's statistics: aggregate shares, no personal data; whether the platforms'
   terms allow showing them.
8. **The privacy notice:** the kit processes nothing new (no cookie, no counting, no third party; the enquiry opens the
   visitor's own mail program), so the Datenschutz text is unchanged; to be confirmed with the text's review.

### The competitor wording, checked (P7)

The six lines of the list at the top ("always up to date", "always current", "same link", "branded media kit",
"Insights", "Show brands who you are") and their German and Arabic equivalents were searched in every message file, the
features, the routes, the components, the iPhone app's texts and the docs. One hit in Linkyo's own voice, the install
screen's lead, was reworded (above). Two fictional example pages describe a playlist card as "immer aktuell" (their
creators' words about a playlist, not Linkyo's about a page or kit) and stay. The kit's own words never had one.

### The manual print check (before release, by a person)

CI counts pages in headless Chromium only (`e2e/media-kit-app.spec.ts`). Once before release, in a desktop Chrome:

1. Open Elijah Buchan's kit (`/en/p/elijahbuchan/media-kit`) and press "Save as PDF" (and once Ctrl/Cmd+P).
2. In the dialog keep the default margins and switch "Headers and footers" on; choose "Save as PDF".
3. Check: A4, one page; the kit's address and "1 / 1" at the foot do not run into Chrome's own header and footer (the
   page's title, the address, the date); links in the PDF open; nothing of the bar, the buttons or the footer prints.
   On a kit of two pages, the count reads "1 / 2", left to right.
4. The same in Arabic (`/ar/p/elijahbuchan/media-kit`): the address at the right, the page count at the left and
   reading "1 / 2" left to right (a left-to-right isolate in `paper.ts`; without it the page context's rtl drew
   "2 / 1"), Arabic shaped, and on a dark template (any example with one) dark words on light paper with "Background graphics" off.
5. Note the browser version, the result and any overlap here.

**Not done yet** (2026-12-02).

**Verified (P7).** Listed in the package's report: Vitest for the editor (`validate-kit`, `parse-count`,
`work-choices`, `kit-preview` and the rest), the root `pnpm lint`, `pnpm typecheck` and `pnpm test`, the demo build and
`check-route-budgets.mjs` (the table above), and Playwright on desktop and mobile for `media-kit-editor-app` (with the
P7 cases: collaborations taken from the page, moved and removed with Undo; a service with a price and the kit's VAT
line; the audience refused over 100 % and its bars in the kit; the work checklist's cap of eight; the introduction; the
Home and Settings doors; Arabic with axe), `dashboard-polish`, `nav-panel-app` (the full panel walked) and
`console-theme-app`. Reviewed by eye: every new group and sheet at 390 × 844 and 1440 × 900 in de and ar, Home and
Settings, the empty state, and Arabic in dark mode.

## Review fixes (after P7)

An independent review of P6 and P7 found 26 problems (8 of correctness, 18 of accessibility and design) and a native
editor proposed 22 wording changes. Each fix is recorded in the bullet it changes above; this section gathers what
departs from the specification and what was decided about the words.

### Departures from the specification (review)

- **"Public" means brands can open the kit** (`kitLive` in `kit-live.ts`: `isKitOn` and not hidden by the team). The
  specification said "Public" while `on`; a paused page or a hidden kit answers "not found", so the status says "On",
  the address is not handed out, the toast offers no "Copy link", and a paused page gets its own note
  (`status.paused`). The demo's toast says "Your media kit is switched on" too (it said "public" before, against the
  P6 rule that the demo never claims a public page). `isKitOn` moved to `@linkyo/blocks/rules` (re-exported by `./media-kit`) so Home can ask it
  without loading the kit's derived data.
- **The owner's full view prints the kit's address only while brands can open it** (`kitLive`, and once the team's
  answer is in; specification: for every real account). Until the completeness pass it asked only `isKitOn`, so a kit
  the team hid still printed its address.
- **"Add a button to my page" is offered only while the kit is on and not hidden** (it switches a hidden button on
  again rather than adding a second); while the kit is off or hidden, a visible button to it gets a note and "Hide the
  button" (one undo step). Same reason: a link that answers "not found" is never handed out.
- **`parseCount` refuses a three-digit fraction with a unit** ("1.500 Tsd.", "1,200K"): the specification read any
  fraction after a unit as a decimal, which stored 1.5 million as 1,500.
- **"Update numbers" asks for the profile address** of an account saved without one, in the same save.
- **"Choose from my page" keeps references whose block is switched off for now,** after the ticked ones, and a save
  with nothing changed writes nothing (specification: save exactly what is ticked).
- **Languages are added with "Add language",** not on the list's change (above, P7 deviations).
- **"Shown as …" is a note of the field, not its live message;** `TextField` takes `note` for it.
- **The full view's title is the preview's** (`app.mediaKit.preview.label`, an existing key) instead of
  `app.meta.mediaKit`, which the editor keeps.
- **The kit's frame is named "How brands see your media kit"** (`preview.owner`, an existing key) and carries the "Open"
  hint only in the column.
- **Country rows in the audience sheet** are groups named by their country, laid out from the top; the ✕ sits in a cell
  as tall as a label line plus a box (a structure, not a margin: the spacing scale has no 28 px step).

### The words (native-editor review)

All 22 proposals were applied, with one change: `app.mediaKit.languages.add` ("Add language") was proposed for deletion
as unused, but the languages fix now reads it, so it stays; `mediaKit.fill.other` and `app.mediaKit.status.qr` were
deleted from all three files. Applied: the closing line names the reach as what links to its profile (W1, with
Linkyo masculine in Arabic, W4); the Arabic PDF count reads "1 / 2" (W2, `paper.ts`); the reach group's hint no
longer shows a real person's brand (W3); the Arabic lead, testimonials and percent labels (W5, W6, W15); "Import"
instead of "Take" in English and Arabic (W7); the hints' examples as `e.g. “…”` / `z. B. „…“` / `مثال: «…»` (W8);
"Subject of enquiries" (W9); "legal notice" in English (W10); the German footer link, search-engine line, PDF lines and
reach footer (W11 to W14); Arabic "متوقف" and "تعود أرقامك إلى" (W16, W17); "Age groups" on the kit and the removal
question's names (W18); "once you claim this page" (W19); Arabic count nouns after an exact figure ("4,350 إعجابًا",
"1,005 مشاهدات") through a `count` the renderer passes in every language (W20; `COMPACT_FROM` exported from
`format.ts`); and the Arabic ⌘K synonyms (W22). The parity test lets a language add a plural that only picks a form;
what it prints must still match English.

Keys added: `app.mediaKit.status.switchHintBlocked`, `hiddenShort`, `paused`, `switchedOn`, `buttonDead`,
`hideButton`, `buttonHidden`; `app.mediaKit.work.placeInKit`; `app.newTab`. `status.brokenEmail` and `brokenReach`
say "switched on" instead of "public". Five messages wrap the page's words in `<page>` (above). `kit-golden.json` was
refreshed: every entry changed with the closing line (and, in Arabic, the testimonials' title).

### Budgets and verification (review fixes)

First load of `/[locale]/app`: 330,659 B (P7: 330,436 B; +223 B, the doors' `isKitOn` and `ListRow`'s new-tab line;
350 KB budget). The editor's own route: 482,900 B (P7: 480,864 B). Creator routes within 2 B, the two kit routes
unchanged.

**Verified.** Vitest: `src/features/app`, `src/features/app-mode`, `src/features/media-kit`, `src/messages`, `src/i18n`
and the poster markup golden (63 files, 769 tests, among them the new `status-panel.test.ts`: "Public", the paused
note, no Copy, Share or QR on a paused page or a hidden kit, the dead button's note, and `lang="ar"` around the page's
words under a German dashboard), `packages/blocks` and `packages/ui`; `pnpm --filter @linkyo/web typecheck`; ESLint on
every touched file; `pnpm check:tokens`; the demo build and `check-route-budgets.mjs` (every budget met). Playwright on
desktop and mobile against the demo build: `media-kit-editor-app` (40 passed, with the new steps: the ⋯ names of one
handle on two platforms, moves announced, focus after a removal from the reach and the collaborations, the e-mail kept
while the reply time is written, an error folded into "More options", the audience group's invalid fields and its
rows' focus, focus after "Remove audience facts", the work's place in the checkbox's name, languages added only with
their button, the full view's title), `media-kit-app` and `palette-app` (96 passed, 2 skipped by the specs' own
guards), and `dashboard-polish`'s 44 px and column tests with the kit's screen. Not run here: the paths of a real
account (the paused note's link, Copy and Share hidden on a paused page, the dead button's note and "Hide the button",
the refresh after a quick flip back) are covered by the render and unit tests only, not by a real-accounts build; the
Arabic page count in a real print dialog waits for the manual print check.

## Dashboard design pass (after the review fixes)

The editor read as a product designer reads a console screen: `/de`, `/en` and `/ar` `/app/media-kit` at 320 × 700,
390 × 844 and 1440 × 900, the fresh demo page, the filled kit (Mila Aurel's demo page: Elijah Buchan's prepared kit
cannot be opened in the demo, since taking it over needs the invited address), every sheet (account, "Update numbers",
collaboration, work, service, audience), the readiness alert, the paused page and old numbers, the kit beside the
editor and behind the phone's preview button, the owner's full view and the Home and Settings doors, beside
Settings › Visibility, Stats and Arbeiten. The team's hidden note cannot be shown in the demo (`my_moderation()` is asked
for real accounts only); it is the same note row as the paused page's. What fell short, and what changed:

- **The status reads first.** Its state stands beside the group's title as a badge with a dot (`Badge`: green while
  the kit does what the switch says, the demo's "On" too; amber while switched on but closed to brands; outlined
  while off), where a dot and a word had read like another label. A note that opens the group (the team's decision,
  a paused page) touched the group's top edge; notes are inset on every side now. Before a tap, the switch's line says
  what it still waits for ("Off. To switch it on, add a business e-mail and an account with its number.",
  `status.switchHintNeeds`, naming only what is missing). The alert after a tap is amber, a step still to take; a kit
  switched on that has lost its address or number keeps the red one. Once the alert shows, the line goes back to what
  "off" means, so the two never repeat each other. The alert's buttons wrap their words: "Geschäftliche E-Mail
  hinzufügen" ran past the message at 320 px.
- **Rows never cut off their names.** At 320 px in German an account read "@mila.aur…" beside "128,4 Tsd.", a service
  "Gespons…" beside "ab 1.200 €", and "Von meiner Seite auswählen" stood in four lines beside "2 von 8 ausgewählt".
  Every kit row (accounts, collaborations, work, services) is now built from `kitRow` (`kit-list.tsx`): the row is a
  container, and on a row narrower than `preview-compact` (320 px: a 320 px phone) the value moves under the words. The
  platform line and a title wrap; a service's details stop after two lines. The work's count is the row's second line,
  not its value.
- **No frame inside a frame.** "Show my page's headline numbers" was a framed `SwitchRow` in caption-sized words inside
  the introduction's own frame; it is a row under a hairline in a list row's words (body and small). The enquiry's
  subject, the business contact's last line, is set apart the same way and led by an envelope: it previews a line of
  the e-mail.
- **Sheets.** On phones the kit's preview button stood alone at the start of every sheet without a description
  (account, collaboration, service), like a stray icon; a sheet's header action keeps to the end of its line now
  (`sheet.tsx`, every dashboard sheet). "What is counted" scrolled sideways at 320 px in German and hid "Monatliche
  Hörer": a `Segmented` in a kit sheet takes `SEGMENTS_FILL` (`kit-sheet.tsx`: the row's width on phones, as on Design
  and Stats, 48 px tall on touch, a long label wrapping inside its segment; its own width from `sm`), the service's rate
  and the second number's kind too.
- **The preview on a phone.** Opening the kit's full-screen preview focused its close button, which opened that
  button's tooltip over the kit, and the first Escape only closed the tooltip. `PreviewButton` focuses the dialog itself
  now (Tab reaches "Close" next): one Escape closes it, for the page's preview too.

Looked at and left: Topics and Languages keep the chips of the page editor's project and block forms (field, hint,
"Add", chips), so the kit's editor is not the one screen with another chips input; an empty list keeps its quiet line
("No accounts yet.") above its add row; status, address and "On your page" stay three groups, as Settings › Visibility;
a picker row's label may take two lines at 320 px ("Testimonials from my page", Arabic "VAT"), as in Settings; from the
desk width a sheet with no description still keeps the empty line of the preview button it hides (24 px), as before.
The widths 1024 and 1920 px in de and ar were looked at in the completeness pass (below).

### Departures from the specification (design pass)

- The state beside "Status" is a `Badge` (P6: a dot and a word); the alert after a tap is amber, the "broken" one red
  (P6: one red alert); the switch's line names what is missing before a tap (`status.switchHintNeeds`, a key beyond
  the specification's table, in de, en and ar).
- A kit row's value moves under its words on a row under 320 px (the grouped list's anatomy keeps it at the end);
  "Choose from my page" shows its count as its second line, not as its value.
- The headline numbers' switch is a row under a hairline, not a `SwitchRow`; segments in kit sheets fill the row on
  phones (`justify-self-start` before).

### Budgets and verification (design pass)

First load of `/[locale]/app`: 330,679 B (review fixes: 330,659 B; +20 B, the preview dialog's focus and the sheet's
alignment, both in the shell's code; 350 KB budget). The editor's own route: 482,602 B (482,900 B). Creator routes:
`/u/[username]` 32,345 B, `/[locale]/p/[slug]` 34,112 B; the two kit routes unchanged (29,247 B, 30,684 B).

**Verified.** Vitest: `src/features/app`, `src/features/app-mode`, `src/messages` and `src/i18n` (54 files, 593 tests,
with a new `status-panel.test.ts` case: the switch's line names what is missing in each state, no missing word in de
or ar); `pnpm --filter @linkyo/web typecheck`; ESLint on every touched file; `pnpm check:tokens`; the demo build and
`check-route-budgets.mjs` (every budget met). Playwright on desktop and mobile against the demo build:
`media-kit-editor-app`, `dashboard-polish`, `nav-panel-app`, `console-theme-app` and `ui-fixes-app` (99 passed, 18
skipped by the specs' own guards), then the two new steps (passed): at 320 px in German no kit row has an ellipsis, a
number and a price stand under their words, and every metric segment lies inside its group; one Escape closes the
kit's preview on a phone, focus starting on the dialog with no tooltip open. Reviewed by eye at 320, 390 and 1440 px in
de, en and ar before and after.

## Final quality gate (after the dashboard design pass)

The whole kit, P1 to P7 and the passes after them, checked once more as one change (2 December 2026).

**Root checks.** `pnpm lint` (7 of 7 packages, the token guard with them), `pnpm typecheck` (6 of 6) and `pnpm test`
(web 2,902 passed and 3 skipped in 259 files; blocks 384, ui 48, tokens 87, config 84): nothing failed.

**Budgets.** The demo build and `check-route-budgets.mjs`, every budget met: first load of `/[locale]/app` 330,678 B
(design pass: 330,679 B; 350 KB); `/u/[username]` 32,345 B and `/[locale]/p/[slug]` 34,111 B; the two kit routes
29,247 B and 30,684 B; `/de` 55,074 B of HTML; the largest card 233,116 B; no Supabase chunk in the demo's `/app`; no
secret in `.next/static`.

**End to end,** desktop and mobile. On the demo build: `media-kit-app`, `media-kit-editor-app`, `public-page-app`,
`creator-privacy-app`, `dashboard-polish`, `nav-panel-app`, `palette-app`, `console-theme-app`, `elijah-content-app`,
`own-clips-app`, `hero-first-view-app`, `focus-not-obscured-app`, `icons-rtl-app`, `creator-trust-app` and
`portfolio-perf-app`: 345 passed, 73 skipped by the specs' own guards, 3 failed. The three were `creator-trust-app`'s
footer test on desktop (de, en, ar): the build's prerendered pages linked to port 3100 (`siteUrl()` reads `PORT` while
building) and the server answered on 3300, so the tap on "Privacy" reached a closed port. Rebuilt with `PORT=3300` and
the bar's fix below, `creator-trust-app`, `hero-first-view-app`, `focus-not-obscured-app`, `public-page-app` and
`reports-app` (the team hiding a kit): 86 passed, 46 skipped, none failed. On the stub build (Supabase stand-in):
`stub-app`, 46 passed.

**Fixed on the way, outside the kit** (older failures, all cheap):

- `elijah-content-app` still expected Elijah Buchan's Shop as it was before BUCHAN's own clips (aa486a4, ADR 0094). Its
  Shop now lists the three clips' products after the rain card's, and the shorts test counts the five shorts of the
  Videos section, not the clips (short-sized too, and first on the page). His data did not change.
- `stub-app`: suspending an account needs a reason and a ground since notice and action (849d1e2, ADR 0092). The test
  sends them and checks that a suspension without them is refused (400); the Supabase stand-in answers `admin_moderate`
  for a suspension as the function does, so the answer says the reason was recorded.
- The poster bar's way back to the top (ADR 0094, the bar's item 7): on a page without a photo its initials were text,
  so the button's visible words ("MB Mila Berg") were not part of its name ("Mila Berg, back to top"), which axe reports
  as `label-content-name-mismatch` (WCAG 2.5.3; `stub-app`'s mobile "api" case; axe counts `aria-hidden` text as
  visible, checked on a bare button). The initials are drawn as generated content now (`data-initials`), as the kit's
  bar does. No pixel moved: the button on `/ar/p/taim-hassan` (the one page the code knows without a photo) is
  byte-identical before and after, on a phone and at 1440 px. The markup golden changed for that page's three entries
  (de, en, ar) and nothing else, and was refreshed for this one change.

**Every screen** (CLAUDE.md), in a separate run kept outside the repository: the kit at `/de`, `/en` and
`/ar/p/elijahbuchan/media-kit` on a phone (390 and 320 px wide) and at 1440 px, in light and dark; the editor at
`/app/media-kit` with a filled kit (two accounts, a service, switched on) in the light and the dark console, with the
account sheet open. Each time: `dir` and `lang` right, Arabic mirrored (the kit's way back and the dashboard's rail on
the right), no sideways scroll at 390 or 320 px, no axe finding (WCAG 2.2 AA), with reduced motion no animation left
running and no smooth scroll, and on phones every control of the editor reached at 44 × 44 px (`dashboard-polish`'s
probe, here on a filled kit, so the accounts' and the service's ⋯ count too). 18 passed; the screenshots were looked
at.

**Not covered here.** A real-accounts build against the local database (the team's hidden note, Copy, Share and the QR
code, "Add a button to my page", the refresh after the switch): render and unit tests and the stub build only. The
manual print check and the lawyer list (both above) still wait for a person, as do a native speaker's reading of the
German and Arabic dashboard words and a session with a real screen reader.

## Completeness pass (after the final gate)

A reader compared the specification with the code once more and found ten places where the code or this record fell
short of it. Each was checked first; all ten were real. What changed:

- **An "@" only before a name the creator types** (specification §8 against §12, a conflict inside the
  specification). "Take accounts from my page" names an old-style YouTube address by its bare name (`/channel/UC…` the
  channel id, `/c/MilaHart` and `/user/milahart` the old names): `handleFromUrl` is right not to guess the "@" handle,
  which is a different name. But the sheet added "@" on blur and on Save for YouTube, so opening such a row and saving
  it with its number stored "@UCnaoQIlhW3dd4JwL8ktNH_g", a handle that does not exist, and the kit and its card showed
  it to brands. Now `withAt` never puts "@" before a platform's id (`PLATFORM_IDS`: a YouTube channel id, "UC" and 22
  more; a Bluesky DID, "did:plc:…"), and the sheet keeps the handle an account came with, saved or taken from the page
  (`ReachDraft.origin`, read by `draftHandle`), as it is while the platform is the same. A name the creator types still
  gets its "@", on leaving the field and on Save with Enter alike; changing the platform reads the name again.
  Bluesky read two ways: a row taken from the page said "mila.bsky.social", the same account typed in the sheet
  "@mila.bsky.social". `handleFromUrl("bluesky", …)` now gives "@mila.bsky.social" (from `/profile/<handle>`, a post
  after it too; a DID stays bare). `handleMax` counts the "@" only where `draftHandle` adds it. Tests:
  `validate-kit.test.ts` (a channel id, `/c/` and `/user/` names taken from the page and saved with a number keep
  their bare name; a typed name over them gets its "@"; a platform change; Bluesky from the page and typed agree; ids
  never prefixed) and `packages/blocks/test/media-kit.test.ts` (Bluesky with its "@", after a post, a DID bare).
- **The owner's full view prints the kit's address only while brands can open it** (this record's own rule, which
  replaced the specification's): it asked `isKitOn` alone, so a kit the team hid still printed
  "linkyo.app/<name>/media-kit" in its cover and running footer, an address that answers "not found". It asks
  `kitLive` now, and prints nothing until the team's answer is in: `useKitModeration()` (`moderation.ts`) says whether
  the answer is known (`useKitHidden` is its `hidden`, unchanged for the editor); a failed or refused read counts as
  not hidden, as in the editor. `owner-kit-screen.test.ts` renders the view for a kit that brands can open, one the
  team hid, one whose answer is not in, one switched off, one on a paused page and the demo (the two new cases fail
  on the old code).
- **No id twice in the document** (specification §11 and §14 P6): `kit-preview.test.ts` held the kit's own ids apart;
  nothing checked the whole page. `media-kit-editor-app` now fills every part of a kit and asserts that no id stands on
  two elements, with the kit beside the editor at 1440 px and an account's sheet open over it, and on a phone with the
  preview's dialog open, then with the sheet and the preview it opens from there at once.
- **1024 and 1920 px in German and Arabic** (specification §8: "check at 390, 1024, 1440 and 1920 in de and ar"). Only
  390, 1440 and 320 had been looked at in both, 1920 in English only, and 1024 never. Looked at now with a filled kit
  (three accounts, the audience, two collaborations, two pieces of work, two services, testimonials) at 1024 × 768 and
  1920 × 1080, `/de` and `/ar`, with an account's and a service's sheet open at each size. **Found and fixed:** in
  German, "Bisherige Kooperationen" pushed its link in the section panel 7 px past the panel (the list's grid track grew
  to the label's width, so the label's `truncate` never applied), and the panel scrolled sideways, at every laptop
  width. The panel's list is one column that never grows past the panel (`grid-cols-1`), and a long label wraps inside
  its link instead of being cut off (`nav.tsx`, for every place with a section panel; in German "Bisherige
  Kooperationen" and "Ausgewählte Arbeiten" take two lines, every other label in de, en and ar one).
  `media-kit-editor-app` checks it in de and ar at 1024 and 1920: no sideways scroll on the page or in the panel, every
  label inside the panel, the rail and its panel on the reading side. **Seen and right:** at 1024 the rail and the
  section panel show and the kit sits behind the preview button (the aside starts at the desk width, 1200 px); one
  column, nothing cut off, the sheets 640 px wide against the end edge; at 1920 the two `ColumnGroups` balance (German:
  1,783 and 2,004 px; Arabic: 1,963 and 1,714 px, about one group apart), the sheets open beside the kit; in Arabic the
  rail and panel stand on the right, the kit and the sheets on the left, the switches mirrored, handles, figures and
  prices left to right. **Left as is:** below the desk width the kit's preview button stands alone on the first line
  of a sheet without a description (the shared sheet's header action, as on phones since the design pass).
- **The section panel's edge** (specification §12: add the kit to `dashboard-polish`'s two lists). D3's 44 px list has
  had it since P6; D5's "one start edge" list does not take it (P6 deviations above), and D5 now checks that the kit's
  column starts where Settings' does at 1440 and 1920.
- **This record:** what v1 leaves out and the v2 shape of measured numbers ("Not in v1" at the top), the rejected
  server PDF (the decision in short), the project pages' hard `index: true` written down in P1's Robots line (P5's
  sentence pointed at a note that was not there), the service amount's decimal keypad (P7 deviations); the
  `linkyo-creator-dashboard` skill's note now says "only while brands can open the kit" (`kitLive`), Settings' row
  "Public, On or Off", Home reading `isKitOn` too, and how handles get their "@"; the `linkyo-media-kit` skill's
  platform checklist names `PLATFORM_IDS`.

### Departures from the specification (completeness pass)

- **The reach sheet adds "@" only to a typed name** (specification §8: on blur, for Instagram, TikTok, YouTube, X,
  Threads and Bluesky, whatever the field holds): never to a platform's id, and not to the handle an account came with
  on its own platform.
- **`handleFromUrl` gives Bluesky its "@"** (specification §12: "otherwise the last path segment"), from the segment
  after `/profile/`, and keeps a DID bare.
- **The section panel's labels wrap** instead of being cut off (`truncate`, which never applied): two lines for the two
  longest German labels.

### Budgets and verification (completeness pass)

First load of `/[locale]/app`: 330,697 B (final gate: 330,678 B; +19 B, the panel's classes in the shell; 350 KB
budget). The editor's own route: 482,761 B. Creator routes unchanged: `/u/[username]` 32,345 B, `/[locale]/p/[slug]`
34,111 B, the two kit routes 29,247 B and 30,684 B.

**Verified.** Root `pnpm lint` (7 of 7), `pnpm typecheck` (6 of 6) and `pnpm test` (web: 260 files, 2,909 passed and 3
skipped; blocks 384, tokens 87, config 84, ui 48), the new cases of `validate-kit.test.ts`, `media-kit.test.ts`
(blocks) and `owner-kit-screen.test.ts` among them (the last one's two new cases fail on the old code). The demo build
(`PORT=3300`) and `check-route-budgets.mjs`, every budget met. Playwright on desktop and mobile against it:
`media-kit-editor-app`, `media-kit-app`, `nav-panel-app` and `dashboard-polish` (167 tests: 148 passed, 17 skipped by
the specs' own guards, 2 failed and then passed on their own run: the new id check's first locator, which looked for
the laptop's kit by role while the modal sheet hides it from the accessibility tree, and `media-kit-app`'s in-app
print fallback on a phone in English, a 1.5 s wait that ran out under the full run's load and passed in all six
browsers and languages on its own). Before the panel fix, the probe measured "Bisherige Kooperationen"'s link at 72 to
255 px in a panel that ends at 248 px, which the new check refuses. Screenshots of the four sizes, before and after,
looked at; kept outside the repository.
