---
name: linkyo-team-console
description: How Linkyo's team console (/[locale]/admin/*) works and how to change it safely (roles and permissions, the second step and the fresh code before money and rights, demo vs real-account actions, the owner's System card and failure list, the pages the team prepares for people, the activity log, money only through Stripe server routes, CSV export safety, honest numbers, phone layouts). Use when touching apps/web/src/features/admin/**, app/[locale]/admin/**, app/api/admin/**, a team function (admin_*) or role_permissions in supabase/migrations, or the admin.* messages.
---

# Linkyo team console

Decision records: ADR 0016 (team area), 0028 (console v2), 0030 (real accounts), 0073 (team money through
Stripe), 0128 (second step, failure reports, System card; the owner's steps: `docs/TEAM_MFA.md`), 0136 (failed reads, the place in the
address, the whole log), 0140 (each screen asks for what it shows), 0141 (prepared pages, loading times). Data layer: the
`linkyo-supabase` skill. Selling flows: the `linkyo-payments` skill. The console is part of the team area: **teal**, not
the dashboard's black and grey. Never put `data-console` anywhere under
`features/admin/**` or `app/[locale]/admin/**` (it would switch the screen to the dashboard's palette); the guard
`features/design-system/team-area-guard.test.ts` fails if it appears there.

## Map

| What | Where |
|---|---|
| Roles → permissions | `features/admin/types.ts` (`PERMISSIONS`, `ROLE_PERMISSIONS`, `can`) ↔ `public.role_permissions` |
| Who is signed in, "view as" | `features/admin/session.tsx` (`useAdmin().can` reads `ROLE_PERMISSIONS` of the role in view). The gate asks once, `readTeamFor(account)` in `live.ts`; until that answer is back only this account's whole team opens the console, everything else shows the splash (`answerFor`) |
| What a screen is made of | `Screen`, `Panel`, `ColumnGroups`, `BackLink` from `features/app/plain-screen.tsx`, never from `screen.tsx` (the dashboard's: its preview and publishing would come with every list) |
| Checks while somebody types | `features/admin/page-checks.ts` (the fields of a prepared page), `isEmail` (`lib/is-email.ts`). No Zod in a first load, and Linkyo's own pictures only where a screen shows a whole page (ADR 0137; `features/app/first-load.test.ts` holds both) |
| Navigation | `features/admin/shell.tsx` (`GROUPS`: one `permission` per item; subscriptions only with `moneyShown`, `money-shown.ts`), ⌘K in `palette.tsx` (the same items, the templates and the dashboard; no customers) |
| Every action | `features/admin/actions.ts` (`useConsoleActions()`); screens never write overrides or call RPCs directly |
| Real-account reads | `features/admin/live.ts` (`admin_me`, `admin_team`), which every dashboard screen loads for `useOnTeam`; `customers/questions.ts` and `queries.ts` (each screen asks for what it shows, below); `live-customers.ts` (`admin_customers`, the whole list, only while the database has no `console_reads`; `admin_blocked_ips`); `activity/{read,use-activity}.ts` (`admin_activity_page`, or `admin_activity` where that is missing); `revision.ts` (every refresh reads the other hooks again) |
| A read that can fail | `customers/gate.tsx` (`CustomersGate`), `orders/load.tsx` (`useLoad`, `LoadFailed`), `gate-card.tsx` (`UnreadCard`, a whole page) |
| The place in the address | `url-state.ts` (`useUrlState`, `useSearchText`, `lastAddress`, `returnPath`), `pager.tsx` (`Pager`, `useGivenPages`, `focusLine`, `focusIfLost`) |
| Second step (H2.1) | `features/admin/mfa/**`: `gate-step.ts` (which card), `gate.tsx` (the cards), `skip.ts`, `client.ts` (Supabase Auth), `step-up.tsx` (`withStepUp`), `step-up-host.tsx` (the dialog, once in `session.tsx`), `answers.ts`, `route-refusal.ts`; SQL `20261224100000_team_mfa.sql` |
| Failure list (H3.1) | `features/admin/client-errors.tsx`, `client-errors-answer.ts`; what writes it: `features/errors/client-error/**`, `POST /api/client-error` |
| System card (H3.3) | `features/admin/system/{state,sample,read,card,server}`, `GET /api/admin/system`, `admin_system_state()` |
| Loading times | `features/admin/loading-times.tsx`, `loading-times-answer.ts`, `admin_web_vitals(days)`; the skill `linkyo-analytics` |
| Prepared pages of the team | `features/admin/prepared/**` ("Prepared pages for the whole team" below), `features/admin/creator-*.tsx`, `POST` and `GET /api/admin/prepared`; what visitors get: `features/previews/server/{load,claim-anywhere,pictures}.ts`; SQL `20261231110000_prepared_pages.sql` |
| Customers (one shape for demo and real) | `features/admin/customers/{model,data,stats,trends,pages,figures,questions,queries,sample,overrides,ui}.ts(x)` |
| Money | `features/admin/billing.ts` (what may happen, the browser call, the server's orchestration) and `app/api/admin/customers/[id]/billing/{refund,cancel,resume}/route.ts` |
| Orders, contracts, AI switch | `features/admin/orders/**`, `app/api/admin/orders/**`, `app/api/admin/contracts/**` |
| Bookings (plan B8) | `features/admin/bookings/**` (`contract.ts` and `server.ts` for the route, `types.ts`, `read.ts`, `actions.ts`, `sample.ts`, the screens, `cancel-future.tsx`), `app/[locale]/admin/(shell)/bookings/**`, `POST /api/admin/bookings`; SQL `20261225100000_booking_team.sql`; the skill `linkyo-bookings` |
| Reports (DSA notice and action) | `features/moderation/**` (contract, form, the queue's data, server logic), `features/admin/reports-screen.tsx`, `app/api/admin/moderation/**`, `app/api/reports`, `/melden`; ADR 0092 |
| Messages | `admin.*` in `src/messages/{de,en,ar}.json`; Arabic Latin names and numbers in `<bdi>` (`bidi.tsx`, `arabic-bdi.test.ts`) |
| Tests | `features/admin/**/*.test.ts`, `supabase/tests/{access,admin_money,billing,referrals,team_mfa,client_errors,system_state}.test.sql`, `e2e/admin.spec.ts` and `e2e/admin-phone-app.spec.ts` (demo; phone layout, axe on 15 routes in en and ar), `e2e/admin-orders-phone-app.spec.ts` (stub build, payments=test: the orders screens at 390 px), `e2e/admin-money-app.spec.ts`, `orders-app.spec.ts`, `team-fixes-app.spec.ts`, `contracts-app.spec.ts`, `team-mfa-app.spec.ts` (`@real`), `team-mfa-global-app.spec.ts` (`@global`: the second step as a must), `admin-place-app.spec.ts` (the address), `admin-team-app.spec.ts` (role dialog, log), `admin-fit-app.spec.ts` (large text, nothing cut, focus after a press), `admin-failures-app.spec.ts` and `admin-team-failures-app.spec.ts` (stub build, by hand: every read once broken), `console-once-stub-app.spec.ts` (stub build: a first opening asks who somebody is once), `admin-prepared-app.spec.ts`, `admin-prepared-states.spec.ts` and `prepared-pages-app.spec.ts` (stub build, by hand: a faster colleague, a lost answer; every state measured in three languages with long names; what visitors see; helpers `e2e/stub-team.ts` and `e2e/stub-prepared.ts`), `prepared-pages-real.spec.ts` (`@real`; deleting with a code is `@global`) and `storage-upkeep-real.spec.ts` (`@real`: folders without a page) |

## Adding a permission or a screen

1. Add the permission to `PERMISSIONS` and the roles in `ROLE_PERMISSIONS` (`types.ts`).
2. Mirror it in a **new** migration: `insert into public.role_permissions … on conflict do nothing` (and `delete` to take
   one away; that is a grant change, allowed with pgTAP and a rollback note).
3. Update the pgTAP role matrix: the counts in `access.test.sql` (last test) and the pairs in a test of your own.
   `customers.test.ts` checks the counts against `ROLE_PERMISSIONS` and that every permission appears in a migration.
4. Label it in `admin.permissions.<name_with_underscore>` in de, en and ar (the roles table on the Team screen lists
   every permission) and adjust the role descriptions in `admin.roles.*`.
5. A new screen: the route under `app/[locale]/admin/(shell)/`, a nav item in `shell.tsx` with its `permission`, and a
   guard in the screen itself (`can(...)` → a calm notice), because the address can be typed in. Example:
   `CustomersHidden` in `customers-list-screen.tsx`.

Current permissions to keep in mind: `reports.manage` (owner, admin: reports with the reporters' names and addresses,
and every moderation decision), `customers.view` (owner, admin, viewer: people and their e-mail addresses),
`customers.export` (owner, admin), `bookings.view` (owner, admin, viewer: numbers, one booking with the visitor masked,
the log's lines about bookings; editors see none of it), `bookings.manage` (owner, admin: send again, and with a fresh
code contact, search, cancel), `orders.view` (every role: the page-service queue, one order, Referrals),
`analytics.view` (every role: the numbers; what a role may not see is null in the answer, and `admin_customers()`
returns the rows without name, e-mail, city and notes).

## Each screen asks for what it shows (ADR 0140)

| Screen | Hook (`customers/queries.ts`) | Function |
|---|---|---|
| Customers; the list in Subscriptions | `useCustomersPage` | `admin_customers_page` (25 a page) |
| One customer | `useCustomer`, `useBlockedIps` | `admin_customer` |
| Overview, the figures of Subscriptions | `useFigures` | `admin_overview` |
| Analytics | `useAnalytics` | `admin_analytics` |
| Security | `useSignInsPage`, `useBlockedIps` | `admin_sign_ins_page` |
| Bookings: whose they are | `useCustomerLookup`, `useKnownCustomer` | `admin_customer_lookup` |
| The CSV file | `useCustomersExport` | `admin_customers_page` with `after` |

- The overview and the lists have a limit before compression (`RAW_BUDGETS` in `scripts/check-route-budgets.mjs`): a chart, an
  editor or a dialog that only some visits need loads when it is opened (`next/dynamic`).
- **Every read of the console's start has 30 s** (`inTime` in `live.ts`: the session, `admin_me`, `admin_team`, what
  `live-customers.ts` reads), each judged by itself. A list of members that does not come leaves the console open; page views that
  do not come are a failure, never a zero. A new read of the start goes through `inTime`.
- **A new screen never calls `useCustomers()`**, the whole list: it takes one of these hooks or gets a function of its
  own (`console-controls.test.ts`). The list stays for the demo and for a database without the migration (`listMode`).
- The demo counts in the browser with the same rules (`pages.ts`, `figures.ts`). A rule changes on both sides:
  `20261230100000_console_reads.sql` in a new migration, and there; `figures.test.ts` and `console_reads.test.sql` hold
  the numbers.
- Prices stay in the web: the functions say who pays, `PLAN_PRICE` makes the money.
- Only "this function does not exist" (`PGRST202`) switches to the whole list. A timeout (`57014`), a refused argument
  (`22023`) or no answer within 30 seconds ("Reads that can fail" below) is a failure and is said on the screen.
  `liveQuestions` counts the seconds itself; the CSV file's pages and the look-up are asked outside it and go through
  `inTime`.
- **A new paged list gives `liveQuestions` its length** as the second argument (`totalOf`): an answer with another
  length throws away the pages kept from before, which would not fit the new ones.
- **`put(question, value)`** hands on an answer somebody already has: the look-up gives what it found to
  `useKnownCustomer`, without a second question. It does nothing while somebody looks at that question.
- **What a hook gives back** (`Shown`): `busy` (another question is on its way, the old rows stay), `turning` (it is
  another page of the same list) and `last` (the last answer, also after a question that failed: for tiles and counts
  that are the same whatever was asked; `now` belongs to it).
- **Two gates where figures and rows share a screen** (Subscriptions, Security): the outer `CustomersGate` is for the
  figures, the one around the rows takes over when only their page or filter could not be read (`lost`). The note stands
  where something is missing.
- A new migration that replaces `admin_customers()` starts from the body in `20261230100000_console_reads.sql`.
- The way from the dashboard into the team area is a document link (`fullLoad`), never a router link. A page under the
  enforced policy keeps it while people go on inside the site; what a page needs from another host must be allowed where
  they came from, too, or the page loads itself anew (`OwnDocument`). The console's pictures come through our own
  address (`useOwnerPictureSrc`).

## Reads that can fail (ADR 0136)

- **Failed is a state, never a fact.** A read that can fail uses `CustomersGate` or `useLoad` + `LoadFailed`; no number
  without `ready`; no time from a hook outside its gate (`now` is 0 until the customers are there: take `useNow()`). A
  figure alone is "–" with its reason. Never "none", 0 or "kein Zugang" for an error.
- **`42501` (`FORBIDDEN` in `live.ts`) is an answer:** ask who is signed in (`refreshLive()`), do not offer "Neu laden" for ever.
  `PGRST202` means that the database does not have the function yet: the way of before, asked for once a visit.
- **A read ends after 30 seconds** and is a failure then: every `rpc` of a new read goes through `inTime`
  (`features/admin/live.ts`), as the activity, the queues, the reports and the loading times do. The prepared pages have an
  `inTime` of their own that also ends the request (`prepared/patience.ts`): `READING`, the same 30 seconds, for what is
  read, `PATIENCE`, 60, for a change and for a picture.
- **What was read stays** under a note (`admin.customers.stale`; `admin.team.stale` for the team and the prepared pages, where
  `useAdmin()` says it as `preparedOld`; `admin.customers.pageFailed` when it was another page that did not come); what a change
  rests on is switched off meanwhile.
- **A hook that reads by itself** puts `useRevision()` among its dependencies, or "Neu laden" and a change leave it old. A new store
  registers with `withTeam({ refresh, forget })`; `refresh(opening)` is told when it is the gate that reads on the way in: whatever
  mounts behind it reads by itself then, so nothing raises the revision and nothing is asked twice. A queue that the shell counts and
  a screen shows goes through `atOnce` (`revision.ts`): one question for both. `refreshLive()` answers false
  when nobody could say who this is; after a change that succeeded, a failed refresh is a note, never "not saved".
- **The account's own row or page** that could not be read is `AccountUnread` (`features/account/unread.tsx`), in the console and in the
  dashboard; never sign out for it and never write a starter page.
- **A list the database cuts** (`admin_reports`: 200) is never its own number: `openOf` in `features/moderation/team.ts` takes the count
  of `admin_moderation_counts`, or none while that is unknown, and the screen says that these are the oldest.

## The place in the address

- `const FIELDS = { status: oneOf(...), page: pageNumber }` as a constant of the module, `const [place, set] = useUrlState(FIELDS)`. `set`
  takes a patch or a function of the values in the address: a step (`page + 1`, a chip more) is always the function, or two quick presses
  lose one. A filter sets `page: 0` with it. The page needs `<Suspense>` in its `page.tsx`.
- **Typed text never goes into the address** (names, e-mail and IP addresses): `useSearchText()` keeps it in the tab, the address says `q=1`.
- The new value is on the screen a moment later (Next hands it on in a transition): focus and scrolling wait in an effect on the value.
- **A link back to a list** is `lastAddress("/admin/customers")`, so it brings its filters and page.
- **`Pager`** for every long list: the next page starts at the line `top` names (`tabIndex={-1}`), which takes the
  focus. For a list the database gives a page at a time, `useGivenPages(page, answer, set)` gives it everything else:
  the page drawn, how many there are, the one on its way (`coming`: the button that leads there says so) and the step. A
  list that is in the browser as a whole (orders, reports) uses `Pager` without `coming`, with `stepped`. A press that
  takes its own button away (a chip, "Entsperren", a removed member) ends with `focusIfLost(id)`.

## Demo vs real accounts

- **Demo** (`supabaseEnabled` false): team data and customer changes live in this browser (`adminStore`,
  `overrides`), sample customers are fictional (`example.com`, documentation IP ranges) and labelled (`DemoNote`).
  Money is simulated: say so (`admin.customer.billingNote`).
- **Real accounts:** one `admin_*` database function per action, `security definer`, `require_permission` first,
  `audit(...)` after; the console then calls `refreshLive()`. Reads go through functions too. An action that moves
  money, deletes or changes rights also asks for a fresh code ("The second step" below).
- **Prepared pages** (`/api/admin/prepared`): the demo sends the team token; real accounts send the member's own
  session, and the route checks the role as that member (`admin_me()`, `isTeamMember`) and the second step
  (`mfaPassed`). 401 without either, 403 off the team. **The demo's team token opens nothing with real accounts,** here
  and on `/api/prepared`: it would walk past the second step.
- **Customer source** on a customer's Overview: "Echtes Konto" for real accounts (`source: "live"`), "Dieses Gerät"
  and "Beispieldaten" only in the demo.
- A new database function must not break a database that does not have it yet: a missing function (`PGRST202` /
  `42883`, `missingFunction()` in `billing.ts`) means "behave as before"; any other error is shown honestly.

## The second step (ADR 0128, H2.1)

- **SQL decides, the console explains.** `has_permission()` is false for a session without the member's own registered
  factor once `team_settings.mfa_required` is on (off by default; only the SQL editor turns it, `team_mfa_require()`).
  `admin_me()` still answers then, with the role, no permissions and `mfa`; it is the one such `admin_*` function.
- **The cards** (`gateStep(mfa, skipped)`): `setup` (no factor yet), `code` (registered, not typed in this session),
  `foreign` (a factor at Supabase nobody registered), `mail` (the code from the mailbox was not typed in this session in
  the last 60 minutes) and `lost` (the registered factor is gone). While the switch is off each has "Später"; the skip
  lives in memory only, so a full load asks again. On a database without the migration `mfa` is null and the gate open.
- **A new function that moves money, deletes or changes rights** calls `perform public.require_step_up();` right after
  `require_permission()`, before it reads, locks or writes anything: the console runs the action a second time after the
  code. It does nothing while the switch is off. The four of plan B8 that show, find or cancel visitors' bookings
  pass `true`: always strict (ADR 0110 §15). Sending an e-mail again asks for no code.
- **In the console** such an action goes through `withStepUp(run, refused)`: refused with `stepUpRequired`, it opens the
  dialog and runs once more; with `mfaRequired` it goes back to the gate. A read that is refused calls `backToGate()`.
- **`STEP_UP_CANCELLED` is a string, so it is truthy.** Test for it before anything else, or compare with `=== true`:
  `if (ok)` would say "done" after the member closed the dialog. Closed means no toast and no change.
- **An answer that got lost** (no connection, 502, 503) after something that sends or cancels is never repeated by itself:
  read first, then say what stands (`features/admin/bookings/actions.ts`; R14 in `e2e/bookings-admin-real-app.spec.ts`
  cuts the answer off and counts the calls).
- **A stop comes before the code.** Suspending, hiding or taking offline never waits for a fresh code; what follows it
  (`useCancelFuture()`, `features/admin/bookings/cancel-future.tsx`) asks, and says when the bookings still stand. Its
  switch "Künftige Buchungen absagen" is off for every stop, a suspension included (`CANCEL_FUTURE_DEFAULT`): cancelling
  people's appointments is the member's own decision, never a preset. While it runs a toast with `lasting: true` says
  so; the caller takes it back for the result. The result also says whether the creator's own e-mail about it went out
  (`creatorMailed`, `creatorWord()`): cancelled with the reason of the decision that stopped the account
  (`features/admin/bookings/creator-mail.ts`), and where it did not go out the member is asked to write.
  That toast, and the one that says nobody can tell, stays until it is closed (`doneLook()`).
- **One action at a time** on a booking: the other buttons are disabled while one runs, and every read of the bookings
  gives up after `TIMEOUT_MS` (`bookings/read.ts`), so none stays busy for good. A search by page asks `askCustomers()`
  (`features/admin/live-customers.ts`): "no such page" is said only once the customers were read.
- **Focus after an action:** a part that came or was read again takes it through `showPart(headingId)`
  (`bookings/ui.tsx`), never with a bare `focus()`. The phone's bar carries `data-team-tabbar`, which `app/styles/dashboard.css` keeps
  clear of what has the focus (`covered()` in `e2e/admin-bookings.ts` measures it).
- **Something shown in clear** (a visitor's contact) leaves by itself: `watchContact()` in `contact-clock.ts` (10 minutes,
  `pagehide`, a sign-out). Never keep it in a store, the address, a title or a message.
- **A route** hands the two words on as 403 `{ error }` (`refusalWord`, `routeRefusal`); `mfaRefusal` reads them from a
  database error.
- Never log, store or send a key, an `otpauth://` address or a code, nor an error object of Supabase Auth.

