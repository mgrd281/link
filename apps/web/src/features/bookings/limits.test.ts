import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { CURRENCIES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { BOOKING_LIMITS } from "./limits";

/** supabase/migrations in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** The body of the newest definition of a function: the text between the `$$` after its `create function`. */
function newestBody(name: string): { file: string; body: string } {
  const head = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+public\.${name}\s*\(`, "i");
  const found = migrations.filter(({ sql }) => head.test(sql)).at(-1);
  if (!found) throw new Error(`no migration defines public.${name}`);
  const start = found.sql.search(head);
  const open = found.sql.indexOf("$$", start);
  const close = found.sql.indexOf("$$", open + 2);
  return { file: found.file, body: found.sql.slice(open + 2, close) };
}

const camel = (name: string): string => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

describe("the booking limits mirror the database (ADR 0110 §10)", () => {
  it("booking_limit(name) holds exactly the numbers of BOOKING_LIMITS, under the same names", () => {
    const { file, body } = newestBody("booking_limit");
    const sql = Object.fromEntries([...body.matchAll(/when\s+'([a-z0-9_]+)'\s+then\s+(\d+)/g)].map((match) => [camel(match[1] ?? ""), Number(match[2])]));
    expect(Object.keys(sql).length, file).toBeGreaterThanOrEqual(30);
    expect(sql).toEqual({ ...BOOKING_LIMITS });
  });

  it("every limit is a positive whole number", () => {
    for (const [name, value] of Object.entries(BOOKING_LIMITS)) expect(Number.isInteger(value) && value > 0, name).toBe(true);
  });

  it("a hold's code goes out at most three times after the first, and five wrong tries end it (EG8)", () => {
    expect(BOOKING_LIMITS.holdCodeSends - 1).toBe(3);
    expect(BOOKING_LIMITS.holdCodeTries).toBe(5);
    expect(BOOKING_LIMITS.holdExtensions).toBe(1);
  });

  it("the offer's and the bookings' currencies are the app's (rules.ts CURRENCIES)", () => {
    const checks = migrations
      .filter(({ file }) => file.endsWith("_bookings.sql"))
      .flatMap(({ sql }) => [...sql.matchAll(/currency\s+in\s+\(([^)]*)\)/gi)].map((match) => [...(match[1] ?? "").matchAll(/'([A-Z]{3})'/g)].map((code) => code[1])));
    expect(checks.length).toBeGreaterThanOrEqual(2);
    for (const codes of checks) expect(codes).toEqual([...CURRENCIES]);
  });
});
