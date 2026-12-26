# Lanes: building several phases at once

The rules for work that runs in parallel lanes (the 2027 programme, [PROGRAMME.md](PROGRAMME.md) "Lanes"; programme
phase G.9). They sit beside the lane gate that [ADR 0104](DECISIONS/0104-event-feeds.md) ("The lane gate") recorded
for the 2026-12 build programme, and they apply to every lane from phase G on.

## Who may run beside whom

- Two lanes run at once only when they touch disjoint files. The order and the lanes the programme allows are in
  [PROGRAMME.md](PROGRAMME.md) "How to read this plan": L beside B2–B3, B4 and B6 as two lanes, B5 from B2 on (merging
  after B4 and B6), H2.1 + H3.1 + H3.3 during B4–B7 (merging before B8).
- A file both lanes must change (the messages, the changelog, a shared test) is merged key by key, keeping both sides,
  as ADR 0104's merge gate did; neither lane rewrites the other's lines.

## Integration branch

- Each lane works on its own branch and merges into an **integration branch**, never straight into the default
  branch. The integration branch is cut from the default branch when the first lane of a step starts.
- A lane merges only after its own gates pass on its branch (the phase's standard acceptance, SA-1 to SA-8 as the
  phase names them). The integration branch then runs the gates again on the merged tree: static checks, the database
  suites under the lock below, the demo build with the route budgets, Playwright desktop and mobile, and the
  production-shape run (`e2e/production-shape.spec.ts`).
- **The lane gate** (ADR 0104): a lane over its budget allowance (`scripts/check-route-budgets.mjs`, its ratchets and
  the phase's allowance) moves code into a lazy chunk before it merges; an allowance is raised only by a recorded
  decision with the measured numbers, never silently.
- The default branch receives the integration branch once every lane of the step has merged and the merged tree is
  green; every merge ships ([PROGRAMME.md](PROGRAMME.md), "Off until live").

## The local Supabase stack: one per machine, under a lock

The stack (`pnpm db:start`) binds fixed ports, so two lanes on one machine share it. Every command that uses it runs
under one lock:

```bash
flock /tmp/linkyo-db.lock -c 'pnpm db:reset && pnpm db:test && pnpm db:lint && pnpm db:types'
flock /tmp/linkyo-db.lock -c 'cd apps/web && env $REAL npx playwright test --grep @real --project desktop --project mobile'
```

That covers every `pnpm db:*` command and every `@real` or `@global` Playwright run. A lane never resets the database
while another holds the lock, and a `@real` spec reads only the rows its own test created (a per-test tag).

## Ports

Lane N (1, 2, …) uses its own set, read by `playwright.config.ts` and the mocks; the defaults stay for CI and for a
single lane:

| What | Default | Lane N |
|---|---|---|
| The app (`PORT`) | 3100 | 3100 + N |
| Anthropic stand-in (`MOCK_ANTHROPIC_PORT`) | 54399 | 55100 + N |
| Stripe stand-in (`MOCK_STRIPE_PORT`) | 54398 | 55200 + N |
| Ticketmaster stand-in (`MOCK_TICKETMASTER_PORT`) | 54397 | 55300 + N |
| Instagram stand-in (`MOCK_INSTAGRAM_PORT`, reserved: no stand-in yet) | — | 55400 + N |
| Stand-in for creators' calendars (`MOCK_CALENDAR_PORT`; the app reads it only with `BOOKING_CALENDAR_TEST_PORT` set to the same port) | 54396 | 55500 + N |
| Vercel and DNS stand-in for custom domains (`MOCK_VERCEL_PORT`) | 54395 | 55600 + N |
| Stand-in for the music stores (`MOCK_MUSIC_PORT`) | 54394 | 55700 + N |

- Stop only your own server, by port: `fuser -k "$PORT/tcp"`. Never `pkill` by name: it stops other lanes' servers.
- Leave `PW_REUSE_SERVER` unset, so a run never tests a server another lane started.
- Build folders: each lane builds in its own worktree. The production-shape build writes to `.next-production`
  (`scripts/build-production-shape.mjs`), so it never replaces a lane's e2e build in `.next`.

The skill `linkyo-qa-release` ("Several lanes at once") carries the same numbers for day-to-day use.