## Prepared pages for the whole team (ADR 0141, H3.4)

A page of the team lies in the database; one without `draft.server` lies in this browser (the demo, a database without the
migration, a draft of before). `features/admin/prepared/` decides page by page: there is no mode and no switch.

- **One door.** What comes with every screen (`session.tsx`, `shell.tsx`) and the list go through `prepared/pages.ts`, which loads the
  store with its queue once a screen shows prepared pages; only the page's own editor imports `store.ts`.
  `features/admin/store.ts` comes with the dashboard too and stays small.
- **Stored first, then the action.** A panel that changes the page from what is stored awaits `useStored()`. A panel that presses an
  action calls `flush()` and the action right after it, with no `await` between: the action takes the queue's `fence` at
  that moment, so nothing is saved beside it and what goes online is what was on the screen.
- **Every change names its version.** Saving, the status, the badge and publishing send the version they started from. Another
  one there is `linkyo:conflict`: nobody's words are written over. While somebody types, a sheet is open (`typeOn`) or something
  is not stored, a newer version waits. After an answer that got lost the page is read before anything is said.
- **Compare an outcome with `=== true`**: it is `true`, a word or `STEP_UP_CANCELLED`.
- **The address and the badge are columns** and no part of the page: `withIdentity()` (`features/previews/identity.ts`) writes them into
  what is shown.
