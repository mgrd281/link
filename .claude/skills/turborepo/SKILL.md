---
name: turborepo
description: Configure and troubleshoot Turborepo repositories. Use when working with turbo.json, task pipelines, caching, Remote Cache, the turbo CLI, filtering, environment variables, package boundaries, monorepo structure, or CI workflows.
---

# Turborepo

> **Linkyo note.** Linkyo's rules (`CLAUDE.md` and the `linkyo-*` skills) win over this skill and the bundled docs.
> Here:
> - The root `package.json` pins `turbo` to exactly `2.11.11`; `node_modules/turbo` is pnpm's link to that release
>   and holds `docs/README.md`. Keep it pinned. Run turbo through the root scripts (`pnpm build`, `pnpm lint`,
>   `pnpm typecheck`, `pnpm test`) or `pnpm turbo …`, never through `npx` (the docs' `npx @turbo/codemod` and
>   `npx turbo-ignore` download packages that are not installed here).
> - Every new build-time variable goes into `tasks.build.env` in the root `turbo.json`. Strict env mode, turbo's
>   default, hides unlisted variables from `next build` (`linkyo-qa-release`, "Build-time variables"); apart from
>   system variables such as `PATH`, only `NEXT_PUBLIC_*` gets through unlisted, by framework inference. List those
>   too, as `NEXT_PUBLIC_BOOKINGS` is.
> - Don't turn on Remote Caching (it links a Vercel account) or `agentGuidance` (turbo then writes a managed block
>   into `AGENTS.md`) without asking the user.
> - Keep `TURBO_TELEMETRY_DISABLED: 1` in `.github/workflows/ci.yml`.

The complete Turborepo documentation ships inside the installed `turbo` package. Do not rely on this skill for framework guidance. Always read the bundled docs, which match the installed version exactly.

Start with:

```text
node_modules/turbo/docs/README.md
```

Use that task index to choose the smallest relevant documentation page. Read it before changing Turborepo configuration, package scripts, or CI workflows.

If the package manager uses a non-flat `node_modules` layout or a workspace link, resolve the package location first:

```sh
node -p "require.resolve('turbo/package.json')"
```

Then read `docs/README.md` relative to the resolved package directory.

If `turbo` is not installed, inspect the repository's package manager and existing version constraints before adding it. After installation, use the bundled docs rather than guidance for a different release.
