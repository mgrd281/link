import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { BOOKING_SEGMENTS, isProjectSlug, RESERVED_PROJECT_SLUGS, RESERVED_USERNAMES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

/** supabase/migrations in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** The usernames ADR 0110 §1 reserves for bookings. */
const BOOKING_USERNAMES = ["appointments", "booking", "bookings", "termin", "termine"];

/** The quoted words of a SQL list: `array['a', 'b']` or `in ('a', 'b')`. */
const words = (list: string): string[] => [...list.matchAll(/'([^']*)'/g)].map((match) => match[1] ?? "");

/** The newest migration that defines the rename of the project addresses, and that function's body. */
function renameMigration(): { file: string; sql: string; body: string } {
  const head = /create\s+(?:or\s+replace\s+)?function\s+public\.booking_rename_project_slugs\s*\(/i;
  const found = migrations.filter(({ sql }) => head.test(sql)).at(-1);
  if (!found) throw new Error("no migration defines public.booking_rename_project_slugs");
  const open = found.sql.indexOf("$$", found.sql.search(head));
  return { ...found, body: found.sql.slice(open + 2, found.sql.indexOf("$$", open + 2)) };
}

describe("the booking addresses mirror the database (ADR 0110 §1)", () => {
  it("the rename moves exactly the projects at BOOKING_SEGMENTS, and both are reserved project addresses", () => {
    const { file, body } = renameMigration();
    const lists = [...body.matchAll(/array\[([^\]]*)\]/g)].map((match) => words(match[1] ?? ""));
    expect(lists.length, file).toBeGreaterThanOrEqual(1);
    for (const list of lists) expect(list, file).toEqual([...BOOKING_SEGMENTS]);
    for (const slug of BOOKING_SEGMENTS) {
      expect(RESERVED_PROJECT_SLUGS.has(slug), slug).toBe(true);
      expect(isProjectSlug(slug), slug).toBe(false);
      // A renamed project's address, <slug>-2, is an ordinary one.
      expect(isProjectSlug(`${slug}-2`), slug).toBe(true);
    }
  });

  it("the migration's counts ask for the same names and addresses", () => {
    const { file, sql } = renameMigration();
    const lists = [...sql.matchAll(/\bin\s+\(('[a-z-]+'(?:\s*,\s*'[a-z-]+')*)\)/g)].map((match) => words(match[1] ?? "").sort());
    expect(lists, file).toContainEqual([...BOOKING_USERNAMES].sort());
    expect(lists, file).toContainEqual([...BOOKING_SEGMENTS].sort());
  });

  it("the five words are reserved usernames, and every booking segment is one of them", () => {
    for (const name of BOOKING_USERNAMES) expect(RESERVED_USERNAMES.has(name), name).toBe(true);
    for (const slug of BOOKING_SEGMENTS) expect(BOOKING_USERNAMES, slug).toContain(slug);
  });
});
