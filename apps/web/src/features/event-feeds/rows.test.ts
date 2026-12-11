import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { EVENT_FEED_ID, MAX_EVENT_DATES } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { FEED_COLUMNS, freshByFeed, parseFeeds, SEEN_COLUMNS, toFeedState } from "./rows";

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

  it("keeps the provider's offsale and rescheduled on a show, and drops any other word but not the show (ADR 0104, follow-up)", () => {
    const items = [
      show("w1", { providerStatus: "offsale" }),
      show("w2", { providerStatus: "rescheduled" }),
      show("w3", { providerStatus: "cancelled" }),
      show("w4", { providerStatus: 1 }),
    ];
    const [feed] = parseFeeds([{ provider: "ticketmaster", id: "K8vNf01", items, total: 4, syncedAt: null }]);
    expect(feed?.items).toEqual([show("w1", { providerStatus: "offsale" }), show("w2", { providerStatus: "rescheduled" }), show("w3"), show("w4")]);
    for (const item of feed?.items ?? []) expect(item.status).toBe("onsale");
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
    fresh: [],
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

  it("keeps the feed's own new shows that it still lists, in the order of its shows, each once", () => {
    const fresh = new Map([
      ["ticketmaster:K8vNf01", ["a3", "gone", "a1", "a3"]],
      ["ticketmaster:K8vNf02", ["a2"]],
    ]);
    const state = toFeedState({ ...STATE, items: [show("a1"), show("a2"), show("a3")], total: 3 }, fresh);
    expect(state?.fresh).toEqual(["a1", "a3"]);
    expect(toFeedState({ ...STATE, id: "K8vNf02", items: [show("a1")] }, fresh)?.fresh).toEqual([]);
    expect(toFeedState({ ...STATE, items: [show("a1")] })?.fresh).toEqual([]);
  });

  it("never takes new shows from the answer itself", () => {
    expect(toFeedState({ ...STATE, fresh: [SHOW.id] })?.fresh).toEqual([]);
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

describe("freshByFeed", () => {
  const seen = (show_id: unknown, provider: unknown = "ticketmaster", external_id: unknown = "K8vNf01") => ({ show_id, event_feeds: { provider, external_id } });

  it("groups the new shows by feed, each id once", () => {
    expect(freshByFeed([seen("a1"), seen("a2"), seen("a1"), seen("b1", "ticketmaster", "K8vNf02")])).toEqual(
      new Map([
        ["ticketmaster:K8vNf01", ["a1", "a2"]],
        ["ticketmaster:K8vNf02", ["b1"]],
      ]),
    );
  });

  it("drops a row it cannot read, and reads anything that is not a list as none", () => {
    expect(freshByFeed([seen("bad id"), seen("a1", "eventim"), seen("a1", "ticketmaster", "no spaces"), { show_id: "a1" }, { show_id: "a1", event_feeds: [] }, null, "a1", seen("a2")])).toEqual(
      new Map([["ticketmaster:K8vNf01", ["a2"]]]),
    );
    for (const raw of [null, undefined, {}, "[]", 3]) expect(freshByFeed(raw)).toEqual(new Map());
  });
});

/** The column list of the newest `grant select (…) on public.<table> to authenticated` in supabase/migrations. */
function grantedColumns(table: string): Set<string> {
  const dir = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
  const grants = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .flatMap((name) =>
      [...readFileSync(path.join(dir, name), "utf8").matchAll(new RegExp(String.raw`grant select \(([^)]*)\)\s+on public\.${table} to authenticated`, "g"))].map((match) => match[1] ?? ""),
    );
  expect(grants.length).toBeGreaterThan(0);
  return new Set((grants.at(-1) ?? "").split(",").map((column) => column.trim()));
}

describe("event_feed_seen's show id in SQL", () => {
  it("is checked, and filtered before every insert, by EVENT_FEED_ID's pattern", () => {
    const dir = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
    const files = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(path.join(dir, name), "utf8"))
      .filter((sql) => /insert into public\.event_feed_seen\b|create table public\.event_feed_seen\b/.test(sql));
    expect(files.length).toBeGreaterThan(0);
    const patterns = files.flatMap((sql) => [...sql.matchAll(/show_id_format check \(show_id ~ '([^']+)'\)|item ->> 'id' ~ '([^']+)'/g)].map((match) => match[1] ?? match[2]));
    // The check, the backfill and the inserts of event_feed_connect and event_feed_store.
    expect(patterns.length).toBeGreaterThanOrEqual(4);
    for (const pattern of patterns) expect(pattern).toBe(EVENT_FEED_ID.source);
  });
});

describe("SEEN_COLUMNS", () => {
  it("reads and filters only columns the migrations grant to signed-in accounts", () => {
    const seen = grantedColumns("event_feed_seen");
    // server/fresh.ts filters on at_connect and first_seen_at, joins on feed_id, and on the feed's profile_id.
    for (const column of ["feed_id", "show_id", "at_connect", "first_seen_at"]) expect(seen).toContain(column);
    const feeds = grantedColumns("event_feeds");
    for (const column of ["id", "provider", "external_id", "profile_id"]) expect(feeds).toContain(column);
    expect(SEEN_COLUMNS).toBe("show_id, event_feeds!inner(provider, external_id)");
  });
});

describe("FEED_COLUMNS", () => {
  it("reads only columns the newest migration grants to signed-in accounts (never the job's bookkeeping)", () => {
    const granted = grantedColumns("event_feeds");
    const read = FEED_COLUMNS.split(",").map((column) => column.trim());
    expect(read.filter((column) => !granted.has(column))).toEqual([]);
    for (const column of ["claim", "claimed_until", "items_hash", "fail_count", "next_sync_at", "attempted_at"]) expect(read).not.toContain(column);
  });
});