- **What is online is a copy** (`published`). The owner or an admin sets "Bereit" and publishes (`pages.publish`); after
  publishing the status is a draft again, and a change by an editor takes "Bereit" back.
- **Pictures** lie below `media/prepared/<link>/`. Publishing copies those that are not there yet, a takeover copies them into the
  person's folder. Deleting a page queues its folder in the same step, so the link stays taken until the files are gone; a
  folder without a page is queued after a day by the upkeep route. A new page whose own pictures are not there is refused
  (`linkyo:slugTaken`), and the next try takes another link.
- **Limits:** 500 pages (`linkyo:limit`), 20 invites a page. An invite is stored as a checksum: the panel never shows an address.
- **"Did not answer" is never "there is none"** (`claim-anywhere.ts`: `unanswered`): a code request says "try again", and nobody
  invited ends up with an empty page. The code's pages come first, the database's after them.
- **The name of an invited page that is online** is kept by our screens and routes. A new way to choose a name asks
  `findPreparedAnywhere()` first.
- **Left as it is:** when the team takes a page offline, deletes it or removes the invite in the minute between asking for the
  sign-up code and typing it, the person gets an empty page under that name.
- **Deleting** asks for a fresh code only while the second step is a must for the team.
- **In the browser:** `linkyo.admin.v1` (drafts; `originals` and `sent` belong to the move to the team) and `linkyo.prepared.absent`.
  A draft goes out under one remembered link, so a second try finds the first one's page.

