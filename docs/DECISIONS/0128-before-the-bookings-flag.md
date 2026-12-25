# 0128 — Before the bookings flag: the team's second step, failure reports, the System card

**Status.** Accepted (2026-12-23) for H2.1, H3.1 and H3.3 of [the programme](../PROGRAMME.md): built with the defaults
below, reviewed and through the full gates; the owner's questions O1 to O8 are open. The migrations are not applied to
the hosted project, the second step is no must and the failure reports' switch is off, so nobody meets any of it yet.
Builds on [0016](0016-team-area.md) (the team area), [0030](0030-supabase-accounts.md) (real
accounts), [0035](0035-sign-in-by-code.md) (the code from the mailbox), [0073](0073-team-money-through-stripe.md) (the
team's money), [0088](0088-app-sync.md) (the iPhone app's hand-off), [0081](0081-cookie-free-analytics.md) (same
origin, no cookie) and [0110](0110-appointments.md) §12, §15, §16, §26.

**Context.** Bookings bring visitors' names, addresses and phone numbers to Linkyo. Before that, three things were
missing. Whoever held a team member's mailbox or an open session held the whole team area. When a dashboard screen
crashed, nobody at Linkyo learned of it. And no screen said whether the jobs that send the booking e-mails ran at all.
ADR 0110 §26 also asks for a green heartbeat of those jobs before the flag goes on, which could not exist: both job
routes were a 404 while the flag was off.

## Decisions: the team's second step (H2.1)

How to use it, switch it on and get back in: [TEAM_MFA.md](../TEAM_MFA.md). The rules in SQL:
`20261224100000_team_mfa.sql`. The console: `features/admin/mfa/**`.

1. **D1. Only the member's registered factor counts, and registering it needs the mailbox.**
   `team_members.mfa_factor_id` names it. A session counts when it was raised by exactly that factor, still exists and
   the factor is still there. Registering needs the 6-digit code from the e-mail, typed in this very session in the
   last 60 minutes; the server records that on `/api/auth/verify` alone (`team_mail_proofs`). `aal2` by itself was not
   enough: Supabase lets a session with a stolen password enrol first, and a link, the typed code and the iPhone app's
   hand-off all carry the same `otp` entry in the token.
2. **D2. `admin_me()` answers without the second step**, with the role and no permissions. The gate has to know what
   to ask, and `/app` who is on the team. It is the one exception, by name in the test, to "every `admin_*` function
   refuses".
3. **D3. The switch is a function that refuses:** `team_mfa_require(true)`, for the SQL editor alone, names the
   members who are missing and changes nothing until there are none. `team_mfa_require(false)` always works.
4. **D4. Owners reset members, and themselves, in the console** in every state but `none`, with a fresh code. `lost`
   and `foreign` have no other way on, and a new phone should not need the SQL editor.
5. **D5. The step-up does nothing while the switch is off,** so today's console stays as it is. The team's booking
   functions of plan B8 call `require_step_up(true)`, which is always strict (ADR 0110 §15).
6. **D6. A code typed in the last 10 minutes** is asked by 12 functions: money (`admin_refund_order`,
   `admin_pro_refund_target`, `admin_pro_subscription_target`, `admin_resolve_withdrawal`,
   `admin_resolve_cancellation`), deleting (`admin_delete_customer`), rights (`admin_add_member`, `admin_set_role`,
   `admin_remove_member`, `admin_reset_member_mfa`) and taking Pro away (`admin_set_subscription`, `admin_set_reward`;
   giving it asks for nothing). Not by suspending, moderation, blocking an address or notes: those can be undone and
   are often urgent.
7. **D7. Every card can be skipped while the switch is off,** and comes back on a full load. Members set it up before
   the switch goes on, and nobody is kept from working.
8. **D8. One factor per member, no recovery codes.** Supabase's recovery codes are experimental and off; the reset is
   the recovery.
9. **D9. The demo's team token opens nothing with real accounts.** It would walk past the second step
   (`/api/admin/prepared`, `/api/prepared`).
10. **D10. The last owner stays.** `admin_add_member` could demote the last owner by adding them again; it has the
    guard of the other two now, and the three functions take one lock.

An action the database refuses for want of a fresh code asks for it and runs once more (`withStepUp`). That is safe
because the check stands before anything is read or changed.

