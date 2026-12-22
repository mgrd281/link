import { readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/** supabase/migrations: Supabase reads `<version>_<name>.sql` and keys `schema_migrations` by the version alone. */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const files = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort();

describe("supabase/migrations", () => {
  it("names every file <14-digit version>_<snake_case name>.sql", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(file))).toEqual([]);
  });

  it("gives every file its own version, so db reset and a hosted apply never stop at a duplicate key", () => {
    // Two lanes once both wrote 20261221100000 (booking_home and booking_scheduler); the later one moved.
    const byVersion = new Map<string, string[]>();
    for (const file of files) {
      const version = file.slice(0, 14);
      byVersion.set(version, [...(byVersion.get(version) ?? []), file]);
    }
    expect([...byVersion.values()].filter((named) => named.length > 1)).toEqual([]);
  });
});
