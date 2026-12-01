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
- **The PDF is the browser's own print,** so Arabic is shaped by the browser and the route stays static.

**Wording to avoid.** All of this is original work. A competitor (ONFYRE) markets its kit with these lines, so
none of them may appear in Linkyo's interface, marketing or announcements: "always up to date", "always
current", "same link", "branded media kit", "Insights", "Show brands who you are".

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
- `project.ts` exports `blockActive(block, now)`, the Zod-free twin of `isBlockActive`.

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
  Not in the sitemap and not disallowed in robots.txt, so crawlers can read the noindex.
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
3. The lawyer list and the manual print check follow with P7.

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
