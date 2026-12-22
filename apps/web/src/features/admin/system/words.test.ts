import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { LEVELS, PROBLEM_IDS, SETUP_IDS, STATE_IDS } from "./state";

/**
 * The System card has a word for everything it can say, in three languages, and a name for every scheduled task of the
 * migrations: a new cron job needs its label here (skill linkyo-team-console).
 */

const FILES = { de: de.admin.overview.system, en: en.admin.overview.system, ar: ar.admin.overview.system };
const LOCALES = ["de", "en", "ar"] as const;

function keys(node: unknown, prefix = ""): string[] {
  if (typeof node !== "object" || node === null) return [prefix];
  return Object.entries(node).flatMap(([key, value]) => keys(value, prefix ? `${prefix}.${key}` : key));
}

/** The `linkyo-…` jobs a database has after every migration: scheduled, and not taken off again by a later line. */
function scheduledJobs(): string[] {
  const folder = path.resolve(import.meta.dirname, "../../../../../../supabase/migrations");
  const jobs = new Set<string>();
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = readFileSync(path.join(folder, file), "utf8").replace(/--.*$/gm, "");
    for (const [, what, job = ""] of sql.matchAll(/cron\.(schedule|unschedule)\(\s*'(linkyo-[\w-]+)'/g)) {
      if (what === "schedule") jobs.add(job);
      else jobs.delete(job);
    }
  }
  return [...jobs].sort();
}

describe("the System card's words", () => {
  it("are the same keys in three languages", () => {
    for (const locale of ["en", "ar"] as const) expect(keys(FILES[locale]).sort(), locale).toEqual(keys(FILES.de).sort());
  });

  it.each(LOCALES)("%s: name every task of the migrations, and no other", (locale) => {
    const jobs = scheduledJobs();
    expect(jobs.length).toBeGreaterThanOrEqual(15);
    expect(Object.keys(FILES[locale].jobs).sort()).toEqual(jobs);
  });

  it.each(LOCALES)("%s: say every problem with its way out, every setting, state and level, and no other", (locale) => {
    const words = FILES[locale];
    expect(Object.keys(words.problems).sort()).toEqual([...PROBLEM_IDS].sort());
    for (const [id, problem] of Object.entries(words.problems)) expect(Object.keys(problem).sort(), id).toEqual(["fix", "what"]);
    expect(Object.keys(words.setup).sort()).toEqual([...SETUP_IDS].sort());
    expect(Object.keys(words.states).sort()).toEqual([...STATE_IDS].sort());
    expect(Object.keys(words.level).sort()).toEqual([...LEVELS].sort());
    for (const key of keys(words)) expect(key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], words), key).not.toBe("");
  });
});
