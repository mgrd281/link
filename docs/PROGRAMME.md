# Programme 2027: appointments, redesign, hardening

Third draft of 2026-12-19. It replaces the first draft after the engineering and design critiques and the revised
[ADR 0110](DECISIONS/0110-appointments.md) ("Buchungen", proposed, in its third draft), and the second draft after both
critics checked it again. The earlier drafts and the critiques were working papers and are not in the repository; the
change logs at the end map every critique item to the place that answers it. Paths are relative to `apps/web/src`
unless they start with `apps/`, `packages/`, `supabase/`, `docs/` or `e2e/` (which is `apps/web/e2e`). Line numbers
were checked on this branch (`db37c9a`) and are given with the symbol they point at, because several have drifted since
the audits.

## How to read this plan

- **Every merge ships.** Production (https://link-web-one.vercel.app, Vercel Hobby) is built from the default branch.
  It has no delivering e-mail transport and no `CRON_SECRET`, and its Supabase project has only migrations 1–13
  (`20261119100000_core.sql` … `20261125100000_page_stats.sql`); 14–19 (`reports` … `event_feeds`) and every new one
  wait for the founder. Today production is a demo deployment: everything account-dependent stays off
  (`lib/flags.ts:5`). *Correction of 2026-12-21 (live check of phase one, SA-7 below):* production does carry its
  Supabase settings (the hosted project's URL and publishable key reach the client, `/app` asks for a real sign-in), so
  its code runs with real accounts; what stays off are the features behind their flags and migrations. Three rules
  follow and hold in every phase:
  1. **Off until live.** A feature that needs a backend production lacks ships behind a flag that is off by default
     (bookings: `NEXT_PUBLIC_BOOKINGS`, read as `value === "1"` in demo and real mode alike), with a build guard that
     refuses a real build that cannot really work (`next.config.ts:19-33` `BUILD_GUARDS`). Local, CI and preview builds
     set the flag; production gets it only through the owner's go-live steps (phase O).
  2. **No dummy controls.** Where a feature depends on a migration or on mail, the code checks for it
     (`missingInDatabase()`, `lib/supabase/missing.ts:10`; `emailDelivers()`, `features/email/send.ts:33`) and shows
     nothing, not a disabled button, while it is missing.
  3. **ADRs stand.** An item that changes what an existing ADR decided is marked **[owner: ADR nnnn]**. It is built only
     after the founder's answer; until then the ADR's behaviour stays. Before building any D or H item, its author
     searches `docs/DECISIONS/` for the surface it touches; a conflict found then is marked the same way.
- **Order** (required; the lanes below only overlap work that touches disjoint files):

  `O (parallel, from day one)`
  `G → D1 → B1 + D2.1–D2.2 → L → B2 → B3 → B4 ∥ B6 → B5 → B7 → H2.1 + H3.1 + H3.3 → B8 (launch)`
  `→ D2 rest → D3 → D4 → D5 → D6 → H1 → H2 rest → H3 rest`; `B9` only after the owner's OAuth apps are verified.

- **Lanes.** L (Laufbahn, `features/directions/poster/*`) may be built beside B2–B3 (SQL and server) and must merge
  before B4. B4 (visitor flow, creator renderers) and B6 (dashboard) are two lanes. B5 needs only B2 and B1, so it may be
  built in a lane from B2 onward, but it merges after B4 and B6. H2.1, H3.1 and H3.3 (team console, their own SQL) may
  be built in a lane during B4–B7 and merge before B8. Each lane merges through the integration branch and lane gate of
  ADR 0104. The local Supabase stack is one per machine: every `pnpm db:*` command and every `@real` run is wrapped in
  `flock /tmp/linkyo-db.lock -c '…'`, and lane N uses `PORT=3100+N` and the mock ports of the `linkyo-qa-release`
  skill.
- **Proven locally, fully.** Every phase that touches data passes in demo mode and in real mode against the local
  stack: in a cloud session `dockerd &` first, then `pnpm db:start`, `pnpm db:reset`, `pnpm db:test` (pgTAP),
  `pnpm db:lint`, `pnpm db:types`; real-mode e-mail through `EMAIL_TRANSPORT=capture` and `readCapturedMail`
  (`e2e/real.ts:181`); maintenance routes with `MAINTENANCE_SECRET=local-maint`. Postgres 16 is installed for quick
  SQL checks. Nothing is "done" because it works on production; production is switched on afterwards by phase O.
- **Every phase records itself:** an ADR (new, or a dated update of the one it changes; new numbers are the next free
  ones at merge, after checking `docs/DECISIONS/README.md` and the open branches, since 0120 to 0126 are taken on
  `claude/ecstatic-bohr-7ontfa`), the README index line, the skill that covers the area, and the measured numbers in the
  ADR's "Verified" section.
- **The project rules hold everywhere:** no shadows, tokens only, no underlines, teal on public pages, black and grey in
  `/app`, de/en/ar with Arabic mirrored, phone first, WCAG 2.2 AA, reduced motion, creator pages without cookies or
  third-party loads, secrets server only, original work.

## Standard acceptance (every phase names which parts apply and to which screens)

- **SA-1 Gates** (`linkyo-qa-release`): `pnpm lint` (with the token guard), `pnpm typecheck`, `pnpm test`,
  `pnpm --filter @linkyo/blocks test`, `pnpm --filter @linkyo/tokens test`, a production build with no secret in
  `.next/static`, Playwright `desktop` and `mobile` projects, real numbers reported.
- **SA-2 Screens.** Screenshots of every changed screen at **320, 360, 390, 768, 1024 and 1440** px wide (plus 1920 for
  the dashboard and console), in **de, en and ar**, **light and dark**, taken through the matrix helper of G.8 and
  reviewed by a person; Arabic checked for mirroring, Latin digits and no clipped words.
- **SA-3 axe** (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) with 0 violations on every changed screen of SA-2, run
  twice: `reducedMotion: "reduce"` and `"no-preference"` with the scroll-and-settle pass of G.2.
- **SA-4 Forced colours.** Where a phase adds a selected, pressed, current or focused state, the e2e also runs with
  `forcedColors: "active"` and asserts the state is visible without colour (a glyph, a border or a word).
- **SA-5 Budgets and speed.** `apps/web/scripts/check-route-budgets.mjs` (counting dynamic chunks after G.1) passes for
  every route; the Lighthouse CI entries the phase names pass (`apps/web/lighthouserc.json`); no INP regression on
  the changed screens (G.1's interaction probe).
- **SA-6 Real mode.** Where data, SQL, e-mail or the console changed: the database and real-mode suites of the skill,
  on the local stack, demo and `@real`.
- **SA-7 Production shape.** `e2e/production-shape.spec.ts` (G.7) on a production-like build (no feature flags,
  Supabase variables as production has them, `VERCEL_ENV=production`) proves that nothing of the phase that needs a
  missing backend is visible or reachable. *Corrected 2026-12-21:* the live check of phase one found the hosted
  project's URL and publishable key in production's client and a real sign-in on `/app`; the shape had been built with
  no Supabase variable and so tested the demo, not production. `scripts/build-production-shape.mjs` now sets dummy
  values like production's (`PRODUCTION_SETTINGS`: `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:9`, the discard port
  where nothing listens, well-formed keys of no project, the server key, analytics on; never the hosted project). Rows
  re-derived under it: the payments 404s and refusals, the publish route's `unavailable` (now: real accounts without
  the manual-publishing flag), the booking routes' 404 and the words and pickers hold; the booking flow's pages
  (`/<name>/termin`, `/b/<name>`) read the creator's page before the flag decides, so with the database out of reach
  they answer 500 with or without the flag and left the table (the local stack's "bookings off" spec,
  `e2e/bookings-http-real.spec.ts`, proves them). `siteState().bookings` is false without a call while the flag is
  unset. The forced check proves the bookings build guard stops a production build with the flag alone (no transport)
  and with the flag and everything but `BOOKING_TOKEN_SECRET`; then 61 of 62 rows fail with the flags forced on.
- **SA-8 Existing pages unchanged.** The picture baselines (`e2e/portfolio-baseline.review.spec.ts`, set `s3` with
  `/root/linkyo-s4m-baseline`) are byte-equal, or every difference is one the phase names.

## Baseline (measured 2026-12-19, to beat)

| Measure | Now | Target | Phase |
|---|---|---|---|
| PSI mobile `/de` perf / a11y | 99–100 / 100 (TBT up to 3.4 s on a weak CPU); on 24 December 2026 150 ms TBT in local throttled Lighthouse | ≥ 95 / 100, TBT ≤ 300 ms in local throttled Lighthouse | H1 |
| JS on `/de` (incl. prefetch) | 35 requests / 607 KB gzip; since 24 December 2026 257 KB on a laptop, 257 KB on a phone | ≤ 300 KB gzip | H1 |
| `/signup` JS | 565 KB gzip; since 24 December 2026 197.7 KB | ≤ 200 KB gzip | H1 |
| `/app/editor`, `/design`, `/media-kit`, `/settings` first load | 503 / 475 / 478 / 467 KB gzip, no budget; since 24 December 2026 371 / 339 / 342 / 322 KB | ≤ 420 KB each, budgeted | G (ratchet), H1 |
| Laufbahn creator page JS | 28 scripts / 499 KB (`/de/p/sevag-ghazarian-2131af`) | ≤ 200 KB, no Zod | L |
| Home on a phone | 11,296 px (13.4 screens); no action in the first viewport | ≤ 8 screens; an action above 844 px at 390×844 and 667 px at 375×667 | D3 |
| axe at rest with motion on | fails on `/de/funktionen` (3 of 4 runs), Signal and Aura templates | 0 violations, motion both ways | D1 |
| Reflow at 320 px | `/app/settings/visibility` scrolls 16 px | 0 px on every route | D1 |
| Arabic UI face | Arial (Geist's metric fallback) on Windows; weights 500/600 missing | Plex Sans Arabic 400/500/600/700 | B1 |
| Field boundary contrast | 1.08:1 light, 1.03:1 dark | ≥ 3:1 both | D1 |
| Dark primary vs canvas | 2.35:1 | ≥ 3:1 **[owner: ADR 0032, 0007]** | D2.1 |
| Kit for booking screens | no Tabs, TextArea, Sheet, Calendar, Combobox, RadioCard; no creator tone | all, with `tone="creator"` | D2.1–D2.2 |
| Appointment booking | none (outbound links) | complete per ADR 0110, live after O | B2–B8 |
| Team console MFA | none | TOTP, aal2 enforced in SQL, before bookings launch | H2.1 |
| Client errors seen | none (`(shell)/error.tsx:11` drops the error) | first-party beacon, before bookings launch | H3.1 |
| CSP | report-only everywhere (`lib/csp.ts:33`); since 24 December 2026 one word per area switches it on ([0138](DECISIONS/0138-enforced-policy.md)), all three off | enforced on new booking routes (B3) and on `/admin`, `/api/admin`, auth, marketing | B3, H2 |
| First load of `/de/melden` | 1,091 KB uncompressed; since 24 December 2026 655 KB | ≤ 750 KB, budgeted (`RAW_BUDGETS`) | H2 |

## Overview

| Phase | What | Size | Needs before merge | Owner waits |
|---|---|---|---|---|
| O | Accounts, keys, migrations in timestamp order, real accounts (O.6b), legal texts | — | — | all of it |
| G | CI gates, matrix helper, production-shape test | M | — | — |
| D1 | Live WCAG defects (motion, contrast, focus, reflow) | M | G | D1.9 [owner: ADR 0036, 0046] |
| B1 + D2.1–D2.2 | Booking foundations; tokens and kit v3 with a creator tone | L | D1 | TEM real send (O.3); dark primary [owner] |
| L | Laufbahn server components, pixel diff | M | B1 + D2.1–D2.2 (may run beside B2–B3) | — |
| B2 | Booking database (ADR slice 1) | L | B1 | hosted read-only counts before the reserved sets reach the default branch |
| B3 | Slot engine and routes (slices 2–3) | L | B2 | — |
| B4 | Visitor flow, block, manage page (slice 4) | L | B3, L, D2.2 | released, [ADR 0142](DECISIONS/0142-owner-releases-legal-texts.md) |
| B6 | Dashboard "Buchungen" (slice 6) | L | B3, D2.2 | tab bar stays (D5.4); Settings row [owner: ADR 0061] |
| B5 | E-mails, outbox, scheduler (slice 5) | L | B4, B6 | client matrix needs TEM (O.3); the two old maintenance jobs (owner decision 24) |
| B7 | Calendars without credentials (slice 7) | M | B5 | — |
| H2.1 + H3.1 + H3.3 | Team MFA, client error beacon, System card | M | B7 (lane from B4) | TOTP on, second owner (O.6) |
| B8 | Team console, legal, marketing lines, launch (slice 8) | M | all above | real accounts (O.6b), go-live steps (O.7), legal texts (O.2) |
| D2 rest | Codemods, icons, theme, transitions, `/design` | L | B8 | tab motion [owner: ADR 0061] |
| D3 | Website and sign-up funnel | L | D2 rest | ADR 0043, 0047/0048, 0049, 0051, 0031 |
| D4 | Creator pages and gallery | M | D3 | ADR 0093, 0094/0101, 0011 |
| D5 | Creator dashboard | L | D4 | ADR 0061, 0063 |
| D6 | Team console | M | D5 | ADR 0083 |
| H1 | Performance | M | D6 | — |
| H2 rest | Security | M | H1 | ADR 0016 (roles) |
| H3 rest | Reliability, prepared pages, backups drill | M | H2 rest | Supabase Pro (O.4), loading times (O.7e3) |
| B9 | Google and Microsoft two-way sync (wave 2) | L | B8 | both OAuth apps verified (O.8) |

---

## Phase O — Owner track (parallel from day one, no application code)

**Goal.** Clear what only the founder can clear, in plain steps, so that bookings and the trust fixes are switched on as
soon as they are built. Secrets are typed only into Vercel or Supabase, never into a chat or a ticket.

**Checklist** (tick in order; each step says how to check it worked)

*This week*

- [ ] **O.1 Answer the owner decisions** at the end of this file. A decision you leave open keeps its default (the
      existing ADR's behaviour, or ADR 0110's default for bookings).
- [ ] **O.2 Release the legal texts.** The owner releases them
      ([ADR 0142](DECISIONS/0142-owner-releases-legal-texts.md)). The booking texts are released: the contract for data
      processing (`/avv`), the Datenschutz section "Terminbuchung auf Creator-Seiten", the AGB part "Terminbuchung", the
      notice and the button words. Then decide each sentence that carries `[noch nicht freigegeben]` (`launchMarkers()` in
      `features/legal/live-guard.ts` lists them), set `LEGAL_RELEASED=1` in Vercel and redeploy.
      *Check:* no page says "Entwurf" and none shows the mark.
- [ ] **O.3 Domain and e-mail.** Choose the product domain. Create the mailboxes `hallo@` and `support@`, a subdomain
      `mail.<domain>` and the mailbox `termine@mail.<domain>` with this auto-reply: "Diese Adresse wird nicht gelesen.
      Bitte schreib direkt an die Person, bei der du gebucht hast." Open a Scaleway account, create a Transactional
      Email (TEM) project, add both domains, copy the DNS records TEM shows (SPF, DKIM, DMARC) into your DNS provider and
      wait until TEM says "verified". Create one API key that can only send e-mail.
      *Check:* a test mail from TEM to a Gmail address shows "SPF: PASS, DKIM: PASS, DMARC: PASS" under "Show original".
- [ ] **O.4 Supabase plan.** Upgrade the hosted project to Pro so it has daily backups. Under Authentication → Multi-Factor,
      make sure TOTP is enabled.
      *Check:* Database → Backups lists a backup from today.
      Then do the drill on a real backup, [BACKUPS.md](BACKUPS.md) section 3, on a free morning, and again every half year.
      Until this step is done the live database has no copy; the build team can make one by hand (section 1 there).
      *Check:* the table at the end of its section 3 has a line with a date, the minutes and "deleted".
- [ ] **O.5 First production keys** (Vercel → Project → Settings → Environment Variables → Production). Make each secret
      with `openssl rand -base64 48` on your computer and paste it only there: `CRON_SECRET`, `MAINTENANCE_SECRET`,
      `AI_IP_SALT_SECRET`; for e-mail `EMAIL_TRANSPORT=tem`, `SCW_SECRET_KEY`, `SCW_PROJECT_ID`, `SCW_REGION` (for
      example `fr-par`), `EMAIL_FROM` (`hallo@<domain>`). Redeploy.
      *Check:* `curl -H "Authorization: Bearer <CRON_SECRET>" https://link-web-one.vercel.app/api/maintenance/refresh-pages`
      answers 200 (today 404).
- [ ] **O.6 Waiting migrations.** Follow `docs/SUPABASE_SETUP.md`: apply migrations 14–19 one at a time and in
      timestamp order (`20261128100000_reports.sql` … `20261207100000_event_feeds.sql`), run the read-only check written
      under each, and update the status table there. Name a second team owner account (the recovery path for team MFA).
      *Check:* the checks of rows 1 to 4, 6 and 7 in the go-live table there answer `true`. (Not
      `supabase_migrations.schema_migrations`: the Management API applies a file without recording it.)

*When O.3 and O.4 are done (this switches production from the demo to real accounts; ADR 0110 owner decision 26)*

- [ ] **O.6b Real accounts.** The address and the public key of the project are in Vercel already (seen on the live site,
      2026-12-21). What is left, in `docs/SUPABASE_SETUP.md`: step 4 (custom SMTP in Supabase Auth with the TEM key of
      O.3, so sign-in codes reach everyone), the server-only `SUPABASE_SECRET_KEY` of step 2 if it is not set, then steps
      5–6 (the first owner account and a redeploy). Update the status table. Bookings cannot go live before this step:
      `siteState().bookings` needs real accounts, and a production build with `NEXT_PUBLIC_BOOKINGS` on and no Supabase
      keys fails (ADR 0110 §16).
      *Check:* `curl -sI https://<the live site>/de | grep -o "connect-src [^;]*"` names `https://<ref>.supabase.co`;
      `select count(*) > 0 from public.team_members where role = 'owner';` answers `true`; and once, by hand: a sign-up
      with a fresh address at another provider gets its code.

*When the build team says phase B2 is merged*

- [ ] **O.7a Read-only counts.** Run the read-only query from `docs/SUPABASE_SETUP.md` that counts accounts named
      `termin`, `termine`, `appointments`, `booking`, `bookings` and projects with the slug `termin` or `termine`. Send the
      two numbers (not the names) to the build team. If an account has such a name, decide what to tell its owner
      (ADR 0110 owner decision 15).

*When the build team says phase B8 is merged (bookings go-live, in this order; ADR 0110 §26)*

- [ ] **O.7b** Apply **every** pending migration, in timestamp order, one at a time, with the read-only check after
      each: the booking migrations, the scheduler, the calendars, the team's bookings migration, H2.1's team MFA
      migration (`20261224100000_team_mfa.sql`), H3.1's `20261224110000_client_errors.sql`, H3.3's
      `20261224120000_system_state.sql` and `<ts>_maintenance_jobs.sql` (owner decision 24), in whatever order their
      timestamps give (ADR 0110 §26 step 2); and those after them, steps 20 to 30 of the go-live table (the
      sentence that 24 waits for is in the privacy policy since 2026-12-25; 28 comes once `/de/avv` is on the live site, 30
      once `/de/avv/2027-01-15` is; 27 to 30 must be there before the flag). Never skip one to apply a later one first: `supabase db push` then refuses
      the skipped one, and a later migration may depend on it. H2.1's migration only adds the aal2 checks and the
      `team_settings.mfa_required` switch (off); it locks nobody out. Look at the last check of go-live row 16: O.7e
      waits for it.
      *Check:* the launch check (`docs/SUPABASE_SETUP.md`, "The launch check": make its key now, it serves every step
      below) prints "ok" for "Migrations: all …". Until step 24 has run that line may still say "FIX", for that one
      migration alone; it must be gone before O.7h. The lines of the later steps still say "FIX".
- [ ] **O.7c** In Vercel add `BOOKING_EMAIL_FROM` (`termine@mail.<domain>`), `BOOKING_TOKEN_SECRET` and
      `BOOKING_WORKER_SECRET` (each its own `openssl rand -base64 48`, never one of the secrets of O.5). Redeploy. To
      rotate the token secret later, move the old value to `BOOKING_TOKEN_SECRET_PREVIOUS` and set a new one; links
      already sent keep working (ADR 0110 §9).
      *Check:* Vercel lists the three names for Production, and the newest production deployment is younger than them.
      That their values work shows in O.7d.
- [ ] **O.7d** In Supabase → SQL editor run the Vault snippet from `docs/SUPABASE_SETUP.md`, pasting the site address
      (`https://…`) and your `BOOKING_WORKER_SECRET` into it, **not** `MAINTENANCE_SECRET`: the database keeps every
      request it has not sent yet, secret included, in a table Supabase lets `anon` read, and `BOOKING_WORKER_SECRET`
      opens the two booking jobs only (B5 review R8). Never add a `worker_env` entry on the hosted project: only the
      local script writes it. Wait 20 minutes (the calendars' job runs every 15).
      *Check:* bookings are still off, and the owner's Übersicht › System shows the tile "Termin-Job, letzter guter
      Lauf" as "In Ordnung", and a time for "Kalender lesen, letzter guter Lauf" under "Alle Einzelheiten zeigen"
      (and, with owner decision 24 on, for "storage-purge" and "report-digest"). While bookings are off the jobs only
      rehearse: they write this heartbeat and send nothing. The launch check then prints "ok" for Vault, the bookings job
      and the calendars job.
- [ ] **O.7e** Every team member opens the console and sets up the authenticator app it asks for. Work through "Switch
      it on" in `docs/TEAM_MFA.md` (a second owner, two ways into Supabase, each member asked in person), then run
      `select public.team_mfa_require(true);` in the SQL editor. It refuses, and names who is missing, until everyone
      has it (a setting, not a migration, so it never holds up a later migration; ADR 0110 §26 step 10).
      *Check:* the launch check prints "ok" for "The team's second step is a must" and for "The team can handle bookings"
      (at least one member who may, with a second step that works); signing in to the console asks for the 6-digit code,
      with no way past it.
- [ ] **O.7e2 Failure reports.** The Datenschutz needs a section on them first. A draft is in
      `docs/drafts/datenschutz-fehlerberichte.md`; it is not in the code. Release it like the texts of O.2 (legal basis
      Art. 6 Abs. 1 lit. f DSGVO; § 25 TDDDG for reading the error in the browser), then ask the build team to put the
      released text in. Only then set `NEXT_PUBLIC_ERROR_REPORTS=1` in Vercel, for Production only (a preview would report
      into the live list), and redeploy. Before that nothing is sent and the live page says nothing about it.
      *Check:* `/de/datenschutz` shows "Fehlerberichte aus dem Dashboard", and the owner's Übersicht says "In den
      letzten 7 Tagen hat kein Browser einen Fehler gemeldet." (or lists what was reported).
- [ ] **O.7e3 Loading times.** Bookings do not wait for the switch. In this order, nothing is measured before the last step:
      1. release `docs/drafts/datenschutz-ladezeiten.md` like the texts of O.2 (Art. 6 Abs. 1 lit. f DSGVO; § 25 TDDDG for
         reading the browser's own timing), then ask the build team to put the released text on the site;
      2. `20261231100000_web_vitals.sql`, step 25 of the go-live table in `docs/SUPABASE_SETUP.md`, if O.7b has not run it yet;
         it needs no released text, and O.7h needs it;
      3. `LINKYO_WEB_VITALS=on` in Vercel, for Production only, and redeploy.
      *Check:* `curl -s https://<the live site>/de/preise | grep -c '/api/collect'` prints 1 or more (0 before), and after the
      first visits "Wie schnell Seiten laden" in the team area's Analysen lists kinds of pages. After a week the build team
      writes the figures into [ADR 0085](DECISIONS/0085-home-page-speed.md).
      *Back:* remove the variable and redeploy.
- [ ] **O.7f The launch check.** Run it as `docs/SUPABASE_SETUP.md` ("The launch check") says, or ask the build team to run
      it with you. Fix each line marked "FIX"; each names its step. Copy its line "Time zones" into the table there
      ("Recorded before the flag"), and record B5's client matrix and B1.4's TEM check in it.
      *Check:* the last line begins with "waiting" (only texts are missing) or is "ready".
- [ ] **O.7g The texts are on the site.** `/avv`, the Datenschutz section and the AGB part are live, steps 28 and 30 have
      run, and O.2 is done: no mark is left and `LEGAL_RELEASED=1` is set. The texts are live before the flag: the check reads
      them on the site, and the contract's version in the database too, which counts from its day (2027-01-15).
      *Check:* the launch check's last line is "ready". The flag waits for this line.
- [ ] **O.7h** Set `NEXT_PUBLIC_BOOKINGS=1` for Production and redeploy **without the build cache** (the website's pages
      are built once, and a cached build keeps them without the booking lines). Book, move and cancel one appointment on
      a test account.
      *Check:* the launch check once more: "Bookings are on", "The site's booking lines are there", "ready". By hand: the
      e-mails arrive, the invite lands in your calendar, the move and the cancel update it.
      *Back:* remove the variable and redeploy; nothing is lost (ADR 0110 §26, "Switching off"). Once somebody has booked a
      paid appointment, stop new bookings with the switch in the database instead and leave the variable
      (`docs/SUPABASE_SETUP.md`, "Stopping new bookings").
- [ ] **O.7i** One day later, if the System card has stayed "In Ordnung" and the launch check still says "ready", set
      `LINKYO_BOOKING_REMINDERS=on` for Production and redeploy without the build cache.
      *Check:* `curl -s https://<the live site>/de/hilfe | grep -c 'data-help-article="erinnerungen"'` prints 1; a booking
      for the day after tomorrow gets its reminder 24 hours before (± 10 minutes).

*Later (wave 2, only if you want Google and Microsoft sync)*

- [ ] **O.8** Google Cloud: a project, the OAuth consent screen and app verification for the Calendar scopes. Microsoft
      Entra: an app registration and publisher verification. Give the client ids and secrets to Vercel only. Then phase
      B9 can start.

**Acceptance.** Each check above passes; `docs/SUPABASE_SETUP.md`'s status table matches production; `admin/mail.ts`
no longer says "not mailed"; a test e-mail passes SPF, DKIM and DMARC.

**Risks.** The release of the legal texts gates the bookings flag, not the build. O.6b depends on O.3's domain (sign-in codes need
custom SMTP) and makes production a real service with real accounts: until then nothing about bookings can go live.
Applying many migrations in a row: one at a time, in timestamp order, the documented read-only check after each.

---

## Phase G — Quality gates before the programme

**Goal.** Make every later regression visible in CI without breaking today's build: new gates start at today's value
(ratchets) or with a `KNOWN` list of current failures that a named phase empties.

**Work**

1. `apps/web/scripts/check-route-budgets.mjs`: count the dynamically imported chunks a route preloads (today
   `:20-22` ignore them) and print them per route; budgets for `/[locale]/app/editor`, `/design`, `/settings`,
   `/media-kit` at their current size + 2 % (ratchet), `/[locale]/signup`; extend the existing
   `e2e/home-speed-app.spec.ts` with the JS the home page loads in its first 5 s including prefetch (report, ratchet at
   today's 607 KB); an interaction probe (INP proxy through `PerformanceObserver` `event` entries) reused by later
   phases.
2. `e2e/a11y.spec.ts`: a second pass with `reducedMotion: "no-preference"` that scrolls each section into the lower
   third and runs axe after `document.getAnimations()` have finished or are idle; `KNOWN = ["/de/funktionen", Signal,
   Aura]`, emptied by D1.
3. `e2e/dashboard-polish.spec.ts`: every `/app` route at 320 px in de and ar asserts `scrollWidth - innerWidth === 0`
   (`/app/settings/visibility` known until D1).
4. `apps/web/lighthouserc.json`: add a Laufbahn example `/de/p/jonas-brandt` (warning until L), `/de/p/taylor-swift`
   (concept page) and `/de` with the desktop preset; `/de` and `/de/templates` stay warnings until H1.
5. The import-graph guard (`features/directions/poster/release-imports.test.ts`, `renderer-imports.test.ts`) follows
   dynamic `import()` from creator renderers and fails on `zod` or a value import from the `@linkyo/blocks` root in a
   client closure; Laufbahn `KNOWN` until L.
6. A Playwright test at 1440 px that the header logo's left edge equals the first section heading's (`/` known until D3).
7. `e2e/production-shape.spec.ts` on a production-like build (no `NEXT_PUBLIC_*` feature flags, dummy Supabase
   variables as production has real ones (SA-7, corrected 2026-12-21), `VERCEL_ENV=production`): a table of addresses
   that must 404 and of words and controls that must not appear. It starts with today's off features (payments, manual
   publishing in real mode) and every later phase adds its rows.
8. `e2e/matrix.ts`: one helper for SA-2 to SA-4 (widths 320, 360, 390, 768, 1024, 1440, 1920; locales; colour schemes;
   motion both ways; an optional `forcedColors` pass; a `360×640` plus "keyboard open" variant that shrinks the visual
   viewport to 360×380 for screens with fields), writing captures to `test-results/matrix/<phase>/`.
9. The lane rules in `docs/` (integration branch, `flock` for the stack, ports) next to ADR 0104's lane gate.

**Acceptance.** CI is green on the default branch with the new gates; each `KNOWN` list names the phase that empties it;
the budget report prints dynamic chunks per route; one existing spec (`e2e/a11y.spec.ts`) runs through `matrix.ts`;
`production-shape.spec.ts` passes on a production-like build and fails when a test flag is forced on.

**Risks.** Flaky scroll-and-axe timing: settle on `document.getAnimations()`, never on a fixed wait.

**Owner.** Nothing.

---

## Phase D1 — Readable at rest (live WCAG defects, before any new screen)

**Goal.** Remove the defects that make text unreadable, controls invisible or focus lost, everywhere at once. Small,
high impact, no visual redesign. It lands before any booking screen (design critique W1).

**Work**

1. `app/globals.css`: `@keyframes mk-rise` (`:910`) without `filter: blur`; `@utility mk-reveal` (`:1859`) with
   `animation-range: entry 0% entry 160px` (today `entry 75%`); the same review for `mk-zoom` (`:1048`, `:1809`) and
   `mk-pop` (`:1063`, `:1838`).
2. `@utility poster-reveal` (`:467`): its own keyframes, translate only, never below opacity 1 (today it shares
   `poster-rise`, `:387`, with opacity 0; used at `features/directions/poster/renderer.tsx:707`, `:766`, `:772`).
3. `@keyframes poster-hero-leave` (`:292-326`): drop `filter`; keep opacity and translate.
4. Endless loops on creator templates (`poster-drift` `:485`, `poster-turn` `:528`, `poster-pan` `:540`,
   `poster-blink` `:600`): one pass (Aura's halo two), the caret at most 4 blinks; a CSS test that no creator template
   uses `infinite` outside paused players (WCAG 2.2.2; ADR 0036's one-pass rule). The marketing ambient loops
   (`mk-float` `:1150`, `mk-glow` `:1159`, `mk-cycle` `:1168`, `:1182`) are checked against ADR 0036 in the same test.
5. `features/directions/poster/hero.tsx:477` (`HeroActions` with `rise(index)`) and
   `features/directions/poster/laufbahn-hero.tsx:448-464`: no `rise` on the action row; the hero entrance ≤ 400 ms in
   total.
6. `packages/ui/src/field.tsx:76` (the filled variant's `border-transparent`) and `features/marketing/claim-form.tsx:44`:
   `border-line-strong` at rest, as CLAUDE.md asks for fields.
7. `features/marketing/sections.tsx:91-92` (the `mk-drift` row): from `md`, `focus-within` stops the drift and lets the
   row scroll, so focus is always visible (WCAG 2.4.7, 2.4.11).
8. `features/app/list.tsx:59`, `:256`, `:263` (`grid` without `grid-cols-1`); `features/app/form.tsx` inputs
   `w-full min-w-0` (reflow at 320).
9. **[owner: ADR 0036, 0046]** Hero deck (`features/marketing/hero-deck.tsx`): the timer ring becomes a real pause and
   play toggle on every device (`aria-pressed`). ADR 0036 removed the pause control at the founder's request and limits
   the deck to two rounds; the audit reads WCAG 2.2.2 as still requiring a control on touch devices. Until the answer
   the deck keeps ADR 0036's behaviour; the recommendation is the toggle, because CLAUDE.md's WCAG 2.2 AA rule is the
   higher one.
10. `features/app/welcome-screen.tsx`: call `publishing?.startByDefault()` (today only at `:260`, on finish) also when
    `onboarded` is set (`:374`), ADR 0098's default for every new account.
11. `features/directions/shared/privacy.tsx:249-254`: the `OwnerPreview` spacer takes the creator background.

**Acceptance**

- G's `KNOWN` lists for axe-with-motion and reflow are empty; axe 0 at rest on `/de/funktionen`, the Signal and Aura
  examples with motion on (SA-3 on those pages and on `/de`, `/ar`, `/app`, every template sample).
- Field boundary ≥ 3:1 in light and dark (a contrast test on computed styles of TextField, Select and the claim form).
- Tab through `/de` and `/ar` at 1024 and 1440: every focused element intersects the viewport.
- `e2e/publishing-app.spec.ts`: welcome → done → `/en/app` directly: intro card hidden, `manual` true.
- SA-2 captures of the touched pages; SA-8 limited to the named changes; the reduced-motion run has 0 running animations.

**Risks.** Removing blur changes the feel of reveals: review phone recordings before merge.

**Owner.** D1.9 waits; everything else is a fix within existing ADRs.

---

## Phase B1 + D2.1–D2.2 — Booking foundations and kit v3 with a creator tone

**Goal.** One step, two lanes, merged in this order (B1 first): the shared pieces the booking system needs, and the
design-system tokens and kit components every later screen is composed from, so the booking screens are built once on
v3 components (design critique W2) and can take a creator's theme (W3). B1's former kit list is merged into D2.2.
Nothing visible changes for users except the Arabic face and the token value changes D2.1 names.

### B1 — Booking foundations (ADR 0110 prerequisite P3)

1. `lib/time/zoned.ts`: `dayIn(zone, instant)`, `wallToInstant(zone, y, m, d, h, mi)` (Intl, two offset passes, gap
   detection), `addDays`, `formatRangeIn(locale, zone, start, end)` with pinned formatters
   (`<lang>-u-ca-gregory-nu-latn`; `h23` for de and ar, en by region). `features/payments/delivery.ts` moves its Berlin
   maths onto it (Berlin stays its argument; `delivery.test.ts` unchanged).
2. `lib/ics.ts`: the RFC 5545 builder of ADR 0110 §13 (UID = bare UUID, REQUEST and CANCEL, ORGANIZER the booking
   sender, one ATTENDEE per copy, folding that never splits a character, escaping, control characters stripped);
   `features/directions/poster/live-time.ts` `remind()` uses it (same file name and alarm as today).
3. E-mail (`features/email/types.ts:23-30`, `tem-sender.ts:31-45`, the capture sender): `EmailMessage` gains `fromName`,
   `replyTo`, `attachments`, `headers`; the TEM sender maps them, aborts after 8 s (`AbortSignal.timeout(8000)`),
   returns TEM's message id and tells permanent from transient failures; `templates/render.ts` date helpers take
   `timeZone` (default Europe/Berlin, so every existing template renders identically) and the shell (`:189-190`) gains
   the `color-scheme` and `supported-color-schemes` meta and a dark block.
4. **TEM real-send check** (waits on O.3): one send on the test domain must carry
   `Content-Type: text/calendar; method=REQUEST; charset=UTF-8`, the from name and Reply-To; also whether TEM offers a
   delivery-event webhook. Recorded in ADR 0110 §11. If it is not available when B1 merges, it is recorded before B5
   merges, and the fallback (signed `.ics` link plus add-to-calendar links) is decided then.
5. Icon registry (`packages/ui/src/icons.ts`): `booking` CalendarClock, `time` Clock, `duration` Timer, `timezone`
   Earth, `addToCalendar` CalendarPlus, `reschedule` CalendarSync, `cancelBooking` CalendarX2, `holiday` CalendarOff,
   `availability` CalendarCheck2, `place` MapPin, `video` Video, `phone` Phone (never reusing `event`).
6. Arabic UI type (needed before any Arabic booking screen):
   - tokens `font.family.sans-arabic` and `display-arabic` (Plex Arabic first, then Geist), emitted by
     `packages/tokens/scripts/build.mjs` as `html:lang(ar){--font-sans:…;--font-display:…}`;
   - Plex Sans Arabic 500 and 600 woff2 in `fonts.ts` with the Arabic unicode-range; Plex Arabic declared once
     (`fonts.ts:28-37` and `:48-58` declare the same files today) with the second variable aliased;
   - letter-spacing through variables with `:lang(ar){--tracking-*:0em}`; the 40 `rtl:tracking-normal` and the
     `rtl:normal-case` hacks deleted; a lint rule rejecting `rtl:tracking-*`; `fonts.test.ts` asserts no woff2 path
     twice and weights 400/500/600/700.
   - *Live check 2026-12-21 (PERF-P1-01, CLS 0.037 on `/ar/p/elijahbuchan`):* Plex 400–700 are preloaded on Arabic
     pages only (`src/arabic-font-preload.ts`, called from `[locale]/layout.tsx`; German and English pages preload and
     fetch nothing Arabic). Measured against `next start`: Lighthouse CLS 0 (3 runs each, mobile and desktop) against
     0.0022 / 0.0006 with the preload taken out; `e2e/arabic-font-preload-app.spec.ts` holds CLS 0 with a stripped
     control that shifts. Left open: on a throttled connection (slow 4G) the 178 kB still land after the first paint
     and swap in (CLS 0.0053 at 390 × 844 with the preload, 0.0057 without; well inside "good", 0.1). Only
     `font-display: optional` or per-platform metric fallbacks would reach 0 there, and both cost the brand face on a
     first slow visit: a design decision for D2, not taken here.
7. Flag and guard: `lib/flags.ts` `readBookings` / `bookingsEnabled` (`NEXT_PUBLIC_BOOKINGS === "1"`, in demo and real
   mode alike), `/.env.example` (repo root), `turbo.json` `tasks.build.env`, `lib/flags.test.ts`; the guard skeleton
   `features/bookings/build-guard.ts` appended to `BUILD_GUARDS` (it refuses `NEXT_PUBLIC_BOOKINGS=1` with real
   accounts and the console transport, `capture` on Vercel or in production, and the flag in a production build
   without real accounts; B3 completes it); `features/legal/build-env.test.ts` sees every variable. CI's
   `e2e-bookings` job builds with the flag and runs the pickers' specs, desktop and mobile.

### D2.1 — Tokens v3 (`packages/tokens/tokens.json`, `scripts/build.mjs`, iOS regenerated)

1. Type roles: `text-small` 14/1.45/400, new `text-label` 14/1.3/500, `text-eyebrow` 12/1.3/600/+0.04em (uppercase only
   under `:lang(de)`, `:lang(en)`), `text-body` 16/1.5, new `text-prose` 16/1.65, new `title-lg` 24/700, fluid `h2`,
   `h1`, `display`, `display-hero` (clamp values from the design-system audit); base
   `:where(h1,h2,h3){text-wrap:balance}`, `:where(p){text-wrap:pretty}`.
2. Semantic radius roles `control` (md), `card` (lg), `panel`/`sheet` (xl), `chip` (full).
3. Motion: `duration.page`, `duration.exit` 160 ms (used only where ADR 0061 and the motion rules allow).
4. High contrast reaching the system-dark path (`build.mjs:464-470`) with a test; fg ramp: secondary 68 %, tertiary
   ≥ 4.5:1 on teal 50, checked in `packages/tokens/test/tokens.test.ts`.
5. `color.violet` and unused tints removed; `fg-disabled` kept for product screens only.
6. **The creator tone.** A documented mapping of kit roles to the creator roles the theme engine already emits
   (`build.mjs:231`: `--color-creator-*`): text `creator-fg`, quiet text and unavailable items `creator-fg-muted`,
   boundaries `creator-line-strong`, selection `creator-accent` with `creator-accent-fg`, radii
   `rounded-creator-card` and `rounded-creator-button`. `packages/tokens/src/creator/palette.ts:259-262` guarantees AA
   text on the accent and 3:1 for the accent against `bg` and for `line-strong` against `bg` and `surface`, but not the
   accent against `surface`, where the booking flow draws its chosen day, time and card border (link cards and day
   cells sit on `surface` tiles). The guarantee gains `["accent/surface", p.accent, p.surface, AA_UI]`; where a theme
   fails it, the chosen state adds a 2 px `creator-fg` border, so selection never rests on the accent alone (ADR 0110
   §18). A test runs the guarantee for every template and mode (light, dark, vivid). The creator role names are registered in `packages/ui/src/lib/cn.ts` so
   `tailwind-merge` keeps the last class (test).
7. **[owner: ADR 0032, 0007]** dark `primary` teal 500, `primary-hover` teal 450, `primary-pressed` teal 600 with a 3:1
   non-text test in both modes. Not built until answered; today's dark primary stays.

### D2.2 — Kit components in `packages/ui` (words as props, tokens only, no `data-console` inside)

- `FieldShell` (label, hint, error, live region) used by `TextField`, `Select` and a new kit `TextArea` (the
  dashboard's `features/app/form.tsx` `TextArea` stays until D2.3's codemod).
- `Sheet` plus `useDragToDismiss`, moving `features/app/sheet.tsx` into the kit; `packages/ui/src/filter-sheet.tsx`
  composes it.
- `Tabs` sharing `Segmented`'s track (`packages/ui/src/segmented.tsx`), carrying the panel fade of
  `features/app/tabs.tsx:20-26` (no second motion).
- `Card` v3 (`size`, `tone`, `interactive`); hover fills for the secondary `Button` and `IconButton`
  (`packages/ui/src/icon-button.tsx:25`); floating surfaces with `border-line-strong`.
- From B1's list: `RadioCard` (promoted from `features/admin/reports-screen.tsx:43` `Choice`; no control inside a card;
  used in the console and setup sheet, while the visitor flow's step 1 uses `Card` `interactive` link cards, because a
  radio group needs a "Weiter" and a link does not, ADR 0110 §8),
  `TimeSlotGroup` (radio group, 44 px targets, tabular figures, the chosen time with a check glyph and a 2 px border),
  `Calendar` (APG date grid: roving tabindex, arrows mirrored in Arabic, PageUp/PageDown months, Home/End within the
  week, `aria-disabled` full days, the week start from `Intl.Locale` `getWeekInfo()`/`weekInfo` with a small region
  table; rendered as a plain `<table>` of links on the server and without JavaScript, the grid role and roving tabindex
  added only after hydration; weekday names `short` in de and en, `narrow` in ar; unavailable days struck through with
  an en dash below), `Stepper` (an `<ol>` with `aria-current="step"`, labels only, a done state with a check glyph; the
  chosen item and "Ändern" live in a separate summary line, never inside the `<ol>`), `Combobox` (reusing
  `normalizeQuery` and `filterCommands`, already in `packages/ui/src/command-palette.tsx:38`, `:50`, with Arabic
  folding), `Banner`, `EmptyState`, `AddToCalendar` (a `Menu`; text names, neutral glyphs, no third-party logos).
- **`tone="creator"`** on every piece that can appear on a creator route: `Button`, the fields, `RadioCard`,
  `TimeSlotGroup`, `Calendar`, `Stepper`, `Banner`, `EmptyState`, `AddToCalendar`, `Skeleton`. Unavailable days and
  times are `creator-fg-muted` plus a word ("ausgebucht", "geschlossen"), never `fg-disabled`. Flat: no shadows.
- In the dashboard the same pieces resolve to the console palette through `data-console` (ADR 0062); no palette or
  `tint-*` class inside any of them.
- `/design` (`features/design-system/*`) shows every new piece in light, dark, console, console dark, Arabic, and a
  "Creator tone" section that renders each piece inside each of the 17 templates' `themeStyle` (light, dark and vivid
  modes where the template has them).

**Acceptance (the whole step)**

- vitest: zoned fixtures (Europe/Berlin 2027-03-28 and 2027-10-31, Africa/Cairo, Asia/Kolkata, Australia/Lord_Howe,
  America/Sao_Paulo, 29 Feb 2028, the year end); pinned formatters (Gregorian, Latin digits, hour cycle by language and
  region); week start (Monday de, Saturday ar-EG, Monday ar-AE); `lib/ics.ts` folding, escaping, injection
  (`\r\nATTENDEE:` in a name yields no property), REQUEST/CANCEL, UID without a host, Arabic over 75 octets, a round
  trip; e-mail snapshots byte-identical for every existing template; the shell's colour-scheme meta; the TEM timeout and
  error split; the flag in both modes; the guard refusing the console transport.
- Token tests: every text and non-text pair meets its ratio in light, dark, console, console dark and both
  high-contrast modes; the creator-tone guarantee holds for all 17 templates in each mode; iOS drift check green.
- `/design`: SA-2 (all six widths, de/en/ar, light/dark, console), SA-3 with 0 violations including the creator-tone
  section across 17 templates, SA-4 for `RadioCard`, `TimeSlotGroup`, `Calendar`, `Tabs` and `Segmented` (state seen
  without colour); a keyboard walk of `Calendar` in de and ar (mirrored arrows, PageUp/PageDown, Home/End); 44 px
  targets measured; reduced motion: no animation in any piece.
- Arabic: `/ar` computed font stack starts with Plex (unit test on generated CSS); on a Chromium run with Arial
  installed, Arabic letters render in Plex (`CSS.getPlatformFontsForNode`); the hero H1 letter-spacing in ar is 0;
  `/de` font downloads unchanged (no Arabic file on a German page without Arabic letters); ar screenshots of home,
  signup, dashboard and console re-taken and reviewed (SA-2 in ar).
- SA-5: `/app` and every budget unchanged (new pieces are not in any first load until used); SA-7: nothing booking is
  visible; SA-8: differences only where D2.1's changed role values apply, each named in the PR.

**Risks.** The Arabic face and D2.1's role values move line breaks: re-take and review ar sheets. `Calendar` is the
largest piece: build it test-first from the APG pattern. TEM may refuse the `method` parameter: the fallback is ready.

**Owner.** B1.4 waits on O.3 (recorded before B5 merges). D2.1.7 waits on the brand decision.

---

## Phase L — Laufbahn server components (its own phase, pixel diff)

**Goal.** Laufbahn pages ship only their real islands, so the booking block can be drawn there (B4) without inheriting
about 275 KB of JavaScript, and a regression here never blocks the booking merge (design critique G14).

**Work**

1. `features/directions/poster/laufbahn.tsx:1` and `laufbahn-hero.tsx:1`: value imports from the `@linkyo/blocks` root
   (`hasImage`) move to `@linkyo/blocks/rules` and other subpaths; type-only imports from the root stay.
2. Split `laufbahn.tsx`: About, Skills, Text and Timeline render on the server; only the index list
   (`laufbahn-index.tsx`) stays a client island; `signposted-blocks.tsx:11-14` drops `next/dynamic`.
3. `signposted-lazy.tsx:11` and `signposted.tsx`: the signposted body becomes a server component; the islands are
   `SectionSwitcher`, `BarReveal` and `AppDownloads` (`signposted-bar.tsx`, used by `laufbahn-bar.tsx:16`) and any other
   piece that needs a browser API, each listed in the ADR update.
4. The import guard (G.5) drops Laufbahn from `KNOWN`; `check-route-budgets.mjs` gets a Laufbahn page entry;
   `lighthouserc.json`'s `/de/p/jonas-brandt` becomes an error at 0.9 performance and 1.0 accessibility.
5. ADR 0069 (Laufbahn) gets a dated update; `linkyo-poster-template` skill notes the server/island split.
6. Not in this phase: the contact's `calendar` kind (`laufbahn-contact.tsx:19`, `:121`) pointing at the booking route;
   B4 does it through `withBookingOffer`, behind the flag.

**Acceptance**

- **Pixel diff.** Before the change, a new baseline set is written from the integrated tree
  (`V8_BASELINE=write`, a new folder `/root/linkyo-lb-baseline` with README and `SHA256SUMS`): every Laufbahn page
  (`/de/p/jonas-brandt`, `/en/p/jonas-brandt`, `/ar/p/karim-nasser`, `/de/p/sevag-ghazarian-2131af`, the Laufbahn
  portfolio samples under `/[locale]/directions/poster`) at 320, 390, 768, 1024 and 1440, at the top and after scrolling
  past the name (the app bar's two states). After the change every capture is byte-equal; the existing `s4m` set is
  unchanged (SA-8).
- JS: `/de/p/jonas-brandt` loads ≤ 200 KB gzip of scripts (from about 499 KB on the same template); no Zod chunk, no
  `@linkyo/blocks` barrel and no tokens chunk among its preloads (budget report).
- Lighthouse `/de/p/jonas-brandt` mobile ≥ 0.9 performance and 1.0 accessibility; TBT ≤ 300 ms in local throttled runs.
- `e2e/laufbahn.spec.ts`, `laufbahn-dossier-app.spec.ts`, `creator-polish-app.spec.ts`, `icons-rtl-app.spec.ts` green;
  each island still works (section switcher, bar reveal, app downloads, index); no hydration warning in the console;
  SA-3 on those pages in de, en and ar, motion both ways.

**Risks.** An interaction silently lost when a module turns server-only: one e2e assertion per island. The `s2` and `s3`
sets note that full-page captures can trigger IntersectionObserver callbacks: capture at rest, twice, and compare both.

**Owner.** Nothing.

---
## The booking phases (B2–B8): what changed against the first plan

[ADR 0110](DECISIONS/0110-appointments.md) decides the details; these phases are its build slices in the required
order. The changes that matter for planning:

- The dashboard place is **"Buchungen" / "Bookings" / "الحجوزات"** at `/<locale>/app/bookings` (the shell's folders are
  English); "Termine" stays the tour dates' word. One appointment is "Termin"; the visitor's action "Termin buchen".
- The visitor flow lives on its own root `app/b/[key]` (reached as `/<username>/termin`, `?lang=` for de, en or ar),
  with `app/b/[key]/error.tsx`; the manage page `app/[locale]/termin/page.tsx` has a code form for mail gateways that
  drop the fragment.
- **Linkyo never writes a link block.** The page's "Termin buchen" action is derived at render from the live offer
  (`withBookingOffer`) and disappears with it; the plan's B4.5 and B6.4 "switch creates a link block" are gone.
- A service is a set of **options** (duration × place × price); places include home visits with an address field.
- Four migrations: `<ts>_bookings.sql` (B2), `<ts>_booking_scheduler.sql` (B5), `<ts>_booking_calendars.sql` (B7),
  `<ts>_booking_team.sql` (B8), each sorting after the newest migration at its merge.
- The offer is computed from the shown page and the account (`booking_offer_for(profile_id, shown)`, called by
  `public_page_extras`, which resolves `profile_id` itself because `public_page()` returns none); holidays are computed,
  never inserted; `worker_call(job)` takes an enum; first sends are inserted already claimed; the job route answers 202 and
  works in `after()`.
- No Swift block mirror (`apps/ios` has none); the dashboard has four panes and one setup sheet.
- Team MFA (H2.1), the client error beacon (H3.1) and the System card (H3.3) are go-live steps before the flag.

---

## Phase B2 — Booking database (ADR 0110 slice 1)

**Goal.** The tables, constraint and functions of ADR 0110 §3–§5, §10 and §17, with Postgres itself guaranteeing no
double booking, written only after the ADR's "wrong" items were fixed (engineering verdict).

**Work**

1. `supabase/migrations/<ts>_bookings.sql` (sorting after `20261207100000_event_feeds.sql` and, if merged first, after
   `claude/ecstatic-bohr-7ontfa`'s `20261212150000_page_languages.sql`):
   - a rollback header like `page_stats.sql:16`, `reports.sql:17`, `event_feeds.sql:35`;
   - a precondition block: `public_page`, `shown_page`, `site_releases` and `legal_is_complete` exist; the counts of
     reserved usernames and project slugs (ADR §1) are printed and the username count must be zero;
   - `btree_gist` in schema `extensions`; the tables `booking_settings`, `booking_places`, `booking_services`,
     `booking_service_options`, `booking_hours`, `booking_day_overrides`, `booking_time_off`,
     `booking_holiday_overrides`, `bookings` (no `ip_hash`, no `manage_token_hash`; `token_version`,
     `hold_code_hash/tries/sends`, `reschedules` counting the visitor's moves only), `booking_events`,
     `booking_notifications` (key `(booking_id, kind, recipient, sequence, nth)`, null `booking_id` and a unique
     `dedupe_key` for `link_resend`, `notify_email_code` and `calendar_stale`), `booking_limits`, `booking_heartbeat`,
     `booking_dpa_versions` (with the first AVV version), RLS on in the same group; `booking_settings` with
     `notify_code_hash/tries/expires_at`, `owner_locale` and `hours_are_opening`; `booking_places.approval` (manual for
     visits); column grants that keep `notify_code_*` and `hold_code_*` from `authenticated`;
   - `bookings_no_overlap` and the hours and overrides exclusions;
   - the functions of ADR §4 except scheduler, calendars and team: `public_page_extras` (resolves `profile_id`, returns
     feeds, offer and `hours`), `booking_offer`, `booking_offer_for(profile_id, shown)`, `booking_availability`,
     `booking_slot_allowed` (start wall minute plus elapsed minutes, `except_booking`), `booking_create` (lock under
     `lock_timeout = '3s'`, `clock_timestamp()`, idempotency with `request_hash`, gate, limits with escalation and the
     per-account hold cap, approval from place then service then settings, reference retry), `booking_status` (`{status,
     mail}`), `booking_code(booking_id, action, hold_code_hash)` (a confirmed hold goes to `requested` under manual
     approval; "Mehr Zeit" once), `booking_id_by_reference`, `booking_token_version`, `booking_for_manage`, the visitor
     functions with `(booking_id, token_version)`, `booking_email_correct` with both HMACs, the owner functions (writing
     unclaimed rows; add and move with `override` and warnings), `booking_notifications_claim(max, lease,
     reminders_on)` and `booking_notifications_claim_ids`, `booking_holidays`, `booking_zone_offsets`,
     `booking_cancel_all_future`; every function that locks `booking_settings` with `set lock_timeout = '3s'`;
   - the `before delete` trigger on `profiles` that enqueues cancellations with `sequence + 1`;
   - `termin`, `termine`, `appointments`, `booking`, `bookings` into `public.reserved_usernames`; `termin` and `termine`
     project slugs renamed to `<slug>-2` with the old slug in `was`, in `sites.page` and `site_releases.page`;
   - pg_cron `linkyo-booking-tick` (every minute) and `linkyo-booking-purge` (03:57).
2. `supabase/tests/bookings.test.sql`; `supabase/tests/ai.test.sql:298-301` gains the two job names in the same change.
3. `packages/blocks/src/rules.ts`: `RESERVED_USERNAMES` (`:19`) and `RESERVED_PROJECT_SLUGS` (`:94`) with their mirror
   tests (the core migration's list at `core.sql:14`).
4. `features/bookings/limits.ts` with a mirror test against the SQL constants.
5. `lib/supabase/database.types.ts` regenerated (`pnpm db:types`); `docs/SUPABASE_SETUP.md`: the migration, its
   read-only check, and the read-only count query for O.7a.

**Acceptance** (SA-1, SA-6; ADR §25's database list for this slice; each line names the critique point it closes)

- `pnpm db:reset`, `pnpm db:test`, `pnpm db:lint` green; the rollback header runs clean on a copy of the local
  database (EW7).
- An overlapping booking **inserted directly** raises 23P01, proving the constraint without the function (EW6).
- The integer hours rule: a 23:30 start of 60 minutes fails against hours ending at 24:00; a slot ending exactly at
  24:00 passes; checks pass under session zones UTC and America/Los_Angeles (EW5). On Europe/Berlin 2027-10-31: 02:00
  CEST + 60 (start 120, end 180) is allowed against 0–24 and 2–3; 02:30 CEST + 60 (150 to 210) is allowed against 0–24
  and refused against 2–3 (ADR §6's fixtures).
- Holidays: next year's Neujahr and Christmas are closed without any insert; an opened holiday and a closed partial one
  behave (EW16).
- Idempotency: same key and hash → one row, same answer; same key, other hash → `key_reuse` (EG4); a reschedule retried
  with the same key moves once (EG2); a 15-minute move onto its own time is allowed (EG3); a move to the same time is a
  no-op; a forced reference collision retries (EG20).
- The tick against the owner's decision, sequentially in pgTAP (decide after tick: refused; tick after decide: no
  change) and as an `@real` test over two connections, each holding its transaction open with `pg_sleep` while the
  other waits on the row lock: one wins, one e-mail row (EG7); `requested` expires at
  `least(t + 24 h, starts_at − 30 min)` and is refused under 15 minutes (EW11); checks after the lock use
  `clock_timestamp()` (EG22).
- The offer is null for an unpublished, unconfirmed, un-onboarded, suspended or paused page, for a handle whose
  `public_page()` is null while `booking_settings.enabled` is true, for a hidden `profile.bookings` target and for a
  health answer "yes"; `hours` stays when the offer is null; the AVV grace reads `booking_dpa_versions` and keeps the
  offer at 29 d 23 h and drops it at 30 d 1 min (EW4, EW24, EG18d).
- Limits: escalation to `pending_code` per IP key, e-mail and account (EG11); at most 5 open holds per account, the
  sixth refused with `limit`, 429 (EG11); the IPv6 /64 key (EW10); the global per-address cap refuses; code resends at
  most 3 with tries kept, "Mehr Zeit" once (EG8); owner-added e-mails 20 a day, 5 for accounts younger than 7 days
  (EG9).
- A hold's code under manual approval goes to `requested`, under automatic approval to `confirmed`, under 15 minutes
  before the start to `expired` with its notice; a visit place's default approval is manual.
- Moves: the owner's moves leave `reschedules` unchanged; the visitor's third move is refused. The owner's add and move
  outside the hours succeed with `override` and return warnings; overlap and buffers stay hard.
- The outbox key with two reminders and code resends inserts no duplicate; a correction resets the confirmation row
  (no 23505, one row); a second and third `link_resend` of a day insert two rows (null `booking_id`), a retried one
  with the same `dedupe_key` none; reminder rows exist only for `confirmed` bookings; the claim with `reminders_on =
  false` supersedes due reminders and claims the rest (EW1, EW12).
- First sends: visitor functions return their rows already claimed; owner functions leave them unclaimed for
  `booking_notifications_claim_ids`; a direct call by an owner without the route is picked up by the job (EW2).
- Locks: a second session holding `booking_settings` makes `booking_create` fail with 55P03 within 3 s (mapped to 503
  `busy_retry` in B3).
- Grants: as `authenticated`, selecting `bookings.hold_code_hash` or `booking_settings.notify_code_hash` is refused.
- `reply_to_visible` defaults false and `notify_email` is unused until verified (EW21); no `ip_hash` column on `bookings`
  (EW22).
- The purge with a fixed clock clears name, e-mail, phone, address, note, `cancel_reason`, `email_hmac`, zone and
  outbox snapshots, and deletes `expired` holds that never confirmed after 1 day (EG18c, EW23);
  `booking_owner_forget` (EG18a) and `booking_visitor_forget` clear the same; the deletion trigger enqueues one
  cancellation per future booking with `sequence + 1` (EG19).
- RLS as visitor, customer, other customer and owner; no client insert, update or delete anywhere.
- `ai.test.sql`'s cron list includes the two new jobs (EW7).
- The hosted read-only counts of O.7a are recorded in `docs/SUPABASE_SETUP.md` before the change to `rules.ts` reaches
  the default branch (ADR §1's order; until then that change waits on the integration branch).

**Risks.** `btree_gist` on the hosted project (the migration enables it; O.7b applies it). Migration order against the
ADR 0124 branch: the timestamp is chosen at merge.

**Owner.** O.7a's counts before `rules.ts` reaches the default branch.

---

## Phase B3 — Slot engine, zones, holidays and routes (slices 2 and 3)

**Goal.** Everything visitors and owners talk to, complete and tested against the local stack before any screen.

**Work**

1. Slot engine (slice 2): `features/bookings/slots.ts` (pure), `zones.ts` (canonical names: Kiev → Kyiv, Calcutta →
   Kolkata, Godthab → Nuuk, Enderbury → Kanton), `zone-names.ts` (about 80 zones with de, en and ar city names),
   `holidays.ts` (16 states, Easter computus, partial holidays flagged), `week.ts` (default week from region and locale,
   week start), `format.ts`; fixtures `features/bookings/__fixtures__/zones.json` and `holidays.json`;
   `scripts/bookings-fixtures.mjs` (fixtures to pgTAP rows); `scripts/check-zone-parity.mjs` (Node offsets against
   `booking_zone_offsets` for 400 days).
2. Routes (slice 3): `proxy.ts` and `lib/creator-path.ts` (`creatorRewrite` `:57` maps `termin` and `termine`
   explicitly, before `isSecondPart` `:36`, to `/b/<key>` **whatever the flag says**, because once both are reserved
   slugs `isSecondPart` rejects them and the old project's `was` redirect would never be reached; the `/b/` handler
   reads the flag and the `was` list as ADR §1 "The old project address" says; the mapping copies the query,
   `proxy.ts:25`; `/b/` passes through as `/u/`); `lib/creator-language.ts` (the `~lang` key, shared with ADR 0124
   whichever lands first); `app/b/[key]/layout.tsx` (lang and dir only); `app/api/bookings/[username]/route.ts`
   (create, JSON for the island; the no-JS form posts to B4's server action, which calls the same `create.ts`) and its
   `slots`, `status` (**POST** with the idempotency key in the body, answering `{status, mail}` and never a receipt),
   `code`, `link` and `email` (correction, authorised by the manage token only) sub-routes;
   `app/api/bookings/manage/route.ts`, `app/api/bookings/ics/route.ts` (**POST**, the token in the body);
   `features/bookings/server/{create,availability,tokens,receipt,keys,normalise}.ts` (self-locating tokens
   `<id>.<mac>`: HKDF subkeys of `BOOKING_TOKEN_SECRET`, verified under it and under `BOOKING_TOKEN_SECRET_PREVIOUS`
   for 30 days; the manage code checked through `booking_id_by_reference`, never stored); every route maps 55P03 to
   503 `busy_retry` with `Retry-After: 2`.
3. `features/creator/public-page.ts`: **with the flag on**, `public_page_extras` replaces the `public_event_feeds` call
   (`:222`); with the flag off the call stays as today; when `public_page_extras` answers PGRST202 (a database migrated
   to `event_feeds` but not to bookings, the hosted state after O.6) the loader falls back to `public_event_feeds` and no
   offer, because `readFeeds` (`:216-227`) turns every error into no feeds and would drop every tour date. Two RPCs per
   render, as today.
4. `features/bookings/build-guard.ts` completed (ADR §16: a production build with the flag on and no Supabase keys or
   no service-role key fails); `lib/flags.ts` (`siteState().bookings` needs `supabaseEnabled`, the flag and the
   migration); the dated note in `docs/DECISIONS/0067-going-live.md` (ADR §2).
5. **An enforcing CSP on the new routes from day one** (EW20): `lib/csp.ts` gains `enforce` and `connectSelfOnly`;
   `next.config.ts`'s per-source headers give `/:username/termin`, `/:locale/termin`, `/:locale/p/:slug/termin` and
   `/b/:path*` an enforcing `Content-Security-Policy` (`connect-src 'self'`, `frame-ancestors 'none'`,
   `form-action 'self'`, `base-uri 'none'`, `object-src 'none'`).
6. `app/api/account/delete/route.ts` sends nothing synchronously; the trigger has enqueued, the route wakes the job in
   `after()` once B5 exists (EG19).
7. `app/api/limits.test.ts` gains every new route.
8. Until B5, the routes insert the first-send rows already claimed and nothing sends them; the claims lapse and the rows
   wait. This is harmless because the flag is on only locally, in CI and on previews, and nothing in B3 depends on a
   mail: the code confirmation, which needs the code from the e-mail, is proven in B5 with `readCapturedMail`; B3
   proves `booking_code` with a code taken from the test's own fixture hash.

**Acceptance** (SA-1, SA-5, SA-6, SA-7)

- Route tests for every answer of ADR §5's map: `taken`, `busy`, `closed`, `cap` → 409 with three nearest times;
  `notice`, `window` → 409 with their words; `service`, `option` → 410; `unavailable` → 423; page not public → 404;
  `limit` → 429 with `Retry-After`; `key_reuse` → 422 (EG5); 55P03 → 503 `busy_retry` with `Retry-After: 2`. Honeypot; a too-fast or missing form start leads to
  `pending_code`, never a refusal (EG12); cross-origin POST refused; body over 4 KB refused.
- `POST /api/bookings/<username>/status` with the key in the body returns `{status, mail}` only, for that account only,
  never a receipt; a GET answers 405 (EW19, EG6).
- Tokens: a link made under the previous secret verifies after rotation, one under neither secret is refused, a token
  for another booking id is refused (unit test); the e-mail correction without the manage token, with only the success
  address, is refused (route test).
- `POST /api/bookings/ics` returns the file for a valid token; a GET answers 405.
- An invalid `visitor_time_zone` is stored as null and e-mails use the creator's zone (EG15).
- **Concurrency** (`@real`, local stack): 20 parallel `POST /api/bookings/<name>` on one time, each with its own
  `x-forwarded-for`, give exactly one 201 and nineteen 409 `taken`; the same idempotency key twice gives one booking
  (EW6).
- Engine and SQL agree on every fixture and on 10,000 random cases (property test); the parity script is green for every
  offered zone against the local stack (EG14).
- Slot API p95 ≤ 300 ms for 7 days with 200 bookings in range, against the local stack.
- Proxy tests: the query is kept, the `~lang` key parsed, `/b/` passes through; `termin` and `termine` map to `/b/`
  with the flag off and on; flag off and a project renamed from `termin`: 308 to it; flag off and none: 404; flag on,
  no offer and a renamed project: 308; flag on with an offer: the flow (EW8).
- SA-8 on a local database migrated only up to `20261207100000_event_feeds.sql`, flag on: the tour dates show
  unchanged and no offer appears (the PGRST202 fallback); flag off: `public_page_extras` is never called.
- `e2e/security-headers-app.spec.ts`: the four new sources carry an enforcing CSP (EW20).
- `/api/account/delete` answers within 1 s for an account with 500 future bookings (EG19).
- Server logs of the run hold no e-mail, token, code or name (log capture test).
- Flag off: every booking address 404s except a renamed project's 308; the renderer calls `public_event_feeds` only;
  G.7's production-shape rows for bookings added. A production build with the flag on and no real accounts fails.
- Acceptance over HTTP against the local stack: a booking, a move and a cancel (the manage token from the create
  answer), with outbox rows queued and claimed. The code confirmation is B5's.

**Risks.** Engine/SQL drift (property test); Node's tzdata on Vercel versus Postgres's (parity script, again at launch).

**Owner.** Nothing.

---

## Phase B4 — The visitor's three steps, the block and the manage page (slice 4)

**Goal.** A visitor books from a creator page in three screens on a phone, with or without JavaScript, in de, en or ar,
in the creator's look, on v3 kit pieces in the creator tone.

**Work**

1. `app/b/[key]/page.tsx` and `error.tsx`; `features/bookings/visitor/**` (steps, code screen, success, island ≤ 12 KB);
   the progress `<ol>` with labels only ("Leistung · Zeit · Angaben") and the service as a separate summary line;
   step 1 as link cards (kit `Card` `interactive`, no radio group, no "Weiter"); step 2's "Wo?" and "Dauer" as compact
   one-line rows of links in the `Segmented` look; the date row (arrows and month above; seven columns with 0–2 px gaps
   from 360 px, five below; weekdays `short` in de and en, `narrow` in ar; "Datum wählen" opening `Calendar` in a
   `Sheet` with JavaScript and a link to `?view=month` without; the month grid instead of the strip from `md`, a
   `<table>` of links until hydration); unavailable days struck through with an en dash and the legend line;
   `TimeSlotGroup` with §6's zone line only when it applies (it names the zone, not a city); the step-2 bar (appears in
   place, `env(safe-area-inset-bottom)` padding, `scroll-padding-bottom` on the step); the language switch (names from
   640 px, a `<details>` below, a submit of the step's own form on step 3, hidden on the code screen and success); step
   3's inline button (no sticky bar) and § 312j labels by price mode and approval (ADR §8's table: en "Book with
   obligation to pay" / "Request with obligation to pay", ar "أرسل طلب الحجز" for requests); the notice in the
   creator's name; no dock, privacy bar or desktop QR panel on `/b`.
1a. The no-JS step 3: a server action in `app/b/[key]` that calls B3's `create.ts` and answers the success view itself
   (200, `no-store`), the manage token only in hidden form fields; 422 `key_reuse` and 503 `busy_retry` re-render step 3
   with the fields kept and a fresh key.
   **Items 1 and 1a built 2026-12-21** (`eeaa1dd..4268824`, behind the flag; ADR 0110 merge notes and "Verified", "Plan
   B4 items 1 and 1a"): the three steps, the code screen and the success view with and without JavaScript, in de, en
   and ar, against real accounts (`booking-flow-app.spec.ts`, desktop and mobile); the island at 11.6 of its 12 KB.
   Not drawn: "Termin ändern oder absagen" (item 2). Open for the rest of B4: items 2 and 3, item 6's other entries,
   the spec's demo half and the demo specs' lines (focus not obscured, icons-rtl, creator privacy) with item 3's
   example flows; B3's names `manage` and `ics` (reserve them or move the routes before go-live); DG2e's view without
   JavaScript (a failing render answers 500 with an empty page).
2. `app/[locale]/termin/page.tsx` (manage page and code form) with the checkout's header
   (`app/[locale]/checkout/layout.tsx`) plus the creator's avatar and accent ring; reschedule reusing step 2 with the
   booking pinned; "Neuen Termin buchen" after a cancel.
   **Built 2026-12-21** (`2534ba5`, `8cb1ebb`, `1a18983`, behind the flag; ADR 0110 merge notes and "Verified", "Plan
   B4 items 2, 3 and 6"): by link (also pasted into the open page) and by code form, with and without JavaScript;
   move, cancel or withdraw, "Meine Angaben löschen", the cut-off; `booking-manage-app.spec.ts` against real accounts
   on desktop and mobile. The success view still has no "Termin ändern oder absagen": the way in is the e-mail (B5).
3. `app/[locale]/p/[slug]/termin/page.tsx` and the example offers for Moritz Albrecht (`moritz-albrecht`), Coach Yara
   (`coach-yara`), Mira Sol (`mira-sol`) and Sarah Neumann (`sarah-neumann`); no POST leaves the browser; a "Beispiel"
   banner on every step, step 3 prefilled with example data, the button reads "Beispiel-Buchung ansehen", and the last
   screen says nothing was booked. Chili's preview keeps its outside link; his six services and thirteen options are a
   test fixture. **Since 2026-12-25** three examples have a flow: a lawyer's page keeps its outside booking link (ADR 0110
   §16, §17), so what is said below of `/de/p/moritz-albrecht/termin` holds for `/de/p/sarah-neumann/termin`.
   **Built 2026-12-21** (`dca633b`, `1dfa988`, `dca711a`): each example page's own booking link leads into its flow
   while bookings are on (no derived action); `booking-examples-app.spec.ts` (with and without JavaScript, widths,
   keyboard, focus, RTL, SA-7). Without JavaScript step 3 posts to the example's own action, which books nothing.
4. The block: `booking` in `packages/blocks/src/schema.ts`; `packages/blocks/src/booking.ts` (`withBookingOffer`,
   subpath export `@linkyo/blocks/booking`, no Zod value import); `blocksShownNow` (`packages/blocks/src/events.ts`);
   `features/directions/poster/booking.tsx` (server, the EventRow anatomy of `events.tsx`, every template; time on its
   own line, never truncated); `poster/desk.ts` `CANVAS_MEDIA`; the generic row fallback for Gallery, Stage and Mosaic;
   Laufbahn's row and `laufbahn-contact.tsx`'s `calendar` kind through `withBookingOffer` (after phase L).
5. `features/bookings/strip-links.ts`, `video-link.ts`; messages `booking.*` in de, en and ar.
   **Items 4 and 5 built 2026-12-21** (`585e202..9360fc8`, behind the flag; ADR 0110 merge notes and "Verified", "Plan
   B4 items 4 and 5"): the derived action and the block's acceptance lines above hold for the block (byte-equal page
   without booking parts, one entry per kind, axe 0 in all 17 templates in their own schemes at 390 and 1440, +0 B on
   both creator routes, also under manual publishing). Open for the rest of B4: items 1–3 and 6, the dashboard
   previews and revalidation (B6), the block at 320, 360, 768, 1024 and in forced colours.
6. Budget entries for `/b/[key]`, `/[locale]/p/[slug]/termin` and `/[locale]/termin` in `check-route-budgets.mjs`;
   `lighthouserc.json` `/de/p/moritz-albrecht/termin` mobile and desktop as errors (0.9 / 1.0).
   **`/b/[key]` budgeted 2026-12-21** (`c7e0283`): its page code at most 35 KB and the island at most 12 KB gzip (16.5
   and 11.6 KB); the other two entries and Lighthouse follow items 2 and 3.
   **All three budgeted and Lighthouse added 2026-12-21** (`791cd69`, `40bc9e3`): the example flow 29.3 and 11.7 KB,
   the manage page 27.0 and 9.4 KB (an island counts what its page loads beyond its layouts). Lighthouse on
   `/de/p/moritz-albrecht/termin`: mobile 0.97–0.99 performance, 1 accessibility, LCP about 1.51 s; desktop 1, 1,
   about 0.37 s. **CLS 0 is not met** (0.0025 mobile, 0.0009 desktop: the fonts swap after the first paint), so the
   assertion fails and CI's Lighthouse job with it, until the flow preloads the faces it needs or the bound changes.
7. **RATE-1 (checked 2026-12-21, nothing to build here).** `lib/rate-limit.ts` counts in one server instance's memory,
   which Vercel's instances do not share. The booking guards (`features/bookings/server/guard.ts`, `ROUTE_LIMITS`) use
   it only as ADR 0110 §10's first row, the burst brake "per instance"; every limit §10 needs across instances is
   already in Postgres (`booking_limits`, `booking_limit()`: per IP key and account, per IP key across Linkyo, per
   e-mail, per account, open holds, link resends, manage-code tries), and the Vercel Firewall rule on
   `/api/bookings/*` is the owner's (ADR 0090's list, phase O). B4's visitor screens add no limit of their own; a new
   one goes into SQL, never into the in-memory brake. The other routes that rely on the brake alone are H2's (item 6
   there).

**Acceptance** (SA-1 to SA-8; the e-mail-dependent assertions run in B5)

- `e2e/booking-flow-app.spec.ts`, demo and `@real`: from `/de/p/moritz-albrecht` and from a real creator page to the
  success view in ≤ 3 screens; taps counted excluding text entry: ≤ 6 for a one-option service and ≤ 8 for Chili's
  fixture at 390×844, each path counted separately; Chili's fixture: Hausbesuch, then 90 minutes, with the address
  field and the first time visible at 360×640 without scrolling (DW4; with a price the line on how to pay comes on top,
  [ADR 0143](DECISIONS/0143-withdrawal-for-appointments.md)); a date six weeks out in three taps, with and
  without JavaScript (`?view=month`); a deep link with `service`, `place` and `minutes`; with one service step 1 shows done with "Ändern" and
  the steps are never renumbered (DW6); without JavaScript; keyboard only.
- The language switch: an Arabic visitor of a German page books in Arabic, `lang` and `dir` follow, no cookie (DG1);
  at 320 px avatar, name and the `<details>` switch share one row; on step 3 the switch keeps every typed field and no
  field value appears in an address or a server log; no switch on the code screen and the success view.
- Without JavaScript: a resubmit after Back with a used key re-renders step 3 with the fields and a fresh key, never a
  dead end; the success view's correction form works and no token enters an address or the history.
- The progress shows three labels on one line at 360 px in de, en and ar; an 80-character service title wraps only in
  its summary line.
- Error states: a taken time returns to step 2 with every choice kept and three nearest times (EG5); a stale `?start=`
  (DG2c); a failing slot request shows the inline retry while the day links still work (DG2b); an empty window shows
  "Bis … ist nichts frei" and the contact ways (DG2a); a database outage renders `app/b/[key]/error.tsx` in the creator
  tone (DG2e); the unavailable state answers 200 with contact ways.
- The code screen (demo): `autocomplete=one-time-code`, `inputmode=numeric`, paste allowed, validity as a clock time,
  "Mehr Zeit" keeps focus and announces politely (DG2g).
- Approval mode: "Anfrage senden" (or "Zahlungspflichtig anfragen"), success "Anfrage gesendet, noch nicht bestätigt",
  no calendar links (DW9). Success view: the full address on first render, masked on a reload after 2 minutes,
  "Korrigieren" offered (DW10); the success address alone, opened in another browser context, cannot correct (only the
  manage token can); the status lookup is a POST.
- The creator page keeps its opening hours while the offer is null (bookings off, gate closed); a page with
  `hours_are_opening` and a studio place shows the D4.3 pill only after hydration, never in the cached HTML.
- Example flows: the "Beispiel" banner on every step, prefilled step 3, "Beispiel-Buchung ansehen", no request to
  `/api/bookings`.
- Manage page by link and by code form (EG17); GET on every manage address changes nothing; after the cut-off no
  buttons and the API refuses; reschedule excludes the booking's own time; "Link erneut senden" answers the same for
  known and unknown addresses (DG2f, DG12).
- The derived action appears with the offer and disappears when bookings are switched off, also under manual
  publishing; a page without any booking part comes out byte-equal; at most one booking entry per kind (DW8, EW17).
- Widths 320, 360×640 with the keyboard open, 390, 768, 1024 and 1440; de, en, ar; each template in its own scheme
  (`colorScheme: "dark"` screenshots equal the page's own look) and the manage page in light and dark by system (DG3);
  motion both ways: one cross-fade, no slide, a still skeleton under reduced motion (DG13); forced colours: the chosen
  day, time, place and duration visible by glyph and border, an unavailable day by its strike and dash (DG5, SA-4);
  `focus-not-obscured-app.spec.ts` with the step-2 bar, on an iPhone viewport with a safe-area inset, the last evening
  time focused and fully visible; the step-3 button never covered (DG6); 44 px targets with seven day columns at 360 (DW7);
  `icons-rtl-app.spec.ts` with the week chevrons; Latin digits and the Gregorian calendar in ar.
- axe 0 (SA-3) on every step and on the booking block in all 17 templates (DW3).
- `e2e/creator-privacy-app.spec.ts` on the creator page, `/termin`, the manage page and the example flow: 0 cookies,
  0 foreign requests, no storage writes; example flows send no `/api/bookings` request.
- Budgets: creator page code +0 B on `/u/[username]` and `/[locale]/p/[slug]`; `/b` and the example flow ≤ 35 KB page
  code; the island ≤ 12 KB gzip; no `zod`, no `@linkyo/blocks` root value import, no date library (import graph);
  manage page within the checkout budget; Lighthouse `/de/p/moritz-albrecht/termin` ≥ 0.9 performance, 1.0
  accessibility, LCP ≤ 1.8 s, CLS 0.
- SA-7: with the flag off the example flows 404, no derived action, no block drawn.

**Risks.** Example mode must never look like a working booking (the note on the last screen and in the button's
description). Custom domains (ADR 0125) map `/termin` once that branch lands.

**Owner.** The § 312j words and the notice carried a mark until the owner released them on 2026-12-25
([ADR 0142](DECISIONS/0142-owner-releases-legal-texts.md)); nothing blocked the merge.

**Built after it (2026-12-25), paid appointments and the withdrawal** ([ADR 0143](DECISIONS/0143-withdrawal-for-appointments.md)): step
3 with the right to withdraw, the box for the early start and the order above the button; the confirmation as the contract;
"Vertrag widerrufen" at `/termin` in one form; the choice per service, the card "Widerrufe" and the proof for the creator;
the version `2027-01-15` of the contract. Numbers in ADR 0110, "Verified".

---

## Phase B6 — Dashboard "Buchungen", Home, welcome flow, editor (slice 6)

**Goal.** One central place for every appointment, set up from one sheet, in the console palette, built in a lane beside
B4.

**Work**

1. The place `bookings`: `features/app/routes.ts` (`SectionKey`, `SECTION_HREF`, `ROUTES`, `routes.test.ts`,
   `isGrownPath`), `features/app/nav.tsx` (`PLACES`), `features/app/gate.tsx` (`SPLASH_NAV`), `app.nav.*`, `app.meta.*`,
   `helpFor`; `app/[locale]/app/(shell)/bookings/**`.
   **Built 2026-12-21** (`64a9c12`, `45625a5`, `c110d99`, behind the flag; ADR 0110 merge notes and "Verified", "Plan
   B6 items 1, 2 and 2a"): the place in the rail and the loading frame, its four panes in the section panel and as
   tabs at every width; without the flag no place, no words in the page and a real 404 on all four addresses
   (`features/errors/gated-routes.ts`, SA-7 in the demo and in the production shape). `helpFor` names no article
   until B8 writes Buchungen's help group, so the rail's "?" opens the help page.
2. `features/app/bookings/**`: the `BookingsClient` interface with demo and real implementations; **four panes**
   (ADR §14), named **Übersicht · Leistungen · Zeiten · Optionen** so no breadcrumb reads "Buchungen › Buchungen" and no
   second "Einstellungen" competes with `app.nav.settings`: Übersicht (agenda grouped Heute, Morgen, Diese Woche, Später
   in `DataList`; filter Anstehend · Anfragen · Vergangen · Abgesagt in `Segmented`; service filter; search by name,
   e-mail or reference in the RPC body; "Gehe zu Datum"; the read-only `TimeGrid` from `md` in landscape and from `lg`;
   detail as a pane from `lg`, a `Sheet` below, with "Gebucht von"; status history; e-mail states; **Verschieben as a
   pushed view inside the same sheet or pane** with "‹ Zurück", step 2's pieces in the console tone, the visitor's zone
   line and "Datum wählen" expanding inline on phones (ADR 0061:139's sheet-stack risk); Absagen with a toast that names
   the person ("<Name> wird per E-Mail informiert", or "Ohne E-Mail · bitte selbst informieren"); Annehmen/Ablehnen;
   Nicht erschienen; Zu meinem Kalender; Angaben löschen; Buchung eintragen (only overlap and buffers hard, the rest
   warnings with "Trotzdem eintragen"); "Abwesenheit eintragen"; CSV), Leistungen (services with options, places; "Mehr
   Optionen"; a visit place's "Hausbesuche erst bestätigen (empfohlen)", on by default), Zeiten (zone `Combobox` with
   city names, week presets, "Sind deine Buchungszeiten deine Öffnungszeiten?", overrides, Abwesenheit, holidays with
   partial ones in Germany and ADR §6's note with a link to Abwesenheit elsewhere), Optionen (switch with each gate
   reason and its action, "Seite noch nicht veröffentlicht" → "Jetzt veröffentlichen" among them; rules, fields, texts,
   messages, calendars, legal, retention, "Auf meiner Seite zeigen").
   **Built 2026-12-21** (`591c46e` to `9d3d2d6`, `1f5881e`, behind the flag): all four panes with the demo's client and
   with real accounts (`bookings-dashboard-app.spec.ts`, `bookings-dashboard-real-app.spec.ts`, desktop and mobile; the
   Buchungen test in `console-theme-app.spec.ts`; G.3's reflow at 320). First load 386.8 to 388.5 KB of 420. **Open:**
   from `lg` the detail is the kit Sheet's side panel (modal, over a scrim), not a pane beside the agenda. Not drawn
   until they work: the calendars and the feed address (built in B7, items 3 and 4), the reminders (B5's scheduler)
   and the AVV's German text (B8's page; the summary and "Akzeptieren" are here). The e-mails read "Wartet" until B5
   sends them.
2a. `app/api/bookings/owner/route.ts`: every owner action that sends mail (add, move, cancel, decide, resend, the
   notification address's code) checks the user (`requireUser`, as `app/api/account/publish/route.ts` does) and calls
   the service-role function with the account's id first (`booking_owner_add(account, input)`, `_move`, `_cancel`,
   `_decide`, `_resend`, `booking_notify_email_start(account, email, global_hmac)`; granted to the service role only
   since `20261220120000_booking_review.sql`); it computes both HMACs of an address (the account's subkey and the
   global one), claims the rows it wrote through `booking_notifications_claim_ids` and sends them in `after()`; the
   e-mails go in `owner_locale`, the dashboard's interface language. Over the address's global cap a move, cancel or
   decision stands without its mail (`mailed: false`) and a resend or code answers `linkyo:limit` (`email`); a
   booking's e-mails are resent at most 3 times a Berlin day (`resend`).
   **Built 2026-12-21** (`3c6fe80`): the six actions and the move's live times (`times`, the move's days without the
   booking itself), in `features/bookings/server/owner.ts` behind the route; the place sets `owner_locale` to the
   dashboard's language when it opens (once the account has settings). The e-mails are claimed and left queued for
   B5's sender (`sendClaimed`), so their lease lapses and the outbox sends them once B5 lands.
3. The setup sheet "Buchungen einrichten" (ADR §14): Leistung (with "Aus deiner Seite übernehmen",
   `features/bookings/import-rows.ts`); **Ort, in detail** (studio address prefilled from the legal notice and marked
   "öffentlich auf deiner Buchungsseite"; video link or "Link schicke ich selbst"; visit area and travel times, approval
   manual; phone nothing more); Zeiten (zone from the browser, week preset from region and locale, Bundesland when
   German, the opening-hours question defaulting to "Nein", only "Ja" offering to replace free-text hours); Rechtliches
   (only the missing legal-notice fields inline via `missingLegalFields`, `features/app/legal.ts:31`; the AVV as a
   summary in the creator's language with "(Vertragstext auf Deutsch)" and the German text one tap away; the health
   question). Finish by state: ready ("Buchungen einschalten", the one-time notice of ADR §7, "Jetzt veröffentlichen"
   under manual publishing with a new block); page not public yet (the switch saved, the reason with its action);
   health "Ja" (its own finish screen with the existing outside-link field, the NextStep task changed to
   "Buchungslink eintragen").
   **Built 2026-12-21** (`5d737fa`, `dd6b3a9`, `862ac59`, `691de1a`, behind the flag; ADR 0110 merge notes and "Verified",
   "Plan B6 items 3 to 9"): `features/app/bookings/setup-sheet.tsx` with its four steps and three finishes, opened from
   the welcome flow, Home's task and the Optionen pane. **Open:** the AVV's German text is not linked until B8 writes
   its page (**built 2026-12-25**, ADR 0142: both whole texts open beside it); "Später" saves nothing; the demo starts empty so
   the place step is asked.
4. Home: one NextStep task "Buchungen einrichten" (`features/app/home/next-step.tsx`, no second checklist) and the card
   "Nächste Buchungen", compact (two rows and the link). **Until D5.1 lands the order is ProposalCard › the prepared
   banner › PublishPanel › "Nächste Buchungen" › NextStep**; D5.1 then places the card in its notice slot.
   `home-screen.tsx` reads only `my_bookings_state()`.
   **Built 2026-12-21** (`3d89e2e`, `b3afd3a`, `cd80fc3`): the task, the compact card (its rows open the booking
   in Übersicht) and the interim order; NextStep's eyebrow, bar and count share one row for every account, so its
   button sits at y = 392 (de) at 390×844 with the card. D5.1 has 8 px of margin left.
5. Reach on phones: the PWA shortcut second while the flag is on (`features/pwa/manifest.ts:102-108`), palette words
   `app.palette.words.bookings` (without "agentur"), Home's task and card. **No avatar menu** (none exists: ADR 0061
   removed the account dropdown, `0061-dashboard-restructure.md:70-78`, and the avatar is the Settings button,
   `features/app/shell.tsx:33`, `:343`, `:573`). A "Buchungen" row in Settings is **[owner: ADR 0061]** (owner decision
   18) and is built, as a status row opening the place, only if the owner allows it.
   **Built 2026-12-21** (`7e1ae7e`, behind the flag): the shortcut second, the palette words without "agentur". **Not built:** the
   Settings row [owner: ADR 0061], owner decision 18.
6. Editor: the booking block in the Add sheet (`features/app/add-search.ts` keywords "Terminbuchung Termin buchen
   Buchung Sprechstunde Kalender Leistungen", `add-sheet.tsx`) and its edit sheet; the editor and Design previews draw
   the block and the derived action through `withBookingOffer`; the one-time notice after switching bookings on ("Auf
   deiner Seite erscheint jetzt ein Buchungsbutton"); the publishing setting's and sheet's "always" strings name the
   booking button ("Buchungsbutton" / "booking button" / "زر الحجز").
   **Built 2026-12-21** (`7e1ae7e`, `827563c`, `e761fd6`, `d68f879`, behind the flag): the block once in the Add sheet (keyword "Termine" added so DW5's search
   finds it), its edit sheet, the previews through `withBookingOffer`, the notice once, the publishing strings.
   **Deferred:** revalidating the creator page when bookings change (ADR 0110 merge notes).
7. Welcome flow (`features/app/welcome-screen.tsx`, `features/app/kinds.ts`): "Buchungen über Linkyo annehmen" or "Ich
   nutze schon ein Buchungstool" for business, lawyer, marketing and coach; `shop` gets the optional question after its
   hours field; its free-text hours stay unless the creator answers "Ja" to the opening-hours question. **Since 2026-12-25**
   a lawyer is asked for the link of the practice's own tool alone (ADR 0110 §17).
   **Built 2026-12-21** (`1280384`, behind the flag): the question for the four kinds, the shop's optional switch after its hours
   (hint reworded in `accfaf7` so its label does not collide with the hours field's).
8. `lib/csv.ts`: one formula-safe `csvCell`, merging `features/app/stats.ts:172` and
   `features/admin/customers/stats.ts:185` (EG21); the two `de.json` template descriptions (`:2771`, `:2807`) reworded
   to "Terminbuchung"; the hatch utility in `packages/tokens` for closed time in the `TimeGrid`.
   **`csvCell` and `hatch` built early for item 2** (`5a0fc59`, `1b9a560`): both old exports call `lib/csv.ts`; the
   two template descriptions reworded in `db6dea7`.
9. Words (ADR §1, "One spelling, one meaning"): `creator.portfolio.contactCalendar` reworded to "Book an appointment";
   the Arabic tour-date feeds (`app.feeds.*`) reworded from "موعد/مواعيد" to "عرض/عروض"; the 113 "اً" in `ar.json`
   converted to "ًا" by a codemod, with a messages test that rejects "اً" and one that no booking string equals a
   checkout string; no sentence names the visitor "Kund:in".
   **Built 2026-12-21** (`db6dea7`; the English portfolio markup golden refreshed in `60c6682`).

**Acceptance** (SA-1 to SA-8)

- e2e, demo and `@real`: a new creator sets up bookings from the welcome flow and sees a bookable time on their page,
  scripted for three kinds (a coach with video, a lawyer with video, in whose place an agency since 2026-12-25, Chili
  with studio plus home visit), each at most 15 taps; the maximum is reported, never a median (DG7); the place-details sub-step for each kind; a page not yet
  public finishes with its reason and action; health "Ja" ends on its own screen with the outside-link field; the
  switch shows each gate reason with its action and the legal fields inline; owner move as a pushed view offers live
  times excluding itself, with the visitor's zone line, and Back works at each level on a phone and from `lg` (DG11);
  a move outside the hours saves after its warning and leaves the visitor's `reschedules` unchanged; cancel through
  `ConfirmDialog`, toast "<Name> wird per E-Mail informiert" (or "Ohne E-Mail · bitte selbst informieren") without
  Undo; accept and decline; an expired request answers "inzwischen abgelaufen" (EG7); no-show only after the start;
  manual add obeys the overlap rule, shows warnings for the other rules and the e-mail cap message; "Abwesenheit
  eintragen" blocks the time; a creator outside Germany sees no Bundesland and the note; CSV columns are right and a
  cell starting with `=` is written as text; search and "Gehe zu Datum"; a new booking made in another tab appears on
  focus and is announced; the detail shows "Gebucht von" and the status history (EG1); `booking_owner_forget` (EG18a).
  E-mail states read "Wartet" until B5.
- Home at 390×844 with "Nächste Buchungen" shown: NextStep's button above y = 400, in the interim order above.
- Words: typing "Termine" in the Add sheet finds "Termine & Tickets" and "Terminbuchung" with distinct labels;
  "buchung" in the palette opens Buchungen, "agentur" does not; the same in Arabic ("حجز" finds the booking block, "عروض"
  the tour dates) (DW5); the messages tests above.
- The editor preview shows the derived action once bookings are on; the one-time notice shows once.
- `e2e/console-theme-app.spec.ts`: no palette or `tint-*` class on Buchungen; the `TimeGrid` tells hours, breaks, time
  off, holidays, busy spans and bookings apart by fill step, hatch and words; status chips carry a glyph and a word
  (DG3). SA-2 at 320, 390, 768 portrait and landscape, 1024, 1440, 1920 in de, en, ar, light and dark; SA-3; SA-4 for
  chips, filters and the `TimeGrid`; touch targets; no horizontal scroll at 320.
- No motion added beyond `features/app/tabs.tsx`'s fade (DW14).
- Budgets: `/app` first load ≤ +0.6 KB; `/app/bookings` ≤ 420 KB gzip.
- SA-7: flag off → no place, shortcut, palette word, Add-sheet block or welcome question.
- The existing welcome-flow e2e stays green.

**Status 2026-12-21** (items 3 to 9; ADR 0110 "Verified", "Plan B6 items 3 to 9"): the three set-ups pass in the demo
(maximum 13 taps) and with real accounts (14, 15 and 15: **maximum 15 of 15**), on desktop and mobile; the place
sub-step, not public (paused in the demo, an unconfirmed address `@real`), health "Ja", the gate reasons, the creator
outside Germany, Home's y = 392, DW5 in de and ar, the editor preview and the notice, no motion (`no-motion.test.ts`),
SA-7 with the flag off and the welcome e2e all pass; `/app` +537 B of +600 B, Buchungen 387.4 to 389.1 KB of 420. Items
1 and 2's specs rerun green. **Not rerun:** SA-2's full matrix and SA-8's picture baselines for the English portfolio
label.

**Review of B4 and B6, 2026-12-21** (twenty-four findings; ADR 0110 merge note and "Verified", "Review of B4 and B6"):
every finding held and is fixed, each with a test that fails without it (`9e5c932` to `81691ff`). The dashboard: the
live values follow the signed-in account; a set-up account's task waits as "Buchungen noch nicht offen" instead of a
second draft; a request goes to the calendar as tentative; one live region; the week across the clock change; 44 px
choices, days and links on touch. The flow: the visitor's own clock and date on every step and in the success view;
the attempt's key never reaches a reloaded page; a request's mail words; `<bdi>` for what the creator wrote; the day
kept across a language switch; rings inside scrolling rows, 44 px for its small links; the times one arrow walk with
each time in view. Loading: one island per step (9.5 and 10.9 KB of 12), the month grid only on a tap, the pairing's
faces preloaded (CLS 0 on the example flow), ratchets on `/app` (338,900 B) and on the creator page code. CI: `@real`
on every real spec's test, the four specs and the polish tests in `e2e-bookings`. One fix broke §8's 360 × 640
acceptance on touch (Chili's first time 1.7 px below the screen); the phone run of the `@real` flow found it, and
`4339c37` keeps the rows at 40 px with a 44 px reach (633.7 px now). No migration; nothing changes with the flag off.

**Risks.** Home already has six NextStep tasks: the booking task shows only with the flag on. The phone tab bar stays as
ADR 0061 has it (D5.4).

**Owner.** Nothing for the merge; the tab question is D5.4; the Settings row is owner decision 18 [owner: ADR 0061].

---

## Phase B5 — E-mails, outbox, reminders and the scheduler (slice 5)

**Goal.** Every booking event reaches both sides by e-mail with a correct calendar invite; reminders run every 5 minutes
on any Vercel plan; nothing claims a mail that did not go. Built in a lane from B2 on; merged after B4 and B6, so the
flow's and the dashboard's mail assertions run here.

**Work**

1. `supabase/migrations/<ts>_booking_scheduler.sql`: `pg_net`; the enum `public.worker_job` (`bookings`, later
   `booking-calendars`; `storage-purge` and `report-digest` only in item 5's own migration); `worker_call(job)` with a
   constant path map, the origin check (`^https://[a-z0-9.-]+$`; `http://(localhost|127.0.0.1|host.docker.internal)`
   only while the Vault entry `worker_env` is `local`, which only the local script writes),
   `timeout_milliseconds := 5000`, execute
   revoked from `public`, `anon`, `authenticated` and `service_role`; `usage` on schema `net` and execute on its
   functions revoked from `anon` and `authenticated`; `linkyo-booking-notify` every 5 minutes;
   `booking_heartbeat_beat`; `supabase/tests/bookings_scheduler.test.sql`; the cron list in `ai.test.sql`.
2. `app/api/maintenance/bookings/route.ts` (GET and POST, `maintenanceAllowed()` from `lib/server/maintenance.ts:22`,
   which answers **404** to a wrong or missing secret (ADR 0097), **202 at once**, the work in `after()`: batches of 5 with a 60 s lease, stop claiming after 45 s, TEM delivery
   polling for up to 50 rows, the daily zone parity check, the heartbeat).
3. `features/bookings/server/outbox.ts` (inline send of the claimed first-send rows in `after()`, the owner route's
   rows through `booking_notifications_claim_ids`, the job through `booking_notifications_claim(max, lease,
   reminders_on)` with `reminders_on` from `siteState().bookingReminders`, `booking_notification_done`,
   permanent/transient handling, backoff 1, 5, 15, 60 minutes, at most 6 tries, per-kind expiry including
   `notify_email_code` and `calendar_stale`); `/api/account/delete` wakes the job in `after()`.
4. Templates `features/email/templates/booking-*.ts` and `email.booking.*` in de, en and ar (HTML `dir=rtl` in ar):
   creator texts through `strip-links.ts`, the From name sanitised, the video link through `video-link.ts`, "Diskrete
   E-Mails" subjects, Reply-To only when verified and switched on, the reference and the manage code in every visitor
   mail, no promotional line, links bold and never underlined; `booking-notify-code` (the notification address's code)
   and the owner's mails in `owner_locale`; the TEM fallback without a signed link; no `.ics` link in any e-mail (the
   invite is attached; add-to-calendar links carry no manage link).
5. **The two old maintenance jobs, in their own change** (owner decision 24): `app/api/maintenance/storage-purge/route.ts`
   and `report-digest/route.ts` exist, are POST only, already answer 404 to a wrong secret, and work synchronously
   (`drainStoragePurge(100)`, the digest's e-mails) before answering, so under pg_net's 5 s timeout a full queue would
   record timeouts. Both get the bookings route's shape: GET beside POST, **202 at once**, the work in `after()`, a
   heartbeat row. A separate migration `supabase/migrations/<ts>_maintenance_jobs.sql` adds their enum values and cron
   jobs (`linkyo-storage-purge`, `linkyo-report-digest`) and updates `ai.test.sql`'s cron list; a bookings rollback
   never touches it. Without the owner's yes, item 5 waits and nothing else in B5 depends on it.
6. The local Vault script (origin `http://host.docker.internal:<port>`, `worker_env = local`, `local-maint`), which first
   checks that `host.docker.internal` resolves from the database container (a `net.http_get` to the dev server and its
   row in `net._http_response`); where it does not (a hand-started `dockerd`), `scripts/local-booking-timer.mjs` calls
   the route every minute instead, and the pg_cron → host path is proven on a machine where it resolves.
   `siteState().bookingReminders` (`LINKYO_BOOKING_REMINDERS=on` and a heartbeat under 15 minutes); the reminder
   settings and every reminder sentence in the flow, help and pricing shown only then, and the job's claim follows the
   same switch.
7. **MAIL-1 (major, from the skill search of 2026-12-21): never resend blind.** `features/email/tem-sender.ts:70-71`
   classes a timeout or a lost connection as `transient`, so the outbox would try again although TEM may have accepted
   the first send, and a visitor would get the e-mail twice; TEM has no idempotency key. After a timeout or a lost
   connection the row is not retried as it is: the outbox reconciles first through TEM's "List emails"
   (`GET …/regions/{region}/emails` with `mail_rcpt` = the recipient, `since`/`until` around the attempt, `subject`
   and `search` narrowing to this row's subject and reference). One match proves the send: the row takes its id and
   goes on as sent. No match after TEM's listing has caught up (a second look after a minute) proves nothing sent:
   then, and only then, the row is retried. Anything else (the listing fails, several matches, no way to tell) marks
   the row `unknown` for a manual check in the console and never resends it. Only a 429 or a 503 (TEM said it did not
   take the mail) keeps the backoff; a 500, 502, 504 or 408 can come after TEM stored the mail and is settled like a
   timeout (B5 review R1).
8. **MAIL-2 (minor): right-to-left survives Gmail.** `features/email/templates/render.ts:216` puts `lang` and `dir`
   only on `<html>`, which Gmail drops, so an Arabic e-mail would read left to right there. Every template sets `lang`
   and `dir` on the body's first wrapper too (the column `div`), and the booking templates of item 4 inherit it.
9. **MAIL-1b (major, found 2026-12-21): a sender that stops between TEM and its mark.** MAIL-1 covers a send that
   timed out, not a sender that stops after TEM accepted the e-mail and before `booking_notification_done` (a function
   frozen in `after()`, a crash): the row stays `queued` under a claim whose lease runs out, and the next claim would
   send it again without asking. Every claim is recorded as an attempt when it is taken (the pre-send marker
   `attempted_at`, written by a trigger for every path: rows inserted claimed, the job's claim, the claim by id, a reset
   with a claim). A claim taken over a row whose earlier claim no `done` cleared moves that attempt into `unsettled_at`,
   and the sender settles it through TEM's List emails before anything goes again, under MAIL-1's rules (one match:
   sent with that id; nothing on two looks a minute apart: due again; a failing list or several matches: `unknown`).
   A row that reaches its expiry while unsettled becomes `unknown`, never `expired`. A deliberate reset of a row that
   had left `queued` (the owner's resend, the visitor's correction) starts clean.

**Acceptance** (SA-1, SA-6, SA-7; plus the B4 and B6 assertions that need mail)

- MAIL-1 units with a fake TEM: a send that times out after TEM accepted it is found through "List emails" and never
  sent again; one TEM did not take is retried once the second look finds nothing; a failing listing or two matches
  leave the row `unknown`, shown in the console, with no second send; a 429 or 503 keeps its backoff, a 500, 502, 504
  or 408 is settled like a timeout.
- MAIL-2: every rendered e-mail in ar carries `dir="rtl"` and `lang="ar"` on `<html>` and on the body's first wrapper
  (a unit over every template), in de and en `ltr`.
- MAIL-1b units with a fake TEM and a fake clock: a first send claimed at insert whose sender stopped after TEM took it
  is, once its lease lapses, found through "List emails" and marked sent with TEM's id, with no second send; one that
  never reached TEM is sent once after two empty looks a minute apart. pgTAP: every claim path records `attempted_at`;
  a claim over a lapsed claim marks the earlier attempt unsettled; an unsettled row past its expiry is `unknown`; a
  reset of a finished row starts clean.
- Outbox units with a fake clock: each row sent once; two reminder values give two reminders (EW1); a move supersedes
  the old reminders; no reminder after the start when the job resumes late; none for a booking that is not confirmed,
  and none while `reminders_on` is false (EW12); backoff never past
  `expires_at`; a permanent 4xx fails at once (EG13c); the TEM call aborts at 8 s (EG13b).
- Inline send versus the job (EW2), where the race really is: pgTAP proves that a row claimed by the visitor function
  is skipped by `booking_notifications_claim` until its lease ends and that a `done` with a stale claim changes
  nothing; an `@real` test fires the create route's inline send and a direct job call at the same moment and finds one
  e-mail in the capture mailbox.
- pgTAP: `worker_call` accepts only the enum and the origin pattern, refuses `http://localhost:…` without `worker_env =
  local` and accepts it with it; nobody but its owner can execute it; `anon` and
  `authenticated` can neither select `net.http_request_queue` nor `net._http_response` nor execute `net.http_post`
  (EW3); the cron list (EW7).
- Local stack: pg_cron wakes the route (or the documented local timer, item 6) and the heartbeat is under 5 minutes
  old; with a wrong secret the route answers **404** and the heartbeat stays old, and the route joins the existing
  404-on-wrong-secret route tests of `app/api/maintenance/*`; the route answers 202 within 1 s and pg_net records no
  timeout (EW18).
- `@real` with `readCapturedMail`, in de, en and ar: the confirmation carries a parsable invite (`METHOD:REQUEST`,
  `SEQUENCE:0`, UID the bare UUID, ORGANIZER the booking sender with CN "<Name> über Linkyo", one ATTENDEE) (EW14,
  EW15); the creator's copy has the dashboard link and no manage link (EW13); a move gives the same UID and
  `SEQUENCE:1`; a cancel `METHOD:CANCEL` and `SEQUENCE:2`; deleting the account sends a `METHOD:CANCEL` with
  `SEQUENCE` one above the booking's; the code e-mail completes B4's code screen, and the code confirmation over HTTP
  moved here from B3 (a hold confirmed under manual approval becomes a request); the notification address's code
  arrives and confirms it; "Link erneut
  senden" and "Korrigieren" send what they promise (the corrected address gets the reset confirmation row, the old
  link is dead); the success line changes from "wird gesendet" to "gesendet" only after TEM (or capture) accepted, read
  through the status POST's `mail` (EW19); the owner's cancel from B6 puts the visitor's e-mail into the capture
  mailbox within 10 seconds through `POST /api/bookings/owner`; an Arabic dashboard's owner gets `owner_new` in Arabic
  on a German page; no e-mail holds an `.ics` link or a manage link in an add-to-calendar link; deleting an account mails every
  future visitor through the job (EG19); an owner text holding a URL arrives as "[Link entfernt]", a From name with
  "Support" falls back to the username (EG9); no remote content, only the allowed links; `dir=rtl` in ar; dark-mode
  meta in the shell (DG3).
- The dashboard shows "Wartet", "Angenommen", "Zugestellt", "Nicht zustellbar", "Nicht gesendet (zu spät)" from
  `my_booking_notifications`, never "zugestellt" before TEM says so (EG13d, EW25).
- With item 5 in: `storage-purge` and `report-digest` answer 202 within 1 s, run from pg_cron on the local stack
  (heartbeat rows), with files deleted only through `storage_purge`; their existing 404 tests stay green.
- SA-7: reminders are not offered while `LINKYO_BOOKING_REMINDERS` is unset or the heartbeat is stale.

**Risks.** TEM attachment rules (B1.4's answer); pg_net on the hosted project (O.7b); duplicate wakes (claims make them
harmless).

**Owner.** The **client matrix** needs a real transport: once O.3 is done, a person checks Gmail web and Android (light
and dark), Apple Mail on macOS and iOS (light and dark), Outlook.com (light and dark) and Outlook desktop (invite
accepted, moved, cancelled) and one corporate link rewriter (the manage code works), and records it in ADR 0110 (EG13e,
EG17, DG3). It is a precondition of B8's launch, not of this merge.

**Status (2026-12-21, lane `claude/blissful-maxwell-b5-emails`, before the merge with B4 and B6).** Items 1–4 and 6–9
built and proven on the local stack (ADR 0110 "Verified", plan B5); item 5 waits for owner decision 24. Where the build
differs: the revoke of schema `net` from `anon` and `authenticated` cannot run (Supabase grants it as `supabase_admin`;
the Data API's schema list and no client-executable caller keep clients out, proven by pgTAP and over HTTP);
`siteState().bookingReminders` is optional in `SiteState` (absent = off). After the merge with B6: the dashboard's
words for `sent` + `accepted` ("Angenommen"), `expired` ("Nicht gesendet (zu spät)") and the new `unknown` from
`my_booking_notifications`, and the reminder settings shown only with `bookingReminders`; the owner's cancel through
`POST /api/bookings/owner` is proven over HTTP here (the dashboard's button is B6's). The team console's view of
`unknown` rows is B8's (`admin_booking`).

**Wired into the dashboard (2026-12-22, after the merge with the release).** The detail's e-mail words come from
`my_booking_notifications` with `unknown` as "Unklar" (a line asks the owner to check; nothing offers to send it again)
and `sent` + `accepted` as "Unterwegs", not "Angenommen" (beside "Annehmen" it read as the booking accepted; ADR 0110,
merge notes); Optionen offers reminders, and the detail lists them, only while `siteState().bookingReminders` is on;
"Absagen" goes through `POST /api/bookings/owner` alone, once per booking, the booking's state being the guard (the
route takes no key for a cancel). Proven on the flag builds, demo and `@real`, desktop and phone (ADR 0110, Verified).

**Merge with the release (2026-12-22).** Item 1's migration is
`supabase/migrations/20261221110000_booking_scheduler.sql`: written as `20261221100000_…`, the version B6's
`booking_home.sql` already had, it moved one version on, after `booking_home`, which neither builds on it nor is built
on by it (`docs/SUPABASE_SETUP.md` entries 23 and 24, go-live steps 12 and 13).

---

## Phase B7 — Calendars without credentials (slice 7)

**Goal.** The creator sees appointments in their own calendar and their own busy times block slots, without any OAuth;
Google, Outlook and Apple covered in wave 1.

**Work**

1. `supabase/migrations/<ts>_booking_calendars.sql`: `public.connections` (`provider` `ics`, Vault secret, state, ETag),
   `booking_busy` (start and end only), `booking_calendar_add`, `booking_calendar_remove`, `my_booking_calendars`, the
   `booking-calendars` job every 15 minutes through `worker_call`; pgTAP `bookings_calendars.test.sql`; the cron list.
2. `app/api/maintenance/booking-calendars/route.ts`; `features/bookings/server/calendar-fetch.ts` (fetch through
   `features/ai/server/safe-fetch.ts` with `maxBytes` 8 MiB and a 15 s budget, conditional requests) and
   `ical-import.ts` (one linear parse; RRULE, EXDATE and RECURRENCE-ID over the booking window; transparent and
   cancelled events free; all-day busy by a setting; Windows zone names; the account's own booking UIDs dropped).
3. `app/api/booking-feed/[token]/route.ts` (webcal, upcoming plus the last 30 days, ETag and 304,
   `private, max-age=300`, rate limited; names only with `feed_includes_names`; never e-mail, phone, address or manage
   link); rotation and an end.
4. Optionen › Kalender: feed, up to three busy calendars by label and host, the stale note, `busy_stale`; Google and
   Microsoft only when `calendarProviders()` returns them (never in wave 1). The 6-hour alert is an outbox row of kind
   `calendar_stale` (`dedupe_key` per connection and Berlin day, null `booking_id`), sent by the B5 job with the
   `booking-calendar-stale` template in `owner_locale`.
5. Fixture exports from Google, Outlook and iCloud test calendars (recurring, all-day, cancelled and moved instances)
   in `features/bookings/__fixtures__/ical/`, made once by a person on the team with throwaway calendars.

**Acceptance** (SA-1, SA-2 to SA-4 on the Kalender pane, SA-6, SA-7)

- Parser units: RRULE, EXDATE, RECURRENCE-ID, transparent, cancelled, all-day, Windows zones, own UIDs dropped, an
  8 MiB file within the budget (EG16a); safe-fetch accepts `text/calendar; charset=UTF-8` (EG16d, a test only).
- Slots exclude every busy instance; buffers and travel apply against busy spans (EG16e).
- A slot request never fetches; an old copy schedules a refresh in `after()` and is served (EG16c); slot p95 unchanged
  with three calendars.
- A stale calendar shows "Kalender seit … nicht gelesen"; after 6 hours one `calendar_stale` row and e-mail a day (a
  second job run the same day inserts nothing); with `busy_stale = open` its days stay bookable, with `closed` they
  offer nothing (EG16b).
- Feed: a rotated token answers 404; no contact data and no manage link (EW13); names only when switched on.
- No "Verbinden" for Google or Microsoft anywhere (e2e over the dashboard and help).

**Risks.** Large or odd ICS files (cap, timeout, tolerant parse); VTIMEZONE definitions (IANA name when present, else
the offset).

**Owner.** Nothing in the accounts (Google and Microsoft are B9). Item 5 needs a person: three exports from throwaway
calendars.

**Status (2026-12-22).** Items 1 to 4 are built, reviewed and published (`4baf6840`) behind `NEXT_PUBLIC_BOOKINGS`,
which is unset on the live site; item 5 is open. SA-7: the production-shape table has 95 rows, and 94 of them fail with
the flags forced on. Where the build differs from the text, and the open risks, are in ADR 0110 (merge notes, plan B7);
the runs are under "Verified" there.

- **Item 1, built:** `supabase/migrations/20261223100000_booking_calendars.sql` (`docs/SUPABASE_SETUP.md` entry 26,
  go-live step 15) and `bookings_calendars.test.sql`. Added to the plan: `booking_settings.busy_all_day` and
  `feed_rotated_at`, `booking_feed_stop()`, `my_booking_busy(from, to)` for the week view and
  `booking_feed(token_hash)`.
- **Item 2, built:** the job (four calendars at a time), the refresh in `after()` when a slot read meets a copy older
  than 15 minutes, and the owner's "Neu lesen", at most once a minute per calendar.
- **Item 3, built:** the feed at `/api/booking-feed/<token>`. A creator can be called "feed", so it is no folder beside
  `/api/bookings/[username]`. The address is shown once, can be replaced and can be ended.
- **Item 4, built:** Optionen › Kalender with the feed, the calendars, the all-day switch and `busy_stale`; the busy
  times in the week view; the stale e-mail in de, en and ar; the help article `kalender`. `calendarProviders()` returns
  nothing, so no screen offers a Google or Microsoft account. `closed` offers no times at all while a calendar has not
  been read for 30 minutes.
- **Item 5, open (a person on the team):** `google.synthetic.ics`, `outlook.synthetic.ics` and `icloud.synthetic.ics`
  are written by hand after the providers' formats. Real exports from throwaway calendars replace them, as the README in
  that folder says; their expected spans go into `ical-import.test.ts`.

---

## Phase H2.1 + H3.1 + H3.3 — Before the bookings flag

**Goal.** The team cannot reveal visitor data without a second factor, client errors are seen, and the owner sees the
health of mail and jobs, before any real booking exists (design critique W11).

**Work**

1. **H2.1 Team MFA.** Supabase TOTP enrolment and verification in the console gate (`features/admin/session.tsx:41-90`);
   `<ts>_team_mfa.sql`: `has_permission()` / `require_permission()` (`supabase/migrations/20261119100200_team.sql:52-73`)
   require `auth.jwt()->>'aal' = 'aal2'`; a step-up check (a TOTP verification within 10 minutes from `amr`) for role
   changes, customer deletion, refunds and cancels, and later `admin_booking_contact`, `admin_booking_cancel`,
   `admin_booking_find`; pgTAP refusing aal1 for every `admin_*`; a TOTP helper in `e2e/real.ts` so every `@real` admin
   spec enrols; the enrolment step shows only when the migration is present; the recovery path (a second owner, the
   Supabase dashboard reset) written in `docs/` before enforcement; `linkyo-team-console` skill and ADR update.
   **Enforcement is a setting, not a migration**: the migration adds `team_settings.mfa_required` (default false) and
   the aal2 checks apply only while it is true; the owner switches it on with a one-line SQL snippet in
   `docs/SUPABASE_SETUP.md` after every member has enrolled (O.7e). The migration itself therefore applies in timestamp
   order with all the others (O.7b) and can never hold up a later migration or lock anyone out on the day it is applied.
2. **H3.1 Client error beacon.** `POST /api/client-error` (first-party, cookie-free, no personal data, rate-limited,
   Frankfurt) from `app/[locale]/app/(shell)/error.tsx` (`:11` drops the error today), `app/global-error.tsx` and
   `unhandledrejection` in `instrumentation-client.ts`, via `sendBeacon`; `<ts>_client_errors.sql` with a purge job
   (cron list); the route answers 204 and drops the report while the migration is missing; a Datenschutz line that
   the owner releases. Creator pages and `/b` send nothing (ADR 0110 §21).
3. **H3.3 System card.** Owner-only card on the console Overview (`features/admin/overview-screen.tsx`):
   `admin_system_state()` in `<ts>_system_state.sql` (reads `booking_heartbeat` and the outbox counts when those tables
   exist, `to_regclass` guarded); reports form, e-mail transport, payments, statistics, booking flag, heartbeats per job,
   failed and undeliverable sends, zone parity, last runs; red when the bookings heartbeat is older than 15 minutes.

**Acceptance** (SA-1 to SA-4 on the console screens touched, SA-6, SA-7)

- pgTAP: with `mfa_required` true every `admin_*` refuses aal1, with it false they behave as today; only an owner with
  the snippet runs only as the database owner; step-up functions refuse a verification older than 10 minutes.
- e2e: enrolment, sign-in with the code, step-up before a role change; the recovery document exists.
- A forced dashboard crash writes one row without query string or address; the beacon adds ≤ 0.3 KB to `/app`'s first
  load; with the migration missing the route answers 204 and stores nothing.
- The System card turns red with a stale heartbeat row and green with a fresh one; it is absent for non-owners.

**Risks.** Locking out the founder: the recovery path is written and tried locally before the migration goes to O.

**Owner.** O.4 (TOTP on), O.6 (second owner), O.7b (the migrations, in timestamp order), O.7d (the heartbeat before the
flag), O.7e (team enrols, then the setting), O.7e2 (failure reports); owner decision 25.

**Status (2026-12-23).** All three items are built, reviewed, through the full gates and published dark: the second
step is no must until the owner makes it one, the failure reports' switch is off, and the migrations are not applied to
the hosted project. The decisions, where the build differs from the text above, the measured bytes, the reviews, the
gates and the risks are in [ADR 0128](DECISIONS/0128-before-the-bookings-flag.md).

- **H2.1, built:** `20261224100000_team_mfa.sql` (entry 27, go-live row 16) with `team_mfa.test.sql`; the gate's cards
  and the code dialog (`features/admin/mfa/**`); the key button on Team & Rechte; [TEAM_MFA.md](TEAM_MFA.md).
  Different from the text: only the member's **registered** factor counts, and registering it needs the code typed
  from the mailbox; `admin_me()` answers without the second step, with no permissions, so that the gate knows what to
  ask; the switch is `team_mfa_require(true)`, which refuses while anybody is missing; a fresh code is asked in 12
  functions, not for suspending or moderation. With the switch off nobody is kept out: every card can be skipped, and
  no action asks for a fresh code.
- **H3.1, built:** `20261224110000_client_errors.sql` (entry 28, row 17) with `client_errors.test.sql`; the listener
  in the layouts of `/app` and `/admin` (`features/errors/client-error/**`), `POST /api/client-error`, the owner's
  list "Fehler im Dashboard" on Übersicht. Different from the text: a listener in two layouts instead of
  `instrumentation-client.ts` (which every page would load), `fetch` without cookies instead of `sendBeacon`, and a
  switch of its own, `NEXT_PUBLIC_ERROR_REPORTS`, off until the owner's approved Datenschutz section is on the site (O.7e2).
  With the switch off the route answers 404; on, it answers 204 and drops the report while the migration is missing.
- **H3.3, built:** `20261224120000_system_state.sql` (entry 29, row 18) with `system_state.test.sql`; the System card
  (`features/admin/system/**`, `GET /api/admin/system`), for owners only. While bookings are off their parts are grey,
  or green where a rehearsal has just beaten.
- **Added: the heartbeat before the flag.** Both booking jobs answered 404 while bookings were off, so O.7d's check
  could never have passed. With real accounts and `BOOKING_WORKER_SECRET` they now rehearse: 202 and one heartbeat,
  nothing sent (ADR 0110 §12 and §16).
- **Open:** a reader for the Arabic words; the owner's questions O1 to O8 in ADR 0128.

---

## Phase B8 — Team console, legal, marketing lines and launch (slice 8)

**Goal.** Switch appointments on for real accounts with the team able to support them and every claim on the site true.

**Work**

1. `supabase/migrations/<ts>_booking_team.sql`: `bookings.view` and `bookings.manage` (`role_permissions` rows, pgTAP
   counts, `customers.test.ts`, `admin.permissions.*` in de, en, ar); `admin_bookings_summary`, `admin_booking`,
   `admin_booking_contact`, `admin_booking_resend`, `admin_booking_cancel`, `admin_booking_find` (the last three with
   aal2 and step-up; `admin_booking_find` compares `visitor_email` in clear, because the team cannot compute the HMAC);
   the moderation pseudo-target **`profile.bookings`** in `admin_moderate`'s special case beside `profile.mediaKit`
   (`features/moderation/types.ts:42`, `media_kit.sql:77-107`): block ids may be any string (`schema.ts:172`) but ids
   starting with `profile.` are refused (`:808-809`), so a creator's block named `bookings` can never collide.
1a. `app/api/admin/bookings/route.ts`: the team's resend and cancel run with the member's JWT (aal2 checked in SQL) and
   claim their rows through `booking_notifications_claim_ids`, as the owner route does.
2. `app/[locale]/admin/(shell)/bookings/**`, `features/admin/bookings/**`, the nav item in `GROUPS.business` with
   `permission: "bookings.view"` and `requires: "bookings"` (`features/admin/shell.tsx:26`, `:35-48`); the customer detail tab; new `ActivityEvent` actions; the
   stopping dialogs offer "Künftige Buchungen absagen" (off until the team member turns it on; since 2026-12-25 for
   suspend too).
3. Legal: `datenschutz({ bookings })` and the AGB paragraph (`features/legal/texts.ts:158`, `:271`),
   `app/[locale]/(legal)/avv/page.tsx`, the notice template; every new passage marked until the owner releases it, and
   counted by the launch guard. **Built 2026-12-25** (ADR 0110 "The texts, and the last points before the first booking",
   [ADR 0142](DECISIONS/0142-owner-releases-legal-texts.md)); the texts on paid appointments and withdrawals with [ADR 0143](DECISIONS/0143-withdrawal-for-appointments.md).
4. Site lines, each only with `siteState().bookings`: `pricing.free.lines.bookings`; `/funktionen` group
   "Terminbuchung"; help group "Buchungen" (`features/help/articles.ts`: setup, hours and holidays, zones, changes,
   reminders, calendars, what visitors see, the bookers' data); the templates gallery category "Terminbuchung"
   (`features/examples/gallery-items.ts`). The home section waits for D3.3.
5. `scripts/check-bookings-live.mjs` (read-only: real accounts on, every migration applied in order, heartbeats,
   Vault without `worker_env`, `team_settings.mfa_required` on, parity, legal markers; it fails on a demo build);
   `docs/SUPABASE_SETUP.md` go-live steps with their checks; the skill `linkyo-bookings`; ADR 0110 accepted with
   "Verified"; README line.

**Acceptance** (SA-1 to SA-8)

- pgTAP: permission counts; masked reads ("J••• · j•••@g•••"); contact, cancel and find refuse aal1 and a stale step-up
  (DW11); `booking.contact_viewed` audited with the reference only.
- Console e2e: lookup by reference with status history and e-mail log; resend; reveal and cancel ask for the second
  factor; a report against `profile.bookings` (a creator's block with id `bookings` is unaffected); find by address
  returns the visitor's bookings with aal2 and step-up; the suspend dialog cancels future bookings when its
  switch is turned on (EG10).
- Flag on and off: snapshots of home, pricing, help, `/funktionen` and the gallery; every booking claim disappears with
  the flag off (SA-7).
- The launch check passes against the local stack and fails against a demo build; every go-live step of O.6b and O.7
  has its read-only check in the docs.
- Launch preconditions recorded: B5's client matrix, B1.4's TEM check, the zone parity against the hosted project.
- **On production after O.7:** one real booking end to end on a test page; the e-mails pass SPF, DKIM and DMARC; the
  invite lands in the creator's calendar and follows a move and a cancel; after O.7i a reminder arrives at
  T−24 h ± 10 min.

**Risks.** The release of the legal texts gates the flag, not the merge.

**Owner.** O.2 (legal texts), O.6b (real accounts) and all of O.7.

**Status (2026-12-23).** Items 1, 1a, 2, 4 and 5 are built, reviewed, through the full gates and published dark behind
`NEXT_PUBLIC_BOOKINGS`; numbers in ADR 0110 "Verified", "Release of plan B8". Nothing shows on the live site, and
nothing of it was run against the hosted project. What is left is the owner's: item 3 and O.7. Before the flag goes on,
`dashboard-fixes-app.spec.ts` ("exactly one next step") learns that Home counts seven tasks with bookings on.

**Differs from the text above** (contract of 2026-12-23): item 3 is not built. Legal texts are the owner's alone, so the
phase changes nothing under `features/legal` and adds no AVV page; ADR 0110 "Merge notes" lists what is missing and where
it goes, and the launch check reports it. The gallery's category is a prop of the gallery, not of its items. The launch
check answers "waiting" (exit 3) while only those texts are missing. "The last three" of item 1 that ask for a fresh
code are contact, cancel and find (as the acceptance and ADR 0110 §15 say), and with them "cancel the future bookings";
a resend asks for none. Five functions of earlier migrations are replaced whole, one more than planned
(`booking_cancel_all_future`, for the time an account with many bookings takes to go).

---
## Phase D2 rest — Design system v3 adoption (D2.3–D2.7)

**Goal.** Every existing screen composed from the v3 tokens and kit that D2.1–D2.2 introduced; one icon per meaning; a
correct theme switch; transitions where the motion rules allow them. The booking screens are already on v3 and are left
out of the codemods.

**Work**

1. **D2.3 Codemods:** `features/app/form.tsx` `SelectField` and `TextArea` → kit (and `features/moderation/report-form.tsx:7`
   off `features/app/form`); SwitchRow and SwitchListRow merged; the 99 hand-built surfaces → `Card`; redundant
   `tracking-tight`, weight and `leading-*` overrides removed; one `SectionHeader`; console panel switches on kit `Tabs`.
2. **D2.4 Icons:** ban list extended (ExternalLink, SquareArrowOutUpRight, Share2, Trash, SquarePen, PenLine…) in
   `packages/config/eslint/lucide-aliases.js`; meanings `themeLight`, `themeDark`, `themeAuto`, `hosting`; direct
   `lucide-react` imports outside `packages/ui` a warning, then an error after the codemod to `icons.*` (17 files under
   `features/marketing` today).
3. **D2.5 Theme:** `theme-color` follows the stored choice (`lib/theme-script.ts`, `components/theme-switch.tsx`); the
   website switch offers Automatic.
4. **D2.6 Transitions:** cross-document view transitions on marketing routes (opacity only, as
   `app/creator-motion.css`), under `prefers-reduced-motion: no-preference`. In the dashboard only ADR 0061's four cases
   (list moves, the push inside the Add sheet, the push into a Settings pane, a settled save status) may use
   `ViewTransition`, replacing their current motion and never doubling `features/app/tabs.tsx`'s fade.
   **[owner: ADR 0061]** motion on tab changes and other pushed screens; until answered none is added (design W14;
   ADR 0110 owner decision 20).
5. **D2.7** `/design` updated (no "Phase 0 · Fundament" badge); ADR "Design system v3" superseding the parts of 0076
   it replaces; `linkyo-design-tokens` skill updated.
6. If the brand decision is answered yes: D2.1.7's dark primary with its 3:1 test.

**Acceptance.** Lint: 0 warnings for direct lucide imports after the codemod; 0 hand-built card surfaces outside
`packages/ui` (a lint rule); SA-2 visual review sheets of home, signup, dashboard Home/Page/Settings, console Overview
(all widths, de/en/ar, light/dark); SA-3; SA-4 for Tabs and Segmented across the product; SA-5 with INP unchanged on
navigation (view transitions measured) and no budget grown; reduced motion: no view transition runs; SA-8 differences
only where named.

**Risks.** Wide codemods: one package per commit with screenshot diffs; fluid type changes Arabic line breaks.

**Owner.** D2.6's tab motion [owner: ADR 0061]; the dark primary [owner: ADR 0032, 0007].

**Status (2026-12-23).** Items 1 to 3 and 5 are built and reviewed on `work/d2` (`98cb9a67` to `807be317`, the review's
fixes after it), through the gates and published. Item 4 was measured and left out: neither the website nor the
dashboard uses view transitions. Item 6 waits for the owner's answer on the dark primary, and motion on tab changes for the one on ADR 0061.
Numbers in ADR 0127 "Verified (D2.3–D2.7)".

**Differs from the text above:** the booking screens went through the same codemods; only the visitor's manage page still
draws the kit's look by hand (ADR 0127, D2.3 point 2).

---

## Phase D3 — Website and sign-up funnel

**Goal.** A shorter, clearer, trustworthy website whose first phone screen can act, and a funnel with no dead ends.

**Work (by impact)**

1. **[owner: ADR 0043]** Hero and people search without real celebrities (`features/marketing/hero.tsx:15-21`, `:39`;
   `features/search/people-index.ts`): Linkyo's fictional examples plus the consented preview; a new ADR superseding
   0043; concept pages stay noindex and unlinked. Until answered the hero keeps its stack.
2. **[owner: ADR 0049]** First phone screen: `HeaderSignup` visible from the start on phones
   (`features/marketing/home.tsx:21`, `header-signup.tsx:108-150`) and the deck capped at about 50svh on phones so
   `#hero-cta` ends ≤ 844 px at 390×844 and ≤ 667 px at 375×667.
3. Home order: Hero → Templates strip → "So geht's in 3 Schritten" → TryIt → Buchungen (the real flow in example mode,
   titled "Buchungen direkt über deine Seite", shown only with `siteState().bookings`) → Pricing summary → FAQ (billing
   merged, at most 5 items, from help articles) → FinalCta; the three promises in one place; one container grid
   (`header.tsx:56-58`, `sections.tsx:35`, `footer.tsx:63`); one `SectionTitle` with an optional accent line; H1 800 on
   phones. **[owner: ADR 0051]** for replacing the bento tiles and **[owner: ADR 0031]** for open columns with
   hairlines instead of tinted panels; until answered the bento and tiles stay and the booking section is added after
   TryIt without removing anything.
4. Pricing: one prominent Free card with "now" lines only and a quiet line for Pro and the page service while payments
   are off; planned lines moved to `/funktionen`; a new `/preise` (`app/[locale]/preise/page.tsx`, en `/pricing`) with
   the comparison table (booking lines by `siteState()`), the billing FAQ and JSON-LD offers; header, footer and phone
   menu point there; `/#pricing` keeps scrolling to the summary.
5. Funnel: `ClaimForm` checks availability inline (debounced `usernameStatus`) **in real mode only** (production's demo
   shows no "frei" badge it cannot know); `/signup` shows the claimed address in a wrapping LTR `<bdi>` with a separate
   badge; "Ändern" 44 px; a visible e-mail label; the public `/login` without a password toggle (team only,
   `features/account/auth/login-form.tsx:158-173`); `auth.signup.terms` reworded (AGB agreed, Datenschutz informed) in
   de/en/ar, released by the owner (O.2); one name for the AGB everywhere.
6. **[owner: ADR 0047, 0048, 0049]** Header: logo · Funktionen · Vorlagen · Portfolio · Preise · Hilfe | Anmelden ·
   Registrieren (0049 keeps login out of the phone header); people search inside `/templates`; LocaleSwitch in the
   footer and phone menu; ThemeSwitch row in the phone menu.
7. Trust copy made accurate (`marketing.trust.items[0]`, footer "Gehostet in Frankfurt") in de/en/ar; one glyph per
   meaning (`icons.hosting`, `security`, `invite`) in the same order everywhere.
8. Templates gallery: the closing card's copy matches its button (`app/[locale]/templates/page.tsx:137-145`); strip
   shots per locale (`features/marketing/examples.ts`); the "Terminbuchung" category from B8.
9. Site pages: `/kontakt` gets a contact form through the route limiter of `/melden` **only while `emailDelivers()`**,
   else the address as today (no dummy form); the product-domain address in `features/legal/company.ts:13` once O.3
   exists; help articles the single source for the FAQ; `/sicherheit` `noindex` and out of `app/sitemap.ts` until O.2
   has released its sentences.
10. Localized slugs with next-intl `pathnames` (`i18n/routing.ts`; en/ar `/features`, `/help`, `/contact`, `/about`,
    `/security`, `/pricing`), 301s from the old en/ar paths, sitemap and hreflang updated.

**Acceptance.** Home on a phone ≤ 8 screens (from 13.4) once item 3's answer allows; "Cookie" ≤ 2 and "Kreditkarte"
≤ 1 in the home main text (test); the CTA box or header button inside the first viewport at 375×667 and 390×844
(after item 2's answer); taken and free claim paths in real mode, no availability badge in demo; `/login` without a
password toggle; 1440 px left edges aligned (G.6 leaves `KNOWN`); `/preise` axe 0 and valid JSON-LD; a 301 for every
old en/ar slug and no 404 in a crawl of the sitemap; `/kontakt` shows no form on a production-like build (SA-7);
Lighthouse `/de` and `/de/preise` mobile ≥ 0.9 performance and 1.0 accessibility; SA-2 (all widths, de/en/ar,
light/dark), SA-3, SA-8.

**Risks.** An SEO dip from slug changes (301s and hreflang); removing celebrity proof needs the owner's answer.

**Owner.** Items 1, 2, 3 (partly) and 6; item 9's address waits on O.3, `/sicherheit`'s index on O.2.

**Status (2026-12-23).** Items 4, 5 and 7 to 10 are built, reviewed, through the full gates and published: the page of
the prices ([0132](DECISIONS/0132-prices-and-promises.md)), the checked address
([0130](DECISIONS/0130-address-check.md)), the promises told once, the example strip in the visitor's language, the
contact form ([0131](DECISIONS/0131-contact-form.md), closed until its e-mail goes out and the privacy policy names it)
and the addresses in English and Arabic ([0129](DECISIONS/0129-localized-slugs.md)). Of item 3 the one line of edges, the
prices' summary and the booking section (hidden while bookings are); of item 6 the prices, the language and the look in
the frame.

**Waits for the owner's answer** (built defaults change nothing): the real people out of the hero, the search and the gallery
(item 1, ADR 0043); the sign-up form under the first sentence on phones (item 2, ADR 0049); the bento, the portfolio band and the
promise cards out of the home page, which brings it from about 11 to 7 phone screens (item 3, ADR 0051); the people search out of
the header (item 6, ADR 0047); a visible "E-Mail" label (ADR 0039). Before more people are sent to the sign-up: one sign-up with a
private address, to see that the code arrives (`docs/SUPABASE_SETUP.md` step 4). Not reached: Lighthouse 0.9 for `/de` on a busy
cloud machine (0.70 to 0.81 before and after; 0.99 on the live site), a warning until H1, which made it an error at 0.84.

---

## Phase D4 — Creator pages and the templates gallery

**Goal.** Creator pages that act on desktop as well as on phones, honest status, and a gallery that shows its designs.

**Work**

1. Desktop first view: when `opening` is set, cap the hero photo so name, sentence and first action fit at 1366×768
   (`features/directions/poster/hero.tsx:761`); 1366×768 in `e2e/hero-first-view-app.spec.ts`. **[owner: ADR 0093]**
   making `desktop: "canvas"` the default for portrait, mono and duotone heroes (0093 left the rollout as a later
   decision); until answered only the pilot pages use it.
2. `features/directions/poster/events.tsx:43`: the time on its own line (`<time>` "Sa · 20:00"), never truncated.
3. Status pill (`features/directions/poster/laufbahn-hero.tsx:134-137` always draws `bg-success`): a neutral dot without
   structured hours. "Jetzt geöffnet · bis 20:00" or "Öffnet Mo 09:00" only when the creator answered "Ja" to "Sind
   deine Buchungszeiten deine Öffnungszeiten?" (`hours_are_opening`) and has a studio place: bookable hours of a video
   coach are not opening hours. The words are **rendered on the client after hydration** from the `hours` that
   `public_page_extras` returns beside the offer (present while the offer is null too), never in the ISR HTML, where a
   cached "Jetzt geöffnet" would go stale within the hour; the server draws the neutral dot, so the swap moves nothing
   (CLS 0). One source with the booking block's `hours: true` (ADR 0110 §7).
4. Fonts on creator pages: Geist with `preload: false` in `app/u/[username]/layout.tsx`; only the pairing's display
   face preloaded; `font-mono` only in `code-box.tsx`.
5. **[owner: ADR 0094, 0101]** One foot bar: the dock merges into the privacy bar's row while both show
   (`features/directions/shared/dock.tsx`, `shared/privacy.tsx`). Until answered both keep their bands.
6. `<title>` of examples names the person (`app/[locale]/p/[slug]/page.tsx:77`).
7. Gallery: `template` on `GalleryItem` (`features/examples/gallery-card.tsx:17-35`), "Design: Nocturne" in the
   preview, a design filter (`?design=`); on phones no stats row and no second CTA, one count;
   `content-visibility:auto` on cards so faces load near the viewport.
8. Opt-in `mode: "auto"` for templates whose hero is not duotone or vivid (a CSS-only dark palette under
   `prefers-color-scheme`, viewport `colorScheme` `light dark`, both palettes audited), with its own ADR; `/b` follows
   it with the same CSS rule and no script (ADR 0110 §20).
9. **[owner: ADR 0011]** Retire the Gallery, Stage and Mosaic directions, or keep B4's generic fallback (the default).

**Acceptance.** The first action's top ≤ 700 px at 1366×768 and 1440×900 on every column template (e2e over the 17
templates); `/de/templates` first-load fonts ≤ 200 KB (from 490 KB); creator page fonts on Lou ≤ 120 KB (from 228 KB);
event time never clipped at 320 and 390; auto mode: axe 0 in both schemes on every opted-in template and on `/b` with
such a template (DG3); creator page budgets unchanged or lower; Lighthouse creator entries stay ≥ 0.9 / 1.0; SA-2,
SA-3, SA-8 with the named changes; an extra screenshot review of all 95 examples at 1440 if item 1's default changes.

**Risks.** A canvas default changes many examples' desktop look.

**Owner.** Items 1 (default), 5 and 9.

**Status (2026-12-23).** Items 1 to 4 and 6 to 8 are built and reviewed; items 1 (the canvas as default), 5 and 9 wait for the
owner and change nothing until then.

1. A lower picture on laptops ([0094](DECISIONS/0094-creator-page-conversion.md), "A lower picture on laptops").
2. The hour of a show on its own line ([0096](DECISIONS/0096-bigger-galleries-and-date-lists.md), "The hour of a show").
3. The opening line in the booking block and a white status dot ([0110](DECISIONS/0110-appointments.md) §7). It shows only once bookings
   are on and `20261227100000_booking_opening.sql` has run on the hosted project (`docs/SUPABASE_SETUP.md` entry 32, go-live step 21); until
   it has, `scripts/check-bookings-live.mjs` says "FIX".
4. Typefaces ([0134](DECISIONS/0134-a-creator-page-loads-its-own-typefaces.md)).
6. The tab of an example names the person: "Lou Ferreira · Beispielseite für … · Linkyo".
7. The gallery by design ([0029](DECISIONS/0029-gallery-redesign.md), note).
8. Automatic light and dark ([0133](DECISIONS/0133-automatic-light-and-dark.md)).

**Differs from the plan.**

- The opening line stands in the booking block, not in Laufbahn's head, whose status is the owner's own words.
- Pulse and Laufbahn have no auto mode: their heads are drawn for one.
- The hour of a show is a `<span>`, not a second `<time>`: one `<time>` stands for one show.
- Lou is measured on her page at its own address (85,024 B); the example page carries Linkyo's label in Geist and has 154,512 B.
- `/ar/templates` stays above 200 KB of fonts, because an Arabic page needs its four Arabic weights.
- Until the visitor's first move the names on the gallery's cards stand in Linkyo's typeface.
- A page whose hero has nothing to tap keeps its tall photo on a laptop.
- Four pages whose face fills the photo (Lina, Salma, Trump, Merz) needed a short fade besides a focal point.
- The opening days leave the database only for a page that shows them, and every save that changes them drops the page's cached copy.
  Neither was in the plan; without the second a day off still read "Jetzt geöffnet" for the first visitor.
- The answer "not found" below a creator's address hints Geist itself, because no page there does any more.
- An Arabic page hints its text face too, and an Arabic example the face its name is drawn in: those faces have no fallback of the
  same width, and the name re-wrapped when its own face came late (CLS 0.126 on /ar/p/elena-novak).

**Verified.** Unit and SQL tests, the phase's browser specs on desktop and phone, the specs of the pages it touches, the demo build within
its budgets and the production shape, on this branch (numbers in the commits). The full gate on the merged tree is still to come: root
lint, all unit tests, the whole browser suite, Lighthouse and the picture baselines have not run for this phase, and their numbers
belong here once they have.

---

## Phase D5 — Creator dashboard

**Goal.** Every function obvious, every screen one topic, laptops and tablets designed rather than stretched.

**Work**

1. Home (`features/app/home-screen.tsx:98-148`): one notice slot with a fixed priority — ProposalCard > a booking
   request lapsing within 2 hours > the prepared banner > PublishPanel with changes > others; this replaces B6's interim
   order (ProposalCard › prepared banner › PublishPanel › "Nächste Buchungen" › NextStep), whose y = 400 assertion D5.1
   keeps; "Nächste Buchungen" below
   the slot when a booking starts within 7 days or a request waits; NextStep keeps "Buchungen einrichten" as one of its
   tasks (design G9); PublishingIntro and InstallHint as compact rows; the next-step action "Inhalte hinzufügen"
   (`app.home.next.actions.links`, `home/next-step.tsx:83`).
2. **[owner: ADR 0063]** captions under the rail icons for `pointer-coarse` and from `desk` (0063 listed them as not
   built, with this follow-up named). **[owner: ADR 0061]** on Page from `lg` a primary "Hinzufügen" in the Screen
   actions (still one Add per width).
3. Design: the template grid capped at two rows with "Alle 17 Vorlagen zeigen" (`features/app/design-screen.tsx:290-296`,
   `features/directions/poster/template-picker.tsx`); Design ≤ 1.5 screens at 1440×900.
4. **[owner: ADR 0061]** Phone tab bar: Design becomes a view of Page ("Inhalt | Design", like Arbeiten), freeing a tab
   for Buchungen while bookings are on. Until answered Buchungen stays reachable through Home's task and card, the PWA
   shortcut and the palette (ADR 0110 owner decision 21). There is no avatar menu (ADR 0061 removed the account
   dropdown, `0061-dashboard-restructure.md:70-78`; the avatar is the Settings button, `features/app/shell.tsx:33`), and
   a Settings row is owner decision 18.
5. Tablets: Home two columns from a 640 px container; PhonePreview in a 320 px side column on Page and Design from
   720 px containers; 768×1024 in `e2e/dashboard-layout-app.spec.ts`.
6. Media kit on phones: an overview list with completion per part, filled parts collapsed (`features/app/media-kit/*`);
   the footer-link switch `aria-disabled` while the kit is off (`media-kit/status-panel.tsx:364-370`).
7. Settings: one order (plan, address, legal, visibility, account; a "Buchungen" status row between visibility and
   account only if owner decision 18 allows it, **[owner: ADR 0061]**); duplicated rows `lg:hidden`
   (`settings-screen.tsx:298-355`); Publishing its own pane (`/app/settings/publishing`); the compact save status as a
   worded pill (`features/app/shell.tsx:152`).
8. Stats grid `items-start` (`analytics-screen.tsx:465`) with the "Taps auf Termin buchen" line beside the bookings'
   conversions (ADR 0110 §21); the motion picker filtered by kind (`motion-picker.tsx:137`,
   `features/creator/motion-library.ts`); template previews per locale (`apps/web/scripts/capture-example-shots.mjs`).

**Acceptance.** NextStep's button above y = 400 at 390×844 with every notice on; Design ≤ 1.5 screens at 1440×900; the
media-kit phone overview in the first screen; e2e at 320, 360, 390, 768, 1024, 1440, 1920 in de/en/ar, light and dark;
SA-3; SA-4 for the tab bar, rail and segmented controls; `console-theme-app.spec.ts` green; `/app/*` budgets from G not
exceeded; SA-8.

**Risks.** Navigation changes need muscle-memory care: release notes in the changelog and a one-time hint.

**Owner.** Items 2, 4 and 7's Buchungen row (owner decision 18).

**Status (2026-12-23).** Items 1, 3, 5, 6, 7 (without the Buchungen row) and 8 are built and reviewed on `work/d5`
([ADR 0135](DECISIONS/0135-one-notice-at-a-time.md)). Four reviews with fresh eyes (a phone, a laptop, the failing states, the code)
followed; their findings are repaired, except three that need a decision (named in the ADR). Items 2, 4 and the row of item 7 wait
for the owner's answers (rows 17 and 18 of the owner table). No migration.

**Differs from the plan.**

- Six parts were there already and dropped: the task "Buchungen einrichten", Buchungen in the rail, the palette and the PWA shortcut
  (B6), Invite and the team area out of a laptop's Settings, Design's tabs from the kit (D2), and the SQL for the bookings' conversions
  (`my_booking_stats`, B2), which nobody had called.
- "Nächste Buchungen" stands under an open next step, not between the notice and the step: there the button stood at about 509.
- The two offers are cards under the next step that wait while there is a notice, not rows above it.
- The live page stands beside the screen from a window of 768 px, not from a 720 px container, and never on a low window: a phone held
  sideways has a container that wide too. Arbeiten has it as well, because it is the second view of Page.
- Two rows of the old cards would still have made Design 1,600 px long, so the cards are smaller there: six across, the whole picture.
- "Taps auf Termin buchen" is called "Klicks", the word Stats uses. "Nicht erschienen" is left out, because `my_booking_stats` counts
  it over all bookings and the rest over visitors' bookings only; it comes with the next migration of the bookings.
- No one-time hint about moved navigation: the moves wait for the owner, and the one setting that moved (manual publishing) was never
  on the live site. The changelog, the palette's words and the help article name its place.
- Also repaired: clicks on the page's own booking button were called "Entfernter Block" in Stats and on Home; "Pro kommt mit dem Start"
  still stood in the dashboard; the import box named an address it cannot read first.
- The pictures of the looks exist in English and Arabic too (32 files), except the one that belongs to Atelier.

**Verified.** Unit tests, the phase's browser specs and the specs of the screens it changes, in the demo with bookings, on this
branch. Still to come on the merged tree, their numbers belong here: the four gate builds with the byte budgets (Home within its
ratchet), the whole browser suites, the real-account specs, Lighthouse, the picture baselines and the whole matrix
(`e2e/dashboard-matrix-app.spec.ts`).

---

## Phase D6 — Team console

**Goal.** A console whose structure matches the work and never shows a failure as a fact.

**Work**

1. Error states: `LiveTeam` 'error' status, the customers store `failed`, try/catch around refresh
   (`features/admin/live.ts:52-55`, `:84`, `:118`; `session.tsx:70`), the reports screen's retry block reused;
   skeletons for tiles, lists and the customer header.
2. IA: "Vorbereitete Seiten" instead of "Creators"; Templates out of the nav; the bar grid built from the item count
   (`features/admin/shell.tsx:53-63`, `:375`). **[owner: ADR 0083]** phone tabs Overview · Customers · Inbox · More with
   one deadline queue (`features/admin/queues.tsx`); 0083 keeps Overview, Customers and Creators as tabs, which stay until
   answered.
3. Overview: money tiles and Subscriptions only with payments and `billing.view`; the views tile only when measured;
   attention rows only when non-zero (`overview-screen.tsx:211-337`); the System card of H3.3 stays first for owners.
4. Real kit `Tabs` for panel switches (customer detail, reports, orders, referrals, creator), `Segmented` kept for
   filters.
5. A URL state hook `useUrlState` for customers, detail tab, activity, reports, referrals, security, subscriptions.
6. Team: a role change staged with a `ConfirmDialog` listing gained and lost permissions (`team-screen.tsx:79-96`) and
   the step-up of H2.1; no dummy name field for real accounts, or a stored display name; invitations for people
   without an account.
7. Activity: keyset paging, search, filters including Money, Moderation, System and Buchungen; `admin_activity(before, …)`.
8. One account button with the RoleBadge, a ThemeSwitch in AccountMenu, a permission-aware palette; `/admin` sign-in
   titled for the team without the sign-up line (`session.tsx:55`); console dates with zone labels (`format.ts:40-41`).
9. Prepared pages: titled "Entwürfe auf diesem Gerät" and out of the phone tabs until H3.4 builds ADR 0016's phase 1.

**Acceptance.** Unit tests: an `admin_me` error, an `admin_customers` error and a thrown fetch each render the retry
block, never "0 customers"; `e2e/admin-phone-app.spec.ts`: back from a customer keeps filters and page, the role change
cancel path, Tabs keyboard and axe; the Overview on production-like flags shows no €0 tile; SA-2 (all widths,
de/en/ar, light/dark), SA-3, SA-4 for tabs; SA-6 real-mode console suite with TOTP.

**Risks.** The console is not visible on production without a team account: the real-mode suite runs locally.

**Owner.** Item 2's phone tabs.

**Status (2026-12-23).** Items 1 to 8 are built and reviewed ([0136](DECISIONS/0136-console-says-when-it-could-not-read.md)). Two things wait for the
owner and change nothing until then: the phone's tabs with one inbox (item 2), and inviting somebody who has no account (item 6). The migration
`20261228100000_activity_pages.sql` waits for its go-ahead (`docs/SUPABASE_SETUP.md` entry 33, go-live step 22); without it the log shows its last
300 entries and says so.

**Differs from the plan.**

- Item 9: the page is called "Vorbereitete Seiten", because half of it comes from the server; "Entwürfe auf diesem Gerät" names the drafts'
  part. It keeps its tab on the phone, as item 2 and ADR 0083 say.
- Templates are reached from the prepared pages and from ⌘K, not from the navigation.
- The palette finds sections, not customers: its list is on the screen before anybody types.
- The function is `admin_activity_page(...)` beside `admin_activity(integer)`, not a changed one: a console of before keeps working.
- A list of members or customers from before a failed read stays on the screen and says so; roles cannot be changed on it.
- Not in the plan, found by the walks through the joined build: open reports above 200 counted as 200, a member signed out when only the account's own
  row could not be read, lists crushed on tablets, reports and orders as one page of up to 104,000 px, letters at twice their size that ran out
  of the window on nine screens, the focus lost after a press.

**Left out.**

- Strips that scroll sideways end inside a word without a cue: that needs a mask in the kit and would change every strip of the dashboard.
- The empty state of the editor for a prepared page ("Füg ein Foto …" cut at 390 px, two buttons to add): the dashboard's own component.
- The sample booking in Arabic keeps a German service and place: a creator's own words are never translated.
- The role table names orders where orders are off: the right also opens the invite program, which is there.
- Paging customers on the server, `admin_bootstrap()`, prepared pages on the server: H2.4, H1.7 and H3.4.

**Verified.** Unit and SQL tests, the phase's browser specs on desktop and phone (the two that need a stand-in for Supabase by hand) and the demo
build, on this branch. The full gate on the merged tree is still to come: all unit tests, the whole browser suite, the `@real` suite with a
second step and Lighthouse have not run on the final state, and their numbers belong here once they have. The first load of `/app` has to be
measured again once D5 is merged: together they share its last bytes.

---

## Phase H1 — Performance

**Goal.** Fewer bytes and less main-thread work on the pages visitors and new creators load first.

**Work**

1. Zod out of client closures: `lib/is-email.ts` for the four client forms (`features/account/auth/signup-form.tsx`,
   `login-form.tsx`, `features/legal/cancel-form.tsx`, `withdraw-form.tsx`); client-reached schemas on `zod/mini`
   (`packages/blocks/src/schema.ts` and the 42 modules) or a single locale; a guard test that no `'use client'` closure
   imports `zod`.
2. Sign-up: requestCode, verifyCode, usernameStatus and the referral lookup through server routes or actions; no
   supabase-js with realtime on `/signup` and `/login`; `?look=`, `?kind=` and `?template=` resolved on the server
   (`app/[locale]/(auth)/signup/page.tsx`); DraftThumbnail and findLook lazy only with a draft.
3. Prefetch: the logo `prefetch={false}` on home; the header sign-up prefetch only on intent.
4. Home: the Playground hydrated on visibility (`features/marketing/features.tsx:17`), deck shots at quality 60 and
   cropped (`next.config.ts` `images.qualities`), hidden shots after the first advance; the decorative Arabic word as an
   inline SVG.
5. CSS split: `globals.css` base and kit; `marketing.css` (mk-*), `creator.css` (poster-*, lb-*) imported by their
   layouts with scoped `@source`; a CSS budget in the budget script.
6. Motion clips: phone renditions ≤ 250 KB with `poster` and play after load (`features/directions/shared/motion-island.tsx`),
   a byte cap for motion clips; Chili's page (now Atelier with its own clips: a row of three since 22 Dec 2026, in
   place of its film, 173 to 236 KB each, held to 250 KB by their recipe and tests) re-measured first.
7. Console: `admin_bootstrap()`; `next/dynamic` charts and editors; a 1.0 MB list-screen budget.
8. Flip G's ratchets to targets and `/de`, `/de/templates` to Lighthouse errors.

**Acceptance.** `/signup` ≤ 200 KB gzip JS; `/de` ≤ 300 KB including prefetch in 5 s; `/app/editor` and siblings
≤ 420 KB; no Zod chunk on those routes (budget report); local throttled Lighthouse `/de` TBT ≤ 300 ms and
`/de/p/chilimassage` LCP ≤ 2.5 s with performance ≥ 0.85; creator-route CSS ≤ 20 KB br (from 36.9); SA-8 unchanged
pictures; SA-3 unchanged.

**Risks.** `zod/mini` API differences in `@linkyo/blocks`: the blocks suite covers them; server validation unchanged.

**Owner.** Nothing.

**Status (2026-12-24).** Items 1 to 7 are built, in four packages: `base` first, then the dashboard with the team area, the
website with sign-up, and the creator pages. [ADR 0137](DECISIONS/0137-what-a-page-loads-first.md) has the decisions, what was
dropped and every number. Against `03772c17` of 23 December, gzip: page code `/u/[username]` 32.1 → 22.7 KB and
`/[locale]/p/[slug]` 34.9 → 25.6 KB; first load `/signup` 340.2 → 197.7 KB, `/login` 309.0 → 194.8 KB, `/app` 335.1 →
298.3 KB, `/app/editor`, `/design`, `/settings` and `/media-kit` 517 / 468 / 480 / 492 → 371 / 339 / 322 / 342 KB;
the first 5 s of `/de` 573.9 → 256.9 KB on a laptop, 556.0 → 256.9 KB on a phone. The style sheet of a creator page weighs
19.6 KB in brotli instead of 38.0, the booking flow's 20.9 KB. No page carries Zod in its first load. Pages are lighter and answer
sooner (blocking time of `/de` 317 → 150 ms); the largest picture does not come sooner.

Joined into one tree on 24 December:

- `work/h1-account`: the last choices of a sign-up count and not the first, the three cards of a creator's page are kept with the
  page, a build carries one account store, the last links of the website wait for the finger;
- `work/h1-small`: the sheets for blocks and the page in the phone survive a file that does not come, the team area's reads have
  30 s, and CI has a job for the specs that need a stand-in for Supabase (`e2e-stub`);
- `work/h1-fresh`: a saved change is told to the server, so the next visitor gets it, and what was being drawn meanwhile is
  dropped again;
- `work/invite-said`: an invite link opened again when its address has an account says so and leads to the log-in;
- `work/h1-close`: the limits, the records and the last repairs.

Item 8: `/de` is a Lighthouse error at 0.84 on phones and 0.9 with the desktop preset. **Open:** `/de/templates` stays a warning
at 0.9 (77 of 100 in the simulation, 100 in Google's own test of the live site); why, stands in ADR 0137 under "Lighthouse". Chili
Massage's page was not measured again after this phase.

**Differs from the text above.**

- Item 1: no `zod/mini`. The rules a page needs stand apart from the schemas, Zod is taken as a namespace, checks while somebody
  types are plain functions, and the browser formats messages with a small formatter of our own.
- Item 2: no new server routes, they existed. No library of accounts without a session cookie. `?look=`, `?kind=` and `?template=`
  stay in the browser, in a file that comes only with one of them: on the server they would make two static pages anew for every
  visitor.
- Item 3: while its first screen stands, the home page fetches no page for a click nobody made; hover, focus or a touch does. The
  same on `/templates`, `/kuendigen`, `/widerruf` and for the whole footer. A few links further down the home page are plain ones
  on purpose (ADR 0137, item 11).
- Item 4: the deck asks for five of nine pictures and the try-out phone's code comes with the first scroll. The pictures keep their
  quality, the playground is not split further (blocking time is far under its limit), and the Arabic word stays text.
- Item 5: creator pages and the booking flow have sheets of their own; `globals.css` stays whole for the rest. Two Tailwind sheets
  under one layout overrule each other, so there is no `marketing.css` that a page loads. New: the last error page names no sheet
  and no typefaces, because Next asks for those on every page.
- Item 6: phones get the small file, held sideways too. Amiri, the Arabic display face, is half as heavy.
- Item 7: no `admin_bootstrap()`; the doubled questions were the browser's. Five lists stay under 1.0 MB before compression; the
  overview, the reports, the bookings and the templates are held at what they weighed plus 15 KB.
- Item 8: the example page has no page-code ratchet any more, only the 35 KB of every creator page.

---

## Phase H2 rest — Security

**Goal.** The team area and accounts as hard as the data they hold. (Team MFA, H2.1, landed before B8.)

**Work**

1. **H2.2** CSP enforced on `/[locale]/admin/*`, `/api/admin/*`, `(auth)/*` and static marketing routes after a clean report
   window, as ADR 0090 planned (`next.config.ts` headers, `lib/csp.ts`); `e2e/security-headers-app.spec.ts` extended.
2. **H2.3 [owner: ADR 0016]** Least privilege: viewer loses `security.view` (and `customers.view` if the owner agrees); access
   counts updated. Until answered the role table stays.
3. **H2.4** Server-side console reads: `admin_customers_page`, `admin_customer(id)`, `admin_overview`, `admin_analytics`, a
   streamed CSV route; no full-table RPC to the browser (`features/admin/live.ts:107-129`).
4. **H2.5** Creators: "Alle anderen Geräte abmelden" (`signOut({ scope: 'others' })`) in account settings, real mode only.
5. **H2.6** `/melden` lean: kit `TextArea` (after D2.3), lazy `ReportForm`; a lint rule that `features/moderation`,
   `features/legal` and `features/bookings/visitor` never import `features/app/**`.
6. **H2.7 (RATE-1, from the skill search of 2026-12-21)** Shared limits where the in-memory brake is the only one:
   `lib/rate-limit.ts` counts per server instance, so a client spread over instances gets more than the limit. Review
   the routes that have no other limit behind it (`api/auth/code`, `auth/verify`, `auth/handoff`, `auth/password`,
   `admin/verify`, `import-links`, `link-metadata`, `reports`, `event-feeds`, `event-feeds/lookup`, `app/page`,
   `account/publish`, `csp-report`); where a limit protects people or money (sign-in codes, the team's verification,
   reports), count it in Postgres (a `rate_limits` table with a `take(key, name, max, window)` function, keys HMACed as
   today) or a Firewall rule, and say per route which. Bookings already count in SQL (B4 item 7).

**Acceptance.** Enforcing `Content-Security-Policy` on the listed paths and no violation reports from them over a week;
console network: no response holds more than one page of customers; `/de/melden` first load ≤ 750 KB uncompressed;
SA-1, SA-6, SA-7.

**Risks.** A missed source under an enforcing CSP: the report window first.

**Owner.** H2.3.

**Status (2026-12-24).** H2.2, H2.4, H2.5, H2.6 and H2.7 are built and reviewed:
[0138](DECISIONS/0138-enforced-policy.md) (the enforced policy), [0139](DECISIONS/0139-limits-for-the-whole-site.md)
(limits for the whole site) and [0140](DECISIONS/0140-console-asks-for-what-it-shows.md) (the console asks for what it
shows). Release 0 is live since 2026-12-24; release 1 switched the policy on for sign-in and the team area the same day
(`CSP_ENFORCED`), release 2 for the website. The dashboard and creator pages still only report. H2.3 waits for the owner.
What is still to do, in this order:

1. The gates on the joined tree, with the walks through the till and real accounts (ADR 0138, "Not proven yet"), and the
   first run of `browsers.yml` (Safari's and Firefox' engines); expect to repair the specs after that one.
2. Release 0 (this phase), then release 1 (sign-in and the team area) and, at the earliest a day later, release 2 (the
   website), each alone, each with the look of ADR 0138. The way back stands there in five steps and in
   `linkyo-qa-release`.
3. The two migrations: `console_reads` (step 23 of `docs/SUPABASE_SETUP.md`) with a backup first; `rate_limits`
   (step 24) once the privacy policy names the check values. The site works without both.

**Differs from the plan.**

- H2.2: no report window of a week. Our plan keeps Vercel's log for an hour and a report shows only what visitors
  happened to do, so walks through every address in three engines take its place, and the first hour after each release
  is watched. `/api/admin/*` goes with the team area. The same review added: one spelling per address, one place that
  says whether a picture is another server's, reports about our own host only, a new document on every way out of a
  booking page, and the browser's question about words not saved yet before the team area opens.
- H2.4: no streamed CSV route; the browser reads pages of 100 by id. `console_reads` also replaces `admin_customers()`
  in one line.
- H2.5: `signOut({ scope: "others" })` of the library reports success also when this device is signed out already and
  nothing was ended, so `features/account/sign-out-others.ts` asks the server itself. Look at it again when
  `@supabase/auth-js` goes past 2.119.0, also at the minute in which the library does not ask again after a failed
  renewal.
- H2.6: `ReportForm` is not lazy; without Zod the page is under its limit (655 KB of 750). `check-route-budgets.mjs`
  holds it, and lint refuses imports of the dashboard in strangers' pages.
- H2.7: five routes count for the whole site, the others stay in memory; ADR 0139 says why for each.

**Later work.** A small count of the policy's reports in the database (day, directive, mode, host, number; a migration),
so that somebody can read a week of them. The dashboard under the enforced policy.

---

## Phase H3 rest — Reliability and observability

**Goal.** Know when something breaks before creators or their visitors say so. (The client error beacon, H3.1, and the
System card, H3.3, landed before B8.)

**Work**

1. **H3.2** Web Vitals: `useReportWebVitals` in the locale and `/u` layouts to `/api/collect` (metric, rounded value, route
   pattern, device class; nothing personal); a per-route view in the console (ADR 0081 update); `/b` sends nothing.
2. **H3.4** Prepared pages, phase 1 of ADR 0016 (`prepared_pages`, `prepared_invites` hashed, RLS, one-button publish, import
   from this browser), its migration gated by `missingInDatabase()`.
3. **H3.5** A restore drill of the backups (O.4) into a scratch project, documented.

**Acceptance.** Web Vitals visible per route for a week; p75 LCP and INP recorded in ADR 0085's update; the prepared
pages flow in demo and real mode with pgTAP and e2e, hidden on a production-like build until its migration is applied
(SA-7); the drill documented with the time it took.

**Risks.** Error and vitals volume from bots: rate limit and sample.

**Owner.** The restore drill needs O.4.

**Status (2026-12-24).** All three items are built and reviewed
([0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md)). Nobody meets any of it yet: loading times wait for
`LINKYO_WEB_VITALS`, the team's prepared pages for their migration, and the live database has no backup to restore. What is
still to do, in this order:

1. The whole browser suites on the joined tree, Safari and Firefox, and a look at the new Arabic by a person who reads it every
   day. The unit tests, the database's and the specs of the changed screens are run. The release changes nothing for visitors.
2. The two migrations, steps 25 and 26 of `docs/SUPABASE_SETUP.md`, in their turn with the ones that wait before them. The site
   works without both. After step 26 each member presses "Für das Team speichern" once in the browser with their drafts.
3. The owner's switch for loading times (O.7e3). After a week of visits the 75th percentile of LCP and INP goes into the table in
   ADR 0085; that line of the acceptance is open until then.
4. The drill on a real backup, once O.4 is done; its time goes into `docs/BACKUPS.md`.
5. Owner decision 24, so the upkeep of the files runs by itself.

**Differs from the plan.**

- H3.2: no `useReportWebVitals`. It is code in every page, and its reports carry an id and an address; a few inline lines do it,
  and with the switch off they are not there. No sampling either: a closed list of kinds of pages, 30 reports a minute per
  address and 5,000 rows a day hold a flood. The checkout stays out too, not only the booking pages.
- H3.4: the pages of the code stay in the code and come first. The import is a button, not something that happens by itself, and
  brings a draft's invites along only for members who may invite. There is no switch: a page of the team is one that the database
  has.
- H3.5: the drill runs on our own computers and is the build team's part. The owner's part, on a real backup, is written down and
  open. The real database is never restored in CI: it holds real people.

**Later work.** A copy of the Storage files, which no plan of Supabase makes. How long a prepared page may wait for its person
(owner decision 21g).

---

## Phase B9 — Google and Microsoft two-way sync (wave 2, after O.8)

**Goal.** Instant free/busy and events in the creator's calendar, only once both OAuth apps are verified (ADR 0110 §13).

**Work.** `calendarProviders()` (a provider only with client id, secret, `*_VERIFIED=1` and the migration); OAuth routes
with PKCE and a 10-minute state row; refresh tokens in Vault (`connections`); free/busy when listing (60 s cache) and
before `booking_create` with a 1 s timeout; events written, patched and deleted through the outbox; `invalid_grant`
marks the connection broken and e-mails the creator; disconnect revokes; a local OAuth and calendar stand-in for e2e;
the Datenschutz section "Kalenderverbindungen" only while a provider is configured.

**Acceptance.** With providers unset no "Verbinden" anywhere (SA-7); with the stand-in: connect, busy honoured, event
created, moved, deleted, disconnect revokes; SA-2 to SA-4 on the Kalender pane.

**Risks.** Verification time; Microsoft tenants blocking consent without publisher verification.

**Owner.** O.8.

---

## Owner decisions

The booking decisions are ADR 0110's table "Owner decisions" (1–25); the build follows its defaults. This list adds the
programme's decisions. Every **[owner]** item keeps the existing ADR's behaviour until answered.

| # | Decision | Where | Default until answered | Recommendation |
|---|---|---|---|---|
| 1 | Programme order (ADR 0110 decision 17) | this plan | the order above | keep |
| 2 | Release of the legal texts: the booking texts are released ([ADR 0142](DECISIONS/0142-owner-releases-legal-texts.md)), with § 312j words and 90-day retention, without health services and professions bound to secrecy in wave 1; the sentences with a mark (O.2) | O.2, B8 | sentences stay marked | release before the bookings flag |
| 3 | Real celebrities in the hero and search (ADR 0043) | D3.1 | kept | replace with fictional examples |
| 4 | Domain, mailboxes, TEM | O.3 | no delivering mail | do it this week |
| 5 | Supabase Pro (backups) before real bookings (ADR 0110 decision 14) | O.4 | no real bookings, and no copy of the live database but one made by hand ([BACKUPS.md](BACKUPS.md)) | yes |
| 6 | Production keys and the waiting migrations 14–19 | O.5, O.6 | absent | yes |
| 7 | Bookings free on every plan (ADR 0110 decision 12) | B8 | free, equal caps | keep |
| 8 | Google and Microsoft apps (wave 2) | O.8, B9 | no control shown | later |
| 9 | Dark-mode primary teal 600 → 500, hover 450 (ADR 0032, 0007) | D2.1.7 | today's teal | yes, for 3:1 |
| 10 | Hero deck pause toggle on every device (ADR 0036, 0046) | D1.9 | no toggle, two rounds | yes, for WCAG 2.2.2 |
| 11 | Sign-up visible in the phone header from the start; deck capped; login in the header (ADR 0049) | D3.2, D3.6 | as 0049 | yes for sign-up; login stays off phones |
| 12 | People search out of the marketing header (ADR 0047, 0048) | D3.6 | in the header | yes |
| 13 | Bento tiles replaced by the booking section; open columns instead of tinted panels (ADR 0051, 0031) | D3.3 | kept; booking section added | yes |
| 14 | Canvas as the desktop default for portrait, mono and duotone heroes (ADR 0093) | D4.1 | pilot pages only | yes, after the 95-example review |
| 15 | One foot bar (ADR 0094, 0101) | D4.5 | two bands | yes |
| 16 | Retire Gallery, Stage and Mosaic (ADR 0011) | D4.9 | kept, generic booking row | decide by usage |
| 17 | Rail captions (ADR 0063); Page "Hinzufügen" in Screen actions (ADR 0061) | D5.2 | none | yes |
| 18 | Design as a view of Page on phones, a tab for Buchungen (ADR 0061; ADR 0110 decision 21); and a "Buchungen" row in Settings, which ADR 0061 ("One door per place", `docs/DECISIONS/0061-*.md:70-78`) does not allow today | D5.4, D5.7, B6 | tab bar unchanged; no Settings row; Buchungen through Home, the PWA shortcut and the palette | yes for the tab once bookings are live; the Settings row only as a status line linking to Buchungen |
| 19 | Dashboard motion on tab changes and other pushes (ADR 0061; ADR 0110 decision 20) | D2.6 | ADR 0061's four cases only | keep 0061 |
| 20 | Console phone tabs Overview · Customers · Inbox · More (ADR 0083) | D6.2 | Overview, Customers, Creators | yes |
| 21 | Viewer role loses `security.view` (and `customers.view`) (ADR 0016) | H2.3 | role table unchanged | yes for `security.view`; leave `customers.view`, without it the role has little to look at |
| 21a | Does the privacy policy name the check values against abuse (made from the IP address or the e-mail address, kept for about a day, not readable back)? ([0139](DECISIONS/0139-limits-for-the-whole-site.md)) | H2.7 | nothing is stored, each server counts alone; `rate_limits.sql` waits | yes, one sentence beside the one about the statistics |
| 21b | Limits of the hosted Supabase Auth (e-mails an hour, wait between two, sign-ins per address), a captcha there, and rate-limit rules in Vercel's firewall (does the plan allow them?) | H2.7 | our own limits, which hold for our routes alone | choose the numbers with SMTP; no captcha while nobody abuses it |
| 21c | Does `name+tag@…` count as `name@…` in the limits? ([0139](DECISIONS/0139-limits-for-the-whole-site.md)) | H2.7 | two addresses | leave it |
| 21d | The moving header takes a link to one's own MP4, the previews play it, visitors never see it ([0024](DECISIONS/0024-moving-picture.md), [0138](DECISIONS/0138-enforced-policy.md)) | H2.2 | as today | say so at the field, or copy the clip to our storage |
| 21e | Who looks at the site after releases 1 and 2 of the policy, on a real iPhone and in Vercel's live log, for the first hour? | H2.2 | whoever releases | the owner with the iPhone, whoever releases with the log |
| 21f | May we measure how fast our pages open for real visitors, and may the [draft](drafts/datenschutz-ladezeiten.md) go into the privacy policy? ([0141](DECISIONS/0141-loading-times-prepared-pages-restore-drill.md)) | H3.2, O.7e3 | off, no page carries the script | yes, with the draft released |
| 21g | How long may a prepared page be kept that nobody takes over? It is about a person who has no account yet | H3.4 | until a team member deletes it, then with its pictures | six months |
| 21h | Should the database itself keep the names of prepared pages, besides our own screens and routes? | H3.4 | our screens and routes | yes, in a small migration of its own |
| 22 | Reserved names already taken on the hosted project (ADR 0110 decision 15) | O.7a, B2 | migration stops | rename with a redirect |
| 23 | Real accounts on production (ADR 0110 decision 26; `docs/SUPABASE_SETUP.md` step 2) | O.6b | demo mode, no bookings | yes, once O.3's domain sends sign-in codes |
| 24 | Schedule `storage-purge` and `report-digest` through pg_cron (`<ts>_maintenance_jobs.sql`, after both routes answer 202; ADR 0110 decision 29) | B5.5, O.7b | the routes exist and never run | yes: files whose deletion failed or waits in the queue are otherwise never removed, nor the pictures of prepared pages that never came to be (H3.4) |
| 25 | Team MFA enforced by a setting, not a migration (ADR 0110 decision 30) | H2.1, O.7e | off until every member has enrolled | yes |

---
## Change log (first draft → second draft)

IDs follow ADR 0110's change log: E0 is the engineering verdict, EG its gaps, EW its "wrong" items in their order; D0,
DG and DW the design critique's. "ADR §" is a section of [ADR 0110](DECISIONS/0110-appointments.md); the phase is where
this plan builds and proves it.

### Ordering, gating and redesign items (the plan's own)

| ID | Point | Answer in this plan |
|---|---|---|
| E0 | Fix the ADR's "wrong" items before B2's SQL; add the gaps to B2–B6 acceptance | The ADR's second draft fixed every EW item; B2 comes after it; the EG items are acceptance lines in B2, B3, B4, B5, B6 and B7, each tagged with its ID. |
| D0 | Not ready as ordered: order, theming, data model, "Termine"; add 360, 768, forced colours and dark e-mail checks to B4 and B5 | Order in "How to read this plan"; theming in D2.1.6 and D2.2's `tone="creator"`; data model and words from ADR §1, §3 (B2, B6); B4's acceptance has 360×640 with keyboard, 768, forced colours and dark; B5 has the dark meta and the dark client matrix. |
| DW1 | D1 waits behind eight booking phases | D1 is the second phase, right after G, before any booking screen. |
| DW2 | Booking screens built on a kit that does not exist yet; B1.4 a second kit batch | B1's kit list merged into D2.2; B1 + D2.1–D2.2 land as one step before B4 and B6; D2.3's codemods leave booking screens out. |
| DW3 | Kit pieces cannot take creator themes; `fg-disabled` on creator pages | D2.1.6 (mapping to creator roles, the palette guarantee tested per template); D2.2 `tone="creator"`; unavailable items `creator-fg-muted` plus a word; axe across 17 templates in D2.2 and B4. |
| DW11 | Bookings launch before team MFA | H2.1, H3.1 and H3.3 are a phase before B8; aal2 and step-up in SQL; O.7e before the flag. |
| DW14 | D2.6's tab-change motion conflicts with ADR 0061 | D2.6 limited to ADR 0061's four cases; tab motion is [owner: ADR 0061] (owner decision 19); bookings add none (B6). |
| DG14 | The Laufbahn server move hidden inside B4 | Phase L with its own baseline set and byte-equal pixel diff, before B4, buildable beside B2–B3. |
| Task | Every item that conflicts with an ADR marked [owner], ADR behaviour kept | D1.9 (0036, 0046), D2.1.7 (0032, 0007), D2.6 (0061), D3.1 (0043), D3.2 (0049), D3.3 (0051, 0031), D3.6 (0047, 0048, 0049), D4.1 (0093), D4.5 (0094, 0101), D4.9 (0011), D5.2 (0063, 0061), D5.4 (0061), D6.2 (0083), H2.3 (0016); the rule to search the ADRs before building any D or H item. |
| Task | Nothing on production before its backend is live | The three rules in "How to read this plan"; SA-7 and `e2e/production-shape.spec.ts` (G.7); D3.5 availability in real mode only; D3.9 contact form only while mail delivers; H3.1 and H3.4 gated by their migrations; H2.5 real mode only. |
| Task | Measurable acceptance per phase with the full matrix | SA-1 to SA-8 and `e2e/matrix.ts` (G.8): 320/360/390/768/1024/1440 (+1920), de/en/ar, light/dark, motion both ways, forced colours where states are added; each phase names its Lighthouse entries and budgets. |
| Task | Phase O as a short plain checklist | Phase O: O.1–O.8 with a check after each step. |

### Engineering gaps (EG)

| ID | Point | ADR § | Proven in |
|---|---|---|---|
| EG1 | No status history | §3 `booking_events` | B2 (table), B6 (detail shows it), B8 (team lookup) |
| EG2 | Reschedule idempotency has no storage | §5 | B2 pgTAP "retried reschedule moves once" |
| EG3 | Moves must leave the booking out of its own checks | §4–§6 `except_booking` | B2 pgTAP, B4 manage page, B6 owner move |
| EG4 | Key reused with another payload | §5 `request_hash` | B2 pgTAP, B3 422 `key_reuse` |
| EG5 | Error mapping incomplete | §5 answer map | B3 route tests, B4 recovery e2e |
| EG6 | Status lookup not scoped | §4 | B3 |
| EG7 | Tick races the owner's decision | §5 | B2 pgTAP, B6 "inzwischen abgelaufen" |
| EG8 | No caps on code resends and "Mehr Zeit" | §10 | B2 pgTAP, B4 code screen |
| EG9 | Phishing relay through owner text | §10 | B2 owner-added caps, B5 "[Link entfernt]" and From name |
| EG10 | Moderation coverage | §15 | B8 (pseudo-target, stopping dialogs) |
| EG11 | Inventory squatting, CGNAT, e-mail normalisation | §10 | B2 pgTAP escalation |
| EG12 | Form start as a hard refusal | §10 soft signal | B3 route tests |
| EG13a | No from name | §11 | B1.3 |
| EG13b | No fetch timeout | §11, §12 | B1.3, B5 units |
| EG13c | No permanent/transient split | §11, §12 | B1.3, B5 units |
| EG13d | "Accepted" is not "delivered" | §12 | B5 dashboard states, delivery polling |
| EG13e | TEM check must confirm `text/calendar; method=REQUEST` | §11 | B1.4 (waits on O.3), recorded before B5 merges |
| EG14 | tzdata drift; canonical names | §6 | B3 parity script; B8 launch check; O.7f |
| EG15 | Validate `visitor_time_zone` | §6 | B3 |
| EG16a | 1 MiB cap; stream parse | §13 (8 MiB, linear pass) | B7 |
| EG16b | Fail closed after 6 h | §13 `busy_stale` | B7 |
| EG16c | Refresh inside a slot request | §13 | B7 |
| EG16d | safe-fetch must allow text/calendar | §13 (already true) | B7 test |
| EG16e | Buffers against busy blocks | §5, §13 | B7 |
| EG17 | Manage page needs JS; link rewriters | §9 code form | B4 e2e; B5 client matrix |
| EG18a | No creator-side erasure | §17 `booking_owner_forget` | B2, B6 |
| EG18b | Art. 13 notice in the creator's name | §17 | B4 (step 3), B8 (template), O.2 |
| EG18c | `email_hmac` retention | §17 | B2 purge test |
| EG18d | Health data (C-21/23) | §17 | B2 (offer null on "yes"), B6 setup question, O.2 |
| EG19 | Account deletion sends synchronously | §17 trigger | B2 trigger, B3 route timing, B5 mails through the job |
| EG20 | `reference` collisions | §5 retry | B2 |
| EG21 | CSV formula safety; two `csvCell` copies | §14 `lib/csv.ts` | B6 |
| EG22 | `now()` before the lock | §5 `clock_timestamp()` | B2 |
| EG23 | Sixteen tests to add | §25 | spread over B2 (database), B3 (routes, IPv6, invalid zone, parity), B5 (two reminders, after() vs job, late reminder, owner `.ics`, owner text with URL, `worker_call`), B7 |

### Engineering "wrong" items (EW)

| ID | Point | ADR § | Proven in |
|---|---|---|---|
| EW1 | Outbox key collides | §3 `nth`, §12 resend resets | B2, B5 |
| EW2 | Inline `after()` races the job | §12 claimed first sends | B5 |
| EW3 | `worker_call(path)` leaks the secret; pg_net grants | §12 enum | B5 pgTAP |
| EW4 | Offer skips `public_page()`'s gate | §4 `booking_offer_for(profile_id, shown)` (third draft) | B2 pgTAP |
| EW5 | SQL hours check passes slots past midnight | §6 integers | B2 |
| EW6 | The concurrency test cannot pass | §25 | B2 direct insert, B3 distinct `x-forwarded-for` |
| EW7 | `ai.test.sql` cron array; rollback header | §3, §12 | B2, B5, B7, H3.1 each update the array; rollback headers |
| EW8 | Renamed `termin` projects would not redirect | §1 fallback | B3 proxy test |
| EW9 | `termin` etc. not reserved usernames | §1 | B2 (after O.7a) |
| EW10 | IP limits by full IPv6 | §10 /64 | B2 |
| EW11 | `requested` expiry ignores the start | §5 | B2 |
| EW12 | Reminder rule incomplete | §12 | B2 (rows at confirmation), B5 |
| EW13 | Manage link in the creator's invite and feed | §13 | B5, B7 |
| EW14 | ORGANIZER the creator; PUBLISH when hidden | §13 | B1.2 builder, B5 parsed invites |
| EW15 | UID host from an open domain | §13 bare UUID | B1.2, B5 |
| EW16 | Holidays as rows | §6 computed | B2, B3 |
| EW17 | Auto-created link block | §7 derived action | B4 (plan's old B4.5 and B6.4 removed) |
| EW18 | pg_net 10 s against a 45 s job | §12 202 and `after()`, 5 s | B5 |
| EW19 | "Gesendet" before the send | §8 | B4 (wording), B5 (state change) |
| EW20 | CSP report-only is no protection | §17 enforcing | B3 |
| EW21 | Creator address visible by default; unverified `notify_email` | §3, §11 | B2, B5 |
| EW22 | `ip_hash` on the booking | §3 | B2 |
| EW23 | Snapshots keep personal data | §12, §17 | B2 purge, B5 |
| EW24 | AVV bump switches everyone off | §17 grace | B2, B6 banner |
| EW25 | Sent rows deleted, owner reads nothing | §12 `my_booking_notifications` | B5 dashboard states |

### Design gaps (DG) and "wrong" items not listed above (DW)

| ID | Point | ADR § | Proven in |
|---|---|---|---|
| DG1 | Visitor language undefined | §2 `?lang=` | B3 key and rewrite, B4 e2e |
| DG2a–g | Empty window, slot failure, stale `?start=`, wording, `error.tsx`, lost e-mail, code screen | §5, §8, §9 | B4 (each a named e2e), B5 (link resend mail) |
| DG3 | Dark mode: flow, e-mails, manage page, TimeGrid | §9, §11, §14, §20 | B4, B5 (meta and client matrix), B6, D4.8 (auto mode with its own ADR) |
| DG4 | Zone naming unworkable | §6 | B3 (`zone-names.ts`), B6 (Combobox), D2.2 (Combobox) |
| DG5 | Picker accessibility (forced colours, Gregorian pin, hour cycle, RTL chevrons, `dir`, one semantics, week start) | §6, §8, §18 | D2.2 (Calendar, TimeSlotGroup), B1.1 (formatters), B4 |
| DG6 | 360 px and tablets; sticky bar over fields; foot bars | §8, §18 | B4 |
| DG7 | Setup effort | §14 one sheet, ≤ 15 taps | B6 |
| DG8 | Duplicated content (hours, Chili's rows, `shop`) | §7, §14 | B6 (setup offers), D4.3 (status pill from the same hours) |
| DG9 | Home priority | §14 | B6 (task, card), D5.1 (priority list includes requests) |
| DG10 | Hard to reach on phones | §14 | B6 item 5 |
| DG11 | Missing dashboard pieces | §14 | B6 |
| DG12 | Manage page UX | §9 | B4 |
| DG13 | Motion defined twice | §19 | B4 (one cross-fade, still skeleton) |
| DW4 | Model cannot express Chili, Mira, Moritz | §3 options | B2, B4 (Chili fixture e2e) |
| DW5 | "Termine" already taken | §1 | B6 words tests; plan uses "Buchungen" and "Terminbuchung" throughout (B8 help and gallery, D3.3) |
| DW6 | Three-step promise breaks | §8 | B4 |
| DW7 | 7-day strip at 360 px | §8 | B4 |
| DW8 | Auto-created hero button | §7 | B4, B6 (publish hint) |
| DW9 | Approval mode wrong in the flow | §8 | B4 |
| DW10 | Masked e-mail on the success view | §8 | B4, B5 |
| DW12 | Holidays as rows; Mon–Fri default wrong for Arabic weeks | §6 | B2, B3 (`week.ts`), B6 (presets) |
| DW13 | No health-like kinds | §11, §17 | B6 ("Diskrete E-Mails" default), B4 examples (Yara, Sarah) |
| DW15 | Seven panes | §14 four panes | B6 |

### Changed because the revised ADR changed

- B2–B8 renumbered to the ADR's slices: B3 holds slices 2 and 3; B5 merges after B4 and B6 (the required order; the ADR
  says slice 5 may run beside slice 4, which the lane rule keeps). The B4 and B6 assertions that need mail moved to B5.
- The dashboard path is `/app/bookings` (was `/app/termine`); the place is "Buchungen"; four panes; one setup sheet.
- The flow root is `app/b/[key]` with `error.tsx`, `?lang=` and an enforcing CSP (was `app/u/[username]/termin`).
- The Swift mirror is dropped (no block code exists in `apps/ios`); the iOS app needs nothing for the block.
- The examples with a flow are Moritz Albrecht (until 2026-12-25), Coach Yara, Mira Sol and Sarah Neumann (the first plan
  named a therapist example that does not exist); Chili keeps his outside link and is a test fixture.
- Four migrations instead of one; `pg_net` moves to B5; `ai.test.sql` updated in each.
- Account deletion: a trigger enqueues, the route sends nothing synchronously (was B3.4's synchronous call).
- B7: 8 MiB cap, `busy_stale` choice instead of fail-closed, refresh in `after()`.
- B8 needs aal2 and step-up from H2.1; new `BOOKING_EMAIL_FROM` and `BOOKING_TOKEN_SECRET_PREVIOUS`; the launch check
  script; go-live steps O.7a–O.7i follow ADR §26.

### Found while revising (checked on this branch)

- `normalizeQuery` and `filterCommands` already live in `packages/ui/src/command-palette.tsx:38`, `:50`; the Combobox
  reuses them there (ADR §6 cites `features/app/command-palette.tsx`).
- `.env.example` is at the repository root, not in `apps/web`.
- `e2e/home-speed-app.spec.ts` already exists; G.1 extends it.
- Chili's preview now renders Atelier, not Laufbahn; phase L measures on `jonas-brandt`, `karim-nasser` and
  `sevag-ghazarian-2131af`, and H1 re-measures Chili's page with its row of three clips (its film left the page on
  22 Dec 2026).
- Line numbers drifted since the audits: `mk-rise` `:910`, `mk-reveal` `:1859`, `poster-reveal` `:467`, the loops
  `:485`, `:528`, `:540`, `:600`; `HeroActions` `hero.tsx:477`; Laufbahn's action row `laufbahn-hero.tsx:448-464`;
  `StatusPill` `:134-137`; `startByDefault` `welcome-screen.tsx:260`; `csvCell` `features/app/stats.ts:172`.
- `src/lib/dates.ts` does not exist; H2.6 no longer names it.
- ADR 0083 keeps Overview, Customers and Creators as the console's phone tabs, so D6.2's tabs are an owner question.
- ADR 0063 lists rail captions as "not built", so D5.2's captions are an owner question.
- ADR 0093 left the canvas rollout as a later decision, so D4.1's default is an owner question.
- The console nav's `NavItem` uses `permission` and `requires` (`features/admin/shell.tsx:26`), which B8's item uses.
- The client matrix of B5 needs a real transport, so it depends on O.3 and is a launch precondition, not a merge gate.
- `storage-purge` and `report-digest` routes exist (`app/api/maintenance/*`); B5 schedules them through `worker_call`'s
  enum.

## Change log (second draft → third draft)

The critics' second pass on the ADR and this plan. Each point was checked against the code (paths in the ADR's change
log of the same name); none was rejected. "ADR" is ADR 0110's third draft.

| Point | Where in this plan |
|---|---|
| EW4: offer from the shown page and the account | "What changed" list; B2.1 (`booking_offer_for`, `public_page_extras` resolves `profile_id`); B2 acceptance (null `public_page()` with `enabled`); critique map EW4 |
| EW8: `termin` and `termine` mapped whatever the flag says | B3.2; B3 proxy tests (flag off 308 and 404, flag on) |
| EW19 + EG6: status lookup is a POST returning `{status, mail}` | B3.2; B3 acceptance (GET 405); B4 success; B5 mail line |
| EW1: outbox key, correction resets, `link_resend` null `booking_id` and `dedupe_key`, trigger `sequence + 1` | B2.1; B2 acceptance; B5 `@real` (deletion CANCEL) |
| EW12: `reminders_on` passed to the claim | B2 acceptance; B5.3, B5.6; B5 units |
| EG11: per-account hold cap; "Mehr Zeit" once | B2.1; B2 limits acceptance |
| EW24: `booking_dpa_versions` | B2.1; B2 acceptance (29 d 23 h, 30 d 1 min) |
| EG7: sequential pgTAP plus `@real` over two connections | B2 acceptance |
| EW2: inline send versus the job in pgTAP and `@real` | B2 first-send acceptance; B5 acceptance |
| The receipt cannot correct; only the manage token | B3.2 (`email` sub-route), B3 route test; B4.1a (no-JS success with hidden token); B4 acceptance |
| `booking_email_correct` with both HMACs | B2.1 |
| `admin_booking_find` on `visitor_email` in clear | B8.1 |
| Self-locating tokens and secret rotation | B3.2; B3 token unit test; O.7c rotation note |
| Hold code versus manage code | B2.1 (`hold_code_*`, `booking_id_by_reference`); B3.2 |
| `public_page_extras` only with the flag; PGRST202 fallback | B3.3; B3 SA-8 on a database migrated to `event_feeds` only |
| Owner actions that mail go through a route | B6.2a (`POST /api/bookings/owner`); B8.1a (`/api/admin/bookings`); B5 owner cancel within 10 s |
| B3's acceptance needed a mailed code | B3.8; B3 acceptance; B5 `@real` |
| Real accounts on production | O.6b; owner decision 23; B3.4 build guard; B8.5 launch check |
| Migrations in timestamp order; team MFA as a setting | O.6, O.7b, O.7e; H2.1 work, acceptance and owner line; owner decision 25 |
| 404, not 401 | B5.2; B5 local-stack acceptance |
| storage-purge and report-digest: 202 shape, own migration | B5.5; B5 acceptance; O.7b; owner decision 24 |
| `worker_env = local` for http origins | B5.1, B5.6; B5 pgTAP; O.7d |
| `cancel_reason` purged; expired holds deleted after 1 day | B2 purge acceptance |
| `notify_email_code`, `calendar_stale` and the notify code columns | B2.1; B5.3, B5.4; B7.4 and B7 acceptance |
| `.ics` by POST, no link in e-mails | B3.2; B3 acceptance; B5.4 and B5 `@real` |
| A hold under manual approval goes to `requested` | B2.1; B2 acceptance; B5 `@real` |
| Owner moves do not count as reschedules | B2.1; B2 acceptance; B6 acceptance |
| Hours rule with elapsed minutes | B2.1; B2 acceptance (fall-back fixtures) |
| Moderation target `profile.bookings` | B8.1; B8 acceptance |
| `lock_timeout` 3 s, 503 `busy_retry` | B2.1; B2 acceptance; B3.2; B3 acceptance; B4.1a |
| Hours beside the offer; D4.3 pill on the client | B2.1; B4 acceptance; D4.3 |
| No-JS `key_reuse` re-renders with a fresh key | B4.1a; B4 acceptance |
| G10: no avatar menu; Settings row [owner: ADR 0061] | B6.5; B6 owner line; D5.4, D5.7; owner decision 18 |
| W5: words in de, en, ar; Arabic feeds; tanween lint | B6.9; B6 words acceptance |
| W6: step 1 as links; tap budgets | B4.1; B4 acceptance; D2.2 (`RadioCard` note) |
| G7: place details, health finish, unpublished gate, AVV summary, maximum over three kinds | B6.3; B6 acceptance |
| G8: free-text hours kept; opening-hours question; hours while the offer is null | B6.2, B6.3, B6.7; B4 acceptance; D4.3 |
| G4 + G1: zone line, language switch | B4.1; B4 acceptance |
| G5 + G6 + W7: struck dates, narrow Arabic weekdays, no-JS month table, three taps, compact rows | B4.1; B4 acceptance; D2.2 (`Calendar`) |
| W3: accent on surface | D2.1.6 |
| W8: previews, "always" strings, one-time notice | B6.6; B6 acceptance |
| G9: Home order until D5; y = 400 | B6.4; B6 acceptance; D5.1 |
| W15: pane names | B6.2 |
| Arabic request word "طلب حجز"; English § 312j words | B4.1 (ADR §8's table) |
| Owner add and move as warnings | B6.2; B6 acceptance; B2 acceptance |
| Example-flow banner | B4.3; B4 acceptance |
| Progress labels only | B4.1; B4 acceptance; D2.2 (`Stepper`) |
| Visit approval manual | B2.1; B6.2, B6.3 |
| The toast names the person | B6.2; B6 acceptance |
| Verschieben as a pushed view | B6.2; B6 acceptance |
| Holidays outside Germany | B6.2; B6 acceptance |
| Owner e-mails in `owner_locale` | B2.1; B6.2a; B5.4 and B5 `@real` |
| "Abwesenheit" | B6.2; B6 acceptance |
| Dated note in ADR 0067 | B3.4 |
| Safe-area padding for the step-2 bar | B4.1; B4 acceptance |
