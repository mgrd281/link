# Source

- Repository: [antfu/skills](https://github.com/antfu/skills), path `skills/vitest` (`SKILL.md`, `GENERATION.md` and
  the 19 files in `references/`).
- Commit: `33347c73b1227a4e15ee653fc4d617ac2e820b86` (committed 2026-12-15).
- License: MIT (`LICENSE`, copied unchanged from `LICENSE.md` at the repository root, © 2025-PRESENT Anthony Fu).
- Vendored on 21 December 2026 at the user's request, installed with
  `npx skills add antfu/skills --skill vitest -a claude-code --copy -p -y`. `skills-lock.json` at the repository root
  records the source, commit and hash.
- `GENERATION.md` is kept as upstream wrote it. It records where the text came from: the Vitest docs at commit
  `a5022655de04ec3581026dac16b11251e4b6d40d`, generated on 2026-10-23. `SKILL.md` names that as Vitest 5.1.0-beta.1.
  Linkyo pins `vitest` 5.1.0 (`pnpm-workspace.yaml`, `catalog:`).

## What was checked

- The installed folder matched upstream `skills/vitest` at that commit byte for byte (`diff -r`) before the Linkyo
  changes.
- Every file was read in full. They are Markdown only: no scripts, hooks, binaries, pre-approved tools, canned replies,
  telemetry or writes into `CLAUDE.md` or `AGENTS.md`. No invisible or control Unicode characters. The HTML comments
  hold only "Source references" links to vitest.dev. Every link between the files resolves (33 upstream, 34 with the
  one the Linkyo mark in `references/advanced-projects.md` adds).
- Nothing is fetched or installed at run time. The text shows setup snippets: `npm i -D` for `@vitest/coverage-v8`,
  `@vitest/coverage-istanbul`, `jsdom` and `happy-dom`, and `yarn add -D vite`. None of those packages is installed
  here, and the Linkyo note says to ask first. `bench.from(..., () => fetch(url))` is an API example.
- The only line aimed at agents (`references/features-filtering.md`: run `vitest run --since-last-run` after each
  edit and a full run before finishing) is on topic. `linkyo-qa-release` still decides what "done" means.
- No design or privacy rules are touched: there are no UI examples, shadows, underlines, colours, cookies or
  third-party loads on pages.
- Facts the note relies on, checked in the repo: `apps/web/node_modules/vitest` is 5.1.0; `apps/web/vitest.config.ts`
  sets no `TZ` and no `environment`, and neither do the package configs; `apps/web` runs `vitest run` as `test`, the
  root runs `turbo run test`; `.nvmrc` is 22 and Node 22 has no global `Temporal`; `.github/workflows/ci.yml` runs
  `pnpm test` with no coverage step. In the installed 5.1.0 types, `browser.provider` is an object
  (`BrowserProviderOption`) and `browser` has no `name`. With `TZ=America/New_York`,
  `new Date('2024-01-01').getFullYear()` is 2023.
- Spot-checked v5 names against the installed package: `clearMocks` defaults to true, `toNotFake`, `vi.when`,
  `isWhenChain`, `toHaveBeenExhausted`, `sinceLastRun` and `lastFailed` exist.

## Linkyo changes

Each change is marked in the files: a "Linkyo note" quote in `SKILL.md`, `Linkyo change` comments where text was
changed or removed.

- `SKILL.md`: a Linkyo note right under the front matter (upstream has no title). Linkyo's rules (`CLAUDE.md`,
  the `linkyo-*` skills, `linkyo-qa-release` for test runs) win. The docs are from 5.1.0-beta.1 and 5.1.0 is
  installed. Tests run with pnpm (`pnpm test`, `pnpm --filter @linkyo/web test`). No packages without asking.
  Reports stay out of git: the `json`, `junit` and `blob` reporters write under `.vitest/` by default (checked:
  `--reporter=json` wrote `.vitest/json/output.json` in the Vitest root), which the root `.gitignore` does not cover. A
  time-zone point: `TZ` is not pinned, so write instants with `Z` or an offset and assert in a named zone.
- `references/advanced-projects.md`: the "Browser + Node Projects" example is marked outdated (removed string
  provider and `browser.name`), with a pointer to the object provider in `references/advanced-environments.md`.
- `references/features-coverage.md`: the "CI Integration" example was removed (`npm run test:coverage` and a Codecov
  upload with `codecov/codecov-action@v3`, a third-party upload Linkyo's CI does not do).
- `references/advanced-vi.md` and `references/features-mocking.md`: a time-zone warning after the "Mock Date"
  examples, which read local time.

## Files removed

None. Every upstream file of `skills/vitest` is kept.

## Not taken

The other skills in antfu/skills at that commit were not installed. Among them are `vite`, `vue`, `nuxt` and `pnpm`;
the `pnpm` skill is written for pnpm 12.18, while the root `package.json` pins `pnpm@10.28.0`.

`npx skills update` would replace the Linkyo changes with the upstream files; apply them again after an update.
