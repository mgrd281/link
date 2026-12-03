import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { EVENT_END_HOURS, eventDayEnd } from "@linkyo/blocks/events";
import { describe, expect, it } from "vitest";

/**
 * When a show has ended is one rule in two places (ADR 0097): `eventDayEnd` in packages/blocks/src/events.ts, which
 * every rendering of a page applies, and `public.event_day_end` in SQL, which the daily refresh uses to find the pages
 * whose cached copy went stale. Both count EVENT_END_HOURS from the day's UTC midnight. This test reads the newest
 * migration that defines the SQL function (file name order, as Supabase applies them; never a fixed file name, so a
 * later migration that replaces the function is the one compared) and fails when the two drift apart.
 */

/** supabase/migrations, in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const DEFINES = /create\s+(?:or\s+replace\s+)?function\s+public\.event_day_end\s*\(/i;

const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** The newest migration that defines public.event_day_end, and that definition's body (between its `$$` quotes). */
function newestDefinition(): { file: string; body: string } {
  const defining = migrations.filter(({ sql }) => DEFINES.test(sql));
  const newest = defining.at(-1);
  if (!newest) throw new Error("no migration defines public.event_day_end");
  const at = newest.sql.search(DEFINES);
  const open = newest.sql.indexOf("$$", at);
  const close = newest.sql.indexOf("$$", open + 2);
  if (open < 0 || close < 0) throw new Error(`${newest.file}: public.event_day_end has no $$-quoted body`);
  return { file: newest.file, body: newest.sql.slice(open + 2, close) };
}

describe("a show's end in SQL mirrors EVENT_END_HOURS (ADR 0097)", () => {
  it("finds the newest definition by file name order", () => {
    const { file } = newestDefinition();
    expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    // Nothing after it defines the function again: it is the one Postgres ends up with.
    const later = migrations.filter((migration) => migration.file > file);
    for (const migration of later) expect(DEFINES.test(migration.sql), migration.file).toBe(false);
  });

  it("counts 36 hours from the day's UTC midnight, as eventDayEnd does", () => {
    expect(EVENT_END_HOURS).toBe(36);
    const { file, body } = newestDefinition();
    expect(body, file).toContain(`interval '${String(EVENT_END_HOURS)} hours'`);
    expect(body.match(/interval\s+'(\d+)\s+hours?'/gi), `${file}: one interval, the end of the day in UTC−12`).toHaveLength(1);
    expect(body, `${file}: from the day's midnight in UTC, whatever the session's time zone`).toContain("at time zone 'UTC'");
    expect(eventDayEnd("2026-12-05")).toBe(Date.UTC(2026, 11, 5) + EVENT_END_HOURS * 3_600_000);
  });

  it("answers null for what is not a real day, on both sides", () => {
    const { file, body } = newestDefinition();
    expect(body, file).toContain(String.raw`day !~ '^\d{4}-\d{2}-\d{2}$'`);
    expect(body, `${file}: 30 February raises inside make_date and answers null`).toMatch(/exception\s+when\s+others\s+then\s+return\s+null;/i);
    for (const day of ["2027-02-30", "x", "", "2027-5-1"]) expect(eventDayEnd(day), day).toBeNull();
  });
});
