import { execFileSync } from "node:child_process";
import path from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// next.config.ts builds into any folder NEXT_DIST_DIR names: `.next` for the e2e build, `.next-production` for the
// production shape (SA-7), and the release flow's own, such as `.next-bookings` (the build with bookings on) or a
// build under another day's clock for the Laufbahn pictures. A build folder is thousands of generated files: lint must
// never read one (a leftover `.next-bookings` failed `pnpm lint` with 51,301 errors), and git must never offer one.

const APP = path.resolve(import.meta.dirname, "../..");
const FOLDERS = [".next", ".next-production", ".next-bookings", ".next-lb", ".next-any-other"];
const BUILT = (folder: string) => `${folder}/static/chunks/app/page-0123abcd.js`;

const ignoredByGit = (file: string): boolean => {
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--no-index", file], { cwd: APP, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

describe("Next's build folders", () => {
  it("are left out of lint, whatever NEXT_DIST_DIR names them, and the source is not", async () => {
    const eslint = new ESLint({ cwd: APP });
    for (const folder of FOLDERS) expect(await eslint.isPathIgnored(path.join(APP, BUILT(folder))), folder).toBe(true);
    expect(await eslint.isPathIgnored(path.join(APP, "src/lib/site-url.ts"))).toBe(false);
    expect(await eslint.isPathIgnored(path.join(APP, "next.config.ts"))).toBe(false);
  }, 60_000);

  it("are left out of git, and the source is not", () => {
    for (const folder of FOLDERS) expect(ignoredByGit(BUILT(folder)), folder).toBe(true);
    expect(ignoredByGit("src/lib/site-url.ts")).toBe(false);
    expect(ignoredByGit("next.config.ts")).toBe(false);
  });
});