## Decisions: failure reports (H3.1)

`features/errors/client-error/**`, `POST /api/client-error`, `20261224110000_client_errors.sql`.

11. **D11. Off behind a switch of its own,** `NEXT_PUBLIC_ERROR_REPORTS=1`. Otherwise this release would have changed
    the live Datenschutz and started to send before the owner had read it. The section on the reports is a draft outside
    the code (O1); the switch waits until the approved text is on the site.
12. **D12. A listener in the two layouts, not `instrumentation-client.ts`,** which Next puts into every page, creator
    pages included. The report goes out with `fetch`, `credentials: "omit"` and the origin alone as referrer:
    `sendBeacon` would send the session cookie, and the site's default policy the whole address. Global Privacy
    Control and Do Not Track are honoured twice, in the browser and on the server.
13. **D13. `/app` and `/admin` only.** Creator pages, booking pages and the website send nothing; two rows in the
    route budgets fail a build that carries the code anywhere else. Paid for by loading the dashboard's "not found"
    screen only when it is shown; the ratchet of `/app` stays at 339,228 B (335,500 B since D2.3, 23 December 2026,
    [ADR 0127](0127-design-system-v3.md); lower again since phase H1, [ADR 0137](0137-what-a-page-loads-first.md)).
14. **D14. Scrubbed three times:** in the browser, again on the server, and refused by the table's checks. One row per
    kind of failure and Berlin day with a counter, 200 kinds a day, 10,000 of a kind, 30 days, 20 reports a minute and
    address. Never an account, an address, a browser string or a cookie.
15. **D15. Only owners read them.** Browser family and device class are kept, because "only in Safari" is often the
    answer; never a version.

What stays unseen: a failure before the layout has started, a report whose own code cannot load, and browsers with one
of the two signals. An error's message is the one part that can carry a person's words, so no `Error` in the
dashboard's code may hold what somebody typed: `features/errors/interpolated-errors.test.ts` lists every error put
together from values, by file and number.

## Decisions: the System card (H3.3)

`features/admin/system/**`, `GET /api/admin/system`, `20261224120000_system_state.sql`.

16. **D16. Browser errors count "since yesterday".** A row counts by Berlin day; "today" would turn green at midnight
    in the middle of an incident.
17. **D17. A provider that fails is judged by its attempts** (two: amber, four: red), not by the queue's age: each
    failure moves the next try into the future, so nothing ever looks overdue.
18. **D18. Booking parts are grey while bookings are off.** Two exceptions: a fresh heartbeat is green, which is what
    go-live waits for, and time zone rules that differ between server and database are amber.
19. **D19. The booking jobs rehearse while the flag is off.** With real accounts and `BOOKING_WORKER_SECRET`, and only
    that secret, both routes answer 202 and write one heartbeat (`features/bookings/server/rehearsal.ts`). They claim,
    send, poll, read and compare nothing. The bookings heartbeat is good only when booking e-mails could go out.
    Everybody else gets the 404 as before.
20. **D20. For the owner role itself,** besides `team.manage`: a permission given to admins later must not open the
    card. No new permission.

It counts only what the jobs work on: calendars of active accounts with bookings on, and after a pause from the moment
reading began again (`reading_since`), so a creator who switches bookings on again does not turn the card amber. The line
"nicht aktuell" counts the stale calendars and those that broke within two days (`brokenLately`): one address taken back
is no fault of ours, all of them refused at once may be. The thresholds are one constant, `LIMITS` in `state.ts`. A fault has one line with its way out; a job that stands still is
not reported three more times through its queue.

**D21.** One decision record for the phase, and dated notes in ADR 0110 where the phase changes it.

## Only the owner can answer

The default is what is built.

