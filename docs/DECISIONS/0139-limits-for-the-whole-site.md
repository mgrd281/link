# 0139 — Limits counted once for the whole site

**Status.** Accepted (2026-12-24), for H2.7 of [the programme](../PROGRAMME.md). It extends decision 2 of
[0090](0090-csp-and-limits.md), whose limits count per server. The code works without the migration
`20261230110000_rate_limits.sql`; that one waits for a sentence in the privacy policy (`docs/SUPABASE_SETUP.md`, step
24).

**Context.** `lib/rate-limit.ts` counts in the memory of one server and forgets with it. Somebody spread over several
servers gets the limit several times. That is enough where a request costs little; it is not where a request sends an
e-mail or tries a code.

**Decision.**

1. **A second count in Postgres, behind the first** (`src/lib/server/shared-limit.ts`, `sharedLimit()`; the function
   `rate_limit_take()`, which only the server may call). The server's own count comes first: what it refuses never
   reaches the database. What the database refuses is refused here until its window ends, without asking again.
2. **Which routes.**

   | Route | Counted for the whole site | In one server's memory |
   |---|---|---|
   | `POST /api/auth/code` | 30 per client address and 10 per e-mail address **together with** the client address in 15 min; 20 e-mails sent to one address in 10 min, sign-up and sign-in together | |
   | `POST /api/auth/verify`, `/api/auth/password` | 40 per client address in 15 min | 8 per e-mail address in 15 min |
   | `POST /api/auth/handoff` | 10 per account in 10 min | 60 per client address in 10 min |
   | `POST /api/reports` | 10 per client address and 5 per e-mail address an hour | |
   | `POST /api/contact` | 5 per client address and 3 per e-mail address an hour, 100 messages a day | |

   Every other route keeps its count in memory or in SQL as before: bookings (`booking_limits`), withdrawals and
   cancellations (`form_limits`), tour dates and the AI (their quotas) count in the database already; `import-links`,
   `link-metadata`, `username`, `app/page`, `account/publish`, `csp-report` and `client-error` send nothing, let nobody
   guess, and a counter would cost more than the request. `admin/verify` exists in the demo only.
3. **A stranger who types somebody's e-mail address never locks that person out.**
   - Codes: the ten count for the e-mail address and the client address as a pair, so a stranger stops only themselves.
     After 20 e-mails in ten minutes, a code's life, no further one goes out and the answer is the usual one: the last
     e-mail's code is still good. Counted is what went out, not what was asked for.
   - Trying a code or a password: the count per e-mail address stays in one server's memory. The number is that of the
     database's own count for accounts, so the ninth try is refused in the same words with an account and without.
   - Reports and messages: the count per e-mail address does hold for the whole site. It keeps a mailbox from filling up
     with receipts, and being refused costs an hour, not an account.
4. **The order in a route:** a request that a browser says comes from another website is refused with 403 before
   anything counts; then the count per client address, the form's own rules, and the count per e-mail address. So
   another website uses up nothing, and an incomplete form nothing of what an e-mail address may have. A new route with
   a limit asks `fromAnotherSite` (`src/lib/server/other-site.ts`) first. The contact form, which only our own page
   sends, is stricter: it also refuses a request that does not say where it comes from (`fromOwnPage`).
5. **Never the reason nobody can sign in.** The database has 1.5 s; after no answer, or after two slow ones in a row, it
   is left alone for 30 s, and for ten minutes when it does not have the function yet. Meanwhile each server counts
   alone, as before, and the log says so once.
6. **What is kept.** The limit's name, a key, a number and when the window ends. The key is an HMAC over the value, the
   limit and the Berlin day, with a key only the server has: nobody can read anything back from it, and it is another
   one every day. The job `linkyo-purge-rate-limits` deletes what has ended **every five minutes**, so a row lives a day
   and five minutes at most. Because these values are made from an IP address or an e-mail address, the migration runs
   only once the privacy policy names them.

**Consequences.**

- At midnight in Berlin the keys change, so a window that crosses it begins anew: at most twice the number, once a day.
- These counts belong to our routes. Supabase Auth has limits of its own, which are set in the project and hold beside
  them (questions below).
- When the contact form's 100 messages a day are used up, it refuses everybody until midnight and names our e-mail
  address, and the log says so. The number is small because booking and contract e-mails share the sender's quota.
- The firewall rules of ADR 0090 stay useful: they stop a flood before a server starts.
- Tests: `lib/server/shared-limit.test.ts`, `lib/server/other-site.test.ts`, `app/api/limits.test.ts`, the routes' own
  tests, `supabase/tests/rate_limits.test.sql`, `e2e/rate-limit.spec.ts`, `e2e/rate-limit-real.spec.ts` (`@real`).
  Against the local stack a count outlives the server: a run that needs more than the contact form's 100 a day starts
  with `pnpm db:reset`.

**Questions for the owner.** 1. The sentence in the privacy policy. 2. In the hosted project (Supabase, Auth, Rate
Limits): how many e-mails an hour, how long between two to one mailbox (30 s, `docs/SUPABASE_SETUP.md`), how many
sign-ins per address, and whether its captcha is worth a third party on the sign-in pages. 3. Whether `name+tag@…`
counts as `name@…`: today they are two addresses.
4. Whether the plan allows rate-limit rules in Vercel's firewall.
