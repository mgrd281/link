---
name: linkyo-bookings
description: How Linkyo's appointment bookings ("Buchungen", ADR 0110) work and how to change them safely - the booking migrations and who may call which SQL function, the slot engine and its parity with SQL, the exclusion constraint, idempotency keys and request hashes, the outbox with claims and leases, manage tokens and codes, calendar files (.ics), connected busy calendars and the private feed, paid appointments with the right to withdraw and the form "Vertrag widerrufen" (ADR 0143), the abuse guards, the flag with its build guard and SA-7, the local stack and the @real specs, the demo and real BookingsClient, and checklists for a new field, place kind, string or route. Use when touching supabase/migrations/*booking*, supabase/tests/bookings*.test.sql, apps/web/src/features/bookings/**, features/app/bookings/**, features/legal/{avv,avv-versions,booking-terms,booking-privacy,visitor-withdrawal}.ts, app/b/**, app/api/bookings/**, app/api/booking-feed/**, app/api/maintenance/booking*, app/[locale]/termin, app/[locale]/p/[slug]/termin, @linkyo/blocks/booking or booking-merge, lib/ics.ts, the booking.* or app.bookings.* messages, NEXT_PUBLIC_BOOKINGS or BOOKING_* variables.
---

# Linkyo bookings (Buchungen)

Visitors book a creator's time on `/<username>/termin` without an account; the creator runs it in the dashboard place
Buchungen. The decision record is [ADR 0110](../../../docs/DECISIONS/0110-appointments.md) ("The fourteen the build
rests on", then §1–§26); its **Merge notes** say where the build differs from the text, and its **Verified** entries
hold the numbers. The plan is `docs/PROGRAMME.md`, phases B1–B9. Built: B1 to B8, with the texts on bookings, which the
owner released ([ADR 0142](../../../docs/DECISIONS/0142-owner-releases-legal-texts.md)), and paid appointments with the
withdrawal from them ([ADR 0143](../../../docs/DECISIONS/0143-withdrawal-for-appointments.md)). B9 (Google and Microsoft accounts) is not built. **Production shows nothing of
bookings** until the owner's go-live steps (ADR §26, phase O).

## Rules that never bend

- **Off until live.** With `NEXT_PUBLIC_BOOKINGS` unset nothing booking-related is visible or reachable: every booking
  route answers 404 with no body, the dashboard place and its four panes are 404, no block, no derived action, no
  word on pricing or help. Never commit a change that sets the flag for production; never add a second flag.
- **Postgres alone prevents double bookings** (below). Never check "is this time free" only in TypeScript, and never
  write to `bookings` outside a `security definer` function that takes the account's settings lock.
- **Appointments are live data, never page content (I-20).** The page document holds only the optional `booking`
  block (`title`, `services`, `hours`); services, places, hours, prices and bookings are tables. The "Termin buchen"
  action is derived at render (`withBookingOffer`) and never stored, so nothing dead remains when bookings stop.
- **Visitors never become users.** A booking is reached through a manage token in the URL fragment or the reference
  plus a 10-character manage code. Neither is ever stored, logged or put in a query string.
- **No GET changes anything** (mail gateways open every link). Manage, cancel, move and `.ics` are POSTs with the
  token in the body.
- **Every way out of a booking page is a plain link**, which loads a new document. These pages have a stricter policy
  than the site, and a document keeps its policy: nobody could sign in or pay in it (ADR 0138). Nothing here uses
  `next/link`, `@/i18n/navigation` or `useRouter`; `components/document-link.test.tsx` holds it.
- **Logs carry no address, token, code or name.** `failSafe` logs the route and the error's name only;
  `bookings-logs-real.spec.ts` greps the server log.
- **The hosted project is the owner's.** Never connect to, link, push to or query it. Every hosted step (O.7a counts,
  O.7b migrations, secrets, Vault) is recorded as pending in `docs/SUPABASE_SETUP.md`.
- **The owner releases legal words** ([ADR 0142](../../../docs/DECISIONS/0142-owner-releases-legal-texts.md)). The
  § 312j button words, the payment line, the cut-off, the notice in the creator's name and what "Akzeptieren" says are
  released as they stand: change one only on the owner's word, in de, en and ar together. `submit-words.test.ts` keeps the
  button words apart from the checkout's, `flow-notice.test.ts` holds the notice's sentences and their order.
- **A version of the contract whose text was on the site never changes** (`features/legal/avv.ts`, `booking-terms.ts`; the
  hash in `avv.test.ts`): a new text is a new version (checklist below).
- **The creator's terms are never folded.** What `policy` says (a cancellation fee, a condition) stands open in step 3's
  summary, above the fields and the button (`data-booking-terms` in `visitor/flow-view.tsx`), without JavaScript too.
- **A withdrawal is taken whatever happens** ("Paid appointments and the withdrawal" below): no login, no code, no refusal
  because of a date, no honeypot, no list of blocked addresses; and the answer never says whether a booking was found.
- **Nothing stands between the order and its button** in step 3 (§ 312j (2) BGB), and Enter never orders a paid appointment.
- **Never turn the flag off where paid appointments were booked.** New bookings stop with `team_settings.bookings_stopped`;
  the form, "Dein Termin", cancellations and the e-mails go on (`docs/SUPABASE_SETUP.md`, "Stopping new bookings").

## Map