| # | Question | Until then |
|---|---|---|
| O1 | Is the draft of the Datenschutz section on failure reports right ([draft](../drafts/datenschutz-fehlerberichte.md); it is not in the code, legal texts are the owner's)? It rests on Art. 6 Abs. 1 lit. f DSGVO, and § 25 TDDDG counts for reading the error in the browser | `NEXT_PUBLIC_ERROR_REPORTS` stays off; nothing is sent, the live page is unchanged (O.7e2) |
| O2 | When do the three migrations go to the hosted project? | Not applied; console and site behave as today (O.7b) |
| O3 | When does the second step become a must? | Off; members can set it up once the migration is there, and skip it (O.7e) |
| O4 | Who is the second owner? | One owner; their reset goes through the SQL editor (O.6) |
| O5 | Does the Supabase dashboard's account have a second factor of its own, on two devices? It is the last way back in | O3 waits for it |
| O6 | In hosted Auth: TOTP on, "Secure email change" on, and Supabase's own e-mails when a factor is added or removed? | Checked with go-live row 16; no e-mail from us |
| O7 | A team account apart from the one in the iPhone app? Each typed code signs the app out | Said on the set-up card and in TEAM_MFA.md; nothing enforces it |
| O8 | `BOOKING_WORKER_SECRET` in Vercel, and as `worker_secret` in Vault (O.7c, O.7d) | The jobs answer 404 and the card shows them grey |

## Measured

First load and page code, gzip, with `check-route-budgets.mjs`, by the builders on their own builds:

| Route | Before the phase | With the failure reports | At the end (`9c79091c`) | Limit |
|---|---|---|---|---|
| `/[locale]/app`, demo | 339,191 B | 338,882 B | 338,662 B | 339,228 B |
| `/[locale]/app`, real accounts | 339,181 B | not measured alone | 338,649 B | 339,228 B |
| `/[locale]/app`, production shape | 339,231 B, 3 B over | not measured alone | 338.7 KB at `022b349d` | 339,228 B |
| `/u/[username]` (page code) | 32,100 B | 32,095 B | 32,095 B at `264a58b6` | 32,100 B |
| `/[locale]/p/[slug]` (page code) | 34,978 B | 34,976 B | 34,972 B | 33,900 B, **over it before the phase too** (Chili Massage) |

- The listener costs `/admin` 329 B, `/app/welcome` 250 B and `/app/build` 248 B; the dashboard pays with its "not
  found" screen.
- **The listener's code ships with the switch off as well:** 328 B on `/admin` in the production shape. The layouts do
  not render it then, so it neither listens nor sends.
- `global-error.tsx` comes with every page, creator pages included. It hands its screens one props object instead of a
  second property, which is what keeps the creator page's code under its limit.
- The team console's customers left `features/admin/live.ts` for `live-customers.ts`, because every dashboard screen
  asks "is this account on the team?" and loaded them along.

## How to read a failure report

The list "Fehler im Dashboard" stands last on the owner's Übersicht: the last seven days, ten kinds at most. A row has
the page's pattern, the message, how often, the release ("Version") and the browsers, and under "Technische Details"
up to five places in our own files, for example `0ab1cd2ef3gh4.js:1:48211`.

1. `git checkout <release>` (the first seven characters of the deployed commit), then `pnpm install`.
2. Build with the same `NEXT_PUBLIC_*` values as the deployment.
3. Open the file in `.next/static/chunks/` at line and column. It is minified, so read what stands around the column:

   ```bash
   sed -n '1p' .next/static/chunks/0ab1cd2ef3gh4.js | cut -c 48011-48411
   ```

Files are named by their content. If the file is not there, a public value differed from the deployment's.

## Rejected

- **Trusting `aal2`:** a stolen password would win the race to the first factor.
- **The programme's bare `update … set mfa_required = true`:** it locks out whoever has not set it up. It still works
  for the database owner; the documents name the function.
- **Two factors per member:** another key to look after, where a reset by a second owner does the same.
- **A fresh code before suspending:** it can be undone, and it is what one does in a hurry.
- **Raising `/app`'s limit** by up to 300 B for the listener: the lazy screen paid for it.
- **A rolling 24 hours for browser errors:** it needs one row per failure instead of a counter.
- **Hiding the booking parts of the card while bookings are off:** go-live is when the owner needs them.
- **Moving O.7d's check behind the flag** instead of the rehearsal: the first real booking would then be the test of
  the way from pg_cron through Vault to the server.

## Residual risks

- **The mailbox holder sets it up first.** Today they could sign in as the member too. Verlauf and Team & Rechte show
  it, and the owner asks each member in person before switching on.
- **A stolen session with the second step** reads what the member may read until it ends, and can do everything within
  ten minutes of a typed code. A factor it adds counts for nothing.
- **The hosted `postgres` role may not be allowed to delete from `auth.mfa_factors` or `auth.sessions`.** Then a reset
  cannot work. The migration warns about the first, go-live row 16 checks both, and the switch waits. Not known yet.
- **Forged reports** can fill the day's 200 kinds and hide new real ones until midnight (Berlin). The list says so.
- **A plain name in a message** passes the scrubbing. Against it stand the test over our own errors, 200 characters,
  30 days and owners only.
- **After the migration an hourly task that has not run yet** is amber for up to an hour. A repaired time zone
  mismatch stays up to 24 hours, until the next comparison.
- **A session that ended** sends the member to the sign-in, which shows no toasts: why they were signed out is said
  only while the gate is still there.
- **After bookings are switched off again the rehearsal keeps the heartbeat green,** though e-mails may still wait in
  the queue. The e-mail tile then says how many.

## Verified

The builders' own runs, each on its part (2026-12-22, Chromium and the local stack; nothing touched the hosted
project):

