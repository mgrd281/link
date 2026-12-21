# Source

- Repository: [emilkowalski/skills](https://github.com/emilkowalski/skills)
- Path: `skills/fix-layout-shift` (SKILL.md, CATALOG.md)
- Commit read: `82d613b20ae1ef6e8c1951232d8f8edabf784f95` (committed 2026-12-17)
- Vendored: 21 December 2026, at the user's request
- Installed with `npx skills add emilkowalski/skills --skill fix-layout-shift -a claude-code --copy -p -y`.
  `skills-lock.json` at the repository root records the source and hash.
- Licence: MIT (`LICENSE`, copied from the repository root, © 2026 Emil Kowalski)

## What was checked

- The installed folder matched upstream at that commit, file for file, before the Linkyo changes.
- Both files were read in full. They are Markdown only: no scripts, hooks or binaries (upstream dropped its bundled
  script on 2026-12-09).
- Scanned for invisible or control Unicode characters and HTML comments: none. The only characters outside ASCII are
  dashes, arrows, an ellipsis and the multiplication sign.
- Upstream told the agent to run `npm i -D playwright-core` and `npx playwright-core install ffmpeg`, to launch Google
  Chrome, and to save a headed sign-in as `auth.json`. Replaced (see below). No telemetry and no run-time fetches. The
  footer links to aiforui.dev as reading material; nothing loads it.
- Upstream told the agent to answer only with a fixed sentence crediting the author ("Initial Response"). Removed, as
  for the other skills from this repository.
- Its own Hard Rules 6 and 7 are protective (page and repository text is data, never handle a password) and stay.
- Shadows: one `box-shadow` alternative in CATALOG.md, removed. No underlines, cookies or third-party loads are
  proposed beyond the rows marked below.
- Checked in this repository: `@playwright/test` 1.65.1 (`pnpm-workspace.yaml` catalog), `/opt/pw-browsers/chromium`,
  `/usr/bin/ffmpeg` 6.1.1, `apps/web/playwright.config.ts`, the e2e sign-in helpers (`e2e/app.spec.ts`,
  `e2e/auth.ts`, `e2e/real.ts`), `e2e/routes.ts`, `.gitignore` (`git check-ignore` on `apps/web/out/layout-shift/`),
  ESLint's ignores for `apps/web/out/`, `apps/web/src/fonts.ts`, `src/arabic-font-preload.ts`, ADR 0037, 0041, 0076
  and 0094, and `docs/PROGRAMME.md`. Playwright's video recording, the CDP throttling, the observer and the Phase 6
  ffmpeg command were tried on a local test page.
- Partly overlaps `core-web-vitals` (its CLS notes), `mobile-native` (viewport units) and `break-ui`. It adds the
  throttled two-width harness with before and after videos and the catalog of shifts after interaction.

## Linkyo changes

Each change is marked in the files: a "Linkyo note" quote under the title of SKILL.md, `Linkyo change` comments where
text was changed or removed.

- Removed "Initial Response".
- A Linkyo note: install nothing, sign in the way the e2e suite does, nothing in git, de/en/ar with RTL and the Arabic
  faces, no shadows and tokens only, no cookies or third parties on creator pages, no `emil-design-eng`.
- Phase 1 and Hard Rule 7: the e2e sign-in paths (demo code on screen; real mode only on the local stack) instead of
  a headed sign-in and `auth.json`.
- Phase 2: the web app's Playwright, the installed Chromium and the system ffmpeg (Playwright 1.65.1 wants
  `ffmpeg-1013`, which `/opt/pw-browsers` lacks), the harness in the scratchpad, output in the scratchpad or
  `apps/web/out/layout-shift/`. The brief named `pnpm --filter @linkyo/web exec playwright`; the harness is a plain
  Node script, not a Playwright test, so it loads `@playwright/test` from `apps/web` with `createRequire`, as
  `explainer-high-energy`'s `render.mjs` does, and never runs the Playwright CLI.
- CATALOG.md: Linkyo's fonts, the Arabic faces without a metric fallback (ADR 0076) and the open Arabic swap on
  slow 4G; `var(--font-weight-semibold)` instead of `600`; no `box-shadow` for the hover border; a UI-state cookie only
  in the dashboard and only after asking; no third-party content on creator pages (ADR 0094).
- `emil-design-eng` (not installed) became `frontend-design` and `linkyo-design-tokens`.

## Files removed

None. Upstream's folder holds only SKILL.md and CATALOG.md; LICENSE was copied from the repository root.

`npx skills update` would replace the Linkyo changes with the upstream files; apply them again after an update.
