import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The unit tests read files outside apps/web: the migrations (the SQL mirrors and the version guard), .env.example,
 * turbo.json, the CI workflows, the decision records and the programme, the project skills (the ADR tests look there
 * for links to drafts) and the root .gitignore (build-folders.test.ts asks `git check-ignore` whether git leaves every
 * build folder out). Turborepo hashes only the package's own files unless the test task names the others, so a change
 * only under supabase/migrations replayed a cached pass and `pnpm test` stayed green without running the guard (B5
 * review F2). The test task names them.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");

describe("turbo's test task", () => {
  it("hashes the files outside apps/web that the units read", () => {
    const turbo = JSON.parse(readFileSync(path.join(ROOT, "turbo.json"), "utf8")) as { tasks: { test: { inputs?: string[] } } };
    expect(turbo.tasks.test.inputs).toEqual(
      expect.arrayContaining([
        "$TURBO_DEFAULT$",
        "$TURBO_ROOT$/supabase/migrations/**",
        "$TURBO_ROOT$/supabase/config.toml",
        "$TURBO_ROOT$/.env.example",
        "$TURBO_ROOT$/turbo.json",
        "$TURBO_ROOT$/.github/workflows/**",
        "$TURBO_ROOT$/docs/**",
        "$TURBO_ROOT$/.claude/skills/**",
        "$TURBO_ROOT$/.gitignore",
      ]),
    );
  });
});