## The System card and the failure list (H3.3, H3.1)

- Both stand on the Übersicht for **the owner role itself** (besides `team.manage`), not in "Ansehen als" another role.
  The failure list also needs real accounts and `NEXT_PUBLIC_ERROR_REPORTS=1`; the card has a sample in the demo.
- `judge()` in `state.ts` is pure and holds every threshold in `LIMITS`. One cause is one line: a job that stands still
  is not reported again through its queue. Grey means "not in use" or "not known", never "fine".
- **A new cron job** needs its label in de, en and ar (`admin.overview.system.jobs.<jobname>`; `words.test.ts` reads the
  migrations), **a new heartbeat** its rule in `judge()`; a new setting on the card needs `SETUP_IDS` and
  `systemSite()`, which answers whether it is set and never its value or length.
- Calendars count only for active accounts with bookings on, from when reading began again. A repaired time zone
  mismatch stays up to 24 hours (the next daily comparison). A bounce counts by the day the e-mail was sent.
- What the failure list shows came from a browser: text, never markup, and `dir="ltr"` for code. ADR 0128 says how to
  read a row.

## Money moves only through Stripe

- Never write "refunded", "canceled" or a paid plan into the database from the browser. A money action is a route:
  1. the check as the member (`admin_pro_refund_target`, `admin_pro_subscription_target`, `admin_refund_order`):
     permission and locks (a withdrawal waits → `linkyo:locked`; a customer's own cancellation from /kuendigen →
     `linkyo:customerCancelled`: the console never takes that back, it is resumed under withdrawals and
     cancellations, where the cancellation is marked `resumed`);
  2. Stripe through `getPayments()` (only `stripe-payments.ts` talks to Stripe), with an idempotency key per decision;
  3. the record as the server (`record_refund`, `upsert_pro_subscription`), retried three times; failure → 500
     `notRecorded`, the same click is sent again;
  4. the activity log as the member (`admin_pro_money_done`, `logMoneyDone()`), which writes only what the records
     show, once per invoice;
  5. the e-mail to the account's own address (`refund-issued`, `cancellation-confirmation`) through `deliver()`
     (`features/admin/mail.ts`); report `mailed`, which is true only when a delivering transport took it
     (`emailDelivers()`: never the `console` stand-in that production has until F1).
