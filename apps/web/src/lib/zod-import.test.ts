import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Zod is taken as `import * as z from "zod"`, never as `import { z } from "zod"` (ADR 0137). The name `z` is one object
 * with everything in it, its messages in fifty languages too, so a page that needs one check gets all of it, 90 KB
 * gzip. Taken as a namespace, the build keeps only what a file calls: 51 KB less on every page that still needs Zod.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const FOLDERS = ["apps/web/src", "packages/blocks/src", "packages/tokens/src", "packages/ui/src"];

/** The last ones: four screens whose one e-mail check leaves Zod altogether (`isEmail`), and one customer's page, which is not touched. */
const KNOWN = [
  "apps/web/src/features/account/auth/login-form.tsx",
  "apps/web/src/features/admin/creator-screen.tsx",
  "apps/web/src/features/admin/creators-screen.tsx",
  "apps/web/src/features/admin/team-screen.tsx",
  "apps/web/src/features/previews/server/chili-google-reviews.ts",
];

const named = (text: string): boolean => /^import (?!type\b)[^;]*?\{[^}]*(?<!type )\bz\b[^}]*\} from "zod";/m.test(text);

describe("how Zod is imported (ADR 0137)", () => {
  it("tells the two ways apart", () => {
    expect(named('import { z } from "zod";')).toBe(true);
    expect(named('import { ZodError, z as schema } from "zod";')).toBe(true);
    expect(named('import * as z from "zod";')).toBe(false);
    expect(named('import type { z } from "zod";')).toBe(false);
    expect(named('import { type z } from "zod";')).toBe(false);
  });

  it("the whole object is taken nowhere but in the last ones known; take a file off the list once it is right", () => {
    const files = FOLDERS.flatMap((folder) =>
      readdirSync(path.join(ROOT, folder), { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
        .map((file) => `${folder}/${file.split(path.sep).join("/")}`),
    );
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((file) => named(readFileSync(path.join(ROOT, file), "utf8"))).sort()).toEqual(KNOWN);
  });
});
