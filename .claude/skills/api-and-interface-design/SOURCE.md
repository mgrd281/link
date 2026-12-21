# Source

- Repository: [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)
- Path: `skills/api-and-interface-design` (SKILL.md, the only file)
- Commit: `6d9652ef3c1d10676d2bd61284e66c86cd3c6b41` (committed 2026-12-19)
- Vendored: 21 December 2026, at the user's request, with
  `npx skills add addyosmani/agent-skills --skill api-and-interface-design -a claude-code --copy -p -y`.
  `skills-lock.json` at the repository root records the source and hash.
- Licence: MIT (`LICENSE`, copied from the repository root, © 2025 Addy Osmani). The same repository is already vendored
  for `documentation-and-adrs`.

## What was checked

- The installed folder was compared with a fresh clone at the commit above: identical before the Linkyo changes.
- `SKILL.md` was read in full. It is Markdown only: no scripts, hooks, binaries, links or install commands, nothing
  fetched at run time, no telemetry.
- No instructions that steer the agent beyond the skill: no canned replies, no writing into `CLAUDE.md` or `AGENTS.md`,
  no pre-approved tools.
- Scanned for invisible or control Unicode characters and HTML comments: none (only em dashes, arrows, ✓ and ✗).
- No UI examples, so no shadows, underlines, raw colours or third-party loads.
- It referred to one sibling skill, `deprecation-and-migration`, which is not installed here.
- The Linkyo facts in the note were checked against `apps/web/src/features/bookings/server/respond.ts`,
  `apps/web/src/app/api/bookings/manage/route.ts`, `supabase/migrations/20261220100000_bookings.sql`,
  `supabase/migrations/20261220120000_booking_review.sql` (the current `booking_create`),
  `docs/DECISIONS/0110-appointments.md` (§3, §5) and
  `.claude/skills/supabase-postgres-best-practices/references/data-pagination.md`.
- The search brief called the error codes camelCase. They are mixed (`notFound`, `rateLimited`, but `key_reuse`,
  `busy_retry`, `too_late`), so the note says they keep their current spelling.

## Linkyo changes

Each change is marked in the file: a "Linkyo note" quote at the top, a `Linkyo change` comment where text was removed.

- A Linkyo note at the top: existing route contracts win (flat `{ ok: false, error }` refusals, codes as spelled now,
  400 `invalid` with `{ field }`, action-in-body routes backed by SQL functions, ADR 0110); no renames for naming
  style; idempotency claimed in Postgres, as `booking_create` does (the account's `booking_settings` row lock first,
  then the key's look-up, backed by a unique constraint); keyset pagination per
  `supabase-postgres-best-practices`; `deprecation-and-migration` is not installed.
- Removed the pointer to `deprecation-and-migration` under Hyrum's Law.

## Files not vendored

Only `skills/api-and-interface-design` was copied. The repository's `hooks/`, `plugin.json`, `agents/`, `commands/`,
`scripts/`, `CLAUDE.md` and `AGENTS.md` are not part of this skill and were left out.

`npx skills update` would replace the Linkyo changes with the upstream file; apply them again after an update.
