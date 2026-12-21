# Source

- Repository: [openai/skills](https://github.com/openai/skills), path `skills/.curated/security-threat-model`
  (`SKILL.md`, `references/prompt-template.md`, `references/security-controls-and-assets.md`, `LICENSE.txt`).
- Commit read: `49f948faa9258a0c61caceaf225e179651397431` (committed 2026-06-23, the head of `main` when read; the
  skill's own last change is `5c8f1e2`, 2026-02-02). The same commit as `security-best-practices`.
- Upstream is deprecated: the repository's README says "This repository is deprecated" and points to
  [openai/plugins](https://github.com/openai/plugins). Expect no updates; this copy stays pinned to `49f948f`.
- Vendored on 21 December 2026 at the user's request, with
  `npx skills add openai/skills --skill security-threat-model -a claude-code --copy -p -y`. `skills-lock.json` at the
  repository root records the source and hash.
- Licence: Apache-2.0 (`LICENSE.txt`, the skill folder's own file, unchanged; byte-identical to
  `security-best-practices/LICENSE.txt`). Apache-2.0 §4(b) asks for a notice in modified files: every change is marked
  in the file.

## What was checked

- The installed folder was identical to upstream at that commit (`diff -r`) before any change.
- Every file was read in full. They are Markdown and one YAML file: no scripts, hooks or binaries.
- No install commands, run-time fetches, telemetry, pre-approved tools or writes into `CLAUDE.md` or `AGENTS.md`. The
  only links are the Apache licence URLs. It suggests `rg -I` for searching the code.
- Scanned for invisible or control Unicode characters and HTML comments: none. The only non-ASCII characters are
  visible punctuation (bullets, an en dash, a curly apostrophe, an arrow).
- No UI examples, so no shadows, underlines, raw colours or third-party loads. No references to files or skills that
  do not exist here.
- `references/prompt-template.md` has a role prompt ("You are a senior application security engineer …") that stays on
  the topic, tells the agent to redact secrets and asks it to pause for the user's answers before the final report.
- Not a duplicate: `security-best-practices` reviews code against framework rules and the built-in `/security-review`
  looks at a diff; this skill works at the level of trust boundaries, abuse paths and priorities.

## Linkyo changes

Each change is marked in `SKILL.md`: a "Linkyo note" quote at the top, `Linkyo change` comments where text was
changed or removed.

- A Linkyo note: `CLAUDE.md` and the `linkyo-*` skills win; run only on request; anchor existing controls in
  `linkyo-supabase`, `linkyo-payments` and ADR 0110; never quote secrets, tokens or personal data, fixtures included.
- Step 8 writes the report to `docs/security/<scope>-threat-model.md` instead of the repository root.
- The report is committed only when the user asks, because it can list threats that are not fixed yet (added after
  the independent check, 21 December 2026).

## Removed

- `agents/openai.yaml`: OpenAI app metadata (display name, short description, default prompt). Claude Code does not
  read it, and `security-best-practices` from the same commit did not keep its copy either.

`npx skills update` would replace the Linkyo changes with the upstream files and bring `agents/openai.yaml` back; apply
the changes again after an update.
