import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { MAX_EVENT_DATES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { FEED_COLUMNS, parseFeeds, toFeedState } from "./rows";

/** Feed rows and RPC answers (ADR 0104): what passes, what is dropped, and the columns the routes may read. */

const SHOW = {
  id: "Z7rNf1A",
  date: "2027-03-12",
  time: "20:00",
  timezone: "Europe/Berlin",
  city: "Leipzig",
  venue: "Halle am Fluss",
  country: "DE",
  url: "https://www.ticketmaster.de/event/nachtfalter-leipzig/1",
  status: "onsale",
} as const;

const show = (id: string, extra: Record<string, unknown> = {}) => ({ ...SHOW, id, ...extra });

describe("parseFeeds", () => {
  it("reads public_event_feeds' answer", () => {
    expect(parseFeeds([{ provider: "ticketmaster", id: "K8vNf01", items: [SHOW], total: 14, syncedAt: "2026-12-03T10:00:00.123456+00:00" }])).toEqual([
      { provider: "ticketmaster", id: "K8vNf01", items: [SHOW], total: 14, syncedAt: "2026-12-03T10:00:00.123Z" },
    ]);
  });

  it("drops every show that does not pass the schema, and keeps the rest in order", () => {
    const items = [
      show("a1"),
      show("bad id"),
      show("a2", { date: "2027-02-30" }),
      show("a3", { url: "javascript:alert(1)" }),
      show("a4", { status: "maybe" }),
      show("a5", { time: "25:00" }),
      show("a6", { country: "Germany" }),
      show("a7", { timezone: "../../etc" }),
      show("a8", { city: "x".repeat(81) }),
      { id: "a9", date: "2027-03-14" },
      "a show",
      null,
      show("a10", { name: "Release night" }),
      show("a1", { city: "Leipzig again" }),
    ];
    const [feed] = parseFeeds([{ provider: "ticketmaster", id: "K8vNf01", items, total: 3, syncedAt: null }]);
    expect(feed?.items).toEqual([show("a1"), show("a10", { name: "Release night" })]);
  });

  it("drops a feed with an unknown provider or an id that is not one, and anything that is not a feed", () => {
    const good = { provider: "ticketmaster", id: "K8vNf01", items: [], total: null, syncedAt: null };
    expect(
      parseFeeds([
        { ...good, provider: "eventim" },
        { ...good, id: "has space" },
        { ...good, id: "x".repeat(65) },
        { ...good, id: 7 },
        "ticketmaster:K8vNf01",
        null,
        good,
        { ...good, items: [SHOW] },
      ]),
    ).toEqual([good]);
    for (const raw of [null, undefined, {}, "[]", 3]) expect(parseFeeds(raw)).toEqual([]);
  });

  it("reads a count or time it cannot use as null, and items that are not a list as none", () => {
    expect(parseFeeds([{ provider: "ticketmaster", id: "K8vNf01", items: "many", total: -1, syncedAt: "yesterday" }])).toEqual([
      { provider: "ticketmaster", id: "K8vNf01", items: [], total: null, syncedAt: null },
    ]);
    expect(parseFeeds([{ provider: "ticketmaster", id: "K8vNf01", items: [] }])).toEqual([{ provider: "ticketmaster", id: "K8vNf01", items: [], total: null, syncedAt: null }]);
  });

  it("keeps at most MAX_EVENT_DATES shows", () => {
    const items = Array.from({ length: MAX_EVENT_DATES + 5 }, (_, index) => show(`s${String(index)}`));
    expect(parseFeeds([{ provider: "ticketmaster", id: "K8vNf01", items, total: 105, syncedAt: null }])[0]?.items).toHaveLength(MAX_EVENT_DATES);
  });
});

describe("toFeedState", () => {
  const STATE = {
    provider: "ticketmaster",
    id: "K8vNf01",
    name: "Nachtfalter",
    url: "https://www.ticketmaster.com/nachtfalter-tickets/artist/100001",
    items: [SHOW],
    total: 1,
    status: "ok",
    lastError: null,
    syncedAt: "2026-12-03T10:00:00.000Z",
  } as const;

  it("reads event_feed_connect's answer", () => {
    expect(toFeedState({ ...STATE, syncedAt: "2026-12-03T10:00:00+00:00" })).toEqual(STATE);
  });

  it("reads a table row of FEED_COLUMNS", () => {
    expect(
      toFeedState({
        provider: "ticketmaster",
        external_id: "K8vNf01",
        name: " Nachtfalter ",
        url: STATE.url,
        items: [SHOW, show("bad id")],
        upstream_total: 1,
        status: "error",
        last_error: "timeout",
        synced_at: "2026-12-03T10:00:00.000000+00:00",
      }),
    ).toEqual({ ...STATE, status: "error", lastError: "timeout" });
  });

  it("reads an address that is not https, an unknown error code and a missing time as null", () => {
    expect(toFeedState({ ...STATE, url: "http://www.ticketmaster.com/x", lastError: "teapot", syncedAt: undefined, total: 1.5 })).toEqual({
      ...STATE,
      url: null,
      lastError: null,
      syncedAt: null,
      total: null,
    });
    expect(toFeedState({ ...STATE, status: "gone", lastError: "notFound", items: null })).toEqual({ ...STATE, status: "gone", lastError: "notFound", items: [] });
  });

  it("answers null for a feed it cannot name", () => {
    expect(toFeedState({ ...STATE, provider: "eventim" })).toBeNull();
    expect(toFeedState({ ...STATE, id: "no spaces please" })).toBeNull();
    expect(toFeedState({ ...STATE, name: "   " })).toBeNull();
    expect(toFeedState({ ...STATE, name: "x".repeat(121) })).toBeNull();
    expect(toFeedState({ ...STATE, status: "paused" })).toBeNull();
    for (const raw of [null, [], "feed", 1]) expect(toFeedState(raw)).toBeNull();
  });
});

describe("FEED_COLUMNS", () => {
  it("reads only columns the newest migration grants to signed-in accounts (never the job's bookkeeping)", () => {
    const dir = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
    const grants = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .flatMap((name) => [...readFileSync(path.join(dir, name), "utf8").matchAll(/grant select \(([^)]*)\)\s+on public\.event_feeds to authenticated/g)].map((match) => match[1] ?? ""));
    expect(grants.length).toBeGreaterThan(0);
    const granted = new Set((grants.at(-1) ?? "").split(",").map((column) => column.trim()));
    const read = FEED_COLUMNS.split(",").map((column) => column.trim());
    expect(read.filter((column) => !granted.has(column))).toEqual([]);
    for (const column of ["claim", "claimed_until", "items_hash", "fail_count", "next_sync_at", "attempted_at"]) expect(read).not.toContain(column);
  });
});
