import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { MAX_EVENT_DATES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import {
  ACCOUNT_DAILY_CALLS,
  FEED_INTERVAL_HOURS,
  FEED_RECENT_MINUTES,
  FEED_STALE_DAYS,
  FEED_SWEEP_DAYS,
  FEEDS_PER_ACCOUNT,
  FRESH_DAYS,
  INTERACTIVE_DAILY_CALLS,
  LEASE_SECONDS,
  STALE_REFRESH_HOURS,
  SYNC_BATCH,
  SYNC_BUDGET_MS,
  SYNC_CHUNK,
  SYNC_CONCURRENCY,
  SYNC_DAILY_CALLS,
  SYNC_NOW_GAP_SECONDS,
  SYNC_RATE_PER_SECOND,
  UPSTREAM_TIMEOUT_MS,
} from "./limits";

/**
 * Three numbers of tour dates (ADR 0104) live in SQL as well (skill linkyo-supabase, "mirrored numbers"): how long a feed
 * no page names is kept (event_feeds_sweep), the most days public_event_feeds hands out a last read (its clamp), and the
 * provider's page of MAX_EVENT_DATES shows, past which event_feed_store takes a read as cut (new shows). This test reads
 * the newest migration that defines each function (file name order, as Supabase applies them; never a fixed file name,
 * so a later migration that replaces one is the one compared) and fails when the sides drift apart.
 */

/** supabase/migrations, in the order Supabase applies them (file name order). */
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");

const migrations = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({ file, sql: readFileSync(path.join(MIGRATIONS, file), "utf8") }));

/** A statement that defines public.<name> (at the start of a line, so a comment that mentions one does not count). */
const defines = (name: string) => new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?function\s+public\.${name}\s*\(`, "gim");

/** The newest definition of public.<name>: its file, its head (signature up to the body) and its body (between `$$`). */
function newestDefinition(name: string): { file: string; head: string; body: string } {
  const newest = migrations.filter(({ sql }) => defines(name).test(sql)).at(-1);
  if (!newest) throw new Error(`no migration defines public.${name}`);
  const at = [...newest.sql.matchAll(defines(name))].at(-1)?.index ?? -1;
  const open = newest.sql.indexOf("$$", at);
  const close = newest.sql.indexOf("$$", open + 2);
  if (at < 0 || open < 0 || close < 0) throw new Error(`${newest.file}: public.${name} has no $$-quoted body`);
  return { file: newest.file, head: newest.sql.slice(at, open), body: newest.sql.slice(open + 2, close) };
}

/** The one number a pattern captures, or NaN when it matches nothing (or more than once). */
function onlyNumber(text: string, pattern: RegExp): number {
  const matches = [...text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`))];
  return matches.length === 1 ? Number(matches[0]?.[1]) : Number.NaN;
}

