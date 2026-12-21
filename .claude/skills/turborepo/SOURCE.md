# Source

- Repository: [vercel/turborepo](https://github.com/vercel/turborepo), path `skills/turborepo` (`SKILL.md` only).
- Commit: `13884ffb39702981b569c44873c57dec0fdf863c` (committed 2026-12-20).
- License: MIT (`LICENSE`, copied unchanged from the repository root, © 2026 Vercel, Inc).
- Vendored on 21 December 2026 at the user's request, installed with
  `npx skills add vercel/turborepo --skill turborepo -a claude-code --copy -p -y`. `skills-lock.json` at the
  repository root records the source, commit and hash.

## What was checked

- The installed `SKILL.md` matched upstream at that commit byte for byte before the Linkyo note was added.
- Read in full. It is Markdown only: no scripts, hooks, binaries, pre-approved tools, canned replies or writes into
  `CLAUDE.md` or `AGENTS.md`. No invisible or control Unicode characters and no HTML comments.
- It fetches and installs nothing. It points the agent at the docs bundled in the installed `turbo` package
  (`node_modules/turbo/docs/README.md`) and, for pnpm's layout, at `node -p "require.resolve('turbo/package.json')"`.
  Both work here: the root `package.json` pins `turbo` 2.11.11, `node_modules/turbo` links to
  `node_modules/.pnpm/turbo@2.11.11/node_modules/turbo`, and its `docs/README.md` exists.
- Its one install line ("If `turbo` is not installed …") does not apply: turbo is installed.
- The bundled docs (part of the `turbo` package, not of this skill) describe opt-in features the Linkyo note guards:
  Remote Caching with a Vercel account, and `agentGuidance`, which makes turbo keep a block in `AGENTS.md`
  (`reference/configuration.mdx`, `guides/ai.mdx`). They also show `npx @turbo/codemod`, `npx turbo-ignore` and
  `npx skills add vercel/turborepo`.
- No design, privacy or creator-page rules are touched: the skill holds no UI examples.

## Linkyo changes

Only the "Linkyo note" quote under the title. The upstream text is unchanged.

- Linkyo's rules (`CLAUDE.md`, the `linkyo-*` skills) win.
- Keep `turbo` pinned at 2.11.11; run it through the root scripts or `pnpm turbo …`, never through `npx`.
- New build-time variables go into `tasks.build.env` in `turbo.json` (strict env mode; `linkyo-qa-release`). Only
  `NEXT_PUBLIC_*` passes unlisted, through framework inference (bundled
  `crafting-your-repository/using-environment-variables.mdx`); the note says to list those too.
- No Remote Caching and no `agentGuidance` without asking the user.
- Keep `TURBO_TELEMETRY_DISABLED: 1` in `.github/workflows/ci.yml`.

## Not taken

- `skills/add` from the same commit (adds Turborepo to a repository that has none and reads turborepo.dev pages).
  Linkyo already runs Turborepo, so it is not needed.

`npx skills update` (or the docs' `npx skills add vercel/turborepo`) would replace the Linkyo note with the upstream
file; add it again after an update.