| Part | Where |
|---|---|
| Migrations | `supabase/migrations/20261220100000_bookings.sql` (B2: tables, RLS, every function, `bookings_no_overlap`, the outbox, limits, tick and purge on pg_cron, the deletion trigger, reserved names and the slug rename), `20261220110000_booking_engine.sql` (`booking_availability` gains `options`), `20261220120000_booking_review.sql` (the B2/B3 review: owner mail writes service-role only, the reschedule gate, erasure of `request_hash`, lock order, `email_global_hmac`), `20261221100000_booking_home.sql` (`my_bookings_state()` with Home's `next` rows), `20261221110000_booking_scheduler.sql` (B5: `pg_net`, `worker_job` and `worker_call`, the outbox's sender side with the state `unknown` and MAIL-1b's attempt trigger, `send_tries`, the jobs `linkyo-booking-notify` and `linkyo-cron-history`; written as `20261221100000_…` and renamed at the merge, since every file needs its own version), `20261222100000_booking_send_review.sql` (the B5 review: `booking_notification_start`, `sent_subject`), `20261223100000_booking_calendars.sql` (B7: `connections`, `booking_busy`, the owner's and the server's calendar functions, `booking_feed`, `busy` in `booking_slot_problems` and `booking_availability`, the job `linkyo-booking-calendars`), `20270101100000_booking_ready.sql` (before the first booking: `booking_dpa_acceptances` with the trigger `booking_dpa_name` on `sites`, `booking_dpa_until`, `bookings.retention_days`, the contract and the health answer before own entries and calendars, what `booking_forget`, `booking_purge` and `my_booking_export` cover; the newest bodies of `booking_owner_add`, `booking_calendar_add`, `booking_forget`, `booking_purge`, `my_bookings_state`, `my_booking_export`, `booking_dpa_ok`, `booking_dpa_accept` and `booking_link_resend` stand there), `20270102100000_booking_release.sql` (rows only: the contract's version `2026-12-25`, the reserved name `avv`, a "no" to the narrower health question asked again), `20270103100000_booking_withdrawal.sql` (ADR 0143: `booking_agreements`, `booking_withdrawals`, `booking_withdraw`, the creator's three functions about them, `booking_services.withdrawal`, `team_settings.bookings_stopped`; the newest bodies of `booking_limit`, `booking_offer_for`, `public_page_extras`, `booking_services_save`, `my_bookings_state`, `booking_create`, `booking_owner_decide`, `booking_visitor_cancel`, `booking_visitor_reschedule`, `booking_owner_move`, `booking_snapshot`, `booking_for_manage`, `booking_purge`, `booking_profile_deleted` and `admin_bookings_summary` stand there), `20270104100000_booking_terms_2027_01_15.sql` (one row: the contract's version `2027-01-15`) |
| pgTAP | `supabase/tests/bookings.test.sql` (its fixture block between `-- <bookings-fixtures>` and `-- </bookings-fixtures>` is generated), `bookings_scheduler.test.sql` (B5), `bookings_calendars.test.sql` (B7), `bookings_ready.test.sql` (what must hold before the first booking), `booking_release.test.sql` (the version, the name, the question asked again; run twice it changes nothing), `bookings_withdrawal.test.sql` (ADR 0143); `ai.test.sql` lists every `linkyo-%` cron job (of bookings `linkyo-booking-tick`, `linkyo-booking-purge`, `linkyo-booking-notify`, `linkyo-booking-calendars`, `linkyo-cron-history`) |
| Numbers | `features/bookings/limits.ts` (`BOOKING_LIMITS`, camelCase) mirrors `booking_limit(name)` (snake_case, newest definition in `booking_withdrawal.sql`, which adds the nine numbers of withdrawals and the proof); `limits.test.ts` reads the newest migration that defines it |
| Engine | `features/bookings/slots.ts` (pure), `holidays.ts`, `zones.ts` (`canonicalZone`, 18 legacy aliases), `zone-names.ts` (107 zones, de/en/ar), `week.ts`, `format.ts` (pinned `-u-ca-gregory-nu-latn` formatters), `lib/time/zoned.ts` over `zoned-core.ts` |
| Server | `features/bookings/server/`: `guard.ts` (checks, `ROUTE_LIMITS`, `MAX_BODY`, `bookingRoutesOn`, `actionPost`), `respond.ts` (ADR §5's answer map), `tokens.ts`, `keys.ts`, `normalise.ts`, `receipt.ts`, `create.ts` (`createBooking`, `requestHash`), `availability.ts`, `manage.ts`, `manage-run.ts` (shared by the manage page's action and `POST /api/bookings/manage`), `visitor-calls.ts`, `owner.ts` (the owner route's work, `claimMails`, `sendClaimed`), `invite.ts` (the visitor's `.ics`), `view.ts`, `address-route.ts` (`bookingRoute`), `withdraw.ts` (`withdraw`, `declarationErrors`, `creatorNamed`), `migration.ts` (the probe behind `siteState().bookings`), and for B7 `calendars.ts`, `calendar-fetch.ts`, `ical-import.ts`, `windows-zones.ts`, `feed.ts` |
| Visitor routes | `app/api/bookings/[username]/{route,slots,status,code,link,email}/route.ts`, `app/api/bookings/{manage,ics}/route.ts` |
| Owner route | `app/api/bookings/owner/route.ts`: add, move, cancel, decide, resend, notifyEmail, times, calendarRead |
| Job routes and feed | `app/api/maintenance/bookings/route.ts` (outbox), `app/api/maintenance/booking-calendars/route.ts` (busy calendars), `features/bookings/server/rehearsal.ts` (what both do while bookings are off), `app/api/booking-feed/[token]/route.ts` (the creator's private feed) |
| Visitor flow | `/<name>/termin` → `lib/creator-path.ts` `bookingRewrite` (whatever the flag says) → `app/b/[key]/{page,layout,error}.tsx`, `flow.css`; `/<name>/termine` → `app/b/[key]/termine` (only a renamed project's 308); `features/bookings/visitor/` (`flow.ts` model, `flow-view.tsx` and `parts.tsx` drawn on the server, `server/actions.ts` `flowAction`, `island/` with one island per step through `island/steps.tsx`, each step at most 12 KB gzip; the month grid replaces the server's table only on a tap in it); `src/creator-font-preload.ts` preloads the pairing's faces (a pairing face without files there fails `creator-font-preload.test.ts`) |
| Manage page | `app/[locale]/termin/page.tsx`, `features/bookings/manage/` (`model.ts`, `screens.ts`, `actions.ts`, `view.tsx`, `island.tsx`; the island never imports `@linkyo/ui` or the tokens); the form "Vertrag widerrufen" at `/<lang>/termin?widerruf=<username>`: `revoke.ts` (`openRevoke`, `sendRevoke`), `revoke-link.tsx`, `revokeHref` in `model.ts` |
| Example flows | `app/[locale]/p/[slug]/termin/page.tsx` and `slots/route.ts`; `features/bookings/examples.ts` (coach-yara, mira-sol, sarah-neumann; a lawyer's page has none), `visitor/server/example-action.ts` (books, stores and sends nothing) |
| The texts | `features/legal/`: `avv-versions.ts` (`AVV_VERSIONS`, `AVV_NEWEST`, `avvHref`), `avv.ts` (the contract), `booking-terms.ts` (the AGB part) and `booking-privacy.ts` (the Datenschutz section), both at `#terminbuchung`; pages `app/[locale]/(legal)/avv`, `avv/[version]` and `agb/terminbuchung/[version]` (`bookingTermsHref`). For the visitor of a paid appointment `visitor-withdrawal.ts`: the law's notice, model form and the hint on the early end, filled in with the creator's contact data, and `EXCEPTION_LAW`, which only a server page reads. While the flag is off one sentence above each says that bookings are not open yet. In the dashboard `features/app/bookings/dpa-terms.tsx` (`DpaTerms`: the contract in short, both whole texts, what "Akzeptieren" means), used by Optionen and the setup sheet; a version without a text here is not offered. Step 3's notice and every e-mail to a visitor link `/<lang>/datenschutz#terminbuchung` |
| Block and action | `packages/blocks/src/schema.ts` (`booking` block, one per page), `rules.ts` (`BOOKING_SEGMENTS`, `BOOKING_ACTION_ID` `booking-action`, `BOOKING_PATH` `termin`, reserved names), `booking.ts` (subpath `@linkyo/blocks/booking`: offer and hours readers, `bookingView`, `bookingBarLink`), `booking-merge.ts` (`@linkyo/blocks/booking-merge`: `withBookingOffer`, `hoursGroups`, `bookingHref`, `isBookingAddress`); drawn by `features/directions/poster/booking.tsx` and `shared/booking-parts.tsx`; texts `features/bookings/block-text.ts`, `page-words.ts` |
| Creator page | `features/creator/public-page.ts`: with the flag `loadPublicPage` reads `public_page_extras(handle, stale_days)` (feeds, offer, hours) and falls back to `public_event_feeds` on PGRST202; `toPublicPage`'s 5th parameter `BookingPageContext` applies the offer |
| Opening line | "Jetzt geöffnet · bis 13:00" in the booking block (ADR 0110 §7, "Built"): `booking_opening_days(account, first_day, day_count)` (internal) and `booking_hours_for` in `20261227100000_booking_opening.sql`; `features/bookings/opening.ts` (`readOpening`, `openingScript`); `OpeningLine` in `shared/booking-parts.tsx`; the script tag `data-opening-script` in `app/u/[username]/page.tsx` |
| Dashboard | `app/[locale]/app/(shell)/bookings/**`, `features/app/bookings/` (details in skill `linkyo-creator-dashboard`, "Buchungen"); `live.ts` and `preview-merge.ts` for Home, the setup sheet, the editor and the previews; Optionen › Kalender (`#kalender`): `calendars-group.tsx`, `calendar-add-sheet.tsx`, `calendar-address.ts`, `calendar-status.ts`; `withdrawals-card.tsx` (Übersicht), `paid-note.tsx` and `legal-phone.ts` (what a paid service still needs) |
| Calendar file | `lib/ics.ts` (`buildCalendar`, also with `METHOD:PUBLISH` for the feed, `bookingInvite`, `parseCalendar`, `foldLine`, `escapeText`), `lib/ics.test.ts`; kit `AddToCalendar` in `packages/ui/src/add-to-calendar.tsx` |
| Flag and guard | `lib/flags.ts` (`readBookings`, `bookingsEnabled`, `readBookingsLive`), `features/bookings/build-guard.ts` in `BUILD_GUARDS` (`next.config.ts`), `features/marketing/site-state.ts` (`bookings: await bookingsLive()`); `next.config.ts` `BOOKING_CSP_SOURCES` (enforced CSP and `Referrer-Policy: strict-origin`) |
| Messages | `src/messages/{de,en,ar}.json`: `booking.*` (flow, ics, action, block, steps, status, submit, example, manage) and `app.bookings.*`; `messages/booking-words.test.ts` (no booking string equals a checkout string, and more) |
| Budgets | `scripts/check-route-budgets.mjs`: `BOOKING_PAGES` (page code ≤ 35 KB; each step's island, the entry and that step's chunk, ≤ 12 KB; before a tap no zod, blocks barrel, tokens or date library, and no `import()` chunk after it with zod, the barrel or a date library), `BOOKINGS_ROUTES` (each pane ≤ 420 KB first load), the flow's style sheet (`STYLE_PAGES`: ≤ 21 KB in brotli), the ratchets `FIRST_LOAD_RATCHETS` (Home) and `PAGE_CODE_RATCHETS` (the creator page), which bookings may not grow (ADR 0110 §24); `features/directions/poster/client-imports.test.ts` walks the booking pages' import graphs for date libraries |
| E2E | `e2e/bookings.ts` (SQL-seeded accounts, `formStartFor`, `manageCodeFor`, `receiptFor`, `ownPage`, `outboxOf`), `e2e/bookings-dashboard.ts`, `e2e/bookings-setup.ts`, `e2e/calendars.ts`; specs listed under "Local stack and tests" |

## The database

- **Shape of every migration** (ADR §3): a rollback header at the top, a precondition block that raises if what it
  builds on is missing, RLS on in the same group as each table, every function `security definer` with
  `set search_path = ''`, `revoke … from public, anon` (and `authenticated` where not for owners), an explicit grant,
  errors as P0001 `linkyo:<code>`. A later migration that changes a function **copies its whole body** with
  `create or replace` (same signature keeps the grants); it never edits an earlier file. The review migration's header
  is the model: it lists each copied function and its rollback.
- **Who may call what** (the grants as they stand after `booking_withdrawal.sql`):
  - `anon`: `public_page_extras(handle, stale_days)`, `booking_offer(handle)`; nothing else, and no table.
  - `service_role` only (the server, with `serviceSupabase`): `booking_availability`, `booking_slot_allowed`,
    `booking_create`, `booking_status`, `booking_code`, `booking_id_by_reference`, `booking_token_version`,
    `booking_for_manage`, `booking_visitor_cancel`, `booking_visitor_reschedule`, `booking_visitor_forget`,
    `booking_email_correct`, `booking_link_resend`, `booking_limit_take`, `booking_notifications_claim`,
    `booking_notifications_claim_ids`, `booking_cancel_all_future`, `booking_holidays`, `booking_zone_offsets`,
    `booking_calendars_claim`, `booking_calendar_store`, `booking_calendar_not_modified`, `booking_calendar_failed`,
    `booking_feed`, `booking_withdraw`, and the six owner writes that send mail: `booking_owner_add`, `_move`, `_cancel`, `_decide`,
    `_resend` and `booking_notify_email_start`. These six take the **account id first** (`account uuid`, checked by
    `booking_owner_of`: active, else `linkyo:forbidden`) and are called only by `POST /api/bookings/owner` after
    `requireUser`, with both e-mail HMACs computed on the server. Before the review they were granted to
    `authenticated`, so any signed-in account could mail any address; never grant them back.
  - `authenticated` (owners, `auth.uid()`): the configuration saves (`booking_settings_save`, `_places_save`,
    `_services_save`, `_hours_save`, `_overrides_save`, `_time_off_save`, `_time_off_delete`, `_holiday_override_save`),
    `booking_dpa_accept`, `booking_health_answer`, `booking_notify_email_confirm`, `booking_feed_rotate`,
    `booking_feed_stop`, `booking_calendar_add`, `booking_calendar_remove`, `booking_owner_no_show`,
    `booking_owner_forget`, and the reads `my_bookings_state()`, `my_bookings`, `my_booking`,
    `my_booking_notifications`, `my_booking_stats`, `my_booking_export`, `my_booking_calendars()` (volatile: by
    POST, never `get: true`), `my_booking_busy(from, to)`, `my_booking_agreements(booking)` and `my_booking_withdrawals()`,
    and `booking_withdrawal_done(withdrawal, done)`. Each save checks `expected_revision` (`linkyo:conflict`)
    and bumps `revision`.
  - Owners `select` their own rows of the ten configuration and booking tables under RLS, but column grants keep out
    `notify_code_*`, `hold_code_*`, `feed_token_hash`, `idempotency_key`, `request_hash`, `email_global_hmac` and
    `retention_days` of a booking. They read their rows of `booking_dpa_acceptances` too, which no role may write, the
    server included: only `booking_dpa_accept` and the trigger `booking_dpa_name` do.
    Nobody inserts, updates or deletes from a client. `booking_limits` and `booking_heartbeat` are service only;
    `connections` and `booking_busy` are closed to every client, reads included, and so are `booking_agreements` and
    `booking_withdrawals`, which the server alone may select and nobody may write.
  - Internal (never granted): `booking_offer_for`, `booking_slot_problems`, `booking_time_problems`, `booking_notify`,
    `booking_snapshot`, `booking_forget`, `booking_settings_lock`, `booking_revision_bump`, `booking_dpa_until`,
    `booking_dpa_name`, `legal_has_phone`, `booking_withdraw_until`, `booking_numbers`, `booking_handle_in`,
    `booking_creators_named`, `booking_withdrawal_mail`, `booking_agreement_follows` and the other helpers.
- **The contract and the health answer.** `booking_owner_add` (after its replay, so a retry still answers) and
  `booking_calendar_add` refuse with `linkyo:agreement`, detail `dpa` (no acceptance that counts) or `health` (not
  answered, or "yes"; the question covers health data, other specially protected data and professional secrecy). Nothing else asks: what exists stays readable, movable, cancellable and deletable. The dashboard
  asks first, with `agreementGaps(state)` (`features/app/bookings/agreement.ts`; `dpaNew` where an earlier version was
  accepted): the add sheet shows what is missing in place of its form, or above it once something is typed, and keeps
  the draft on the way to Optionen; "Kalender hinzufügen" is `aria-disabled` with the reason beside it. Both lead to the
  card they name first under "Was noch fehlt" (`to-missing.ts`: `missingHref(firstCard(gaps))`, `#fehlt-dpa` or
  `#fehlt-health`), as Home's setup sheet does from each reason, once the sheet they stood in has moved out: a closing sheet
  gives the focus to the page, on a slow phone only after the card has it, so the card takes it back once. `state` null
  means it has not been read: show no gate, the refusal's words cover it (409 `agreement`, `reason`). A new way to store
  another person's data asks the same helper. An earlier version counts 30 days from the day its own successor came out
  (`booking_dpa_until`; `booking_dpa_ok` is that and nothing more).
  Accept only through `acceptDpa()` (`features/app/bookings/accept-dpa.ts`): the acceptance keeps the name and the address
  of the legal notice as the database has it, and typing is saved 0.4 seconds late. What the notice lacked then comes with
  the save that completes it, on any screen: the trigger `booking_dpa_name` on `sites` runs when `legal` changed, fills
  only what is empty and never waits (`skip locked`); `booking_dpa_accept` holds the notice, so neither misses the other.
- **"Meine Daten exportieren"** (Einstellungen) carries all of this under `bookings` while the flag is on:
  `account-export.ts`, loaded by both account stores on demand, built from the client alone, so the demo has the same
  shape. What the account keeps and no screen shows comes from `kept()`. Never in it: a calendar's address, a hash, a
  revision. Reads of tables in `real-client.ts` go through `select()`, which names the account and reads to the end.
- **The clock.** Writes and jobs read `public.booking_clock()` (`clock_timestamp()`) after taking their lock, never
  `now()` (the transaction's start, before the wait). pgTAP replaces `booking_clock()` inside its rolled-back
  transaction to fix time. Reads (the offer, the hours) use `now()`. So a test under a fixed clock gives what it compares
  with that clock fixed dates too (the contract's versions): dated from `now()`, it goes red on some later day.
- **Locks.** Every write of one account serialises on its `booking_settings` row under `lock_timeout = '3s'`, and takes
  the profile row `for key share` **before** it (`booking_settings_lock`), the order an account deletion takes; the
  other order deadlocked (40P01). `booking_link_resend` takes both too, but makes no settings row for an account without
  one, since anybody may call its route. `booking_calendar_store` does the same before the calendar's row (`connections`), as
  its busy times' foreign key needs the profile. The routes answer 55P03 and 40P01 alike: 503 `busy_retry` with
  `Retry-After: 2` (`respond.ts` `databaseRefusal`), and the island retries with the same idempotency key.
- **Codes are made in SQL.** The 6-digit hold code and the notification-address code come from `booking_code_new()`,
  are stored only as SHA-256 over `<id>:<code>`, and reach the mail through the code row's snapshot, emptied once the
  row leaves `queued`. `booking_code(id, action, code)` takes the typed code; its actions are `confirm`, `resend`,
  `extend` and `release`.
- **Cron.** `linkyo-booking-tick` every minute (`bookings_tick()`: holds past expiry → `expired`, requests past expiry
  → `declined` with reason `lapsed`, finished → `completed`), `linkyo-booking-purge` at 03:57 UTC (`booking_purge()`,
  as 20270101100000 made it: the retention period is `bookings.retention_days`, the setting when the booking was
  made, or the account's of now where that is shorter; a cancelled booking keeps its row, emptied, until its date;
  busy times go 2 days after they are over, all of a calendar's after 30 days without a good read; `booking.%` in
  `audit_log` after 12 months, agreements 13 months after the contract and withdrawals 13 months after they arrived (last
  replaced by 20270103100000), `blocked_ips` after 6, which the console's two questions before a block say with the flag
  on: `features/admin/block-ends.ts`). A new job updates `ai.test.sql`'s list in the same change.
  `linkyo-booking-notify` and `linkyo-booking-calendars` wake a route through `worker_call`; `linkyo-cron-history`
  deletes `cron.job_run_details` rows older than 7 days.
- **Account deletion.** The trigger `bookings_cancel_on_account_delete` (`booking_profile_deleted`) queues one
  cancellation per future booking with `sequence + 1`; `/api/account/delete` sends nothing itself. A visitor's
  cancellation or decline that already waits is kept; `renderRow` leaves out its manage link (`accountDeleted`).

## No double booking

- **The only guarantee** is the exclusion constraint on `bookings`:
  `bookings_no_overlap exclude using gist (profile_id with =, slot with &&) where (status in ('pending_code',
  'requested', 'confirmed'))`, with `slot tstzrange generated always as (tstzrange(starts_at, ends_at, '[)'))`
  (needs `btree_gist`). Holds count: a `pending_code` hold blocks its time. Insert errors 23P01 map to `taken`.
- **Why nothing else is enough.** The slot list, the island and the dashboard's engine are advisory: two requests can
  both see a time free. Buffers and travel are **not** in the constraint (the range is the bare appointment); they are
  judged by `booking_slot_problems` under the settings lock, which is why every write must take that lock first. An
  owner entry (`source = 'owner'`) keeps only the overlap and the buffers hard; notice, window, cap, hours, time off and
  holidays come back as `warnings` unless `override = true`.
- **Proof.** pgTAP inserts an overlapping row directly (bypassing every function) and expects 23P01; `@real`
  `bookings-http-real.spec.ts` fires 20 parallel POSTs at one time (each its own `x-forwarded-for`): one 201 and
  nineteen 409 `taken`; `bookings-db-real.spec.ts` races the tick against the owner's decision over two connections.

## Idempotency and request_hash

- **Every booking attempt carries a UUID key** (`idempotency_key`, unique per account: `bookings_idempotency`) and a
  SHA-256 `request_hash` of the request's own fields, computed by the route (`create.ts` `requestHash`: option,
  service, start, name, e-mail, phone, address, note, locale, zone). Same key and same hash: the first answer comes
  back (same status, no new e-mail, 200 instead of 201). Same key, other hash: `linkyo:key_reuse` → 422; the island
  makes a new key, and the no-JS form re-renders step 3 with a fresh one, so Back, edit and resubmit never loop.
- **Moves** (visitor and owner) store their key and hash in `booking_events` (`unique (booking_id,
  idempotency_key)`): a retry returns the first result; a move to the same start and option is a no-op. The manage
  page's hash is over `[start, optionId]` (`manage-run.ts`), the owner's over the booking, start and option
  (`owner.ts` `requestHash`).
- **A lost answer** is resolved by asking, not by sending again: the island retries with the same key, then
  `POST /api/bookings/<name>/status` with the key in the JSON body (`booking_status` answers `{status, mail}`, never an
  address or a receipt).
- **The key is a secret of the attempt.** With the key, the name and the e-mail a repeat would hand out a manage
  token, so the key never reaches a page that does not send it: the success view's reload (`?receipt=`) reads the
  booking without it (`visitor/server/read.ts` `shownBooking`) and gives the island an empty one. And a repeat yields
  the manage token only while the booking is at most 15 minutes old (`REPLAY_TOKEN_MINUTES` in `create.ts`), the
  window of a lost answer; later it yields the booking's state and nothing more (`create.test.ts`).
- **Erasure.** A visitor's `request_hash` is a hash of their details, which confirms a guess offline: `booking_forget`
  and `booking_purge` zero it, and owners cannot select it. `booking_forget` also deletes the outbox rows (the link
  e-mails to that address too, whose `dedupe_key` holds its HMAC) and the counters of earlier days. Today's counters stay
  until the next purge, without the booking and their time: never delete them there, or booking, cancelling and deleting
  in a loop lifts every cap on e-mails to a stranger's address (the create answer carries the manage link).

## The slot engine and its parity with SQL

- **One rule, two sides.** `slots.ts` (`slotEngine(availability, {fromDay, toDay})` with `problems(optionId, start,
  now)` and `days(optionId, now)`) judges a start exactly as `booking_slot_problems` does, in the same order: notice;
  hours, time off, holiday; window; cap; taken; busy (a connected calendar's time, widened by the option's buffers and
  travel, or `busyClosed`); plus `booking_create`'s request rule for options that ask for approval (a request lapses at
  `least(t + 24 h, start − 30 min)` and is refused as `notice` under 15 minutes away). Its input is one read of
  `booking_availability` (at most 31 days, options with `before`/`after` = buffer + travel).
- **Integer hours rule.** The local date and the start's wall minute come from the instant in the account's zone; the
  end minute is the start minute plus elapsed minutes (never the end's wall clock); `end ≤ 1440`. Wall time to instant
  happens only in TypeScript (`lib/time/zoned.ts`): spring-forward gaps are dropped, the fall-back hour is offered
  twice with `repeated: true`. Never add gap detection to SQL.
- **Zones are stored canonical.** `canonicalZone` maps ICU's legacy ids (`Europe/Kiev` → `Europe/Kyiv`, 18 aliases)
  before anything is saved; Postgres checks `pg_timezone_names`; compare offsets, never names.
- **Holidays are computed, never inserted**, on both sides (`holidays.ts`, `booking_holidays(region, from, to)`, the
  16 `DE-xx` states, Easter computus). Partial holidays are not closed by default. **Without a state nothing closes**,
  not even 25 December: the dashboard and the help article say so, and `features/help/search.test.ts` ties them to it.
- **Fixtures drive both suites.** `__fixtures__/zones.json` (read by `slots.test.ts`, `zones.test.ts`,
  `zone-parity.test.ts`) and `__fixtures__/holidays.json` (2026–2035, written by `holidays.test.ts` with
  `UPDATE_BOOKING_FIXTURES=1`, else compared). `node apps/web/scripts/bookings-fixtures.mjs` writes them as pgTAP rows
  into `bookings.test.sql`'s marked block; `--check` and `bookings-fixtures.test.ts` (every `pnpm test`) fail when they
  drift. After changing a fixture: run the script, then `pnpm db:test`.
- **The property test.** `src/features/bookings/slots-sql.test.ts`: 40 random accounts × 250 starts = 10,000 cases plus
  each option's edges, half of the accounts with a connected calendar, written to the local stack in a rolled-back
  transaction and judged by both sides at a fixed clock. Runs only with `LINKYO_LOCAL_DB=1`; each run prints its seed,
  `SLOT_PARITY_SEED=<n>` repeats it.
- **Zone parity.** `node apps/web/scripts/check-zone-parity.mjs [--from=YYYY-MM-DD] [--days=400]` compares Node's
  offsets with `booking_zone_offsets` for every offered zone over 400 days, read-only through `psql` on the local
  stack (`--remote` is the owner's launch check, O.7f). CI's database job runs it and the property test after
  `db:reset`. The daily in-job check is B5's.
- **A change to a slot rule** lands in `booking_slot_problems` (a new migration copying it whole) **and** `slots.ts`
  in the same change, with fixtures for the edge, and the property test run locally.

## The outbox, claims and leases (facts for B5)

- **Table** `booking_notifications`: `kind` (14 kinds, ADR §3, and `withdrawal` and `owner_withdrawal`, which belong to no
  booking: ADR 0143), `recipient`, `sequence`, `nth`, `state` (`queued`,
  `sent`, `failed`, `expired`, `superseded`, and B5's `unknown`: an attempt nobody can settle, never resent, a manual
  check), `delivery` (`accepted`, `delivered`, `undeliverable`), `provider_id`, `attempts`, `last_error` (a
  code matching `^[a-z0-9_]{1,40}$`, never an address), `claim`, `claimed_until`, `snapshot` (emptied once the row
  leaves `queued`), `finished_at`, `dedupe_key` (only on rows without a booking). Unique
  `(booking_id, kind, recipient, sequence, nth)`: a repeat **resets** the existing row (`booking_notify`), never
  inserts a second.
- **Who claims what.**
  - Visitor functions (create, code, moves, cancel, correction, link resend) insert their first sends **already
    claimed** for `first_send_lease_seconds` = 120 and return the claims; `create.ts` keeps them server-side.
    `booking_create` also writes a confirmed booking's default reminder, unclaimed.
  - Owner writes insert **unclaimed** and return row ids; the route claims them with
    `booking_notifications_claim_ids(ids, CLAIM_LEASE_SECONDS = 60)` (`owner.ts` `claimMails`) and hands them to
    `sendClaimed` in `after()`.
  - The job will claim with `booking_notifications_claim(max ≤ 100, lease_seconds, reminders_on)`, which first expires
    rows past `expires_at`, supersedes due reminders (all of them with `last_error = 'reminders_off'` while reminders
    are off; else those whose booking moved on, is not confirmed or starts within 15 minutes), then takes due, live,
    unleased rows `for update skip locked`.
  - Both claim functions skip a row while `claimed_until` lies ahead, so an inline send and the job never take one row
    at once.
- **The sender (B5).** `features/bookings/server/outbox.ts` sends claimed rows inline in `after()` (`sendInline`,
  `sendClaimedAfter`; `owner.ts` `sendClaimed`), and `/api/maintenance/bookings` (`runOutboxJob`, called by
  `linkyo-booking-notify` through `worker_call`) takes whatever a lapsed lease left. `booking_notification_done`
  marks a row `sent` with `delivery = 'accepted'` only while it is still `queued` under the same claim; an expired row
  with an open attempt becomes `unknown` (`last_error = 'unsettled'`).
- **The dashboard's words** for a row (`features/app/bookings/ui.ts` `mailWord`): `queued` Wartet, `sent` with
  `accepted` Unterwegs, `delivered` Zugestellt, `undeliverable` Nicht zustellbar, `failed` Fehlgeschlagen, `expired`
  "Nicht gesendet (zu spät)", `superseded` Ersetzt, `unknown` Unklar (with a line asking the owner to check, and no
  "Erneut senden"). `booking_owner_resend` itself does not refuse an `unknown` row whose expiry lies ahead: only the
  dashboard keeps it back.
- **TEM has no idempotency key (MAIL-1).** `features/email/tem-sender.ts` classes a timeout or a lost connection as
  `transient`, and TEM may already have taken the mail. So after a timeout or lost connection the outbox **never resends
  blind**: it reconciles through TEM's "List emails" (`GET …/regions/{region}/emails` with `mail_rcpt` = the recipient,
  `since`/`until` around the attempt, `subject` and `search` narrowed to the row's subject and reference). One match:
  take its id, the row is sent. No match after a second look a minute later: then, and only then, retry. Anything else
  (the listing fails, several matches): mark the row `unknown` for a manual check in the console, never resend. Only a
  429 or 503 (`NOT_TAKEN` in `outbox.ts`: TEM said it did not take it) keeps the backoff of 1, 5, 15 and 60 minutes, at
  most 6 tries, never past `expires_at`; a 500, 502, 504 or 408 may come after TEM stored the mail and is settled like
  a timeout. A 401, 403 or 404 refuses the account, not the message: the run releases every held row untried and stops
  (`tem_auth`, `tem_quota`, `tem_path`). Any other 4xx fails at once. An answer without an id is already `permanent`.
- **The sender's last word (B5 review).** Right before each send `booking_notification_start(id, claim, subject,
  margin)` checks under the row's lock that the row is still queued under this claim with the margin left on the lease
  and no open attempt, and that a reminder's booking is still confirmed, unmoved and before its cut-off; it starts the
  attempt and stores the exact subject sent (`sent_subject`). A no releases the row untried. Settling matches that
  stored subject (bidi marks ignored), reads the list from 5 s before the attempt, and skips ids the database names
  through `booking_notification_owned` (`provider_id` plus `previous_provider_ids`). Polling skips the first minute
  after a send; the dashboard reads an accepted row older than 48 hours as "Gesendet".
- **Right to left survives Gmail (MAIL-2).** `features/email/templates/render.ts` puts `lang` and `dir` only on
  `<html>`, which Gmail drops. Every template sets them on the body's first wrapper too (the column `div`); a unit
  renders every e-mail in ar (`rtl`) and de/en (`ltr`).
- **Per-kind expiry** (ADR §12 table): `code` the hold's expiry; confirmations, requests, updates and owner rows
  `starts_at`; `reminder` `starts_at − 15 min`; cancellations and declines `ends_at`; `link_resend` 1 hour;
  `notify_email_code` 10 minutes; `calendar_stale` 24 hours; both e-mails of a withdrawal 7 days. "Zugestellt" is shown only when TEM says so.

## Manage tokens and codes

- **One secret, five subkeys.** `BOOKING_TOKEN_SECRET` (at least 32 bytes) → HKDF-SHA256, no salt, info
  `linkyo/bookings/<purpose>`, 32 bytes, for `manage`, `code`, `receipt`, `form` and `email` (`tokens.ts` `subkey`).
  The e-mail keys derive again per account (`account:<profile id>`) and `global` (`keys.ts`).
- **Token** `<id>.<mac>`: the id is the UUID's 16 bytes in base64url (22 characters), the mac base64url
  HMAC-SHA256(`manage` subkey, `id:token_version`) (43 characters). Never stored: the route reads `token_version` by
  id (`booking_token_version`), recomputes and compares in constant time, then calls `booking_for_manage`. An unknown
  id still computes a mac (equal timing). Raising `token_version` (a correction does) revokes every link and code.
- **Manage code**: 10 Crockford base32 characters, the first 50 bits of HMAC(`code` subkey, `id:token_version`);
  typed codes are normalised (case, spaces, hyphens; I and L read as 1, O as 0). Resolved through
  `booking_id_by_reference` (`LY-` + 6 Crockford characters). Five wrong codes per reference and IP key, or 20 wrong
  tokens per IP key, lock for an hour (`booking_limit_take`, 429 `Retry-After: 3600`).
- **Rotation.** While `BOOKING_TOKEN_SECRET_PREVIOUS` is set (30 days), every check computes under both secrets
  (`matchesAny`); new tokens are made under the current one. A previous secret shorter than 32 bytes or equal to the
  current one is ignored (and refused by the build guard).
- **The receipt** (`?receipt=`, 1 hour) authorises nothing: it lets a reload show the status and, until `full_until`,
  the full address. The manage token never enters an address. The form start (`formStart`) is a signed time; under
  3 seconds or missing it makes the booking `pending_code`, never a refusal.

## Calendar files (.ics)

- `lib/ics.ts` writes RFC 5545 by hand: CRLF line ends; every line folded at 75 octets without splitting a UTF-8
  character (`foldLine`, continuation lines start with a space); TEXT values escape `\`, `;`, `,` and line breaks
  (`\n`) and strip every other control character, so `\r\nATTENDEE:` in a name stays text; parameter values (`CN`)
  lose line breaks and double quotes and are always quoted; addresses are checked, never repaired.
- **`bookingInvite`** (ADR §13): `UID` = the booking's bare lowercase UUID, no host (nothing from `siteUrl()`, so a
  domain change never duplicates events); `METHOD:REQUEST` on create and every change, `METHOD:CANCEL` on cancel, with
  `STATUS:CANCELLED`; `SEQUENCE` = `bookings.sequence` (+1 on every move or cancel, the owner's and the visitor's;
  the deletion trigger's row carries `sequence + 1`); `DTSTAMP`, `DTSTART`, `DTEND` in **UTC** (`…Z`); `ORGANIZER` the
  booking sender (`BOOKING_EMAIL_FROM`) named "<Name> über Linkyo"; exactly one `ATTENDEE;PARTSTAT=ACCEPTED;RSVP=FALSE`
  per copy (the visitor in theirs, the creator's notification address in theirs); `VALARM` DISPLAY `-PT1H`.
- **UTC, not TZID.** The writer has no `TZID` parameter, and no `VTIMEZONE` beside an event (`buildCalendar` without
  events writes one for UTC, as a file needs a component). Keep it so: a `TZID` parameter needs a matching `VTIMEZONE`
  component in the same file (RFC 5545 §3.2.19). B7's **reader** of creators' busy calendars must handle both: `TZID`
  with a `VTIMEZONE` (the IANA name when present, else its offsets), Windows zone names through a table, floating and
  all-day dates (plan B7 item 2, "Risks").
- **The visitor's copy** carries the manage link and reference in `DESCRIPTION`; the creator's copy never does, only
  the dashboard link. Add-to-calendar links (Google, Outlook.com, Microsoft 365) carry title, time and place, never the
  manage link or reference. No e-mail carries an `.ics` link: the invite is attached. `POST /api/bookings/ics` (token
  in the body, `no-store`, only a confirmed booking) is the download; there is no GET.
- **The feed** (`/api/booking-feed/<token>`, next section): upcoming plus the last 30 days, `REFRESH-INTERVAL` and
  `X-PUBLISHED-TTL` PT1H, ETag and 304, `private, max-age=300`, rate limited; the token stored hashed and rotated
  (`booking_feed_rotate`, `BookingsClient.rotateFeed()`); names only with `feed_includes_names`; never an e-mail,
  phone, address or manage link. The busy-calendar reader drops events whose UID is one of the account's booking ids
  (the latest 5,000, any status, over or not).
- **When a busy calendar is read** (`booking_calendars_claim`): every 15 minutes and after a visitor's stale slot read,
  the longest unread first, a read that failed or took over 5 s counting as an hour younger, never for an account that
  is not active. `last_read_at` is the last attempt and only the claim writes it: it is the brake (one read a minute),
  the order, and how the claim knows that nobody tried for 6 hours. An owner's save that needs another read (bookings
  switched on; another zone or more days ahead than the copy was read for, `booking_calendars_outdated`, also from the
  trigger on `booking_services`) sets `reread`: due a minute after the last attempt. The claim takes it off, so a
  calendar that fails is never claimed twice in one run; never let a read or a failure set it. `calendarsDue` in
  `booking_availability` holds the same rule. The alert's 6 hours count from
  `greatest(coalesce(last_ok_at, created_at), reading_since)`.
- Tests: `lib/ics.test.ts` (folding, escaping, injection, REQUEST/CANCEL, a round trip through `parseCalendar`);
  `@real` specs parse captured invites (same UID, SEQUENCE 1 after a move, METHOD:CANCEL with SEQUENCE 2).

## Connected calendars and the feed (B7)

- **Two directions, no account link.** Out: the creator's private feed of their bookings, to subscribe to. In: busy
  times from at most three calendars of the creator, read through their secret iCal addresses. Google and Microsoft
  accounts are B9; until `calendarProviders()` returns one, no screen, help text or message may offer "Verbinden" for
  them (`messages.test.ts`, `calendar-providers.test.ts`, both dashboard specs).
- **Tables.** `connections` (one row per calendar: `label`, `host`, `url_hash`, `state` `new`, `ok`, `stale` or
  `broken`, `last_read_at` = last try, `last_ok_at` = last good read, `last_error`, the condition for the next request,
  the claim) and `booking_busy` (`span`, `all_day`; start and end only). No client reads either. The address is a Vault
  entry `calendar:<id>`; a trigger empties and renames it when the row goes, by removal or account deletion.
- **Never log or return** a calendar's address, the feed's token or its hash. Logs hold counts and codes, no host
  either: a host goes only to its owner (Optionen, the stale e-mail). `booking_calendars_claim` alone hands out an
  address, to the server; `booking_feed_rotate()` alone returns a token, once. `bookings-logs-real` greps the server
  log, `calendars.test.ts` and `calendar-fetch.test.ts` watch `console`.
- **One read** (`features/bookings/server/calendars.ts`): claim → `readCalendar` (`calendar-fetch.ts`: safe-fetch with 8
  MiB, 15 s and `If-None-Match` / `If-Modified-Since`, then `parseBusy`, at most 3 s) → `booking_calendar_store`,
  `_not_modified` or `_failed` under the same claim; a claim that was taken over writes nothing. Three callers: the job
  (`runCalendarJob`, every 15 minutes, 4 at a time), `scheduleCalendarRefresh` after a visitor's slot read, and
  `readOneForOwner` ("Neu lesen", the owner route's `calendarRead`, at most once a minute: 429 `tooSoon`).
- **A slot request never fetches.** `booking_availability` says `calendarsDue`; the refresh runs in `after()`. Keep it
  so: §24's 300 ms p95 rests on it (`slots/route.test.ts`, `bookings-load-real` with three calendars).
- **The parser** (`ical-import.ts`) blocks the thread, so it runs only in these reads, never in a slot request. What it
  reads of RFC 5545 stands at its top; an RRULE part outside that list blocks the first date only and is counted as
  `unsupported`. It drops the account's own bookings by UID. A new error code goes into `booking_calendar_failed`, the
  type `CalendarError` on both sides (`calendar-fetch.ts`, `features/app/bookings/types.ts`) and
  `app.bookings.options.calendars.errors`.
- **Two ages.** 30 minutes without a good read (`calendar_stale_minutes`): the note in Optionen, and with
  `busy_stale = 'closed'` no time at all on the account; `open` (the default) goes on with the last copy. 6 hours
  (`calendar_alert_hours`): one `calendar_stale` e-mail per calendar and Berlin day, through the outbox.
- **All-day events** are stored with `all_day` and left out where times are judged while `busy_all_day` is off, so the
  switch needs no new read.
- **The feed** (`app/api/booking-feed/[token]/route.ts`, `feed.ts`): GET and HEAD only; 404 without a body for a wrong,
  replaced or ended token and while bookings are off. `buildFeed` gives service and first name only with
  `feed_includes_names`, else the word for a booking in the owner's language. The dashboard shows the address once,
  right after `rotateFeed()`; `stopFeed()` ends it.
- **A header of `next.config.ts` beats a route's own.** `headers()` sets the site's `Referrer-Policy` for every address,
  and the feed's own `no-referrer` never reached the browser until a later rule there named it. A unit of the route
  cannot see this: hold such a header in `csp.test.ts` and read it over HTTP in an `@real` spec.
- **Tests without the internet.** With `BOOKING_CALENDAR_TEST_PORT` the server reads every calendar address from
  `127.0.0.1` on that port (ignored while `VERCEL` or `VERCEL_ENV` is set). `e2e/mocks/calendar.handler.mjs` is the
  stand-in (serve, status, hold, count, one name per test), `e2e/calendars.ts` its helpers (`mockCalendar`,
  `berlinEvent`, `allDayEvent`). The provider files in `__fixtures__/ical/` are synthetic until a person exports real
  ones (plan B7 item 5).
- **The demo** (`demo-client.ts`) invents a week of busy times and reads nothing; a host containing "fail" answers once
  and then stops, which is how the specs reach the stale note. It keeps no address.

## Abuse guards

- **Every visitor route** goes through `visitorCall`/`visitorPost` (`guard.ts`), in order: off → 404 without a body;
  a POST from another origin (`Sec-Fetch-Site`, `Origin`) → 403; the burst brake per address and instance
  (`ROUTE_LIMITS`, e.g. create 10 in 10 minutes, slots 20 a minute) → 429; no secret → 503 `unavailable`; the blocked-IP
  list → 403; a body over `MAX_BODY` 4096 bytes → 413, not JSON or a form → 400. Server actions use `actionPost` with
  the same checks. The honeypot field is `homepage` (filled → 400 before the database is asked).
- **The brake is per instance only (RATE-1).** Every limit that must hold across Vercel instances is in Postgres
  (`booking_limits`, `booking_limit()`): per IP key and account (5 a day), per IP key across Linkyo (15), per e-mail and
  account (3 upcoming), per account (100 a day), open holds per IP key and account (3) and per account (5), e-mails per
  address across Linkyo (10 a day), owner e-mails (20 a day, 5 for accounts younger than 7 days), resends per booking
  (3 a day), link resends, manage-code tries. **A new limit goes into SQL**, mirrored in `limits.ts`, never only into
  the brake. Over most thresholds a booking escalates to `pending_code` (the visitor proves the mailbox) instead of
  being refused.
- **Keys.** The IP key is `bookingIpKey` (IPv4 whole, IPv6 by /64, hashed with the daily Berlin salt); the database
  never sees an address. E-mail keys normalise first (`normalise.ts`: lower case, trim, `+tag` off, Gmail dots and
  `googlemail.com`), then HMAC under the account's or the global subkey.
- **No relay for phishing.** Creator texts in visitor e-mails pass `stripLinks` (`strip-links.ts`, "[Link entfernt]"
  in de/en/ar; what was agreed for a paid appointment is the exception, see below); the only creator address allowed is a video link that passes `checkVideoLink` (`video-link.ts`: https,
  no user info, no IP host, no port, ≤ 200 characters, not a Linkyo host). Visitor-typed text never goes into a
  visitor e-mail except their own name with URLs removed.
- **Squatting.** At most 5 `pending_code` holds per account at once; "Mehr Zeit" works once.
- **The withdrawal form is the exception** (`actionPost(headers, "revoke", form, { unbraked })`): blocked addresses may send it,
  it has no honeypot, and a form with a personal link or something that may be a booking number (`mayNameReference`) neither
  counts in the brake nor is held back by it. What fits no booking surely is counted by `booking_withdraw` alone.

## Paid appointments and the withdrawal ([ADR 0143](../../../docs/DECISIONS/0143-withdrawal-for-appointments.md))

- **What is offered.** Prices are `fixed` or `free` (`from` and `on_request` are refused on saving; one that is stored already
  may be sent back unchanged and is not bookable). A paid option is in `booking_offer_for` only while the legal notice has a
  telephone number (`legal_has_phone`) and `payment_note` is filled in. `my_bookings_state()` says `paid: { open, reason }`, and
  the gate's reasons `phone`, `payment` and `stopped`; `paid-note.tsx` and `to-missing.ts` lead to what is missing.
- **The right.** `booking_services.withdrawal`: `standard`, `leisure`, `urgent`; the offer turns `urgent` into `standard` on every
  place that is no visit. The choice stands in the service sheet once an option has a price; `EXCEPTION_LAW` is read by
  `app/[locale]/app/(shell)/bookings/services/page.tsx` and handed down as a prop: importing `visitor-withdrawal.ts` from a
  client file would put the law's texts into the browser.
- **Seen is agreed.** Each paid option carries `agreed`, a digest SQL makes of everything the page shows of it. The form sends it
  back; `booking_create` answers `linkyo:changed` (409 `changed`) when it differs, and step 3 comes back with everything typed and
  an empty box. **What the page shows of a paid option and the digest does not cover goes into the digest**, in
  `booking_offer_for`, in the same change. The words of the early start are drawn on the server and stored as they were read.
- **Step 3** (`visitor/contract.tsx`): right, contract, box, order, button, in this order, all server HTML; the island has only the
  box and its error. Enter sends a free appointment and nothing that costs (`island/details.tsx` and the form's first button
  without JavaScript).
- **`booking_agreements`** is written by `booking_create` before the first e-mail, also for a hold; the trigger
  `booking_agreement_follows` adds the day of the contract and the end of the right when the booking is confirmed, and follows a
  move and a corrected address. The snapshot carries it as `agreement`, so a resent confirmation is whole again. A move keeps
  the agreed service, price and minutes (`linkyo:option` for the visitor, `linkyo:agreed` for the creator). Until when the
  visitor may move or cancel is asked of `booking_cutoff_minutes(booking, account)` alone: the agreed time, else the setting.
- **The end of the right** is stored as the first moment after it. People read the last day: `lastWithdrawDay()`
  (`withdraw-until.ts`), in e-mails, dashboard and CSV alike.
- **`booking_withdraw(jsonb)`** takes the time first, then reads. Sure is the personal link, or one booking number with the
  booking's own address; only then may it cancel. Its key and hash make a repeat answer as the first time. It answers what the
  visitor may read and nothing about whether something was found. `withdraw.ts` asks again on 55P03 and 40P01 and reads page names
  in an address (`handleIn`), also on the site's own host, which SQL does not know (`creator_handle`). Whether
  `withdrawUnknownDay` applies follows from the form's own page name, never from what was found, and an `outcome` of `recorded`
  blocks no later declaration (`revocable()` and `agreementBlocks` offer the form again while the appointment stands). Wrong numbers
  are counted per connection and address, never per address alone: anybody can type somebody else's.
- **No answer is not a no** (`unsent()` in `manage/model.ts`): what may have arrived says `unsure`, what changed nothing `failed`;
  every screen with a form draws `Messages` and gets back what was typed or chosen, and a link that could not be opened has a
  button that tries it again.
- **The form** needs no JavaScript: `/<lang>/termin?widerruf=<username>`; a POST with `op=revoke` opens it filled in from a link, a
  dead link gives the empty form. Its links: `[data-booking-revoke]` on the booking page, `[data-revoke-link]` in the creator's
  footer (`creatorFooterLinks`, while `public_page_extras()` says `withdraw`), on a paused page, on "Dein Termin" and at the foot of
  `/termin`. A creator page without paid appointments renders byte for byte as before.
- **Two e-mails**, `withdrawal` to the visitor and `owner_withdrawal` to the creator (or to Linkyo's contact address, where the
  declaration names nobody), are made from their snapshot (`templates/booking-agreement.ts`, `outbox.ts`): no manage link, no
  code, no link out of what was typed (`stripLinks`, but for a page of ours; the one to Linkyo holds every word).
- **To the letter** (`toTheLetter`): title, place, description, terms and words on paying of what was agreed. `stripLinks` would
  take words out of a contract; `unlinked` (`render.ts`) puts a mark after each dot and colon, which the HTML turns into an
  element and the text drops, so an address is no link and what is copied is exact. Never put such words into a subject or a
  calendar entry: there they go through `plain`.
- **One rule for an e-mail address**: `email-rule.ts` (`EMAIL`), and the same characters in SQL; `email-rule.test.ts` compares them.
- **What a deletion leaves:** visitor's, creator's and the nightly one leave both tables; a deleted account takes the visitors'
  names and addresses out of them. A new column with something personal joins `booking_profile_deleted` and `booking_purge`.
- **The other withdrawal** is `/widerruf`: contracts with Linkyo (skill `linkyo-payments`). They share no table, no route and no
  words; `/widerruf` only leads whoever booked an appointment to this one.
- **Tests:** `bookings_withdrawal.test.sql`, `visitor-withdrawal.test.ts` (the law's words), `withdraw.test.ts`,
  `manage/actions.test.ts`, `booking-withdrawal.test.ts` (the e-mails), `booking-withdraw-app` (`@real`), and the paid cases in
  `bookings-http-real`, `bookings-mail-real`, `bookings-dashboard-real-app`.

## The flag, the build guard and SA-7

- **Flag.** `readBookings(value) = value === "1"` in demo and real builds alike (`lib/flags.ts`). Routes exist only
  with `bookingRoutesOn()` = real accounts and the flag. `siteState().bookings` (pricing, help, site lines) is true only
  with real accounts, the flag and the migrations present (`migration.ts` asks `public_page_extras('-')` for its word
  `withdraw` and `booking_job_fresh`, caches a hit for 5 minutes and a miss for 1). Static pages keep the answer of their build:
  build with real accounts while the database has this tree's migrations, and never on top of an older `.next`. Without the flag `/<name>/termin` is still rewritten to `/b/<key>`, which answers a
  renamed project's 308 or the creator page's 404; the flow's server action answers nothing.
- **Build guard** (`features/bookings/build-guard.ts`, relative imports only): with the flag on it refuses a production
  build (`VERCEL_ENV=production` or `LAUNCH=1`) without real accounts ("Buchungen brauchen echte Konten"), and with real
  accounts it needs a sending transport (`tem`, or `capture` off Vercel and outside production; `console` never),
  `SUPABASE_SECRET_KEY`, `BOOKING_TOKEN_SECRET` (≥ 32 bytes), `MAINTENANCE_SECRET`, `AI_IP_SALT_SECRET`,
  `BOOKING_EMAIL_FROM`, and `SCW_*` for production with `tem`. Every variable it reads is in `turbo.json`.
- **pg_cron's secret.** Vault's `worker_secret` holds `BOOKING_WORKER_SECRET`, which only `/api/maintenance/bookings`
  and `/api/maintenance/booking-calendars` accept (beside `MAINTENANCE_SECRET`): `pg_net` keeps each request with its
  header in tables of schema `net`, so the secret it sends must open nothing else. `bookingsMigrated` needs both
  `public_page_extras` with `withdraw` and `booking_job_fresh`. The build guard does not ask for `BOOKING_WORKER_SECRET`: without it a flag
  build passes, and pg_cron gets a 404 and sends nothing.
- **Rehearsal while the flag is off (ADR 0128).** With real accounts and `BOOKING_WORKER_SECRET`, and only that secret,
  both job routes answer 202 and `rehearseJob()` writes one heartbeat (`booking_heartbeat_beat`) and one log line
  (`bookings_rehearsal`). It claims, sends, polls, reads and compares nothing. The bookings heartbeat is good only when
  e-mails could go out (transport `tem`, any off Vercel, and `bookingSecrets()`); the calendars' one always is.
  Everybody else gets the 404 without a body, as in the demo. The owner sees it on the System card (O.7d), which is
  the green heartbeat go-live waits for (ADR 0110 §26 step 7). Never give the rehearsal real work.
- **SA-7 (production shape).** `e2e/production-shape.spec.ts` `BOOKINGS_ABSENT` lists every booking route (404 with no
  body; the owner route and the feed too; the two job routes have rows of their own) plus the manage page, the example
  flows and their slots route, the dashboard panes and the example pages' links. The flow's pages (`/<name>/termin`,
  `/b/<name>`) cannot be rows: they read the creator's page first and answer 500 without a database;
  `bookings-http-real.spec.ts` ("bookings off") proves them on the local stack. `check-production-shape-forced.mjs`
  first proves the guard stops a flag build without accounts, then forces the flags and expects every row but the build
  check to fail. A phase that ships something behind the flag adds its rows and updates the count in skill
  `linkyo-qa-release`.

## The website's lines and the launch check (plan B8)

- **Lines of the site**, each only with `siteState().bookings`, none written as "coming": `pricing.free.lines.bookings`
  (`features/marketing/pricing.ts`), the group `terminbuchung` on `/funktionen` (`featureGroups()` in
  `features/marketing/pages/feature-points.ts`), the help group `bookings` (`features/help/articles.ts`; `erinnerungen`
  follows `bookingReminders`), the gallery's category (`bookable`, `app/[locale]/templates/page.tsx`). Sitemap and
  JSON-LD say nothing of bookings, on or off. These pages are **static**: a flag or a migration shows after a redeploy
  without the build cache. Never show a group's heading, a prop or a word while the switch is off.
- **A help article that says something new** names its screen's words exactly and its numbers from `limits.ts`
  (`features/help/search.test.ts` compares both). A dashboard pane's "?" is `HELP_FOR` in `features/app/routes.ts`; an
  article with a switch also goes into `HELP_REQUIRES` there.
- **`scripts/check-bookings-live.mjs`** (O.7f; `docs/SUPABASE_SETUP.md`, "The launch check") only reads. It derives what
  the project must have from `supabase/migrations`, so a new migration needs no change in it, with two conditions: a
  function body is dollar-quoted, and a changed signature drops the old one. A missing file is "out of order" once a later
  one is there, except one that only creates new names (`independentFiles`): "independent, any time after …". It reads
  Vault's names only, never prints a key and never takes one as an argument. What a text still lacks is `legalSupply()`: a text that arrives
  clears its line by itself. `newestAvv()` reads the newest version of the contract in this checkout; the database's newest and the one `/de/avv` and `/de/agb` name must be the same; before that version's day it says "waiting", as while `team_settings.bookings_stopped` is on. Written is not published: `LEGAL_TEXTS` are read on the live pages too (inside `<main>`, not
  the menu), and "ready" needs both. Proof: `check-bookings-live.test.ts`,
  `e2e/launch-bookings-real.spec.ts` (the local stack), `e2e/launch-check.spec.ts` (a demo build fails it).

## The team's side (plan B8)

- **Database:** `20261225100000_booking_team.sql`. Reads mask the visitor in SQL; `admin_booking_contact` is the only
  function that gives name, address and number in clear. `admin_booking_contact`, `admin_booking_cancel`,
  `admin_booking_find` and `admin_bookings_cancel_future` call `perform public.require_step_up(true);` right after
  `require_permission('bookings.manage')`; `admin_booking_resend` asks for no code. Never add a field to an answer that
  no screen shows.
- **Locks** as everywhere here: the profile's key share, the settings, then the booking. A stop is judged only after
  those locks are held.
- **Many at once:** `booking_notify_cancelled()` writes the visitors' e-mails of an account that goes, or of a mass
  cancellation, in one statement. Its rows must equal what `booking_snapshot()` makes for one booking (pgTAP compares
  them byte for byte), so a new key goes into both. The job claims by `due_at`, then `created_at`: they are written
  soonest appointment first, a microsecond apart. Some hundred go out in a run, so promise nobody a number of minutes.
- **Route:** `POST /api/admin/bookings` (`features/admin/bookings/{contract,server}.ts`); after the answer it sends the
  rows named by the function, and a failure there is one log line, never a failed answer. A resend while the e-mail
  before is still on its way answers 200, sends nothing more and does not count against the 3 a day.
- **The creator hears of it.** After `cancelFuture` cancelled something, the route sends one e-mail to the creator in the
  account's language (`features/admin/bookings/creator-mail.ts`, template `bookings-cancelled`): how many, the newest
  decision in force that stopped the account, the page or the bookings with its date, ground and reason, how to get a copy,
  how to object. The answer says `creatorMailed` (left out when nothing was cancelled; null where the
  answer or the mail service's got lost, `mayHaveGone()` in `features/email/types.ts`), the console's toast says it too, asks
  the member to write where it did not go out, and stays until it is closed unless the creator heard. It is tried once and
  never fails the cancellation.
- **Console:** `features/admin/bookings/**`; the skill `linkyo-team-console` has the place. Whether a page takes bookings
  is `intakeOf()` (`types.ts`): switched on is not enough, a stopped account takes none. A booking's screen is on the
  creator's clock and names it where the member's differs; the lists of the place are on the member's.
- **Reports:** the pseudo-target `profile.bookings` (`BOOKINGS_TARGET` in `features/moderation/types.ts`); a report counts
  as one about bookings when its address ends in `/termin` (`isBookingReport`), with or without `https://`.
- **End to end:** `e2e/admin-bookings-app.spec.ts` (the demo, with bookings on; without them B16 says that nothing shows),
  `e2e/bookings-admin-real-app.spec.ts` (`@real`), `e2e/admin-bookings-global-real.spec.ts` (`@global`, the second step a
  must); their steps are in `e2e/admin-bookings.ts` and `e2e/admin-bookings-real.ts`.

## Local stack and tests

```bash
dockerd > /tmp/dockerd.log 2>&1 &            # cloud sessions; wait until `docker info` works
flock /tmp/linkyo-db.lock -c 'pnpm db:start'
flock /tmp/linkyo-db.lock -c 'pnpm db:reset'  # every migration from scratch
flock /tmp/linkyo-db.lock -c 'pnpm db:test'   # pgTAP, bookings.test.sql included
flock /tmp/linkyo-db.lock -c 'pnpm db:lint'
flock /tmp/linkyo-db.lock -c 'pnpm db:types'  # after any signature change; commit database.types.ts
node apps/web/scripts/check-zone-parity.mjs
LINKYO_LOCAL_DB=1 pnpm --filter @linkyo/web exec vitest run src/features/bookings/slots-sql.test.ts
cd apps/web && pnpm exec vitest run src/features/bookings src/features/app/bookings src/app/api/bookings \
  src/lib/ics.test.ts src/messages/booking-words.test.ts
(cd packages/blocks && pnpm exec vitest run test/booking.test.ts)
flock /tmp/linkyo-db.lock -c 'pnpm db:stop'   # and stop the dockerd you started
```

- **The `@real` booking specs** need a build with the flag and real accounts, and the runner shares the server's
  environment (it signs form starts with the secret). CI's `real-e2e-bookings` job is the template:
  `NEXT_PUBLIC_BOOKINGS=1`, `NEXT_PUBLIC_PAYMENTS=test`, `NEXT_PUBLIC_MANUAL_PUBLISHING=1`, `BOOKING_TOKEN_SECRET` (any
  ≥ 32 bytes), `BOOKING_EMAIL_FROM=termine@linkyo.test`, `MAINTENANCE_SECRET=local-maint`,
  `AI_IP_SALT_SECRET=local-test`, `EMAIL_TRANSPORT=capture`, `EMAIL_CAPTURE_DIR`, for the calendars `E2E_MOCKS=1` with
  `MOCK_CALENDAR_PORT` and `BOOKING_CALENDAR_TEST_PORT` on one port (54396 in CI), the local stack's URL and keys
  (`supabase status -o env`), then `E2E_SUPABASE=1 playwright test e2e/bookings- e2e/booking-flow-app
  e2e/booking-manage-app e2e/booking-withdraw-app e2e/booking-action-real --grep @real --project desktop`, then
  `e2e/booking-flow-app e2e/booking-manage-app e2e/booking-withdraw-app e2e/bookings-setup-real-app
  e2e/bookings-calendars-real-app e2e/bookings-site-real-app --grep @real --project mobile`, and
  `e2e/booking-block` `e2e/booking-examples-app` (flag only, no stack) on both projects. Wrap every `@real` run in the
  same `flock`. `--grep @real` drops any test without the tag, silently: every test of a `*-real*.spec.ts` carries it in
  its own title or a describe's (`src/lib/real-spec-tags.test.ts` fails otherwise). The demo specs of the dashboard
  (`bookings-setup-app`, `bookings-dashboard-app`, `bookings-calendars-app`, `console-theme-app`, `palette-app`, and
  `dashboard-polish --grep "Buchungen \(|G\.3: every /app address"`) need a flag-on build without the stack: CI's
  `e2e-bookings` job.
- **Specs:** `bookings-db-real` (two connections: tick vs decision, 55P03, deletion vs a held settings row),
  `bookings-http-real` (the routes over HTTP, 20 parallel POSTs, flag off), `bookings-load-real` (slots p95, also with
  three calendars), `bookings-logs-real` (no token, code or address in the log, no calendar's address either),
  `bookings-calendars-real` (busy times, conditional reads, the feed, the stale alert), `bookings-calendars-app` and
  `-real-app` (Optionen › Kalender, the week view), `bookings-sa8-real` (only with `E2E_SA8=1` on a database reset to
  `20261207100000`), `booking-flow-app` (35 `@real` tests: taps, widths, no JS, keyboard), `booking-manage-app`, `booking-withdraw-app` (17 `@real`
  tests: step 3 with a price, the changed offer, "Vertrag widerrufen" with and without JavaScript, from a link and from none),
  `bookings-mail-real` (the contract and both e-mails of a withdrawal, read back),
  `booking-action-real`, `booking-block`, `booking-examples-app`, `bookings-dashboard-app` and `-real-app`,
  `bookings-setup-app` and `-real-app`. The real publishing run leaves a report row: `db:reset` before `db:test`.
- Playwright: `unset ANTHROPIC_BASE_URL PW_REUSE_SERVER`, `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`, `--trace off`;
  never `page.unroute` the last route in these specs (flip a flag and use RegExp matchers).

## The opening line (programme D4.3)

- It shows only with the owner's yes (`hours_are_opening`), a studio, and a visible booking block with "Zeiten zeigen"; without
  the block `booking_hours_for` hands out no `opening` at all. It never stands in cached HTML: the page holds the resting words, its
  own script writes the state.
- `opening` is 14 real days in the studio's zone. Whatever new thing closes or opens a day (a holiday, an override, time off)
  belongs in `booking_opening_days`, with a case in `bookings.test.sql`; the slot engine and this function must agree.
- **A save that changes those days drops the page's cached copy:** in `real-client.ts` it goes through `saveOpening()`
  (settings: only the keys in `OPENING_SETTINGS`). Forget it and the first visitor still reads "Jetzt geöffnet" on a day off.
- Without a Bundesland, and outside Germany, no holiday closes a day; `features/app/bookings/opening-note.tsx` says so beside the
  question.
- Tests: `opening.test.ts` (the script against a fake page), `e2e/booking-block.spec.ts` (needs a build with bookings),
  `e2e/creator-live-real.spec.ts` (local stack).

## Demo and real BookingsClient

- Every Buchungen screen, Home's card, the setup sheet and the editor's booking fields talk only to `BookingsClient`
  (`features/app/bookings/types.ts`), loaded lazily by `loadBookingsClient(lang)` (`client.ts`): the demo's when
  Supabase is off or the account is a demo, else `realClient`.
- **Demo** (`demo-client.ts`): the database's rules on a sample in `localStorage` key `linkyo.demoBookings.<account>`,
  the same `slotEngine`, nothing leaves the browser, every e-mail reads "Wartet"; the gate reads the store's legal
  notice and pause. `startEmptyDemo` starts an empty one (the welcome flow's bookings choice).
- **Real** (`real-client.ts`): the account's own functions as the user; add, move, cancel, decide, resend and the
  notification address through `POST /api/bookings/owner`. `read.ts` reads every database answer field by field.
- **Home and Stats (ADR 0135).** `home/booking-home.tsx` (lazy) gives Home its step, "Nächste Buchungen" (under an open step)
  and, for the notice slot, the request that lapses within two hours: `lapsing.ts`, from `my_bookings('requests')`, read once per
  state and only while the state counts a request. It reads the shared store (`live.ts`), so an answer given in Buchungen is on
  Home at once. `stats-panel.tsx` (lazy, in Stats) sets `client.stats(from, to)` (`my_booking_stats`) beside the page's clicks on
  "Termin buchen": counts, no percentage. "Nicht erschienen" is missing there, because that function counts it over all
  bookings and the rest over visitors' bookings only.
- **Cancel** goes through `cancel.ts` `cancelBooking` in both modes: one request per client and booking at a time, and
  a lost or refused answer settled by reading the booking. The owner route takes no key for a cancel (a body with one
  is 400): `booking_owner_cancel` answers `state` (409) for a booking no longer live and writes no second e-mail.
- **Reminders** are offered (Optionen) and listed (the detail) only while `siteState().bookingReminders` is true, read
  by the place's layout at request time; the demo has no job, so it never offers them.
- A new capability goes into the interface, both clients and `demo-client.test.ts`; no screen branches on `mode`
  for behaviour.

## Checklists

**A new field** (a setting, a place, service or option column, or a booking column)

1. A new migration (timestamp after the newest): the column with its check, column grants (exclude it from
   `authenticated` if it is a secret or a hash), and every function that reads or writes it copied whole
   (`booking_settings_save` refuses unknown patch keys; the offer `booking_offer_for`, `booking_availability`,
   `my_bookings_state`, `my_booking`, `my_booking_export` as needed). Personal data: clear it in `booking_forget`,
   `booking_purge` and `booking_visitor_forget`. Rollback header.
2. pgTAP in `bookings.test.sql` (owner, visitor, other customer); `db:reset`, `db:test`, `db:lint`, `db:types`.
3. `features/app/bookings/types.ts`, `read.ts`, `real-client.ts`, `demo-client.ts`; the pane or sheet; a number goes
   into `limits.ts` and `booking_limit()` together (`limits.test.ts`).
4. If visitors see it: `@linkyo/blocks/booking` readers, the flow (`visitor/`), the invite or e-mail through
   `stripLinks`; if it is exported, through `csvCell` (`lib/csv.ts`), its column in `CSV_COLUMNS` (`agenda.ts`, at the
   end) and in `e2e/bookings-dashboard.ts`. "Meine Daten exportieren" takes what the client answers; something the client
   does not read yet goes into `kept()` (`account-export.test.ts`).
5. Words in de, en and ar; SA-2 to SA-4 on the screen; `/app` first load within its budget.

**A new place kind** (beside `studio`, `visit`, `video`, `phone`)

1. SQL: `place_kind_known` on `bookings` and the kind check on `booking_places` (new migration), the offer and the
   snapshot, travel only for `visit`-like kinds; pgTAP.
2. `PLACE_KINDS` in `packages/blocks/src/booking.ts` and `features/app/bookings/types.ts`; `block-text.ts`
   (`places.<kind>`), the block's icon (`booking-parts.tsx`), `import-rows.ts`, `examples.ts`, `sample-offer.ts`.
3. The flow (`visitor/flow.ts`, `flow-view.tsx`, the zone line rules), the invite's `LOCATION` words
   (`server/invite.ts`, `booking.ics.*`), the dashboard's place sheet, setup sheet and add sheet, `demo-client.ts`.
4. Messages in de, en and ar (`booking.block.places.*` and the dashboard's), privacy review if it shares data.

**A new language string**

1. The key in `src/messages/de.json`, `en.json` and `ar.json` under `booking.*` (visitor) or `app.bookings.*`
   (dashboard); `messages/parity.test.ts` and `booking-words.test.ts` (no string equal to a checkout string; Arabic
   tanween "ًا" only) must pass.
2. Words follow ADR §1's table: Termin (one appointment), Buchungen (the place), "Termin buchen" / "Book an
   appointment" / "احجز موعدًا"; "Termine" alone means tour dates; name the person by their name, never a role noun.
3. A legal word (a button's obligation to pay, the notice, what "Akzeptieren" says): the owner releases it (ADR 0142); no
   mark in the message.
4. Island words reach the island as props from the server (the island's 12 KB budget); the flow's `?lang=` decides
   the visitor's language, `owner_locale` the creator's e-mails.

**A new route**

1. Under `app/api/bookings/` with `visitorCall`/`visitorPost` (a `ROUTE_LIMITS` entry), `failSafe`,
   `databaseRefusal`, `noStore`; 404 via `absent()` while `bookingRoutesOn()` is false; POST for anything that changes
   or reveals a booking, tokens and keys in the body only; a GET handler that answers 405 where the method is wrong.
2. **Never another static segment beside `[username]`** without reserving the name: `manage`, `ics` and `owner` are
   static routes today and none is in `RESERVED_USERNAMES`, so a creator with one of those names cannot book through the
   island's JSON route (open risk; reserving needs the owner's hosted count first, as O.7a). Prefer a segment no name
   can take, or a folder beside `/api/bookings/`, as the feed has (`/api/booking-feed/<token>`: "feed" is a free name).
3. `app/api/bookings/routes.test.ts` (stubbed database, every answer of ADR §5's map), an `@real` case in
   `bookings-http-real.spec.ts`, a row in `production-shape.spec.ts` `BOOKINGS_ABSENT` and the forced run's count.
4. A page: add it to `BOOKING_CSP_SOURCES` (`next.config.ts`; `csp.test.ts` checks the rules and their order),
   `noindex`, `no-store`, `Referrer-Policy: strict-origin` (not `no-referrer`: browsers then send `Origin: null` and
   Next.js refuses the server action), and `BOOKING_PAGES` in `check-route-budgets.mjs`.

**Height on step 2** (a line, a row or a taller control above the times)

1. §8's acceptance: with Chili's fixture (place and duration rows) the first time ends inside a 360 × 640 screen
   without scrolling; `booking-flow-app`'s "Chili at 360×640" `@real` test checks it on the phone project, a coarse
   pointer. It ends at about 634 px today: 6 px to spare. A price brings the line on how to pay above it (§ 312j (1) BGB);
   the test takes that line's height off.
2. A control that must reach 44 px on touch inside a scrolling row (the place and duration choices) stays drawn at
   40 px and reaches 44 px with a `::before` that the row trims at its edge (`ChoiceRow` in `visitor/parts.tsx`);
   drawn 44 px high, the two rows had put Chili's first time 1.7 px below the screen. `booking-examples-app`'s rings
   test measures where a finger lands (after the pages' cross-fade).

**A new version of the contract** (`/avv` and the AGB part "Terminbuchung", one version for both; ADR 0142)

1. The text: a builder for the new version in `features/legal/avv.ts` and `booking-terms.ts` beside the old ones, which stay
   word for word; the version (its day, `YYYY-MM-DD`) at the end of `AVV_VERSIONS`, `AVV_NEWEST`, and the hash in
   `avv.test.ts`. What it says of periods, recipients and numbers is true in the code (`texts.test.ts`).
2. The short points in `app.bookings.options.dpa.points.*` in de, en and ar, if what they sum up changed.
3. A migration with the row in `booking_dpa_versions` (`on conflict do nothing`), its entry and go-live step in
   `docs/SUPABASE_SETUP.md` (only once the page answers on the live site), pgTAP beside `booking_release.test.sql`. Specs and
   fixtures take `AVV_NEWEST`, never a date.
4. An e-mail to every account that uses bookings, 30 days before another company gets data. The earlier version counts 30
   more days from the new one's `published_at` (`booking_dpa_until`); the dashboard shows "Neue Fassung …" by itself.
5. `/avv/<old version>` stays; the launch check compares the newest of the database, the checkout and the live pages.
6. Both texts keep an address per version, `/avv/<version>` and `/agb/terminbuchung/<version>` (`avvHref`,
   `bookingTermsHref`); `DpaTerms` links those of the version it shows.
7. Renaming a version before it is on the site: `avv-versions.ts`, `avv.ts`, `booking-terms.ts`, the hash in `avv.test.ts`, the
   migration's name and row, its pgTAP file, `check-bookings-live.test.ts` and the two documents that name its addresses
   (`docs/SUPABASE_SETUP.md`, `docs/PROGRAMME.md`).

## Open items (B8)

- `docs/SUPABASE_SETUP.md` lists the booking migrations as entries 20 to 26, 30, 32 and 38 to 41, go-live steps 9 to 15,
  19, 21 and 27 to 30 (O.7b's window, pending); steps 13 to 15 and 27 to 30 come before `NEXT_PUBLIC_BOOKINGS=1`.
- `booking_owner_resend` (`20261222100000_booking_send_review.sql`) sends a lapsed request's "declined" e-mail without the
  reason, so it reads as a refusal by the creator; the team's resend gives it (plan B8). To fix with the next change there.
- When the team cancels a creator's future bookings, the entries in the creator's own calendar stay.
- B7: real provider exports for the fixtures (plan B7 item 5); the feed has not been subscribed to from a real calendar
  app; removed calendars leave emptied Vault entries (`calendar-removed:<id>`; empty, harmless, no job removes them);
  one run of the job reads about 50 calendars at 2 s each.
- `manage`, `ics` and `owner` usernames unreserved (above); without JavaScript a failing flow render is a 500 with an empty
  page; step 3's island is the one near its limit (12 KB; `check-route-budgets.mjs` prints all of them).
- What bookings add to Home comes after its first load, in a place Home holds for it (`features/app/home/booking-places.ts`,
  ADR 0137). A change that grows `/[locale]/app`'s first load past its ratchet needs a measured raise in ADR 0110 §24 first.
- The real-send check through TEM (`text/calendar; method=REQUEST`, From name, Reply-To) waits for O.3.

## Acceptance for a change here

- `pnpm lint`, `pnpm typecheck`, `pnpm test`; after SQL: `db:reset`, `db:test`, `db:lint`, `db:types` (committed),
  `check-zone-parity.mjs` and the property test when a slot rule or zone changes.
- Builds with the flag off (the production shape green) and on (real accounts against the local stack, the `@real`
  booking specs on desktop and mobile); `node scripts/check-route-budgets.mjs` on a fresh build.
- de, en and ar (Arabic mirrored, Latin digits, Gregorian calendar), phone first, WCAG 2.2 AA, reduced motion, no
  shadows, no underlines, tokens only; the dashboard in the console palette, the flow in the creator's tone.
- A merge note and a Verified entry in ADR 0110 with real numbers, and the plan item's "Built" note in
  `docs/PROGRAMME.md`; then skill `linkyo-qa-release`.