- **Database:** `db:reset`, then `db:test` 21 files and 2,817 tests, PASS; `db:lint` clean; `database.types.ts`
  written again. The rollback of each migration run once, the older tests again, the migration again. The second step
  played through against the local Auth, REST and Storage with a script.
- **Second step in the console:** 54 files and 796 unit tests; a look at the five cards, the dialog and the team
  screen in de, en and ar with 426 checks. Not against a real Supabase Auth.
- **System card and failure list:** 18 files and 271 unit tests; looked at in the browser. The rehearsal on a running
  server: the worker secret gets 202 on both routes, with exactly two requests to the database, both
  `booking_heartbeat_beat`; the other secrets and every visitor route get the 404 without one.
- **Failure reports:** the unit tests of the scrubbing, the shape, the listener, the route and the budgets; the
  bytes above.

**The phase's reviews** (2026-12-22, three readers who built none of it: SQL and access, the gate, the reports and the
card). SQL and access: nothing found. The other two: eight points, one refuted, seven minor and fixed; the five in the
code each have a test that fails without the fix:

- the scrubbing let a text through when the value held a quote or an apostrophe, or was repeated without quotes;
- the System card stayed green when every calendar became unreadable at once, and an old time zone mismatch kept it amber
  for good with bookings off;
- a team member whose session had expired was told they are not on the team; and after "Ohne Code weiter" the team area
  no longer asked for the code that changing the e-mail address needs;
- in the documents only: the reports' switch belongs to Production alone, and while the second step is no must, a reset
  leaves an open browser signed in for up to an hour ([TEAM_MFA.md](../TEAM_MFA.md)).

The Datenschutz passage a builder had put into the code, behind the switch, was taken out: it is a
[draft](../drafts/datenschutz-fehlerberichte.md), and legal texts are the owner's.

**The gates** (2026-12-23, `022b349d` and, for the few files changed after it, the commit before this record):

- **Browser, bookings off, reports on:** 3,384 passed, 0 failed, 1,180 skipped (12 shards, desktop and mobile). With
  bookings on: 539 passed; what failed were the 28 known ones of the Chili Massage preview (another link than its spec
  expects, the same on the live branch alone). The stand-in database: 54 passed.
- **Database:** 21 files, 2,834 tests, PASS; lint clean. **Real accounts on the local stack:** sign-up 14, all `@real`
  261, `@global` 16, with bookings 114 on the desktop, 50 on the phone and 6 for the System card. One failed, over
  its limit and alone as well: an account with 500 future bookings took 1.0 to 1.5 s to delete, where the test allows
  1 s. The database part takes the same time with the live schema and with this one (824 and 834 ms at best), so it is
  not this phase's. Plan B8 replaces the slow part: every cancellation read the account again.
- **The eight older `@real` specs** with the second step as a must and without: 132 passed each.
- **Production shape:** 96 of 96, and 95 of 96 fail with every switch forced on.
- **Unit tests, lint and types** clean but for two known tests of the Chili Massage page. No secret in any build.
- **At once from several connections:** four times 90 new kinds of failure in one day end at exactly 200 rows; two
  owners who demote or remove each other in the same moment, 20 rounds, always leave one owner.

**Not run:** a reading of the Arabic words by an Arabic speaker, and everything on the hosted project.
