# Source

- Repository: [phuryn/product-engineering](https://github.com/phuryn/product-engineering)
- Path: `app-stack/skills/transactional-email` (SKILL.md, receipts.md, references/delivery.md)
- Commit read: `118c17bea2bc49e8ada8c09ce96f672cac5d31f1` (committed 2026-12-20)
- Vendored: 21 December 2026, at the user's request, with
  `npx skills add phuryn/product-engineering --skill transactional-email -a claude-code --copy -p -y`.
  `skills-lock.json` at the repository root records the source, commit and hash.
- Licence: MIT (`LICENSE.md`, copied unchanged from the repository root, © 2026 Pawel Huryn; the `app-stack` plugin's
  `plugin.json` also says MIT).

## What was checked

- The installed folder was compared with upstream at that commit before any edit: identical.
- Every vendored file was read in full. They are Markdown only: no scripts, hooks, binaries or install commands, no
  run-time fetches, no telemetry, no pre-approved tools, no canned replies, no writes to `CLAUDE.md` or `AGENTS.md`.
- Scanned for invisible or control Unicode characters and HTML comments: none. No shadows, underlines, raw colours or
  sizes, cookies or third-party loads; the only links are example addresses and Postmark's API documentation.
- The text named four sibling skills that are not installed here (`environments`, `supabase-production`,
  `release-gate`, `saas-authorization`); their references now point to `linkyo-supabase`, `linkyo-qa-release` and
  ADR 0110 §17.
- Linkyo facts checked in the repository: `apps/web/src/features/email/tem-sender.ts` classes a timeout or a lost
  connection as `transient`; ADR 0110 §11 says the same and §12 backs transient failures off and retries them; MAIL-1
  in `docs/PROGRAMME.md` (Phase B5, item 7) plans the reconciliation; the outbox `booking_notifications`, its states,
  `booking_notify`, `booking_snapshot`, the claim functions and the trigger `bookings_cancel_on_account_delete` are in
  `supabase/migrations/20261220100000_bookings.sql` (the link resend's and the notification-address code's direct
  inserts there and in `20261220120000_booking_review.sql`; no claim function records an attempt on the row);
  `EMAIL_TRANSPORT` values are in
  `apps/web/src/features/email/send.ts`.
- TEM facts were read in Scaleway's Go SDK (`scaleway/scaleway-sdk-go`, `api/tem/v1alpha1/tem_sdk.go`, master
  `25895fc`, 2026-12-21): the send request has no idempotency key or metadata field; List emails filters by
  `mail_rcpt`, `since`, `until`, `subject`, `search`, `message_id` and `statuses`.
- Only `app-stack/skills/transactional-email` was copied; the upstream repository's own `CLAUDE.md` and `AGENTS.md`
  were not.

## Linkyo changes

Each change is marked in the file: a "Linkyo note" quote at the top of `SKILL.md`, `Linkyo change` comments where text
was changed or added.

- The Linkyo note: `CLAUDE.md`, ADR 0110 §11–12 and the `linkyo-*` skills win; the provider is Scaleway TEM, and
  Postmark and Resend are examples; sign-in is Supabase Auth, not Clerk; the booking SQL functions write the outbox rows
  (a booking's e-mails through `booking_notify`, the link resend and the notification-address code directly; one
  trigger on account deletion); rule 2's "member id, never the address" is replaced by ADR 0110's `snapshot`; TEM has
  no idempotency key, so a timed-out send is settled through List emails as MAIL-1 plans: one match is sent, no match on
  a second look a minute later is retried, anything else becomes `unknown`, never resent; MAIL-1 does not yet cover a
  sender that stops between TEM's acceptance and the mark (the next claim sends the row again); ADR 0110 does not
  mention a `List-Unsubscribe` header or RFC 8058.
- The search brief asked that a row with no proven match go to `unknown`. The note follows MAIL-1 in
  `docs/PROGRAMME.md` instead, the repository's committed plan: no match on the second look is retried.
- `SKILL.md`: marks at rules 2 and 5; the `environments`, `supabase-production` and `release-gate` references and the
  related-skills list replaced.
- `references/delivery.md`: a Linkyo line in "The outbox", "The receipt" and "Shared provider server" (no `mailbox`
  transport); a Scaleway TEM bullet in "Reconciliation"; the `supabase-production` and `environments` references
  replaced.
- `receipts.md` is unchanged.

## Files removed

None. Upstream's skill folder has exactly the three vendored files; `LICENSE.md` and this file were added.

`npx skills update` would replace the Linkyo changes with the upstream files; apply them again after an update.