- Only `notRecorded` may say "Stripe did it". Any other failure (an unknown database error, an HTML 502, a missing
  server key) is `server` or `notConfigured`: "check Stripe before sending it again", never "it happened".
- The console says it happened only after the route answers ok (`runBilling` in the customer screen) and names every
  error (`admin.customer.billingErrors.*`).
- `billingActions()` decides what is offered: a Stripe subscription → Stripe actions only (none while
  `NEXT_PUBLIC_PAYMENTS` is off, and a note says why); the team's own Pro and Free → "Pro geben (Team)", trial and the
  manual cancel; the demo → everything in this browser.
- Routes answer 409 `paymentsOff` when payments are off on the deployment.
- Pro the team gives and rewards are **never revenue**. `revenueAt(customer, t)` is the one rule; the MRR tile is
  `mrrAt(customers, now)` and the chart's last bar is the same call. Never compute revenue another way.

## The activity log

- Every team function writes `audit(action, target_id, target, details)`. A new action also needs:
  `ActivityEvent["action"]` in `types.ts`, a pattern in a group (`ACTIVITY_GROUPS`, `activity/groups.ts`; its test names an action
  no group has), an icon in `activity-icons.ts` (`ACTIVITY_ICONS`), a sentence
  `admin.activity.actions.<action_with_underscore>` and, for customer actions, `admin.customer.historyLine.*`, in de,
  en and ar. An unknown action renders as its raw name (never a crash), but ship the sentence with it.
