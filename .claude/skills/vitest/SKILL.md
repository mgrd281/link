---
name: vitest
description: Vitest fast unit testing framework powered by Vite with Jest-compatible API. Use when writing tests, mocking, configuring coverage, or working with test filtering and fixtures.
metadata:
  author: Anthony Fu
  version: "2026.10.23"
  source: Generated from https://github.com/vitest-dev/vitest, scripts located at https://github.com/antfu/skills
---

> **Linkyo note.** Linkyo's rules (`CLAUDE.md` and the `linkyo-*` skills, for test runs `linkyo-qa-release`) win over
> this skill and its references. Here:
> - **Version.** The references come from the Vitest docs at 5.1.0-beta.1 (`GENERATION.md`). Linkyo pins `vitest`
>   5.1.0 in the `catalog:` of `pnpm-workspace.yaml`. When unsure about an option, check the installed types in
>   `apps/web/node_modules/vitest`. Node 22 (`.nvmrc`) has no global `Temporal`, so the v5 `Temporal` lines do not
>   apply yet.
> - **Run tests with pnpm, not npm or npx.** Use `pnpm test` (turbo, every package) or `pnpm --filter @linkyo/web test`.
>   For one file, use `pnpm --filter @linkyo/web exec vitest run <file>`. Unset `ANTHROPIC_BASE_URL` first
>   (`linkyo-qa-release`, "Container notes").
> - **Install nothing without asking.** The `npm i -D` lines for `@vitest/coverage-v8`, `@vitest/coverage-istanbul`,
>   `jsdom` and `happy-dom` are not for this repo. None of them is installed, and the unit tests run in the default
>   `node` environment. Ask the user before adding any package.
> - **Reports stay out of git.** In 5.1.0 the `json`, `junit` and `blob` reporters write under `.vitest/` in the
>   package root (`apps/web/.vitest/`) unless given `--outputFile`, and the root `.gitignore` does not cover
>   `.vitest/`. Pass `--outputFile` with a path in the session scratchpad, or delete `.vitest/` afterwards. Don't add it
>   to `.gitignore` (as `references/core-config.md` suggests) without asking.
> - **Time zones.** `apps/web/vitest.config.ts` does not pin `TZ`, so tests run in the machine's zone. Write instants
>   with `Z` or an offset (`vi.setSystemTime(new Date("2027-02-26T07:00:00Z"))` in
>   `apps/web/src/app/api/bookings/routes.test.ts`). Assert in a named zone (`getUTC*`, or `Intl.DateTimeFormat` with
>   `timeZone`), not with local-time getters such as `getFullYear()` or `getHours()`. A test that needs a zone sets
>   `process.env.TZ` and restores it afterwards, as `apps/web/src/features/app/weekday.test.ts` does.
> - **Marked corrections** (`Linkyo change` comments): the "Browser + Node Projects" example in
>   `references/advanced-projects.md` is outdated. The Codecov upload in `references/features-coverage.md` was
>   removed. The "Mock Date" examples carry a time-zone warning.

Vitest is a next-generation testing framework powered by Vite. It provides a Jest-compatible API with native ESM, TypeScript, and JSX support out of the box. Vitest shares the same config, transformers, resolvers, and plugins with your Vite app.

**Key Features:**
- Vite-native: Uses Vite's transformation pipeline for fast HMR-like test updates
- Jest-compatible: Drop-in replacement for most Jest test suites
- Smart watch mode: Only reruns affected tests based on module graph
- Native ESM, TypeScript, JSX support without configuration
- Multi-threaded workers for parallel test execution
- Built-in coverage via V8 or Istanbul
- Snapshot testing, mocking, and spy utilities

> The skill is based on Vitest 5.1.0-beta.1, generated at 2026-10-23.

## Core

| Topic | Description | Reference |
|-------|-------------|-----------|
| Configuration | Vitest and Vite config integration, defineConfig usage | [core-config](references/core-config.md) |
| CLI | Command line interface, commands and options | [core-cli](references/core-cli.md) |
| Test API | test/it function, modifiers like skip, only, concurrent | [core-test-api](references/core-test-api.md) |
| Describe API | describe/suite for grouping tests and nested suites | [core-describe](references/core-describe.md) |
| Expect API | Assertions with toBe, toEqual, matchers and asymmetric matchers | [core-expect](references/core-expect.md) |
| Hooks | beforeEach, afterEach, beforeAll, afterAll, aroundEach | [core-hooks](references/core-hooks.md) |

## Features

| Topic | Description | Reference |
|-------|-------------|-----------|
| Mocking | Mock functions, modules, timers, dates with vi utilities | [features-mocking](references/features-mocking.md) |
| Snapshots | Snapshot testing with toMatchSnapshot and inline snapshots | [features-snapshots](references/features-snapshots.md) |
| Coverage | Code coverage with V8 or Istanbul providers | [features-coverage](references/features-coverage.md) |
| Test Context | Test fixtures, context.expect, test.extend for custom fixtures | [features-context](references/features-context.md) |
| Concurrency | Concurrent tests, parallel execution, sharding | [features-concurrency](references/features-concurrency.md) |
| Filtering | Filter tests by name, file patterns, tags | [features-filtering](references/features-filtering.md) |
| Test Tags | Label tests with tags to filter runs and apply shared options | [features-test-tags](references/features-test-tags.md) |
| Reporters | Built-in reporters, default selection, CI/output config | [features-reporters](references/features-reporters.md) |
| Benchmarking | Write benchmarks with the bench fixture (Tinybench) | [features-benchmarking](references/features-benchmarking.md) |

## Advanced

| Topic | Description | Reference |
|-------|-------------|-----------|
| Vi Utilities | vi helper: mock, spyOn, fake timers, hoisted, waitFor | [advanced-vi](references/advanced-vi.md) |
| Environments | Test environments: node, jsdom, happy-dom, custom | [advanced-environments](references/advanced-environments.md) |
| Type Testing | Type-level testing with expectTypeOf and assertType | [advanced-type-testing](references/advanced-type-testing.md) |
| Projects | Multi-project workspaces, different configs per project | [advanced-projects](references/advanced-projects.md) |
