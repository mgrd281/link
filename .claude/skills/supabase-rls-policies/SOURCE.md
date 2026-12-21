# Source

- Repository: [github/awesome-copilot](https://github.com/github/awesome-copilot)
- Path: `skills/supabase-rls-policies` (`SKILL.md`, the only file)
- Commit: `ff621dadd3b03a0494ee6cc1ed6a51972288839f` (committed 2026-12-21). The skill folder last changed in
  `e593e66` (2026-11-08); it is the same at `a0fa740`, the commit the search reviewed.
- Vendored: 21 December 2026, at the user's request, with
  `npx skills add github/awesome-copilot --skill supabase-rls-policies -a claude-code --copy -p -y`.
  `skills-lock.json` at the repository root records the source and hash.
- Licence: MIT (`LICENSE`, copied from the repository root, Copyright GitHub, Inc.)

## What was checked

- The installed folder matched upstream at the commit above before any edit, and `git diff a0fa740 ff621da` shows no
  change to the skill or the licence.
- `SKILL.md` was read in full. It is Markdown with SQL examples only: no scripts, hooks, binaries, install or download
  commands, run-time fetches, telemetry or pre-approved tools. The links under "References" are reading material
  (Supabase, PostgreSQL and PostgREST docs, Supabase Auth source on GitHub); nothing tells the agent to fetch them.
- No steering beyond the skill: no canned replies, no "say nothing else", no writes to `CLAUDE.md` or `AGENTS.md`.
  Its workflow asks the agent to confirm access rules with the user and not to change a policy just to make a test pass.
- Scanned for invisible or control Unicode characters and HTML comments: none (the file was plain ASCII).
- No UI: no shadows, underlines, raw colours or sizes, cookies or third-party loads.
- No references to other skills or to files that do not exist here.
- Linkyo facts were checked in the repository: `db:test` and `db:start` in the root `package.json`; every file in
  `supabase/tests/` is named `<area>.test.sql` and uses `select no_plan();`; `public_page()` is granted to `anon`;
  billing and booking tables revoke direct writes, and `supabase/tests/bookings.test.sql` probes them with
  `throws_ok(..., '42501', ...)`; team roles are checked by `require_permission` and no migration reads `app_metadata`.

## Linkyo changes

Each change is marked in `SKILL.md`: a "Linkyo note" quote under the title and `Linkyo change` comments where text was
changed or added.

- A Linkyo note: `CLAUDE.md` and the `linkyo-*` skills win, `linkyo-supabase` on grants, functions-only writes and
  definer functions; definer functions stay in `public` on purpose; team roles and Pro live in tables; `pnpm db:test`,
  `supabase/tests/<area>.test.sql` and `no_plan()`; `42501` with `throws_ok` on functions-only tables; `example.com`
  fixtures; the `using (true)` check on the local stack only, never committed.
- Workflow: `pnpm db:test` and `pnpm db:start` instead of `supabase test db` and `supabase start`; the mutation copy is
  never committed.
- "Never create one in an exposed schema" and its checklist item now say what a callable definer function in `public`
  needs: a caller check, `search_path = ''`, a revoke from `public` (and `anon` unless visitors may call it) and an
  explicit grant.
- Template: file name `notes.test.sql`, fixture addresses on `example.com` (`test.com` is a real domain), and a note on
  functions-only tables.
- The search brief also said `linkyo-supabase` wins on primary keys. That skill has no rule on primary keys, so the
  note does not claim one. The note adds one point the brief did not ask for: team roles and Pro live in tables
  (`require_permission`, `has_pro`), because upstream's "store roles, teams and plans in `app_metadata`" would steer
  away from Linkyo's pattern.

## Files removed

None. Upstream's folder holds only `SKILL.md`.

## Updates

`npx skills update` would replace `SKILL.md` with the upstream file and drop the Linkyo changes. Apply them again
after an update and check them against `linkyo-supabase`.