- A money action is logged **after** Stripe did it and it is on record, never before: the log says what happened.
  (The orders refund logs `order.refund`, "hat eine Erstattung angewiesen": a decision, worded as one.)

## Reports and decisions (DSA Art. 16 and 17)

- Visitors report at `/<locale>/melden` (no cookie; `POST /api/reports`, 10 per address and 5 per e-mail an hour,
  counted for the whole site, ADR 0139); `submit_report` is the server's only (service role), so the limit cannot be
  gone around.
- Every decision is `admin_moderate(customer, decision, why, legal_ground, target_block, for_report)` through
  `/api/admin/moderation` (or the customer's status route for a suspension): a reason the creator reads and a
  ground (`illegal` or `terms`) for every restriction, a reason for the reporter for a dismissal. The route
  drops the cached page and sends the statement of reasons and the reporter's notice through `deliver()`;
  say "E-Mails gehen noch nicht raus" when neither went out. The log gets the decision's id, never the reason.
- A suspension always has its reasons: `admin_set_status(…, 'suspended')` is refused on a database with the
  migration; it only lets accounts back in (and lifts the suspension in force).
- `public_page()` leaves out hidden blocks and pages taken offline; lifting (`admin_lift_moderation`) brings
  them back. The queue, its nav item and badge hide where the database has no reports (`unavailable`).

## Exports

- Behind `customers.export`. Log first (`admin_customers_exported(row_count)`); no log, no file.
- The rows come in pages of 100 **by id** (`after`: the last id of the page before, zeros to start), until a page has
  fewer; the order is put on in the browser. One page that could not be read: no log, no file, and the screen says so.
  No route.
- Every cell through `csvCell()` (`customers/stats.ts`): quoted, inner quotes doubled, and a leading apostrophe for
  `= + - @`, tab and carriage return.

## Honest numbers

- No invented numbers. Real views and clicks exist only once the page statistics count (ADR 0081): read
  `viewsMeasured` from the hook's answer (true for the demo's samples, the database's word on real accounts, never a
  build-time constant); while it is false show "not measured yet", hide the views column and sort, leave views out
  of the CSV. A funnel step never depends on an unmeasured number.
- **Money is shown only with `moneyShown`** (payments on this deployment; always in the demo) and `billing.view`: no tile, chart, column or
  tab with euros without it. Trials stay, because the team gives them without payments too.
- Folds use the key `REST` (`__rest`, "All others"), never a word a value can be.
- Prices come from `features/payments/prices.ts` (`PLAN_PRICE`).

- "Free → Pro" is paying (Stripe) customers ÷ all customers; its hint says so. The team's Pro and rewards are not in it.
- A figure that could not be loaded is a dash or a notice, never a 0 (the prepared-pages count on Overview, the
  withheld customer figures below).

## Privacy

- Editors see no customer and no e-mail address: not in lists, details, orders, timelines or exports. In SQL, show an
  address only with `has_permission('customers.view')`; the browser cannot select `orders.customer_email`.
