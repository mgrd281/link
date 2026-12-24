# 0136 — The team console says when it could not read, keeps your place in the address, and shows the whole log

**Status.** Accepted (2026-12-23), for phase D6 of [the programme](../PROGRAMME.md). Amends [0028](0028-admin-console.md) (navigation: the
third tab's name, templates, subscriptions). [0083](0083-console-polish.md) stays as it is: Overview, Customers and prepared pages are the
phone's tabs until the owner decides otherwise.

**Context.** The console is the only window on real accounts, and it could not tell "nothing there" from "could not read". When a read
failed it said "Kein Zugang", "0 Kunden" or "0,00 €", signed a member out, or wrote an empty page for an account whose page it had not seen.
A filter, a page or a tab was gone after one step into a customer and back. The log ended silently after 300 entries. A role changed with one
wrong turn of a mouse wheel.

**Decision.**

1. **Failed is a state of its own.** Every read has three answers: on its way, there, failed. A failed one is said in words with "Neu laden",
   never as an empty list, a zero or a missing right.
   - No number without `ready`. What the team had already read stays, under a sentence that says it is from before; a change on it is refused
     where the change rests on it (roles, the export).
   - Customers go through `CustomersGate`, everything else through `useLoad` or its status with `LoadFailed`. A figure that stands alone is a
     dash with its reason.
   - `42501` is an answer ("no right"), not a failure: the console asks again who is signed in.
   - The account itself: a row or a page that could not be read is a card with "Neu laden" instead of the sign-in form or an endless splash,
     and no starter page is written over what could not be seen. A session that is no longer accepted (401) still signs out.
   - "Neu laden" anywhere, and every change, reads everything again that is on the screen (`revision.ts`).
2. **The address keeps the place, never the words.** Filters, tabs, page numbers and the chosen group are in the address (`useUrlState`),
   written over the entry of the history, so Back from a customer shows the list as it was. What somebody typed (names, e-mail and IP
   addresses) would land in histories and server logs: the address only says that there is a search (`q=1`), the text lives in the tab. The
   sign-in for the team brings back to the same address, its query too, if it holds nothing but such words and numbers.
3. **The navigation names the work.** "Creators" is "Vorbereitete Seiten" ("Seiten" on a tab of the phone). Templates left the navigation:
   the prepared pages lead to them. Subscriptions stand in it only where Linkyo takes money. The bar has as many equal columns as the role
   has tabs. One account button holds the role, the appearance and the way to the dashboard; ⌘K finds the sections a member may open, and
   no customers, because its list shows before anybody types.
4. **Money only where Linkyo takes it** (`moneyShown`): with payments off no tile, chart or list shows euros. Trials stay wherever the team
   can give them, with or without payments. "Braucht Aufmerksamkeit" lists what waits or could not be read; with nothing it says so in one line.
5. **A role change is asked about first**, with what the person gains and loses. The list of members must be a fresh one.
6. **The whole log, page by page.** `admin_activity_page` (keyset on the primary key, groups, search, one account; bookings left out inside
   the condition for a role without `bookings.view`) stands beside `admin_activity(integer)`, which stays for a console of before. While the
   function is missing the screen shows the last 300 entries and says so, and it stops asking for the rest of the visit.
7. **A list is read in parts and from its start.** Customers, subscriptions, sign-ins, orders (25 at a time) and reports (20) share one
   pager: the next page starts at the top of the list, the focus goes there, and two quick presses are two pages. `admin_reports` gives 200 open
   reports and no more: then every number is the database's own count (`admin_moderation_counts`), and the screen says that these are the oldest.
8. **Nothing is cut that tells one from another.** Names, e-mail and IP addresses wrap below `xl`; `DataList columnsFrom="xl"` keeps the
   cards on a tablet. Letters at twice their size fit from 320 px. Latin text stands at the right in Arabic, addresses in their own direction.

**Consequences.**

- A new read is one of the two forms in rule 1, a new filter a field of `useUrlState`, a new action one more group entry in
  `activity/groups.ts`. The skill `linkyo-team-console` holds the how-to.
- Every "Neu laden" costs a handful of small requests instead of one: accepted, because a queue that stays old after a retry is a false fact.
- **Known limit.** `replaceState` in the moment between a press on a link and the arrival of the next section drops that press, if the member
  types in a search field in between. It is rare, and the second press works; it is written down in `url-state.ts`.
- `20261228100000_activity_pages.sql` waits for the owner's word on the live database, together with the others in name order
  ([SUPABASE_SETUP.md](../SUPABASE_SETUP.md)). The console works without it.
- **For the owner:** the phone's tabs as Overview, Customers, Inbox and More with one list of everything that has a deadline; inviting
  somebody to the team who has no account yet.

**Verified.** Unit tests of every state above, `supabase/tests/activity_page.test.sql`, and in the browser `admin-place-app`,
`admin-team-app`, `admin-fit-app` (demo) with `admin-failures-app` and `admin-team-failures-app` (stand-in for Supabase; since
2026-12-24 in CI's job `e2e-stub`), on desktop and phone. The full gate on the merged tree is still to come; its numbers belong in
the programme once they are there.
