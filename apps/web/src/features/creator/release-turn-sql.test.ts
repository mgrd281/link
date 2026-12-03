import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { RELEASE_COUNT_MAX_DAYS, releaseDaysLeft, releasePhase } from "@linkyo/blocks/release";
import { describe, expect, it } from "vitest";

/**
 * When a release's words change is one rule in two places (ADR 0099): `releaseDaysLeft`/`releasePhase` in
 * packages/blocks/src/release.ts, which every rendering of a page applies, and `public.release_turns_between` in SQL,
 * which the daily refresh uses (through `public.block_turns_between`) to find the pages whose cached copy went stale at a
 * midnight in Berlin. Both count whole Berlin calendar days and stop counting at RELEASE_COUNT_MAX_DAYS. This test reads
 * the newest migration that defines each function (file name order, as Supabase applies them; never a fixed file name,
 * so a later migration that replaces one is the one compared) and fails when the two sides drift apart, or when a later
 * replacement of block_turns_between (another feature's day turns) drops the release clause.
 */

/** supabase/migrations, in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");

const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** A statement that defines public.<name> (at the start of a line, so a comment that mentions one does not count). */
const defines = (name: string) => new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?function\s+public\.${name}\s*\(`, "gim");

/** The newest migration that defines public.<name>, and that definition's body (between its `$$` quotes). */
function newestDefinition(name: string): { file: string; body: string } {
  const defining = migrations.filter(({ sql }) => defines(name).test(sql));
  const newest = defining.at(-1);
  if (!newest) throw new Error(`no migration defines public.${name}`);
  // The last definition in that file, should one file define it twice.
  const at = [...newest.sql.matchAll(defines(name))].at(-1)?.index ?? -1;
  const open = newest.sql.indexOf("$$", at);
  const close = newest.sql.indexOf("$$", open + 2);
  if (at < 0 || open < 0 || close < 0) throw new Error(`${newest.file}: public.${name} has no $$-quoted body`);
  return { file: newest.file, body: newest.sql.slice(open + 2, close) };
}

/** The day after (or before) a YYYY-MM-DD day. */
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * What a release's line says on a Berlin day, as far as it changes: the count while it counts, otherwise the phase
 * (the date of "later" and the words of "tomorrow", "today" and "out" do not change from one day to the next).
 * 12:00 UTC lies inside the Berlin day of the same date in every season.
 */
function words(releaseDate: string, berlinDay: string): string {
  const days = releaseDaysLeft(releaseDate, new Date(`${berlinDay}T12:00:00Z`));
  const phase = releasePhase(days);
  return phase === "soon" ? `soon ${String(days)}` : String(phase);
}

describe("a release's day turns in SQL mirror RELEASE_COUNT_MAX_DAYS (ADR 0099)", () => {
  it("finds the newest definitions by file name order", () => {
    for (const name of ["release_turns_between", "block_turns_between"]) {
      const { file } = newestDefinition(name);
      expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
      // Nothing after it defines the function again: it is the one Postgres ends up with.
      for (const migration of migrations.filter((later) => later.file > file)) {
        expect(defines(name).test(migration.sql), `${migration.file} defines public.${name} again`).toBe(false);
      }
    }
  });

  it("turns from RELEASE_COUNT_MAX_DAYS days before the release to the day after it, as the page's words do", () => {
    expect(RELEASE_COUNT_MAX_DAYS).toBe(99);
    const { file, body } = newestDefinition("release_turns_between");
    expect(body, file).toContain(`between -1 and ${String(RELEASE_COUNT_MAX_DAYS)}`);
    expect(body.match(/\bbetween\b/gi), `${file}: one window of days`).toHaveLength(1);

    // The page's words change at the Berlin midnight that starts `day` exactly when the release is -1 to 99 days away.
    const release = "2027-05-12";
    for (let away = -5; away <= RELEASE_COUNT_MAX_DAYS + 5; away += 1) {
      const day = shift(release, -away);
      const changed = words(release, day) !== words(release, shift(day, -1));
      expect(changed, `${String(away)} days before the release`).toBe(away >= -1 && away <= RELEASE_COUNT_MAX_DAYS);
    }
  });

  it("counts Berlin wall-clock days, whatever the session's time zone", () => {
    const { file, body } = newestDefinition("release_turns_between");
    expect(body, file).toContain("'Europe/Berlin'");
    // With plain `date` bounds generate_series takes its timestamptz overload and counts the session's midnights.
    expect(body, `${file}: the series bounds are Berlin dates cast to timestamp`).toContain("::date::timestamp");
    expect(body.match(/::date::timestamp/g), `${file}: both bounds`).toHaveLength(2);
  });

  it("answers no change for what is not a real day, as releaseDaysLeft answers null", () => {
    const { file, body } = newestDefinition("release_turns_between");
    expect(body, file).toContain(String.raw`!~ '^\d{4}-\d{2}-\d{2}$'`);
    expect(body, `${file}: 30 February passes the pattern and is refused before the cast`).toContain("pg_input_is_valid(block ->> 'releaseDate', 'date')");
    expect(body, `${file}: no subtransaction per block`).not.toMatch(/\bexception\b/i);
    for (const day of ["2027-02-30", "Feb 5 2027", "2027-2-5", "", undefined]) expect(releaseDaysLeft(day), String(day)).toBeNull();
  });

  it("refuses to install the guard on a Postgres without pg_input_is_valid (before 16), instead of failing every refresh later", () => {
    // A plpgsql body is resolved only when it first runs: without this check an older server would take the migration,
    // and then every block_turns_between call (the whole daily scan) would raise.
    const { file } = newestDefinition("release_turns_between");
    const sql = migrations.find((migration) => migration.file === file)?.sql ?? "";
    const check = sql.search(/to_regprocedure\('pg_catalog\.pg_input_is_valid\(text, text\)'\) is null then\s+raise exception '[^']*Postgres 16/);
    expect(check, `${file}: a precondition names pg_input_is_valid(text, text) and Postgres 16`).toBeGreaterThan(-1);
    // In the precondition block, before anything is created.
    expect(check, file).toBeGreaterThan(sql.search(/^do \$\$$/m));
    expect(check, file).toBeLessThan(sql.search(defines("release_turns_between")));
  });

  it("is asked by every block_turns_between, so a later replacement cannot drop releases", () => {
    const { file, body } = newestDefinition("block_turns_between");
    expect(body, file).toContain("public.release_turns_between(block, since, until)");
  });
});
