import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { migrationFiles } from "../../../scripts/check-bookings-live.mjs";

/**
 * docs/SUPABASE_SETUP.md, "Scheduled jobs", against the migrations: whoever checks a project reads that table, so a job
 * of pg_cron that is missing there is a job nobody looks for.
 */

const guide = readFileSync(path.resolve(import.meta.dirname, "../../../../../docs/SUPABASE_SETUP.md"), "utf8");
const section = guide.slice(guide.indexOf("\n### Scheduled jobs ") + 1).split("\n### ")[0] ?? "";
const heading = section.split("\n")[0] ?? "";

/** A schedule in the table's words. */
function when(schedule: string): string {
  const [minute = "", hour = ""] = schedule.split(" ");
  if (minute === "*") return "every minute";
  if (minute.startsWith("*/")) return `every ${minute.slice(2)} minutes`;
  return hour === "*" ? `hourly at :${minute.padStart(2, "0")}` : `daily ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

/** The jobs of the migrations; `migration` is the file's place in the list, null for the ones a first setup brings. */
const FIRST_SETUP = 8;
const jobs = migrationFiles().flatMap(([, source], index) =>
  [...source.replace(/^\s*--.*$/gm, "").matchAll(/cron\.schedule\(\s*'([^']+)',\s*'([^']+)'/g)].map(([, name = "", schedule = ""]) => ({
    name,
    migration: index < FIRST_SETUP ? null : index + 1,
    when: when(schedule),
  })),
);

describe("the table of scheduled jobs in docs/SUPABASE_SETUP.md", () => {
  it("has a row for every job of the migrations, with its time and its migration, and none beside them", () => {
    const rows = [...section.matchAll(/^\| `([a-z-]+)`(?: \(migration (\d+)[^)]*\))? \| ([^|]+) \|/gm)].map(([, name = "", migration, time = ""]) => ({
      name,
      migration: migration === undefined ? null : Number(migration),
      when: time.trim(),
    }));
    expect(rows).toEqual(jobs);
  });

  it("counts them in its heading, migration by migration", () => {
    const later = new Map<number, number>();
    for (const { migration } of jobs) if (migration !== null) later.set(migration, (later.get(migration) ?? 0) + 1);
    expect(Number(/\((\d+),/.exec(heading)?.[1])).toBe(jobs.filter(({ migration }) => migration === null).length);
    expect([...heading.matchAll(/(\d+) more with migration (\d+)/g)].map(([, count, migration]) => [Number(migration), Number(count)])).toEqual([...later]);
  });
});
