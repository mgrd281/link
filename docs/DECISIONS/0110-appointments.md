# 0110 — Appointments ("Buchungen")

**Status.** Accepted (2026-12-23): built in phases B1 to B8 and proven locally ("Verified"); on production it stays off
until the owner's go-live steps (§26). Proposed on 2026-12-19. This is the third draft: it replaces the first draft of
the same day after an engineering review and a design review, and the second draft after both critics checked it again;
every point is answered in the text itself, and the two "Change log" sections at the end
map each one to the place that answers it (or say, with evidence, why a point does not hold). The drafts and the reviews
were working papers and are not in the repository. "Plan" below ("plan phase D1", "plan B1", "plan owner decision 18")
means the programme that builds this ADR, [`docs/PROGRAMME.md`](../PROGRAMME.md) (phases B1–B9); "build plan I-20" is
the wave-1 build plan that ADR 0098 cites.
Number 0110 is the one ADR 0098's dated note on bookings and payments already points to
(`docs/DECISIONS/0098-manual-publishing.md:306`, build plan I-20). It is built in eight slices
after five prerequisites ("Build slices"), each proven locally in demo mode and in real mode against the local Supabase
stack with the capture mailbox, behind `NEXT_PUBLIC_BOOKINGS`, which is **off by default in every build** and set on
production only by the owner's go-live steps (§26). Google and Microsoft two-way sync is designed here (§13, wave 2)
and built only once the owner has registered and verified both OAuth apps; until then no control for it exists
anywhere. Builds on [0008](0008-public-page-rendering.md) (budgets), [0030](0030-supabase-accounts.md) (demo and real
accounts), [0061](0061-dashboard-restructure.md) (the dashboard's places, tab bar and motion rule),
[0062](0062-black-and-grey-dashboard.md) (the dashboard's palette), [0066](0066-selling-in-germany.md) (§ 312j wording),
[0067](0067-going-live.md) (ISR on `/u`, blocks filtered twice), [0074](0074-dead-ends-and-launch-gate.md) (no dead
ends), [0081](0081-cookie-free-analytics.md) (counting), [0088](0088-app-sync.md) (the app and the save guard),
[0090](0090-csp-and-limits.md) (CSP and limits), [0092](0092-notice-and-action.md) (moderation),
[0095](0095-media-kit.md) (reserved words, sub-routes, pseudo-targets), [0098](0098-manual-publishing.md) (live data
versus content) and [0104](0104-event-feeds.md) (feeds as data, read through `public_page()`, scheduler OD-8); and on
ADR 0124 (page languages, the `~lang` key) and ADR 0125 (custom domains), which are on the branch
`claude/ecstatic-bohr-7ontfa` and not yet on this one. Amended by [0143](0143-withdrawal-for-appointments.md) (2026-12-25): paid
appointments, the right to withdraw from them and the form "Vertrag widerrufen"; the notes of that day below name it.

**Context.**

- Coaches, lawyers, salons, studios and consultants are a target group. The welcome flow's `business`, `lawyer`,
  `marketing` and `coach` kinds ask for a booking address (`features/app/kinds.ts:41`, `:67`, `:73`, `:81-82`); `shop`
  asks for address, phone and hours but not for booking (`:68`). Today every "book" action leaves Linkyo: a pasted
  calendly.com or cal.com address only gets a calendar icon (`features/directions/shared/link-icons.tsx:170`).
- Linkyo's own pages show what the model must express:
  - Chili Massage's preview (`features/previews/chili.ts`) lists six treatments, each with its durations, prices and
    places: "60 Min. 69 € · 90 Min. 89 € · Hausbesuch ab 99 €", "Hot-Stone-Massage 99 € · nur im Studio", "99 € ·
    Hausbesuch 120 €" (`:221-226`; the file header still says "ten treatments", `:11`). Its action reads "Termin online
    buchen · Studio oder Hausbesuch" (`:210`) and goes to an outside booking profile (`:129`); home visits reach 20 km
    from 99 € (`:205`, `:237`); the studio is open Mon–Sat 9–13 and 14–20 (`:12-13`).
  - Moritz Albrecht, lawyer (`features/examples/catalog-e.ts:80`): "Erstberatung buchen · 30 Min. per Video · 90 €
    pauschal" (`:97`) beside free-text hours "Mo bis Fr, 9 bis 18 Uhr" (`:98`). Mira Sol: "Book a 1:1 session · 50 min ·
    online or in Lisbon" (`catalog-f.ts:64`). Coach Yara: "Book a 1:1 coaching call" (`catalog-b.ts:79`). Sarah
    Neumann: "Kennenlerngespräch buchen · 30 Min. · kostenlos · per Video" (`catalog-c.ts:295`). Example links go to
    example.com (`features/examples/build.ts:123`).
  - No example is a therapist or other health profession, and no page kind is one (`packages/blocks/src/kinds.ts:8-32`).
- The owner asked for booking inside Linkyo: live free times, service, duration and place, book, change and cancel, no
  double bookings, confirmation and reminders, Google, Outlook and Apple calendars, time zones, working hours and
  holidays, one place for all appointments, and three steps for the visitor.
- What makes it hard:
  - creator pages are ISR (60 s on `/u`, 300 s on `/p`), set no cookie, load nothing from third parties, and
    `/[locale]/p/[slug]` has 774 B of its 35 KB page-code budget left (ADR 0008);
  - the page is one world-readable JSON document the editor autosaves; a server job that writes it is refused by the
    save guard (ADR 0088);
  - two visitors can press "Book" in the same second on two serverless instances; the in-memory limiter is per instance
    (`lib/rate-limit.ts:8-12`);
  - production is Vercel Hobby, built from the default branch: crons at most daily (`lib/server/vercel-crons.test.ts:17`),
    no `CRON_SECRET`, no delivering e-mail transport (console), and the hosted Supabase project has only migrations
    1–13; later ones wait for the founder;
  - `EmailMessage` has no from-name, Reply-To, attachment or header (`features/email/types.ts:23-30`); the TEM sender
    has no timeout, always sends from one address and does not tell a bad address from an outage
    (`features/email/tem-sender.ts:31-45`); every e-mail time is printed in Europe/Berlin (`templates/render.ts:32`);
  - the CSP ships as report-only (`lib/csp.ts:33`);
  - "Termine" already means tour dates in the product (`messages/de.json:1899` "Termine & Tickets", `:1966`, `:1011`);
  - the creator root layout renders the page's own language, has no theme script and, like every root layout, gets no
    search parameters (`app/u/[username]/layout.tsx:22-38`, `:25`);
  - `packages/ui/src` has no Tabs, TextArea, Sheet, Calendar, Combobox or RadioCard, and its components resolve only
    the product palette, while creator pages are coloured by the creator roles (`packages/tokens/scripts/build.mjs:228-229`);
  - the team console has no MFA; `apps/ios` holds 14 Swift files (app shell, widget and share stubs, the design-system
    package) and no block mirror.
- What can be built and tested now, fully: the local Supabase stack through Docker (in cloud sessions `dockerd &` first,
  then `pnpm db:start`, `pnpm db:reset`, `pnpm db:test` for pgTAP, `pnpm db:lint`, `pnpm db:types`; a Postgres 16
  server is also installed for quick checks), real mode with `EMAIL_TRANSPORT=capture` and `readCapturedMail`
  (`e2e/real.ts:181`), and demo mode.
- All of this is original work. Booking products were looked at for what exists, as with ADR 0104; nothing is taken from
  them: no wording, layout or flow.

## Decisions

### The fourteen the build rests on

1. **Words.** The dashboard place is "Buchungen" / "Bookings" / "الحجوزات"; one appointment is "Termin" /
   "appointment" / "حجز"; the visitor's action is "Termin buchen" / "Book an appointment" (bar: "Book") / "احجز موعدًا".
   "Termine" alone keeps meaning tour dates. §1's table fixes every other word. In code, data and URLs the word is
   `booking`; the address segment is `termin` in every language.
2. **Appointments are live data, never page content (I-20), and the page's action is derived.** Services, places,
   hours, closures, rules and bookings live in tables and apply at once. The page document holds only the optional
   `booking` block. Linkyo never writes a link block into a page: the "Termin buchen" action is computed at render from
   the live offer, so nothing dead remains when bookings stop.
3. **Postgres guarantees no double booking.** An exclusion constraint with `btree_gist`, every write through functions
   that lock the account's settings row and judge time with `clock_timestamp()` after the lock, and an idempotency key
   with a request hash per attempt.
4. **One slot engine, checked at commit.** A pure TypeScript engine lists times; `booking_slot_allowed()` re-checks the
   same rules in SQL with integer minutes; one fixture file drives both suites; holidays are computed from the region on
   both sides at slot time.
5. **A service is a set of options: duration × place × price.** Places are the account's own (studio, home visit with
   area and travel time, video, phone). Chili's list, Mira's "online or in Lisbon" and Moritz's "30 Min. per Video ·
   90 €" are one service each.
6. **The creator page stays static.** The `booking` block is server HTML (+0 B of JavaScript) and never prints a free
   time into cached HTML.
7. **The flow lives on its own dynamic route in the creator's look and the visitor's language.** `/<username>/termin`,
   always three steps, no account, no cookie, no storage, nothing third-party, an enforced CSP, working without
   JavaScript; the language is the page's unless the visitor picks de, en or ar (`?lang=`).
8. **Visitors never become users.** A booking is owned through a manage token in the URL fragment, with a short manage
   code printed in every e-mail for browsers and mail gateways that lose the fragment.
9. **Every e-mail goes through an outbox with claims.** Rows are written in the booking's transaction; first sends are
   claimed for the inline `after()` send, and the job takes only rows whose lease has ended. pg_cron wakes the job
   through `worker_call(job)`, which accepts a fixed list of jobs only.
10. **Calendars without credentials first.** Invites, add-to-calendar links, a private feed and busy times from the
    creator's secret iCal address. Google and Microsoft sync is designed and waits for the owner's verified apps.
11. **The creator is the controller; privacy by default.** Bookings need a complete legal notice and an accepted AVV;
    the visitor reads a notice in the creator's name; the creator's own address is never shown unless they choose it;
    "Diskrete E-Mails" keep services off lock screens; health services and professions bound to secrecy are not offered.
12. **Off until live.** `NEXT_PUBLIC_BOOKINGS` is off by default in demo and real builds; local, CI and preview builds set
    it; production only after the owner's go-live steps; build guards refuse a real build that cannot really send.
13. **Free on every plan**, with the same caps for everyone, as tour dates and manual publishing (an owner decision).
14. **Design prerequisites come first.** The live WCAG defects (plan phase D1) and the kit pieces with a creator tone
    (D2 items 1–2, with B1's kit list merged in) land before any booking screen; team MFA, the client error beacon and
    the System card land before the flag goes on.

### 1. Words, addresses and reserved names

| Meaning | de | en | ar |
|---|---|---|---|
| Dashboard place and list | Buchungen | Bookings | الحجوزات |
| One appointment | Termin | appointment | حجز (where the time itself is meant: موعد محجوز) |
| The visitor's action (links, block, hero) | Termin buchen | Book an appointment | احجز موعدًا |
| The compact bar's label | Buchen | Book | احجز |
| The block (Add sheet, editor) | Terminbuchung | Appointment booking | حجز المواعيد |
| A request (approval mode) | Anfrage | request | طلب حجز |
| A service / the services | Leistung / Leistungen | service / Services | خدمة / الخدمات |
| The four panes (§14) | Übersicht · Leistungen · Zeiten · Optionen | Overview · Services · Hours · Options | نظرة عامة · الخدمات · الأوقات · الخيارات |
| The three steps (§8) | Leistung · Zeit · Angaben | Service · Time · Details | الخدمة · الوقت · بياناتك |
| Statuses | Code offen · Anfrage · Bestätigt · Abgesagt · Abgelehnt · Abgelaufen · Erledigt · Nicht erschienen | Code pending · Request · Confirmed · Cancelled · Declined · Expired · Done · No-show | بانتظار الرمز · طلب حجز · مؤكد · ملغى · مرفوض · منتهي · تم · لم يحضر |
| Time off (table `booking_time_off`) | Abwesenheit; button "Abwesenheit eintragen" | Time off; button "Add time off" | إجازة; button "أضف إجازة" |
| The person who booked (headings only) | Gebucht von | Booked by | حجز بواسطة |

- **One spelling, one meaning.**
  - Sentences name the person who booked by their name ("Mila wird per E-Mail informiert"), never by a role noun:
    "Kund:in" is wrong for a lawyer's Mandant:in or a coach's client.
  - English: "Book an appointment" is the long form everywhere; `creator.portfolio.contactCalendar` ("Book a time",
    `messages/en.json`) is reworded to it in slice 6; `app.welcome.blocks.booking` already reads so.
    `app.fields.icons.calendar` ("Booking" / "Termin" / "حجز موعد") keeps meaning an outside booking link.
  - Arabic: the tour dates' feeds use "موعد/مواعيد" throughout `app.feeds.*` (upcoming, count, connected, capped). Slice
    6 rewords them to "عرض/عروض قادمة" (shows), so "موعد" only ever means a booked time, and an Arabic add-search test
    joins the German one below.
  - Arabic tanween: one spelling, "ًا" (706 uses in `ar.json` today) and never "اً" (113 uses, among them
    `app.welcome.blocks.booking` "احجز موعداً"); slice 6 converts the 113 with a codemod and a messages test rejects
    "اً".
  - No booking string equals a checkout string in any language (a messages test; see §8's § 312j table).
- **Words that already exist, kept apart.**
  - "Termine" is the tour dates' word: the events block "Termine & Tickets" (`messages/de.json:1899`), its add-search
    keywords "Termine Konzerte Tour Tickets…" (`:1966`), the home lead (`:1011`) and the event feeds (from `:3751`). Two
    template descriptions already use it for appointments ("Leistungen, Termine, Kontakt", `:2771`; "Kanzlei, Beratung,
    Termine", `:2807`); slice 6 rewords both to "Terminbuchung". The booking block's add-search keywords are
    "Terminbuchung Termin buchen Buchung Sprechstunde Kalender Leistungen"; a test proves that typing "Termine" finds
    both blocks with their distinct labels ("Termine & Tickets", "Terminbuchung").
  - "Bookings" / "الحجوزات" also appear in the media kit's "Bookings via {agency}" / "الحجوزات عبر {agency}"
    (`messages/en.json:695`, `ar.json:695`), and the welcome flow's `booking` field and the contact block's "Buchungslink"
    (`de.json:3054`) mean an outside booking address. All keep their meaning: they are a sentence with an agency name on
    the media kit and field labels, never a place. The palette's bookings words leave out "agency"/"Agentur"; a palette
    test proves "buchung" opens Buchungen and "agentur" does not.
- **Addresses.**

| What | Address | Served by |
|---|---|---|
| Visitor flow | `/<username>/termin` (on a custom domain, ADR 0125: `/termin`) | `proxy.ts` → `app/b/[key]/page.tsx` |
| The flow in a chosen language | `/<username>/termin?lang=en` | `proxy.ts` → `/b/<username>~en` (§2) |
| Deep link | `…/termin?service=<id>&place=<id>&minutes=<n>` | same |
| Example flow | `/<locale>/p/<slug>/termin` | `app/[locale]/p/[slug]/termin/page.tsx` |
| Manage page | `/<locale>/termin#<token>`; without a fragment the code form (§9) | `app/[locale]/termin/page.tsx` |
| Dashboard | `/<locale>/app/bookings` (the shell's folders are English: `analytics`, `design`, `editor`, `media-kit`, `settings`, `work`) | `app/[locale]/app/(shell)/bookings/**` |
| Team | `/<locale>/admin/bookings` | `app/[locale]/admin/(shell)/bookings/**` |
| APIs | `/api/bookings/**`, `/api/booking-feed/<token>` (§13), `/api/maintenance/bookings`, `/api/maintenance/booking-calendars` | route handlers (§4, §12) |

- **The rewrite.** `creatorRewrite` (`lib/creator-path.ts:57`) maps `termin` and `termine` explicitly, before
  `isSecondPart` (`:36`), to `/b/<key>`, not to `/u/<username>/termin`, whatever the flag says (see "The old project
  address" below). `proxy.ts` rewrites with `new URL(creator, request.url)`
  (`:25`), which drops the query, so the booking mapping copies `request.nextUrl.search` (minus `lang`, which goes into
  the key) explicitly; `/b/` passes through as `/u/` does (`:15`). `b` can never be a username (`USERNAME_MIN` 3,
  `packages/blocks/src/rules.ts:9`). The manage link always uses Linkyo's own origin (`siteUrl()`), never a custom
  domain, so a domain change never breaks it.
- **Reserved usernames.** `termin`, `termine`, `appointments`, `booking` and `bookings` join `RESERVED_USERNAMES`
  (`rules.ts:19-29`, whose comment at `:23` says every first-level route belongs there) and `public.reserved_usernames`
  (`supabase/migrations/20261119100000_core.sql:14`, mirrored by a test, `:13`), so nobody can own a look-alike of the
  manage page at `linkyo/termin`. The bookings migration's precondition counts profiles with these names first and
  raises with the count if any exists; the owner then decides (Owner decisions, 15). Locally the count is zero.
- **Reserved project slugs.** `termin` and `termine` join `RESERVED_PROJECT_SLUGS` (`rules.ts:94-101`). Before reserving,
  the same migration counts projects with those slugs in `sites.page` and `site_releases.page` (printed with
  `raise notice`) and renames each to `<slug>-2`, keeping the old slug in `was` (at most 3), in both copies. "book",
  "booking" and "buchen" stay free as project slugs (a writer's "book" project is likely).
- **Order.** SQL first (locally `pnpm db:reset`; on the hosted project the owner's go-live step), then the web code with
  the new sets. Until the rename has run, `schema.ts:818` would refuse every save of a page that still holds such a
  slug; slice 1 therefore records the owner's read-only count on the hosted project, and the reserve reaches the default
  branch only when that count is zero or the migration has run there.
- **The old project address.** Once `termin` and `termine` are reserved project slugs, `isSecondPart`
  (`lib/creator-path.ts:36`) rejects them, so `creatorRewrite` would return null and `/<username>/termin` would 404,
  never reaching `u/[username]/[project]`, where the `was` redirect lives (`app/u/[username]/[project]/page.tsx:74-82`).
  So the mapping does not depend on the flag: whenever real accounts are on (`creatorRewrite` runs only then,
  `proxy.ts:16-24`), `termin` and `termine` map to `/b/<key>`, and only that handler reads the flag:
  1. it first looks for a project of the account whose `was` lists the segment (one helper shared with
     `page.tsx:74-82`);
  2. **flag off:** a hit answers 308 to that project, no hit the creator page's 404;
  3. **flag on:** `termine` behaves as with the flag off; for `termin` a hit answers 308 only while the account has no
     offer, otherwise the flow wins, and the dashboard tells the creator that the old project address now opens their
     bookings.

  The rename runs with the bookings migration and the flag goes on much later (§26), maybe never, so every renamed
  project keeps its old address in between. A proxy test: flag off, a project renamed from `termin`, answer 308.

### 2. The visitor's language

- **Why a root of its own.** `app/u/[username]/layout.tsx:22-38` is a root layout (there is no `app/layout.tsx`): it
  sets `lang` and `dir` from the page's language and is shared with ISR pages that must not read request headers. Root
  layouts receive no search parameters, so a `?lang=` can never reach it. The flow gets its own root,
  `app/b/[key]/layout.tsx`, which reads only its key (no data, so it cannot fail).
- **The key.** `<username>` or `<username>~<lang>`: the grammar ADR 0124 uses for `/u` (`/u/mila~en`). One parser
  (`lib/creator-language.ts`): whichever of ADR 0124 and slice 3 lands first adds it, the other reuses it, and a test
  feeds both routes the same keys.
- **Default.** The language the creator page is shown in. A page rendered in another of its languages (ADR 0124) adds
  `?lang=` to its booking links, so the visitor stays in the language they were reading.
- **The switch.** "Deutsch · English · العربية" in the top bar of steps 1–3, each the same address with `lang` changed
  and every choice kept. No cookie, no storage and no `Accept-Language` negotiation (one address is one language;
  next-intl's `localeCookie: false` rule holds, `i18n/routing.ts`).
  - **Layout.** From 640 px the three names sit in the top bar; below 640 px a `<details>` shows the current code
    ("DE ▾") and opens the three links, so avatar, name and switch fit one row at 320 px. Every item carries `lang` and
    `hreflang` (WCAG 3.1.2).
  - **Step 3** keeps what was typed: there the switch is a set of submit buttons of the step's own form
    (`name=intent value=lang:en`), POSTed to the flow's server action, which re-renders step 3 in that language with the
    fields filled. Never a GET: name, e-mail and address must not enter an address or a log.
  - **Hidden** on the code screen and the success view, whose language is fixed by `visitor_locale` (the e-mails
    already left in it).
- **The dated note.** Slice 3 adds a dated note to ADR 0067 (`docs/DECISIONS/0067-going-live.md:20` fixes `<html lang
  dir>` on creator routes to the page's own language): "`/b` booking flow: the visitor may choose de, en or ar, ADR 0110
  §2". Owner decision 5 points to it.
- **What it sets.** `lang` and `dir`, every interface text including the § 312j button (§8), `visitor_locale`, every
  e-mail to the visitor, the manage link's locale (`/<lang>/termin`) and the invite's text. The creator's own texts
  (service titles, descriptions, terms) stay as written; the flow translates nothing the creator wrote.
- **Legal texts.** Linkyo's own legal pages exist in German only (`LEGAL_TEXT_LOCALES = ["de"]`,
  `features/legal/texts.ts:15`). The booking notice in the creator's name (§17) is interface text in all three
  languages; its link to Linkyo's Datenschutz says "(auf Deutsch)" / "(in German)" / "(بالألمانية)".
- **Examples** live under the `[locale]` root (`/<locale>/p/<slug>/termin`); the address's locale is the language, and
  the switch swaps the prefix.

### 3. Data model

Four migrations, each sorting after the newest one at its merge (this branch ends with
`20261207100000_event_feeds.sql`; `claude/ecstatic-bohr-7ontfa` adds migrations up to `20261212150000_page_languages.sql`):
`<ts>_bookings.sql` (slice 1), `<ts>_booking_scheduler.sql` (slice 5), `<ts>_booking_calendars.sql` (slice 7) and
`<ts>_booking_team.sql` (slice 8). Each:

- starts with a rollback header, as `page_stats.sql:16`, `reports.sql:17` and `event_feeds.sql:35` do (`cron.unschedule`
  for its jobs, then its functions, then its tables; extensions stay);
- has a precondition block that raises unless `public_page`, `shown_page`, `site_releases` and `legal_is_complete`
  exist (and, for the first, unless the reserved-name count of §1 is zero);
- enables what it needs in schema `extensions` (`btree_gist` in slice 1, `pg_net` in slice 5);
- turns RLS on in the same statement group as each table; every column is `not null` unless marked "null"; every
  function is `security definer` with `set search_path = ''`, `revoke … from public, anon` (and `authenticated` where
  not meant for owners), an explicit grant, and errors as P0001 `linkyo:<code>`.

**`booking_settings`** (one row per account; the lock target of every booking write)

| Column | Type and rule |
|---|---|
| `profile_id` | uuid pk, references `profiles(id)` on delete cascade |
| `enabled` | boolean default false (bookable only while true and §17's gate holds) |
| `time_zone` | text; a canonical IANA name (§6), checked by the save function against `pg_timezone_names` |
| `holiday_region` | text null; one of the 16 `DE-xx` codes in wave 1 |
| `min_notice_minutes` | int 0–10080, default 120 |
| `max_days_ahead` | int 1–365, default 60 |
| `slot_step_minutes` | int null in (5, 10, 15, 20, 30, 60); null = the chosen duration |
| `daily_cap` | int null 1–50 |
| `approval` | text `auto` \| `manual`, default `auto` |
| `cancel_until_minutes` | int 0–10080, default 1440 (the visitor's cut-off) |
| `reschedule_max` | smallint 0–5, default 3 |
| `reminder_minutes` | int[] default `{1440}`; 0–2 distinct values, each 30–10080 |
| `phone_field` | text `off` \| `optional` \| `required`, default `off` |
| `note_field` | boolean default false |
| `discreet_emails` | boolean; set at setup, true for the `lawyer` and `business` kinds, else false (§11) |
| `notify_email` | citext null; used only once `notify_email_verified_at` (timestamptz null) is set, else the account's e-mail |
| `notify_code_hash` | text null; `notify_code_tries` smallint default 0 (at most 5); `notify_code_expires_at` timestamptz null (10 minutes): the code that proves `notify_email` (`booking_notify_email_start`/`_confirm`), the same rules as the booking code |
| `owner_locale` | text `de` \| `en` \| `ar`, default `de`; the dashboard's interface language, set at setup and on every settings save from the dashboard; the language of every e-mail to the creator (§11) |
| `reply_to_visible` | boolean default **false** (privacy by default, Art. 25(2) GDPR) |
| `policy` | text ≤ 500, default '' (cancellation terms in the creator's words) |
| `payment_note` | text ≤ 200, default '' ("Bar oder Karte im Studio", "Rechnung nach dem Termin") |
| `page_action` | boolean default true (the derived action of §7) |
| `hours_are_opening` | boolean default false ("Sind deine Buchungszeiten deine Öffnungszeiten?", §7) |
| `busy_stale` | text `open` \| `closed`, default `open` (§13); `busy_all_day` boolean default true (all-day events of connected calendars block their days, slice 7) |
| `retention_days` | int in (30, 90, 365), default 90; each booking keeps the value of its making (`bookings.retention_days`, §17) |
| `dpa_version` | text null, references `booking_dpa_versions(version)`; `dpa_accepted_at` timestamptz null |
| `health_answer` | text null `no` \| `yes`; `health_answered_at` timestamptz null (§17) |
| `feed_token_hash` | text null unique; `feed_includes_names` boolean default false; `feed_rotated_at` timestamptz null (since when this address is active, slice 7) |
| `revision` | int default 0 (bumped by every configuration save; the dashboard's conflict check) |
| `created_at`, `updated_at` | timestamptz |

**`booking_places`** (at most 6 per account)

| Column | Type and rule |
|---|---|
| `id` | uuid pk default `gen_random_uuid()` |
| `profile_id` | uuid references `profiles` on delete cascade |
| `kind` | text `studio` \| `visit` \| `video` \| `phone` |
| `label` | text 1–60 ("Studio Neustadt", "Hausbesuch", "Video", "Telefon") |
| `detail` | text ≤ 200 null: a studio's address and a visit's area ("bis 20 km um Hamburg-Neustadt") are public and required; a video link is private (only in the confirmation; checked by §10's rule), and null means "Link schicke ich selbst" (the flow and the e-mails then say "<Name> schickt dir den Link"); phone: null |
| `travel_before`, `travel_after` | int 0–240, default 0; non-zero only for `visit` |
| `approval` | text null `auto` \| `manual` (null = the service's, then the settings'); set to `manual` when a `visit` place is created, because the area is text that nothing checks and a visitor 80 km away must not get a confirmed booking; the place sheet shows it as "Hausbesuche erst bestätigen (empfohlen)" |
| `position` | int; `created_at`, `updated_at` |

**`booking_services`** (at most `MAX_SERVICES` = 20 per account)

| Column | Type and rule |
|---|---|
| `id` | uuid pk |
| `profile_id` | uuid references `profiles` on delete cascade |
| `title` | text 1–80; `description` text ≤ 300 |
| `currency` | text in `CURRENCIES` (the blocks' list), default `EUR` |
| `buffer_before`, `buffer_after` | int 0–240, default 0 |
| `min_notice_minutes`, `max_days_ahead` | int null (null = the settings') |
| `approval` | text null (null = the settings'); the place's own `approval` wins over it |
| `active` | boolean default true; `position` int; `created_at`, `updated_at` |
| `withdrawal` | text `standard` \| `leisure` \| `urgent`, default `standard` (since 2026-12-25, [0143](0143-withdrawal-for-appointments.md)): the visitor's right to withdraw from a paid booking |

**`booking_service_options`** (1–8 per service)

| Column | Type and rule |
|---|---|
| `id` | uuid pk |
| `service_id` | uuid references `booking_services` on delete cascade; `profile_id` uuid |
| `minutes` | int 5–480 |
| `place_id` | uuid references `booking_places` on delete cascade |
| `price_mode` | text `fixed` \| `from` \| `free` \| `on_request`; since 2026-12-25 only `fixed` and `free` are saved and offered ([0143](0143-withdrawal-for-appointments.md)) |
| `price_cents` | int null 0–1,000,000; required for `fixed` and `from`, null otherwise (check) |
| `position` | int; `unique (service_id, minutes, place_id)` |

Chili's six treatments are six services with thirteen options (classic: 60 Studio 69 €, 90 Studio 89 €, 60 Hausbesuch
ab 99 €; back: 30 Studio 39 €, 60 Studio 69 €, 60 Hausbesuch 99 €; hot stone: Studio 99 €; lomi-lomi: 60 and 90 Studio;
Brazilian lymph: Studio 99 €, Hausbesuch 120 €; lymph drainage: Studio 99 € and 90 Min. 109 €); the durations his page
does not state are asked for at import (§14). Mira is one service with two options (50 Video, 50 Studio Lisboa), Moritz
one (30 Video, 90 € fixed), Sarah one (30 Video, free). All stay far below `MAX_SERVICES` and the block's 12 rows.

**`booking_hours`** (the weekly pattern; gaps are breaks): `profile_id`, `weekday` smallint 1–7 (ISO, Monday = 1),
`start_minute` 0–1439, `end_minute` 1–1440, `check (start_minute < end_minute)`, at most 6 ranges per day, and
`exclude using gist (profile_id with =, weekday with =, int4range(start_minute, end_minute) with &&)`. Chili's
"Mo–Sa 9–13 und 14–20" is twelve rows.

**`booking_day_overrides`** (other hours on one date; any row for a date replaces that weekday's hours): `profile_id`,
`day` date, `start_minute`, `end_minute`, the same checks and an exclusion on `(profile_id, day, int4range)`. A closed
date is time off, not an override without rows.

**`booking_time_off`**: `id`, `profile_id`, exactly one of `days daterange` (all-day, the creator's local dates, so a
daylight-saving change never shifts it) or `span tstzrange`, `label` text ≤ 80 null. GiST on `span`, btree on
`(profile_id, lower(days))`. Holidays are not rows here (§6).

**`booking_holiday_overrides`**: `profile_id`, `day` date, `open` boolean, primary key `(profile_id, day)`. `open = true`
opens a computed holiday; `open = false` closes a partial one (§6).

**`bookings`**

| Column | Type and rule |
|---|---|
| `id` | uuid pk |
| `reference` | text unique (`bookings_reference_key`), `LY-` + 6 characters of Crockford base32 (30 bits); printed in every e-mail |
| `profile_id` | uuid references `profiles` on delete cascade |
| `service_id`, `option_id` | uuid null, on delete set null |
| snapshot | `service_title`, `minutes`, `price_mode`, `price_cents` null, `currency`, `place_kind`, `place_label`, `place_detail` null, `buffer_before`, `buffer_after`, `travel_before`, `travel_after`: copied at commit, so renaming or repricing never rewrites a booking |
| `starts_at`, `ends_at` | timestamptz, `check (ends_at > starts_at)` |
| `slot` | tstzrange generated always as `tstzrange(starts_at, ends_at, '[)')` stored |
| `status` | text: `pending_code`, `requested`, `confirmed`, `cancelled_visitor`, `cancelled_owner`, `declined`, `expired`, `completed`, `no_show` |
| `source` | text `visitor` \| `owner` |
| visitor | `visitor_name` text 1–80 null, `visitor_email` citext null, `visitor_phone` text ≤ 32 null, `visitor_address` text ≤ 200 null (`check (visitor_address is null or place_kind = 'visit')`), `visitor_note` text ≤ 500 null, `visitor_locale` (`de` \| `en` \| `ar`), `visitor_time_zone` text null (canonical, validated, §6) |
| `email_hmac` | text null (HMAC of the normalised address under the account's key, §10; purged with the personal fields) |
| `token_version` | smallint default 1 (the manage token and code are derived from it and never stored, §9) |
| `hold_code_hash` | text null; `hold_code_tries` smallint default 0 (at most 5 across all sends); `hold_code_sends` smallint default 0 (at most 4); `extensions` smallint default 0 (at most 1): the 6-digit code of a `pending_code` hold, named so it is never confused with the 10-character manage code |
| `expires_at` | timestamptz null (`pending_code`: +10 minutes; `requested`: §5) |
| `email_corrected` | boolean default false (§8) |
| `sequence` | int default 0 (the iCalendar SEQUENCE; +1 on every move or cancel, the owner's and the visitor's) |
| `reschedules` | smallint default 0 (the visitor's moves only; checked against `reschedule_max`; owner moves never use it up) |
| `idempotency_key` | uuid; `request_hash` text (SHA-256 of the normalised request); `unique (profile_id, idempotency_key)` |
| `cancel_reason` | text null ≤ 300 |
| `flagged` | boolean default false (outside the hours after a later change of hours) |
| `created_at`, `updated_at`, `confirmed_at` null, `cancelled_at` null | timestamptz |

No IP hash on the booking: the hash is salted per Berlin day (`lib/server/ip-hash.ts:5-9`) and is useless after that
day, so it lives only in `booking_limits`, which is purged daily.

```sql
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (profile_id with =, slot with &&)
  where (status in ('pending_code', 'requested', 'confirmed'));
```

Indexes: `(profile_id, starts_at)`, `(status, expires_at) where expires_at is not null`, `(profile_id, email_hmac)`, and
the unique ones above.

**`booking_events`** (the status history; no personal data)

| Column | Type and rule |
|---|---|
| `id` | bigint generated always as identity |
| `booking_id` | uuid references `bookings` on delete cascade; `profile_id` uuid |
| `at` | timestamptz default `clock_timestamp()` |
| `actor` | text `owner` \| `visitor` \| `system` \| `team` |
| `action` | text `created`, `code_confirmed`, `accepted`, `declined`, `expired`, `moved`, `cancelled`, `no_show`, `completed`, `email_corrected`, `forgotten`, `resent` |
| `old_starts_at`, `new_starts_at` | timestamptz null |
| `idempotency_key` | uuid null; `request_hash` text null; `unique (booking_id, idempotency_key)` |

**`booking_notifications`** (the outbox)

| Column | Type and rule |
|---|---|
| `id` | uuid pk |
| `booking_id` | uuid null references `bookings` on delete set null; `profile_id` uuid (no foreign key, so it outlives the account) |
| `kind` | text `confirmation`, `request_received`, `code`, `updated`, `cancelled`, `declined`, `reminder`, `link_resend`, `owner_new`, `owner_request`, `owner_changed`, `owner_cancelled`, `notify_email_code` (the code proving the notification address), `calendar_stale` (a busy calendar unread for 6 hours, slice 7) |
| `recipient` | text `visitor` \| `owner` |
| `sequence` | int (the booking's sequence when written; a `cancelled` row from the deletion trigger carries `sequence + 1`, §17) |
| `nth` | smallint default 0 (which reminder of `reminder_minutes`; which send of a code) |
| `dedupe_key` | text null unique; set only on rows without a booking (`link_resend`, `notify_email_code`, `calendar_stale`), from the `booking_limits` row that admitted the send (`<scope>:<key hash>:<Berlin day>:<n>`); for `calendar_stale` `calendar_stale:<connection id>:<Berlin day>` |
| `due_at`, `expires_at` | timestamptz (§12) |
| `state` | text `queued`, `sent`, `failed`, `expired`, `superseded` |
| `delivery` | text null `accepted`, `delivered`, `undeliverable` (from TEM, §12); `provider_id` text null |
| `attempts` | smallint default 0; `last_error` text null (a code, never an address); `permanent` boolean default false |
| `claim` | uuid null; `claimed_until` timestamptz null |
| `snapshot` | jsonb: what the mail needs if the booking or account is gone; emptied to `{}` once the row is sent, failed or expired |
| `sent_at` | timestamptz null; `created_at` timestamptz |

`unique (booking_id, kind, recipient, sequence, nth)`: two reminders differ in `nth`, each code send has its own `nth`,
and every write that would repeat a key resets the existing row instead of inserting a second one:

- the owner's and the team's resend (§12);
- "Korrigieren" (§8): the existing `confirmation` (or `request_received`) row goes back to `queued` with attempts 0, a
  new claim and its snapshot rebuilt for the new address;
- rows without a booking (`booking_id` null) never collide on this key, because Postgres treats nulls as distinct;
  `dedupe_key` makes a retried send of the same limit row a no-op instead.

pgTAP covers each: a correction raises no 23505 and leaves one confirmation row; the second and third link resends of a
day insert two rows; the deletion trigger's row carries `sequence + 1` in the row and its snapshot.

**`booking_dpa_versions`** (`version` text pk, `published_at` timestamptz): one row per AVV text, written by the
migration that ships that text (the bookings migration writes the first). §17's grace reads it.

**`booking_dpa_acceptances`** (`profile_id`, `version`, `accepted_at`, `name` and `address` of the legal notice at that
moment; `20270101100000_booking_ready.sql`): one row per account and version, written by `booking_dpa_accept`. It only
grows: no role, the server included, may insert, update or delete. A name or an address the notice did not have yet comes
with the save that completes the notice, on any screen (the trigger `booking_dpa_name` on `sites`), or with the next
acceptance of the same version. The first time and every word that stands are kept. The owner (RLS) and the server read it;
the rows go with the account (§17).

**`booking_agreements`** and **`booking_withdrawals`** (since 2026-12-25, `20270103100000_booking_withdrawal.sql`, [0143](0143-withdrawal-for-appointments.md)):
what a paid booking agreed, and every declaration of withdrawal. Both outlive the booking and go after 13 months. Only the
server reads the tables; the creator reads the own rows through `my_booking_agreements()` and `my_booking_withdrawals()`.

**Service-only tables** (RLS on, no policy): `booking_limits` (`key` text, `profile_id` uuid null, `scope`, `at`; purged
daily) and `booking_heartbeat` (`job` text pk, `last_run_at`, `last_ok_at`).

**Slice 7:** `public.connections` (ARCHITECTURE §4; `provider` `ics` now, `google` and `microsoft` in wave 2; `label`,
`vault_secret_id`, `state` `ok` \| `stale` \| `broken`, `last_read_at` (the last attempt), `last_ok_at`, `reread` (a save
asks for another read, §13), `reading_since` (since when Linkyo tries again after a pause, §13), `last_error` code,
`etag`, at most 3 `ics` rows per account) and `booking_busy`
(`profile_id`, `connection_id` on delete cascade, `span` tstzrange, `synced_at`; start and end only, never a title).

**RLS.** Owners `select` their own rows of settings, places, services, options, hours, overrides, time off, holiday
overrides, bookings and booking events (`profile_id = auth.uid()`). Notifications and connections are read through
owner functions only (`my_booking_notifications`, `my_booking_calendars`), which never return a snapshot or a Vault id.
No client insert, update or delete anywhere. Column grants keep code hashes out of the owner's reads: `authenticated`
may not select `booking_settings.notify_code_*` or `bookings.hold_code_*` (a 6-digit code's hash is guessed in
milliseconds). The team reads through `admin_*` functions only (§15). Anonymous visitors read nothing directly.

### 4. Functions

| Caller | Function | What it does |
|---|---|---|
| anon | `public_page_extras(handle, stale_days)` | One statement: resolves `profile_id` from `profiles.username = lower(trim(handle))` and calls `public_page(handle)` once (`public_page()` returns only `{page, theme, legal, updatedAt}`, no profile id, `20261204100000_manual_publishing.sql:247-276`). Null page → `{ feeds: null, offer: null, hours: null }`. Otherwise the event feeds exactly as `public_event_feeds` returns them (pause read from the shown page, `event_feeds.sql:161-180`), the offer from `booking_offer_for(profile_id, page)`, and `hours` (below). Called by `loadPublicPage` (`features/creator/public-page.ts:234-237`) **only while the flag is on**; with the flag off it calls `public_event_feeds` as today. When the call answers PGRST202 (a database that has migration 19, `event_feeds`, but not the bookings migration: exactly the state after go-live step O.6), it falls back to `public_event_feeds` and no offer, because `readFeeds` turns every error into no feeds (`:216-227`) and would otherwise silently drop every tour date. Two RPCs per render, as today. |
| anon | `booking_offer(handle)` | The flow's read: the same resolution and `public_page()` call and `booking_offer_for`, without feeds. |
| internal | `booking_offer_for(profile_id uuid, shown jsonb)` | Never granted. Null when `shown` is null (an unpublished, unconfirmed, un-onboarded, suspended or unpublished-by-the-team page, `manual_publishing.sql:290-296`), and null unless: the shown page is not paused; no active `hide_block` on the target `profile.bookings` (§15); `enabled`; `legal_is_complete` on the live legal notice; an accepted AVV (§17's rule over `booking_dpa_versions`); `health_answer = 'no'`; at least one active service with an option at an existing place. Otherwise: display name, avatar key, time zone, services with options, places (never a video link; whether the creator sends it), rules (notice, window, cut-off, policy, payment note), fields, approval per option (place, then service, then settings), `page_action`, `hours`, and the legal notice's name, address and e-mail for §17's notice. pgTAP: a handle whose `public_page()` is null gets no offer even with `enabled = true` and everything else in place. |
| (in both reads) | `hours` | The weekly hours merged into ranges in the account's zone, without date overrides ("Mo–Sa 9–13 und 14–20"): not personal and not live. Returned beside the offer, also when the offer is null for a reason of the account's own (switched off, AVV lapsed, legal notice incomplete, health "Ja"), so a booking block with `hours: true` keeps showing the hours (§7). Null when the page is not public or the `profile.bookings` target is hidden. |
| service | `booking_availability(handle, from_day, to_day, except_booking)` | For the engine: hours, overrides, time off, holiday region and overrides, active bookings with their buffers and travel times (minus `except_booking`), busy spans, counts per local day; at most 31 days. |
| service | `booking_create(input jsonb)` | §5. Returns `{ id, reference, status, token_version, claim, notifications }`; the route derives the manage token from id and version and returns it in the JSON body only. |
| service | `booking_status(handle, key)` | `{ status, mail }` for the account named by `handle` and the booking with that idempotency key; `mail` is `queued`, `accepted` or `failed` for the visitor's first-send row (confirmation, request or code), never an address or a provider id; no receipt (§8). |
| service | `booking_code(booking_id, action, hold_code_hash)` | `confirm` (5 tries in total; moves the hold on as §5 says), `resend` (at most 3), `extend` (once, +10 minutes). |
| service | `booking_id_by_reference(reference)`, `booking_token_version(id)` | `{ id, token_version }` and `token_version` only, for the code form and the token check; the route derives the expected manage code or mac itself and compares in constant time (§9). |
| service | `booking_for_manage(booking_id, token_version)` | The visitor's own booking for the manage page (no HMAC, no limits data), called only after the route verified the token or code; a version that moved on answers nothing. |
| service | `booking_visitor_cancel(booking_id, token_version, reason, key)`, `booking_visitor_reschedule(booking_id, token_version, starts_at, option_id, key, request_hash)`, `booking_visitor_forget(booking_id, token_version)`, `booking_email_correct(booking_id, token_version, new_email, email_hmac, global_hmac)`, `booking_link_resend(handle, email_hmac)` | §8, §9. The correction takes both HMACs of the new address, computed in the route (the subkeys live only in Vercel), replaces `email_hmac`, and runs the global per-address cap and the per-account limits on the new address; pgTAP: after a correction the link resend for the old address's HMAC finds nothing. |
| authenticated | `booking_settings_save(patch, expected_revision)`, `booking_places_save(list, …)`, `booking_services_save(list, …)` (with options), `booking_hours_save(week, …)`, `booking_overrides_save(day, ranges)`, `booking_time_off_save(row)`, `booking_time_off_delete(id)`, `booking_holiday_override_save(day, open)`, `booking_dpa_accept(version)`, `booking_health_answer(answer)`, `booking_notify_email_confirm(code)`, `booking_feed_rotate()`, `booking_feed_stop()` (slice 7) | Owner writes that send nothing; each checks `auth.uid()` and `is_active()`, validates, bumps `revision` and returns it. |
| service, through `POST /api/bookings/owner` | `booking_owner_add(account, input)` (the input carries `email_hmac`, `global_hmac` and `override`), `booking_owner_move(account, booking, starts_at, option_id, key, override, hash)`, `booking_owner_cancel(account, booking, message)`, `booking_owner_decide(account, booking, accept, message)`, `booking_owner_resend(account, notification_id)`, `booking_notify_email_start(account, email, global_hmac)` | Owner writes that send mail, granted to the service role only (review of B2 and B3, `20261220120000_booking_review.sql`; they were granted to `authenticated` before, so a signed-in account could call them from the browser with an HMAC of its choosing). The dashboard calls them only through the route, which checks the user (`requireUser`), passes the account's id first and computes both HMACs of an address; `booking_owner_of(account)` refuses an account that is not active (`linkyo:forbidden`). They insert their first-send rows **unclaimed** and return the row ids; the route claims those ids through the service-only `booking_notifications_claim_ids(ids, lease_seconds)` and sends them in `after()`. `booking_owner_add` refuses an e-mail without both HMACs and keeps the global one on the booking (`bookings.email_global_hmac`, never granted to a client, purged with the personal fields), so every mail of the owner to a visitor (add, move, cancel, decide, resend) and every notification-address code counts against the address's cap across Linkyo (`email_global_day`): over it a move, cancel or decision stands without its mail (`mailed: false`), a resend or a code is refused (`linkyo:limit`, detail `email`). A booking's e-mails are resent at most 3 times a Berlin day (`owner_resends_booking_day`, detail `resend`). |
| authenticated | `booking_owner_no_show`, `booking_owner_forget(id, all_of_visitor)`, `my_bookings_state()`, `my_bookings(filter, query, from, to, cursor)`, `my_booking(id)` (with its events), `my_booking_notifications(id)`, `my_booking_stats(from, to)`, `my_booking_export()` | §14. |
| authenticated | `booking_calendar_add(url, label)`, `booking_calendar_remove(id)`, `my_booking_calendars()`, `my_booking_busy(from_at, to_at)` (at most 31 days, for the week view) | Slice 7 (§13). None of them ever returns a calendar's address. |
| service | `booking_calendars_claim(max_rows, lease_seconds, min_age_seconds, handle, connection, account)`, `booking_calendar_store(connection, claim, spans, …)`, `booking_calendar_not_modified(connection, claim)`, `booking_calendar_failed(connection, claim, code, permanent)`, `booking_feed(token_hash)` | Slice 7 (§13): one read of a calendar under one claim, and what the feed holds. The claim alone hands out a calendar's address, to the server. |
| service | `booking_notifications_claim(max, lease_seconds, reminders_on)`, `booking_notifications_claim_ids(ids, lease_seconds)`, `booking_notification_done(id, claim, outcome, provider_id, error_code, permanent)`, `booking_notification_delivery(provider_id, delivery)`, `booking_heartbeat_beat(job, ok)` | §12. |
| cron | `bookings_tick()`, `booking_purge()`, `worker_call(job)` | §12, §17. `worker_call` is executable by its owner only. |
| service | `booking_cancel_all_future(profile_id, reason)` | Team decisions (§15) and the deletion trigger (§17); rows unclaimed, sent by the job. |
| team | `admin_bookings_summary(days)`, `admin_booking(ref)`, `admin_booking_contact(ref, reason)`, `admin_booking_resend(ref, notification_id)`, `admin_booking_cancel(ref, reason)`, `admin_booking_find(email)` | §15; contact, cancel and find need a fresh second factor. Resend and cancel are called through `POST /api/admin/bookings` with the user's JWT (so aal2 stays checked in SQL) and are sent like the owner's. `admin_booking_find` compares `visitor_email = lower(trim($1))` (citext; the address is stored in clear, and `email_hmac`'s per-account subkey exists only in Vercel, so no cross-account HMAC search is possible) and returns references with masked data, audited. |

*Since 2026-12-25* ([0143](0143-withdrawal-for-appointments.md)): `booking_withdraw(input)` for the server takes a declaration of withdrawal;
`my_booking_withdrawals()`, `my_booking_agreements(booking)` and `booking_withdrawal_done(withdrawal, done)` are the
creator's. `booking_create` takes `agreed` and `early_text` with a paid booking and answers `linkyo:changed` (409) when what
the page showed is not what is offered now. `public_page_extras` answers a word more, `withdraw`. The offer is null while
`team_settings.bookings_stopped` is on, and holds a paid option only with a telephone number in the legal notice and words on
how to pay.

**Locks never queue for long.** Every function that locks `booking_settings` declares `set lock_timeout = '3s'`. A
burst on one popular account then fails fast with 55P03 instead of holding PostgREST and pooler connections until
every RPC of the site stalls, `public_page` renders included; the route answers 503 `busy_retry` with `Retry-After: 2`
(§5's map), and the island retries with the same idempotency key.

### 5. No double booking

`booking_create` does, in order, in one transaction:

1. Resolves `profile_id` from `profiles.username = lower(trim(handle))` and runs `select … from booking_settings where
   profile_id = … for update` (serialises every booking write of one account, as `event_feed_connect` locks the profile
   row, `event_feeds.sql:212`), under `lock_timeout = '3s'` (§4).
2. `t := clock_timestamp()`. `now()` is the transaction's start, read before the lock wait; every check below uses `t`,
   so a request that queued behind another is never judged on an earlier time.
3. **Idempotency.** A row with `(profile_id, idempotency_key)` and the same `request_hash` is returned as it is (same
   status, same answer, no new e-mail). The same key with another hash raises `key_reuse`.
4. Expires the account's `pending_code` and `requested` rows whose `expires_at < t` (events written; a lapsed request
   gets its `declined` mail).
5. **The gate:** `booking_offer_for(profile_id, public_page(handle))` is not null, with the `profile_id` of the row
   locked in step 1.
6. **The option:** the service is active, the option belongs to it and its place exists; duration, place and price
   come from the rows, never from the client.
7. **`booking_slot_allowed(profile, option, starts_at, t, except_booking)`:** inside the hours or the date's override
   (§6's integer rule); not in time off, a computed holiday (minus opened ones, plus closed partial ones) or a busy span;
   `t + notice ≤ starts_at ≤ t + window`; the local day's cap; and the buffers. With `before(X) = buffer_before +
   travel_before` and `after(X) = buffer_after + travel_after`, two bookings A and B are valid only when
   `B.starts_at ≥ A.ends_at + greatest(after(A), before(B))` or the same with A and B swapped. A busy span from the
   creator's calendar counts as a booking with no buffers of its own, so the new booking's buffers and travel time apply
   against it.
8. **Limits** (§10): the answer is `ok`, `escalate` or a refusal (only the global per-address cap, the open holds per IP
   key and the open holds per account).
9. **Status:** `escalate`, or a form filled faster than the soft signal allows (§10), gives `pending_code` (expires
   `t + 10 min`). Otherwise the option's approval (its place's, else its service's, else the settings') decides:
   `manual` gives `requested`, expiring at `least(t + 24 h, starts_at − 30 min)`; when that is less than 15 minutes
   after `t` the request is refused with `notice`. Otherwise `confirmed`.
10. **Insert** with a reference retry: up to five attempts when the unique violation names `bookings_reference_key`;
    any other 23505 re-raises; 23P01 maps to `taken` (under the lock step 7 answers first; pgTAP proves the constraint
    by inserting directly, §25).
11. Writes the `created` event and the outbox rows. First sends are inserted already claimed (`claim`,
    `claimed_until = t + 2 min`) and returned. Reminder rows are written only for a `confirmed` booking (§12).

**A hold's code confirmed.** `booking_code(id, 'confirm', …)` locks the settings row as step 1 does, takes
`t := clock_timestamp()` and moves the `pending_code` booking on by the option's approval at that moment: `auto` →
`confirmed` (confirmation and owner rows, reminder rows); `manual` → `requested` with `expires_at = least(t + 24 h,
starts_at − 30 min)` computed now (request and owner-request rows), or, when that is under 15 minutes after `t`,
`expired` with the answer `notice` (the visitor sees step 2 with "Diese Zeit ist zu kurzfristig" and every choice kept).
pgTAP covers all three.

**Moves.** `booking_visitor_reschedule` and `booking_owner_move` run the same steps with `except_booking` = the booking
itself, so a move of 15 minutes is never refused for overlapping its own old time. A move to the same `starts_at` and
option is a no-op (no event, no e-mail, the current state returned). The key is stored in `booking_events` with its
request hash: a retry after a lost answer returns the first result; a reused key with another payload raises
`key_reuse`. Every real move bumps `sequence`, supersedes the old reminders and writes new ones; only the visitor's
moves count in `reschedules` (against `reschedule_max`), so the creator's moves never lock the visitor out (pgTAP: three
owner moves leave the visitor's three).

**The owner's own entries.** A creator who takes a phone booking for in 30 minutes, outside their online hours or
beyond the window must be able to record it. For `source = 'owner'` (`booking_owner_add`, and `booking_owner_move` on
any booking) only the overlap constraint and the buffers are hard. Notice, window, the daily cap, outside the hours or
overrides, time off, holidays and busy spans come back as warnings (`warnings: ['notice', 'hours', …]`) unless the call
carries `override = true`; the sheet shows them ("Außerhalb deiner Zeiten · trotzdem eintragen") and resends with
`override`. A booking saved outside the hours gets `flagged = true`. pgTAP: an owner add 30 minutes ahead outside the
hours answers the warnings, then succeeds with `override`; an overlap still raises `taken`.

**The tick and the owner's decision cannot both win.** `bookings_tick()` takes `requested` rows past `expires_at` with
`for update skip locked`; `booking_owner_decide` updates `where id = $1 and status = 'requested' and expires_at >
clock_timestamp()` and checks the row count. Zero rows answer the owner "Die Anfrage ist inzwischen abgelaufen", and
the visitor gets exactly one e-mail. pgTAP runs in one session and one transaction, so it proves only the two orders
in sequence (tick first: decide changes 0 rows; decide first: the tick skips the row). The race itself is a Node
`@real` test on the local stack with two direct database connections: each opens a transaction, one runs the tick and
the other the decision, each holds its transaction open with `pg_sleep(2)` before commit, in both orders; afterwards
exactly one status change, one `booking_events` row and one visitor notification exist (§25).

**Answers** (one map for the flow, the manage page and the owner's move):

| SQL code | HTTP | The visitor sees |
|---|---|---|
| `taken`, `busy`, `closed`, `cap` | 409 with the code | Step 2 with every choice kept: "Diese Zeit ist nicht mehr frei" and the three nearest free times |
| `notice` | 409 | The same, worded "Diese Zeit ist zu kurzfristig" |
| `window` | 409 | The same, worded "So weit im Voraus ist noch nichts buchbar" |
| `service`, `option` | 410 | Step 1 (or step 2) with "Diese Leistung gibt es so nicht mehr" |
| `unavailable` | 423 | "Buchungen sind gerade nicht möglich", the creator's contact ways and the way back to the page |
| page not public | 404 | The creator not-found page |
| `limit` | 429 with `Retry-After` | A localised wait, "Bestätige zuerst deinen Code" for open holds per IP key, or "Gerade sind viele Reservierungen offen · versuch es in ein paar Minuten noch einmal" for the account's open holds |
| `key_reuse` | 422 | "Bitte sende das Formular noch einmal": the island makes a new key; a form POST without JavaScript re-renders step 3 with the submitted fields and a fresh key, so Back, an edit and a resubmit never loop (a no-JS e2e) |
| 55P03 (`lock_timeout`) | 503 `busy_retry` with `Retry-After: 2` | Nothing new: the island waits and retries with the same key; without JavaScript, step 3 again with the fields kept and "Bitte noch einmal senden" |
| result unknown (network) | — | The island retries with the same key, then asks `POST /api/bookings/<username>/status` (the key in the JSON body, never in an address, so it reaches no request log) before saying anything |

Group bookings (several seats per time) are not in this ADR: they need a session model and change the constraint.

### 6. Slots, time zones and holidays

- **The engine.** `features/bookings/slots.ts` is pure (no I/O): input = the offer, the availability rows, an option,
  the account's zone, `now`, a date range and an optional `except_booking`; output = UTC instants per creator-local day,
  grouped morning (before 12:00), afternoon (12–17) and evening (from 17). Step: `slot_step_minutes`, else the duration.
- **Wall time to instant** only in TypeScript (`lib/time/zoned.ts`, plan B1 item 1; Intl, two offset passes, no
  library). A candidate that does not format back to the same wall time lies in a spring-forward gap and is dropped; on
  the fall-back day both instants exist and each is labelled with its offset.
- **The SQL check uses integers.** From `starts_at` it takes the local date and the minute of the day in the account's
  zone (`(starts_at at time zone tz)::date`, `extract(hour) * 60 + extract(minute)`), and computes
  `end_minute := start_minute + extract(epoch from ends_at − starts_at) / 60` instead of reading the end's wall clock.
  It requires `end_minute ≤ 1440` and a range of that date with `range.start ≤ start_minute` and
  `end_minute ≤ range.end`. A 23:30 start of 60 minutes gives 1470 and fails against hours that end at 24:00; a slot
  ending exactly at 24:00 gives 1440 and passes. Reading the end's wall clock would refuse valid slots on the fall-back
  day: Europe/Berlin 2027-10-31 02:30 CEST + 60 minutes ends at 02:30 CET (150 against 150), and 02:00 CEST + 60 at
  02:00 CET (120 against 120). The TypeScript engine computes exactly the same (start wall minute plus elapsed
  minutes), and both fall-back cases are fixtures. Gap detection never happens in SQL: an instant cannot lie in a
  gap.
- **Stored zone names are canonical.** Node 22's ICU still answers legacy ids for some zones (checked with Node 22.23,
  ICU 78.3, tzdata 2026e: `Europe/Kiev`, `Asia/Calcutta`, `America/Godthab`, `Pacific/Enderbury` for `Europe/Kyiv`,
  `Asia/Kolkata`, `America/Nuuk`, `Pacific/Kanton`). `features/bookings/zones.ts` maps them to the IANA primary names
  before anything is saved; the save function checks `pg_timezone_names`; comparisons always use offsets, never names.
- **Runtime parity.** Node's tzdata (Vercel) and Postgres's (Supabase) can differ for zones whose rules changed lately
  (Mexico 2022, Greenland 2023, Kazakhstan and Paraguay 2024). `booking_zone_offsets(zone, from, days)` lists a zone's
  transitions in SQL; `scripts/check-zone-parity.mjs` compares them with Node's for every offered zone over the next
  400 days. It runs in CI against the local stack, in the launch check against the hosted project (read-only), and
  daily inside the bookings job for the zones in use; a mismatch turns the team's System card red (§15).
- **The visitor's zone** is read in the browser and sent with the booking. The server validates it
  (`Intl.DateTimeFormat` inside try/catch, then `pg_timezone_names`) and canonicalises it; an unknown zone becomes null
  and the visitor's e-mails use the creator's zone and name it. No outbox row can fail on a zone.
- **Zone labels.** Never abbreviations (Arabic renders `GMT+1` as "غرينتش+1"): `timeZoneName: "longGeneric"` plus the
  offset, "Mitteleuropäische Zeit (UTC+1)", "توقيت الخليج (UTC+4)". Intl has no display names for zones, so
  `features/bookings/zone-names.ts` holds about 80 common zones with de, en and ar city names and the country code
  (`Asia/Dubai`: Dubai / Dubai / دبي). The zone Combobox searches city, country, long name and id through the command
  palette's `normalizeQuery` and `filterCommands` (`features/app/command-palette.tsx:38`, `:50`, moved into the kit
  with the Combobox in P4) with Arabic folding; other zones are found by id and long name.
- **The zone line in step 2** appears only when it says something: when the visitor's browser zone differs from the
  account's, or the option is video or phone (where people book across zones). It names the zone, never a city as if
  it were the creator's ("Zeiten in Mitteleuropäischer Zeit (UTC+1)"; a Hamburg salon must not tell Hamburg visitors
  "Zeiten in Berlin"). Most bookings are local, and they see no line. When the visitor's zone differs, the chosen time
  also shows "= 03:00 in New York (UTC−5)", and phone and video options offer "In meiner Zeitzone anzeigen"
  (`&tz=visitor`); the creator's zone stays the default, as the owner asked. Without JavaScript the browser zone is
  unknown, so the line shows for video and phone only.
- **Formatters are pinned.** Every formatter uses `<lang>-u-ca-gregory-nu-latn` (Node 22 resolves `ar-SA` to the
  Gregorian calendar, browsers have answered `islamic-umalqura`; the pin settles it). Hour cycle: `h23` for de and ar;
  for en by the visitor's region (the island reads `navigator.language`; without JavaScript the dynamic route reads the
  region from `Accept-Language`): `en-US` gets `h12`, every other region `h23`.
- **Week start** comes from `Intl.Locale#getWeekInfo()` (or `weekInfo`), with a small region table where an engine has
  neither: Monday for de, Saturday for ar-EG, Monday for ar-AE (whose weekend is Saturday and Sunday). It orders both
  the strip and the month grid.
- **Holidays are computed, never inserted.** `features/bookings/holidays.ts` and the immutable SQL function
  `booking_holidays(region, from_day, to_day)` compute each German state's public holidays from fixed dates and the
  Easter computus, for any year, at slot time. Next year's holidays therefore appear by themselves. Statewide holidays
  are closed by default and can be opened per date (`booking_holiday_overrides.open = true`). Holidays that apply only
  in parts of a state (Fronleichnam in parts of Saxony and Thuringia, Mariä Himmelfahrt in Bavaria's Catholic-majority
  municipalities, Augsburg's Hohes Friedensfest) are not closed by default; Zeiten lists each one for the coming 12
  months with "Hier geschlossen?". Regions outside Germany have no computed holidays in wave 1 (Austria and Switzerland
  later); time off covers them. When the account's country is not Germany (the country of its zone in `zone-names.ts`,
  else the legal notice's), Zeiten and the setup hide the Bundesland field and say "Feiertage für <Land> berechnen wir
  noch nicht · freie Tage unter Abwesenheit eintragen" with a link to time off; screenshot in ar (Asia/Dubai) and en
  (Africa/Cairo). A fixture of 2026–2035 for all 16 states, generated by the TypeScript side, is checked
  against the SQL side in pgTAP.
- **The default week** is asked on the first hours screen with presets "Mo–Fr", "Mo–Sa", "So–Do" and "Eigene",
  preselected from the creator's region: the weekend of `navigator.language`'s region, else the country of the browser's
  zone in `zone-names.ts`, else Mo–Fr; times 9–17.
- **Changing the zone or the hours never moves or cancels a booking.** Bookings outside the new hours get
  `flagged = true` and the badge "Außerhalb deiner Zeiten".
- **Fixtures** (`features/bookings/__fixtures__/zones.json` and `holidays.json`, read by vitest and turned into pgTAP
  rows by `scripts/bookings-fixtures.mjs`): Europe/Berlin on 2027-03-28 and 2027-10-31 (02:00 CEST + 60 minutes: start 120,
  end 180, allowed against hours 0–24 and 2–3; 02:30 CEST + 60: 150 and 210, allowed against 0–24, refused against
  2–3), Africa/Cairo (midnight change),
  Asia/Kolkata (+05:30), Australia/Lord_Howe (30-minute DST), America/Sao_Paulo (no DST since 2019), America/Nuuk and
  Asia/Almaty (recent rule changes), Europe/Kyiv under both names, 29 Feb 2028, the year boundary, a slot ending at
  24:00, a slot crossing midnight, holidays in the following year, and a visitor in America/New_York.

### 7. On the creator page: the block and the derived action

- **The block** (`packages/blocks/src/schema.ts`): `{ type: "booking", title?: string ≤ 80, services?: uuid[] ≤ 12
  (absent = all active), hours?: boolean }`. It is content and waits for "Veröffentlichen" under manual publishing.
- **Rows** use the EventRow anatomy (`poster/events.tsx:27-61`; Poster's files are under
  `features/directions/poster/`): a duration chip in the display face where the date chip stands, the title
  (line-clamp-2), a muted line built from the options ("ab 39 € · Studio oder Hausbesuch") on its own line, and the
  accent circle with `icons.booking` labelled "Termin wählen". The row links to `?service=<id>`; a service with one
  option links straight to step 2 with the option set. Surfaces come from the template (`surface`,
  `rounded-creator-card`); canvas templates lay rows in two columns and `booking` joins `CANVAS_MEDIA`
  (`poster/desk.ts:46`). Gallery, Stage and Mosaic draw it through their generic row fallback; Laufbahn draws it after
  its server-component move (prerequisite P5).
- **Hours, without a new dependency.** With `hours: true` the block draws the week from §4's `hours` ("Mo–Sa 9–13 und
  14–20", ranges merged, in the creator's zone). Bookable hours are not always opening hours (Moritz books 30-minute
  video calls inside "Mo bis Fr, 9 bis 18 Uhr", `catalog-e.ts:98`), so the free-text hours block stays (the `hours`
  starter becomes a header and text block, `features/app/kinds.ts:333-334`). Setup and Zeiten ask "Sind deine
  Buchungszeiten deine Öffnungszeiten?" (default "Nein" for every kind, `shop` included); only a "Ja" offers to replace
  the free-text block, and it records the answer (`booking_settings.hours_are_opening`, boolean default false).
  When the offer is null for a reason of the account's own (switched off, AVV lapsed, legal notice incomplete, health
  "Ja"), §4 still returns `hours`, and a booking block with `hours: true` renders as a plain hours list without rows or
  action, so a salon that replaced its text never loses its opening hours (e2e: offer null, hours still visible). Plan
  item D4.3's status pill uses these hours only when `hours_are_opening` is true and the account has a studio place, and
  it computes "Jetzt geöffnet" in the browser, never in cached HTML (today the pill is always green,
  `poster/laufbahn-hero.tsx:133-140`).
- **Built (programme D4.3, 2026-12-23).** The line stands in the booking block, above the week, and Laufbahn's status dot is white:
  its owner writes the status in their own words, which may as well say "not before May".
  - **Three yeses and a page that shows it:** the owner's answer (`hours_are_opening`), a studio, "Zeiten zeigen" in the block, and
    such a block on the page a visitor sees. Without the last one the database hands the days to nobody
    (`booking_hours_for`, `20261227100000_booking_opening.sql`).
  - **From the real days,** not the week: `hours.opening` holds the next 14 days in the studio's zone
    (`booking_opening_days()`), each with the weekday's hours or the date's own, without holidays, days off and hours off, safe
    against the change of clocks. `readOpening` (`features/bookings/opening.ts`) reads them strictly; anything odd means no line.
  - **In the cached page** stand resting words that are always true ("Das sind auch die Öffnungszeiten"). A few lines of inline
    script, only on a page that has the days, write "Jetzt geöffnet · bis 13:00", "Öffnet heute 14:00" or "Öffnet Mo 09:00" on the
    studio's clock, again every half minute. Nothing moves, no bundle grows, and without JavaScript the resting words stay.
  - **A change is on the page at once.** Saving hours, days with other hours, time off, holidays, places or the answer drops the
    page's cached copy (`saveOpening()` in `features/app/bookings/real-client.ts`); without it the first visitor after a day
    off still read "Jetzt geöffnet".
  - **Holidays need a Bundesland.** Without one, and outside Germany, no holiday closes a day, for bookings and for this line alike.
    Setup and Zeiten say so beside the question, and that a closed holiday is entered as time off.
  - **Known limit:** the line trusts the visitor's device for the time. A clock that is wrong makes the line wrong.
- **Nothing live in cached HTML**: no "next free: today 14:00" (cached pages would lie for up to 60 s and at the day
  turn). The section rises without `poster-reveal`'s opacity keyframes.
- **Never** on concept pages (real people), project pages or the media kit.
- **The derived action** (`withBookingOffer(page, offer, ctx)`, pure, in `@linkyo/blocks/booking`, a subpath export with
  no Zod value import), applied in `loadPublicPage` after `public_page_extras`:
  - **No offer** (off, paused, gate open, hidden, page not public): booking blocks are dropped, except that one with
    `hours: true` keeps its hours list while `hours` is not null (above); links whose address is
    the account's own booking route (`/<username>/termin` on Linkyo or a custom domain, absolute or relative, any query)
    are dropped; a `barAction` that named a dropped link is unset, so the bar falls back as it does when unset
    (`packages/blocks/src/project.ts:397-411`); a contact block whose primary `calendar` kind points there falls back to
    its next kind. A page without any of these comes out byte-equal (test).
  - **An offer, `page_action` on, and no own link to the booking route:** a transient link "Termin buchen" (key
    `booking-action`, `icons.booking`, bar label "Buchen") is put first among the top section's links when that section
    holds fewer than `HERO_LINKS` (3, `poster/desk.ts:30`) links; with a full section it is only the bar action. An
    unset `barAction` becomes it. Nothing is written to the document.
  - **The creator sees what visitors see.** The editor preview, `PhonePreview` and the Design preview draw the page
    through the same `withBookingOffer` with the account's offer (a test compares the preview's links with the public
    render's). Switching bookings on shows a one-time notice: "Auf deiner Seite erscheint „Termin buchen" oben und in
    der Leiste · Ändern", whose link opens the "Auf meiner Seite zeigen" switch (`page_action`); without it the bar of
    every creator with an unset `barAction` would change silently.
  - **One booking entry per kind on a page:** the hero action (derived or the creator's own link) or the block's foot
    action "Alle freien Termine", never both; the block's rows; the compact bar.
- **Under manual publishing** the derived action is live data: it appears and disappears with the offer, without
  "Veröffentlichen". So both lists of what applies at once name it: "Buchungsbutton" / "booking button" / "زر الحجز"
  joins `app.publishing.setting.always` and `app.publishing.sheet.always` (`messages/de.json` "Sofort gelten immer:
  Pause, Suchmaschinen, …") in de, en and ar. The block is content: the switch row says "Der Buchungsblock erscheint
  nach dem Veröffentlichen" and offers "Jetzt veröffentlichen" while the published copy lacks it.
- **Freshness.** Every save that changes the offer (switch, pause, services, gate) calls the creator revalidation
  (`features/creator/revalidate.ts:41`), so the action follows within one request instead of the ISR minute; a visitor
  who still taps a stale action reaches §8's unavailable state, which offers the creator's contact ways and the way
  back.

### 8. The visitor flow

**The route** `/b/[key]` (reached as `/<username>/termin`): dynamic, `noindex`, `Cache-Control: private, no-store`, an
enforced CSP (§17), no cookie, no `localStorage`/`sessionStorage`, nothing third-party, no beacon (`data-uncounted`, as
the media kit). It is drawn in the creator's look: the page wrapper takes the creator's `themeStyle` (the layout reads no
data). A top bar holds the creator's avatar and name (back to the page) and the language switch (§2); the foot holds the
creator's legal notice link, "Datenschutz" and "Melden" (ADR 0092). **None of the creator page's foot bars render here:
no dock, no privacy bar, no desktop QR panel.** State lives in the address (`?service=&place=&minutes=&day=&start=
&lang=`), one history entry per step, so Back keeps choices.

**Progress** is always an `<ol>` of three steps with `aria-current="step"`, labels only: "Leistung · Zeit · Angaben" /
"Service · Time · Details" / "الخدمة · الوقت · بياناتك" (§1). The chosen service is a separate summary line under the
progress (title, line-clamp-2, then "Ändern"), never inside the `<ol>`: titles run to 80 characters ("Brasilianische
Lymphdrainage …"), and three labels plus a title plus "Ändern" would wrap to four lines at 360 px and mix directions in
Arabic. When step 1 is skipped (one service, or `?service=`), step 1 shows as done; the steps are never renumbered.

1. **Leistung.** A list of link cards (kit `Card` with `interactive`, creator tone), one tap each: title, durations as
   text ("30 oder 60 Min."), price ("ab 39 €", "kostenlos", "Preis auf Anfrage"), the places as icon plus word. Each
   card links to `?service=<id>` (and, with one option, straight on with `place` and `minutes`), with and without
   JavaScript; back on step 1 the chosen card carries `aria-current="true"` and a check glyph. No radio group: a radio
   group would need a "Weiter", and a link needs none. No control inside a card.
2. **Zeit.**
   - At the top, only when needed: "Wo?" and "Dauer", each a compact one-line row in the look of kit `Segmented`, built
     from links (`?place=`, `?minutes=`, the current one with `aria-current="true"` and a check glyph), so they work
     without JavaScript and keep the first times high on a phone. A visit shows its area and "Anfahrt wird eingeplant",
     and, under manual approval, "<Name> bestätigt Hausbesuche nach deiner Anfrage". Changing either keeps the day.
     Acceptance: with Chili's fixture (Wo plus Dauer) the first time is visible at 360×640 without scrolling. With a
     price the line on how to pay stands above it (§ 312j (1) BGB, [0143](0143-withdrawal-for-appointments.md)); without that line the same holds.
   - **One date control per width.** Below 360 px: a row with the week arrows and the month label, then five day
     columns. From 360 px: the same row above seven columns with 0–2 px gaps (at 360 the 328 px between 16 px gutters
     hold seven 45 px columns with 2 px gaps), each at least 44 px tall. Weekdays use `weekday: "short"` in de and en
     ("Mo", "Mon") and `"narrow"` in ar: Intl's Arabic short weekday is the full name ("الاثنين", checked with Node 22),
     which does not fit 45 px; narrow gives "ن". Both widths have "Datum wählen": with JavaScript it opens the kit
     `Calendar` in a sheet, without it it is a link to `?view=month`. A date six weeks out is three taps (open, next
     month, day). From `md`: the month grid beside the times, and no strip.
   - **Day controls are links** with and without JavaScript (the island intercepts the click and keeps the address),
     named like "Montag, 21. Dezember, 6 freie Zeiten"; the chosen day carries `aria-current="date"`. A day without
     times stays visible in `creator-fg-muted` with its date number struck through and an en dash below it (a glyph,
     not colour alone); the word ("ausgebucht", "geschlossen") is in its accessible name, and one legend line under the
     strip says "– ausgebucht oder geschlossen". No word fits under a 45 px day ("محجوز بالكامل" does not). "Nächster
     freier Termin" jumps ahead. The arrows mirror in Arabic.
   - **The month view** (`?view=month`, and from `md`) is a plain `<table>` of the same day links without JavaScript;
     only after hydration does the island add `role=grid` and the roving tabindex of §18.
   - **Times** are a radio group (kit `TimeSlotGroup`, 44 px targets, tabular figures) grouped Vormittag, Nachmittag,
     Abend, with §6's zone line when it applies.
   - **The step-2 bar.** With JavaScript, once a time is chosen, a bar at the bottom "Mi 21. · 10:30 · Weiter" appears in
     place (no slide; §19) on a solid background. Its height is a size token, plus `padding-bottom: env(safe-area-inset-
     bottom)` so it clears the iPhone home indicator, and the step sets `scroll-padding-bottom` to the bar's height so
     the last evening times and every focused time scroll clear of it (WCAG 2.4.11). Without JavaScript the times are a
     GET form with an inline "Weiter".
   - **Nothing free in the whole window:** "Bis 18. Februar ist nichts frei" and the creator's contact ways (call and
     e-mail from the page's contact block or legal notice) instead of a strip of grey days.
   - **The island's slot request fails:** "Zeiten konnten nicht geladen werden · Erneut versuchen" in place; the day
     links keep working without the island.
   - A fixed-height skeleton (creator tone, no pulse under reduced motion) keeps CLS at 0.
3. **Angaben.**
   - The summary directly above the fields: service, place (studio address or visit area), date, time with zone,
     duration, price, the payment line "Bezahlt wird direkt bei <Name>, nicht über Linkyo" plus the creator's
     `payment_note`, and the cancellation terms (policy and cut-off). No "zahlbar vor Ort" for video and phone. The
     policy stands open under "Bedingungen von <Name>", as the creator typed it, above the fields and the button: a fee
     or a condition is read before the booking, never behind something that has to be opened (since 2026-12-25; before,
     a `<details>`).
   - Fields: name (`autocomplete=name`, `dir=auto`), e-mail (`type=email`, `autocomplete=email`, `dir=ltr`), phone when
     switched on (`type=tel`, `autocomplete=tel`, `dir=ltr`), the visit address for a home visit (`autocomplete=
     street-address`, `dir=auto`, "Adresse für den Hausbesuch"), the note when switched on ("Bitte keine
     Gesundheitsangaben"). Hidden: honeypot, signed form start, idempotency key.
   - §17's notice in the creator's name.
   - **The button sits inline after the fields**; step 3 has no sticky bar, so nothing covers a field while the
     keyboard is open (WCAG 2.4.11). Its words follow § 312j(3) BGB (ADR 0066, whose English pattern is checkout's
     "Order with obligation to pay") and the approval mode, released with the other words of the bookings
     ([0142](0142-owner-releases-legal-texts.md)):

| | `approval = auto` | `approval = manual` |
|---|---|---|
| Free | "Termin buchen" / "Book" / "احجز موعدًا" | "Anfrage senden" / "Send request" / "أرسل طلب الحجز" |
| Priced (`fixed`, `from`, `on_request`) | "Zahlungspflichtig buchen" / "Book with obligation to pay" / "احجز مع الالتزام بالدفع" | "Zahlungspflichtig anfragen" / "Request with obligation to pay" / "أرسل طلب الحجز مع الالتزام بالدفع عند التأكيد" |

   - The Arabic request words never start with the order verb: "اطلب مع الالتزام بالدفع" is checkout's
     `checkout.submit` ("Order with obligation to pay"), and "طلب" alone is the product's order (`app.orders.number`
     "الطلب {number}"), so an Arabic visitor would read a binding order. "Payment due" is not used either: it is
     `app.settings.plan.status.pastDue`. A messages test proves no booking string equals a checkout string.
   - *Since 2026-12-25* ([0143](0143-withdrawal-for-appointments.md)): prices are fixed or free. With a price the step also shows the right to
     withdraw with the law's notice and form, how the contract comes about, an unticked box for the early start, and the order
     with its total directly above the button. The offer the visitor read comes back with the form; if it changed meanwhile,
     nothing is booked and the step is drawn again with everything typed. Enter orders nothing that has a price.
   - Field errors sit beside their field (`aria-describedby`); on submit an error summary takes focus.
   - **A stale `?start=`** (Back, a reload, a shared address) is re-checked on render with `booking_slot_allowed`
     (read-only); a time no longer free sends the visitor to step 2 with "Diese Zeit ist nicht mehr frei".

**The code screen** (`pending_code`, §10): "Wir haben dir einen Code an <full address> geschickt", a field with
`autocomplete=one-time-code`, `inputmode=numeric`, paste allowed (WCAG 3.3.8), and the validity as a clock time
("gültig bis 14:32"), never a running countdown. "Mehr Zeit" (+10 minutes, once) keeps focus on itself and announces
the new time politely, then disappears; "Code erneut senden" (at most three times; the 5 tries are kept across sends);
"Andere E-Mail-Adresse" returns to step 3 with the fields kept and releases the hold.

**Success.**

- **Confirmed:** "Gebucht", what, when (the creator's zone, and the visitor's when it differs), where (the studio
  address; for video "Den Videolink findest du in der Bestätigung", or "<Name> schickt dir den Link" when the place has
  none, §3); add to calendar (§13); "Termin ändern oder absagen".
- **The e-mail line** shows the **full address**: "Bestätigung wird an mila.mustermann@gmail.com gesendet". The island
  then asks `POST /api/bookings/<username>/status` (the idempotency key in the body) for up to 30 seconds; its answer
  `{ status, mail }` (§4) changes the line to "… gesendet" once TEM (or locally the capture transport) has accepted the
  mail, or to "konnte nicht gesendet werden" with "Adresse korrigieren". Without JavaScript the view reads the same
  state once when it is rendered, and "Aktualisieren" renders it again. After 2 minutes (`full_until`) a reload shows
  "m•••@g•••".
- **"Falsche Adresse? Korrigieren"**, within 15 minutes and once (`email_corrected`), authorised only by the **manage
  token**, never by anything in an address: the island holds it from its POST answer (JSON body); without JavaScript the
  success view is the answer of the step-3 POST itself (below), and its correction form carries the token in a hidden
  field. The route computes both HMACs of the new address and calls `booking_email_correct` (§4), which runs the global
  per-address cap and the per-account limits on the new address. The new address replaces the old, `email_hmac` follows,
  `token_version` rises (the old link is dead), the existing confirmation row is reset and goes to the new address
  (§3), and the event `email_corrected` is written. e2e: the success address alone, opened in another browser, cannot
  correct.
- **Requested** (approval mode): "Anfrage gesendet, noch nicht bestätigt" and "<Name> antwortet bis <time>"; **no
  calendar links** (they come with the acceptance e-mail).
- **The receipt is for display only.** With JavaScript the island replaces the address with the success view's, which
  carries `?receipt=` (HMAC under the `receipt` subkey over id, expiry 1 hour and `full_until`): it authorises nothing
  and only lets a reload show the status and, until `full_until`, the full address. The manage token never enters an
  address; the status lookup never returns a receipt; the receipt comes only from the create answer. The success view
  sends `Referrer-Policy: no-referrer`.
- "Weiteren Termin buchen" leads back to step 1.

**Without JavaScript** every step works: step 1, the place and duration rows and the days are links, the month is a
table of links, times are a GET form, and step 3 POSTs to the flow's own server action (`app/b/[key]`, the same create
code as `POST /api/bookings/<username>`). It answers the success view itself (200, `no-store`) instead of a 303, so the
manage token can sit in hidden fields ("Termin ändern oder absagen" and "Korrigieren" are forms that POST it) without
entering any address, browser history or request log; a reload re-POSTs with the same idempotency key and gets the same
booking and no second e-mail. A 422 `key_reuse` re-renders step 3 with the submitted fields and a fresh key; a 503
`busy_retry` re-renders step 3 with "Bitte noch einmal senden". **With JavaScript** an island (≤ 12 KB gzip, Intl
only, no Zod, no `@linkyo/blocks` root import) posts the same fields as JSON to `POST /api/bookings/<username>`, fetches
`GET /api/bookings/<username>/slots?option=&from=&days=7` (`no-store`, p95 ≤ 300 ms in fra1) for week changes, moves
focus to each step's `h1`, announces "Schritt 2 von 3" and the slot count politely, and keeps the skeleton's height.

**Taps** are counted as taps excluding text entry (focusing a field and typing count as text entry). Budgets at 390×844
from the creator page's action: at most 6 for a service with one option (the action, a day when the first is not
wanted, a time, "Weiter", the button), at most 8 for Chili's Hausbesuch with 90 minutes (plus the service card, "Hausbesuch" and
"90 Min."). The e2e counts each path separately (§25).

**Other states.** `app/b/[key]/error.tsx` catches a failed render (a database outage) in the default creator tone with
"Erneut versuchen" and the way back to the creator page, where the contact ways are; the product's global error is never
reached. The unavailable state (offer null on a public page) answers 200 with "Buchungen sind gerade nicht möglich", the
creator's contact ways and the way back; the API answers 423. "Schon gebucht? Link erneut senden" in the foot opens a
form with one e-mail field (§9).

**Abuse without captchas** (creator pages load nothing third-party, and WCAG 3.3.8 rules out puzzles): §10.

### 9. The manage page

- `app/[locale]/termin/page.tsx`: a product page (teal), `noindex`, `Referrer-Policy: no-referrer`,
  `Cache-Control: no-store`, an enforced CSP, no cookie, no storage.
- **Chrome:** the checkout's header with only the logo (`app/[locale]/checkout/layout.tsx`), plus the creator's avatar
  and name; the avatar's ring takes the creator's accent (a creator role from their theme, contrast-checked by
  `packages/tokens/src/creator/palette.ts:259-261`). No marketing navigation, no people search and no ThemeSwitch (it
  writes `localStorage`). Dark mode follows the system through the product tokens' `prefers-color-scheme` rule, which
  applies whenever no `data-theme` is set (`packages/tokens/dist/tailwind/theme.css:460-468`).
- **Token: self-locating, never stored.** `<id>.<mac>`: the booking id (22 characters, base64url of the UUID's 16
  bytes) and `mac` = base64url(HMAC-SHA256(the `manage` subkey of `BOOKING_TOKEN_SECRET`, `id:token_version`)), 43
  characters. The route reads the booking's `token_version` by id (the service-only
  `booking_token_version(id)`), recomputes the mac under the current secret and, while `BOOKING_TOKEN_SECRET_PREVIOUS` is set, the
  previous one, and compares both in constant time; then it calls `booking_for_manage(id, token_version)`. Nothing is
  hashed into the table, so a rotated secret changes nothing stored: links in old e-mails verify under the previous
  secret for its 30 days, and every later e-mail (reminder, update) carries a link under the new one that verifies at
  once. (A stored hash could hold only one of the two; a lookup by hash would 404 every new link after a rotation.)
  Raising `token_version` revokes every link of that booking. The page script reads `location.hash` and POSTs it in a
  JSON body (`/api/bookings/manage`). **No GET changes anything** (mail gateways open every link). A wrong token gets a
  generic 404 with equal timing (an unknown id still computes and compares a mac) and an IP-key limit. A unit test
  rotates the secret and opens a link made before and one made after, both for 30 days, and neither after.
- **Without JavaScript, or when a mail gateway loses the fragment** (Defender Safe Links, Proofpoint and Mimecast
  rewrite links; some drop or encode fragments): the page shows a form "Buchungsnummer und Code aus der E-Mail". Every
  e-mail prints the reference (`LY-…`) and a 10-character manage code (Crockford base32 of the `code` subkey's HMAC
  over `id:token_version`, 50 bits). The manage code is never stored (it is not the 6-digit hold code, whose hash is
  `bookings.hold_code_hash`): the route resolves the reference through the service-only `booking_id_by_reference`,
  derives the expected code under the current and the previous secret, compares in constant time and then calls
  `booking_for_manage`. The POST renders the manage view, whose every action is a form carrying both in hidden fields.
  Five wrong codes per reference and IP key in an hour lock it for an hour (`booking_limits`).
- **Language:** the address's locale; the switch keeps the fragment through the island, and without JavaScript leads to
  the code form.
- **Until `cancel_until_minutes` before the start:**
  - **Verschieben** reuses step 2's pieces (product tone) with the current booking pinned above ("Dein Termin: Mi 21.
    Dez., 10:30"), only live times (excluding itself), at most `reschedule_max` of the visitor's own moves (§5); same id
    and UID, `sequence + 1`, reminders rewritten; an idempotency key per attempt.
  - **Absagen** with an optional reason; afterwards "Abgesagt" and "Neuen Termin buchen" (`/<username>/termin`, same
    language).
  - A request can be withdrawn ("Anfrage zurückziehen").
  - *Since 2026-12-25* ([0143](0143-withdrawal-for-appointments.md)): a paid appointment can also be withdrawn from ("Vertrag widerrufen") while the
    time for it runs, after the cut-off too. The form is on this page, `/<lang>/termin?widerruf=<username>`, and needs neither
    link nor code; from here it comes filled in.
- **After the cut-off:** the creator's contact from their legal notice, no buttons. **After the end:** read-only, valid
  until 30 days after the end.
- **"Meine Angaben löschen"** (`booking_visitor_forget`) for a cancelled or past booking: name, e-mail, phone, address,
  note, `cancel_reason`, HMAC and zone set to null; the booking's outbox rows deleted, those of "Link erneut senden" to
  the same address with this creator too, and the counters of earlier days (§10). The counters of the same Berlin day go
  on until the next night's purge, without the booking and without their time: whoever books gets the manage link in the
  answer, so without them anybody could book, cancel, delete and start again with a stranger's address
  (`20270101100000_booking_ready.sql`).
- **"Link erneut senden"** lives in the flow's foot, scoped to that creator (`POST /api/bookings/<username>/link`): one
  e-mail field and always the same answer ("Wenn es Buchungen mit dieser Adresse gibt, kommt gleich eine E-Mail"). It
  sends one e-mail listing that address's upcoming and recent bookings with this creator, each with its manage link and
  code (rebuilt from the derivation). Limits in §10. The manage page's code form links to it ("Link verloren?").
- **`.ics` download** on the success view and the manage page: a form that POSTs the manage token in its body to
  `POST /api/bookings/ics`, which answers the visitor's copy as an attachment (`no-store`). No GET address, so the file,
  whose DESCRIPTION holds the manage link and the reference, is never behind a URL that lands in logs or history, and
  nothing expires under a visitor who keeps a page open. E-mails carry no `.ics` link: the invite is attached (§13).

### 10. Limits and abuse (values in `features/bookings/limits.ts`, mirror-tested against SQL)

| Where | Limit | Beyond it |
|---|---|---|
| Route, per instance (burst brake) | 20 slot reads a minute per address; 10 booking POSTs per address in 10 minutes | 429 |
| Vercel Firewall (ADR 0090's list) | twice the route limits on `/api/bookings/*` | 429 |
| SQL, per IP key and account | 5 bookings a day | `pending_code` |
| SQL, per IP key across Linkyo | 15 bookings a day | `pending_code` |
| SQL, per e-mail and account | 3 upcoming bookings | `pending_code` |
| SQL, per account | 100 bookings a day | `pending_code` |
| SQL, open holds per IP key and account | 3 `pending_code` | 429 "Bestätige zuerst deinen Code" |
| SQL, open holds per account | 5 `pending_code` at once (`MAX_OPEN_HOLDS`) | 429 "Gerade sind viele Reservierungen offen · versuch es in ein paar Minuten noch einmal" |
| SQL, per e-mail across Linkyo | 10 booking e-mails a day | refused (429): protects other people's inboxes |
| Owner-added bookings with an e-mail | 20 e-mails a day per account; 5 for accounts younger than 7 days | added without an e-mail, said so |
| Link resend | 3 per e-mail and account a day; 10 per IP key an hour | the same generic answer, nothing sent |
| Manage code | 5 tries per reference and IP key an hour | locked for an hour |
| Booking (hold) code | 6 digits, 10 minutes, 5 tries in total, 1 send + 3 resends, once 10 minutes more | `expired` |
| Notification-address code | 6 digits, 10 minutes, 5 tries, 3 sends a day | the address stays unverified |

- **Escalation, not refusal.** Above the per-IP, per-address and per-account thresholds a booking becomes
  `pending_code`: the visitor proves the mailbox. This keeps people behind one carrier-grade NAT bookable and makes a
  squatter confirm a real mailbox for every held time; unconfirmed holds end after 10 minutes (20 with the one "Mehr
  Zeit"). Only the global per-address cap and the open holds refuse.
- **Squatting is capped per account.** Escalation alone does not stop inventory squatting: a `pending_code` hold
  still blocks its time under the exclusion constraint, and a /48 holds 65,536 /64 keys, so rotating keys and
  throwaway addresses could keep every time of a creator held. At most 5 `pending_code` holds per account exist at
  once; beyond them a new booking that would escalate is refused with 429 (a booking that does not escalate still
  confirms), and "Mehr Zeit" works once. An attacker can then hold at most 5 times for at most 20 minutes each, and
  only while proving a mailbox for none of them. pgTAP: the sixth concurrent escalated booking answers `limit`, an
  unescalated one still confirms, and a second "Mehr Zeit" is refused.
- **The IP key** is `addressKey()` (`lib/rate-limit.ts:131-141`: IPv4 whole, IPv6 by /64) hashed with the daily Berlin
  salt (`lib/server/ip-hash.ts`), so rotating addresses inside one /64 does not escape the limit.
- **The e-mail key** normalises the address first: lower case, trimmed, `+tag` removed; for gmail.com and
  googlemail.com dots removed and the domain unified. Then an HMAC under the account's subkey (per-account limits and
  the no-show hint) or the global subkey (the global cap).
- **The form start** (signed, at least 3 seconds) is a soft signal: too fast or missing leads to `pending_code`, never a
  refusal, so autofill users with one service are not turned away.
- **Other checks:** a honeypot field, same-origin checks (`Sec-Fetch-Site`, `Origin`) as `/api/collect`, the blocked-IP
  list (`isBlocked`, `features/account/server/auth.ts:56-60`), a 4 KB body cap.
- **No relay for phishing.** In every e-mail to a visitor:
  - the creator's texts (service title and description, place label and public detail, policy, payment note, the
    message with a cancel or decline, the display name) are plain text with every URL and bare domain replaced by
    "[Link entfernt]" (`features/bookings/strip-links.ts`, tested with schemes, `www.`, bare domains, punycode and
    full-width dots);
  - the only creator address in a visitor e-mail is a video place's link, checked by a rule of its own
    (`features/bookings/video-link.ts`): https only, no user info, no IP-literal host, no port, at most 200 characters,
    not a Linkyo host; printed as "Videolink: meet.example.com" with the full address as the target. Linkyo has no
    link-safety module to reuse: blocks check only the protocol (`packages/blocks/src/schema.ts:96`), and `isBlocked`
    checks the requester's IP, not a link;
  - the From name is "<display name> über Linkyo" with `@ < > " ' \``, CR, LF and other control characters removed,
    spaces collapsed, at most 40 characters; a name containing Linkyo, Support, Admin, Team, Sicherheit or Security
    (any case, de, en and ar lists) falls back to the username;
  - visitor-typed text never goes into a visitor e-mail, except the visitor's own name with URLs removed.

### 11. E-mails

- **`EmailMessage`** (`features/email/types.ts:23-30`) gains `fromName?`, `replyTo?`, `attachments?: { name; type;
  content: Uint8Array }[]` and `headers?` (`Auto-Submitted: auto-generated`). `TemEmailSender` maps them, aborts after
  8 seconds (`AbortSignal.timeout(8000)`), returns TEM's message id, and classifies a failure: 4xx other than 408 and
  429 is permanent; 5xx, 408, 429 and timeouts are transient. The capture sender writes attachments as files so e2e can
  parse them.
- **The real-send check (plan B1)**, recorded in this ADR when done: one send through TEM on a test domain must carry the
  invite as `Content-Type: text/calendar; method=REQUEST; charset=UTF-8` (Outlook ignores a plain `.ics` attachment for
  updates and cancellations), and keep the from name and Reply-To. If TEM cannot set the method parameter, the invite
  stays attached as a plain `.ics` file (which Apple and Google read) beside the add-to-calendar links, Outlook users
  are told that a moved appointment must be added again, and that is written here. No e-mail carries an `.ics` link
  (§9).
- **Pending (O.3), 2026-12-20.** Plan B1 did not make the real-send check: it needs the owner's step O.3 (the domain,
  `mail.<domain>` verified in TEM with SPF, DKIM and DMARC, and a send-only key), which is not done, so no real e-mail
  was sent or attempted. The code it will exercise is in place (`features/email/tem-sender.ts`: `from.name`,
  `additional_headers` with `Reply-To` first, `attachments` in base64). **What the check must show**, from one send
  through `TemEmailSender` to a test mailbox with a `bookingInvite()` attachment typed
  `text/calendar; method=REQUEST; charset=UTF-8`, a `fromName`, a `replyTo` and `Auto-Submitted: auto-generated`, read
  in the received message's raw source ("Show original"): (1) the invite's MIME part carries
  `Content-Type: text/calendar; method=REQUEST; charset=UTF-8` (not `application/octet-stream`, not without
  `method`); (2) `From: <the from name> <BOOKING_EMAIL_FROM>`; (3) `Reply-To:` the given address; (4)
  `Auto-Submitted: auto-generated`; (5) SPF, DKIM and DMARC pass; and, recorded beside it, whether TEM offers a
  delivery-event webhook (bounces, complaints) for slice 5. It is recorded here before B5 merges. **The fallback, ready
  if TEM drops the method parameter**: the invite stays attached as a plain `.ics` (`text/calendar` without `method`,
  which Apple and Google read) beside the add-to-calendar links, and the e-mail tells Outlook users that a moved
  appointment must be added again; **if TEM drops the Reply-To**: no Reply-To, and the e-mail names the creator's
  contact as their legal notice gives it (as below). Either way no e-mail carries an `.ics` link.
- **Zones:** `longDate`, `clockTime` and `deadline` (`templates/render.ts`) take a `timeZone` (default Europe/Berlin, so
  existing templates render identically; snapshot tests). Visitor e-mails print the validated visitor zone, named as in
  §6; creator e-mails the creator's; the invite is in UTC.
- **Languages:** visitor e-mails in `visitor_locale`; every e-mail to the creator (`owner_*`, `notify_email_code`,
  `calendar_stale`) in `owner_locale`, the dashboard's interface language (§3), not the page's: an Arabic-speaking
  creator with a German page gets Arabic e-mails. A template test renders an `owner_new` e-mail in ar (`dir=rtl`).
- **Tags:** `booking-confirmation`, `booking-request`, `booking-code`, `booking-updated`, `booking-cancelled`,
  `booking-declined`, `booking-reminder`, `booking-link`, `booking-owner-new`, `booking-owner-request`,
  `booking-owner-changed`, `booking-owner-cancelled`, `booking-notify-code`, `booking-calendar-stale` (slice 7). The AVV
  grace (§17) is announced in the dashboard only, so it needs no kind. Templates `features/email/templates/booking-*.ts`, keys
  `email.booking.*` in de, en and ar (HTML `dir=rtl` for ar), text and HTML, no remote content, no tracking, **no
  promotional line or link** (§ 7 UWG; BGH VI ZR 134/15); links bold and coloured, never underlined (ADR 0041).
- **Dark mail clients.** The shared shell (`templates/render.ts:189-190`) gains `<meta name="color-scheme" content="light
  dark">` and `<meta name="supported-color-schemes" content="light dark">`, a `prefers-color-scheme: dark` block with the
  tokens' dark values, and colours that survive a client's forced inversion: no text in pictures, the logo as text,
  buttons as a border plus fill that keeps 4.5:1 either way.
- **Sender:** `BOOKING_EMAIL_FROM` (e.g. `termine@mail.<domain>`) on a booking subdomain verified in TEM with SPF, DKIM
  and DMARC, apart from sign-in codes. The mailbox exists and auto-replies "Diese Adresse wird nicht gelesen. Schreib
  <Name> direkt: …", because it is the ORGANIZER of every invite (§13) and calendar replies land there.
- **Reply-To:** `notify_email` only when `reply_to_visible` is on and the address is verified; otherwise none, and the
  e-mail names the creator's contact as their legal notice gives it.
- **"Diskrete E-Mails"** (default on for `lawyer` and `business`): subjects and preheaders without the service ("Dein
  Termin am Mi, 21. Dez."; "Neue Buchung am …"), so nothing private shows on a lock screen; the body names it.
- **Visitor body:** what, when, where (the studio address; the visit address they gave; the video link, or "<Name>
  schickt dir den Link" when the place has none; for phone who calls whom), duration, price with the payment line, the creator's name and contact, the cancellation terms, the manage
  link with the reference and the manage code, and §17's short notice.
- **Creator body:** the same with the visitor's name, e-mail, phone, address and note, and the dashboard link; never
  the manage link.
- *Since 2026-12-25* ([0143](0143-withdrawal-for-appointments.md)): the confirmation of a paid appointment is the contract in full (price, trader,
  terms, the visitor's statement on the early start, the notice and the form); two kinds more, `withdrawal` (the receipt)
  and `owner_withdrawal`, belong to no booking. Tags `booking-withdrawal` and `booking-owner-withdrawal`.
- Logs carry no address, token, code or name (`deliver()` already logs without the address).

### 12. Outbox, reminders and the scheduler

- **First sends never race the job.** Every visitor-facing service function (create, code, move, cancel, correct, link
  resend) inserts its first-send rows already claimed (`claim`, `claimed_until = clock_timestamp() + 2 min`) and
  returns the claims; the owner's and the team's mailing functions insert them unclaimed and their routes claim them by
  id (`booking_notifications_claim_ids`, §4), which takes only rows that are `queued` with no live lease. The route
  sends them in `after()` and calls `booking_notification_done(id, claim, …)`; a `done` with a claim that no longer
  matches changes nothing. The job claims only rows with `state = 'queued'`, `due_at ≤ now()`, `expires_at > now()` and
  no live lease (`claimed_until` null or past). The 2-minute lease outlasts the 8-second TEM timeout, so the inline
  send and the job never send one row twice. The guarantee lives in SQL, so SQL proves it: pgTAP shows that a claimed
  first-send row is never returned by `booking_notifications_claim` or `_claim_ids` before `claimed_until`, and that a
  `done` with a stale claim changes nothing; an `@real` test fires the create route's inline send and a direct job
  call at once and finds exactly one captured mail.
- **The job:** `GET|POST /api/maintenance/bookings` checks `MAINTENANCE_SECRET` (`maintenanceAllowed()`,
  `lib/server/maintenance.ts:22`) and, refused, answers 404 as if it did not exist (`maintenance.ts:15-16`, ADR 0097;
  it joins the existing 404-on-wrong-secret tests); allowed, it **answers 202 at once** and works in `after()`
  (`maxDuration = 60`): it claims
  batches of 5 with a 60-second lease (`for update skip locked`), stops claiming after 45 seconds, polls TEM for the
  delivery state of up to 50 rows accepted in the last 48 hours, runs the daily zone parity check once a day, and writes
  `booking_heartbeat`.
  *Note of 2026-12-22 (the B5 review, R8, and [ADR 0128](0128-before-the-bookings-flag.md)):* pg_cron calls this route
  and the calendars' one with a secret of their own, `BOOKING_WORKER_SECRET`, which opens these two routes only;
  `MAINTENANCE_SECRET` and `CRON_SECRET` still work for calls by hand and in tests. **While bookings are off,** with
  real accounts, `BOOKING_WORKER_SECRET` alone gets a 202 and the job only *rehearses*
  (`features/bookings/server/rehearsal.ts`): one heartbeat, no claim, no e-mail, no polling, no calendar read, no zone
  comparison. The bookings heartbeat is good only when booking e-mails could go out (the transport, `BOOKING_EMAIL_FROM`
  and `BOOKING_TOKEN_SECRET`). Every other caller keeps the 404. Without it the heartbeat §26 step 7 asks for could not
  exist before step 12.
- **Reminders** are written when a booking becomes `confirmed` (at `booking_create` for auto bookings, at the code
  confirmation, at the owner's acceptance) and rewritten on every move: one row per `reminder_minutes` value (`nth` 0
  or 1) whose `due_at` is at least 5 minutes ahead. A reminder is sent only while the booking is `confirmed`, its
  `sequence` is unchanged, `now() < starts_at − 15 min` **and reminders are switched on**; otherwise it becomes
  `superseded` or `expired`. The switch is `LINKYO_BOOKING_REMINDERS=on`, a Vercel variable that SQL cannot read, so the
  job passes it: `booking_notifications_claim(max, lease_seconds, reminders_on)`. While it is off, every due reminder
  row is set to `superseded` (`last_error = 'reminders_off'`) instead of being returned, so no reminder leaves before
  O.7i switches them on, none is left queued to burst out later, and unsetting the variable stops them at the next run.
  Outbox tests (pgTAP and `@real`): switch off → no reminder captured and the row `superseded`; switch on → sent.
- **Each kind has its own expiry:**

| Kind | `expires_at` |
|---|---|
| `code` | the booking's `expires_at` |
| `confirmation`, `request_received`, `updated`, `owner_new`, `owner_request`, `owner_changed` | `starts_at` |
| `reminder` | `starts_at − 15 min` |
| `cancelled`, `declined`, `owner_cancelled` | `ends_at` |
| `link_resend` | 1 hour after it was written |
| `notify_email_code` | `notify_code_expires_at` (10 minutes) |
| `calendar_stale` | 24 hours after it was written |

  A row past its expiry is `expired` and never sent; the dashboard says "Nicht gesendet (zu spät)".
- **Failures:** a permanent error fails the row at once ("Nicht zustellbar · Adresse prüfen"); a transient one backs
  off 1, 5, 15 and 60 minutes, at most 6 tries, never past `expires_at`.
- **What "sent" means.** The owner sees per e-mail: "Wartet", "Angenommen" (TEM took it), "Zugestellt" (TEM reports it
  handed to the receiving server), "Nicht zustellbar" (TEM reports a failure or bounce), "Nicht gesendet (zu spät)".
  Nothing reads "zugestellt" before TEM says so. If plan B1 finds a TEM webhook for delivery events, it replaces the
  polling.
- **Resend** (the owner's "Erneut senden", `admin_booking_resend`) and the visitor's "Korrigieren" (§8) reset the
  existing row: state `queued`, attempts 0, `due_at` now, snapshot rebuilt from the booking, a new claim for an inline
  send. Neither inserts a second row (§3).
- **Retention:** rows stay with `sent_at` and an emptied snapshot until the booking's personal fields are purged
  (`retention_days` after its end) or forgotten (§9), then go with them; rows whose booking or account is gone are deleted 7 days
  after they were sent, failed or expired. The owner reads them through `my_booking_notifications(booking_id)` (kind,
  recipient, state, delivery, time, error code; never the snapshot).
- **Waking the job on every plan.** pg_cron jobs, all run as `postgres`:
  - `linkyo-booking-tick` every minute: pure SQL (`bookings_tick()`): `pending_code` past expiry → `expired`;
    `requested` past expiry → `declined` with its e-mail (rows taken `for update skip locked`); `confirmed` past
    `ends_at` → `completed`;
  - `linkyo-booking-purge` daily at 03:57 (§17);
  - `linkyo-booking-notify` every 5 minutes → `worker_call('bookings')` (slice 5);
  - `linkyo-booking-calendars` every 15 minutes → `worker_call('booking-calendars')` (slice 7).
  No Vercel cron and no `CRON_SECRET` are needed for bookings.
- **`worker_call(job public.worker_job)`** takes an enum, never a path: `bookings` → `/api/maintenance/bookings`,
  `booking-calendars` → `/api/maintenance/booking-calendars`, a constant map inside the function. It reads the origin and
  the worker's secret (Vault's `worker_secret`: the value of `BOOKING_WORKER_SECRET`, not `MAINTENANCE_SECRET`; note of
  2026-12-22) from Supabase Vault, checks the origin against `^https://[a-z0-9.-]+$`, and calls `net.http_post` with
  `timeout_milliseconds := 5000`; the route has answered 202 long before. Execute is revoked from `public`, `anon`,
  `authenticated` and `service_role`; only the cron jobs, as its owner, call it. The migration also revokes `usage` on
  schema `net` and `execute` on its functions from `anon` and `authenticated` (no migration in this repository uses
  pg_net today), because `net.http_request_queue` and `net._http_response` hold the Authorization header and
  `net.http_post` would be an open request forwarder; pgTAP proves both.
- **The local stack, told apart in SQL.** `http://(localhost|127.0.0.1|host.docker.internal)(:port)?` is accepted only
  when the Vault entry `worker_env` is `local`, which only the local script writes and no go-live step does. A hosted
  Vault origin set by mistake to `http://localhost:…` is therefore refused (it would make pg_net post the bearer secret
  to a service inside Supabase's own network); pgTAP covers both cases.
- **The two maintenance routes that never run on Hobby.** `app/api/maintenance/storage-purge/route.ts` and
  `report-digest/route.ts` are POST only, answer 404 to a wrong or missing secret (their own `sameSecret` check, the
  same answer as `maintenanceAllowed()`), and do their work synchronously (`drainStoragePurge(100)`, the digest e-mails)
  before answering, so a pg_net call with a 5 s timeout would record timeouts on a full queue. They get the bookings
  route's shape in their own change: 202 at once, the work in `after()`, GET added beside POST, and their enum values
  `storage-purge` and `report-digest` plus their cron jobs in a separate migration `<ts>_maintenance_jobs.sql`, not in the
  bookings migrations, so that turning them on is its own owner decision (plan owner decision 24) and a bookings
  rollback never stops Storage deletion. Their existing 404 tests stay.
- **`supabase/tests/ai.test.sql:298-301`** asserts the exact list of `linkyo-%` cron jobs. Slices 1, 5 and 7 each update
  that array in the same change that schedules a job.
- **Honest reminders.** The dashboard offers reminder settings, and help, pricing and the flow mention reminders, only
  while the `bookings` heartbeat is under 15 minutes old and the build has `LINKYO_BOOKING_REMINDERS=on`; the job sends
  them only then (above), so what the site says and what the outbox does follow the same switch. Step 3's notice is the
  exception: it always names the legal basis of reminders and the right to object to them, for who books before the switch is
  on can still be reminded after it. Without them the first
  e-mails still leave inline, and the invite's `VALARM` (1 hour before) lets the visitor's device remind.
- **Locally**, a script of slice 5 writes the origin (`http://host.docker.internal:<port>`), `worker_env = local` and
  `local-maint` into the local Vault; tests also call the route directly with `MAINTENANCE_SECRET=local-maint`. Whether
  `host.docker.internal` resolves from the database container is not guaranteed under a hand-started `dockerd` in a
  cloud session, so slice 5 checks it first (a `net.http_get` to the dev server, its row in `net._http_response`). If it
  fails, the documented fallback is a local timer (`scripts/local-booking-timer.mjs`) that calls
  `/api/maintenance/bookings` with `local-maint` every minute, and the pg_cron → host path is then proven on a machine
  where it resolves.

### 13. Calendars

**Wave 1, no credentials (slices 5 and 7):**

1. **The invite** (`lib/ics.ts`, plan B1; also behind `remind()` in `poster/live-time.ts:45-74`):
   - `UID` = the booking's UUID, without a host (RFC 7986 §5.3 recommends a UUID; nothing comes from `siteUrl()`, so a
     domain change can never duplicate events);
   - `METHOD:REQUEST` on create and every change, `METHOD:CANCEL` on cancel; `SEQUENCE` = `bookings.sequence`;
     `DTSTAMP`; `DTSTART`/`DTEND` in UTC; `STATUS`;
   - `ORGANIZER;CN="<Name> über Linkyo":mailto:<BOOKING_EMAIL_FROM>`, the same domain as the DKIM-signed From. Each copy
     names only its own recipient as `ATTENDEE;PARTSTAT=ACCEPTED;RSVP=FALSE`: the visitor in the visitor's copy, the
     creator's notification address in the creator's. Nobody receives a REQUEST in which they are the organizer, a
     CANCEL always has its ORGANIZER, and the creator's address never appears in the visitor's file;
   - `LOCATION`: the studio address, the visit address, "Video" or "Telefon"; `DESCRIPTION`: in the visitor's copy the
     manage link and reference, in the creator's copy the dashboard link and never the manage link;
   - `VALARM` DISPLAY −PT1H; CRLF; 75-octet folding that never splits a multi-byte character; `\`, `;`, `,` and newlines
     escaped; every other control character stripped (a name holding `\r\nATTENDEE:` yields no extra property).
2. **Add to calendar** on the success view, the manage page and the confirmation (kit `AddToCalendar`, text names,
   neutral glyphs, no third-party logos), plain navigations that load nothing before the tap: Google
   (`calendar.google.com/calendar/render?action=TEMPLATE…`), Outlook.com (`outlook.live.com/calendar/0/action/compose?…`),
   Microsoft 365 (`outlook.office.com/calendar/0/action/compose?…`). These addresses carry title, time and place, never
   the manage link or reference (it would hand the token to the provider in a query string). For Apple and others: on
   the pages, the `.ics` form of §9 (POST, the token in the body); in e-mails, the attached invite and no `.ics` link,
   because a link there would either expire or put the file behind a GET. In the iPhone app the owner's "Zu meinem
   Kalender" goes through the bridge's `download`, as `remind()` does. Never for a request that is not accepted.
3. **The creator's private feed:** `https://<host>/api/booking-feed/<token>` (outside `/api/bookings/`, where `feed`
   would be a creator's name; `text/calendar`, everything upcoming plus the last 30 days,
   `REFRESH-INTERVAL;VALUE=DURATION:PT1H`, `X-PUBLISHED-TTL:PT1H`, ETag and 304, `Cache-Control: private, max-age=300`,
   rate limited). That address is shown to copy; `webcal://` stands only in the button that opens a calendar app, as a
   program that reads `webcal` over http would send the token unencrypted. The token is stored hashed, so the address is
   shown once, rotates in one tap and can be ended. The feed carries service and first name only with
   `feed_includes_names`; never an e-mail, phone, address or manage link (the calendar provider, often in the US,
   receives it). The dashboard says plainly that Google refreshes subscribed calendars on its own schedule, often hours
   later, so the feed is for viewing, never for conflict checks.
4. **Busy times from the creator's own calendars (slice 7):** the creator pastes the secret iCal address of a Google,
   Outlook or iCloud calendar (iCloud with a warning that its link is public); at most three. The address is a secret
   in Vault (`public.connections`, `provider = 'ics'`); the dashboard shows only its label and host.
   - **Fetch:** through `features/ai/server/safe-fetch.ts` (https only, public addresses) with `accept: text/calendar`.
     That already works: the content type's parameters are cut off before the check (`:346-347`), so
     `text/calendar; charset=UTF-8` passes (`:233-236`); slice 7 adds the test. The 1 MiB default (`:108`) is too small
     for a busy calendar with years of history: this caller passes `maxBytes` 8 MiB (the per-call option robots uses,
     `:458`) and its own 15-second budget; conditional requests with ETag and Last-Modified.
   - **Parse:** safe-fetch returns the body as one string (`:396`); at 8 MiB that is bounded, so the parser is one
     linear pass over lines (no streaming parser) that keeps only VEVENTs that can touch the booking window, expands
     RRULE, EXDATE and RECURRENCE-ID over it, treats `TRANSP:TRANSPARENT` and `STATUS:CANCELLED` as free and all-day
     events as busy (a setting), maps Windows zone names through a table, and drops every event whose UID is one of the
     account's booking ids (so the creator's own Linkyo invites never block their own moves). The ids are those of the
     latest 5,000 bookings, whatever their status and date: a booking that was cancelled, or moved to an earlier day,
     may have left its event on the old day.
   - **Store:** start and end only in `booking_busy`, replaced per read.
   - **Schedule:** the `booking-calendars` job reads each calendar every 15 minutes. A slot request never fetches: when
     the copy is older than 15 minutes the slot route schedules a refresh in `after()` and serves the last copy, so the
     300 ms p95 holds. The longest unread comes first, and a read that failed or took over 5 seconds counts as an hour
     younger than it is: a few calendars that never answer, or slowly, cannot use up a run, and one timeout shuts none
     out for good when runs are full. A suspended account's calendars are not read, whoever asks. A save asks for
     another read (`reread`) when it switches bookings on, and when the copy no longer fits what can be booked: another
     time zone (an all-day event is another day there), or days further ahead than it was read (the settings', or a
     service's own). The calendar is then due a minute after its last attempt instead of 15, once: the attempt is kept,
     so no number of saves makes Linkyo read a calendar more than once a minute, and a read that fails waits for its turn
     as ever.
   - **Buffers** apply against busy spans (§5).
   - **A stale calendar** (older than 30 minutes) shows "Kalender seit … nicht gelesen"; after 6 hours the creator gets
     an e-mail through the outbox (kind `calendar_stale`, `dedupe_key` per connection and Berlin day, so at most once a
     day while it lasts). The 6 hours are hours in which Linkyo tried: they begin with the last good read, or later,
     when bookings were switched on or the reads began again after a suspension (`reading_since`). The e-mail says that
     new and changed events are missing, or, when no copy is left (never read, or deleted after 30 days, §17), that none
     of the busy times is known. What happens to bookings is the creator's choice (`busy_stale`): `open` (default) keeps
     using the last copy; `closed` offers no time on the whole account until every calendar reads again (only while
     bookings are on: off, nothing reads the calendars and only the owner sets a time). A provider's hiccup never takes the page
     offline unless the creator chose so.

**Wave 2, designed now, built only after the owner registers and verifies both apps (plan B9):** Google Calendar API and
Microsoft Graph through server-side OAuth (PKCE, a state row of 10 minutes), refresh tokens in Vault (`connections`
with `provider` `google` or `microsoft`), the narrowest scopes each provider offers (free/busy read, events written to a
calendar Linkyo creates). Free/busy is checked when listing (cached 60 seconds) and again by the route just before
`booking_create` with a 1-second timeout; events are written on create, patched on move and deleted on cancel through
the outbox; `invalid_grant` marks the connection broken and e-mails the creator (an outbox kind `calendar_broken`, added
with wave 2's migration); disconnecting revokes at the provider
and deletes the Vault secret. `calendarProviders()` returns a provider only when its client id, secret and
`*_VERIFIED=1` are set and the migration is present; **an unconfigured provider renders no control at all**, not even a
disabled one, and the Datenschutz section "Kalenderverbindungen" (with Google's Limited Use sentence) appears only then.
Wave 1 already covers the owner's Google, Outlook and Apple requirement; a button before verification would be a dummy
(warning screen, 100-user cap, 7-day tokens).

### 14. Dashboard: "Buchungen"

- **The place** `bookings` ("Buchungen" / "Bookings" / "الحجوزات"): `SectionKey`, `SECTION_HREF` and `ROUTES` in
  `features/app/routes.ts` (with `routes.test.ts` and `isGrownPath`), `PLACES` in `nav.tsx`, `SPLASH_NAV` in `gate.tsx`,
  `app.nav.*`, `app.meta.*`, `helpFor`. Black and grey (ADR 0062): no palette or `tint-*` classes; links body-coloured,
  bold, with an icon, `hover:text-link-hover`.
- **Reachable on a phone** without a new tab (the tab bar stays as ADR 0061 has it; freeing a tab is the plan's D5
  owner decision): Home's card and task (below), a PWA shortcut "Buchungen" placed second while the flag is on
  (`features/pwa/manifest.ts:102-108` lists editor, add, analytics and share), and the palette words
  `app.palette.words.bookings` ("buchung, buchungen, termin buchen, terminbuchung, anfrage, kalender, booking, bookings,
  appointment, حجز, حجوزات, موعد"). There is no avatar menu to add an entry to: ADR 0061 removed the account dropdown
  ("One door per place", `0061-dashboard-restructure.md:70-78`) and the phone bar's avatar is a plain Settings button
  (`features/app/shell.tsx:33`, `:343`, `:573`). A "Buchungen" row in Settings › Deine Seite would be a second door to
  a place under that rule, so it is **[owner: ADR 0061]** and not built until answered (plan owner decision 18); if the
  owner allows it, it is a status row ("Buchungen: an · 3 diese Woche") that opens the place.
- **Four panes** (`hasSectionPanel`), named so no breadcrumb reads "Buchungen › Buchungen" and no second
  "Einstellungen" competes with the place of that name (`app.nav.settings`): **Übersicht · Leistungen · Zeiten ·
  Optionen** / Overview · Services · Hours · Options / نظرة عامة · الخدمات · الأوقات · الخيارات (§1).
  1. **Übersicht.** An agenda grouped Heute, Morgen, Diese Woche, Später (kit `DataList`) with a filter Anstehend ·
     Anfragen · Vergangen · Abgesagt (kit `Segmented`, `packages/ui/src/segmented.tsx:37`; "Anfragen" with its count only
     while approval is on or requests wait), a service filter, a search by visitor name, e-mail or reference (the query
     travels in the RPC body, never in an address or a log), and "Gehe zu Datum" (kit `Calendar` in a sheet). A week view
     (`TimeGrid`, 15-minute rows, read-only) from `md` in landscape and from `lg`; it tells hours, breaks, time off,
     holidays, busy spans and bookings apart by a fill step, a hatch utility built from tokens for closed time, and words
     in each cell, never by tint. Status chips are a `Badge` with a glyph and a word (§1's statuses, plus "Nicht
     zustellbar"). From `lg` the detail is a pane; on phones and tablets in portrait a sheet.
     - **Detail:** reference, service, option, place, the time in the creator's zone with the visitor's zone line,
       "Gebucht von" with the visitor's name, e-mail, phone, address and note (tap to copy), the status history from
       `booking_events` (who, what, when), the state of each e-mail with "Erneut senden" where it failed or expired, "1×
       nicht erschienen" when the visitor's `email_hmac` has a past no-show, and the actions: **Verschieben**,
       **Absagen** (`ConfirmDialog`, optional message; the toast names the person and says what really happens:
       "<Name> wird per E-Mail informiert", or "Ohne E-Mail · bitte selbst informieren" when the booking has no address
       or it was purged or forgotten; no Undo because the e-mail is gone), **Annehmen / Ablehnen**, **Nicht erschienen**
       (after the start), **Zu meinem Kalender** (`.ics`), **Angaben löschen** (`booking_owner_forget`: this booking, or
       all of this visitor's bookings with the creator).
     - **Verschieben is a pushed view inside the same detail sheet** (or pane), with "‹ Zurück" to the detail: step 2's
       `TimeSlotGroup` and strip in the console tone, live times excluding itself, the visitor's zone line. On phones
       "Datum wählen" inside it expands the `Calendar` inline instead of opening a second sheet: ADR 0061 already names
       the sheet-stack risk ("This is risky with the current sheet stack", `0061-dashboard-restructure.md:139`). The owner's own rules apply
       (§5): times outside the hours are offered behind "Auch außerhalb meiner Zeiten" and saved after the warning. An
       e2e walks detail → Verschieben → Datum → Back at each level, on a phone and from `lg`.
     - **Mail through a route.** Every owner action that sends mail (add, move, cancel, decide, resend, the notification
       address's code) goes through `POST /api/bookings/owner` (§4), which sends in `after()`; an e2e proves that an
       owner cancel puts the visitor's e-mail into the capture mailbox within 10 seconds.
     - **Fresh:** `my_bookings_state()` is read on focus and every 2 minutes while the page is visible; new bookings are
       announced politely and marked "Neu".
     - **Buchung eintragen** (a phone or walk-in booking; only the overlap and the buffers are hard, the rest are
       warnings, §5; a visitor e-mail is optional and capped by §10; while the contract or the health answer is missing,
       §17, the sheet has no form: it names what is missing and leads to Optionen) and **Abwesenheit eintragen** (a
       time-off row; §1's word in the pane, the button and the `TimeGrid` legend).
     - **CSV export** of the account's bookings (Art. 15 and 20) through one formula-safe `csvCell`: the two copies
       (`features/app/stats.ts:173`, `features/admin/customers/stats.ts:185`) merge into `lib/csv.ts` in this slice.
       26 columns; the last four (since 2026-12-25) are the visitor's language and zone at booking, the booking's history
       and the proofs of its e-mails (kind and state, never an address or a provider's word). Reminders that never went
       out are left out while reminders are off, as in the detail.
  2. **Leistungen.** Services (reorder, at most 20) and places (at most 6). The service sheet shows title, then rows of
     Dauer, Ort and Preis (the options), and the description; buffers, notice, window, approval and "aktiv" sit under
     "Mehr Optionen". The place sheet: kind, label, the place details of the setup (below), travel times for a visit, and
     for a visit "Hausbesuche erst bestätigen (empfohlen)" (`booking_places.approval`, on by default).
  3. **Zeiten.** The time zone (Combobox with city names, §6), the week (switch rows with ranges, the presets of §6),
     "Sind deine Buchungszeiten deine Öffnungszeiten?" (§7), date overrides, Abwesenheit, and holidays: in Germany the
     Bundesland, the computed list for the next 12 months with "geöffnet" per date, and the partial holidays with "Hier
     geschlossen?"; elsewhere §6's note with the link to Abwesenheit and no Bundesland field.
  4. **Optionen.** The switch "Buchungen annehmen" with the gate's reasons, each with its action ("Seite noch nicht
     veröffentlicht" → "Jetzt veröffentlichen"; "Impressum unvollständig" → the fields; "AVV nicht akzeptiert"; the
     health answer "Ja", "Dafür zurzeit nicht verfügbar"); rules (notice, window, step, cap, cut-off, reschedules, approval);
     fields (phone, note); texts (cancellation terms, payment note); messages (reminders, only while the scheduler is
     seen; the notification address with its code check; "Antworten an mich weiterleiten", off by default; "Diskrete
     E-Mails"); calendars (feed, busy import, `busy_stale`; Google and Microsoft only when configured; while the contract
     or the health answer is missing, §17, "Kalender hinzufügen" says what is missing and a button leads to "Was noch
     fehlt" at the pane's top); legal (legal notice state, the AVV with version and grace banner, the health question);
     retention, with the line that shorter counts for earlier bookings too and longer only for new ones (§17); "Auf
     meiner Seite zeigen" (`page_action`).
- **Setup is one sheet** ("Buchungen einrichten", opened from Home's task, the place's empty state or the welcome flow):
  1. **Leistung:** title, duration (15, 30, 45, 60, 90 or own), price (kostenlos, Preis, ab, auf Anfrage), place
     (Studio, Hausbesuch, Video, Telefon). "Aus deiner Seite übernehmen" lists services parsed from the page's link rows
     and subtitles (`features/bookings/import-rows.ts`, tested on Chili's six rows, Moritz's "30 Min. per Video · 90 €
     pauschal", Mira's "50 min · online or in Lisbon" and Sarah's "30 Min. · kostenlos · per Video"); missing durations
     are asked. With Chili's "Massagen & Preise" rows, it also offers to let the booking block take their place.
  2. **Ort, in detail** (a sub-step after a kind is chosen; without it the confirmation would be a dead end, ADR 0074):
     - **Studio:** the address visitors need, prefilled from the legal notice, with the line "öffentlich auf deiner
       Buchungsseite" (the creator chooses it here; §11 and §17 show no address the creator has not chosen);
     - **Video:** a link (checked by `video-link.ts`) or "Link schicke ich selbst" (the success view and the e-mails
       then say "<Name> schickt dir den Link");
     - **Hausbesuch:** the area ("bis 20 km um Hamburg-Neustadt") and the travel time before and after; approval stays
       manual for visits unless switched off (§3);
     - **Telefon:** nothing more.
  3. **Zeiten:** the zone from the browser, the week preset of §6, 9–17, and the Bundesland when German (§6's note
     elsewhere); "Sind deine Buchungszeiten deine Öffnungszeiten?" (default "Nein"); only "Ja" offers to replace an
     existing free-text hours block (§7).
  4. **Rechtliches**, only what is missing: the legal notice's missing fields inline (name, address, e-mail;
     `missingLegalFields`, `features/app/legal.ts:31`), saved to the legal notice; the AVV in short in the creator's
     language, the way to the whole contract and to the booking rules of the AGB, each in a tab of its own, what accepting
     means and that the German text is binding (`dpa-terms.tsx`, the same in Optionen;
     [0142](0142-owner-releases-legal-texts.md)), then "Akzeptieren"; the health question (§17).
  Finish, by state:
  - **Ready:** "Buchungen einschalten", then the one-time notice of §7; under manual publishing with a new block,
    "Jetzt veröffentlichen".
  - **Page not public yet** (a new real account whose page is not published or whose e-mail is not confirmed: the offer
    is null): "Buchungen einschalten" still saves the switch, and the finish names the reason with its action
    ("Seite noch nicht veröffentlicht · Jetzt veröffentlichen", or "E-Mail-Adresse noch nicht bestätigt"); the NextStep
    task stays until a time is bookable.
  - **Health "Ja":** a finish screen of its own: "Dafür ist die Buchung über Linkyo zurzeit nicht verfügbar", why (one
    sentence on the stricter rules), and the existing outside-link field ("Dein Buchungslink", as today) so the creator
    leaves with a working booking button. The NextStep task changes to "Bei Gesundheit oder Schweigepflicht zurzeit nicht
    verfügbar" with the action "Buchungslink eintragen".
  "Später" keeps everything with bookings off. An e2e scripts three kinds from the welcome flow's booking answer to the
  first bookable time on the creator page (a coach with video, an agency with video, Chili with studio plus home visit)
  and asserts each at most 15 taps; the maximum is reported, never a median.
- **Welcome flow:** for `business`, `marketing` and `coach`, the booking question offers "Buchungen über Linkyo annehmen"
  (the setup sheet opens after the welcome) or "Ich nutze schon ein Buchungstool" (the link, as today). `lawyer` keeps the
  link's field alone, for §17 offers no bookings to professions bound to secrecy (`bookingsOffered()`).
  `shop` gets the same optional question after its hours field; its free-text hours stay (§7).
- **Home:** NextStep (`features/app/home-screen.tsx`) gets one task "Buchungen einrichten" that opens the setup sheet
  and stays until bookings are on: no second checklist. The card "Nächste Buchungen" (today's and the next booking with
  Verschieben and Absagen, the number of open requests, a link to the place) shows only when a booking starts within 7
  days or a request waits. **The order since plan phase D5** ([0135](0135-one-notice-at-a-time.md)): one notice slot, in
  which a request that lapses within 2 hours ranks after a proposal and before the prepared page and unpublished changes,
  then NextStep, then "Nächste Buchungen" (directly under the slot on a page that is ready). Slice 6 asserts at 390×844 that NextStep's
  button stays above y = 400 with the card shown, so the card is compact (two rows and the link).
- **Editor:** the booking block in the Add sheet (`add-search.ts`, `add-sheet.tsx`, keywords of §1), its sheet
  (heading, services, hours on or off), and the preview drawing it, and the derived action, as the page will (§7).
- **States:** a skeleton the height of the content (no pulse under reduced motion), an error with retry, an offline
  note, empty states per list ("Noch keine Buchungen · Teile deinen Buchungslink").
- **Motion:** none beyond what the dashboard already does; panes change as `features/app/tabs.tsx:20-26` fades them,
  and nothing is added under ADR 0061's rule that motion explains a change only (`0061-dashboard-restructure.md:126-132`).
- **Performance:** every Buchungen screen is a lazy route chunk importing no first-load module; Home reads only
  `my_bookings_state()`, and since [0135](0135-one-notice-at-a-time.md) (2026-12-23) also `my_bookings('requests')`, once per
  state and only while that counts an open request (the notice about one that lapses within two hours). `/app` first load grows by at most 0.6 KB; `/app/bookings` has its own budget (§24).

### 15. Team console and moderation

- **Permissions** `bookings.view` (owner, admin, viewer: aggregates and metadata with the visitor masked, "J••• ·
  j•••@g•••") and `bookings.manage` (owner, admin: resend, cancel on behalf with a reason, reveal a visitor's contact
  with a typed reason, find a visitor's bookings by e-mail). Editors get neither. The `<ts>_booking_team.sql` migration
  adds the `role_permissions` rows with pgTAP counts; `customers.test.ts`; `admin.permissions.bookings_view` /
  `bookings_manage` in de, en and ar.
- `app/[locale]/admin/(shell)/bookings/page.tsx` + `features/admin/bookings/**`, a nav item in `GROUPS.business`
  requiring `bookings.view` (`NavItem.requires`, `features/admin/shell.tsx:26`, `:35-48`). KPI tiles (created,
  cancelled, no-show rate, creators with bookings on, calendars connected); health (failed and undeliverable sends,
  heartbeat per job, calendars erroring, zone parity; never a token); lookup by reference with the status history and
  the e-mail log (kinds and states, never addresses). The customer detail gets a "Buchungen" tab (services, connection
  state, counts; no visitor list).
- **Second factor first.** `admin_booking_contact`, `admin_booking_cancel` and `admin_booking_find` require
  `auth.jwt()->>'aal' = 'aal2'` and a TOTP verification within the last 10 minutes (from `amr`), in SQL. Team MFA does not
  exist yet; plan item H2.1 builds it and is a go-live step (§26). Until then these functions refuse, and the console
  shows "Erfordert Zwei-Faktor-Anmeldung" as text where their buttons would be.
  *Note of 2026-12-22 (H2.1, [ADR 0128](0128-before-the-bookings-flag.md)):* it is built. Each of the three is to call
  `perform public.require_step_up(true);` right after `require_permission()`, before it reads or locks anything. With
  `true` the check is strict whatever the team's switch says: a session of the member's own registered factor and a code
  typed in the last 10 minutes, else `linkyo:mfaRequired` or `linkyo:stepUpRequired`. The console's actions already ask
  for that code and run once more (`withStepUp`).
- `admin_booking_contact` audits `booking.contact_viewed` with the reference only; visitor addresses never enter
  `audit_log`. New `ActivityEvent` actions: `booking.cancel`, `booking.resend`, `booking.contact_viewed`,
  `booking.find`, `calendar.disconnect`.
- **Find by address.** `admin_booking_find(email)` looks up `visitor_email = lower(trim($1))` (citext) across accounts,
  with aal2, the step-up and the audit log (`booking.find`, the count only), and returns references, creator and masked
  visitor data. It uses no HMAC: `email_hmac` is keyed per account under a subkey only Vercel holds, so neither SQL nor
  one route call could search across accounts with it, and the address is stored in clear anyway.
- **Mail from the console.** `admin_booking_resend` and `admin_booking_cancel` are called through
  `POST /api/admin/bookings`, which forwards the team member's JWT (aal2 stays checked in SQL) and sends the rows in
  `after()`, as the owner's route does (§4).
- **Moderation.** Services, places and their texts are public content outside the page document, so bookings get a
  pseudo-target `profile.bookings`, following the media kit's `MEDIA_KIT_TARGET = "profile.mediaKit"`
  (`features/moderation/types.ts:42`): block ids are any non-empty string (`id: z.string().min(1)`,
  `packages/blocks/src/schema.ts:172`), so a plain `bookings` could be a real block's id, and a `hide_block` on it would
  close bookings too; `pageSchema` refuses every id that starts with `profile.` (`schema.ts:808-809`). `admin_moderate`'s
  special case for `profile.mediaKit` and the team's target list (`20261201100000_media_kit.sql:77-107`) are extended
  the same way. The flow's "Melden" files reports against it. Of the actions (`reports.sql:81`): `hide_block` on
  `profile.bookings` hides the offer
  (the flow becomes unavailable, the derived action and the block disappear); `unpublish` makes `public_page()` null
  and with it the offer; `suspend` makes the account inactive and the offer null. Every decision dialog that stops
  bookings (`admin_moderate`'s hide, unpublish and suspend, `reports.sql:366`, `:417`, `:430`; `admin_set_status`'s
  suspend, `:503`) offers "Künftige Buchungen absagen", off until the team member turns it on (since 2026-12-25 for
  suspend too: the visitor's appointment with a real business may still stand; the team decides). It calls
  `booking_cancel_all_future` with a neutral statement; its rows are unclaimed and leave with the next job run (at most
  5 minutes), which the dialog says.
- *Note of 2026-12-23 (plan B8, as built):*
  - The reason is one of four words from a list, not typed: everybody with `activity.view` reads the log, and a typed
    reason would carry names there. A contact is name, e-mail address and phone number; a home address and the note are
    never shown to the team.
  - "Künftige Buchungen absagen" is a call of its own, `admin_bookings_cancel_future(customer)`, after the stop and with
    a fresh code; it refuses while the account's bookings are not stopped. A stop never waits for a code.
  - The log's lines about bookings are hidden from members without `bookings.view` (editors), in SQL and in the demo.
  - `calendar.disconnect` has no function and no entry: no team function touches a calendar.
  - *Since 2026-12-25:* after "Künftige Buchungen absagen" the creator gets one e-mail in the language of their account:
    how many bookings were cancelled, the decision it rests on with its date, ground and reason, how to get a copy, and how
    to object (`features/admin/bookings/creator-mail.ts`, `features/email/templates/bookings-cancelled.ts`). The console
    says whether it went out, or that nobody can tell; if not, it asks the member to write, and that stays on the screen
    until it is closed.
  - Deleting an account no longer drops what waits to tell a visitor that nothing comes of their booking: a cancellation,
    and the word that a request lapsed or was declined (`booking_profile_deleted()`). Neither offers a link any more.

### 16. Demo, examples, flag and missing configuration

- **Demo store** (`linkyo.demo.v1`, a `db.bookings` part): a `BookingsClient` interface
  (`features/app/bookings/client.ts`) with a demo implementation in the browser and a real one over the owner
  functions, loaded lazily as event feeds' clients are. The demo uses the same `slots.ts`, has sample services and
  bookings marked "Beispieldaten", and nothing leaves the browser. The demo's sample legal notice satisfies the gate.
- **Example flows** (`/<locale>/p/<slug>/termin`) on examples that already have a booking action: Coach Yara, Mira Sol
  and Sarah Neumann. Moritz Albrecht, a lawyer, keeps his outside booking link (§17). They run the real three steps on
  fictional hours computed from `now`, and say so on every step, not only at the end: a "Beispiel" banner (kit
  `Banner`, creator tone) above the progress ("Beispiel · Hier wird nichts gebucht"); step 3's fields come prefilled
  with fictional data ("Mila Mustermann", `mila@example.com`), and the button reads "Beispiel-Buchung ansehen" instead
  of a § 312j word, so nobody types a real address into a button that does nothing. The last screen says "Beispiel: Es
  wurde nichts gebucht und keine E-Mail verschickt"; no POST leaves the browser (the island books locally; without
  JavaScript the form posts to a static explanation). The B4 e2e asserts the banner on every step and the button's
  words. Chili's preview keeps its outside booking link until he switches himself; his offer (six services, thirteen
  options) is a fixture of the tests and the demo.
- **The flag.** `NEXT_PUBLIC_BOOKINGS`, read as `readBookings(value) = value === "1"` in demo and real mode alike —
  unlike manual publishing, which is always on in the demo (`lib/flags.ts:28`) — because production today is a demo
  deployment where everything account-dependent stays off (`lib/flags.ts:5`) and must show nothing of bookings before
  their backend is live. In `.env.example`, `turbo.json` `tasks.build.env` and `flags.test.ts`; local, CI and preview
  builds set it.
- **Live means real accounts.** Production is a demo deployment today: `supabaseEnabled` needs
  `NEXT_PUBLIC_SUPABASE_URL` and its key, which `docs/SUPABASE_SETUP.md` step 2 keeps out of Vercel on purpose, and
  without them `creatorRewrite` never runs and no creator page exists. So `siteState().bookings`, which every site line
  (pricing, help, `/funktionen`, the gallery category, the home section) reads, is true only with `supabaseEnabled`,
  the flag and the bookings migration present (`missingInDatabase()`); a demo build with the flag on shows the example
  flows and the dashboard's demo, never a claim that bookings are live. Go-live has its own step for the keys and the
  service-role key (§26 step 5).
- **Flag off:** no booking block in the Add sheet, no place, no shortcut, no palette word; `/<username>/termin` and
  `/<username>/termine` still map to `/b/<key>`, which only redirects a renamed project (308) and otherwise answers the
  creator page's 404 (§1); the example flows 404; no derived action; `loadPublicPage` calls `public_event_feeds` as today
  (§4); pricing and help say nothing.
- **Missing migration:** owner functions answer `available: false`, visitor routes 503 `unavailable`, the job
  `{ ok: true, skipped: "migration" }` (`missingInDatabase()`, `lib/supabase/missing.ts:10`), and the block is not
  drawn.
- **Missing scheduler** (a stale heartbeat): reminders are not offered (§12).
- **Stopped** (since 2026-12-25, [0143](0143-withdrawal-for-appointments.md)): `team_settings.bookings_stopped`, set in the SQL
  editor, closes every offer; "Dein Termin", cancellations, withdrawals and the e-mails go on. Once a paid appointment has
  been booked this is the way to stop new bookings, not the flag. `siteState().bookings` also asks for the word `withdraw`
  in the answer of `public_page_extras()`.
- **Flag off, real accounts** (note of 2026-12-22): the two job routes are a 404 to everybody but pg_cron. A caller with
  `BOOKING_WORKER_SECRET` gets 202 and one rehearsed heartbeat (§12), so the owner's System card can show it green
  before the flag goes on. The demo answers 404 always.
- **Build guard** `features/bookings/build-guard.ts`, appended to `BUILD_GUARDS` (`next.config.ts:19-33`): with real
  accounts and the flag on, the build fails unless `BOOKING_TOKEN_SECRET` (≥ 32 bytes; subkeys by HKDF for `manage`,
  `code`, `receipt`, `form`, `email`), `MAINTENANCE_SECRET`, `AI_IP_SALT_SECRET`, `BOOKING_EMAIL_FROM`, the service-role
  key and a transport are set; the transport must be `tem` with `SCW_SECRET_KEY`, `SCW_PROJECT_ID` and `SCW_REGION` for
  a production build (`VERCEL_ENV=production`), and may be `capture` only off Vercel (the capture sender throws on
  Vercel); `console` is always refused. A
  production build with the flag on and **without** real accounts fails too ("Buchungen brauchen echte Konten"), so the
  flag can never go on over the demo deployment. Every variable the guard reads is declared in `turbo.json`
  (`features/legal/build-env.test.ts`). A rotation of `BOOKING_TOKEN_SECRET` keeps `BOOKING_TOKEN_SECRET_PREVIOUS`
  valid for checking for 30 days; because tokens and codes are verified, never looked up by a stored hash (§9), links
  made under either secret open during those days.

### 17. Privacy and law

- **Roles.** The creator decides why and how visitors book: controller. Linkyo stores and sends for them: processor
  (Art. 28 GDPR). `app/[locale]/(legal)/avv/page.tsx` holds the AVV (TOMs; sub-processors Supabase Frankfurt, Vercel
  fra1, Scaleway TEM in the EU, and Google or Microsoft only if the creator connects them). It has versions, and one
  acceptance covers it and the AGB part "Terminbuchung" ([0142](0142-owner-releases-legal-texts.md)). Accepting stores `dpa_version` and `dpa_accepted_at`, and a row in
  `booking_dpa_acceptances` (§3) that a later answer or version leaves alone. The row keeps the name and address of the
  legal notice, so the dashboard saves the notice before it accepts (`features/app/bookings/accept-dpa.ts`). What the
  notice still lacks then, the database adds as soon as it is saved (the trigger `booking_dpa_name`, §3).
- **The gate.** An offer exists only with a complete live legal notice and an accepted AVV. A new AVV version starts a
  30-day grace period: the previous acceptance counts, the dashboard shows a banner with "Lesen und akzeptieren", and
  only after the 30 days does the offer close until the new version is accepted. A version bump never switches every
  creator off at once. In SQL, over `booking_dpa_versions` (§3), whose rows the migration that ships each AVV text
  writes: `dpa_version` must be the newest version, or an earlier one within 30 days of the day its own successor was
  published (`booking_dpa_until`, since `20270101100000_booking_ready.sql`; before, only the one directly before the
  newest). So a version once closed is never opened again by a newer one, and `graceUntil` names the accepted version's
  own end. pgTAP sets a newest version published 29 days and 23 hours ago (the previous acceptance still opens the offer)
  and 30 days and 1 minute ago (it no longer does), and three versions within the 30 days. The creator's own entries
  (`booking_owner_add`) and connected calendars (`booking_calendar_add`) ask for the same acceptance and the health answer
  "no" ("Health data" below): else `linkyo:agreement`, detail `dpa` or `health`. What exists stays readable, movable,
  cancellable and deletable.
- **The notice in the creator's name** (Art. 13), in step 3 in the visitor's language, generated from the live legal
  notice: "Deine Angaben gehen an <Name>, <Anschrift>, um diesen Termin zu vereinbaren. Linkyo speichert und versendet
  sie in deren Auftrag." A disclosure (`<details>`, no JavaScript) gives the rest: controller and contact, processor,
  purpose, legal basis Art. 6(1)(b) (abuse limits: Art. 6(1)(f)), recipients, retention (`retention_days` after the
  appointment), the rights (access, rectification, erasure, restriction, objection to the abuse checks, complaint to a
  supervisory authority), links to the creator's legal notice and to Linkyo's Datenschutz. No checkbox. Since 2026-12-25
  two sentences stand open above it: with whom the appointment is (with a price also that the creator trades by their own
  statement), and the right to object (Art. 21(4)); the disclosure names who is responsible for the abuse checks and that
  the creator sees missed appointments, and the link goes to the Datenschutz's own section, `#terminbuchung`.
- **Health data.** Under CJEU C-21/23 (Lindenapotheke, 4 October 2024) data entered to book a treatment with a named
  practitioner can be health data (Art. 9), for which Art. 6(1)(b) alone does not suffice. Wave 1 takes no health
  services, no other specially protected data and no profession bound to secrecy (§ 203 StGB): setup asks "Bietest du
  Leistungen an, bei denen Gesundheitsdaten oder andere besonders geschützte Angaben anfallen (…), oder hast du eine
  berufliche Schweigepflicht (…)?" (the whole question in `app.bookings.options.health.question`); "Ja" keeps the offer
  closed with an explanation (a later migration and a new version of the AVV would lift it). A narrow word list in service titles (`features/bookings/health-words.ts`:
  Therapie, Psychotherapie, Physiotherapie, Heilpraktiker, Lymphdrainage, Diagnose, Arzt, Ärztin and their en and ar
  equivalents) asks the question again; it never blocks by itself. Chili's wellness lymph massages answer "Nein"
  (his page says they replace no medical treatment, `chili.ts:227`).
- **Minimal data.** Name and e-mail required; phone and note off by default; an address only for a home visit. The
  visitor's zone is read in the browser and sent with the booking (strictly necessary, § 25(2) Nr. 2 TDDDG); nothing is
  stored on the device.
- **Privacy by default** (Art. 25(2)): `reply_to_visible` off; `notify_email` used only after a code proves it; the
  creator's address never in an invite; feed names off.
- **Retention.** Personal fields (name, e-mail, phone, address, note, `cancel_reason`, `email_hmac`,
  `visitor_time_zone`) cleared `retention_days` (30, 90 default, 365) after `ends_at`: the period of the time of booking
  (`bookings.retention_days`, written by the trigger `booking_keep_days`), or the account's of now where that is shorter,
  which the next night's purge writes into the booking for good. `cancel_reason` is the visitor's
  free text (up to 300 characters, which can hold health or other private details), so it is personal and goes with
  every purge and forget path (pgTAP for each). Rows that expired without ever leaving `pending_code` (unverified, and
  the address may be a third party's typed by a squatter) are deleted after 1 day; declined and other expired rows
  after 30 days. Cancelled rows lose the personal fields after 30 days and go once their date is past: until then the
  row, without a trace of the visitor, is how a leftover event in the creator's calendar is known as Linkyo's own (§13);
  `booking_limits` after one day; outbox snapshots emptied once sent, failed or expired, rows deleted as §12 says;
  `booking_events` hold no personal data and go with their booking; busy spans are replaced on each read, go 2 days
  after they are over, and all of a calendar's go when it has had no good read for 30 days (bookings off, the account
  suspended, the address gone), even where `busy_stale` is `open`: a copy that old says little about the days ahead. The
  next read is then a full one. The same job deletes the team's log entries about bookings (`booking.%` in `audit_log`,
  §15) after 12 months and `blocked_ips` 6 months after they were last blocked; every other entry of the log stays, also
  `ip.block` and `ip.unblock`, which name the address. pg_cron `linkyo-booking-purge` daily at 03:57.
- **Erasure.** The visitor: "Meine Angaben löschen" (§9). The creator, as controller, on a visitor's request before the
  retention ends: `booking_owner_forget` (one booking, or every booking of that address with them), which clears and
  deletes exactly what the visitor's own does (§9). Linkyo's privacy contact: `admin_booking_find` (a lookup of
  `visitor_email` by the address in clear, §15; `bookings.manage` with a fresh second factor, audited).
- **Account deletion.** A `before delete` trigger on `profiles` enqueues a cancellation for every future booking, with a
  full snapshot, so every deletion path (`delete_my_account`, a team deletion) is covered. RFC 5546 wants a CANCEL with
  a higher SEQUENCE, and a booking being deleted cannot be updated, so the trigger writes `sequence + 1` into the
  outbox row and into its snapshot's invite (pgTAP and the parsed captured invite check it). `/api/account/delete`
  (`app/api/account/delete/route.ts:17-32`) sends nothing synchronously; it only wakes the job in `after()`. Snapshots
  are emptied once sent and the rows deleted 7 days later. The acceptances of the contract go with the account like the
  rest: keeping them would need a basis and a line in the privacy policy, as orders and reports have.
- **Export** (Art. 15, 20). The bookings are in the CSV of Buchungen (`my_booking_export`): each with its history, the
  visitor's language and time zone and the proofs of its e-mails. "Meine Daten exportieren" under Einstellungen holds
  them too while bookings are on, under `bookings` (`features/app/bookings/account-export.ts`), beside what else Linkyo
  keeps of the account there: the settings, places, services, hours and times off, the acceptances of the contract, the
  busy times and that a calendar is connected (its name and its dates, never its secret address). Only the account's own
  rows, by the query itself; what cannot be read makes no file, for a file that lacks something would look complete.
- **No cookies, no storage, nothing third-party** on `/termin`, the manage page, the example flow and the creator page;
  `creator-privacy-app.spec.ts` covers all four. Calendar links are navigations the visitor starts.
- **An enforced CSP from day one.** The site's policy ships report-only (`lib/csp.ts:33`) and its `connect-src` names the
  Supabase project (`:78`). The new routes have no legacy to break, so `next.config.ts`'s per-source headers (`:46-53`)
  give `/:username/termin`, `/:locale/termin`, `/:locale/p/:slug/termin` and `/b/:path*` an enforcing
  `Content-Security-Policy` from `contentSecurityPolicy({ …, enforce: true, connectSelfOnly: true })`: `connect-src
  'self'` only, `frame-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'none'`, `object-src
  'none'`; `script-src` keeps `'unsafe-inline'`, which Next's inline payload needs (`lib/csp.ts`).
- **Texts.** The Datenschutz has the section "Terminbuchung auf Creator-Seiten" (`features/legal/booking-privacy.ts`:
  roles, categories, purposes, bases, recipients, retention, rights, no cookies) and its lines in "Speicherdauer"; the AGB
  have the part "Terminbuchung" (`booking-terms.ts`: Linkyo is not a party to the appointment; the creator gives price,
  terms and any withdrawal information; no special categories in wave 1). Both stand on the site in every build; while the
  flag is off, one sentence at their head says that bookings are not open yet (the option `bookings`). `calendarSync`
  would add "Kalenderverbindungen" only while a provider is configured. The owner released these texts, the AVV and the
  notice of this section on 2026-12-25 ([0142](0142-owner-releases-legal-texts.md)).
- **Paid appointments and the right to withdraw** (since 2026-12-25, [0143](0143-withdrawal-for-appointments.md)): what the
  visitor reads and ticks before the order, the confirmation as the contract, the form "Vertrag widerrufen", what is kept
  as proof for 13 months, and the version `2027-01-15` of the contract and the AGB part. "Meine Angaben löschen", the
  creator's "Angaben löschen", the purge and an account's deletion leave the proof as that record says.
- **Paid bookings are out of scope.** Visitors pay the creator directly ("Bezahlt wird direkt bei <Name>, nicht über
  Linkyo"). Deposits would need Stripe Connect (Linkyo must never hold creators' money), their own legal review and their
  own ADR; Stripe.js stays on `/checkout/*` only.

### 18. Accessibility

- Every step is a page section with an `h1` that takes focus on change; the progress is an `<ol>` with
  `aria-current="step"`, always three items (§8).
- Services, places and durations are links whose current item carries `aria-current="true"` and a check glyph; times
  are a radio group. Every accessible name carries duration, price, place and zone. Day controls in the strip are links
  with and without JavaScript (`aria-current="date"`). The month view is a `<table>` of the same links without
  JavaScript; after hydration the island turns it into the APG date grid (`role=grid`, roving tabindex, arrows mirrored
  in Arabic, PageUp/PageDown for months, Home/End within the week, `aria-disabled` on full days, the month change
  announced). That is the one place where the semantics change with JavaScript, because a grid's keyboard model cannot
  exist without it.
- **The creator tone.** `Card` (interactive), `TimeSlotGroup`, `Calendar`, `Stepper`, `Banner` and the fields take a
  `tone="creator"` that maps to the creator roles (`creator-fg`, `creator-fg-muted`, `creator-line-strong`,
  `creator-accent`, `creator-accent-fg`). `palette.ts:259-262` guarantees AA text on the accent, and 3:1 for the accent
  against the page, for `line-strong` against the page and against the surface, but not for the accent against the
  surface, where booking rows, step cards and times sit (`rounded-creator-card`). P4 adds
  `checks.push(["accent/surface", p.accent, p.surface, AA_UI])` to the guarantee and runs it for the 17 templates in
  light, dark and vivid modes; a template that fails draws the selected state's 2 px border in `creator-fg` instead of
  the accent. Unavailable days are `creator-fg-muted` plus a glyph and a struck number (§8), never `fg-disabled`. Flat:
  no shadows (ADR 0037).
- **Never colour alone:** the chosen time carries a check glyph and a 2 px border, today a dot. Under forced colours
  (Windows high contrast) the accent fill vanishes, so the glyph and the border carry the state; the picker e2e runs
  with `forcedColors: 'active'`.
- 44 px targets (§8's strip arithmetic); fields with a 3:1 boundary; errors in a summary plus inline; no timed step
  except the optional code hold, which states its end as a clock time and can be extended.
- Arabic: mirrored layout, Latin digits and the Gregorian calendar pinned (§6), times and ranges inside
  `<bdi dir="ltr">` via `ltrIslands`, `formatRange` so start reads before end, `dir=ltr` on e-mail and phone fields and
  `dir=auto` on name and address; the week chevrons join `icons-rtl-app.spec.ts`. Plan B1 fixes the Arabic face first.
- Gates: axe (wcag2a/aa/21a/21aa/22aa) on every booking screen in de, en and ar, light and dark, at 320, 360×640 with
  the on-screen keyboard open, 390, 768, 1024 and 1440, with `reducedMotion` both ways, and on the booking block in all
  17 templates; a keyboard-only booking, reschedule and cancel; `focus-not-obscured-app.spec.ts` with the step-2 bar;
  reflow at 320 px.

### 19. Motion

- **One transition for the flow, with and without JavaScript:** the opacity cross-fade at `--duration-standard` that
  `app/creator-motion.css` already gives creator documents under `prefers-reduced-motion: no-preference`. The island
  does the same fade on its in-place step changes; no `--step` slide, nothing animates `filter`.
- The step-2 bar appears in place, at most with that fade; it never slides (it would move under the keyboard).
- The slot skeleton pulses only under `motion-safe` (the kit's `Skeleton` already does, `packages/ui/src/skeleton.tsx:7`).
- The dashboard adds no motion (§14). Plan item D2's "React ViewTransition for dashboard pushed screens and tab changes"
  is outside this ADR; bookings' panes do not use it (Owner decisions, 20).

### 20. Dark mode

- **The flow** looks exactly like the creator's page, which has no theme script (`app/u/[username]/layout.tsx:25`): a
  dark template is dark, a light one light, whatever the visitor's system says. When the plan's opt-in auto mode for
  creator pages (D4, its own ADR) lands, `/b` follows it with the same CSS rule and no script. Acceptance now: screenshots
  with `colorScheme: 'dark'` equal the page's own look in every template; after the auto mode, dark in a dark scheme with
  axe 0 in both. **Built (2026-12-23):** [0133](0133-automatic-light-and-dark.md); `flow-view.tsx` prints the rule inside its
  frame, and a page without the mode prints what it did.
- **The manage page** follows the system through the product tokens (§9), without a ThemeSwitch or storage; acceptance
  in both schemes.
- **E-mails** as §11, checked in Apple Mail dark, Gmail Android dark (forced inversion) and Outlook.com dark in slice 5's
  client matrix, and by a unit test for the shell's meta tags.
- **The dashboard's TimeGrid** separates its kinds without tint (§14), in the console palette's light and dark.

### 21. Counting

- The beacon keeps counting taps on the booking block and the derived action through `data-block` (ADR 0081); no new
  beacon kind, nothing personal. `/b` renders no beacon.
- Conversions come from the bookings table: `my_booking_stats(from, to)` per creator-local day (requested, confirmed,
  cancelled, no-show, completed), shown in Buchungen and as one line in Stats beside "Taps auf Termin buchen".

### 22. Plans

- Wave 1 is free on every plan, with §10's caps for everyone (the precedent of ADR 0098 and ADR 0104); recorded as an
  owner decision. Pricing's Free plan gets `pricing.free.lines.bookings`, which says "now" only when
  `siteState().bookings` is true, else nothing; the reminder and calendar lines follow their own switches.
- Any Pro gate (Google and Microsoft sync, more than three services, removing "über Linkyo" from the sender) is the
  founder's; every cap is read from `features/bookings/limits.ts`, and a gate would use `has_pro()` in SQL, never a
  client check.

### 23. iOS

- The dashboard's Buchungen screens run in the app's web view (ADR 0088); `.ics` downloads go through the bridge's
  `download` message, as `remind()` does. Creators learn of new bookings by e-mail.
- There is no Swift block mirror to extend (`apps/ios` holds the app shell, widget and share stubs and the design-system
  package only); the app shows creator pages through the web, so the `booking` block needs nothing native.
- Later, in their own slices: `GET /api/app/bookings/next` (bearer, ADR 0088's answer table: 401, 503, 429, 405 with
  `Allow`) for a widget, and APNs for "Neue Buchung" (the unused `APNS_*` variables).

### 24. Budgets

| Surface | Budget |
|---|---|
| Creator page code (`/u/[username]`, `/[locale]/p/[slug]`) | +0 B (block, merge and derived action are server modules); checked by a ratchet, `PAGE_CODE_RATCHETS` in `scripts/check-route-budgets.mjs` (32,100 B and 33,900 B; since 24 December 2026 the public page alone, 22,900 B, see the notes under this table) |
| `/b/[key]` and `/[locale]/p/[slug]/termin` page code | ≤ 35 KB (ADR 0008's creator budget); each step's island (the entry and that step's chunk) ≤ 12 KB gzip; no `zod`, no `@linkyo/blocks` root value import, no date library (an import-graph test that follows dynamic `import()`, and the budget script for every chunk after the first load) |
| `/[locale]/termin` (manage) first load | ≤ the checkout pages' budget; a new entry in `scripts/check-route-budgets.mjs` |
| `/app` first load | ≤ +0.6 KB (a ratchet, `FIRST_LOAD_RATCHETS`: 339,228 B, then 335,500 B, and 304,300 B since 24 December 2026; since then it stands 2 % over what was measured and does not notice 0.6 KB: compare `--json` before and after; see the notes under this table) |
| `/app/bookings` first load | ≤ 420 KB gzip, a new entry in `scripts/check-route-budgets.mjs` |
| Slot API | p95 ≤ 300 ms in fra1 for 7 days |
| `/termin` LCP | ≤ 1.8 s on Lighthouse mobile; CLS 0 |

Home's baseline moved once without bookings. Chili Massage's page work (merged into the release on 21 December 2026)
adds 290 B gzip to `/app`'s first load: 198 B for its two maps, whose blurred placeholders sit in the sample pictures
(`features/previews/preview-media.ts`, which `directions/shared/media.ts` brings into Home), and 95 B for the links'
list look in the creator theme (`@linkyo/tokens/creator`). Neither is bookings. So the first load before bookings is
338,598 B, and the ratchet stands at 338,598 B plus the 600 B allowed: 339,198 B, not rounded down. Measured with
`check-route-budgets.mjs --json`, chunk by chunk, on the release build against the dev build at `90f688b` (338,866 B
there, 339,156 B with Chili's work; the framework the same to the byte).

It moved a second time without bookings on 22 December 2026, by 30 B: Chili Massage's three clip stills are named by
their content (`chili-clip-oil.41350cca.jpg`, ADR 0094), so they can be served for a year and a new still is a new
address, and the names sit in the sample registry Home loads (`features/examples/clip-stills.ts`). Measured the same
way: 339,195 B before, 339,223 B after. The registry's chunk grows by 35 B (22 B of them the three hashes, which do
not compress, the rest the helper that builds the addresses), two other chunks shrink by 7 B, the framework is the same
to the byte. So the ratchet stands at 339,228 B (339,198 B and 30 B).

It did not move after the merge with B5 (22 December 2026, `rel-b5`). The production-shape build
(`scripts/build-production-shape.mjs`), which weighs Home 19 to 23 B more than the demo build, measured 339,242 B there,
14 B over, while the demo build without bookings measured 339,221 B: since `90f688b` with Chili's work (339,156 B) the
release had added 65 B to Home and the ratchet 30 B. B5 adds nothing to Home's first load (its own build with bookings
on: 339,139 B, B6's 338,849 B and Chili's 290 B). Instead of a raise, the three still addresses in
`features/examples/clip-stills.ts` are written out whole rather than built by a helper from key and hash, which takes
44 B off every `/app` route's first load: Home is 339,177 B on the demo build without bookings and 339,198 B on
the production shape, against the same 339,228 B.

It did not move with H2.1, H3.1 and H3.3 either (22 December 2026, [ADR 0128](0128-before-the-bookings-flag.md)). The
listener for failure reports is paid for by the dashboard's "not found" screen, which now loads when it is shown, and
the team console's customers no longer come with every dashboard screen: Home is 338,662 B on the demo build and
338,649 B with real accounts (at `9c79091c`; the production shape was not measured there). Creator pages:
`/u/[username]` 32,095 B of page code, `/[locale]/p/[slug]` 34,972 B, over its 33,900 B before this phase as well
(Chili Massage).

It came down on 23 December 2026 ([ADR 0127](0127-design-system-v3.md), D2.3 to D2.7). The adoption of the kit took
3.7 KB out of Home, which the 600 B were never meant to cover, so the ratchet went down with it: 334,865 B on that demo
build plus the same 600 B, rounded up to 335,500 B. The figures above are measured against the 339,228 B of their time.

Phase H1 moved both kinds of ratchet ([ADR 0137](0137-what-a-page-loads-first.md)), again without bookings: the public
page (`/u/[username]`) is held to 22,900 B (22,747 B measured and 100 B, rounded up), Home to 304,300 B (298,320 B and 2
%). What bookings bring to Home comes after its first load, in a place Home keeps for it. The example page
(`/[locale]/p/[slug]`) has no page-code ratchet any more. Its code grows with the pages the team prepares there, Chili
Massage's among them, so it stood over its 33,900 B through several releases for work that was wanted, and a check that
is always red checks nothing. The 35 KB of every creator page are its limit (25,625 B now).

Paid appointments and the withdrawal ([0143](0143-withdrawal-for-appointments.md), 2026-12-25) moved no limit; that record has the
figures.

### 25. Tests

- **Unit (vitest):**
  - `slots.ts` with the zone fixtures; the integer hours rule (a slot ending at 24:00, a slot crossing midnight);
    `except_booking` (a 15-minute move onto its own time); buffers and travel times against bookings and busy spans;
  - holidays 2026–2035 per state, next year's included; partial holidays not closed by default;
  - zone aliases (Kiev and Kyiv), an invalid visitor zone falling back, Node offsets against the fixture;
  - `zone-names.ts` search: "دبي" finds Asia/Dubai, "Mitteleuropäische Zeit" finds Europe/Berlin;
  - pinned formatters (Gregorian, Latin digits, hour cycle by language and region), week start by locale;
  - `lib/ics.ts` (folding, escaping, injection, REQUEST/CANCEL, SEQUENCE, UID without a host, ORGANIZER the sender,
    one ATTENDEE per copy, the creator's copy without a manage link, Arabic over 75 octets, a round trip through a
    test-only parser); the feed builder never adds a manage link, e-mail, phone or address;
  - add-to-calendar addresses (no manage link in any of them); token, code and receipt derivation; the self-locating
    token verified under the current and the previous secret (a rotation: links made before and after both open for 30
    days, neither after); the § 312j label by price mode and approval in three languages, and no booking string equal
    to a checkout string; the limits mirror; e-mail normalisation; the IP key for IPv6 /64;
  - `strip-links.ts` (an e-mail whose owner text holds a URL comes out without it), `video-link.ts`, From-name
    sanitising;
  - e-mail templates (three languages, RTL, no remote content, only the allowed links, discreet subjects, the shell's
    color-scheme meta); `EmailMessage` attachments, from name and headers in the capture and TEM senders; the TEM
    timeout and the permanent/transient split;
  - the outbox sender's TypeScript side with a fake clock: backoff; two reminders; superseded reminders; no reminder
    after the start when the job resumes late; none for a booking that is not confirmed; the `reminders_on` switch
    passed through. (That an inline send and a job run never both send is a property of SQL, proven in pgTAP and
    `@real` below, not here.);
  - `withBookingOffer`: byte-equal without an offer-related part; links, bar action and contact primary dropped when the
    offer is null; one derived action at most;
  - `import-rows.ts` on Chili, Moritz, Mira and Sarah; the merged `csvCell`; the add-search "Termine" test; the palette
    words; the build guard.
- **Database (pgTAP, `supabase/tests/bookings.test.sql`, `bookings_scheduler.test.sql`, `bookings_calendars.test.sql`,
  `bookings_team.test.sql`):**
  - RLS as visitor, customer, other customer, owner and each team role;
  - an overlapping second booking **inserted directly** raises 23P01 (the constraint's proof, bypassing the function);
  - the integer hours check, buffers, travel, notice, window, cap, closed day, time off, computed holidays in the
    following year, opened and closed holiday overrides; checks under the session zones UTC and America/Los_Angeles;
  - idempotency (same key and hash: one row; same key, other hash: `key_reuse`); a reschedule retried with the same key
    moves once; a move to the same time is a no-op; a 15-minute move onto its own time is allowed;
  - the reference retry (a forced collision);
  - the tick against the owner's decision in both sequential orders (tick first: decide changes 0 rows; decide first:
    the tick skips the row); the race itself is `@real` below;
  - a hold's code confirmed under auto approval (`confirmed`), under manual (`requested` with its expiry computed then)
    and under manual less than 15 minutes ahead (`expired`, `notice`);
  - owner moves leave `reschedules` unchanged; an owner add outside the hours answers warnings, then succeeds with
    `override`; an overlap still raises `taken`;
  - the offer is null for an unpublished, unconfirmed, un-onboarded, suspended or paused page, for a handle whose
    `public_page()` is null while `booking_settings.enabled` is true, and for a hidden `profile.bookings` target; a
    health answer "yes" closes it and `hours` stays; the AVV grace on both sides of the 30-day boundary;
  - limits: escalation to `pending_code`, the IPv6 /64 key, the global cap, the account's open-hold cap (the sixth
    escalated booking refused, an unescalated one confirmed), code resends (3) with tries kept, one extension, owner-added
    e-mail caps (20 and 5); `lock_timeout` raises 55P03 when the settings row stays locked;
  - the outbox key with two reminders and code resends; resend and correction reset the row (no 23505); two link
    resends of a day insert two rows; the deletion trigger's `cancelled` row and snapshot carry `sequence + 1`;
    per-kind expiry; after a correction the link resend for the old HMAC finds nothing;
  - claims: a claimed first-send row is never returned by `booking_notifications_claim` or `_claim_ids` before
    `claimed_until`; a `done` with a stale claim changes nothing; with `reminders_on = false` a due reminder becomes
    `superseded` and is not returned;
  - code hashes not selectable by `authenticated`; the notification-address code's 5 tries and 10 minutes;
  - `worker_call`: only the enum, the origin check (http refused unless Vault's `worker_env` is `local`), no execute
    for `public`, `anon`, `authenticated` or `service_role`; `anon` and `authenticated` can select neither `net.http_request_queue` nor `net._http_response`
    and cannot execute `net.http_post`;
  - purge with a fixed clock, including `email_hmac`, `cancel_reason` and outbox snapshots, and never-confirmed
    `pending_code` rows gone after 1 day; `booking_owner_forget` and `booking_visitor_forget` clearing `cancel_reason`;
    the deletion trigger;
    `booking_cancel_all_future`; masked team reads; aal1 refused for contact, cancel and find;
  - `ai.test.sql`'s cron list updated; holiday and zone fixtures equal to the TypeScript side; zone offsets for the
    parity script.
- **Concurrency (`@real`, Node, local stack):**
  - 20 parallel `POST /api/bookings/<name>` on one time, each with its own `x-forwarded-for` (the per-test pattern of
    `e2e/real.ts:59`), give exactly one 201 and nineteen 409 `taken` from `booking_slot_allowed`; the same idempotency
    key twice gives one booking and one captured e-mail;
  - the tick against the owner's decision over two direct database connections, each holding its transaction with
    `pg_sleep(2)`, in both orders: one status change, one event, one visitor notification (§5);
  - the create route's inline send and a direct job call fired at once: exactly one captured mail (§12);
  - with `LINKYO_BOOKING_REMINDERS` unset, a due reminder is not captured and its row is `superseded`.
- **e2e (Playwright, demo and `@real` with `readCapturedMail`):**
  - book in at most 3 screens at 390×844 from the creator page, counting taps excluding text entry (§8): at most 6 for
    a one-option service, at most 8 for Chili's fixture (Hausbesuch, then 90 minutes, with the address field); with
    Chili's fixture the first time is visible at 360×640; the derived action appears with the offer and disappears
    when bookings are switched off (no dead button), under manual publishing too; with the offer null a block with
    `hours: true` still shows the hours;
  - no-JS booking, including Back to step 3, an edit and a resubmit (a fresh key, no 422 loop), the month view as a
    table of links and "Datum wählen" as a link; keyboard-only booking, reschedule and cancel; the code screen (paste,
    one "Mehr Zeit", resend);
  - the language switch: below 640 px a `<details>` with `lang` and `hreflang` on each link; on step 3 the typed fields
    survive a switch and never appear in an address; hidden on the code and success screens;
  - the language switch: an Arabic visitor of a German page books in Arabic and receives Arabic e-mails and an Arabic
    manage link;
  - reschedule (same UID, SEQUENCE 1) and cancel (METHOD:CANCEL, SEQUENCE 2) proven by parsing captured invites; the
    creator's invite has no manage link;
  - success: the full address, "wird gesendet" then "gesendet" from the POSTed status, "Korrigieren" within 15 minutes
    once with the manage token; the success address alone, opened elsewhere, cannot correct; approval mode: "Anfrage
    senden", no calendar links; the `.ics` comes only from a POST;
  - the manage page by link and by code form; after the cut-off no buttons and the API refuses; GET on every manage
    address changes nothing; "Link erneut senden" answers the same for known and unknown addresses;
  - error states: a taken time, a stale `?start=`, a failing slot request, an empty window, a database outage
    (`error.tsx`);
  - server logs of the run contain no token, code or address; time zones Europe/Berlin, America/New_York and
    Asia/Dubai;
  - the setup sheet (no legal notice → its fields inline; the place details; the health "Ja" finish; the unpublished
    page's gate reason), at most 15 taps for each of three scripted kinds (coach video, agency video, Chili studio plus
    home visit), the maximum reported; example flows record no `/api/bookings` request and show the "Beispiel" banner
    on every step and "Beispiel-Buchung ansehen" as the button;
  - the dashboard: an owner cancel puts the visitor's e-mail into the capture mailbox within 10 seconds; detail →
    Verschieben → Datum and Back at each level; the toast names the person or says there is no e-mail; NextStep's
    button above y = 400 at 390×844 with "Nächste Buchungen" shown;
  - `creator-privacy-app.spec.ts` on `/termin`, the manage page and the example flow; `security-headers-app.spec.ts`
    proves the enforcing CSP on the new routes;
  - the step-2 bar clears the safe area and never covers the focused or the last time (`focus-not-obscured`);
  - widths 320, 360×640 with the keyboard open, 390, 768, 1024 and 1440 for the flow; the dashboard at 320, 390, 768 in
    both orientations, 1024, 1440 and 1920; forced colours; dark mode as §20; `console-theme-app.spec.ts` (no tint, no
    palette class) on Buchungen; touch targets; axe as §18.
- **Client matrix (slice 5, by hand, recorded):** Gmail web and Android (light and dark), Apple Mail macOS and iOS
  (light and dark), Outlook.com and Outlook desktop (invite accepted, moved and cancelled), one corporate link rewriter
  (the manage code works).
- **Lighthouse CI:** `/de/p/sarah-neumann/termin` mobile and desktop as errors at 0.9 performance and 1.0
  accessibility.

### 26. Rollout and go-live

- **Built and proven locally.** Every slice passes in demo mode and in real mode against the local stack (`dockerd &`
  in cloud sessions, `pnpm db:start`, `pnpm db:reset`, `pnpm db:test`, `pnpm db:lint`, `pnpm db:types`) with
  `EMAIL_TRANSPORT=capture`, `MAINTENANCE_SECRET=local-maint` and `NEXT_PUBLIC_BOOKINGS=1`, plus the `linkyo-qa-release`
  gates (`pnpm lint`, `pnpm typecheck`, `pnpm test`, a production build, Playwright with axe, phone and desktop
  screenshots). CI does the same.
- **Production shows nothing** until the owner's go-live steps, in this order, each with a read-only check written in
  `docs/SUPABASE_SETUP.md`:
  1. the read-only counts of reserved usernames and project slugs on the hosted project (§1);
  2. **every pending migration, in timestamp order**, as `docs/SUPABASE_SETUP.md` lists them by name (14–19, the
     booking migrations, `<ts>_client_errors.sql` and `<ts>_system_state.sql` of plan H3.1 and H3.3,
     `<ts>_team_mfa.sql` of H2.1, and whatever else is pending), one at a time with its check. One step, because
     `supabase db push` refuses a migration timestamped before the last applied one unless `--include-all` is given,
     and applying some now and an older one later would need exactly that. Nothing in a migration waits for a person:
     team MFA is enforced by a setting (step 10), not by a later migration;
  3. backups on the hosted project (Owner decisions, 14);
  4. the sending domain in TEM with SPF, DKIM and DMARC; the booking sender mailbox with its auto-reply; one real send
     confirming the `text/calendar; method=REQUEST` part;
  5. **real accounts on production**: `docs/SUPABASE_SETUP.md` step 2 (`NEXT_PUBLIC_SUPABASE_URL`, the publishable key
     and the service-role key into Vercel), which that document holds back on purpose until sign-in e-mails work (its
     step 4, here step 4 and the transport of step 6). This switches the live site from the demo to real accounts, and
     it is the owner's decision with its own check (a sign-up on production receives its code; `/<username>` of a test
     account renders). Without it `siteState().bookings` stays false and the launch check refuses (§16);
  6. Vercel variables: `EMAIL_TRANSPORT=tem`, `SCW_*`, `EMAIL_FROM`, `BOOKING_EMAIL_FROM`, `BOOKING_TOKEN_SECRET`,
     `BOOKING_WORKER_SECRET` (added 2026-12-22), `MAINTENANCE_SECRET`, `AI_IP_SALT_SECRET`;
  7. Vault: the origin and `BOOKING_WORKER_SECRET` as `worker_secret` (corrected 2026-12-22: not the maintenance secret,
     B5 review R8; never `worker_env`); one fresh heartbeat per job, which the jobs' rehearsal writes while bookings are
     still off (§12);
  8. the zone parity check against the hosted project;
  9. the texts: the AVV, the notice, the Datenschutz and AGB passages and the § 312j words are released
     ([0142](0142-owner-releases-legal-texts.md)); `LEGAL_RELEASED=1` once no page carries a mark (the launch guard counts
     them);
  10. team MFA: every team member enrols, then the owner switches enforcement on with
      `select public.team_mfa_require(true);`, which refuses while anybody is missing
      ([TEAM_MFA.md](../TEAM_MFA.md); it sets `team_settings.mfa_required`); the failure reports (H3.1, once the owner
      has approved their Datenschutz section: `NEXT_PUBLIC_ERROR_REPORTS=1`) and the System card with the booking
      heartbeat (H3.3) live ([ADR 0128](0128-before-the-bookings-flag.md));
  11. `node apps/web/scripts/check-bookings-live.mjs --site=https://<the live site>` prints "ready": migrations,
      heartbeats, Vault, parity, team MFA, legal texts, and a production build with real accounts (it fails on a demo
      build). It may run earlier: it says "waiting" while only step 9 is open;
  12. `NEXT_PUBLIC_BOOKINGS=1`, a redeploy without the build cache (the site's pages are static), the launch check once
      more, and a smoke test on a test account (book, receive, move, cancel);
  13. `LINKYO_BOOKING_REMINDERS=on` after a day of green heartbeats; until then the job supersedes every due reminder
      (§12).
- **Switching off:** unset the flag and redeploy, or a creator's own switch. Bookings stay in the database; derived
  actions vanish at once; booking blocks stop drawing.

## Rejected

- **An embedded third-party scheduler** (iframe or script): breaks "nothing third-party on creator pages" and the CSP,
  and hands visitor data to another controller.
- **Free times in the cached creator page, or an island on it:** wrong for up to 60 s, and `/p` has no budget for one.
- **A link block that Linkyo writes into the page on switch-on:** it waits for "Veröffentlichen" while the route is
  live, and stays as a dead primary action after switch-off; the derived action has neither problem.
- **One service per duration or place:** Chili's list would double and hit the service and row caps; options do it.
- **`public_booking_offer` with a gate of its own:** it drifted from `public_page()`'s conditions on day one.
- **Holidays inserted as rows once:** next year's holidays would be bookable.
- **A free-form `worker_call(path)`:** a crafted path moves the secret to another host.
- **`METHOD:PUBLISH` when the creator's address is hidden:** moves and cancellations would never update the visitor's
  calendar.
- **A language cookie or `Accept-Language` negotiation for the flow:** a cookie breaks the creator pages' promise; a
  negotiated language makes one address mean several pages.
- **Holding a time while the visitor types** (a countdown in step 3): a timed step for everyone (WCAG 2.2.1) to solve a
  race the constraint already solves; holds exist only for the code and approval paths.
- **Checking availability only in the app:** races across instances.
- **Visitor accounts or the sign-in code for visitors:** `handle_new_user` would give every visitor a profile and a page.
- **Booking data in the page document:** world-readable, and jobs would collide with the save guard.
- **Daily Vercel Cron for reminders, or a Vercel Pro dependency:** too coarse, or ties a core promise to a plan.
- **OAuth first:** weeks of verification, and buttons that cannot work until then.
- **A date library in the browser** (luxon about 70 KB, date-fns-tz about 20 KB): Intl covers what is needed.
- **A streaming iCal parser:** at the 8 MiB cap a linear pass over the returned string is bounded and simpler.
- **A consent checkbox:** the basis is the contract; a checkbox would suggest consent and could be withdrawn.

## Consequences

- Two RPCs per creator-page render, as today: `public_page()` and, with the flag on, `public_page_extras()` (feeds,
  offer and hours) instead of `public_event_feeds()`, falling back to it on a database without the bookings migration.
- Two new extensions (`btree_gist`, `pg_net`), Vault in use, four migrations, sixteen tables (fourteen in slice 1, two
  in slice 7; two more with [0143](0143-withdrawal-for-appointments.md)), four pg_cron jobs, two maintenance routes, two owner and team mail routes (`/api/bookings/owner`,
  `/api/admin/bookings`), one new secret (`BOOKING_TOKEN_SECRET`, with a 30-day previous-secret window on rotation that
  works because tokens are verified, not looked up by hash), a new internal root (`app/b`).
- Production must run real accounts before bookings can go live (§26 step 5): a change of the whole site, not only of
  bookings.
- A new block type every renderer draws (Poster's 17 templates; Gallery, Stage and Mosaic through a generic row
  fallback), `blocksShownNow` (`packages/blocks/src/events.ts:93`), the Add sheet and the help centre. No Swift work.
- The kit gains a creator tone used by bookings first and open to other creator-page interactions.
- A new skill `linkyo-bookings` (map, invariants, the checklist for a new calendar provider and a new holiday region).
- Follow-ups: group bookings with seats, team members as resources, deposits (Stripe Connect), CalDAV, an iOS widget,
  Austrian and Swiss holidays, health services with a text of their own.

## Change log (first draft → second draft)

Engineering review: E0 is its verdict, EG its gaps, EW its "wrong" items, in their order. Design review: D0, DG, DW.

| ID | Point | Answer |
|---|---|---|
| E0 | Sound core, not buildable as written; fix the "wrong" items before the SQL, add the gaps to acceptance | Every EW item is fixed in the text; every EG item is in the text and in "Build slices" acceptance. |
| EG1 | No status history | `booking_events` (§3), read in the detail (§14) and by the team (§15). |
| EG2 | Reschedule idempotency has no storage | Key and request hash in `booking_events`, unique per booking; same time is a no-op (§5). |
| EG3 | Moves must leave the booking out of its own checks | `except_booking` in `booking_slot_allowed`, availability and the engine (§4, §5, §6). |
| EG4 | Key reused with another payload | `request_hash`; 422 `key_reuse` (§3, §5). |
| EG5 | Error mapping incomplete | One answer map for every code, all time codes to step 2 with near times (§5). |
| EG6 | Status lookup not scoped | Scoped to the handle (§4). Third draft: `POST` with the key in the body, `{status, mail}`, no receipt (§4, §5, §8). |
| EG7 | Tick races the owner's decision | `for update skip locked` in the tick; guarded update with row count in decide (§5). |
| EG8 | No caps on code resends and "Mehr Zeit" | 3 resends with tries kept (§3, §10). Third draft: "Mehr Zeit" once, and a per-account cap on open holds (§10). |
| EG9 | Phishing relay through owner text | Owner-added e-mail caps (20, 5 for new accounts), links stripped, From sanitised, video link rule; the critique's "existing link-safety checks" do not exist (only `schema.ts:96`'s protocol rule and the IP block list, `auth.ts:56-60`), so the rule is new (§10). |
| EG10 | Moderation coverage | Pseudo-target `bookings`; which actions stop bookings; "Künftige Buchungen absagen" in every stopping dialog (§15). |
| EG11 | Inventory squatting, CGNAT | Thresholds escalate to `pending_code`; e-mail normalisation for the HMACs (§10). |
| EG12 | Form start time as a hard refusal | Soft signal leading to `pending_code` (§10). |
| EG13a | No from name | `fromName` on `EmailMessage`, mapped by TEM (§11). |
| EG13b | No fetch timeout | `AbortSignal.timeout(8000)`; the 2-minute lease outlasts it (§11, §12). |
| EG13c | No permanent/transient split | 4xx (not 408/429) permanent, failed at once; others back off (§11, §12). |
| EG13d | "Accepted" is not "delivered"; no bounce handling | Delivery states from TEM polling (webhook if B1 finds one); owner sees Angenommen, Zugestellt, Nicht zustellbar (§12). |
| EG13e | B1's TEM check must confirm `text/calendar; method=REQUEST` | The real-send check names that exact part, with the fallback recorded (§11; prerequisite P3). |
| EG14 | tzdata drift; canonical names | Parity script over 400 days (CI, launch, daily); canonical names via the alias map (§6). |
| EG15 | Validate `visitor_time_zone` | Server validation and canonicalisation; invalid → creator's zone (§6). |
| EG16a | 1 MiB cap too small; parse as a stream | Cap raised to 8 MiB for this caller (`safe-fetch.ts:108`, `:458`). Streaming rejected: safe-fetch returns one string (`:396`) and a linear pass is bounded at that size (§13, Rejected). Verified: `ical-import.test.ts` (an 8 MiB file within the time) and `safe-fetch.test.ts` ("reads a calendar of exactly 8 MiB with maxBytes 8 MiB, and refuses one byte more"). |
| EG16b | Fail closed after 6 h takes pages offline | `busy_stale` is the creator's choice (default open) with an e-mail alert (§3, §13). Verified: `bookings_calendars.test.sql` (sections 9 and 10) and `bookings-calendars-real` ("a stale calendar alerts once a day and follows busy_stale"). |
| EG16c | A refresh inside a slot request breaks p95 | Refresh scheduled in `after()`, last copy served (§13). Verified: the slots route's unit ("answers an old copy as it is and reads the calendar once, after the answer"), `bookings-calendars-real` ("a slot request never fetches; an old copy is refreshed after the answer") and `bookings-load-real` with three calendars. |
| EG16d | safe-fetch must allow text/calendar | Already true: parameters are cut before the check (`safe-fetch.ts:346-347`) and an exact type match passes (`:233-236`); a test is added, no change needed (§13). Verified: `safe-fetch.test.ts` ("reads a calendar sent as text/calendar; charset=UTF-8 …"). |
| EG16e | Buffers against busy blocks? | Yes: busy spans count as bookings without own buffers (§5, §13). Verified: `bookings_calendars.test.sql` (section 10), `slots.test.ts`, the property test `slots-sql.test.ts` and `bookings-calendars-real` ("a busy event blocks a time; buffers and travel apply"). |
| EG17 | Manage page needs JS; link rewriters | Code form with reference and manage code; rewriters in the client matrix (§9, §25). |
| EG18a | No creator-side erasure | `booking_owner_forget` (§4, §14, §17). |
| EG18b | Art. 13 notice in the creator's name | Generated per creator in the visitor's language (§17). |
| EG18c | `email_hmac` retention | Purged with the personal fields (§3, §17). |
| EG18d | Health data (C-21/23) | No health services in wave 1: setup question, word list, closed offer (§17). |
| EG19 | Account deletion sends synchronously | Deletion trigger enqueues; the route only wakes the job in `after()` (§17). |
| EG20 | `reference` collisions | Retry loop on `bookings_reference_key` (§5). |
| EG21 | CSV holds visitor text; two `csvCell` copies | One formula-safe `csvCell` in `lib/csv.ts`, merged in slice 6 (§14). |
| EG22 | `now()` read before the lock | `clock_timestamp()` after the lock (§5). |
| EG23 | Sixteen tests to add | All in §25: two reminders, code resend, retried reschedule, 15-minute self-move, tick vs decide, after() vs job, no late reminder, null offer for unpublished/unconfirmed/un-onboarded, IPv6 /64, invalid zone, owner mail cap, `worker_call` and grants, owner `.ics` without manage link, offset parity, next year's holidays, owner text with a URL. |
| EW1 | Outbox key collides (two reminders, code resend, admin resend) | Key adds `nth`; resend resets the row (§3, §12). |
| EW2 | Inline `after()` races the job | First sends inserted claimed; the job takes expired leases only (§5, §12). |
| EW3 | `worker_call(path)` leaks the secret; pg_net grants | Enum of jobs, origin check, execute revoked from everyone but the owner, `net` usage revoked and tested (§12, §25). |
| EW4 | `public_booking_offer` skips `public_page()`'s gate | The offer is computed only from `public_page()`'s result; pause read from the shown page (§4). |
| EW5 | SQL hours check passes slots past midnight | Local date plus integer minutes for start and end; gap detection only in TS (§6). |
| EW6 | The concurrency test cannot pass | Distinct `x-forwarded-for` per request; constraint proven by a direct pgTAP insert (§25). |
| EW7 | `ai.test.sql`'s cron array; rollback header | Updated in each slice that schedules; rollback headers in every migration (§3, §12). |
| EW8 | Renamed `termin` projects would not redirect | The booking route falls back to the `was` lookup; SQL first, then web (§1). |
| EW9 | `termin` etc. not reserved as usernames | Five usernames reserved after a count (§1). |
| EW10 | IP limits by full IPv6 address | `addressKey` /64 hashed (§10). |
| EW11 | `requested` expiry ignores the start | `least(t + 24 h, starts_at − 30 min)`; refused under 15 minutes (§5). |
| EW12 | Reminder rule incomplete | Only `confirmed`, same sequence, before `starts_at − 15 min`; per-kind expiry; rows written at confirmation (§12). |
| EW13 | Manage link in the creator's invite | Creator copy carries the dashboard link; the feed never a manage link (§13). Verified for the feed: `feed.test.ts` ("never adds a manage link, e-mail, phone or address") and `bookings-calendars-real` ("the feed subscribes, rotation kills the old address"). |
| EW14 | ORGANIZER = the creator; PUBLISH when hidden | ORGANIZER = the booking sender, always REQUEST/CANCEL. Partly not taken: "visitor and creator as ATTENDEE" in one file would print the creator's address into the visitor's invite, so each copy names only its own recipient (§13). |
| EW15 | UID host from an open domain | UID is the bare booking UUID (§13). |
| EW16 | Holidays as rows | Computed from `holiday_region` in TS and SQL; per-date overrides; partial holidays offered (§6). |
| EW17 | Auto-created link block | Removed; the action is derived at render and filtered when the offer is null (§7). |
| EW18 | pg_net 10 s vs a 45 s job | Route answers 202 and works in `after()`; pg_net timeout 5 s (§12). |
| EW19 | "Gesendet" before the send | "wird gesendet", then the real state from the status (§8). |
| EW20 | CSP is report-only | Enforcing CSP on every new route from day one (§17). |
| EW21 | Creator address visible by default; unverified `notify_email` | `reply_to_visible` default false; code verification (§3, §11, §17). |
| EW22 | `ip_hash` kept on the booking | Removed from `bookings`; only in `booking_limits` (§3). |
| EW23 | Snapshots keep PII | Emptied on send, fail or expiry and by every forget path (§12, §17). |
| EW24 | AVV bump switches everyone off | 30-day grace with a banner (§17). |
| EW25 | Outbox rows deleted when sent, unreadable | Kept with `sent_at` and an empty snapshot; `my_booking_notifications` (§12). |
| D0 | Not ready as ordered: order, theming, data model, the word "Termine" | Decision 14 and "Build slices" (order); §18 (creator tone); §3 (options and places); §1 (Buchungen). |
| DG1 | Visitor language undefined | §2: page language by default, `?lang=` switch through a new root, no cookie. |
| DG2a | No free time in the window | "Bis <date> ist nichts frei" with contact ways (§8). |
| DG2b | Slot request fails | Inline retry; day links keep working (§8). |
| DG2c | Stale `?start=` | Re-checked on render, back to step 2 (§8). |
| DG2d | Wording for notice, window, closed, cap, limit | The answer map (§5). |
| DG2e | No `error.tsx` under `app/u` | `app/b/[key]/error.tsx` (the flow moved to its own root; §8). |
| DG2f | Lost e-mail, no way back | "Link erneut senden", scoped, generic, limited (§9, §10). |
| DG2g | Code screen unspecified | §8: one-time-code field, paste, clock-time validity, "Mehr Zeit" without moving focus. |
| DG3 | Dark mode for flow, e-mails, manage page, TimeGrid | §20, §11, §9, §14. |
| DG4 | Zone naming unworkable | longGeneric plus offset; ~80-zone city table in three languages fed to `normalizeQuery`; vitest (§6, §25). |
| DG5 | Picker accessibility gaps | Forced colours (§18), Gregorian pin (§6; Node 22 already resolves `ar-SA` to Gregorian, browsers have not, so the pin stays), hour cycle (§6), RTL chevrons (§18), `dir` on fields (§8), one day semantics (§8), week start from the locale (§6). |
| DG6 | 360 px and tablets missing; sticky bar over fields; foot bars | Gates at 360×640 with keyboard and 768 (§18, §25); step 3 button inline (§8); no dock, privacy bar or QR panel on `/termin` (§8). |
| DG7 | Setup effort underestimated | One setup sheet with legal inline, import from the page, "Mehr Optionen", ≤ 15 taps measured (§14). |
| DG8 | Duplicated content | Hours from one source with `hours: true` (§7); the block can replace Chili's rows (§14); `shop`'s booking question (§14). |
| DG9 | Home priority undefined | One NextStep task; "Nächste Buchungen" placed relative to the notice slot (§14). |
| DG10 | Hard to reach on phones | PWA shortcut, Home's task and card, palette words (§14). Third draft: the avatar menu does not exist (ADR 0061) and the Settings row is an owner question. |
| DG11 | Missing dashboard pieces | Search, "Gehe zu Datum", TimeGrid from `md` landscape, "Verschieben" with the visitor's pieces and zone line, polling on focus (§14). |
| DG12 | Manage page UX | Checkout-style header with the creator's avatar and accent; step 2 reused with the booking pinned; "Neuen Termin buchen" after a cancel (§9). |
| DG13 | Motion defined twice | One cross-fade for both; the bar appears in place; skeleton still under reduced motion (§19). |
| DG14 | Laufbahn move hidden in B4 | Its own prerequisite P5 with a pixel diff ("Build slices"). |
| DW1 | D1 waits behind the booking phases | D1 is prerequisite P2, before any booking slice (Decision 14, "Build slices"). |
| DW2 | Booking screens on a kit that does not exist | B1's kit list merged into D2 items 1–2, landed as P4 before slices 4 and 6. |
| DW3 | Kit pieces cannot take creator themes | `tone="creator"` on the creator roles; unavailable days `creator-fg-muted` plus a word; axe over 17 templates (§18). |
| DW4 | Model cannot express Chili, Mira, Moritz | Options {minutes, place, price}, places as a set, place chosen in step 2, visit address and travel time, payment line (§3, §8). Partly inaccurate: Chili's page lists six treatments, not ten (`chili.ts:221-226`; the header comment at `:11` says ten), so duplication would give 13 option-services, still the wrong model. |
| DW5 | "Termine" already taken | Place "Buchungen"; add-search keywords split with a test (§1). Two additions: `de.json:2771` and `:2807` already use "Termine" for appointments (reworded in slice 6), and "Bookings"/"الحجوزات" also occur in the media kit (`en.json:695`, `ar.json:695`), kept apart by context and a palette test (§1). |
| DW6 | Three-step promise breaks | Always three steps, step 1 shown done; "Wo?" and "Dauer" radio groups in step 2; `place` and `minutes` on the deep link (§1, §8). |
| DW7 | 7-day strip does not fit 360 px | Arrows and month above; 7 columns with 0–2 px gaps from 360, 5 below; "Datum wählen"; one date control per width (§8). |
| DW8 | Auto-created hero button: dead ends, duplicates | Derived action filtered with the offer; switch row explains publishing; at most one action per kind (§7). |
| DW9 | Approval mode wrong in the flow | "Anfrage senden" and its § 312j variant; "Anfrage gesendet, noch nicht bestätigt" without calendar links (§8). |
| DW10 | Masked e-mail on the success view | Full address in the first render, masked after 2 minutes on reload, "Korrigieren" within 15 minutes (§8). |
| DW11 | Bookings launch before team MFA | aal2 required in SQL; H2.1, H3.1 and H3.3 are go-live steps before the flag (§15, §26). |
| DW12 | Holidays as rows; Mon–Fri default wrong for Arabic weeks | Computed holidays (§6); default week and week start from region and locale, asked on the first hours screen (§6, §14). |
| DW13 | No health-like kinds | "Diskrete E-Mails" setting, default on for `lawyer` and `business` (§3, §11); real coach examples (Coach Yara `catalog-b.ts:61`, Sarah Neumann `catalog-c.ts:280`) in the example flows (§16). Partly inaccurate: Chili's preview has no kind (`features/previews/registry.ts:189-197`); the conclusion stands. |
| DW14 | D2's dashboard tab motion conflicts with ADR 0061 | Bookings add no tab motion (§14, §19); limiting D2's ViewTransition to pushed screens or amending 0061 is a plan decision for the owner (Owner decisions, 20). |
| DW15 | Seven panes | Four: Buchungen (with an "Anfragen" filter), Leistungen, Zeiten, Einstellungen (§14). Third draft: Übersicht · Leistungen · Zeiten · Optionen (§1, §14). |

**Found while revising** (not in either review): the first draft promised a Swift block mirror that does not exist
(`apps/ios` has no block code; §23); `proxy.ts` drops the query on rewrite (`:25`), so the mapping copies it (§1); a
root layout cannot read `?lang=` (§2); the no-JavaScript success view cannot show a manage link without putting the
token into a GET address, so it points to the e-mail (§8). Third draft: step 3 without JavaScript now answers 200 with
the success view itself, the token only in hidden form fields, so "Korrigieren" works there too (§8).

## Change log (second draft → third draft)

Both critics' second pass, in their order. Every point was checked against the code; none was rejected.

| Point | Answer |
|---|---|
| EW4: the offer cannot be computed from `public_page()` alone | `booking_offer_for(profile_id, shown)`; `public_page_extras` resolves `profile_id` itself, because `public_page()` returns `{page, theme, legal, updatedAt}` only (`20261204100000_manual_publishing.sql:247-276`) (§4, §5). |
| EW8: `termin` falls through to `isSecondPart` with the flag off | Mapped explicitly, `termin` and `termine`, whatever the flag says; the old-project rules and a proxy test (§1, slice 3). |
| EW19 + EG6: the status lookup leaks through GET and cannot report the mail | `POST …/status` returning `{status, mail}` (§4, §5, §8). |
| EW1: the outbox key collides on correction and link resend | A correction and a resend reset the row; `link_resend` and the other bookingless kinds carry a null `booking_id` and a `dedupe_key`; the deletion trigger writes `sequence + 1` (§3, §12, §17). |
| EW12: reminders written while the switch is off | `booking_notifications_claim(max, lease, reminders_on)`; due reminders become `superseded` while off; tests (§4, §12, §25). |
| EG11: holds squat times; "Mehr Zeit" repeats | At most 5 open holds per account (`MAX_OPEN_HOLDS`), "Mehr Zeit" once for 10 minutes (§5, §8, §10). |
| EW24: the AVV grace has no version history | `booking_dpa_versions`; the grace in SQL with pgTAP at 29 d 23 h and 30 d 1 min (§3, §17). |
| EG7: tick versus decide cannot be proven with `pg_sleep` inside the function | A sequential pgTAP case plus an `@real` test over two connections, each holding its transaction (§5, §25). |
| EW2: inline send versus the job proven only in units | pgTAP on the claims and an `@real` test firing both (§12, §25, slice 5). |
| The receipt lets anyone with the address correct the e-mail | "Korrigieren" needs the manage token only; the receipt is display-only; an e2e proves the address alone cannot correct (§8, §9). |
| `booking_email_correct` lacks the HMACs | It takes `email_hmac` and `global_hmac` (§4). |
| `admin_booking_find` compares a hash the team cannot compute | It compares `visitor_email` in clear, team-only with aal2 (§4, §15, §17). |
| Rotating the token secret breaks every link | Self-locating tokens `<id>.<mac>`, checked under the current and the previous secret; `token_version`; a rotation unit test (§3, §9, §16, §25). |
| `booking_by_code` and `code_hash` mean two things | The hold code is `hold_code_hash/tries/sends`; the manage code is never stored, the route checks it through `booking_id_by_reference` (§3, §4, §9). |
| `public_page_extras` breaks tour dates on a database without the bookings migration | Called only with the flag on; on PGRST202 it falls back to `public_event_feeds` (§4, §16). |
| Owner actions that send mail have no route to send from | `POST /api/bookings/owner` with the account's JWT (the `app/api/account/publish/route.ts` precedent), unclaimed rows claimed by `booking_notifications_claim_ids`; team actions through `/api/admin/bookings` (§4, §14, §15). |
| B3's acceptance needs a code from a mail nothing sends yet | Code confirmation moved to slice 5 with `readCapturedMail` (Build slices 3 and 5). |
| Production runs the demo, so "live" means nothing | Real accounts first (`docs/SUPABASE_SETUP.md` step 2, now "Not done, on purpose"); `siteState().bookings` needs them; a production build with the flag and no real accounts fails (§16, §26, owner decision 26). |
| Hosted migrations out of order; MFA as a late migration blocks every later one | One step applies all pending migrations in timestamp order; MFA enforcement is a setting, `team_settings.mfa_required` (§26, owner decision 30). |
| A wrong secret answers 401 | 404, as every maintenance route (`lib/server/maintenance.ts`, ADR 0097) (§12, slice 5). |
| storage-purge and report-digest would time out under pg_net | 202 at once with `after()`, in their own migration `<ts>_maintenance_jobs.sql` (§12, owner decision 29). |
| The origin regex accepts http on the hosted project | http only with Vault `worker_env = local` (§12, §25). |
| `cancel_reason` outlives the booking; expired holds stay | Retention clears `cancel_reason`; expired `pending_code` rows go after 1 day (§9, §17). |
| Mails without an outbox kind | `notify_email_code` and `calendar_stale`, with `notify_code_hash/tries/expires_at` on `booking_settings` (§3, §11, §13). |
| `.ics` by GET leaks the token into logs | `POST /api/bookings/ics`; no `.ics` link in any e-mail (the file is attached) (§9, §13). |
| An escalated hold skips manual approval | A hold's confirmed code goes to `requested` under manual approval (§5). |
| Owner moves use up the visitor's reschedules | Only the visitor's moves count (§3, §5, §9). |
| The hours rule breaks on the fall-back day | Start wall minute plus elapsed minutes, with fixtures (§6). |
| A block named `bookings` would be moderated | Target `profile.bookings`; the schema refuses block ids starting with `profile.` (`packages/blocks/src/schema.ts:808-809`), as `profile.mediaKit` (§15, slice 8). |
| Locks can queue a request for 60 s | `lock_timeout` 3 s, 55P03 → 503 `busy_retry` with Retry-After 2 (§4, §5). |
| Opening hours vanish and the D4.3 pill is cached stale | `hours` returned beside the offer; the pill rendered on the client only (§4, §7). |
| A no-JS resubmit with a used key dead-ends | `key_reuse` re-renders the step with a fresh key (§5, §8). |
| G10: an avatar menu that does not exist | No avatar menu (ADR 0061:70-78, `shell.tsx`); the Settings row is [owner: ADR 0061] (§14, owner decision 21). |
| W5: words drift across de, en, ar | §1's word table and "One spelling, one meaning": Arabic feeds renamed to عروض, one tanween spelling with a codemod and a lint, no string shared with checkout (§1, slice 6). |
| W6: step 1 as radios; no tap budget | Link cards; taps counted and budgeted (§8, §18, slice 4). |
| G7: setup misses place details, health, the unpublished gate, the AVV | A place-details sub-step, the health "Ja" finish, the gate reason with its action, the AVV summary; at most 15 taps for each of three kinds, the maximum reported (§14). |
| G8: free-text hours replaced, hours gone while the offer is null | Free text kept, the opening-hours question asked, hours shown while the offer is null (§7, §14). |
| G4 + G1: zone line and language switch crowd the bar | Zone line only when it helps; the switch a `<details>` below 640 px; a POST on step 3; hidden on code and success (§2, §6, §8). |
| G5 + G6 + W7: unavailable days by colour only; Arabic weekdays too wide; the month view needs JS | Struck date with an en dash and a legend; `narrow` weekdays in Arabic; a `<table>` without JS and `?view=month`; three taps to another month's date; compact Segmented rows (§8, §18). |
| W3: accent on surface unchecked | `accent/surface` added to the palette guarantee, with a creator-fg border fallback (§18, P4). |
| W8: previews and "always" strings forget the derived action | Previews draw it; "Buchungsbutton" in both "always" strings; a one-time notice (§7, slice 6). |
| G9: Home order before D5 | ProposalCard › prepared banner › PublishPanel › Nächste Buchungen › NextStep, NextStep above y = 400 (§14, slice 6). |
| W15: pane names | Übersicht · Leistungen · Zeiten · Optionen (§1, §14). |
| Arabic request word | "طلب حجز" (§1, §8). |
| English § 312j wording | "Book with obligation to pay" / "Request with obligation to pay" (§8, owner decision 22). |
| Owner add and move refused by visitor rules | Only overlap and buffers are hard; the rest are warnings with `override` (§5, §14, owner decision 28). |
| D4.3 pill | Client-only, only with `hours_are_opening` and a studio place (§7). |
| Example flows look real | "Beispiel" banner on every step, prefilled data, "Beispiel-Buchung ansehen" (§16). |
| Progress bar crowded | Labels only, a separate summary line (§8). |
| Home visits confirm unseen addresses | `booking_places.approval`, manual by default for visits (§3, §5, owner decision 27). |
| The toast says "Kund:in" | It names the person, or says no e-mail goes (§14). |
| Verschieben inside a sheet stack | A pushed view, with a Back e2e (§14, citing ADR 0061:139). |
| Holidays outside Germany | Asked and handled (§6, §14). |
| The owner's e-mails in the page's language | `owner_locale` (§3, §11). |
| "Zeit blockieren" | "Abwesenheit" / "Time off" / "إجازة" (§1, §14). |
| ADR 0067 contradicts the switch | A dated note in slice 3 (§2, owner decision 5). |
| The step-2 bar covers the last times | Safe-area padding and `scroll-padding` (§8). |

## Owner decisions

Each is decided here with the default the build follows; the owner can overturn any of them.

| # | Decision | Default |
|---|---|---|
| 1 | Words | Place "Buchungen" / "Bookings" / "الحجوزات"; action "Termin buchen" / "Book an appointment" / "احجز موعدًا" (bar: "Buchen" / "Book" / "احجز"); request "Anfrage" / "request" / "طلب حجز"; segment `termin` in every language (§1) |
| 2 | Service model | Options of duration × place × price; places studio, home visit (area, travel time, visitor address), video, phone |
| 3 | The page's booking action | Derived at render from the live offer (`page_action` on); Linkyo never writes a link block |
| 4 | Holidays and week | Computed from the German state at slot time, per-date overrides, partial holidays opt-in; default week from region and locale |
| 5 | Visitor language | The page's language; `?lang=` switch for de, en, ar; no cookie; a dated note in ADR 0067 (§2) |
| 6 | Calendar identity | ORGANIZER = the booking sender "<Name> über Linkyo"; UID = the booking UUID; the creator's address never in an invite |
| 7 | Privacy defaults | Replies to the creator off; notification address verified by code; feed without names |
| 8 | "Diskrete E-Mails" | On by default for `lawyer` and `business` |
| 9 | Health services | Not in wave 1, nor professions bound to secrecy; setup question and word list ([0142](0142-owner-releases-legal-texts.md)) |
| 10 | Success view | Full e-mail for 2 minutes, "Korrigieren" once within 15 minutes, authorised by the manage token only |
| 11 | Dashboard section | Four panes; one setup sheet with the legal gate inline |
| 12 | Plans | Free on every plan with equal caps; no Pro gate |
| 13 | Retention | 90 days after the appointment (30 and 365 selectable) |
| 14 | Backups | Real bookings only once the hosted project has backups (Supabase Pro) |
| 15 | Reserved names already taken on the hosted project | The migration stops; projects are renamed with a redirect; an account named `termin` etc. is contacted and renamed by the owner |
| 16 | Sending identity | `termine@mail.<domain>` on a booking subdomain, a real mailbox with an auto-reply; domain chosen by the owner |
| 17 | Order of the programme | G → D1 → B1 with D2 items 1–2 (kit with creator tone) → Laufbahn move → bookings slices; H2.1, H3.1, H3.3 before the flag |
| 18 | Busy calendars that cannot be read | Keep using the last copy and e-mail the creator (`busy_stale = open`) |
| 19 | AVV changes | 30-day grace with a banner |
| 20 | D2's dashboard transitions | Limited to pushed screens unless ADR 0061 is amended; bookings use none |
| 21 | Phone tab bar | Unchanged; Buchungen through Home, the PWA shortcut and the palette; a Settings row only if the owner amends ADR 0061 (plan owner decision 18); the tab question stays the plan's D5 decision |
| 22 | § 312j words for requests | "Zahlungspflichtig anfragen" / "Request with obligation to pay" / "أرسل طلب الحجز مع الالتزام بالدفع عند التأكيد" for priced requests, `on_request` treated as priced; released ([0142](0142-owner-releases-legal-texts.md)) |
| 23 | Google and Microsoft sync | Designed now; built only after the owner registers and verifies both apps; no control before |
| 24 | Chili's preview | Keeps its outside booking link until the creator switches |
| 25 | Moderation default | "Künftige Buchungen absagen" off for suspend, hide and unpublish; the team member turns it on (until 2026-12-25 on for suspend) |
| 26 | Real accounts on production | Bookings go live only after production switches from the demo to real accounts (§26 step 5) |
| 27 | Home visits | Approval manual by default for visit places (`booking_places.approval`), switchable per place |
| 28 | Owner's own entries | Only overlap and buffers are hard; the other rules are warnings the creator can override |
| 29 | The old maintenance jobs | `storage-purge` and `report-digest` scheduled through `worker_call` only in their own migration `<ts>_maintenance_jobs.sql`, after their routes answer 202 (§12) |
| 30 | Team MFA enforcement | A setting (`team_settings.mfa_required`) switched on after every team member has enrolled, not a late migration (§26) |

## Build slices

Each slice is small enough for one focused team, lands on the integration branch on its own, keeps the flag off on
production, and is done only when its acceptance passes in demo mode and in real mode on the local stack with the
`linkyo-qa-release` gates. Plan phases in brackets.

**Prerequisites**

- **P1 Quality gates** [G]: the CI gates later specs rely on (axe settling, budget report).
- **P2 Readable at rest** [D1]: today's live WCAG defects fixed before new screens.
- **P3 Booking foundations** [B1 without its kit list]: `lib/time/zoned.ts`; `lib/ics.ts` (and `remind()` on it);
  `EmailMessage` `fromName`, `replyTo`, `attachments`, `headers`; the TEM timeout, error split and message id; render
  helpers with `timeZone` and the color-scheme meta; the real TEM send check (§11) recorded here; icon registry entries;
  the Arabic face; `readBookings` and the build guard skeleton (off).
- **P4 Kit v3 with a creator tone** [D2 items 1–2, with B1's kit list merged in]: `FieldShell`, `TextArea`, `Sheet`,
  `Tabs`, `Card` v3 (with `interactive` link cards for step 1), `RadioCard` (for the console's choices; the flow uses
  links), `TimeSlotGroup`, `Calendar` (a `<table>` of links without JavaScript, the APG grid after hydration),
  `Stepper` (labels only), `Combobox`, `Banner`, `EmptyState`, `AddToCalendar`, each with `tone="creator"` where it can
  appear on a creator route; the palette guarantee gains `accent/surface` (§18); shown on `/design` in light, dark,
  console, Arabic and the creator tone; axe across the 17 templates.
- **P5 Laufbahn server components** [its own phase]: the move with a pixel diff of every Laufbahn example before and
  after.
- **P6 Before the flag, not before the build** [H2.1, H3.1, H3.3]: team MFA, the client error beacon, the System card.

**Slice 1 — SQL and pgTAP** [B2]. Depends on nothing but the migrations before it.

- Files: `supabase/migrations/<ts>_bookings.sql` (tables of §3 without the calendars, the constraint, owner and service
  functions of §4 without the scheduler, `booking_holidays`, `booking_zone_offsets`, the deletion trigger, the reserved
  names with counts and renames, `booking_dpa_versions` with the first AVV version, the column grants that hide code
  hashes, `lock_timeout` on every locking function, tick and purge cron jobs); `supabase/tests/bookings.test.sql`;
  `supabase/tests/ai.test.sql` (cron list); `packages/blocks/src/rules.ts` (reserved sets) with its mirror test;
  `apps/web/src/features/bookings/limits.ts`; regenerated database types (`pnpm db:types`).
- Tests: the database list of §25 except scheduler, calendars and team; the limits mirror; the reserved-name mirror.
- Acceptance: `pnpm db:reset`, `pnpm db:test` and `pnpm db:lint` green; the direct insert raises 23P01; the offer is
  null for every non-public page state, including a handle whose `public_page()` is null with `enabled = true`; the
  tick-versus-decision race passes over two connections; the rollback header runs clean on a copy; the hosted
  read-only counts of §1 are recorded for the owner.

**Slice 2 — Slot engine, zones and holidays** [B3, first half]. Depends on P3 and slice 1.

- Files: `features/bookings/slots.ts` (start wall minute plus elapsed minutes, §6), `zones.ts`, `zone-names.ts`,
  `holidays.ts`, `week.ts`, `format.ts` (weekday `narrow` in ar);
  `__fixtures__/zones.json`, `__fixtures__/holidays.json`; `scripts/bookings-fixtures.mjs`;
  `scripts/check-zone-parity.mjs`.
- Tests: the unit list of §25 for slots, zones, names, formatters, week start and holidays; fixture rows asserted in
  pgTAP; the parity script against the local stack in CI; a property test (random hours and instants: engine and SQL
  agree).
- Acceptance: engine and SQL agree on every fixture and on 10,000 random cases; parity green for every offered zone.

**Slice 3 — Routes** [B3, second half]. Depends on slices 1 and 2.

- Files: `proxy.ts` and `lib/creator-path.ts` (the `termin`/`termine` mapping whatever the flag says, query copy,
  `/b/` pass-through); `lib/creator-language.ts` (if ADR 0124 has not added it); `app/b/[key]/layout.tsx` (lang and dir
  only); `app/api/bookings/[username]/route.ts` (create, JSON for the island), `…/slots/route.ts`, `…/status/route.ts`
  (POST, `{status, mail}`), `…/code/route.ts`, `…/link/route.ts`, `…/email/route.ts` (correction with the manage
  token); `app/api/bookings/manage/route.ts`, `app/api/bookings/ics/route.ts` (POST);
  `features/bookings/server/{create,availability,tokens,receipt,keys,normalise}.ts` (self-locating tokens, current and
  previous secret); `features/creator/public-page.ts` (`public_page_extras` with the flag on, `public_event_feeds` with
  it off and on PGRST202); `lib/flags.ts` (`siteState().bookings` needs real accounts, the flag and the migration);
  `features/bookings/build-guard.ts`; `next.config.ts` (the enforcing CSP sources) and `lib/csp.ts` (`enforce`,
  `connectSelfOnly`); the dated note in `docs/DECISIONS/0067-going-live.md` (§2).
- Tests: route tests for every answer of §5, 503 `busy_retry` included; proxy and rewrite tests (query kept, `~lang`
  key; flag off and a project renamed from `termin`: 308; flag off and none: 404); flag and guard tests (a production
  build with the flag on and no real accounts fails); the token rotation unit test; the concurrency `@real` test;
  `security-headers-app.spec.ts` for the enforcing CSP; logs without token or address; an SA-8 run on a local database
  migrated only to `event_feeds`: tour dates unchanged, no offer.
- Acceptance: a booking, a move and a cancel work over HTTP against the local stack (the manage token from the create
  answer), with outbox rows queued and claimed; nothing is sent before slice 5, so the code confirmation, which needs
  the code from the mail, is proven in slice 5 with `readCapturedMail`; flag off → every booking address 404s except a
  renamed project's 308.

**Slice 4 — Visitor flow, block and manage page** [B4]. Depends on slice 3, P4 and P5.

- Files: `app/b/[key]/page.tsx`, `error.tsx`; `features/bookings/visitor/**` (steps, code screen, success, island);
  `app/[locale]/termin/page.tsx` (manage, code form); `app/[locale]/p/[slug]/termin/page.tsx` and the example offers;
  `packages/blocks/src/schema.ts` (`booking`), `packages/blocks/src/booking.ts` (`withBookingOffer`, subpath export),
  `events.ts` (`blocksShownNow`); the Poster row (`poster/booking.tsx`), `poster/desk.ts` (`CANVAS_MEDIA`), the generic
  row fallback; `features/bookings/strip-links.ts`, `video-link.ts`; messages `booking.*` in de, en and ar.
- Tests: the e2e list of §25 for the flow, the manage page, examples, privacy, widths, forced colours, dark mode and axe
  across 17 templates; `withBookingOffer` units; budgets.
- Acceptance: three screens, at most 6 taps for a one-option service and 8 for Chili's fixture at 390×844 (§8's
  count); the first time visible at 360×640; no-JS and keyboard-only bookings; an Arabic visitor books in Arabic; the
  derived action appears and disappears with the offer; the hours stay with the offer null; the example banner on every
  step; creator page code +0 B; the island ≤ 12 KB; Lighthouse 0.9/1.0 on an example's flow. Real-mode e-mail
  assertions run once slice 5 is in.

**Slice 5 — E-mails, outbox and scheduler** [B5]. Depends on slice 1 and P3; runs beside slice 4.

- Files: `supabase/migrations/<ts>_booking_scheduler.sql` (`pg_net`, `worker_job`, `worker_call`, `net` grants, the
  notify job, heartbeat function) with `supabase/tests/bookings_scheduler.test.sql` and the cron list;
  `app/api/maintenance/bookings/route.ts`; `features/bookings/server/outbox.ts` (send, claim, done, delivery polling);
  `features/email/templates/booking-*.ts` and `email.booking.*`; the local Vault script; `siteState().bookingReminders`.
- Tests: the outbox units with a fake clock; templates (an ar owner e-mail among them); pgTAP for `worker_call`
  (`worker_env`), `net`, the claims and `reminders_on`; `@real` e2e with `readCapturedMail` (confirmation with a
  parsable invite, the code confirmation of slice 3, reminder written at confirmation, move and cancel invites, the
  creator's copy without a manage link, link resend, an owner cancel within 10 seconds, the deletion trigger's CANCEL
  with SEQUENCE + 1); the client matrix by hand.
- Acceptance: on the local stack pg_cron wakes the route (or, where `host.docker.internal` does not resolve, the
  documented local timer) and the heartbeat is under 5 minutes old; a wrong secret gives 404 (ADR 0097) and an old
  heartbeat, and the route joins the existing 404-on-wrong-secret tests; an inline send and a simultaneous job run
  deliver one e-mail (pgTAP and `@real`); no reminder after the start when the job resumes late, and none while the
  switch is off.

**Slice 6 — Dashboard** [B6]. Depends on slices 1–3 and P4.

- Files: `features/app/routes.ts`, `nav.tsx`, `gate.tsx`, palette words; `app/[locale]/app/(shell)/bookings/**`;
  `features/app/bookings/**` (client with demo and real implementations, agenda, detail, services and places sheets,
  hours editor, TimeGrid, setup sheet); `features/bookings/import-rows.ts`; `lib/csv.ts` (merged `csvCell`);
  `features/app/home-screen.tsx` (task and card, the interim order of §14); `features/pwa/manifest.ts`;
  `app/api/bookings/owner/route.ts` (the mailing owner actions); `features/app/kinds.ts` (shop's question);
  `add-search.ts`, `add-sheet.tsx`, the block sheet; the editor and Design previews through `withBookingOffer`; the two
  `de.json` descriptions reworded; §1's word changes (the panes, `creator.portfolio.contactCalendar`, the Arabic feeds'
  "عروض", the tanween codemod and its messages test, "Buchungsbutton" in both publishing "always" strings); the token
  hatch utility in `packages/tokens`. No avatar menu (none exists) and no Settings row until the owner amends ADR 0061.
- Tests: units for import, `csvCell`, the demo client, add-search (German and Arabic) and palette words, the messages
  tests (no "اً", no booking string equal to a checkout string), the preview's derived action; e2e for the four panes
  at every width of §25, setup at most 15 taps for each of three kinds (§14), the place details, the health finish,
  the unpublished-page gate reason, owner move as a pushed view with Back at each level, cancel with the named toast,
  accept and decline, manual add with warnings and the e-mail cap, holidays outside Germany, CSV;
  `console-theme-app.spec.ts`; touch targets; budgets (`/app` ≤ +0.6 KB, `/app/bookings` ≤ 420 KB).
- Acceptance: a new demo creator sets up bookings from the welcome flow and sees a bookable time on their page in at
  most 15 taps for each scripted kind; the same in real mode against the local stack; NextStep's button above y = 400
  at 390×844 with "Nächste Buchungen" shown.

**Slice 7 — Calendars** [B7]. Depends on slices 1, 5 and P3.

- Files: `supabase/migrations/<ts>_booking_calendars.sql` (`connections`, `booking_busy`, owner functions, the
  calendars job) with its pgTAP and the cron list; `app/api/maintenance/booking-calendars/route.ts`;
  `app/api/booking-feed/[token]/route.ts`; `features/bookings/server/calendar-fetch.ts` (fetch) and
  `ical-import.ts` (parse, expand); Optionen › Kalender; the `calendar_stale` template.
- Tests: parser units (RRULE, EXDATE, RECURRENCE-ID, transparent, cancelled, all-day, Windows zones, own UIDs dropped,
  an 8 MiB file); safe-fetch with `text/calendar; charset=UTF-8`; feed units (no manage link, no contact data); e2e:
  a busy event blocks a time, the feed subscribes, rotation kills the old address, a stale calendar shows its note and
  follows `busy_stale`; no "Verbinden" for Google or Microsoft anywhere.
- Acceptance: slot p95 unchanged with three imported calendars; nothing fetched inside a slot request.

**Slice 8 — Team console, legal and launch** [B8]. Depends on all slices and P6 for the flag.

- Files: `supabase/migrations/<ts>_booking_team.sql` (permissions, admin functions with aal2, `admin_booking_find` on
  `visitor_email`, the `profile.bookings` moderation target in `admin_moderate`'s special case) with its pgTAP;
  `app/[locale]/admin/(shell)/bookings/**`, `features/admin/bookings/**`, `app/api/admin/bookings/route.ts`; the
  stopping dialogs;
  `features/legal/texts.ts` (`bookings` option, AGB), `app/[locale]/(legal)/avv/page.tsx`, the notice template; help
  and pricing lines; the launch check `scripts/check-bookings-live.mjs` (read-only: migrations, heartbeats, Vault,
  parity, markers); `docs/SUPABASE_SETUP.md` steps; the skill `linkyo-bookings`; this ADR's status.
- Tests: pgTAP for permissions, masking and aal1 refusal; e2e for the console (lookup, masked reads, resend; reveal and
  cancel refused without a second factor), reports on `profile.bookings` (a block named `bookings` is unaffected), the
  suspend dialog's cancellation; the launch guard counting the marks left and refusing a demo build.
- Acceptance: the launch check passes against the local stack; every go-live step of §26 has its read-only check; the
  flag stays off on production until the owner has done them.

## Merge notes

**Plan B2 (booking database), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4`.

- **`rules.ts` waits for O.7a.** Commit `a306888` adds `termin`, `termine`, `appointments`, `booking` and `bookings` to
  `RESERVED_USERNAMES` and `termin` and `termine` (`BOOKING_SEGMENTS`) to `RESERVED_PROJECT_SLUGS`. It must not reach
  the default branch before the owner has recorded O.7a's read-only counts in `docs/SUPABASE_SETUP.md` and they are
  zero, or the migration has run on the hosted project (§1 "Order"): deployed earlier, `schema.ts` refuses every save
  of a page that still holds such a project, and the page of an account already named one of the five words stops
  resolving (`isCreatorName`, `lib/creator-path.ts:28`). Until then B2 stays on the integration branch.
- **B2 and B3 reach the default branch together.** Once `termin` and `termine` are reserved project slugs,
  `isSecondPart` (`lib/creator-path.ts:36`) rejects them, so with real accounts on `/<username>/termin` answers 404
  instead of the renamed project's `was` redirect, and `features/creator/revalidate.ts:59` no longer revalidates those
  old addresses, until B3's `creatorRewrite` maps both words to `/b/<key>` (§1 "The old project address"). Today's
  production runs the demo, where `creatorRewrite` never runs, so nothing changes there.
- **The other open branch.** `origin/claude/ecstatic-bohr-7ontfa` (ADR 0124 and others) adds eight migrations,
  `20261210100000_feed_show_zones.sql` to `20261212150000_page_languages.sql`. `20261220100000_bookings.sql` sorts after
  all of them, and none of them changes what its precondition checks (`public_page(text)`'s signature, `shown_page`,
  `site_releases`, `legal_is_complete`, `page_names_feed`). Both branches change the same lines, so the merge resolves
  them by hand: `rules.ts` (there `fans` as a username and `de`, `en`, `ar` as project slugs), `public_pages.test.sql`'s
  reserved count (70 there, 74 here: 75 merged), `ai.test.sql`'s cron list (`linkyo-fans-sweep` and `linkyo-purge-mcp`
  there, the two booking jobs here: 13 merged) and `database.types.ts` (regenerated with `pnpm db:types` after the
  merge, never merged by hand).
- **Where the build differs from the text above**, each covered by `supabase/tests/bookings.test.sql`:
  - codes are made in SQL (`booking_code_new()`), stored only as SHA-256 over `<id>:<code>`, and reach the e-mail
    through the code row's snapshot, which is emptied once the row leaves `queued`; so `booking_code(hold_id, action,
    code)` and `booking_notify_email_confirm(code)` take the code the person typed, not a hash (§4 has
    `booking_code(booking_id, action, hold_code_hash)`);
  - `booking_code` has a fourth action, `release` ("Andere E-Mail-Adresse": the hold ends at once);
  - a request nobody answered in time becomes `declined` (event actor `system`, the visitor's decline with reason
    `lapsed`); only holds become `expired`;
  - `booking_notifications.finished_at` records when a row left `queued` (rows without a booking go 7 days later);
  - `booking_limits` has an identity `id` and a `booking_id` foreign key (the open holds per IP key), and the route's
    own counters (the manage code's tries) go through `booking_limit_take(scope, key, account, max, window_seconds)`;
  - `booking_slot_allowed(handle, option, starts_at, except_booking)` answers a boolean; the reasons come from the
    internal `booking_slot_problems`, which `booking_create`, the owner's entries and both kinds of move share;
  - `booking_offer(handle)` answers null for a page that is not public, else `{offer, hours}`;
  - `booking_revision_bump(account)` (internal) raises `revision` for every owner save;
  - `booking_rename_project_slugs()` and `booking_rename_slug_in(blocks, old, new)` stay after the migration
    (owner-only), so the rename can run again after O.7b should a project take one of the two addresses before
    `rules.ts` is deployed;
  - `booking_owner_add` and `booking_owner_move` without `override` answer `{saved: false, warnings}` for the soft rules
    and write nothing; their request hash is optional (derived from the input when absent);
  - an owner entry whose e-mail would pass the day's cap (20, or 5 for an account younger than 7 days) or the address's
    global cap is saved without an e-mail (`mailed: false`);
  - `booking_owner_resend` resends `confirmation`, `request_received`, `updated`, `cancelled` and `declined` only;
  - `booking_notification_done`, `booking_notification_delivery` and `booking_heartbeat_beat` (§4's service row) come
    with the scheduler in B5, where the plan's B5 items 1 and 3 put them;
  - `limits.ts` names the numbers in camelCase (`ipAccountDay`), `booking_limit()` in snake_case (`ip_account_day`);
    `limits.test.ts` maps one to the other;
  - the identity sequences of `booking_events` and `booking_limits` are revoked from `anon` and `authenticated`
    (Supabase's default privileges grant every new sequence to both), as `billing.sql` does for `order_number_seq`.
- **Open risk.** pg_cron logs every run in `cron.job_run_details`, and the tick runs every minute (1,440 rows a day);
  nothing in this repository purges that table yet. Its purge belongs with the scheduler (B5) or the maintenance jobs'
  migration (owner decision 29).

**Plan B3 slice 2 (slot engine), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (`c67daa2` to `d1a2800` and the
documentation commit). Only the engine and its checks: no route, screen or string imports it yet, so with
`NEXT_PUBLIC_BOOKINGS` unset nothing new is reachable.

- **A second migration.** The engine must judge a start exactly as `booking_slot_problems` does, which needs each
  option's buffers plus travel, notice and window; the public offer (`booking_offer_for`) carries none of them. So
  `20261220110000_booking_engine.sql` replaces `booking_availability` (whole body copied, same signature, `security
  definer`, `search_path` and grants; `database.types.ts` unchanged) and adds one key, `options` (`id`, `serviceId`,
  `minutes`, `before` = buffer before + travel before, `after`, `minNoticeMinutes`, `maxDaysAhead`, the service's
  values else the settings'). B2's migration is not edited. It sorts after the eight migrations of
  `origin/claude/ecstatic-bohr-7ontfa` as well. Hosted: `docs/SUPABASE_SETUP.md` entry 21 and go-live step 10 (O.7b).
- **Where the build differs from the text above:**
  - the engine's API is `slotEngine(availability, {fromDay, toDay})` with `problems(optionId, start, now)` (the same
    reasons and order as `booking_slot_problems`: notice; hours, time off, holiday; window, cap, taken; plus `option`
    for an unknown option) and `days(optionId, now)` (`open`, `full` or `closed` per local day, the bookable slots);
    `availableSlots` and `groupSlots` wrap it; a start outside the loaded days throws a `RangeError` in `problems` and
    is left out by `days`;
  - on the fall-back day the repeated hour's two instants are listed in time order, each with its offset and
    `repeated: true`; spring-forward wall times that do not exist are never offered;
  - busy spans from calendars are not judged until slice 7: `booking_availability` sends `busy: []` and
    `booking_slot_problems` has no busy check yet, so neither side models them;
  - `zone-names.ts` names 107 zones (the text says about 80), each with de, en and ar city names and a country, and the
    search keywords (other languages' names, the country in three languages, the long zone name, the id);
  - `zones.ts` maps 18 legacy ids to their current names, not only the four (Kiev, Calcutta, Godthab, Enderbury): Node's
    ICU keeps the old ids as canonical (`Intl` answers `Europe/Kiev` for `Europe/Kyiv`), so every alias ICU resolves to
    for an offered zone is in the table; `zones.test.ts` checks that each legacy id canonicalises to its primary name on
    this platform, and the parity script compares every primary name with Postgres;
  - `__fixtures__/holidays.json` (2026 to 2035, all 16 states) is written by `holidays.test.ts` with
    `UPDATE_BOOKING_FIXTURES=1` and otherwise compared; the scripts live in `apps/web/scripts/`;
  - `scripts/bookings-fixtures.mjs` writes its pgTAP rows into a marked block of `supabase/tests/bookings.test.sql`
    (`-- <bookings-fixtures>` … `-- </bookings-fixtures>`), not a file of its own; `--check` and
    `bookings-fixtures.test.ts` fail when the block and the fixtures drift apart;
  - the property test is `src/features/bookings/slots-sql.test.ts`, run only with `LINKYO_LOCAL_DB=1` (CI's database
    job, beside the parity script); `SLOT_PARITY_SEED` repeats a run.

**Plan B3 slice 3 (routes), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (`4e94601` to `d9754bd` and the
documentation commit). Items 2 to 8 of the plan's B3: the routes, the loader's extra read, the guard and the flags, the
enforcing policy, the account deletion's note and the limits. With `NEXT_PUBLIC_BOOKINGS` unset nothing new is
reachable: every booking address answers 404 (a project renamed from `termin` or `termine` its 308), and the creator
page reads `public_event_feeds()` as before.

- **Order.** As B2's notes say: B2, slice 2 and this slice reach the default branch together, after O.7a. The flag
  stays off in production until O.7b (both booking migrations) and O.7c (the secrets); the guard refuses a production
  build that sets it without real accounts.
- **The other open branch** (`origin/claude/ecstatic-bohr-7ontfa`) changes nine files this slice changes too, each
  merged by hand:
  - `lib/creator-language.ts` (added on both branches): take that branch's file, a superset (`acceptedLanguages`,
    `shownLanguage`, `withCreatorKey`, `creatorTarget`, `creatorKeys` and more), then add this branch's `languageOf`
    and keep `readCreatorKey`'s `try`/`catch` around `decodeURIComponent` (a malformed escape answers null here and
    throws there). `/b/[key]` uses `LanguageAsk`, `creatorKey`, `readCreatorKey` and `languageOf`;
  - `proxy.ts`: that branch's language handling in `creatorRewrite` stays; this branch's mapping of `termin` and
    `termine` (`lib/creator-path.ts`) runs before `isSecondPart`, and `/b/` passes through as `/u/` does;
  - `features/marketing/site-state.ts`: `siteState()` is async here (`bookings` asks the database) and that branch adds
    `fans`, `domains` and `assistants` to the synchronous one; the merge keeps the async function with every key, and
    each caller that branch adds needs `await` (`pnpm typecheck` names them);
  - `features/creator/public-page.ts`: that branch's languages (ADR 0124) beside this branch's extras read.
    `public_page_extras` calls `public_page(handle)`, so it serves that branch's `20261212150000_page_languages.sql`
    version as it is, and none of the eight migrations changes `public_event_feeds`, whose feeds part
    `public_page_extras` repeats;
  - `next.config.ts` (both sides' sources: that branch's frame denial on `/<lang>/app/connect`, this branch's
    `BOOKING_CSP_SOURCES`), `app/api/limits.test.ts`, `turbo.json`, `.env.example` and `.github/workflows/ci.yml`: both
    sides' additions.
- **Where the build differs from the text above:**
  - `/<name>/termine` maps to `/b/<key>/termine`, which only redirects a project renamed from `termine` (308) and
    otherwise answers the 404; only `termin` opens the flow;
  - a key without a language follows the page's language: for a page in English or Arabic the flow answers one 307 to
    the same address with `?lang=` (the root layout knows only the key, so the language has to be in the address);
  - until B4 the flow's root shows its title, the creator's name, the way back and, without an offer, "Buchungen sind
    gerade nicht möglich." (`main[data-booking-flow=offer|unavailable]`): no step and no control that does nothing;
  - `siteState()` lives in `features/marketing/site-state.ts` (§16 and the plan say `lib/flags.ts`, which holds the
    pure `readBookingsLive(accounts, flag, migrated)`); the migration probe (`features/bookings/server/migration.ts`)
    calls `booking_offer('-')`, keeps a found migration for five minutes and a missing one for one, gives up after
    3 s, and asks nothing with the flag off or in the demo;
  - the enforcing policy also sets `default-src 'self'`, `frame-src 'none'` and `report-uri /api/csp-report`, beside
    the plan's five directives, and the site's report-only policy stays on those addresses;
  - `bookingSecrets()` ignores a previous secret shorter than 32 bytes or equal to the current one; the guard refuses
    both;
  - the honeypot field is `homepage` (a filled one is 400 `invalid` without a field name, before the database is
    asked);
  - wrong manage codes and tokens are counted through `booking_limit_take` without an account (`profile_id` null),
    keyed by a SHA-256 of the reference or the IP key: 5 wrong codes per reference and IP key, or 20 wrong tokens per IP
    key, lock for the hour (429, `Retry-After: 3600`);
  - `booking_create` also writes a confirmed booking's default reminder (an unclaimed `visitor` `reminder` row); only
    the two first sends are written already claimed (item 8);
  - the forced production-shape build sets dummies for what the guard asks (`BOOKING_TOKEN_SECRET`,
    `MAINTENANCE_SECRET`, `BOOKING_EMAIL_FROM`, `SCW_*`), `build-production-shape.mjs` drops every `BOOKING_*`
    variable from the plain shape's build, and `check-production-shape-forced.mjs` first proves that the guard stops a
    production build with the flag and no accounts;
  - CI gains `real-e2e-bookings`: a build with the flag against the local stack, a grep of `.next/static` for the
    secret, and the `@real` booking specs on desktop. `real-e2e` keeps building without the flag, so the same specs
    prove the addresses absent there.
- **Open risks:**
  - `/api/bookings/manage` and `/api/bookings/ics` are static segments beside `/api/bookings/[username]`, and neither
    `manage` nor `ics` is a reserved name: a creator with one of those names cannot book through the island's JSON
    route (`POST /api/bookings/<name>` reaches the manage or ics route; `slots`, `status`, `code`, `link` and `email`
    are not affected). Before B4 ships the island, either reserve both names (counted on the hosted project first, as
    O.7a; owner) or move the two routes under a segment no name can take;
  - the deletion's 1 s: with 500 future bookings the route took 449 to 772 ms locally, about 560 ms of it in
    `booking_profile_deleted`, which handles the bookings one at a time (`booking_mailed` and `booking_notify` per
    row); a set-based trigger would keep a slower host under the second;
  - `cron.job_run_details` is still not purged (B2's note).

**Review of B2 and B3 (fourteen findings), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (`abc00e3` to
`a4fe9e0` and the documentation commit). With `NEXT_PUBLIC_BOOKINGS` unset nothing new is reachable.

- **A third migration**, `20261220120000_booking_review.sql` (B2's and slice 2's are not edited; hosted:
  `docs/SUPABASE_SETUP.md` entry 22 and go-live step 11, in O.7b's window, pending):
  - the six owner writes that send mail take the account first and run for the service role only (§4's row): they
    were granted to `authenticated`, so a signed-in account could call them from the browser with an HMAC of its
    choosing and mail any address past the per-address cap. Every owner mail to a visitor and every
    notification-address code now counts against the address's cap across Linkyo (`bookings.email_global_hmac`), and
    a booking's mails are resent at most 3 times a Berlin day (`owner_resends_booking_day`, `ownerResendsBookingDay`);
  - `booking_visitor_reschedule` runs the offer gate as `booking_create` does (`linkyo:unavailable`) and keeps the
    booking's option: another one, or one deleted since, is `linkyo:option`, so a confirmed booking can no longer move
    onto an option that asks for approval;
  - `booking_forget` and `booking_purge` zero `request_hash` (SHA-256 over the visitor's details) and clear the global
    HMAC; `authenticated` no longer selects `idempotency_key` and `request_hash`;
  - every writer takes the profile row `for key share` before `booking_settings`, the order an account's deletion
    takes; before, a writer holding the settings row and an account's deletion deadlocked (40P01, two sessions). The
    routes answer a deadlock as a lock wait that ran out: 503 `busy_retry`;
  - `booking_create` looks the visitor's zone up before the settings lock, and the day's visitor bookings of an
    account are counted through the partial index `bookings_visitor_created`;
  - `booking_availability`'s options carry their approval, and `booking_slot_allowed` applies the request margin of
    options that ask for approval, as `booking_create` does; the engine (`slots.ts`) too: a start of such an option
    whose `min(now + 24 h, start − 30 min)` lies under 15 minutes ahead is `notice`, so no listed time is refused.
- **Routes:** a move of a booking whose option the creator deleted answers 410 `option` (it threw, 502);
  `server/view.ts` types `service_id` and `option_id` as `string | null`; the create route stores the visitor's zone by
  its primary name (`canonicalZone`: `Europe/Kiev` → `Europe/Kyiv`, `europe/berlin` → `Europe/Berlin`, `Factory` and
  offsets → none); before, the name went to Postgres as sent, which stored `Europe/Kiev` and `Factory` and dropped
  `europe/lisbon`.
- **Beside the bookings:** a Laufbahn jump made while the page loads keeps its section and address (ADR 0069); Home's
  title with a 30-letter username has a reflow test at 320, 360 and 390 px in de and ar (`dashboard-polish.spec.ts`);
  SA-8 was rerun after phase L and the Arabic link gap (ADR 0127, "SA-8 rerun"); the picture sets are stored in
  `/root/linkyo-lb-baseline` (from `c55667c`) and `/root/linkyo-s4m-baseline` (the s3 set from `eada1ac`).
- **For B6:** the owner route (plan B6 item 2a) checks the user, passes the account's id and computes both HMACs of an
  address; a direct browser call of the six functions is refused.

**Plan B4 items 4 and 5 (the block, the derived action and their words), 2026-12-21**, branch
`claude/blissful-maxwell-on7tl4` (`585e202` to `9360fc8` and the documentation commit). With `NEXT_PUBLIC_BOOKINGS`
unset nothing new is visible or reachable: `loadPublicPage` applies no offer, and the block's sample
(`/[locale]/directions/<direction>?page=booking`) answers 404.

- **Where it lives:**
  - `packages/blocks/src/schema.ts` gains the `booking` block (title up to `BOOKING_TITLE_MAX` 80, services up to
    `BOOKING_SERVICES_MAX` 12, `hours`); a page with a second booking block is refused, and `booking` is self-titled
    (`project.ts` `SELF_TITLED`), so its title is the section's;
  - `packages/blocks/src/booking.ts` (subpath `@linkyo/blocks/booking`, types only from the schema, no Zod value):
    `readBookingOffer`, `readBookingHours`, `hoursGroups`, `bookingView`, `bookingHref`, `isBookingAddress`,
    `bookingBarLink` and `withBookingOffer(page, offer, ctx)`; `blocksShownNow` keeps a booking block only with its
    view;
  - `features/creator/public-page.ts`: `toPublicPage`'s fifth parameter (`BookingPageContext`: the hosts and the words)
    applies the offer inside the public filter; `loadPublicPage` passes it with the flag; the words come from
    `features/bookings/page-words.ts` (`bookingWords(locale)`, `createTranslator` outside the request);
  - drawing: `poster/booking.tsx` (every Poster template, Laufbahn included, through `PosterBlock`),
    `shared/booking-parts.tsx` (`GenericBooking` for Gallery, Stage and Mosaic; Mosaic as a wide plain tile),
    `poster/desk.ts` `CANVAS_MEDIA`; the formatters in `features/bookings/block-text.ts`;
  - `features/bookings/strip-links.ts` and `video-link.ts`; messages `booking.action`, `booking.block`,
    `booking.steps` and `booking.status` in de, en and ar.
- **Choices the plan left open:**
  - the derived link (`booking-action`) carries the icon `calendar` (`LINK_ICONS` has no `booking`); the block's rows
    carry `icons.booking`;
  - an own link anywhere on the page into `/<name>/termin` counts as the hero entry: no derived action then, and the
    block shows no foot action;
  - when the opening section already holds `HERO_LINKS` (3) links, the action is only the bar's: a page-level
    `bookingBar`, read by `bookingBarLink(page)` when `profile.barAction` names it; it is never stored and never among
    the blocks. Laufbahn draws its own bar and does not show the bar-only action;
  - without an offer, links, header actions and contact ways into the flow are dropped; a contact band whose only way
    was the flow goes with it (Laufbahn's `calendar` kind included);
  - the block's foot action "Alle freien Termine" shows only when the page has no hero entry;
  - only the first shown booking block draws (the schema refuses a second);
  - the week's zone line reads "Zeitzone: <generic name>" ("Time zone: …", "المنطقة الزمنية: …"), the name taken at a
    fixed instant so it does not change with summer time; each range sits in `<bdi dir="ltr">`;
  - a section that holds the block never reveals on scroll;
  - under manual publishing the switch and the sheet name the booking button among what applies at once
    (`alwaysBookings`).
- **For B6:** the dashboard previews do not apply `withBookingOffer` yet (they draw no block); the one-time notice;
  revalidation on offer changes (today the ISR window of 60 s); the switch row "Der Buchungsblock erscheint nach dem
  Veröffentlichen".
- **Not affected:** the media kit and project pages read `loadPublicPage` but draw no link blocks.
- **Skill:** `linkyo-qa-release` still says the forced production shape fails "61 of 62"; it is now 64 of 65 (the three
  new `?page=booking` rows).

**Plan B4 items 1 and 1a (the visitor's three steps and the forms without JavaScript), 2026-12-21**, branch
`claude/blissful-maxwell-on7tl4` (`eeaa1dd` to `4268824` and the documentation commits). With `NEXT_PUBLIC_BOOKINGS`
unset nothing new is visible or reachable: `/<name>/termin` answers as before (the creator page's 404, or a renamed
project's 308), the flow's server action answers nothing and reads nothing (`flowAction` asks `bookingRoutesOn()`
first; its id is in every build), and the production shape stays green. It gains no rows: the flow's pages read the
creator's page before the flag decides, so they cannot fail there (the spec's header says why); item 3's example
flows will add theirs.

- **Where it lives:**
  - `app/b/[key]/page.tsx` (per request and `no-store`: the flag, the page, the offer and the free times decide),
    `layout.tsx` (the flow's own root: `lang`, `dir`, the default creator tone, the error view's words, the creator
    pages' cross-fade), `error.tsx` (DG2e; its view, `features/bookings/visitor/flow-error.tsx`, loads only on a
    failure) and `flow.css` (the code screen and the success view stand alone; the room for the step-2 bar);
  - `features/bookings/visitor/`: `flow.ts` (the model; the state lives in the address: `service`, `place`,
    `minutes`, `day`, `start`, `view`, `month`, `tz` and the key's language, one history entry per step),
    `flow-view.tsx` (the steps, drawn on the server), `parts.tsx` (the header with the language switch, the progress,
    the summary lines, the service cards, the rows in the `Segmented` look, the month `<table>`, the foot),
    `outcome.ts`, `legal-words.ts`, `server/actions.ts` (`flowAction`, `linkAgain`), `server/read.ts` and
    `server/words.ts`;
  - the island (`visitor/island/`): `date-times.tsx` (the date row, the times by part of the day, the zone line, the
    step-2 bar), `details.tsx` (step 3, the code screen, the success view) and `link-again.tsx`; loaded only when
    used: `month-sheet.tsx` ("Datum wählen": the kit `Calendar` in the kit `Sheet`) and `month-grid.tsx` (the month
    from `md`); `month-days.ts` and `lib/time/zoned-core.ts` (`zoned.ts` re-exports it) keep the zone table out;
  - B3's work is shared, not repeated: the routes and the server action call the same functions
    (`guard.ts` `actionPost` for the checks, `create.ts` `createBooking`, `visitor-calls.ts` `holdCode`,
    `correctEmail` and `bookingStatus`);
  - tokens: the `xs` breakpoint (360 px); the kit: `Sheet` with `tone="creator"` and `style`; messages
    `booking.flow.*` and `booking.submit.*` in de, en and ar.
- **Where the build differs from the text above:**
  - the flow's addresses send `Referrer-Policy: strict-origin`, not `no-referrer`: with `no-referrer` browsers send
    `Origin: null` on a form's POST and Next.js refuses the server action as a cross-site call. `strict-origin` names
    the origin alone, never the address (the chosen time, the receipt). It is a rule of its own in `next.config.ts`,
    after the site's, on the four booking sources (`csp.test.ts` checks both and their order);
  - a date six weeks out takes three taps from 768 px (two months ahead, the day) with and without JavaScript; on a
    phone "Datum wählen" adds one, so it is three taps only while six weeks out falls in the next month (from 21
    December: four). The spec counts it as `(phone ? 1 : 0) + months + 1`;
  - a strip day's name begins with what it shows, so a voice command finds it (WCAG 2.5.3): "So 27 Dezember,
    geschlossen", not "Sonntag, 27. Dezember, geschlossen"; the month grid's days keep the long name. The legend's en
    dash is a glyph (`aria-hidden`), and its words read "ausgebucht oder geschlossen";
  - the island draws the kit `TimeSlotGroup`'s anatomy itself (radios, the `has-checked` look, the check glyph): the
    kit's component brings `cn`, and with it `tailwind-merge` and the design tokens, more than the island's 12 KB
    hold;
  - "In meiner Zeitzone anzeigen" (`tz=visitor`) is offered for video and phone only; a studio or a home visit names
    the zone once the visitor's differs, without the offer. The visitor's city ("= 03:00 in New York (UTC−5)") is
    named in the page's language from `zone-names.ts`, which loads only for a visitor in another zone;
  - "Mehr Zeit" stays where it is with the focus while the new time is announced (politely), then goes after 4 s and
    hands the focus to the code field; while a form is sent, its buttons are `aria-disabled`, not `disabled`, so the
    focus stays;
  - the answer to step 3's own POST does not check the time again (that POST has just held it); a time that is gone
    makes the action lead (303) to step 2;
  - "Termin ändern oder absagen" is not drawn: the manage page is item 2, and a control that leads nowhere is not
    shown;
  - Chili's fixture (`e2e/bookings.ts`) has fourteen options, one more than §3's thirteen: the classic massage's 90
    minutes as a home visit (ab 129 €), so the plan's path "Hausbesuch, then 90 Min." exists;
  - the kit `Sheet`'s creator tone has its own round close button: the kit's names itself in a tooltip, and a
    creator's page has no tooltip layer (it threw, and the flow's error view then rendered without end until the tab
    ran out of memory; the view now reads its words once per text);
  - the header, the foot and the step-2 bar share the step's width (`max-w-creator`, from `md` `max-w-column-wide`).
- **Not built here:** the demo half of `booking-flow-app.spec.ts` and the example flows (item 3), the manage page
  (item 2), the budgets of `/[locale]/p/[slug]/termin` and `/[locale]/termin` and the Lighthouse entry (item 6), the
  e-mail assertions (B5). The acceptance lines of `focus-not-obscured-app`, `icons-rtl-app` and `creator-privacy-app`
  run in `booking-flow-app.spec.ts` against real accounts; the demo specs take them with the example flow.
- **Open risks:**
  - B3's `manage` and `ics` names are still open: a creator with either name cannot book through the island
    (`POST /api/bookings/<name>` reaches the static route). The forms without JavaScript are not affected (the server
    action calls `createBooking` itself). Before go-live, reserve both names (counted on the hosted project first, as
    O.7a; owner) or move the two routes under a segment no name can take (item 2 builds the manage page);
  - without JavaScript a failing render answers 500 with an empty page: React draws `error.tsx` only in the browser,
    so DG2e's view needs JavaScript. A view drawn on the server (the page catching its own reads) would close it;
  - the island is 11.6 KB of its 12 KB: the next island feature has about 0.4 KB left.

**Plan B4 items 2, 3 and 6 (the manage page, the example flows, budgets and Lighthouse), 2026-12-21**, branch
`claude/blissful-maxwell-on7tl4` (`dca633b` to `1a18983` and the documentation commit; `77d536c` between them is
another session's and not part of this step). With `NEXT_PUBLIC_BOOKINGS` unset nothing new is visible or reachable:
`/<locale>/termin`, `/<locale>/p/<slug>/termin` and its `slots` route answer 404, the example pages keep their outside
links, both server actions answer nothing, and the production shape gains fourteen rows that say so (78 of 79 rows
fail in the forced run, every row but the build check).

- **Where it lives:**
  - the manage page: `app/[locale]/termin/page.tsx` (the checkout's header with the logo alone and the language links,
    `noindex`, per request); `features/bookings/manage/`: `model.ts` (state, cut-off, moves left, what can be
    forgotten; `model.test.ts`), `screens.ts` (the code form, the booking, the cancel and forget confirmations, the
    move, as data in the address's language), `actions.ts` (the page's one server action), `view.tsx` (draws them)
    and `island.tsx` (reads the fragment, posts it, keeps it in the language links); `server/manage-run.ts` holds
    the work the page and `POST /api/bookings/manage` share (the route now calls it);
  - the example flows: `app/[locale]/p/[slug]/termin/page.tsx` and its `slots/route.ts` (GET only, `no-store`, the
    same answer shape as `/api/bookings/<name>/slots`); `features/bookings/examples.ts` (the four offers, their
    fictional hours and `withExampleFlowLink`; `examples.test.ts`), `visitor/server/example-action.ts` (step 3
    without JavaScript: nothing booked, stored or sent); the flow's own view and island draw both with the
    example's words (`booking.example.*` in de, en and ar);
  - budgets: `scripts/check-route-budgets.mjs` budgets all three booking pages (page code ≤ 35 KB, island ≤ 12 KB
    gzip, no forbidden chunk); `lighthouserc.json` and `lighthouserc.desktop.json` measure
    `/de/p/moritz-albrecht/termin`; CI's Lighthouse job builds with `NEXT_PUBLIC_BOOKINGS=1`, and CI's bookings job
    runs `booking-manage-app` (desktop and mobile, `@real`) and `booking-examples-app` (desktop and mobile).
- **Where the build differs from the text above:**
  - the example flow is not reached through a derived action: the four example pages carry their own booking link
    (`https://example.com/<slug>/<path>`), and with bookings on `withExampleFlowLink` points that one link at the
    flow (`/<locale>/p/<slug>/termin`); the page gets no second entry, and with bookings off it is the page as before
    (the same object). Chili's preview is not an example flow and keeps his outside link;
  - "No POST leaves the browser" holds with JavaScript: the island shows the last screen itself, and the week's
    times come from the example's own GET route. Without JavaScript step 3 must post somewhere; it posts to the
    example's own server action, which books, stores and sends nothing;
  - the manage page sends `Referrer-Policy: strict-origin`, not §9's `no-referrer`: with `no-referrer` browsers send
    `Origin: null` on a form's POST and Next.js refuses the server action (the flow's reason, item 1's notes);
  - the manage view draws the kit's look (buttons, fields, banners, the time radios) without importing `@linkyo/ui`:
    the barrel brings `cn`, `tailwind-merge` and the tokens, which put the island at 57.8 KB. The glyphs are the kit
    `Icon`, drawn on the server and handed to the view as elements (`ManageGlyphs`). The island is 9.4 KB;
  - a link pasted into an open manage page changes only the fragment, so the island also listens to `hashchange`
    and opens that booking without a reload (`1a18983`; the spec's "a link pasted into the open code form");
  - the `.ics` button is offered only with the token (the code form's visitor has the e-mail's invite), and only
    for a confirmed booking that has not ended;
  - an island is what its page's client entry loads beyond its layouts: a chunk that a `/layout` entry loads too (the
    `[locale]` layout's messages and formatter) is already in the browser and is not counted. Without that rule the
    example flow measured 24.5 KB, all but 11.7 KB of it the layout's;
  - the example banner is set in Linkyo's face (`font-sans`, Geist, preloaded), not the creator's body face, which is
    not preloaded: its line count changed when Lato arrived and moved every step below it (Lighthouse CLS 0.0197 on
    mobile before, 0.0025 after);
  - the success view of a real booking still draws no "Termin ändern oder absagen": the visitor reaches the manage
    page through the e-mail's link and code (B5). The page itself is complete.
- **Open risks:**
  - Lighthouse's CLS 0 is not met: 0.0025 on mobile (the banner's Geist body wraps to three lines in its fallback and
    two in Geist at 412 px when Geist arrives after the first paint) and 0.0009 on desktop (sub-pixel moves of the
    h1 in the creator's display face). The assertion stays an error as the plan asks, so CI's Lighthouse job fails on
    it until the faces a flow page needs are preloaded there (next/font lists only preloaded faces in its manifest,
    so it needs its own font instances) or the plan accepts a bound above 0;
  - B3's `manage` and `ics` names are still open (item 1's notes): reserve both or move the two routes before
    go-live;
  - (done, 2026-12-23) the D4.3 pill (a page with `hours_are_opening` and a studio place): the opening line in the booking block,
    §7.

**Plan B6 items 1, 2 and 2a (Buchungen in the dashboard and the owner's route), 2026-12-21**, branch
`claude/blissful-maxwell-on7tl4` (`3c6fe80` to `1f5881e` and the documentation commit). With `NEXT_PUBLIC_BOOKINGS`
unset nothing new is visible or reachable: the rail and the loading frame have no Buchungen, its four addresses answer
a real 404, `POST /api/bookings/owner` answers as a route that does not exist, and the page's words leave
`app.bookings` out; the production shape gains thirteen rows that say so (91 of 92 rows fail in the forced run, every
row but the build check).

- **Where it lives:**
  - the place (item 1): `features/app/routes.ts` (`SectionKey` `bookings`, `SECTION_HREF`, the four panes in the
    route table and in `isGrownPath` only with bookings on; `routes.test.ts`), `features/app/nav.tsx` (`PLACES` and
    the section panel's four panes), `features/app/gate.tsx` (`SPLASH_NAV`), `features/errors/gated-routes.ts` (the
    404 without the flag, before the gate's splash), `app.nav.bookings`, `app.meta.bookings`, `i18n/client-messages.ts`
    (`app.bookings` only with the flag) and `app/[locale]/app/(shell)/bookings/` (a layout that holds the place and
    the four pages). `helpFor` has no article for it: Buchungen's help group is B8's, so the rail's "?" opens the help
    page;
  - the panes (item 2), `features/app/bookings/`: `types.ts` (the `BookingsClient` interface and the shapes),
    `demo-client.ts` (a sample of eight bookings around the first opening, kept in this browser's storage, with the
    database's rules), `real-client.ts` (the account's own functions as the signed-in user, the actions that send mail
    through the owner route, a search only in the request body), `read.ts` (the database's answers read field by
    field), `context.tsx` (`my_bookings_state()` on focus and every two minutes while the page is visible, the "Neu"
    marks and announcements, the sheets), `place.tsx` (title, tabs, a polite live region), `panes.ts` (the four
    addresses), `overview-pane.tsx`, `services-pane.tsx`, `hours-pane.tsx`, `options-pane.tsx`, `detail-sheet.tsx`,
    `move-view.tsx`, `add-sheet.tsx`, `time-off-sheet.tsx`, `time-grid.tsx`, `status.tsx` (the chips), `agenda.ts`
    (groups, filters and the CSV's 22 columns; `agenda.test.ts`) and `messages.test.ts` (the place's words in de, en
    and ar);
  - the owner's route (item 2a): `app/api/bookings/owner/route.ts` (`route.test.ts`) over
    `features/bookings/server/owner.ts`: add, move, cancel, decide, resend and the notification address's code, plus
    `times` (the move's days without the booking itself, so its own block reads free);
  - item 8's two parts item 2 needs, built early: `lib/csv.ts` (`csvCell`, formula-safe; `features/app/stats.ts` and
    `features/admin/customers/stats.ts` call it; `csv.test.ts`) and the `hatch` utility in `packages/tokens`;
  - budgets: `scripts/check-route-budgets.mjs` budgets the four panes at 420 KB of first load (`BOOKINGS_ROUTES`);
  - tests: `e2e/bookings-dashboard-app.spec.ts` (the demo: the acceptance lines, SA-2 to SA-4, SA-7),
    `e2e/bookings-dashboard-real-app.spec.ts` (`@real`), their helpers in `e2e/bookings-dashboard.ts`, Buchungen's test
    in `e2e/console-theme-app.spec.ts`, the four panes in G.3's reflow at 320 (`e2e/dashboard-polish.spec.ts`) and the
    production shape's rows.
- **Where the build differs from the text above:**
  - **the detail is not a pane from `lg`:** it is the kit `Sheet` at every width, the bottom sheet below `lg` and
    the kit's side panel from `lg` (at the end edge, over a scrim, modal), so the agenda is behind it while it is
    open; a booking beside the list, chosen without closing the detail, is not built. Verschieben is a view pushed
    inside that sheet with "‹ Zurück" (a text button on phones, the kit's round icon button from `lg`), never a
    second sheet, as §14 asks;
  - nothing of the calendars: the feed address and its rotation are B7 item 3's, the calendars B7 item 4's
    (`BookingsClient.rotateFeed()` is there for them, no screen calls it); no reminder settings either, as they need
    B5's scheduler. "Zu meinem Kalender" downloads the booking's own `.ics` (`lib/ics`), which needs neither. In the
    iPhone app that file and the CSV go through the app's bridge (ADR 0087, `1f5881e`): its web view downloads
    nothing from a link;
  - the AVV shows its summary in the dashboard's language and "Akzeptieren"; the German contract text is B8's page;
  - Absagen's message from the owner reaches the cancellation e-mail only (its snapshot), never `cancel_reason`, which
    stays the visitor's own (as `booking_owner_cancel` does; the demo follows it since `9d3d2d6`);
  - the toast without an e-mail address names the person too: "Ohne E-Mail · bitte <Name> selbst informieren";
  - the warnings of "Buchung eintragen" and of a move stand in one line joined with " · ", above "Trotzdem eintragen"
    and "Trotzdem verschieben";
  - the CSV is `buchungen-<day>.csv` in German and `bookings-<day>.csv` in English and Arabic (a Latin name for every
    file system); its cells are all quoted and formula-safe;
  - the move's days carry their visible name plus a rest for screen readers ("Do 13 Mai" and ", 5 frei"), so the
    accessible name starts with what is seen (WCAG 2.5.3). The week's booking buttons are smaller than 24 px (a
    quarter hour is 12 px high) under 2.5.8's "equivalent" exception: each repeats a row of the agenda beside it;
  - the place must not import the account store, the site context's module or the route table statically: each
    re-cut the dashboard's shared chunks and grew `/app` by 1.2 KB. `panes.ts` holds the addresses and `context.tsx`
    loads the store when the place opens (`c110d99`). `form.tsx` takes `@linkyo/blocks/detect` and `/rules` instead
    of the barrel, which carried Zod into every screen with a plain field (`e3d75a3`: Buchungen 91 KB lighter);
  - the e-mail states read "Wartet" in both clients: the route claims the rows it wrote, and `sendClaimed` hands
    nothing to the transport until B5 (their lease lapses and the outbox sends them).
- **Open risks:**
  - B5 must keep the claim contract: a row the route claimed and did not send stays `queued` until its lease lapses;
    if B5's job skips leased rows forever, those e-mails never go;
  - with the flag on, 65 of the 76 routes the run's base had changed their first load (Turbopack cut the shared
    chunks anew): 54 grew, by at most 2.8 KB (`/app/build`; `/app/proposals/[id]` +1.8, `/design` +1.6,
    `/admin/orders/[id]` +1.4, `/app/design` +1.2 KB), and 11 shrank; all within their budgets and ratchets; `/app`
    itself +0.45 KB. The bridge import of `1f5881e` added 286 B to each pane and re-cut `/portfolio`'s chunks (+273 B
    against the build before it, +24 B against the base);
  - the islands of `/b/[key]` and the example flow stand at 11,801 B of 12,000 (199 B left; 11,673 B before), since
    Turbopack cut the zoned-time core they share with Buchungen anew: the next change to that core or to the island
    can tip them over;
  - with the flag on the dashboard's words carry `app.bookings` on every dashboard page (24 KB of JSON in German,
    33 KB in Arabic, before compression), as they carry every other place's; outside the JS budgets;
  - the detail as an inline pane from `lg` (above) is open: it needs Übersicht's layout to give the week and the
    agenda a column beside it (736 px of content at 1024 with the section panel open), and DG11's walk from `lg`
    then runs in the pane;
  - SA-2's captures are not reviewed by a person yet.

**Plan B6 items 3 to 9 (the setup sheet, Home, reach, the editor, the welcome flow and the words), 2026-12-21**,
branch `claude/blissful-maxwell-on7tl4` (`db6dea7` to `60c6682` and the documentation commit).
With `NEXT_PUBLIC_BOOKINGS` unset none of it is visible or reachable: no welcome question, no Home task or card, no
Add-sheet block, no palette word and no app shortcut (SA-7 in `e2e/bookings-setup-app.spec.ts`), and the production
shape is unchanged (92 rows).

- **Where it lives:**
  - the words (items 8 and 9, `db6dea7`): `creator.portfolio.contactCalendar` "Book an appointment", Arabic tour dates
    "عرض/عروض", the 113 "اً" turned to "ًا", the business and lawyer descriptions "Terminbuchung";
    `messages/booking-words.test.ts` holds them and keeps booking strings apart from checkout strings;
  - the setup sheet (item 3): `features/bookings/import-rows.ts` ("Aus deiner Seite übernehmen", `import-rows.test.ts`)
    and `features/app/bookings/setup-sheet.tsx` (Leistung, Ort per kind, Zeiten, Rechtliches and the three finishes),
    `booking-fields.tsx`, `notice.ts` (the one-time notice, `notice.test.ts`), `live.ts` (one cache of
    `my_bookings_state()` and the offer for Home, the sheet and the previews), `client.ts`;
  - Home (item 4): `supabase/migrations/20261221100000_booking_home.sql` (`my_bookings_state()` gains `next`, the
    next two bookings), `features/app/home/booking-home.tsx` (the task, the card and the sheet's door, lazy and only
    with the flag), `home/next-step.tsx`, `home-screen.tsx`;
  - reach (item 5): `features/pwa/manifest.ts` (the shortcut second), `app.palette.words.bookings`,
    `command-palette.tsx`;
  - the editor (item 6): `add-search.ts` and `blocks.ts` (the booking block in the Add sheet, its keywords and
    words), `block-form.tsx` (its sheet), `preview-renderer.tsx` and `bookings/preview-merge.ts` (the previews
    through `withBookingOffer`, `preview-merge.test.ts`), `own-page-screen.tsx`, the publishing strings' "Buchungsbutton";
  - the welcome flow (item 7): `welcome-screen.tsx` (the question for business, lawyer, marketing and coach; the shop's
    switch after its hours field; "Buchungen einrichten" opens `/app?bookings=setup`);
  - `@linkyo/blocks/booking-merge` (`withBookingOffer` in its own subpath) and `BOOKING_ACTION_ID`, `BOOKING_PATH` in
    `rules.ts` (`booking.ts` re-exports them);
  - tests: `e2e/bookings-setup-app.spec.ts` (demo), `e2e/bookings-setup-real-app.spec.ts` (`@real`), their helpers in
    `e2e/bookings-setup.ts`, `features/app/bookings/no-motion.test.ts` (DW14), `demo-client.test.ts`, the palette's
    Add-sheet count in `e2e/palette-app.spec.ts`.
- **Where the build differs from the text above:**
  - the AVV shows its summary with "(Vertragstext auf Deutsch)"; the German text "one tap away" is B8's page, not
    linked yet;
  - "Später" saves nothing: the answers live in the open sheet until its last button, so the sheet opened again starts
    from the saved state, not from the answers left;
  - the demo's set-ups end on "Meine Seite" (a demo has no public page); the real ones publish and open the creator
    page up to its first bookable time;
  - a demo account that answers "Buchungen über Linkyo annehmen" starts with an empty offer: the welcome preview's
    read had seeded the sample, which `startEmptyDemo` now replaces, so the sheet asks for the place;
  - Home's rows open `/app/bookings?booking=<id>`; the card is compact (one line per booking, 44 px rows, the link at
    32 px), and NextStep puts its eyebrow, bar and count on one line with 12 px between its parts on phones, for every
    account, so its button stands at y = 392 (de) and 391 (en, ar) at 390×844 with the card shown;
  - arriving at the Zeiten step focuses the sheet, not the zone's search field, whose list opens on focus;
  - the shop's switch says "Der Text darüber bleibt, wie er ist" instead of naming the opening hours, so the hours
    field's label names one field (app.spec's shop welcome test, screen readers);
  - the booking block's Add-sheet keywords (`app.add.keywords.booking`) include "Termine" beside the plan's words, so
    "Termine" finds "Termine & Tickets" and "Terminbuchung" with their own labels (DW5);
  - revalidating the public page when the offer changes is deferred (the creator page reads the offer per request);
  - the Settings row is owner decision 18 **[owner: ADR 0061]** and not built;
  - first-load costs: `blocks.ts` and `add-search.ts` take the flag as an argument, `booking-home` takes `NextStep`,
    the kind and the blocks as props, the previews merge in the lazy `preview-renderer.tsx`, `page-words.ts` reads plain
    strings, and `statsCsv` moved to `stats-csv.ts`: each import of a first-load module from a lazy chunk re-cut
    Home's chunks (ADR 0104's lesson).
- **Open risks:**
  - the real set-ups stand at 14, 15 and 15 taps of 15 (publishing is two taps): one more tap in the welcome flow, the
    sheet or the publish sheet breaks DG7 for the lawyer and Chili;
  - `/app` is +537 B of the +600 B allowed (63 B left);
  - D5.1 must keep NextStep's button above y = 400 with every notice on; today's margin with the card is 8 px;
  - `e2e/publishing-app.spec.ts`'s real run leaves a report row that makes `supabase/tests/reports.test.sql` count 5
    instead of 4 until the next `db:reset` (seen in this run; not new).

**Review of B4 and B6 (twenty-four findings), 2026-12-21**, branch `claude/blissful-maxwell-on7tl4` (`9e5c932` to
`81691ff` and the documentation commit). No migration. With `NEXT_PUBLIC_BOOKINGS` unset nothing new is visible or
reachable, and the production shape is unchanged.

- **The dashboard** (findings 1, 4, 9, 10, 14 to 16 and 18):
  - `live.ts` records the account its values belong to and follows the account store: after a sign-out and a sign-in
    in one tab (a soft navigation) Home's card, the editor's booking fields and the previews no longer show the last
    account's visitors, services or request count, and a read still running for the last account is dropped (1,
    `9e5c932`);
  - once a bookable service exists, Home's booking task is "Buchungen noch nicht offen" and opens the sheet on its
    waiting view with the current reasons; the sheet never starts a second draft for such an account, the welcome
    flow's door included; switched off with nothing else missing, the task counts as done (4, `c394179`);
  - "Zu meinem Kalender" writes a request as `STATUS:TENTATIVE` with "(Anfrage)" in its title (`calendar-file.ts`
    `ownerCalendarEvent`); a request that lapses while its sheet is open is announced by one live region, the
    banner being `announce="off"` (9 and 18, `4582f52`);
  - the week view ends a span at its start plus the minutes that pass (§6), so a booking inside the repeated hour of
    25 October 2026 is drawn and a span across a change keeps its length (10, `196ef97`);
  - on a coarse pointer every Segmented of the panes and the setup sheet is 44 px high (`touchSegmented`), the move
    view's and the manage page's days scroll below 360 px with 44 px days, Home's "Alle Buchungen" is 44 px high (14
    to 16, `6bbee77`); a day's last range keeps its remove button's 44 px beside "Zeitraum hinzufügen" (the rows
    12 px apart on touch, `899a337`, found once `dashboard-polish` ran with the flag).
- **The visitor flow** (findings 2, 3, 5 to 8, 11 to 13 and 17):
  - the success view's reload (`?receipt=`) no longer puts the idempotency key into the page; a repeated request
    yields the manage token only while the booking is at most 15 minutes old (`REPLAY_TOKEN_MINUTES`) (2, `77cc62e`);
  - a request's success view names the request's e-mail, not a confirmation (`requestMailSending`, `requestMailSent`,
    `requestMailFailed`) (3, `fec17ae`);
  - in the visitor's zone the times are grouped by date and part of the day in the order they happen, a group on
    another date names it, and the bar names the chosen time's own date; the success view adds the visitor's own time
    when the offsets differ (`data-your-time`, on the receipt's reload too); the code's validity, its extension and a
    request's answer deadline are on the visitor's clock (5 to 7, `5e75aed`);
  - the header's language links keep the chosen day (8); a choice row draws its ring inside its edge and reaches 44 px
    to a finger on touch, the date strip keeps 4 px for the ring and snaps 4 px in (11, `d658383` and `5196224`). Drawn
    44 px high, the place and duration rows had put Chili's first time 1.7 px below a 360 × 640 screen (§8's
    acceptance; the phone run of the `@real` flow found it): a choice is drawn 40 px in its 44 px row again and its
    `::before` reaches the row's edge, which trims it (`4339c37`); what the
    creator wrote sits in `<bdi>` (12); a time's radio covers the whole time and `flow.css`'s scroll padding clears
    the bar (13); the small-screen language summary, the foot's links, the manage page's languages and the month
    table's arrows reach 44 px (17) (`d658383`).
- **Loading and budgets** (findings 21, 23 and 24):
  - each step loads its own island (`island/steps.tsx`): step 2 the entry and the days-and-times island, 9,479 B;
    step 3 the entry and the details island, 10,858 B; the manage page 9,429 B. From md the server's month table
    stands until a tap in it (the kit's grid had loaded about 34.7 KB gzip more without one).
    `check-route-budgets.mjs` budgets each step's path, forbids a date library before a tap and zod, the blocks
    barrel or a date library in every chunk after it through `import()`; `client-imports.test.ts` walks the booking
    pages' import graphs with `import()` (21, `5f4d529`);
  - the flow preloads its pairing's faces (`src/creator-font-preload.ts`, under next/font's names for a face with a
    metric fallback), so Playfair and Lato arrive with the CSS and the example flow does not shift (23, `baddd23`);
  - two ratchets more (24, `18d7647`): `/[locale]/app` at 338,900 B (§24's +0.6 KB on 338,308 B, rounded down)
    and the creator page code at +0 B, `/u/[username]` 32,100 B and `/[locale]/p/[slug]` 33,900 B
    (`PAGE_CODE_RATCHETS`); a route the build lacks fails.
- **Tests and CI** (findings 19, 20 and 22):
  - every test of `bookings-setup-real-app.spec.ts` carries `@real`, CI's phone step runs it, and
    `src/lib/real-spec-tags.test.ts` fails a test of a real spec without the tag (19, `05f79c4`);
  - `e2e-bookings` runs `bookings-setup-app`, `bookings-dashboard-app`, `console-theme-app` and `palette-app` on
    desktop and mobile and `dashboard-polish`'s Buchungen and G.3 tests on desktop (20, `677b73a`). Their first run
    found the 42 px remove buttons and two tests of the setup spec that had never run (`9454295`, `5cdfc99`). The
    optional failure on skipped tests is not built: the job's `env` gives the flag to the build and the runner alike,
    so against a build without it these tests fail rather than skip. `src/lib/flags.test.ts` asserts both steps
    (`48963b9`; the two CI commits had failed 2 of its tests until then);
  - the arrow keys through a day's times (`arrowThroughTimes` in `e2e/bookings.ts`) fail with the scroll padding
    taken out: the example flows (`13ef07f`) and the `@real` flow (22, `a7e87dd`);
  - the `@real` flow also checks a visitor in New York (the code's validity and the success view's own line, 6 and
    7), an Arabic visitor of the title "1:1 Session" (12) and the month table that stands until its first tap (21);
    the manage page's languages are 44 px at 390 (17) (`a7e87dd`). Two races its runs showed are gone: the locator of
    the creator page's booking action could take the top bar's copy, which slides out before the click, and EG18a's
    status read raced the minute's `bookings_tick` (the test now runs the tick first and expects `completed`);
  - `console-theme-app`'s Buchungen test pins the day as `bookings-dashboard-app` does: run on 22 December (Berlin),
    the demo's sample put Sara Haddad's Thursday on the 25th, a holiday, and the move view had no time to offer
    (`81691ff`).
- **Not built:** the kit's per-component subpaths suggested with finding 21 (`@linkyo/ui` has one export; the grid
  now loads only on a tap).
- **Open risks:**
  - `/[locale]/app` is 338,866 B on the demo build without bookings, 34 B under its ratchet (338,885 B in the
    production shape, which CI does not budget);
  - step 3's island is 10.9 KB of 12;
  - Lighthouse's phone runs on the demo build with bookings saw `/ar/p/elena-novak` (a creator page, not a booking
    page, whose scores `lighthouserc.json` asserts but not its CLS) at CLS 0.126 in 2 of 3 runs: the carry-over's
    Arabic font shift, not new.

**Plan B5 (e-mails, outbox, reminders and the scheduler), 2026-12-21**, lane `claude/blissful-maxwell-b5-emails` from
`591c46e` (`db993f8` to the documentation commit). Items 1–4 and 6–8 of the plan's B5 and item 9 (MAIL-1b); item 5 (the
two old maintenance jobs) waits for owner decision 24. With `NEXT_PUBLIC_BOOKINGS` unset nothing new is reachable: the
job route answers 404 (a production-shape row says so), the inline sends run only after a booking write, which needs
the flag.

- **Where it lives:** `supabase/migrations/20261221110000_booking_scheduler.sql` (hosted: `docs/SUPABASE_SETUP.md`
  entry 24 and the Vault snippet of O.7d) with `supabase/tests/bookings_scheduler.test.sql`;
  `features/bookings/server/outbox.ts` (inline, by id, the job; settling; delivery polling), `mail-transport.ts`,
  `reminders.ts` (`siteState().bookingReminders`), `zone-parity.ts`; `features/email/lister.ts` with
  `TemEmailLister` (`tem-sender.ts`) and `CaptureEmailLister` (`capture-sender.ts`);
  `features/email/templates/booking-mail.ts` and `booking-parts.ts`, `email.booking.*` in de, en and ar;
  `app/api/maintenance/bookings/route.ts`; `scripts/local-booking-vault.mjs` and `scripts/local-booking-timer.mjs`;
  `e2e/bookings-mail-real.spec.ts`.
- **Where the build differs from the text above:**
  - **The `net` revoke cannot run.** Supabase grants usage on schema `net` and execute on its functions to `anon` and
    `authenticated` as `supabase_admin` (event trigger `issue_pg_net_access`) and its tables to `PUBLIC`; the
    migration role is not that grantor ("no privileges could be revoked"). What keeps clients out: the Data API
    exposes only `public` and `graphql_public` (PGRST106 for `net`, proven over HTTP), and no function a client or the
    server role may execute calls `net.*` (pgTAP scans `pg_proc`); `worker_call` runs for its owner only. Whether the
    hosted project's role may revoke is the owner's question (Supabase support).
  - **Vault names:** `worker_origin`, `worker_secret`, `worker_env`. `worker_call` lower-cases the origin, drops a
    trailing slash and posts nothing (a notice) while the first two are missing.
  - **The outbox's new columns:** `attempted_at` (the pre-send marker, written by the trigger
    `booking_notification_attempt` on every claim path), `unsettled_at`, `settle_looks`; the state `unknown`.
    `booking_notification_done` takes the outcomes `sent`, `failed`, `uncertain`, `found`, `not_found`, `unknown`
    and `released` (a row a run never tried), and every outcome that leaves a row queued closes its attempt. A row
    whose attempt is still open (a claim no done closed) becomes `unknown` at its expiry, so B2's pgTAP case of a
    hold's code that nobody sent now reads `unknown`.
  - **Settling (MAIL-1, MAIL-1b):** the list asks TEM for the recipient (`mail_rcpt`), the exact subject (`subject`,
    then an exact match here) and the window from a minute before the attempt to five minutes after it, without
    `search` (the reference is not in every subject; TEM's `search` semantics are to be checked at O.3). An e-mail
    another row already owns (its `provider_id`) is not counted. A 2xx whose body never arrived is settled like a
    timeout. A settled "not sent" waits the backoff of its tries and fails after 6.
  - **What remains (transactional-email rule 6):** at least once, with duplicates made rare. A duplicate can still go
    out if TEM accepts a request more than five minutes after the attempt, or if two rows with the same recipient and
    subject are both unsettled in the same window (then neither is taken as sent: `unknown`, or a resend of the one
    that did not go). Nothing in the product's copy promises more.
  - **Reminders:** the job passes `reminders_on` from `LINKYO_BOOKING_REMINDERS` alone, not from
    `siteState().bookingReminders`: the latter also needs a fresh heartbeat, which is the job itself, and a job that
    restarted after a pause would otherwise supersede every due reminder as `reminders_off`. The site's sentences
    follow `bookingReminders` (switch, bookings live, heartbeat under 15 minutes), which is optional in `SiteState`
    (absent = off) so the 42 state literals elsewhere stay as they are.
  - **The job's time:** batches of 5 under a 60-second lease, no batch claimed after 45 s, no send started after 46 s
    (the rest released untried), the polling (50 rows) and the daily parity only within the first 30 s. The account
    deletion wakes the job by a POST to its route in `after()`, never runs it in its own function. The daily
    parity compares the zones accounts use (at most 30) for 400 days; its own heartbeat row is `bookings-parity`.
  - **`linkyo-cron-history`** (daily 04:13) deletes `cron.job_run_details` rows older than 7 days: B2's open risk.
  - **Arabic e-mails** set every value put into a sentence apart with FSI … PDI (a phone number read
    "1234567 170 49+" without it), except URLs and e-mail addresses, which a mail client's autolinker would extend
    over the mark; the From name and the invite stay clean.
  - **No `.ics` for a request:** `request_received`, `owner_request`, `declined`, codes, reminders and link resends
    carry no invite; a cancellation always carries a CANCEL (for a request that never got an invite the calendar
    finds nothing to remove).
- **After the merge with B6** (the B6 code is not in this lane): the dashboard's words for a sent row with
  `delivery = accepted` ("Angenommen"), `expired` ("Nicht gesendet (zu spät)") and the new `unknown` read from
  `my_booking_notifications` (the SQL already returns them); the reminder settings shown only with
  `siteState().bookingReminders`; the dashboard's cancel button (the route it calls is proven here over HTTP). The team
  console's list of `unknown` rows is B8's (`admin_booking`).
- **After the merge with the release `6965554`** (2026-12-22, B4, B6 and their review): B6's
  `20261221100000_booking_home.sql` and this lane's scheduler migration had the same version, and Supabase keys
  `schema_migrations` by the version alone, so `db reset` and a hosted apply would have stopped at the second. The
  scheduler moved to `20261221110000_booking_scheduler.sql`, after `booking_home`. Neither builds on the other
  (`booking_home` replaces only `my_bookings_state()`, which the scheduler does not touch; the scheduler's precondition
  names migrations 20 and 22), and no function, grant, trigger or cron job is defined in both, so no body had to be
  joined. `docs/SUPABASE_SETUP.md` lists them as entries 23 and 24 and go-live steps 12 and 13 (their read-only checks
  answer `true` on the local stack); `lib/supabase/migrations.test.ts` fails on a shared version. On the local stack:
  `db:reset` applies both in that order, `db:types` leaves `database.types.ts` unchanged, `db:test` passes 2145 tests in
  17 files (`ai.test.sql`'s 13 jobs are exactly what the migrations schedule), `db:lint` is clean; `pnpm typecheck` is
  clean and `apps/web`'s units pass (4990 passed, 6 skipped; `app-mode-guard.test.ts` passes since the release's review
  fixes).
- **B5 wired into B6's dashboard** (2026-12-22, after the release merge, `0cbaf45..`): the three open items above.
  - **The e-mail words** (`features/app/bookings/ui.ts` `mailWord`): §12's "Angenommen" became **"Unterwegs"** (en
    "On its way", ar "في الطريق"): in Buchungen "Annehmen" answers a request, so "Angenommen" beside a booking read as
    the person's booking being accepted. The other words are §12's; `unknown` reads "Unklar" with a line saying it
    cannot be told whether the e-mail went, that it is not sent again, and to check with the person (the owner's own
    copy: their inbox). `read.ts` had read `unknown` as `queued` ("Wartet"); it keeps it now. An unclear row never
    offers "Erneut senden"; `canResend` mirrors `booking_owner_resend` (same sequence, an address, expiry ahead).
    `booking_owner_resend` itself does not refuse an `unknown` row whose expiry lies ahead: only the dashboard keeps it
    back (open, B8's console or a migration). The overview list shows no e-mail state (`my_bookings` has none); the
    detail does.
  - **Reminders** (`reminders-group.tsx`, `reminder-choice.ts`): the place's layout reads
    `siteState().bookingReminders` at request time (`connection()` with real accounts, so the four panes are dynamic
    there; the demo build stays static and off) and passes it down. Off: Optionen has no reminder group and the detail
    lists no `reminder` row, though `booking_create` still writes one that the job supersedes. On: none, or one or two
    lead times from 30 minutes to 7 days, saved as `reminder_minutes` (the presets keep a stored other value).
  - **Absagen** (`cancel.ts`): the owner route's cancel body takes no idempotency key (a body with one is 400), so the
    booking's state is the guard: `booking_owner_cancel` answers `state` (409) for a booking no longer live and writes
    no second e-mail (`route.test.ts`). The client sends one request per booking at a time (a second confirm joins it,
    the dialog does not open while it runs) and settles a lost or refused answer by reading the booking: cancelled by
    the owner is success (mailed when the visitor's `cancelled` row of this sequence exists), anything else the error,
    with the sheet showing the booking as it now stands.
  - **Specs:** the B6 `@real` assertions that expected rows to stay `queued` (nothing sent before B5) accept `sent` now:
    the owner route sends inline in `after()`. A cancellation's message is checked in its snapshot while it waits and
    in the captured e-mail once sent, since the snapshot is emptied then.
- **Open risks:** the cancellation e-mail of a request that was never accepted still attaches a CANCEL; the
  notification-address code e-mail prints Berlin times and the link resend the creator's zone (neither snapshot
  carries the reader's zone); the delivery polling keeps asking about rows TEM cannot answer for until 48 hours
  have passed; `app-mode-guard.test.ts` fails on `features/app/bookings/ui.ts:99` (B6's file, failing at `591c46e`
  as well).

- **The B5 review** (2026-12-22, `cc591d4..`): 34 findings, each checked against the code; every one held.
  - **Sending (R1–R6):** only a 429 or 503 backs off unsettled (`NOT_TAKEN`); a 500, 502, 504 or 408 is settled
    through the list like a timeout. A 401, 403 or 404 releases every held row untried and stops the run (`tem_auth`,
    `tem_quota`, `tem_path`), as a list refused that way leaves its row unsettled. The new migration
    `20261222100000_booking_send_review.sql` gives the sender a last word before each send
    (`booking_notification_start`: still claimed with 15 s left, no open attempt, a reminder's booking still confirmed,
    unmoved and before its cut-off; it stores `sent_subject`), keeps ids a reset or a superseded send drops
    (`previous_provider_ids`, named by `booking_notification_owned`), and settling reads the list from 5 s before the
    attempt and matches the stored subject without bidi marks. Code deployed before the migration releases the run's
    rows and stops with `db_missing`.
  - **SQL and setup (R7–R10):** `booking_owner_resend` refuses `unknown` (`linkyo:state`). Vault's `worker_secret` is
    `BOOKING_WORKER_SECRET`, which only the bookings job route accepts (pg_net keeps the header in schema `net`; the
    hosted revoke on that schema needs `supabase_admin`, owner step). `bookingsMigrated` also asks `booking_job_fresh`.
    The account deletion wakes `siteUrl()`'s job only on that site. Polling skips the first minute after a send.
  - **E-mails (F1–F7, F12–F14):** a discreet e-mail opens with a hidden preheader and puts the service after time,
    place and price; cancelled and declined e-mails offer only the booking, a reminder past the cut-off says changes
    go through the creator, a lapsed request has its own subject, the creator reads the visitor's cancellation reason
    (snapshot `visitorReason`) and, for a request, by when to answer; the button and the invite open the booking
    (`?booking=`); Arabic leads are neutral; English says "booking number" and "email"; the invite's file name follows
    the language. The §17 notice's wording (de "in deren Auftrag", ar "نيابةً عنه") is queued for the lawyer in
    `REVIEWED_WORDS`, unchanged.
  - **Dashboard (F3, F8–F11):** a cancelled-by-the-person booking shows "Grund der Absage"; Arabic `unknown` reads
    "غير معروف"; an accepted row older than 48 hours reads "Gesendet"; each row says when it goes out or went out
    (`due_at`, `sent_at`); the two reminder pickers keep their order and the footer says "Keine" in the first removes
    both.
  - **Tests and CI:** turbo's `test` task hashes the migrations and the root files the units read; the scheduler's
    pgTAP runs beside the local Vault script; EW19's mapping is pgTAP; the "bookings off" @real test and the production
    shape call the job route with a real secret; the reminders-on tests run in `real-e2e-bookings` with the switch on;
    a code confirmed under manual approval is an @real line; the heartbeat restore only undoes its own write.
- **Open risks:** whether TEM keeps U+2068/U+2069 in a stored subject is unverified (settling ignores them either way);
  the §17 wording waits for the lawyer; a reminder's lead time shorter than `cancel_until_minutes` is allowed and only
  the e-mail adapts.
- **After the merge with the release `1cf312b`** (2026-12-22, `rel-b5`, merge `513a8cd`): `/[locale]/app`'s ratchet is
  339,228 B (§24: 339,198 B and Chili's 30 B of clip stills), not the 339,198 B that the B5 entries under "Verified"
  name; with the still addresses written out whole (§24) Home measures 339,160 B on the demo build with bookings on,
  339,177 B without them and 339,198 B on the production shape. Lint and git leave out every `.next-*` build folder (the
  release's `aa6415e`: `.next-*/**` in `apps/web/eslint.config.js`, `.next-*/` in `/.gitignore`), so the caveat there
  that `eslint .` reads any `.next-*` folder but `.next` and `.next-production`, and that lint ran once the build
  folders were removed, no longer applies. Turbo's `test` task also hashes `/.gitignore` and `.claude/skills/**`, which
  `build-folders.test.ts` and the ADR tests read.

**Plan B7 (calendars without credentials), 2026-12-22**, branch `claude/busy-darwin-5ybtm0` (`dfd3d50` to the
documentation commit). Items 1 to 4 of the plan's B7 are built. Item 5 is open: a person on the team has to export real
Google, Outlook and iCloud test calendars. With `NEXT_PUBLIC_BOOKINGS` unset nothing new is reachable: the job's route
and the feed answer 404, and Buchungen with its Optionen is a 404 as before.

- **Where it lives:** `supabase/migrations/20261223100000_booking_calendars.sql` (hosted: `docs/SUPABASE_SETUP.md` entry
  26 and go-live step 15) with `supabase/tests/bookings_calendars.test.sql`; in `features/bookings/server/`
  `calendar-fetch.ts` (one calendar over HTTP), `ical-import.ts` (the parser), `windows-zones.ts`, `calendars.ts` (the
  job, the refresh after a slot read, the owner's read) and `feed.ts`; the conditional request in
  `features/ai/server/safe-fetch.ts`; `app/api/maintenance/booking-calendars/route.ts` and
  `app/api/booking-feed/[token]/route.ts`; `staleMail` in `features/email/templates/booking-mail.ts`; in
  `features/app/bookings/` `calendars-group.tsx`, `calendar-add-sheet.tsx`, `calendar-address.ts` and
  `calendar-status.ts`; the help article `kalender`; `e2e/mocks/calendar.handler.mjs`, `e2e/calendars.ts` and the specs
  `bookings-calendars-real`, `bookings-calendars-real-app` and `bookings-calendars-app`.
- **Where the build differs from the text above:**
  - **The feed's address** is `/api/booking-feed/<token>` (§1 and §13 now say so), not `/api/bookings/feed/<token>`:
    `feed` is a name a creator can have, and a static segment there would take that creator's booking routes. A trailing
    `.ics` is accepted.
  - **The address is shown once,** right after it is made or replaced, since only its hash is stored. Afterwards the
    pane says since when it is active (`feed_rotated_at`). `booking_feed_stop()` ends the feed without making a new one.
  - **What the feed holds:** `requested` (as TENTATIVE) and `confirmed` bookings, and `completed` and `no_show` ones of
    the last 30 days; at most 2,000. Holds, declined, expired and cancelled ones are left out, so a cancelled one goes
    at the calendar app's next refresh. Without `feed_includes_names` each reads "Buchung", "Booking" or "حجز" in
    `owner_locale`.
  - **`busy_stale = closed`** closes the whole account, not one calendar's days: while any calendar has had no good read
    for 30 minutes, no time is offered (`busyClosed`), from the moment the note appears. The 6 hours only send the
    e-mail.
  - **All-day events** follow a column the text only calls "a setting": `booking_settings.busy_all_day`, default true.
    The spans are stored with `all_day` and left out where times are judged, so the switch needs no new fetch.
  - **`connections` holds more than §3 lists:** the state `new` (never read), `host`, `url_hash` (the same address only
    once per account), `last_modified`, `window_end` and `read_zone` (how far, and in which zone, the stored copy was
    read: a condition is sent only when both still fit), `events`, and the claim of the read in progress. The provider
    check allows `ics` alone; plan B9 widens it.
  - **`booking_calendar_add` takes** `https`, `webcal` and `webcals`, without user info, a port or an IP address, at
    most 2,048 characters, and 10 adds in 24 hours. The owner's own read ("Neu lesen", and right after the add) goes
    through `POST /api/bookings/owner` (`calendarRead`), at most once a minute per calendar, also while bookings are
    off.
  - **Fetching:** the type rule for `text/calendar` is wider than §13's test: some servers send `text/plain`,
    `application/octet-stream` or no type, and `ical-import.ts` refuses what is no calendar. A 401, 403, 404 or 410 is
    `gone` and turns the calendar `broken`; a broken one is tried once an hour.
  - **RRULE** is read in the parts `ical-import.ts` lists at its top. An event with any other part blocks its first date
    only and is counted in the job's log line (`unsupported`).
  - **The job claims one calendar at a time per worker** (4 workers), so a claim never lapses while it waits, and claims
    nothing after 25 s of its 60: about 50 calendars a run when each takes 2 s.
  - **The refresh after a slot read** (the slots route and the booking page) runs at most once a minute per account and
    server process. The times read for a move on the manage page start none: the job covers them.
  - **`worker_call`** sends Vault's `worker_secret` here too, so both job routes accept `BOOKING_WORKER_SECRET` (the B5
    review; §12 carries a note).
  - **`busy` in the engine** comes after `taken` on both sides. A day whose times all fail for `busy` reads as booked
    out, like `taken`. An owner's entry or move over a busy time is a warning, saved only with `override`.
  - **The week view** reads its own busy times (`my_booking_busy`, at most 31 days) and draws them apart from bookings.
  - **`calendarProviders()`** returns nothing, and no screen asks it yet: plan B9 connects it.
- **For the tests:** `BOOKING_CALENDAR_TEST_PORT` sends every calendar read to a stand-in on `127.0.0.1`, whatever the
  host, so a test adds an address with the shape of a real one. The server ignores it while `VERCEL` or `VERCEL_ENV` is
  set.
- **The reviews** (security, correctness, the pane) gave 27 findings, some of them the same defect seen twice; two
  attackers then tried the fixes and found more of the kind. The main ones, closed with tests:
  - a pasted file of about 100 KiB could hold the server process far past the parser's 3 s: the clock is now looked at
    for every event, zone and long list, and one formatter a zone is kept (`734ee76d`, `27464e80`);
  - a file cut off in the middle counted as a complete read and freed the missing times: only a whole one counts, and
    the last good copy stands (`734ee76d`);
  - one event ending in the year 10000 made the database refuse the calendar without a failure or an alert: such a
    refusal is recorded (`c2049249`);
  - `safe-fetch.ts` went on downloading the body of an error, a redirect or a 304: the connection closes as soon as the
    answer is known (`581a8171`);
  - a suspended account's calendars were still read, and copies stayed without a limit: such calendars are not claimed,
    busy times go 2 days after they are over, and all of a calendar's after 30 days without a good read (`7e6079be`);
  - a surname after a no-break space reached the feed, and an empty feed had no component (`e220cb4c`);
  - with bookings off the pane warned of calendars nobody reads, and a failed "Neu lesen" said nothing (`4edf804d`).
- **A route's own `Referrer-Policy` did not reach the browser:** a header in `next.config.ts` for all addresses won over
  the one the feed's route set. A later rule there now sends `no-referrer` for the feed and `/api/bookings/ics`, and
  `csp.test.ts` holds it (`bc250c5`). The route's unit test had passed all along.
- **Open risks:**
  - the three `*.synthetic.ics` files are written by hand after the providers' formats; a real export may differ in ways
    no test shows (plan B7 item 5);
  - the feed has not been subscribed to from a real calendar app, and the stale e-mail has not been seen in a real
    client (the client matrix waits for O.3);
  - the feed's token is part of its address, so the platform's access logs may hold it; Linkyo's own logs never do. A
    new address or the end of the feed makes it worthless;
  - the feed allows 30 reads a minute per address; a calendar provider that fetches for many creators from one address
    could reach that and answer later;
  - postgres may not delete a Vault row, so every removed calendar leaves an emptied entry (`calendar-removed:<id>`):
    for B8's purge;
  - more than about 50 calendars at once make the copies older than 15 minutes; the heartbeat and the counts in the log
    show it (H3.3).

**Plan B8 items 1, 1a and 2 (the team's side), 2026-12-23**, branch `work/b8`.

- **One database file** (`20261225100000_booking_team.sql`): two permissions, eight `admin_*` functions, an index for the
  search by address, and five existing functions replaced whole: `admin_activity`, `booking_profile_deleted`,
  `booking_cancel_all_future`, `admin_moderation_target` and `admin_moderate`. **Whoever replaces one of these next copies
  the newest definition**; the file's guard sees an older version of the last two, not a newer one.
- **The three reads are volatile, not stable**: they ask `booking_clock()`, as `my_bookings_state()` does. Call them with
  a plain `rpc()`, never with `{ get: true }`.
- **Many e-mails in one statement.** An account that goes, and a mass cancellation, write their visitors' e-mails
  together (`booking_notify_cancelled()`, internal): deleting an account with 500 future bookings took 560 ms in the
  database and takes 150 to 270 ms. The job then sends one e-mail at a time, some hundred in a run of 46 s every five
  minutes, and takes the soonest appointments first (`created_at` counts on by a microsecond a row). So no screen
  promises a number of minutes for them.
- **One route** (`POST /api/admin/bookings`): the member's own session does the write, the server's key only sends what it
  left. An answer that got lost is never repeated by the console: it reads the booking again and says what stands. A
  second tap on "Noch einmal senden" while the e-mail is on its way answers 200 and sends nothing more; a lock held for
  more than 3 seconds answers 503 `busy_retry`, and nothing is written.
- **The console** (`features/admin/bookings/**`): the place, one booking, a customer's tab, and "Künftige Buchungen
  absagen" after a stop. A contact in clear goes from the screen after ten minutes, on leaving the page and on sign-out.
- **The words of the console's bookings are not in the browser while the flag is off** (`!admin.bookings` in
  `client-messages.ts`), and the demo's made-up reports load only when somebody asks for a report.
- **What the end-to-end tests found and changed:** a report on `linkyo.app/<name>/termin` typed without `https://` keeps
  its address, so it counts as one about bookings; with letters at twice their size on a phone the figures, the found
  bookings and a customer's addresses wrap instead of being cut.
- **Holidays need a state.** Without a Bundesland neither the database nor the page closes any holiday (§6 computes them
  from `holiday_region`). The dashboard said "Nur bundesweite Feiertage"; its words and the help article now say what
  happens. Closing the nationwide ones by default would be a change of the engine on both sides, with new parity cases.

**Plan B8 items 4 and 5 (the site's lines, the launch check and the documents), 2026-12-23**, branch `work/b8`.

- **The gallery's category is a prop, not a category.** §16's "Terminbuchung" cuts across the seven categories (a lawyer
  stays under "Selbstständige und Firmen"), so `CATEGORIES` is unchanged and `ExampleGallery` takes an optional
  `bookable`. The page leaves it out while bookings are off: React writes even an undefined prop into the page.
- **The reminders' help article has a switch of its own.** `/hilfe` is built once, so `LINKYO_BOOKING_REMINDERS` counts
  while building: it is in `turbo.json`, and O.7i redeploys without the build cache.
- **The launch check answers "waiting" (exit 3)** when only legal texts are missing. The plan's one word "ready" would
  have made it useless until the texts are released.
- **The site's own project.** The check takes the project from the live page's `connect-src`, not from an argument.
- **Migrations by what they leave behind.** The Management API records no version, so the check compares each function's
  body (MD5), the tables, the jobs and the reserved names with `supabase/migrations`. A file replaced whole by later ones
  (`media_kit`, `booking_engine`) cannot be seen on its own; its successors are.
- **Not built: item 3 (legal).** The owner writes legal texts. What is missing, and where each would go
  (*built since: "The texts, and the last points before the first booking" below, and
  [0142](0142-owner-releases-legal-texts.md); the variable is now `LEGAL_RELEASED`*):

  | What | Where | How the launch check sees it |
  |---|---|---|
  | The contract for data processing (AVV) as a page | `apps/web/src/app/[locale]/(legal)/avv/page.tsx`, its text in `features/legal/texts.ts` beside the others, with a link from Datenschutz and AGB | the file exists, and `/de/avv` answers on the live site |
  | Datenschutz: section "Terminbuchung auf Creator-Seiten" (roles, data, purposes, legal bases, recipients, retention, rights, no cookies) and its line in "Speicherdauer" | `datenschutz()` in `features/legal/texts.ts`, shown by a new option `bookings` that is on before the flag: the text comes first (O.7g) | the word "Terminbuchung" stands in that function, and in the live page's main part |
  | AGB: the paragraph on appointment booking (Linkyo is not a party to the appointment; what the creator owes the visitor) | `agb()` in `features/legal/texts.ts` | the same, in `agb()` |
  | The booking notice in the creator's name, and the 34 marked words | the messages `booking.*` listed in `features/bookings/visitor/legal-words.ts`; an approved key leaves that list | the list is empty |
  | The approval as a whole | Vercel: `LEGAL_REVIEWED=1` | the live pages show no draft banner |

**What must hold before the first booking, the database (2026-12-25)**, branch `work/booking-ready`:
`20270101100000_booking_ready.sql`, tests `bookings_ready.test.sql`. The legal texts are with the owner; writing them
showed what the code did not do yet. Seven of those points are the database's, and §3, §9, §12 and §17 say how each
works now.

- **The counters of today outlive a deletion until the night.** Deleting them all, as first planned, would have lifted the
  caps on e-mails to one address: the answer to a booking carries the manage link, so a mailbox is not needed to cancel
  and delete. They lose the booking and their time of day (`at` = the start of the Berlin day), and the next purge takes
  them.
- **Acceptances keep name and address** beside version and time. The first review found the case this has to hold in: a new
  account types its legal notice in the setup sheet and accepts in the same breath, while the notice is saved 0.4 seconds
  later. So the sheet saves first, and an acceptance without a name or an address gets them as soon as the notice has
  them, whatever screen saves it: the trigger `booking_dpa_name` on `sites`. Its time and what stands never change.
  - Every save of a page sends the notice along, so the trigger looks at whether it changed and runs only then.
  - It waits for nobody (`skip locked`), so no save of a page is held up and none can end in a deadlock. What it might
    pass over is covered from the other side: `booking_dpa_accept` holds the notice from reading it to its end, so a
    notice saved in the same moment is either read whole or finds the acceptance.
  - The rows copied by the migration have neither, for nobody knows the legal notice of then; they get both when the
    notice changes or the contract is accepted again.
- **"Link erneut senden" takes the account's lock** (`booking_link_resend`), as every other write does: without it, one
  that ran while a deletion did could write an e-mail with the address that was being deleted.
- **The copy of the acceptances comes last** in the file, after the wait for `bookings`. `booking_settings` is not locked
  for it: whoever saves a booking holds it and may be waiting for `bookings`, and a call of the old function that is
  already running would slip through all the same. Go-live step 27 counts what is missing and says how to copy it.
- **Shorter is final after one night.** A creator who shortens the period and lengthens it again after the purge does not
  get the old one back; undone the same day it changes nothing.
- **A block of an IP address ends after 6 months for the whole site**, sign-in included, unless it is renewed.

**What must hold before the first booking, the web (2026-12-25)**, the same branch; §8, §14 and §15 say how each works
now.

- **The dashboard asks before the database refuses.** `agreementGaps(state)` (`features/app/bookings/agreement.ts`) reads
  the contract and the health answer from `my_bookings_state()`, so it holds on a database without the migration too; if
  the state is not there yet, the database's `linkyo:agreement` (409 `agreement`, `reason` `dpa` or `health`) says it in
  the same words. A health answer "yes" is an answer: nobody is asked again, the screen says that bookings for health
  services are not available yet.
- **What is typed stays.** If the contract or the answer goes missing while "Buchung eintragen" is being filled in (another
  tab, a version whose time is over), the form stands with a note above it, a refusal keeps its sentence, and the draft is
  there again after the way to Optionen. The bare list replaces the form only while nothing is typed. The link goes to the
  card of the contract or the question itself, whichever its words name first (`to-missing.ts`): the legal notice's card
  stands first and fills a phone. The sheet gives the focus to the page once it is gone, on a slow phone after the card has
  it: then the card takes it back.
- **A card that is done hands the focus on** (`use-next-focus.ts`): to the next one, else to the group's title, and brings
  that title to the middle of the screen (at the top a phone shows the toast), with the switch after the last card.
- **A new version is called one** (`dpaNew`) for whoever accepted an earlier one whose 30 days are over: in the sheets, in
  Übersicht, in Optionen with its row under "Rechtliches", and in Home's task.
- **On a database without the migration** nothing fails: the export's four new columns stay empty and nobody loses a
  function. Two lines are true only once it has run, and both show only with the flag on: the retention line in Optionen
  and "Nach 6 Monaten endet die Sperre von selbst." when an IP address is blocked, under Sicherheit (in the question and
  in the form, which asks none) and at a customer (`admin.bookings.blockEnds`, `useBlockEnds()`). So go-live step 27 comes
  before the flag; a deployment without the flag may come before the migration, for its words are true either way.
- **"Meine Daten exportieren" goes through the place's client** (`account-export.ts` with `loadBookingsClient`), so a demo
  and a real account make the same file and no field has two readers. Its code is loaded when somebody exports, and with
  bookings off never. `real-client.ts` now names the account in every read of a table, not Row Level Security alone: a
  team role may read other customers' rows one day, and those are not in anybody's own file. A table or function that is
  missing counts as nothing kept there; any other failure ends the export with a sentence, instead of a file that looks
  complete. The parts from before the bookings (sign-ins, subscription, invoices, invites, artists) hold to the same rule
  since, bookings on or off. Lists are read to their end in steps of 1000; the bookings come in one answer, as they do for
  the CSV. With a calendar connected that can take seconds on a slow line: the row says so and takes no second tap.
- **The demo follows the database:** both refusals, what "Angaben löschen" takes (the e-mails' proofs and the zone too),
  and the export. A forgotten booking keeps a mark that it was confirmed once, for the numbers alone.
- **The console's switch is off for every stop.** Someone who suspends an account and leaves it off reads no reminder
  afterwards; the customer's Buchungen tab still offers "Künftige Buchungen absagen".

**The texts, and the last points before the first booking (2026-12-25)**, branch `work/booking-legal`:
`20270102100000_booking_release.sql`, tests `booking_release.test.sql`. The owner released the texts on bookings; who
releases texts, which ones, and how a new version of the contract is made is [0142](0142-owner-releases-legal-texts.md).

- **The texts are pages.** `/avv` and `/avv/2026-12-25` (`features/legal/avv.ts`), the Datenschutz section
  (`booking-privacy.ts`) and the AGB part (`booking-terms.ts`), both at `#terminbuchung`, on the site in every build. The
  legal pages print from a button, without the site around the text, and in plain block flow: a grid's rows are drawn over
  each other where a page ends. `avv` is a reserved name.
- **One version for the contract and the AGB part:** `2026-12-25` in `AVV_VERSIONS` and in `booking_dpa_versions`.
  `2026-12-20`, a row without a text, is deleted where nobody accepted it; elsewhere it counts as an earlier version.
- **What is accepted is said where it is accepted.** `DpaTerms` (`features/app/bookings/dpa-terms.tsx`) in Optionen and in
  the setup sheet: the contract in short, both whole texts in a tab of their own, what "Akzeptieren" means with the
  company and the version, that the German text is binding. The version that is shown is the one that is stored; a version
  this build has no text for is not offered. When a newer one came meanwhile, the state is read again and the words say so
  (`conflict`). The row under "Rechtliches" leads to the version that was accepted.
- **The question about health also asks about secrecy** and other specially protected data. Whoever had answered "no" to
  the narrower one is asked again; a "yes" stays. With "yes" the setup ends on the outside link, as before.
- **A price says what it means:** choosing one in a service or in the setup shows that the creator confirms to be a trader,
  which visitors see in step 3, and what may not be offered here (`priceHint`).
- **Step 3's notice** says with whom the appointment is and names the right to object, both open; the rest is folded: also
  where the two service providers outside the EU sit, what the e-mail service keeps longer, and the address to object to
  Linkyo itself. Its link and one in every e-mail to a visitor lead to `/<lang>/datenschutz#terminbuchung`.
- **The words need no list any more:** `legal-words.ts` is gone; `submit-words.test.ts` keeps the § 312j words apart from
  the checkout's.
- **The creator hears from the team:** the e-mail after "Künftige Buchungen absagen" (§15). It rests on the newest decision
  in force that stopped the account, the page or the bookings, and is sent once, by the route that cancelled.
- **Three example flows.** Moritz Albrecht keeps his outside booking link, the site's section on bookings shows Sarah
  Neumann, and the welcome flow asks a lawyer for the link of the practice's own tool alone (§14, §16).
- **The launch check** compares the contract's newest version in the database with the newest text in the checkout and with
  the version the live pages name, and names a page that still says that bookings are not open once the flag is on.
- **Order.** The migration runs after `/de/avv` answers on the live site (`docs/SUPABASE_SETUP.md`, step 28). The web
  release may come first: on a database without it nothing can be accepted, and the dashboard says that the contract cannot
  be shown.

## Verified

**Plan B1 (booking foundations), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` from `eada1ac`. Items 1, 2, 3, 5
and 7 of the plan's B1 are built; item 4 (TEM's real send) waits on owner step O.3 (§11, "Pending (O.3)"); item 6
(Arabic type) is a later step. Nothing booking-related renders on any existing screen: the flag is off by default and
in the production shape, and the only visible trace with the flag on is the `booking` icon group on `/design`.

- **Zones** (`lib/time/zoned.ts`, `zoned.test.ts`, 16 tests): Berlin's gap (2027-03-28 02:30 moves to 03:30 CEST) and
  overlap (2027-10-31 02:30, both instants), Cairo, Kolkata, Lord Howe's 30-minute summer time, São Paulo, 29 Feb 2028,
  the year end; formatters pinned to the Gregorian calendar, Latin digits and `h23` for de and ar (en by region);
  `weekStart` Monday for de and ar-AE, Saturday for ar-EG, Sunday for en (US); pinned for every served language and the
  regions met most (DE, AT, CH, US, GB, IE, EG, SA, AE), so a server and a browser without `Intl.Locale` week info agree. `features/payments/delivery.ts` uses it; `delivery.test.ts`
  is unchanged and passes (20 tests).
- **Calendar files** (`lib/ics.ts`, `ics.test.ts`, 13 tests): folding at 75 octets never splits a UTF-8 character;
  TEXT escaping and control characters stripped, so a name carrying a line break and `ATTENDEE:`/`X-INJECTED:` lines
  yields no extra property;
  `bookingInvite()` REQUEST and CANCEL with `SEQUENCE`, a bare UUID as UID, one ORGANIZER and one ATTENDEE; a parse
  round trip. The live reminder writes through it (`poster/live-ics.ts`), with the same file name, UID, duration and
  alarm: `live-time.test.ts` (7 tests) compares it byte for byte with the writer as it was at `eada1ac`. The writer
  loads on the tap, so `/[locale]/p/[slug]`'s page code went back from 35.3 KB (a static import) to 34.1 KB of 35.0;
  a chunk that does not load ends the tap without an unhandled rejection.
- **E-mail:** `EmailMessage` carries `fromName`, `replyTo`, `attachments` and `headers`; `assertSafeMessage` refuses
  CR/LF and other control characters in them, a Reply-To that is not one address and reserved header names. TEM maps
  them (`from.name`, `additional_headers`, base64 `attachments`), aborts after 8 s, returns the message id and throws
  `EmailSendError` with `permanent` or `transient`; capture writes attachments into `<file>.files/` and
  `readCapturedMail` returns them (`email.test.ts`, 14 tests). `templates/render.ts`'s date helpers take a `timeZone`
  (default Europe/Berlin). **Byte identity:** every template in de, en and ar was snapshotted first (commit `993f9bb`,
  75 snapshots); after the change, all 75 are identical once the three named head additions
  (`<meta name="color-scheme">`, `<meta name="supported-color-schemes">` and the dark `<style>` block) are removed, each
  found 75 times, and `git diff` of the snapshot file is exactly 75 head lines. The dark block's colours come from the
  tokens and pass AA (`snapshots.test.ts`, 79 tests).
- **Icons:** the `booking` group (booking, time, duration, time zone, add to calendar, reschedule, cancel, holiday,
  availability; `event` is not reused) in `packages/ui/src/icons.ts`, with a test; `/design` shows it only with
  `NEXT_PUBLIC_BOOKINGS=1` (`design-system-v2-app`: 32 passed, desktop and mobile).
- **Flag and guard:** `readBookings` / `bookingsEnabled` (`flags.test.ts`), `.env.example`, `turbo.json`;
  `features/bookings/build-guard.ts` in `BUILD_GUARDS` refuses a real-accounts build with the flag on and a transport
  other than `tem` or `capture` (4 tests); `build-env.test.ts` sees both variables. The forced production-shape check
  builds with `NEXT_PUBLIC_BOOKINGS=1` and `EMAIL_TRANSPORT=tem`: 50 of 51 rows fail as they should (bookings adds no
  row: nothing renders yet).
- **Gates on the last commit:** `pnpm lint` 7/7 and `pnpm typecheck` 6/6 clean; `pnpm test`: web 4168 passed and 5
  skipped (340 files), blocks 596, tokens 87, config 84, ui 52; the demo `next build` and the route budgets pass
  (`/[locale]/p/[slug]` 34.1 KB, `/u/[username]` 32.4 KB of 35.0; `/[locale]/app` first load 336.9 KB of 350.0; HTML
  `/de` 55.4 KB of 60.0); no key value in `.next/static`. Production shape: 51 passed.
- **E2E (port 3100, demo build):** the live reminder (`app.spec` "calendar reminder", desktop and mobile, `live.ics`)
  and `app-mode-app` (22 passed, 16 phone-only skips on desktop; the reminder through the bridge).
- **Real mode** (local stack after `pnpm db:reset`, a build with the local keys, `NEXT_PUBLIC_PAYMENTS=test`,
  `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, `EMAIL_TRANSPORT=capture`): every spec that reads captured mail
  (`contracts-app checkout-app orders-app reports-app admin-money-app team-fixes-app`, `--grep @real --grep-invert
  @global`, desktop and mobile): 80 passed. The captured HTML carries the three head additions.

**Plan B2 (booking database), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (this run from `5532a27`; B2 is
`d9a98a2` to `311a9bc` and the documentation commit). Items 1 to 5 of the plan's B2 are built: the migration
`20261220100000_bookings.sql` (after every migration on this branch and on `origin/claude/ecstatic-bohr-7ontfa`),
`supabase/tests/bookings.test.sql` with `ai.test.sql`'s cron list and `public_pages.test.sql`'s count of 74 reserved
names, `rules.ts` with its mirror tests, `features/bookings/limits.ts` with `limits.test.ts`, the regenerated
`database.types.ts` and `docs/SUPABASE_SETUP.md` (the migration, its read-only checks and O.7a's read-only count
query). O.7a's hosted counts and O.7b are owner steps and pending; nothing here touched the hosted project.

- **Database:** `pnpm db:reset` exit 0 (33 s); `pnpm db:test` 16 files, 1910 tests, PASS, of them
  `bookings.test.sql` 362, which covers the acceptance list's lines in SQL (EW1, EW2, EW4 to EW6, EW10 to EW12, EW16,
  EW21 to EW24, EG2 to EG4, EG7 in both sequential orders, EG8, EG9, EG11, EG18a, EG18c, EG18d, EG19, EG20, EG22, the
  grants, RLS and every `lock_timeout = '3s'`); EW7 is `ai.test.sql`'s cron list (both jobs) and the rollback below;
  EG7's race and the 55P03 line are the two-connection spec below. `pnpm db:lint` (plpgsql_check, warning level): no
  schema errors; `pnpm db:types` after the reset leaves `database.types.ts` unchanged. O.7a's query on the local stack
  answers 0, 0 and 0.
- **Rollback (EW7)** on a copy of the local database (`create database … template postgres`): with the migration
  applied the copy has 57 relations named `booking*` in `public`, 78 functions (`booking*`, `my_booking*`,
  `bookings_tick`, `public_page_extras`), 2 jobs and 1 trigger; the
  header's statements in one transaction leave 0, 0, 0 and 0 (the 5 reserved names and `btree_gist` stay); the file
  applied again with `psql -1` gives 57, 78, 2 and 1; rolled back again 0; applied a third time 57, 78, 2 and 1;
  `bookings.test.sql` then passes 362 of 362 on the copy, and `pg_dump -s -n public` of the copy equals the original's
  (16,294 lines each; only pg_dump's random `\restrict` keys differ). The copy was dropped.
- **Two connections (EG7, the 55P03 line)** in `e2e/bookings-db-real.spec.ts` (`@real`, desktop, psql sessions through
  `e2e/db.ts`): 3 passed, and 15 of 15 with `--repeat-each 5 --workers 4`. Each race fails when its guard goes: the
  tick without `skip locked` (it then waited 2.96 s for the owner's lock) and the decision without
  `status = 'requested' and expires_at > booking_clock()` (it then confirmed a declined request), each tried on the
  local stack and restored byte for byte (`pg_get_functiondef` compared), the stack reset afterwards.
- **Gates:** `pnpm lint` 7 of 7 with the token guard clean; `pnpm typecheck` 6 of 6; `pnpm test`: web 4200 passed and 5
  skipped (345 files), blocks 597, ui 130, tokens 100, config 95. The markup golden was refreshed on purpose for the
  portfolio sample's `/terminbuchung` (`311a9bc`): only its 51 portfolio entries move, and before the refresh each of
  the 51 rendered with the project back at `/termine` matched the stored fingerprint exactly.
- **Builds:** the build with real accounts (the local keys, `NEXT_PUBLIC_PAYMENTS=test`,
  `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, the Ticketmaster test key) and the demo build, both without `NEXT_PUBLIC_BOOKINGS`:
  exit 0; no key value in `.next/static`; route budgets pass on both (`/[locale]/app` first load 337.8 KB of 350.0,
  `/[locale]/p/[slug]` page code 33.8 KB of 35.0, `/u/[username]` 32.1 KB, HTML `/de` 55.3 KB (demo) and 56.3 KB (real
  accounts) of 60.0, every ratchet held). Production shape: 54 passed; the forced run: 53 of 54 rows fail as they
  should (bookings still render nothing).
- **Real mode**, CI's real-e2e sequence on the build with real accounts, against the local stack after a fresh
  `pnpm db:reset` (the mocks, captured mail and the local team code as in `ci.yml`): `supabase.spec.ts` (sign-up,
  username, account deletion; desktop) 14 passed; every `@real` spec (`--grep @real --grep-invert @global`, desktop
  and mobile, 234 tests in 19 files, `bookings-db-real` among them) 232 passed and 2 skipped (`analytics-real`'s two
  tests for `LINKYO_ANALYTICS=off`), in 9.2 min; `--grep @global --workers=1` 2 passed. Afterwards the database holds
  no `eg7-` account and no booking, outbox or limit row.
- **Demo suite** (the demo build, `--project desktop` and `--project mobile`, three shards each, 2 workers): desktop
  1983 tests: 1696 passed, 286 skipped, 1 failed; mobile 1798 tests: 1474 passed, 323 skipped, 1 failed. The two
  failures are timing probes under the full run's load on 4 cores, not B2's code (B2 changes no screen; in the browser
  it only adds five words to `rules.ts`'s reserved names): `try-phone.spec.ts` W5 (the demo's last piece inside the
  phone within 5 s; it failed the same way in phase G/D1's full run) passed 3 of 3 alone with `--repeat-each 3`;
  `home-speed-app.spec.ts`'s tap probe on `/de` (worst interaction 312 ms against 200) passed 3 of 3 alone.
  `portfolio-page-app` (the sample project at `/terminbuchung`) is among the passes, 188 of 188 also when run alone.

**Plan B3 slice 2 (slot engine), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (from `ff3d8d9`). Item 1 of the
plan's B3 is built (ADR §6, §7, §12; on `lib/time/zoned.ts`); the routes (slice 3) and the rest of B3 are later steps.
The new migration on the hosted project is O.7b (pending); nothing here touched the hosted project.

- **Database** (local stack, Postgres 17.11): `pnpm db:reset` exit 0 with `20261220110000_booking_engine.sql`;
  `pnpm db:test` 16 files, 2001 tests, PASS (B2 had 1910): the generated block holds 87 rows (31 slot cases, 32
  offsets, the 4 named aliases both ways, the 16 states' holidays 2026 to 2035) and 4 hand-written checks of `options`
  (buffers 10 and 20 with travel, notice 45, window 60, an inactive service absent). `pnpm db:lint`: no schema errors;
  `pnpm db:types` leaves `database.types.ts` unchanged. `node apps/web/scripts/bookings-fixtures.mjs --check` passes.
- **Engine against SQL** (`slots-sql.test.ts`, 40 accounts × 250 random starts = 10,000 per run, in 18 zones among
  them Berlin, Cairo, São Paulo, Nuuk, Kathmandu, Tehran and Lord Howe, ranges often around an offset change in 2027 or
  2028; random hours, overrides, time off, holiday regions, options with buffers and travel, live bookings and caps;
  starts drawn from the engine's own slots, from wall times on a 5-minute step (either instant of a repeated hour) and
  from any minute; each start's `problems` compared with `booking_slot_problems` and `booking_slot_allowed` at the same
  fixed clock, in a transaction rolled back): 0 differ with a random seed (37.7 s) and with seeds 1, 777
  and 20261220 (3,589 of the 10,000 bookable). The check can fail: with the taken rule's buffer broken in `slots.ts`
  (seed 12345) 44 of 10,000 differed; the file was restored and `git diff` was empty.
- **Zone parity** (`check-zone-parity.mjs`, read-only `psql` against the local stack, 400 days from today): 119 zones
  (the 107 offered, their aliases and the zones in use; 0 in use locally), 102 offset changes, "Every zone agrees"
  (Node 22 with tzdata 2026e against `booking_zone_offsets`), about 10 s.
- **Units** (`src/features/bookings`): 181 passed and 1 skipped (the property test without `LINKYO_LOCAL_DB`) in 13
  files: slots (the integer hours rule, the gap and the repeated hour, the taken rule both ways, cap, window, notice,
  overrides, partial holidays), zones and aliases, zone names (every zone in three languages, Arabic search folding),
  formatters (Gregorian, Latin digits, `h23`/`h12`, `narrow` in ar, offsets with U+2212), week start and weekends,
  holidays (Easter for nine years from 2000 to 2285, the rule years of each state, partial holidays flagged), the fixture block and the parity helpers.
- **Gates on the last code commit:** `pnpm lint` 7 of 7 with the token guard clean; `pnpm typecheck` 6 of 6;
  `pnpm test` exit 0: web 4362 passed and 6 skipped (353 files and 1 skipped), config 4, tokens 7, blocks 18 and ui 9
  files passed (from turbo's cache). Not run in this slice: a production build and Playwright, since no route or screen
  imports the engine yet (slice 3 brings both).

**Plan B3 slice 3 (routes), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (from `112d344`). Items 2 to 8 of
the plan's B3 are built, so B3 is complete. Nothing here touched the hosted project: O.7a (the read-only counts), O.7b
(both booking migrations) and O.7c (the booking secrets in Vercel) are pending, and the flag stays off in production.

- **Database** (local stack): `pnpm db:test` 16 files, 2001 tests, PASS (this slice adds no SQL); `pnpm db:lint`: no
  schema errors; `pnpm db:types` leaves `database.types.ts` unchanged.
- **Units:** the 22 test files this slice adds or changes, 305 passed and 5 skipped: `routes.test.ts` (38: every answer
  of §5's map, `taken`, `busy`, `closed` and `cap` 409 with the three nearest times, `notice` and `window` 409 with
  their words, `service` and `option` 410, `unavailable` 423, a page that is not public 404, `limit` 429 with
  `Retry-After`, `key_reuse` 422, 55P03 503 `busy_retry` with `Retry-After: 2`; the honeypot; a hurried or missing
  form start asks for the code; a foreign or missing origin 403; a body over 4 KB 413; status, manage and ics answer
  a GET with 405; the e-mail correction refused with only the success address), `tokens.test.ts` (a link made under
  the previous secret verifies after the rotation, one under neither secret and one for another booking id are
  refused), `limits.test.ts` (every new route), `creator-path.test.ts`, `address.test.ts`, `address-route.test.ts`
  and `proxy.test.ts` (both words mapped before the project check with the flag off and on, the query kept, `?lang=`
  into the key, `/b/` passed through, a renamed project's 308, the 404, the flow only at `termin` and only with an
  offer), `public-page.test.ts` (extras with the flag, the feeds without it, the PGRST202 fallback),
  `build-guard.test.ts`, `csp.test.ts`, `flags.test.ts` and `site-state.test.ts`.
- **Gates on the last code commit:** `pnpm lint` 7 of 7 with the token guard clean (14 Swift files, 6 packages);
  `pnpm typecheck` 6 of 6; `pnpm test` exit 0: web 4509 passed and 6 skipped (363 files and 1 skipped), config 95,
  ui 130, blocks 597 and tokens 100.
- **Builds:** the demo (no flag, no accounts) in 1 min 51 s; real accounts with the flag and without; the production
  shape; the forced shape. Route budgets pass on the demo build and on both real builds (`/b/[key]` first load 8
  chunks, 140.8 KB). `BOOKING_TOKEN_SECRET`'s value is in no file of the flag build's `static` (0 files) or `server`
  folder (0); the service key, the maintenance secret and the sender address are not in `static` either.
- **Over HTTP with the flag** (`e2e/bookings-*-real.spec.ts` on the flag build, desktop): 21 tests, 17 passed and 4
  skipped (the two flag-off tests, SA-8 without `E2E_SA8`), in 15 s; the HTTP and load specs with `--repeat-each 4
  --workers 4`: 52 passed and 8 skipped. A booking, a move and a cancel with the create answer's manage token; the two
  first sends queued and claimed, the reminder queued and unclaimed; the manage code (lower case, with a hyphen) opens
  and a wrong one is a 404; the e-mail correction takes the manage token only and revokes the old one; `booking_code`
  confirms with a code from the test's own fixture hash; 20 parallel POSTs on one time from 20 addresses give one 201
  and nineteen 409 `taken` with the nearest times; one idempotency key twice at once gives one booking; an unknown
  visitor zone is stored as null; status and ics answer POST and refuse GET (405); `/<name>/termin` opens the flow under
  its enforced policy without one violation; the creator page asks `public_page_extras()` and never
  `public_event_feeds()`.
- **Load:** slots for 7 days with 200 bookings in range: p95 38.1 ms (p50 29.7, max 51.7; 40 calls) on a run alone,
  34.6 to 64.3 ms over twelve runs (four at once among them), against 300. `/api/account/delete` with 500 future
  bookings: 574 ms alone, 449 to 783 ms over thirteen runs (under 1 s); afterwards 0 bookings and 500 queued
  cancellations.
- **Logs:** a server of its own on port 3101 wrote 6 lines across create, refusals, status, link, both manage paths,
  a move, ics, a CSP report, the e-mail correction, a cancel, a held time with a wrong and the right code and both
  pages; none of the 24 values looked for (e-mail addresses, names, the phone number, the note, the reason, tokens,
  the receipt, codes) appears.
- **SA-8** (the local database reset to `20261207100000_event_feeds.sql`: `public_page_extras` and `bookings` absent):
  with the flag, the tour dates unchanged (the synced show and the own date in order, credited), the feeds read
  instead, and `/<name>/termin` says bookings are not possible: passed; without the flag, a counting stand-in of
  `public_page_extras` answered over REST but no page render called it while `public_event_feeds` was called: passed.
  The database was reset to the full set afterwards.
- **Without the flag** (real accounts, `--grep @real --grep-invert @global`, desktop and mobile, local mocks): 252
  tests, 235 passed and 17 skipped in 9.3 min (B2: 234, 232 and 2; the 15 new skips are the tests that need the flag
  and SA-8); `@global` 2 passed. Every booking address answers 404 except a renamed project's 308, and the page asks
  `public_event_feeds()` only.
- **Production shape:** 66 passed (12 new booking rows; `/<name>/termin` ends on the 404 page after the language
  prefix every unknown address gets). Forced: the guard stops a production build with the flag and no accounts (exit
  1), then 65 of 66 rows fail with the flags forced, every booking row among them.
- **Security headers** (demo build): `security-headers-app.spec.ts` desktop and mobile, 30 tests, 16 passed and 14
  skipped (the stub section without `E2E_STUB`, one sweep on desktop only): the eight booking addresses carry the
  enforced policy exactly, the report-only policy beside it, and `/mira`, `/mira/termine`, `/mira/terminal` and
  `/de/p/ronja-feldkamp` carry no enforced policy.
- **The flow's root** (the flag build, a scratch spec not committed): with and without an offer, in de, en and ar, at
  390 and 1440 px: no axe violation (WCAG 2.2 AA), `lang` and `dir` right (Arabic mirrored), the way back a link of
  at least 44 px; 12 passed, and the screenshots show the teal link without a line and nothing else to press.
- **Demo suite** (the demo build, `--project desktop` and `--project mobile`, three shards each, 2 workers): desktop
  2002 tests, 1698 passed and 304 skipped; mobile 1799 tests, 1476 passed and 323 skipped; none failed (B2's two load
  probes passed this time). The 18 new booking tests skip in the demo; the pages that read the now async `siteState()`
  (the home page with its prices, the features, help, about, changelog and security pages, all under the layout that
  reads it too) are swept in three languages by `a11y.spec.ts` and `security-headers-app.spec.ts` among the passes.
- **Not run:** the stub suite (`E2E_STUB=1`, its own build; the loader's path without the flag is the one the real
  suite above ran), anything against the hosted project (phase O), and the code confirmation from a captured e-mail
  (B5).

**Review of B2 and B3 (fourteen findings), 2026-12-20**, branch `claude/blissful-maxwell-on7tl4` (`abc00e3` to
`a4fe9e0`), local stack only.

- **Database:** `pnpm db:reset` passes; `pnpm db:test` PASS, 16 files, 2,034 tests; `pnpm db:lint` finds no schema
  error. The new edges catch their mutations: `booking_slot_problems`' notice `<` made `<=` fails test 207, the window's
  `>` made `>=` fails test 208.
- **Lock order:** `bookings-db-real.spec.ts`'s deletion against a held settings row passes; with B2's
  `booking_settings_lock` put back it fails with 40P01 in the write.
- **Engine against SQL** (`slots-sql.test.ts`, `LINKYO_LOCAL_DB=1`, approval drawn at random): three seeds, 10,000
  random cases each (3,850, 3,786 and 3,708 bookable) plus 524, 520 and 564 edges (notice and window, and for manual
  options the request margin, one minute either side): 0 differ. The engine mutated (seed 1347250486): notice `<=`
  87 differ, window `>=` 110, no request rule 49; each run fails.
- **Unit:** `pnpm test` exit 0: web 4,521 passed and 6 skipped (363 files and 1 skipped), config 95, ui 130, blocks 597
  and tokens 100. The new tests fail on the code before the fixes: the move with a deleted option (502), 6 of 8 zone
  cases, the manual option's starts, the 40P01 answer. `pnpm lint` 7 of 7 with the token guard clean (14 Swift files,
  6 packages); `pnpm typecheck` 6 of 6.
- **Builds:** the demo, real accounts with the flag and without, the production shape and the forced shape.
  `BOOKING_TOKEN_SECRET` is in no file of the flag build's `static` (0), nor the service key; no key pattern in any
  `static`. Route budgets pass on the demo build (18 checks), both real builds (17 each) and the production shape
  (18); no ratchet moved; `/b/[key]` first load 8 chunks, 140.8 KB.
- **Over HTTP with the flag** (`e2e/bookings-` `@real`, desktop): 23 tests, 19 passed and 4 skipped (the two flag-off
  tests, SA-8 without `E2E_SA8`) in 19.2 s. The two new cases fail on the route and create code before `4a11565`: the
  move answers 502, and the zones are stored as `Europe/Kiev`, none and `Factory`.
- **Without the flag** (real accounts, `--grep @real --grep-invert @global`, desktop and mobile, local mocks): 254
  tests, 236 passed and 18 skipped in 9.4 min (the new deletion test runs, the new move test needs the flag);
  `@global` 2 passed.
- **Production shape:** 66 of 66 rows pass. Forced: the guard stops a flag build without accounts (exit 1), then 65 of
  66 rows fail as they should.
- **Demo build:** `laufbahn`, `laufbahn-islands-app`, `laufbahn-dossier-app`, `dashboard-polish` and `admin-phone-app`
  on desktop and mobile: 158 passed, 41 skipped, 0 failed; `creator-polish-app` and `icons-rtl-app` 32 passed. The new
  reflow test fails with the title's `wrap-anywhere` removed (at 320 px the title runs 148 px past its box in de, 157
  in ar); the new Laufbahn test fails without its fix. SA-8: 48 of 102 byte-equal, every difference named (ADR 0127,
  "SA-8 rerun"); Laufbahn's set 120 of 120 (ADR 0069).
- **Not run:** anything against the hosted project; the migration waits for O.7b (`docs/SUPABASE_SETUP.md`, step 11).

**Final check of L, B2, B3 and the carry-over** (21 Dec 2026, `5532a27..2265c48`, local stack, Chromium):

- **Gates:** `pnpm lint` 7 of 7 with the token guard clean (14 Swift files, 6 packages); `pnpm typecheck` 6 of 6;
  `pnpm test` without Turborepo's cache: web 4,521 passed and 6 skipped (363 files and 1 skipped), blocks 597, ui 130,
  tokens 100, config 95. Builds: the demo (no flag), real accounts without and with `NEXT_PUBLIC_BOOKINGS=1`, the
  production shape; route budgets pass on each (`/b/[key]` 8 chunks, 140.8 KB; `/de/p/jonas-brandt` 14 files,
  172.8 KB). `.next/static` of the demo and the flag build: no `sk-ant-`, `sk_live`, `sk_test_`, `whsec_`,
  `SUPABASE_SECRET`, `service_role` or `BOOKING_TOKEN_SECRET`, the secret's value in no file of `static` or `server`;
  `sb_secret_` only in supabase-js's prefix check.
- **Database:** `db:test` 16 files, 2,034 tests; `db:lint` no schema errors; `db:types` unchanged. Rollback of the
  three migrations on a copy (`create database … template postgres`): 58 relations, 80 functions, 2 jobs and 1 trigger
  to 0, 0, 0 and 0 (the 5 reserved names and `btree_gist` stay). Each header leaves the schema equal to a database
  reset to the version before it (`pg_dump -s -n public`: 16,302, 16,292 and 10,314 lines); applied again the copy
  equals the original (16,455 lines); rolled back and applied a second time the same; `bookings.test.sql` 486 of 486
  on the copy. `check-zone-parity.mjs`: 119 zones, 400 days, 102 offset changes, every zone agrees.
- **Playwright, demo:** desktop 1,700 passed, 306 skipped, 1 failed (`try-phone:135`); mobile 1,475 passed, 323
  skipped, 1 failed (`dashboard-layout-app:301`); both known flakes, passed on the rerun.
- **Real accounts, flag off:** `supabase.spec.ts` 13 of 14 (`:439` waited 15 s for its mail), then the test alone and
  the file 14 of 14; `@real` desktop 128 passed and 18 skipped, mobile 108 passed; `@global` 2; the booking specs 7
  passed and 16 skipped. Over HTTP every booking address answers 404, a renamed project's `termin` 308 to `termin-1`,
  and no render called `public_page_extras()`.
- **Real accounts, flag on:** the booking specs 19 passed and 4 skipped; `@real` desktop 140 passed and 6 skipped,
  mobile 108 passed; `@global` 2; `supabase.spec.ts` 14 of 14. On a database reset to `event_feeds`, SA-8 of the
  bookings passes with either build. A walk over HTTP: create 201 (confirmed; `Europe/Kiev` stored as `Europe/Kyiv`;
  the confirmation and `owner_new` queued and claimed, the reminder unclaimed), the same key again 200 and one booking,
  the taken time 409 with 3 nearest, status 200 `{status, mail}` and 405 for GET, a move 200 (the first rows
  superseded, `updated` and `owner_changed` queued and claimed), ics 200 `text/calendar` and 405 for GET, a cancel 200
  (`cancelled` and `owner_cancelled` queued and claimed), `/<name>/termin` 200 under the enforced policy, a foreign
  origin 403.
- **Production shape:** 66 passed; forced: the guard stops the flag build without accounts (exit 1), then 65 of 66
  rows fail.
- **SA-8** (the s3 set from `eada1ac`): 48 of 102 byte-equal; of the 54 that differ, 36 are the Arabic link buttons'
  gap (4b8ad37: each 4 px shorter than the run before it) and 18 are byte-equal to that run (ADR 0127). Laufbahn's set:
  120 of 120 under the clock of the day it was written (ADR 0069, update of 21 Dec 2026).

**Plan B4 items 4 and 5, 2026-12-21** (`585e202..9360fc8`, Chromium, local stack for the `@real` part):

- **Gates:** `pnpm lint` 7 of 7 with the token guard clean; `pnpm typecheck` 6 of 6; `pnpm test`: web 4,572 passed and
  6 skipped (368 files), blocks 628 (31 in `booking.test.ts`), ui 130, tokens 100, config 95. The markup golden is
  unchanged; `poster/booking.test.tsx` 21 tests over all 17 templates; `public-page.test.ts` 58 (7 new: a page without
  any booking part byte-equal, the derived action first with the rows, every way into the flow gone when bookings are
  off, the bar's action through the privacy filter, the hours kept while the offer is null). At most one entry per
  kind is tested in `booking.test.ts`.
- **Builds:** flag off and flag on (demo), the production shape, the forced shape, real accounts with the flag and
  manual publishing. Route budgets exit 0 on each. Against a baseline build of `585e202` (flag off): `/u/[username]`
  32,086 B gzip before and after (+0 B, raw +0, dynamic +0), `/[locale]/p/[slug]` 33,846 B (+0 B), project pages and
  media kits +0 B; `/[locale]/app` +536 B and `/app/editor` +615 B. Flag on against flag off: creator pages +0 B, `/app` −17 B. No `zod` and no `@linkyo/blocks` root import
  reaches the creator pages' client code (their page code is unchanged).
- **Playwright, flag on:** `booking-block.spec.ts` 74 passed (17 templates × de and ar × 390 and 1440, each in its own
  `colorScheme`, reduced motion; Gallery, Stage and Mosaic at 390 in de and ar), axe 0 on every case, run twice.
  Screenshots looked at: Nocturne de 390, Laufbahn ar 390, Atelier de 1440, Werkbogen de 1440.
- **Playwright, flag off:** `booking-block`, `poster`, `laufbahn`, `templates`, `publishing-app` and
  `portfolio-page-app` on desktop and mobile: 295 passed, 96 skipped, 0 failed. Production shape 65 passed; forced, 64
  of 65 rows fail as they should, the three new ones included.
- **Real accounts, flag on, manual publishing:** `booking-action-real.spec.ts` 6 passed (with and without manual
  publishing: the action appears and is never stored; it gives way to the creator's own link; it goes when bookings are
  switched off, with the own link and the rows, while the hours stay); `bookings-http-real` and `bookings-db-real` 16
  passed and 2 skipped.
- **Not run:** the booking specs in the mobile project (its `testMatch` leaves them out; the spec sets 390 px itself);
  widths 320, 360, 768 and 1024 and forced colours for the block (B4's full acceptance, with the visitor flow);
  Lighthouse (item 6); `db:test` and `db:lint` (no SQL changed); anything against the hosted project.

**Plan B4 items 1 and 1a, 2026-12-21** (`eeaa1dd..4268824`, Chromium, the local stack for real accounts):

- **Gates:** `pnpm lint` 7 of 7 with the token guard clean (14 Swift files, 6 packages); `pnpm typecheck` 6 of 6;
  `pnpm test`: web 4,597 passed and 6 skipped (373 files and 1 skipped), blocks 628, ui 131, tokens 100, config 95. The
  first full run failed two web tests, the text checks that read `next.config.ts` and `ci.yml` (`csp.test.ts`,
  `flags.test.ts`); `b81d7ff` keeps them in step. New: `month-days.test.ts` (the strip's weeks equal `weekOf` over 730
  days and seven week starts), `listComma` in `format.test.ts`, the Sheet's creator tone in `kit-v3.test.tsx`, the
  flow's budgets in `route-budgets.test.ts` and `actions.test.ts` (the action answers nothing with bookings off; it
  fails without the check).
- **Builds and budgets:** real accounts with bookings on (as CI's bookings job), real accounts without, the demo
  without flags, the production shape and the forced shape; route budgets exit 0 on each. `/b/[key]`: page code 16,491
  B of 35,000, the island 11,613 B of 12,000 (two files, 316 and 11,297 B; no island chunk carries `zod`, the blocks
  barrel or the tokens), first load 11 chunks and 152,744 B; `/u/[username]` 32,081 B, `/[locale]/p/[slug]` 33,844 B.
  The token secret's value is in no file of `.next/static` or `.next/server`; no `sk-ant-`, `sk_live`, `sk_test_`,
  `whsec_`, `SUPABASE_SECRET`, `service_role` or `BOOKING_TOKEN_SECRET` in `static` of the flag build or the demo (the
  demo's also without `api.anthropic.com`).
- **Headers (flag build):** `/b/<name>` and `/<name>/termin` send `Referrer-Policy: strict-origin` beside the enforced
  policy and the report-only one; `/en` and `/de/p/moritz-albrecht` keep `strict-origin-when-cross-origin`.
- **Real accounts, bookings on:** `booking-flow-app.spec.ts` 32 of 32 on desktop and 32 of 32 in the mobile project
  (Pixel 7); the booking specs (`bookings-*`, `booking-action-real`) 26 passed and 4 skipped (SA-8's two without
  `E2E_SA8`, the two "bookings off" cases); `@real` desktop 179 passed and 6 skipped, mobile 140 passed; `@global` 2;
  `supabase.spec.ts` 14 of 14 (with the local AI stand-in on; CI runs it with AI off).
- **Real accounts, bookings off:** the booking specs 7 passed and 55 skipped (every booking address 404 but a renamed
  project's 308, no `public_page_extras()` call, the database cases); `@real` desktop 128 passed and 57 skipped, mobile
  108 passed and 32 skipped (the flow's own tests skip).
- **Demo, no flags:** desktop 1,719 passed and 419 skipped (three shards), mobile 1,482 passed and 355 skipped, none
  failed.
- **Production shape:** 65 passed. Forced: the bookings guard stops both builds it must (exit 1), then 64 of 65 rows
  fail, every row but the build check.
- **SA-8** (`/root/linkyo-s4m-baseline`, demo build): 48 of 102 byte-equal, every German template capture; the 54 that
  differ are the 54 ADR 0127 names (every Arabic capture, and `/de/p/messi` and `/de/p/fc-kiezkicker` at both widths).
  All 102 are byte-equal to a run of `5532db9`, the head before this step (built in a worktree, its own 48 of 102
  against the stored set): the step changes no capture.
- **Screens looked at:** de at 390 (Chili's home visit of 90 minutes on step 2, step 3, the success view "Anfrage
  gesendet, noch nicht bestätigt"; 7 taps, no cookie), the month sheet in the creator tone at 390, steps 1 and 3 at
  1440, Arabic steps 1 and 2 at 390 (mirrored, Latin digits, narrow weekdays). The spec asserts 320 and 360 px,
  forced colours and both motions, and runs axe (WCAG 2.2 AA tags) on every step, but captures nothing.
- **Not run:** SA-2's full set of captures (320 to 1440 px, de, en and ar, light and dark) reviewed by a person;
  Lighthouse (item 6, with the example flows); the spec's demo half (item 3); `db:test` and `db:lint` (no SQL changed);
  the e-mails (B5); anything against the hosted project; iOS (no Swift changed).

**Plan B4 items 2, 3 and 6, 2026-12-21** (`dca633b..1a18983`, Chromium, the local stack for real accounts):

- **Gates (on `1a18983`):** `pnpm lint` 7 of 7 with the token guard clean (14 Swift files, 6 packages); `pnpm
  typecheck` 6 of 6; `pnpm test`: web 4,620 passed and 6 skipped (375 files and 1 skipped), blocks 628, ui 131, tokens
  100, config 95. New: `manage/model.test.ts`, `examples.test.ts` (each example page's own link, in its own language,
  becomes its flow's address; Chili's page is the same object), the three booking pages and the layout rule in
  `route-budgets.test.ts`, the CI lines in `flags.test.ts`.
- **Builds and budgets:** real accounts with bookings on (as CI's bookings job), real accounts without, the demo
  without flags, the production shape and the forced shape; route budgets exit 0 on each. With bookings on: `/b/[key]`
  page code 16.6 KB and island 11.7 KB (two files); `/[locale]/p/[slug]/termin` 29.3 KB and 11.7 KB (two files);
  `/[locale]/termin` 27.0 KB and 9.4 KB (one file); no island carries `zod`, the blocks barrel, `tailwind-merge` or
  the tokens; `/[locale]/p/[slug]` stays at 33.8 KB. Without bookings (real accounts) 26 budgets ok, none failed.
- **Real accounts, bookings on (production build):** the desktop run of `booking-flow-app`, `booking-action-real`,
  `bookings-http-real`, `booking-block`, `booking-manage-app` and `booking-examples-app`: 144 passed and 6 skipped;
  the mobile run (Pixel 7) of `booking-flow-app`, `booking-manage-app` and `booking-examples-app`: 52 passed and 4
  skipped (the skips are SA-7's cases, which need bookings off, and SA-8's without `E2E_SA8`). After the `hashchange`
  fix, `booking-manage-app` again on desktop and mobile: 16 of 16.
- **Real accounts, bookings off:** `bookings-http-real` (now also `/<locale>/termin` and
  `/<locale>/p/moritz-albrecht/termin` in de, en and ar), `booking-examples-app`, `booking-manage-app` and
  `booking-action-real` on desktop: 6 passed and 38 skipped (the 404s, SA-7's four example pages with their outside
  link and no booking part).
- **Demo, no flags:** `booking-examples-app`, `booking-manage-app` and `booking-block` on desktop and mobile: 8 passed
  (SA-7) and 114 skipped.
- **Production shape:** 79 passed. Forced: the bookings guard stops both builds it must, then 78 of 79 rows fail,
  every row but the build check.
- **Lighthouse** (`lhci autorun`, three runs each, a build with bookings on, `/de/p/moritz-albrecht/termin`):
  mobile performance 0.97–0.99, accessibility 1, best practices 1, LCP about 1.51 s, CLS 0.0025, TBT 92–165 ms;
  desktop performance 1, accessibility 1, best practices 1, LCP about 0.37 s, CLS 0.0009, TBT 0–21 ms. Every
  assertion holds but CLS 0, which fails on both (exit 1); before the banner's face changed, mobile CLS was 0.0197.
- **Acceptance, line by line** (the lines of items 2, 3 and 6, and those item 1 left to the example flows):
  - example flows (banner on every step, step 3 prefilled, "Beispiel-Buchung ansehen", the last screen says nothing
    was booked, no request to `/api/bookings`, no POST, no other host, no cookie, no storage): one test per example
    page in its own language, from the page's own link to the last screen in at most three steps, axe 0 on each;
    and the same without JavaScript (the form answered by the example's own action, nothing booked);
  - manage page by link and by code form (EG17), with and without JavaScript; a pasted link; the move excludes the
    booking's own start but offers the times its own block held; "Neuen Termin buchen" after a cancel; after the
    cut-off the creator's contact, no buttons, and the route refuses; no GET on any manage address changes the
    booking; "Link erneut senden" answers the same for known and unknown addresses (DG2f, DG12); 0 cookies and no
    storage;
  - widths 320, 360×640, 390, 768, 1024 and 1440 in de and ar for the example flow (no sideways scrolling, axe 0),
    and in de, en and ar for the manage page, in light and dark by system (DG3); 360×640 with the keyboard open (every
    step-3 field and the button come into view); focus never under the step-2 bar on a viewport with a safe-area
    inset (DG6); the week's chevrons and the bar's arrow mirror once in Arabic; Latin digits in ar;
  - budgets as above; Lighthouse as above (CLS not met); SA-7 with bookings off, in the demo and with real accounts.
- **Screens looked at:** the manage page's code form, booking and move screens in de and ar on a phone (Pixel 7) and
  at 1440, light and dark; the example flow's step 1 in de and ar on both; the example page `/de/p/moritz-albrecht`.
- **Not run:** SA-2's captures reviewed by a person; the D4.3 pill (not built, phase D4.3); the e-mails and their
  links into the manage page (B5); `db:test` and `db:lint` (no SQL changed); anything against the hosted project
  (owner, phase O); iOS (no Swift changed).

**Plan B6 items 1, 2 and 2a, 2026-12-21** (`3c6fe80..1f5881e`, Chromium, the local stack for real accounts):

- **Gates (on `1f5881e`):** `pnpm lint` 7 of 7 tasks, the token guard clean (14 Swift files, 6 packages);
  `pnpm typecheck` 6 of 6; `pnpm test` 6 of 6: web 4,659 passed and 6 skipped (379 files and 1 skipped), blocks 628 (19
  files), ui 131 (9), tokens 101 (7), config 95 (4). The run on `9757e1a` failed the app-mode guard (Buchungen's file
  saved without the bridge), fixed by `1f5881e`; one run between, with another session's browsers busy on the machine,
  timed out three renders of `block-marks.test.ts` at 5 s (3 s alone and in the final run). `pnpm db:test` 16 files and
  2,034 tests, PASS; `pnpm db:lint` no schema error (no SQL changed in B6). New units:
  `app/api/bookings/owner/route.test.ts`, `features/app/bookings/agenda.test.ts` and `messages.test.ts`,
  `lib/csv.test.ts`, the place's lines in `routes.test.ts`, `errors.test.ts`, `client-messages.test.ts` and
  `route-budgets.test.ts`, the hatch in `tokens.test.ts`.
- **Builds and budgets** (on `1f5881e`; `check-route-budgets.mjs`, exit 0 on each; the run's base is `296bba2` built
  the same way):
  the demo with bookings on: `/app` 338,759 B gzip against 338,308 B (+451 B of the +0.6 KB allowed); Buchungen's
  first load 387.1 KB (Übersicht), 386.8 (Leistungen), 388.5 (Zeiten) and 386.8 (Optionen) of 420; every ratchet
  holds (editor 519.3 of 526.2, design 491.0 of 497.2, settings 482.5 of 488.7, media kit 494.2 of 499.6, signup
  342.3 of 346.8). The demo without bookings: `/app` 338,777 B against 338,325 B (+452 B). The islands of `/b/[key]`
  and the example flow went from 11.7 to 11.8 KB of 12 (11,673 to 11,801 B: Turbopack cut the shared zoned-time
  core anew once Buchungen imports it too; no island file changed). Real accounts with bookings on: built for the
  `@real` run below.
- **Production shape:** 92 passed (79 before, plus the twelve Buchungen 404s and the owner route), on `9757e1a` and
  again on `1f5881e` (the plain shape rebuilt after the forced run). Forced (on `9757e1a`): the bookings guard stops
  both builds it must, then 91 of 92 rows fail, every row but the build check; the forced build's `static` holds
  none of its dummy secrets (token secret, service key, salt: 0 files).
- **Real accounts, bookings on (production build):** `bookings-dashboard-real-app` on desktop and mobile: 28 passed,
  on `9757e1a` and again on `1f5881e`.
- **Demo, bookings on (production build, on `9757e1a`):** `bookings-dashboard-app`, `console-theme-app` and
  `dashboard-polish` on desktop and mobile: 86 passed and 11 skipped (SA-7's test, the matrix on mobile, two console
  tests that need the desk preview); on `1f5881e`, rebuilt, `bookings-dashboard-app` again: 35 passed and 9 skipped
  (SA-7's two, the matrix's seven on mobile). The dashboard around it: `app`, `nav-panel-app`, `nav-fixes-app`,
  `dashboard-layout-app`, `dashboard-fixes-app`, `palette-app`, `app-mode-app`, `admin-money-app`, `editor`,
  `settings-fixes-app`, `compact-bar-app`, `not-found-app`, `touch-targets` and `focus-not-obscured-app`: desktop 172
  passed and 30 skipped, mobile 146 passed and 32 skipped; `a11y`'s dashboard rows (`/de/app` and `/ar/app` with the
  editor and Settings, at rest and with motion) on both: 8 passed.
- **Demo, bookings off (production build):** `bookings-dashboard-app` (SA-7), `console-theme-app` and
  `nav-panel-app` on desktop and mobile: 31 passed and 59 skipped; G.3's reflow at 320 (desktop): 8 passed (on
  `9757e1a`); on `1f5881e`, rebuilt, SA-7 on desktop and mobile: 2 passed.
- **Acceptance, line by line** (the lines of items 1, 2 and 2a; demo and `@real` unless named):
  - owner move as a pushed view (DG11): the times are live and leave out the booking's own start (demo: no 14:00
    for Sara on 13 May; real, 30-minute steps around a booking at 10:00: no 10:00, 11:30 or 12:00 offered, 09:00,
    10:30 and 13:00 are), the visitor's zone line (Golf-Zeit, UTC+4), "‹ Zurück" from "Datum wählen" and from the
    move, on a phone and at 1440; a real move: `reschedules` 0, `sequence` 1, the "updated" e-mail queued;
  - a move outside the hours saves after its warning with "Trotzdem verschieben"; `reschedules` stays 0 (real:
    `flagged`);
  - Absagen through `ConfirmDialog`, toast "<Name> wird per E-Mail informiert." without Undo (or the no-e-mail line);
    real: `cancel_reason` stays empty, the owner's message is in the cancellation e-mail's snapshot, the queued
    confirmation is superseded;
  - Annehmen and Ablehnen with the toast naming the person; EG7: a request that lapsed while its sheet was open
    answers "Diese Anfrage ist inzwischen abgelaufen." in the sheet and to screen readers;
  - "Nicht erschienen" only once the booking has started;
  - Buchung eintragen: the overlap and the buffers are hard (real: `buffer_after` 15 makes 10:30 and 11:05 taken),
    the hours warn with "Trotzdem eintragen", and over the day's owner e-mail cap (five on a new account) the
    booking stands and the toast says no e-mail went;
  - "Abwesenheit eintragen" blocks the time: the move's day reads "geschlossen" with no times, the week shows it;
  - Zeiten: a Bundesland in Germany (Bayern, with its partial holidays in the demo); outside Germany
    (America/New_York) no Bundesland, the note and its way to Abwesenheit;
  - CSV: 22 named columns, one line per booking, `buchungen-<day>.csv`, a name starting with `=` written as text;
  - search: real, `search: "haddad"` travels in `my_bookings`' body and in no address; "Gehe zu Datum" starts the
    list at that day, or ends it there for a past one;
  - a booking made in another tab appears on focus, marked "Neu", and is announced;
  - EG1: "Gebucht von" (a tap copies) and the status history; every e-mail reads "Wartet" (real: after Annehmen
    the confirmation row is queued);
  - EG18a (`booking_owner_forget`): one booking, or all of the person's past ones ("Angaben aus 2 Buchungen
    gelöscht"), never one still to come;
  - console palette (`console-theme-app`): no palette or `tint-*` class on Buchungen, its sheets, menus and toasts,
    light and dark; status chips with a glyph and a word; the week's eight legend kinds differ by fill, hatch or
    border, every cell has its word, every booking in it a glyph and a word;
  - SA-2: the four panes, the detail and the move view at 320×568, 390×844, 768×1024, 1024×768 (the tablet in
    landscape), 1440×900 and 1920×1080 in de, en and ar, light and dark (216 captures and two in forced colours);
    SA-3: axe 0 at each with reduced motion and with motion after the scroll-and-settle pass; 24 px targets (the
    week's bookings under 2.5.8's equivalent exception); no sideways scroll; SA-4: in forced colours the chips keep
    glyph and word, the chosen filter and the chosen day a frame, the week its words;
  - no horizontal scroll at 320 (G.3 in de and ar with the four panes); SA-7 in the demo and the production shape.
- **Screens looked at:** Übersicht in Arabic at 1440 (dark), the move view in German at 1440 (light), the detail in
  Arabic on a phone (dark, the zone lines enlarged: "(UTC+2)" and the visitor's line read right).
- **Not run:** SA-2's captures reviewed by a person; Lighthouse (B6 names no entry); the e-mails themselves (B5);
  SA-8's picture baselines (no creator page changed; the `hatch` utility only adds a class Buchungen uses); anything
  against the hosted project (owner, phase O); iOS (no Swift changed), so the CSV and the `.ics` through the iPhone
  app's bridge are checked by the app-mode guard's reading of the code, not in the app.

**Plan B6 items 3 to 9, 2026-12-21** (`db6dea7..60c6682`, Chromium, the local stack for real accounts):

- **Gates (on the final code, the motion test and golden refresh included):** `pnpm lint` 7 of 7 tasks, the token guard
  clean (14 Swift files, 6 packages); `pnpm typecheck` 6 of 6; `pnpm test` 6 of 6: web 4,694 passed and 6 skipped (386
  files and 1 skipped), blocks 629, ui 131, tokens 101, config 95. The first `pnpm test` failed
  `markup-golden.test.ts` on the seventeen English portfolio samples, whose contact label item 9 reworded ("Book an
  appointment"); refreshed in `60c6682`, no other page changed. `pnpm db:test` 16 files and 2,038 tests, PASS after
  `db:reset` (the run before failed 5 tests of `reports.test.sql`: a report row the real `publishing-app` run had just
  left); `pnpm db:lint` no schema error.
- **Builds and budgets** (`check-route-budgets.mjs`, exit 0 on each; the base is `296bba2` built the same way):
  the demo with bookings on: `/app` 338,845 B gzip against 338,308 B (+537 B of the +600 B allowed); the four Buchungen routes 387.4 to
  389.1 KB of 420; the ratchets hold (editor 519.3 of
  526.2, design 490.9 of 497.2, settings 482.0 of 488.7, media kit 493.7 of 499.6, signup 342.6 of 346.8); the islands
  of `/b/[key]` and the example flow 11.8 of 12 KB. The demo without bookings: `/app` 338,862 B against 338,325 B
  (+537 B). Real accounts with bookings on: built for the `@real` runs below.
- **Production shape:** 92 passed; forced: the bookings guard stops both builds it must, then 91 of 92 rows fail,
  every row but the build check.
- **Demo, bookings on (production build):** `bookings-setup-app`, `palette-app` and `console-theme-app` on desktop and
  mobile: 72 passed and 6 skipped. Before the helpers moved to
  `e2e/bookings-setup.ts` (same build otherwise): `palette-app`, `portfolio-welcome-app`, `bookings-dashboard-app`,
  `console-theme-app`, `dashboard-fixes-app`, `ai-global-app`, `dashboard-layout-app`, `home-speed-app` and `app`:
  desktop 118 passed, 10 skipped and 1 failed (`app`'s shop welcome test: the hours label also matched the shop's
  switch, fixed by `accfaf7`, then passed), mobile 120 passed and 23 skipped.
- **Real accounts, bookings on (production build):** `bookings-setup-real-app` 4 passed on desktop and 4 on mobile;
  `bookings-dashboard-real-app` and `bookings-setup-app` (skipped there) on desktop and mobile: 28 passed;
  `publishing-app`, `ai-global-app`, `ai-build-app`, `booking-flow-app` and `booking-action-real` on desktop: 59 passed
  and 16 skipped.
- **Demo, bookings off (production build):** `bookings-setup-app` (SA-7), `palette-app`, `dashboard-polish` (G.3's
  reflow at 320), `bookings-dashboard-app` (SA-7), `app`, `home`, `dashboard-fixes-app` and `portfolio-welcome-app` on
  desktop: 137 passed and 40 skipped; `bookings-setup-app`, `palette-app`, `dashboard-polish`, `app`,
  `dashboard-fixes-app`, `portfolio-welcome-app` and `a11y` on mobile: 492 passed and 20 skipped.
- **Acceptance, line by line** (the lines of items 3 to 9):
  - three set-ups from the welcome flow, every tap but typing counted from the booking answer: demo, to "Meine Seite"
    with the block's "Termin wählen" rows: a coach with video 12, a lawyer with video and the link sent by hand 13,
    Chili with studio and home visit from the page's price rows 13 (**maximum 13**); real, through publishing the page
    (two taps), opening it and its first row up to the first bookable times: 14, 15 and 15 (**maximum 15 of 15**), on
    desktop and on mobile;
  - the place sub-step asks each kind for its own (the studio address from the legal notice and marked public, the
    video link or "Link schicke ich selbst", the visit area with "Hausbesuche erst bestätigen" on, nothing for the
    phone) and checks it; a creator outside Germany gets no Bundesland;
  - a page not public yet: demo, paused, finishes with "paused" and its action and Home's task stays; real, an address
    not confirmed, finishes with "not_public" and "Jetzt veröffentlichen";
  - health "Ja" ends on its own screen with the outside-link field; Home's task becomes "Buchungslink eintragen" and
    opens it again; the link saved gives the page its booking link;
  - the gate reasons with their actions, the legal fields inline only where missing, "Später" switches nothing on;
  - Home at 390×844 with "Nächste Buchungen": the interim order, NextStep's button at y = 392 (de; 391 in en and ar),
    asserted below 400 on both projects;
  - DW5 in de and ar: "Termine" in the Add sheet finds the tour dates and the booking block with distinct labels;
    "buchung" in the palette opens Buchungen, "agentur" does not; "حجز" finds the booking block, "عروض" the tour dates;
  - the editor: the booking block once in the Add sheet, its sheet picks services and the hours; the preview draws the
    block and the derived "Termin buchen" (on phones through "Meine Seite ansehen"); the one-time notice shows once
    (off and on again in Optionen: no second);
  - DW14: `no-motion.test.ts`, 5 passed: the setup sheet, its fields, Home's card, NextStep and the preview renderer
    only change colour on hover;
  - SA-7: with bookings off no welcome question, Add-sheet block, palette word, Home task or app shortcut (the
    manifest read over HTTP);
  - the existing welcome e2e (`app`, `portfolio-welcome-app`, `publishing-app`, `ai-build-app`) green with bookings on
    and off;
  - axe (WCAG 2.2 AA) at 0 on the welcome question, the sheet's steps and finishes, Home and the editor's sheet in
    each test that reaches them.
- **Screens looked at:** Home at 390×844 in de, en and ar with the card; the setup sheet's first step in Arabic at
  390 (mirrored, Latin digits); the welcome flow's look step in Arabic at 1440.
- **Not run:** SA-8's picture baselines for the English portfolio pages (their markup golden is refreshed); SA-2's
  full matrix for the new screens (B6 names it for Buchungen's panes, run with items 1 and 2); Lighthouse (no entry
  in B6); anything against the hosted project (owner, phase O); iOS (no Swift changed).

**Review of B4 and B6 (twenty-four findings), 2026-12-21**, branch `claude/blissful-maxwell-on7tl4` (`9e5c932` to
`81691ff`; merge note above). Every finding held; each fix has a test that fails without it. Runs on 21 and 22
December 2026 (Berlin), local stack only.

- **Database** (no migration in this round): `db:reset` exit 0; `db:test` 16 files and 2,038 tests, PASS; `db:lint` no
  schema error; `db:types` no drift.
- **Lint, types, units:** `pnpm lint` 7 of 7 tasks (6 from the cache), no problem, the token guard clean (14 Swift
  files, 6 packages); `pnpm typecheck` 6 of 6; `pnpm test` 6 of 6: web 4,729 passed and 6 skipped (391 files and 1
  skipped), blocks 629, ui 131, tokens 101, config 95. The round's first `pnpm test` had failed 2 tests of
  `flags.test.ts`, which the two CI commits broke (`48963b9`).
- **Builds and budgets** (`check-route-budgets.mjs`, exit 0 on each):
  - the demo without bookings (CI's quality job, `I3UI_OkNSML4s791Gw22s`): `/app` 338,866 B, 34 B under its ratchet;
    the editor 519,351 of 526,200, signup 342,603 of 346,800; the creator page code 32,081 B and 33,844 B; 39 checks,
    none failed;
  - the demo with bookings (`om-s1zgnPB4J8Qf4cFowY`): `/app` 338,849 B; the four Buchungen routes 387,526 to 389,297 B
    of 420,000; the example flow's page code 21,143 B, its islands 9,479 B (step 2) and 10,858 B (step 3) of 12,000;
    the manage page 27,097 B;
  - real accounts without bookings (before `4339c37`, which changes no browser code): `/app` 338,867 B,
    `/u/[username]` 32,081 B, `/[locale]/p/[slug]` 33,845 B;
  - real accounts with bookings (`fGbsAvHUjYjmBStrT1wNg`, the final code): `/app` 338,849 B; `/b/[key]` page code 8,353
    B, islands 9,479 B and 10,858 B; the manage page 27,098 B and its island 9,429 B; no island chunk with zod, the
    blocks barrel, the tokens or a date library (0 of 0); the ratchets hold (editor 519,314 of 526,200, design 490,899
    of 497,200, settings 482,003 of 488,700, media kit 493,730 of 499,600, signup 342,575 of 346,800, the creator page
    code 32,081 of 32,100 and 33,845 of 33,900); `BOOKING_TOKEN_SECRET` is in no file of `.next/static`.
- **Production shape:** 92 passed (`sHv0on8OPFQ0DcbQex9fw`); its budgets (`NEXT_DIST_DIR=.next-production`): `/app`
  338,885 B, 15 B under the ratchet, 38 checks, none failed. Forced: the bookings guard stops both builds it must (the
  flag alone; the flag without the token secret), then 91 of 92 rows fail, every row but the build check; the plain
  shape was built again after it (`xIy8ys2vmfIKO_9X6DCNu`).
- **Real accounts, bookings on (CI's `real-e2e-bookings`):**
  - desktop, `bookings-*` and `booking-action-real` `@real`: 44 passed and 4 skipped (slots for 7 days with 200
    bookings: p95 43.1 ms; `/api/account/delete` with 500 future bookings: 628 ms; DG7's taps: coach 14, lawyer 15,
    Chili 15, maximum 15 of 15). Before the fixes (`PfLdZKS_nho7BqL8Hr2Qu`) the same run had failed EG18a once, the
    tick race;
  - desktop, `booking-flow-app` and `booking-manage-app` `@real`: 42 passed (the New York visitor and the Arabic visitor
    of "1:1 Session" among them);
  - mobile, `booking-flow-app`, `booking-manage-app`, `bookings-setup-real-app` and `bookings-dashboard-real-app`
    `@real`: 60 passed. The first run failed one: Chili's first time ended at 641.7 px of a 360 × 640 screen (finding
    11's 44 px rows); after `4339c37` it ends at 633.7 px on both projects;
  - `booking-block` and `booking-examples-app` on desktop and mobile: 120 passed and 8 skipped;
  - after their fixes: EG18a, 3 runs on each project, 6 passed; the three flow tests that tap the creator page's
    booking action, 2 runs on each project, 12 passed; the 360 × 640 test and the rings test, 5 runs on each project,
    20 passed.
- **Demo, bookings on (CI's `e2e-bookings`):** `console-theme-app`, `palette-app` and `design-system-v2-app` on desktop
  and mobile: 78 passed, 4 skipped and 2 failed (the console theme's Buchungen test on 22 December, `81691ff`; then
  `console-theme-app` 18 passed and 2 skipped); `bookings-setup-app` on desktop and mobile: 28 passed, 2 skipped;
  `dashboard-polish`'s Buchungen and G.3 tests on desktop: 4 passed. On the same dashboard code (21 December,
  `y_JuEN5I5XcDTNoIy2KdV`): the job's six specs on mobile 145 passed, 13 skipped (one failure, the coach's selector,
  fixed in `5cdfc99`), `bookings-setup-app` and `bookings-dashboard-app` on desktop 37 passed, 2 skipped. On 22
  December `bookings-dashboard-app` on desktop, stopped for time after 22 tests (the SA-2 matrix among them), had no
  failure; `kit-v3-pickers-app` (fixed dates, code unchanged) was not rerun.
- **Demo, bookings off** (before `4339c37`, which changes nothing with the flag off): `booking-examples-app`,
  `booking-block`, `bookings-setup-app`, `bookings-dashboard-app`, `dashboard-polish`, `palette-app`,
  `console-theme-app`, `app` and `home` on desktop: 128 passed and 139 skipped; on mobile (`booking-examples-app`,
  `bookings-setup-app`, `bookings-dashboard-app`, `palette-app`, `console-theme-app`, `app`): 64 passed and 65 skipped.
- **Lighthouse** (the demo with bookings, before `4339c37`): phone, `/de/p/moritz-albrecht/termin` CLS 0 in 3 of 3
  runs, performance 0.88 to 0.95, LCP 1,520 to 1,526 ms, accessibility 1.0; desktop performance 1.00, CLS 0, LCP 374 to
  381 ms. `/ar/p/elena-novak` (asserted on scores only) had CLS 0.126 in 2 of 3 phone runs: the carry-over's Arabic
  font shift.
- **Not run:** anything against the hosted project (owner, phase O); iOS (no Swift changed); SA-8's picture baselines
  (no creator page changed).

**Plan B5 (e-mails, outbox, reminders and the scheduler), 2026-12-21**, lane `claude/blissful-maxwell-b5-emails` from
`591c46e` (Chromium, the local stack; no request to `api.scaleway.com`, `EMAIL_TRANSPORT=capture` and a fake TEM):

- **Database:** `pnpm db:test` 2141 tests in 17 files, all passed (`bookings_scheduler.test.sql`: `worker_origin_ok`
  and `worker_call` with and without `worker_env = local`, owner-only execute, no client-executable caller of
  `net.*`, the cron jobs; claims and leases, a stale `done`, backoff 1/5/15/60/60 and 6 tries, permanent, expiry;
  MAIL-1's settling, MAIL-1b's attempt marker on every claim path, an open attempt that expires or is reset without a
  claim, the cap of unanswered tries, `released`; delivery polling; the heartbeat and `booking_job_fresh`; grants and
  `search_path`). `pnpm db:lint` clean. The rollback round trip: the header's statements in one transaction remove the
  functions, jobs and columns, the migration then applies again, and `db:test` passes after it. Types regenerated.
- **Units:** lint (with the token guard) and typecheck clean; `apps/web` 4830 passed, 6 skipped, 1 failed:
  `app-mode-guard.test.ts` on `features/app/bookings/ui.ts:99`, B6's file, unchanged in this lane and failing at
  `591c46e` too. Among them: the outbox with a fake TEM and clock (27: inline against the job, stale claims, 4xx at
  once, 5xx and 429 backoff, expiry, a 2xx without a body, MAIL-1 found / not found twice / failing list / two matches
  / no list, MAIL-1b found and not found, an e-mail another row owns, two reminders, reminders off, a late reminder,
  the 45 s and 46 s limits, delivery polling, the heartbeat); TEM's and the capture folder's lists; the job route (404
  without or with a wrong secret and while bookings are off, 202 for GET and POST); `siteState().bookingReminders`
  (SA-7); the templates (every kind in de, en and ar; an ar `owner_new`; MAIL-2 on every template, old and new; links
  stripped from creator texts, the place, the visit address and the notice; the From name's fallback; the invite's
  METHOD, SEQUENCE, UID, ORGANIZER and one ATTENDEE; no manage link in the creator's copy; allowed links only; no
  `.ics` link; no underline; Arabic bidi isolation and plurals).
- **Real accounts, bookings on (production build), desktop:** `bookings-*`, `booking-flow-app`, `booking-manage-app`
  and `booking-action-real`: 79 passed, 4 skipped (SA-7's cases that need bookings off, SA-8 without `E2E_SA8`).
  `bookings-mail-real` (13): the confirmation in de, en and ar with a parsed invite (`METHOD:REQUEST`, `SEQUENCE:0`,
  the bare UUID, ORGANIZER the booking sender with CN "<Name> über Linkyo", one ATTENDEE), the creator's copy with the
  dashboard link and no manage link, the status POST's `mail` turning `accepted` only after the transport took it
  (EW19); a move with the same UID and `SEQUENCE:1`, a cancel with `METHOD:CANCEL` and `SEQUENCE:2`; the create route's
  inline send and job runs at the same moment giving one e-mail (EW2); the code e-mail completing the code screen and
  the confirmation following; "Link erneut senden" and "Korrigieren" (the old link dead); the owner's cancel through
  `POST /api/bookings/owner` in the capture mailbox within 10 s with "[Link entfernt]" and the From name's fallback
  (EG9); an Arabic owner's `owner_new` on a German page; the notification address's code arriving and confirming
  it; account deletion mailing every future visitor a CANCEL with `SEQUENCE` one above (EG19); the job route's 404 and
  202 within 1 s with a fresh heartbeat (EW18); schema `net` refused by the Data API (PGRST106). Mobile (Pixel 7),
  `booking-flow-app` and `booking-manage-app` with `@real`: 40 passed (the HTTP specs run on desktop only, as the
  mobile project's `testMatch` has it).
- **pg_cron → the route:** `host.docker.internal` resolves from the database container here, so
  `local-booking-vault.mjs` wrote the Vault; the 14:10:00 UTC run of `linkyo-booking-notify` succeeded, pg_net
  recorded 202 without a timeout, and the heartbeat was written 0.1 s later. The fallback timer was not needed.
- **Builds and budgets:** production builds with the flag off (demo) and on (real accounts): both built; route budgets
  27 ok on the flag-off build and 26 ok on the flag-on build, none failed. Production shape: 80 passed (one new row:
  the job route is absent without the flag). Forced: the bookings guard stops both builds it must, then 79 of 80 rows
  fail, every row but the build check.
- **E-mails looked at:** all 13 kinds in de, en and ar, light and dark, at 390 and 1280 px (156 pictures, local
  only); an Arabic phone number read "1234567 170 49+" before the isolation fix and reads correctly after it.
- **Review:** an independent four-dimension review with a separate verify pass (SQL, sender, mails, wiring) found 27
  issues (21 confirmed, 4 plausible, 2 refuted); every confirmed important one is fixed and a second verifier checked the fixes (11 fixed, 5 partly, the
  rest named under "Open risks" in the merge notes and the lane's report).
- **Not run:** the client matrix and the real-send check (O.3; a launch precondition); anything against the hosted
  project; the dashboard's B6 assertions (after the merge); item 5 (owner decision 24); Lighthouse (no page changed);
  iOS.

**B5 wired into the dashboard, 2026-12-22** (`b5-int`, `0cbaf45..9717a14` on the release merge `dd08724`, Chromium, the
local stack for real accounts; ADR merge note "B5 wired into B6's dashboard"):

- **Units:** `apps/web` 405 files, 5015 passed and 6 skipped; new `mail-state.test.ts` (every state read, its word in
  de, en and ar, no word naming the provider or the outbox, the unclear lines, `canResend`), `reminders.test.tsx`
  (the SQL rule mirrored, slots, the group drawn in de, en and ar with Latin digits, the demo refusing a bad list),
  `cancel.test.ts` (7: one request, a second call joining it, a lost answer settled by reading, `state` settled only
  for the owner's cancellation) and the owner route's "cancels once" (a key is 400; the second cancel is 409 `state`
  with no second e-mail). `pnpm typecheck` clean; `pnpm lint` 7 of 7 with the token guard clean (run once the build
  folders below were removed: `eslint .` reads any `.next-*` folder but `.next` and `.next-production`).
- **Builds:** flag on, demo (`NEXT_DIST_DIR=.next-bookings-b5`, 3 min 23 s) and real accounts against the local stack
  (`.next-bookings-b5-real`, the four panes now dynamic); no `BOOKING_TOKEN_SECRET` in the real build's static files.
  Route budgets pass on both: the panes 388.6–390.4 KB of 420; `/[locale]/app` 339,139 B (demo) and 339,143 B (real)
  of the 339,198 B ratchet, not raised.
- **Demo spec** (`bookings-dashboard-app`, desktop and mobile, 2 workers): 45 passed, 9 skipped (the matrix's mobile
  cells and SA-7, which needs the flag off). The first run found two spec errors (an `expired` row with its expiry
  still ahead, which the database never writes, offered "Erneut senden"; a toast counted from the test before), fixed
  in `c82df7d`.
- **Real spec** (`bookings-dashboard-real-app --grep @real`, desktop and mobile): 34 passed, 2 skipped ("reminders on"
  without the switch); with `LINKYO_BOOKING_REMINDERS=on`, `--grep "reminders on"`: 2 passed. The first run failed the
  B6 assertions that expected rows to stay `queued` (B5 sends inline now): adapted in `5dcb191` and `9717a14`.
  MAIL-1 over the database's own rows (Unterwegs, "Nicht gesendet (zu spät)", Fehlgeschlagen, Unklar with its line;
  "Erneut senden" leaves the unclear row `unknown`); the cancel held in the browser, sent twice and its answer lost:
  one cancellation, the repeat 409, one e-mail, the toast "Abgesagt" with "… wird per E-Mail informiert.".
- **Looked at** (de and ar, Pixel 7 and 1440 px; local only): the detail with every e-mail state, the cancel dialog,
  the pending Absagen, Optionen without reminders (demo) and with two (real, switch on); axe 0 on the detail, the
  dialog and the reminder group.
- **Not run:** anything against the hosted project; Lighthouse (no visitor page changed); iOS.

**Plan B7 (calendars without credentials), 2026-12-22**, branch `claude/busy-darwin-5ybtm0` (Chromium, the local stack
and the stand-in for calendars; no request to a real calendar). These are the builders' runs, made before the phase's
reviews and the full gates:

- **Database:** `db:reset`, then `db:test` 18 files and 2,428 tests, PASS; `db:lint` clean; `database.types.ts` written
  again. `bookings_calendars.test.sql` holds 259 of them: grants, adding and its refusals, the owner's list without an
  address, removal and account deletion (the Vault entry emptied, the busy times gone), claims, the three outcomes of a
  read, the 6-hour alert once a Berlin day, slots with buffers and travel, the feed's exact keys, the settings and the
  cron job. `ai.test.sql` lists the new job.
- **Parity** (`slots-sql.test.ts`, `LINKYO_LOCAL_DB=1`, 10,000 random cases a run, half of the accounts with a
  calendar): no case differs with the seeds 2097458952 (2,925 bookable, 1,327 busy), 209251961 (3,416 and 1,622) and 3
  (3,259 and 1,062). Three rules broken on purpose in `slots.ts` are caught: a touching edge counted as busy (37 cases
  differ), the buffer before left out (43), `busyClosed` ignored (49).
- **Units:** `safe-fetch.test.ts` and `calendar-fetch.test.ts` 127 passed; the bookings units 772 passed and 1 skipped
  (58 files); the feed and the e-mails 473 passed and 5 skipped (14 files, six new e-mail snapshots); the server with
  its routes 1,005 passed and 1 skipped (83 files); the dashboard's 176 passed (18 files). The slowest 8 MiB file made
  to be slow is stopped at 3.0 s (`parse_timeout`); the others take 0.3 to 1.0 s.
- **Real accounts, bookings on (production build), desktop:** CI's list of booking specs 115 passed and 5 skipped.
  `bookings-calendars-real` four times over: 24 passed. `bookings-calendars-real-app` on desktop and phone and
  `bookings-logs-real`, three times over: 33 passed. With bookings off: 3 passed and 24 skipped (the job's route, and
  the feed asked with a token that exists: 404).
- **Slots with three calendars** (4,500 busy times in all, 504 of them within the 7 days read; 40 reads): p95 54.8 and
  57.4 ms in two runs, the slowest read 104.3 ms, against 54.1 and 89.1 ms without calendars. §24 allows 300 ms. While
  the stand-in held its answer for 3 s, a slot read answered in 25 ms.
- **Demo, bookings on (production build), desktop and mobile:** `bookings-calendars-app`, `bookings-dashboard-app` and
  `bookings-setup-app` 117 passed and 19 skipped (the picture matrix and forced colours run on desktop only; SA-7's four
  need a build without the flag); `dashboard-polish`'s Buchungen and G.3 tests 4 passed. The Kalender group is captured
  empty, with a new address, with three calendars and with the sheet open, at seven widths in de, en and ar, light and
  dark (`test-results/matrix/b7`), axe at 0 with motion and without; forced colours in de and ar.
- **Budget:** Optionen's first load is 394,303 B of 420,000 (demo build, bookings on).
- **Not run:** anything against the hosted project; a real calendar provider or calendar app; the client matrix (O.3);
  Lighthouse and SA-8 (no creator or visitor page changed); iOS.

**Release of plan B7 (calendars), 2026-12-22**, published as `4baf6840` with `NEXT_PUBLIC_BOOKINGS` unset. These are the
runs after the reviews. The browser and database suites ran on `fcd545df`, all units on `ca70a887`; the two merges in
between and after bring only the live site's Chili Massage page. On `4baf6840` lint, types, the builds, their budgets,
the production shape and the Chili page's own units and specs ran again:

- **Code:** lint, types and token drift clean. Units: blocks 635, config 95, tokens 102, ui 133, web 5,502 passed. Two
  web tests fail, and fail on the live site's own commit too (`desktop-qr-imports.test.ts` and `markup-golden.test.ts`,
  both about the Chili page). Seven of the passed ones ran past a time limit on the busy machine and passed alone.
- **Database:** `db:test` 18 files and 2,499 tests, PASS; `db:lint` clean.
- **Browser, bookings off** (demo build, desktop and mobile, 12 parts): 3,341 passed, none failed, 1,104 skipped.
- **Real accounts:** sign-up 14 passed; the `@real` suite 235 passed; the `@global` tests 2 passed. The account deletion
  with 500 bookings took 1,146 ms of 1,000 ms in the suite and 782 ms alone.
- **Real accounts, bookings on:** CI's booking list 115 passed on desktop and 50 on a phone, 5 skipped; reminders on 1
  passed. `BOOKING_TOKEN_SECRET` is in no browser file.
- **Demo, bookings on** (`ca70a887`): 497 passed and 119 skipped. 28 failed, all in `chili-booking-preview-app.spec.ts`
  for one link on that page (openstreetmap.org), as on the live site's own commit.
- **Production shape:** 95 passed; with the flags forced on, 94 of 95 rows fail as they must.
- **Budgets:** all kept but the page code of `/[locale]/p/[slug]`, 35.0 KB of 33.9 KB, which the Chili page adds.
- **Live site:** 12 pages (home and Chili, three languages, desktop and phone) answer 200 with no third party, no cookie
  and axe at 0; the booking pages, both job routes, the feed and the help article `kalender` answer 404.
- **Not run:** as in the entry above.

**Plan B8 (team, the site's lines, the launch check and the documents), 2026-12-23**, branch `work/b8`. The build's own
runs, before the review. A run names its commit where the branch moved on after it; the gates run again on the finished
branch.

- **Database:** `db:test` 22 files and 3,067 tests, PASS; `db:lint` clean; `database.types.ts` as the command writes it
  (all three on `9c16d8a7`). On `4e8f524f`: the migration's five guard sentences seen; rolled back as its header says and
  applied again, the schema is the same. With 40 rounds of team, creator and visitor cancelling one booking at once,
  exactly one wins. Deleting an account with 500 future bookings: 560 ms before, 148 and 164 ms after (medians), one
  busier run 268 ms; the snapshots of 200 varied bookings are the same as before.
- **Units** of the folders the phase touches: 2,932 passed and 1 skipped; the kit's 133 passed.
- **Team, demo, bookings on** (desktop and phone): `admin-bookings-app` 55 passed; with it `reports-app`,
  `admin-system-app`, `client-errors-app`, `bookings-dashboard-app`, `dashboard-polish` and `launch-check`, 196 passed in
  all, 66 skipped, none failed. The matrix `b8`: both pages, both questions, the customer's tab and the suspension at
  seven widths in de, en and ar, light and dark, with motion and without, forced colours and a phone's keyboard; nothing
  cut or sideways, axe at 0 (not asked under forced colours). A selection was looked at by eye.
- **Team, demo, bookings off:** B16 on desktop and phone; with it the console's older specs, 125 passed, none failed.
- **Team, real accounts:** `bookings-admin-real-app` 16 passed on desktop and 16 on a phone;
  `admin-bookings-global-real` 3 passed. CI's booking list with `reports-app`, `team-mfa-app` and `admin-money-app`: 162
  passed, 6 skipped, 1 failed. That one, the console's CSV export, was a race in the spec (another spec's first counted
  page view); its cause was reproduced, the spec mended, and its file passed (7).
- **A database without the migration, bookings on** (`admin-hosted-app`, the stand-in): no nav item, no tab, no switch,
  one quiet panel, no question to the database; with `admin-orders-phone-app` 12 passed, and 10 without the flag.
- **The specs can fail:** nine faults put into the database's functions one at a time, and eight into the console
  together, were each caught by the case that guards it (an unmasked name, no fresh code, an address in the log or in the
  browser's storage, a second call after a lost answer, a contact that stays, the wrong default of a switch).
- **Site lines:** `bookings-site-real-app` with bookings on 14 passed and 2 skipped (`d1216bd2`), off 10 passed and 6
  skipped. Builds without the flag before the phase (`e58f452b`) and on `d1216bd2`: the same HTML on all 44 addresses (42
  pages, the sitemap, robots.txt).
- **Launch check:** 40 causes, one at a time, on the local database as `supabase_read_only_user`: each named on its line,
  "ready" before and after (`2c9cedc0`). `launch-bookings-real` 3 passed with the flag and 3 without; `launch-check` on a
  demo build passed with the flag and without. A dump of 112 tables was the same before and after two runs.
- **Budgets** (gzip, demo builds): `/[locale]/app` 338.5 KB with the flag on and off (before 338.7, limit 339.2);
  `/[locale]/admin` 403.2 KB (before 403.4); `/admin/bookings` 414.4 KB and one booking 394.5 KB. `/[locale]/p/[slug]` is
  over its budget as before the phase (35.0 KB of 33.9 KB).
- **Production shape:** 106 rows passed (`33b6aef6`); with the flags forced on, 105 of 106 fail as they must
  (`7d4e0b9e`).
- **Not run:** the launch check against the hosted project or the live site (the owner's key, O.7f; only a stand-in for
  Supabase's read-only address); the client matrix and TEM's real send (O.3); a screen reader; text at 200 % below
  360 px; iOS.

**Release of plan B8 (team, the site's lines, the launch check), 2026-12-23**, published with `NEXT_PUBLIC_BOOKINGS`
unset. These are the runs after the reviews (one blocker, 16 smaller findings, all fixed) on `05e28ce8`; after it come
only a repaired guard test for the Chili Massage page's foot and these lines:

- **Code:** lint, types and token drift clean. Units: blocks 635, config 95, tokens 102, ui 134, web 6,568 passed and 6
  skipped. Seven of them ran past a time limit on the busy machine and passed alone.
- **Database:** `db:test` 22 files and 3,072 tests, PASS; `db:lint` clean; `db:types` without a difference.
- **Browser, bookings off** (demo build, desktop and mobile, 12 parts): 3,388 passed and 1,347 skipped; one failed under
  load and passed alone (`try-phone.spec.ts`, W6).
- **Real accounts:** sign-up 14 passed; the `@real` suite 272 passed and 227 skipped; the `@global` tests 20 passed.
- **Real accounts, bookings on:** CI's booking list 141 passed on desktop and 57 on a phone; reminders on 1; the System
  card, the launch check and the team's bookings behind the second step 13. Deleting an account with 500 future bookings
  took 406, 505 and 450 ms (limit 1,000); in the two phases before 1,005 to 1,473 ms on the same kind of machine.
- **Demo, bookings on:** CI's two steps, 453 passed and 83 skipped on desktop and mobile, and the dashboard at 320 px, 4
  passed; the booking block and the example flows 142 passed and 8 skipped.
- **Zones and slots:** 119 time zones agree between Node and Postgres for 400 days; 10,900 slot cases, none differs.
- **The stand-in for a database without the migration:** `stub-app.spec.ts` 54 passed.
- **Not one byte a visitor sees:** builds without the flag of `e58f452b` and of this phase send the same HTML on all 44
  addresses.
- **Production shape:** 106 rows passed; with the flags forced on, 105 of 106 fail as they must.
- **Secrets:** none of the server's keys is in a browser file, with bookings off and on.
- **Budgets:** all kept but the page code of `/[locale]/p/[slug]`, 35.0 KB of 33.9 KB, as before the phase.
- **Not run:** as in the entry above.

**What must hold before the first booking, the web, 2026-12-25**, branch `work/booking-ready`, after `b355c790`:

- **Code:** eslint on the changed files and types clean; the units of bookings, the dashboard's bookings, the owner route,
  the team console, the messages and help: 172 files, 2,656 passed and 1 skipped. Each of the 15 new messages is named in
  the code, in de, en and ar (a script of the day; the repository has none for it).
- **Demo build with bookings on**, desktop and mobile: the budgets hold; dashboard, calendars, setup and the team's bookings
  158 passed and 20 skipped; the screens in de and ar light, forced colours and the example flows 85 passed and 15 skipped.
- **Real accounts, bookings on**, local stack at `20270101100000`: the dashboard 17 passed and 1 skipped, one new test wrong
  about its own empty page (repaired, passed on both); the flow 35 on desktop and 35 on a phone; calendars, setup and
  two connections 18 and, on a phone, 8; the team's bookings 19 and, behind the second step, 3.
- **The same build on a database without the migration** (reset to `20261231110000`): all four panes, an own entry, the
  export, a deletion and the gate, without a console error or a failed request, on desktop and mobile; the calendars and the
  team's bookings 23 passed; of the dashboard's tests only the three fail that ask for what the migration adds.
- **Not run:** the team's bookings at every width, the dashboard's and the calendars' in en and in the dark, a
  production-shape build, a screen reader, iOS.

**What must hold before the first booking, after its first review, 2026-12-25**, the same branch: 19 points, all of them
true and repaired.

- **Database:** `db:reset` to `20270101100000`, `db:test` 28 files and 3,824 tests, PASS; `db:lint` clean; `db:types` without
  a difference; the checks of go-live step 27 all true; the slot comparison with Postgres passes.
- **The tests' own dates.** Fixtures dated from the real `now()` beside a fixed clock would have turned `db:test` red:
  `bookings.test.sql` from 22 February 2027 (a test account counted as new), `bookings_scheduler.test.sql` from 4 March and
  `bookings_ready.test.sql` from 6 March. The nine files with dates in 2027 pass with `now()` moved by 0, 60, 75 and 400 days
  inside their transaction.
- **Red before, green after:** an acceptance without a name (2 tests), and the link sent again while the visitor's
  details are being deleted (two connections).
- **Real accounts, bookings on:** CI's booking list 151 passed and 6 skipped on desktop; on a phone, with the dashboard, 78
  passed and 2 skipped. Among them a setup over a connection that takes 2 seconds to save: the acceptance has the address.
- **Demo, bookings on:** CI's booking list on desktop and mobile 447 passed and 89 skipped; the team's bookings at every
  width 24 of 24 after one line of that test, left from the day the switch for future bookings was still on in a suspension;
  the dashboard at 320 px 4. **Bookings off:** the team console and help 144 passed and 391 skipped.
- **Code:** eslint on the changed files and types clean; `pnpm test`: web 8,384 passed and 7 skipped, blocks 643, config 166,
  ui 144, tokens 107. The budgets hold in both demo builds, with bookings off and on.
- **Not run:** a production-shape build, a screen reader, iOS, the web tests against the code before the repair.

**What must hold before the first booking: the account's export and the acceptance's name, 2026-12-25**, the same branch,
on `8bd8d13d`.

- **Red before, green after:** 5 of the 100 tests in `bookings_ready.test.sql`; the export's halves of a full answer and
  the suspended account. **Two connections:** without the lock on the notice 2 of the 3 new tests fail, without
  `skip locked` the third ends in a deadlock; as written all 8 of `bookings-db-real.spec.ts` pass.
- **Database:** `db:reset`, `db:test` 28 files and 3,827 tests, PASS; `db:lint` clean; `db:types` without a difference.
- **Code:** eslint on the changed files, the token guard and types clean; the web's units 8,400 passed and 7 skipped.
- **Budgets** hold with real accounts and in both demo builds. With bookings on the demo's `/app` starts with 303.0 KB of
  304.3, its settings with 325.8 of 328.9; with bookings off they are the same.
- **Real accounts, bookings on:** the export and the acceptance, desktop and mobile, 10 passed; the setup and the two
  connections 18; the dashboard, the calendars and the website's lines on desktop 32 passed and 2 skipped.
- **Demo:** the export, the setup and the CSV on desktop and mobile 47 passed, 6 skipped and 3 failed: twice this new test's
  own count of busy times (corrected, passed on both), and once the phone app's share pictures, which came within 20 seconds
  when the test ran alone. **Bookings off:** the file has no such part, desktop and mobile.
- **Not run:** a production-shape build, a screen reader, iOS, the real store with bookings off (its units alone).

**The same, after its second review, 2026-12-25:** 15 points, all of them true and repaired.

- **Red before, green after:** 3 of the 100 tests in `bookings_ready.test.sql` (a tab or a line break around the name); the
  export with one part that cannot be read; on desktop and mobile the slow processor, the title on a phone's screen, Home's
  task and its links, the row under "Rechtliches", the busy export row.
- **Database:** `db:reset`, `db:test` 28 files and 3,827 tests, PASS; `db:lint` clean; `db:types` without a difference. The
  rollback as one transaction leaves the schema of `20261231110000`, compared dump against dump, on a database nobody used.
- **Code:** lint, the token guard and types clean; `pnpm test`: web 8,402 passed and 7 skipped, blocks 643, config 166, ui
  144, tokens 107. The budgets hold in both demo builds and with real accounts.
- **Demo, bookings on,** desktop and mobile: the setup, the dashboard, the calendars, the flow, the manage page and the team's
  bookings 221 passed and 145 skipped; the block and the examples 157 and 8; every `/app` address at 320 px 4. **Bookings
  off:** 6 passed and 360 skipped.
- **Real accounts, bookings on:** CI's booking list 156 passed and 6 skipped on desktop; on a phone, with the dashboard, 80
  passed and 2 skipped.
- **Not run:** the rollback while others read and book, a production-shape build, a screen reader, iOS.

**The texts, and the last points before the first booking, 2026-12-25**, branch `work/booking-legal` from `d999174c`.

- **Texts:** the contract, the AGB part and the Datenschutz section are word for word the released ones, compared by a
  script. A build with bookings on differs from one without in one sentence of each page, the head sentence, in every
  language.
- **Database:** `db:reset`, `db:test` 29 files and 3,856 tests, PASS; `db:lint` clean; `db:types` without a difference.
- **Code:** lint, the token guard and types clean; `pnpm test`: web 8,487 passed and 7 skipped, blocks 643, config 166, ui
  145, tokens 107.
- **Budgets** hold in every build: demo with bookings off and on, the stand-in, real accounts with bookings off and on, the
  production shape. `/app` starts with 300.2 KB of 304.3 in the demo. The contract's text is in none of the browser's files.
- **Demo, bookings off,** desktop and mobile: the pages with motion, the website's pages and frame, the enforced policy, and
  that nothing of bookings is there, 380 passed. **Bookings on:** the setup, the legal pages, the examples, the dashboard, the
  calendars, the team's bookings, Home, the block and the policy 604 passed; every `/app` address at 320 px 4.
- **The stand-in:** 301 passed; one check for tour dates failed on the phone, where axe measured a sheet that was still
  fading in, and passed five times out of five when run again.
- **Real accounts, bookings on:** CI's booking list 160 passed on desktop and 61 on a phone, the launch check, the System card
  and the second step 13; the launch check tells "waiting" from "ready". **Before
  `20270102100000_booking_release.sql`** a page with the earlier version takes a booking, and accepting is not offered.
  **Bookings off:** 130 passed.
- **Production shape:** 115 of 115; with every flag forced on, 114 of 115 rows fail, as they should.

**The same, after its review, 2026-12-25:** the notice, print, the team's toast, a newer version of the contract and the
launch check.

- **Red before, green after:** the notice's sentences in three languages, the contract's short points and the help article;
  the refusal of an older version; the creator's e-mail whose answer got lost; the version on the live pages; the legal
  pages' print layout on desktop and mobile, and on desktop the print button at 320 px with letters twice their size.
- **On paper:** the contract, the Datenschutz and the AGB in three languages, on A4 and Letter: no line stands over another;
  before, one did on the Datenschutz's sixth Letter page.
- **Texts:** the contract, the AGB part and the Datenschutz section are word for word the released ones, compared by a script.
- **Database:** `db:reset`, `db:test` 29 files and 3,856 tests, PASS; `db:lint` clean.
- **Code:** lint, the token guard and types clean; `pnpm test`: web 8,496 passed and 7 skipped, blocks 643, config 166, ui
  145, tokens 107.
- **Budgets** hold in four builds: demo with bookings off and on, real accounts with bookings on, the production shape.
- **Demo, bookings on,** desktop and mobile: the legal pages, the setup and the dashboard 204 passed; the team's bookings, the
  calendars, the System page and the pickers 303; the design system, the console's theme and the palette 80; every `/app`
  address on desktop 4. **Bookings off:** the legal pages and the website's pages and frame 133, the team's bookings and the dashboard 4.
- **Real accounts, bookings on:** the flow on desktop and mobile 76 passed; the setup and the dashboard 28, the team's
  bookings, the mail and the website's lines 42 on desktop; on a phone 55; the launch check and the second step 7; the
  reminders switched on 1.
- **Production shape:** 115 of 115.

**Paid appointments and the withdrawal ([0143](0143-withdrawal-for-appointments.md)), 2026-12-25:**

- **Database:** `db:reset`, `db:test` 30 files and 4,127 tests, PASS; `db:lint` clean; `db:types` without a difference.
- **Code:** lint, the token guard and types clean; `pnpm test`: web 8,731 passed and 7 skipped, blocks 643, config 166, ui
  145, tokens 107.
- **Budgets** hold in every build: demo with bookings off and on, the stand-in, real accounts with bookings off and on, the
  production shape.
- **Real accounts, bookings on:** CI's booking list on desktop and a phone, `booking-withdraw-app` 17 on each, the launch
  check, the second step and the System card 14, the examples 157. Three things took a second run: the keyboard walk, which
  in a day's last hour found one time left and now chooses it with Space; the paused page, which the test had visited
  before; and the gallery's colours, measured while they were still fading.
- **Real accounts, bookings off:** CI's whole list on desktop and a phone 372, those that change global state 22. **On a
  database without the two migrations of 0143:** the creator's page, its pictures, the settings, publishing, the export, the
  legal pages and the team's lists 122; every address of bookings answers 404.
- **The stand-in** 622 passed; **the production shape** 115 of 115.
- **Demo, bookings off:** the legal pages, the creator's pages, the policy and the headers 525 passed; **bookings on:** the
  setup, the dashboard, the calendars, the team's bookings, the console's theme, the legal pages 706.
- **By hand,** on a phone and on desktop, in de, en and ar: a paid booking, its confirmation as HTML and as text, the
  withdrawal by the link, by booking number and address, and in words alone, both e-mails, the card "Widerrufe" and "Dein
  Termin" afterwards.
