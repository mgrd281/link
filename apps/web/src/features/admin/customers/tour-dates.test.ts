import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { toFeedState } from "@/features/event-feeds/rows";

import { deviceEventFeeds, TEAM_FEED_COLUMNS, teamFeeds, tourDatesFrom } from "./tour-dates";

/** Tour dates on a customer's Overview (ADR 0104): what the team reads, and how each answer reads on the line. */

const row = (overrides: Record<string, unknown> = {}) => ({ provider: "ticketmaster", external_id: "K8vZ917Gku7", name: "Nachtfalter", status: "ok", ...overrides });

describe("teamFeeds", () => {
  it("keeps the name, provider and state of each row, in the order read", () => {
    expect(teamFeeds([row(), row({ external_id: "K8vZ917Gku8", name: "Mondkapelle", status: "gone" })])).toEqual([
      { provider: "ticketmaster", id: "K8vZ917Gku7", name: "Nachtfalter", status: "ok" },
      { provider: "ticketmaster", id: "K8vZ917Gku8", name: "Mondkapelle", status: "gone" },
    ]);
  });

  it("leaves out a row that does not parse: unknown provider, a bad id, no name, an unknown state", () => {
    expect(
      teamFeeds([row({ provider: "eventim" }), row({ external_id: "a b" }), row({ name: "  " }), row({ status: "paused" }), null, "x", row({ status: "error" })]),
    ).toEqual([{ provider: "ticketmaster", id: "K8vZ917Gku7", name: "Nachtfalter", status: "error" }]);
    expect(teamFeeds(null)).toEqual([]);
  });

  it("keeps and leaves out the same rows as the routes' schema (event-feeds/rows.ts), which this file does without", () => {
    const rows = [
      row(),
      row({ name: "  Nachtfalter " }),
      row({ name: "N".repeat(200) }),
      row({ name: "N".repeat(201) }),
      row({ name: 7 }),
      row({ external_id: 7 }),
      row({ external_id: "" }),
      row({ provider: null }),
      row({ status: undefined }),
      {},
      [],
      null,
    ];
    for (const entry of rows) {
      const feed = toFeedState(entry);
      expect(teamFeeds([entry]), JSON.stringify(entry)).toEqual(feed ? [{ provider: feed.provider, id: feed.id, name: feed.name, status: feed.status }] : []);
    }
  });
});

describe("tourDatesFrom", () => {
  it("is ready with the artists, or with none", () => {
    expect(tourDatesFrom({ data: [row()], error: null })).toEqual({ status: "ready", feeds: [{ provider: "ticketmaster", id: "K8vZ917Gku7", name: "Nachtfalter", status: "ok" }] });
    expect(tourDatesFrom({ data: [], error: null })).toEqual({ status: "ready", feeds: [] });
  });

  it("is off where the database has no table yet, and an error (never 'none') for anything else", () => {
    expect(tourDatesFrom({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.event_feeds'" } })).toEqual({ status: "off" });
    expect(tourDatesFrom({ data: null, error: { code: "42P01", message: 'relation "public.event_feeds" does not exist' } })).toEqual({ status: "off" });
    expect(tourDatesFrom({ data: null, error: { code: "42501", message: "permission denied" } })).toEqual({ status: "error" });
    expect(tourDatesFrom({ data: null, error: { message: "Failed to fetch" } })).toEqual({ status: "error" });
  });
});

describe("TEAM_FEED_COLUMNS", () => {
  it("reads only columns the newest migration grants (and orders by one), never the shows or the job's bookkeeping", () => {
    const dir = path.resolve(import.meta.dirname, "../../../../../../supabase/migrations");
    const grants = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .flatMap((name) => [...readFileSync(path.join(dir, name), "utf8").matchAll(/grant select \(([^)]*)\)\s+on public\.event_feeds to authenticated/g)].map((match) => match[1] ?? ""));
    expect(grants.length).toBeGreaterThan(0);
    const granted = new Set((grants.at(-1) ?? "").split(",").map((column) => column.trim()));
    const read = [...TEAM_FEED_COLUMNS.split(",").map((column) => column.trim()), "profile_id", "created_at"];
    expect(read.filter((column) => !granted.has(column))).toEqual([]);
    for (const column of ["items", "claim", "items_hash", "fail_count", "next_sync_at", "last_error"]) expect(read).not.toContain(column);
  });
});

describe("deviceEventFeeds", () => {
  const storage = (value: unknown) => JSON.stringify(value);
  const feed = (name: string, connectedAt: string) => ({ provider: "ticketmaster", id: name.toLowerCase(), name, url: null, connectedAt });

  it("reads one account's artists in the order they were connected", () => {
    const db = { version: 1, accounts: [], sites: {}, session: null, eventFeeds: { a: [feed("Mondkapelle", "2026-12-02T10:00:00.000Z"), feed("Nachtfalter", "2026-12-01T10:00:00.000Z")], b: [feed("Andere", "2026-12-01T09:00:00.000Z")] } };
    expect(deviceEventFeeds(storage(db), "a").map((entry) => entry.name)).toEqual(["Nachtfalter", "Mondkapelle"]);
    expect(deviceEventFeeds(storage(db), "c")).toEqual([]);
  });

  it("gives none for nothing stored, broken storage or entries without a name or time", () => {
    expect(deviceEventFeeds(null, "a")).toEqual([]);
    expect(deviceEventFeeds("{", "a")).toEqual([]);
    expect(deviceEventFeeds(JSON.stringify({ version: 2, eventFeeds: { a: [] } }), "a")).toEqual([]);
    const db = { version: 1, accounts: [], sites: {}, session: null, eventFeeds: { a: [null, { name: "Ohne Zeit" }, feed("Nachtfalter", "2026-12-01T10:00:00.000Z")] } };
    expect(deviceEventFeeds(storage(db), "a").map((entry) => entry.name)).toEqual(["Nachtfalter"]);
  });
});
