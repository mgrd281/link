# 0140 — The team console asks for what it shows

**Status.** Accepted (2026-12-24), for H2.4 of [the programme](../PROGRAMME.md). It extends [0016](0016-team-area.md)
and [0136](0136-console-says-when-it-could-not-read.md). The console works without the migration
`20261230100000_console_reads.sql` (`docs/SUPABASE_SETUP.md`, step 23).

**Context.** Every screen of the console loaded every customer, each with 30 days of sign-ins, invoices and notes, and
counted in the browser; after each action all of it came again. That is slow long before it is many, and it put far more
personal data into a browser than the screen showed.

**Decision.**

1. **Six functions that count in the database**, each with its own right, asked for by the screens that need them:

   | Function | Right | For |
   |---|---|---|
   | `admin_customers_page` | `customers.view` | one page of 25 (at most 100): Customers, Subscriptions, the CSV file |
   | `admin_customer` | `customers.view` | one customer, whole |
   | `admin_customer_lookup` | `customers.view` or `bookings.view` | a name for the bookings |
   | `admin_overview` | `customers.view` or `analytics.view` | the figures of Overview and Subscriptions, the five newest |
   | `admin_analytics` | `analytics.view` | figures |
   | `admin_sign_ins_page` | `security.view` | one page of the sign-in log with its flags |

   No answer holds more than one page of people, and what a member may not see is not in the answer: an editor's has no
   person, no money and no count of risky sign-ins.
2. **Prices stay in the web.** The database says who pays, `PLAN_PRICE` makes the money: one place for a price.
3. **One way to ask** (`features/admin/customers/questions.ts`, hooks in `queries.ts`): an answer is kept by its
   question, the last twenty, and with the account that asked, so one member's answer is never shown to another. After a
   change or "Neu laden" what is looked at is read again and the rest is thrown away.
   - While another page is on its way the rows stay. Rows of another filter never stand under this one: a filter that
     could not be read is a failure, not the list from before.
   - A read that failed is never an empty list, a zero or "does not exist" (ADR 0136). A timeout or a refused argument
     is a failure, not a missing function; no answer within 30 seconds is one too, for a page of the CSV file and the
     look-up as well.
   - The pages of a list fit together: an answer that gives the list another length throws away the pages kept from
     before.
   - The address says which page it is (`useGivenPages`, `pager.tsx`). One past the end becomes the last one, and after
     a page that could not be read the button that leads there asks for it again.
   - In Subscriptions and Security only the rows give way when a page or a filter could not be read: the figures and the
     other filters stay, and the note stands where the rows were.
4. **The way without the migration.** Only when the database says that a function does not exist does the console fall
   back to the whole list, as before, for as long as the page is open. The same rules in TypeScript (`pages.ts`,
   `figures.ts`) serve the demo; `figures.test.ts` and `console_reads.test.sql` hold both ways to the same numbers.
5. **No route for the CSV file.** The browser reads pages of 100 with `after`, the last id of the page before, and
   writes the file itself: the same function, the same right, no time limit of a server, and a customer who signs up
   meanwhile shifts nothing. The log comes first; one page that could not be read means no log entry and no file.

**Differs from the plan.** The migration also **replaces** `admin_customers()`, the whole list, in one line: it counts
the blocks of a page only where they are a list. So it runs in its turn, and whatever replaces that function later
starts from the body in this migration. `admin_customers_page()` has one argument more than planned, `after`.

**Consequences.**

- A new screen of the console asks one of the hooks in `queries.ts` or gets a function of its own; it never calls
  `useCustomers()`. `console-controls.test.ts` holds that.
- Kinds and templates that are no key of ours arrive as "other"; names are cut at 120 letters.
- Measured on the local stack (processor time, pages of 2 KB, ten sign-ins per account): with 20,000 accounts a page of
  the list 0.15 s, with a search 0.4 s, Overview and Analytics 0.6 s, the log 1.2 s. The log is the first to reach the
  limit of 8 s, at about a million sign-ins in 30 days; then a sign-in's flags belong in a column, written when it is
  recorded.
- Known limits. When one account goes and another comes between two pages, the list is as long as before: until the next
  refresh one row can be missing or stand there twice. The activity log, contract requests, referrals and reports have
  reads of their own, without the 30 seconds. *Since 2026-12-24 ([0137](0137-what-a-page-loads-first.md)):* the 30
  seconds hold for every read of the console's start, too: the session, `admin_me`, `admin_team` and what
  `live-customers.ts` reads. A list of members that does not come leaves the console open; page views that do not come
  are a failure, not a zero.
- `admin_customers()` and `admin_page_stats()` stay in the database as the way without the migration. They can go once
  step 23 has run and no console from before is open.
- Tests: `customers/{questions,queries,queries-demo,figures,pages}.test`, `supabase/tests/console_reads.test.sql`,
  `e2e/admin-reads-app.spec.ts` (stub build; since 2026-12-24 in CI's job `e2e-stub`),
  `e2e/admin-reads-real-app.spec.ts` (`@real`).

**Questions for the owner.** May members who only look see the customers' sign-in log with IP addresses, and their names
and e-mail addresses (H2.3)? Until answered the rights are those of ADR 0016.