- Customer e-mail addresses never appear in the activity log.
- **Hosted database before `20261124100100_admin_money.sql`:** editors still hold `customers.view` there, so
  `admin_customers()` would hand them people. `customers/access.ts` decides from `admin_me()`: a role without
  `customers.view` (code map) on the old database (no `orders.view`), or wherever the database still grants it
  `customers.view`, gets no `admin_customers()` call; Overview and Analytics show `FiguresWithheld`. An owner
  viewing as an editor sees the same. Remove the interim once the migration is on production (ADR 0073).

## Phone patterns (Stage 3, WP3.4)

Every console screen works with one thumb at 390 px; laptops keep their columns. The kit in `@linkyo/ui` does most
of it; reach for it before writing a one-off (`console-controls.test.ts` fails on a native `<select>`, `<details>` or
`<summary>` anywhere in `features/admin/**`).

- **Lists are `DataList`** (customers, subscriptions, a customer's invoices, sign-ins and invited accounts): a card per
  record below `md`, aligned columns from `md`, no table that scrolls sideways or cuts a column off. Pass `linkAs={Link}`
  for rows that open something; actions go in `trailing` (it sits above the row's link). `columnsFrom="xl"` where the columns would cut
  names on a tablet (customers, subscriptions): cards up to there, whose words wrap. On a phone give a card only
  the fields that tell records apart (`useMediaQuery` with `tokens.breakpoint.md`, as the customer list does).
- **Letters at twice their size** (WCAG 1.4.4) must fit at 320 px: a `DataList` wraps its title on a phone and moves a
  badge or a value to the next line, a `Panel` its action. `features/admin/fits.ts` has the rest: `tileGrid(n)` for key
  figures (as many columns as keep a word whole, never a fixed `grid-cols-2` around figures or cards), `WRAPS` for a
  button with a long label. `admin-fit-app.spec.ts` measures every screen at 320, 390 and 1440 px, and names each word
  that is cut from 320 to 1440 px; `misfits()` in `e2e/admin-bookings.ts` does it for the bookings.
- **Very long logs get their own compact row** when a card per row would be too tall: Security's sign-ins are two lines
  below xl (who, result, when; device glyph, address, place, warnings: whole, so a long place or a warning takes a third
  line rather than run under the block button; the name's link covers the row) and the same elements become cells from `xl` through
  `xl:contents` (one DOM, one link per row). From xl the log is one grid whose header and rows are subgrids: result,
  time, address, notes and action are as wide as their values, customer, place and device share the rest (at least
  `spacing-16`) and take a second line where that is not enough; Latin names sit in their own `<bdi>`
  (`admin-polish-app.spec.ts` measures it). Security must stay under about 2,500 px at 390 px, the demo's note not
  counted (`admin-phone-app.spec.ts`).
- **Wide screens grow at 2xl** to `layout.content-wide` (the `Screen` of `plain-screen.tsx`), and the customers list sizes its
  columns to its values from xl (`DataList sizing="content"`; the country is a `wrap` field), so nothing is cut at 1440 or 1920.
- **Paging at 25** (`PAGE_SIZE` in `format.ts`) with `Pager`, also for the orders; reports by 20, their cards are high; the log has "Mehr laden".
- **Filters in a `FilterSheet`** behind one button next to the search, with `FilterChip`s for few choices (plan,
  status) and the kit's `Select` for many (country, order); the filters that are on show above the list as
  `ActiveFilters`. The search band is `sticky top-16` (flush under the phone header, `lg:top-0`) on `bg-canvas`, and a
  `grid grid-cols-1` so its row never grows past the screen.
- **`grid` needs `grid-cols-1`** around anything wide (a search row, a segmented strip): an implicit `auto` column takes
  the content's min-width and pushes the page sideways by a few pixels (the overflow check in `admin-phone-app.spec.ts`
  catches it).
- **Segments never wrap**: `Segmented` with `count` for the numbers ("Alle 14"), never "Alle · 14" in the label; panes
  that belong together are segments (Security: Alle, Fehlgeschlagen, Auffällig, Gesperrt).
- **What switches the whole content below it is the kit's `Tabs`** (one customer, orders, reports, referrals, a prepared
  page), so a screen reader hears tabs with their panels; what filters a list stays a `Segmented`. `scroll` where the
  words may not fit 320 px in shares of one width. Either way a tab never gets narrower than its words: what does not
  fit scrolls inside the strip (`e2e/console-tabs-app.spec.ts`, letters at twice their size).
- **`TabsRoot` around a screen is a real box,** never `contents`: Next.js opens a new page at the top of its first box,
  and without one it scrolls the page to its end.
- **The editor's header**: who and the status on the first row, the tabs on a row of their own below `md`.
- **"View as" is in the account menu** (a radio group under the account's name), on phones and laptops alike; the
  warning strip under the header says which role is in view.
- **Tab selection (S-05)**: no pill; the chosen tab is tinted, its icon `strong` and its label semibold, in the tab bar,
  the "More" menu and the sidebar, as in the dashboard.
- **Navigation glyphs come from the registry** (`icons.overview` LayoutDashboard, `icons.customers` Contact,
  `icons.creators` UserStar (a person in a square was the contact card's twin at 16 px), `icons.team` UsersRound,
  `icons.invite` Gift, `icons.orders`, `icons.billing`, `icons.security`, `icons.analytics`, `icons.activity`; the templates are not in
  the navigation, their `icons.templates` stands on the prepared pages' button and in ⌘K; `icons.switchArea` for the way to the dashboard, `icons.block` for blocking an address).
  `shell.tsx` imports no lucide glyph (`console-controls.test.ts`).
- **Blocking from a sign-in row** is `BlockButton` (`customers/ui.tsx`): on the Security log it shows its word
  (glyph over word, 44 × 44 px below xl); on a customer's sign-in cards it is `compact` (glyph, name and tooltip).
- **Sheets take focus themselves when they open** (`FilterSheet`, the dashboard's `Sheet`), never their close
  button: its tooltip would pop up at once.
- **Count badges (A-17)** come from `queues.tsx` (`QueuesProvider` in the shell, read once per move, shared with the
  overview's "Braucht Aufmerksamkeit"): open orders and withdrawals/cancellations without a decision on Aufträge (red
  when a withdrawal waits), open verification requests and held invites on Empfehlungen. A queue that does not exist
  here (no payments, no permission) is `off`; one that failed shows no number (a dash on the overview), never 0. The
  number is `aria-hidden`; its words are the link's `aria-describedby`, so the link's name stays its label.
- **KPI tiles are the kit's `KpiTile`** inside a `<dl>`, with a delta (arrow, signed text and the direction in words from
  `ui.kpi.*`) and a sparkline, from `customers/trends.ts` (`kpiTrends`, `revenueThisMonth`). A figure the records cannot
  give for a past moment (active this week, page views) gets no delta, never an invented one. Shares change in
  percentage points (`kpi.points`). A tile label takes up to two lines on half a phone (then it is cut), and the
  tiles of a row share their label and figure rows (a subgrid), so the figures stay level.
- **44 px to a finger** on every console control (`admin-polish-app.spec.ts` measures 11 screens at 390 in de and
  ar): `Segmented` takes `touchSegmented` (`lib/touch.ts`) at its call site, search fields are `TextField
  size="auto"` (48 px on touch screens), small text buttons and links grow with a `before:` extension that only
  touch screens get. A pushed screen (one customer) passes `back` to `Screen`: "‹ Alle Kunden" above the title.
- **"Umsatz im Monat"** is `revenueThisMonth`: paid Pro invoices dated this month plus page-service orders paid this
  month, minus what was refunded this month (`orders/money.ts` reads each order's price and its `refunded` event; more
  than 120 orders in the window fails rather than leaving some out). Without payments the footer says it is Pro
  invoices only. It is compared with the same stretch of last month.
- **Charts** keep their numbers one tap away through `ChartTable` (in `ColumnChart`).
- **A team member's row** gives the role and its buttons a line of their own on phones, with no words under them
  (`team-mfa-app.spec.ts` measures it at 390 px in de and ar).
- **Arabic**: every Latin name and figure in an `admin.*` message sits in `<bdi>`, and so does what is filled in when it is
  a name, an address or a link (`arabic-bdi.test.ts` holds both for the whole namespace, and finds a plain `t("…")` for such a message), rendered with
  `t.rich(…, { bdi })` or, where only text fits (a label, a toast, a placeholder), `t.markup(…, { bdi: isolate })`. Names in the greeting, city names (`Place` in
  `security-screen.tsx`) and customer names are isolated too. Back links are `min-h-touch-target`. An address with colons (IPv6) in a
  sentence goes through `isolateLtr` (`bidi.tsx`): isolation alone turns its groups around. A Latin value with a line of its own is
  `dir="ltr"` with `rtl:text-end`; a name that may take two lines gets `[[dir=rtl]_&]:text-right` on its `<bdi>`. A name that ends in "…" is cut
  by the `<bdi>` itself (`truncate` on it, never on a box around it; the same test), or the Arabic line cuts its beginning
  (`admin-prepared-states.spec.ts` measures all three with long names).

## Checklist before calling a console change done

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, the demo build, `e2e/admin.spec.ts`, `admin-phone-app`, `admin-place-app`,
  `admin-team-app` and `admin-fit-app` on desktop and mobile with axe; a new or changed read: `admin-failures-app` and
  `admin-team-failures-app` on the stub build (`pnpm e2e:stub`, CI's job `e2e-stub`); prepared pages: `admin-prepared-app`,
  `admin-prepared-states` and `prepared-pages-app` there too; anything of the bookings also
  `e2e/admin-bookings-app.spec.ts` with `NEXT_PUBLIC_BOOKINGS=1` in the build and the run; orders screens:
  `e2e/admin-orders-phone-app.spec.ts` on the stub build (E2E_STUB=1).
- Database changes: `pnpm db:reset && pnpm db:test && pnpm db:lint`, `pnpm db:types`, then the `@real` specs that touch
  the console (`admin-money-app`, `orders-app`, `team-fixes-app`, `contracts-app`, `team-mfa-app`, `prepared-pages-real`, `storage-upkeep-real`, and
  the `@global` ones alone with one worker) as the `linkyo-qa-release` skill describes.
- de, en and ar for every text; Arabic mirrored; screenshots at 390 × 844 and 1440 × 900.