describe("tour date numbers in SQL mirror limits.ts (ADR 0104)", () => {
  it("finds the newest definitions by file name order", () => {
    for (const name of ["event_feeds_sweep", "public_event_feeds", "event_feed_store"]) {
      expect(newestDefinition(name).file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    }
  });

  it("the sweep deletes a feed no page names after FEED_SWEEP_DAYS (interval '7 days')", () => {
    const { body } = newestDefinition("event_feeds_sweep");
    expect(body).toContain("interval '7 days'");
    expect(onlyNumber(body, /unreferenced_since\s*<\s*now\(\)\s*-\s*interval\s+'(\d+) days'/)).toBe(FEED_SWEEP_DAYS);
  });

  it("event_feed_store takes a read as cut when the provider counts more than its page of MAX_EVENT_DATES", () => {
    // ticketmaster.ts asks for one page of MAX_EVENT_DATES (ticketmaster.test.ts pins `size`); a previous read whose
    // upstream_total is larger, or an empty one followed by such a total, makes a show at the list's end never new.
    const { body } = newestDefinition("event_feed_store");
    const bounds = [...body.matchAll(/coalesce\(\s*(?:f\.)?(upstream_total|feed_total)\s*,\s*0\s*\)\s*>\s*(\d+)/g)].map((match) => [match[1], Number(match[2])]);
    expect(bounds).toEqual([
      ["upstream_total", MAX_EVENT_DATES],
      ["feed_total", MAX_EVENT_DATES],
    ]);
  });

  it("public_event_feeds clamps stale_days to 1..14, and FEED_STALE_DAYS stays within it", () => {
    const { head, body } = newestDefinition("public_event_feeds");
    const clamp = /least\(\s*greatest\(\s*coalesce\(\s*stale_days\s*,\s*(\d+)\s*\)\s*,\s*1\s*\)\s*,\s*(\d+)\s*\)/.exec(body);
    expect(clamp, "the clamp least(greatest(coalesce(stale_days, n), 1), 14)").not.toBeNull();
    const [, nullAs, upper] = clamp ?? [];
    // The 14 days decided in ADR 0104: a caller may shorten the window, never show older reads.
    expect(Number(upper)).toBe(14);
    expect(Number(nullAs)).toBe(14);
    expect(onlyNumber(head, /stale_days\s+integer\s+default\s+(\d+)/)).toBe(14);
    expect(FEED_STALE_DAYS).toBeGreaterThanOrEqual(1);
    expect(FEED_STALE_DAYS).toBeLessThanOrEqual(Number(upper));
  });
});

describe("tour date limits fit together", () => {
  it("the two quota shares stay under the provider's believed 5,000 calls a day", () => {
    expect(SYNC_DAILY_CALLS + INTERACTIVE_DAILY_CALLS).toBeLessThanOrEqual(4_500);
    expect(ACCOUNT_DAILY_CALLS).toBeLessThan(INTERACTIVE_DAILY_CALLS);
  });

  it("a run claims in chunks within its batch and finishes inside the route's 60 seconds", () => {
    expect(SYNC_CHUNK).toBeLessThanOrEqual(SYNC_BATCH);
    expect(SYNC_CONCURRENCY).toBeLessThanOrEqual(SYNC_CHUNK);
    expect(SYNC_CONCURRENCY).toBeLessThanOrEqual(SYNC_RATE_PER_SECOND);
    expect(SYNC_BUDGET_MS + UPSTREAM_TIMEOUT_MS).toBeLessThan(60_000);
    // A lease outlives the slowest call, so a feed is never taken twice while its answer is on the way.
    expect(LEASE_SECONDS * 1_000).toBeGreaterThan(SYNC_BUDGET_MS + UPSTREAM_TIMEOUT_MS);
  });

  it("the dashboard refreshes on open only once a feed is past its next scheduled read", () => {
    // FEED_INTERVAL_HOURS plus event_feed_store's up to 30 minutes of spread.
    expect(STALE_REFRESH_HOURS).toBeGreaterThan(FEED_INTERVAL_HOURS + 0.5);
    expect(STALE_REFRESH_HOURS).toBeLessThan(FEED_STALE_DAYS * 24);
  });

  it("\"update now\" waits at least a minute between tries", () => {
    expect(SYNC_NOW_GAP_SECONDS).toBeGreaterThanOrEqual(60);
  });

  it("the cap and the recent window are positive whole numbers", () => {
    for (const value of [FEEDS_PER_ACCOUNT, FEED_RECENT_MINUTES, FEED_SWEEP_DAYS, FEED_STALE_DAYS, FRESH_DAYS]) {
      expect(Number.isInteger(value) && value > 0).toBe(true);
    }
  });

  it("a show stays new no longer than the dashboard shows a last read", () => {
    // The mark says "in the last {days} days" (FRESH_DAYS is passed to the read, SQL holds no copy).
    expect(FRESH_DAYS).toBeLessThanOrEqual(FEED_STALE_DAYS);
  });
});
