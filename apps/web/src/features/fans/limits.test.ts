import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { FAN_CONFIRM_DAYS, FAN_LIST_CAP, FAN_PAGE_HOURLY, FAN_RESEND_MINUTES, FAN_ROUTE_LIMITS, FAN_UNSUBSCRIBED_DAYS } from "./limits";

/**
 * One number of the fan list (ADR 0122) lives in SQL as well (skill linkyo-supabase, "mirrored numbers"): how long an
 * unsubscribed row is kept (fans_sweep) and counted (my_fan_counts). The others go into fan_subscribe as arguments, so
 * SQL holds no copy. This test reads the newest migration that defines each function (file name order, as Supabase
 * applies them) and fails when the sides drift apart.
 */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

const defines = (name: string) => new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?function\s+public\.${name}\s*\(`, "gim");

function newestBody(name: string): string {
  const newest = migrations.filter(({ sql }) => defines(name).test(sql)).at(-1);
  if (!newest) throw new Error(`no migration defines public.${name}`);
  const at = [...newest.sql.matchAll(defines(name))].at(-1)?.index ?? -1;
  const open = newest.sql.indexOf("$$", at);
  const close = newest.sql.indexOf("$$", open + 2);
  return newest.sql.slice(open + 2, close);
}

describe("fan list numbers (ADR 0122)", () => {
  it("keeps an unsubscribed row FAN_UNSUBSCRIBED_DAYS in the sweep and the owner's numbers", () => {
    for (const name of ["fans_sweep", "my_fan_counts"]) {
      const days = [...newestBody(name).matchAll(/interval '(\d+) days'/g)].map((match) => Number(match[1]));
      expect(days, name).toEqual([FAN_UNSUBSCRIBED_DAYS]);
    }
  });

  it("passes every other number into fan_subscribe, which holds none of its own", () => {
    const body = newestBody("fan_subscribe");
    for (const argument of ["list_cap", "page_hourly", "confirm_days", "resend_minutes"]) expect(body, argument).toContain(argument);
    expect(body).not.toMatch(/\b(?:10000|10_000)\b/);
  });

  it("are the numbers the ADR and the texts name", () => {
    // The Datenschutz, the AGB's annex, the e-mail and the creator page's notice say 7 days and 30 days.
    expect(FAN_CONFIRM_DAYS).toBe(7);
    expect(FAN_UNSUBSCRIBED_DAYS).toBe(30);
    expect(FAN_LIST_CAP).toBe(10_000);
    expect(FAN_RESEND_MINUTES).toBeGreaterThan(0);
    // The route's per-page limit stays under the database's, which counts every instance together.
    expect(FAN_ROUTE_LIMITS.page).toBeLessThanOrEqual(FAN_PAGE_HOURLY);
    expect(FAN_ROUTE_LIMITS.email).toBeLessThan(FAN_ROUTE_LIMITS.address);
  });
});
