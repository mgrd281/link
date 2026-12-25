import { describe, expect, it } from "vitest";

import {
  EVENT_FEED_HIDDEN_MAX,
  EVENT_FEED_ID,
  EVENT_FEED_NAME_MAX,
  EVENT_FEED_PROVIDERS,
  FEED_PROVIDER_NAMES,
  feedKey,
  hasFeedBlock,
  isEventFeedProvider,
  MAX_EVENT_DATES,
} from "../src/rules";
import { blockSchema, eventItemSchema, feedShowSchema, pageSchema, type BlockOf, type EventFeedRef } from "../src/schema";

/** ADR 0104: an events block may name a ticket provider's artist; its shows are merged in at render, never stored. */

const base = { id: "tour", type: "events", visible: true, highlight: false } as const;
const feed: EventFeedRef = { provider: "ticketmaster", id: "K8vZ917Gku7", name: "Nachtfalter" };
const show = (index: number) => ({
  date: new Date(Date.UTC(2027, 0, 3 + index)).toISOString().slice(0, 10),
  city: "Leipzig",
  venue: "Werk 2",
  url: `https://tickets.example.com/show/${String(index + 1)}`,
  status: "onsale" as const,
});
const ids = (count: number) => Array.from({ length: count }, (_, index) => `G5v${String(index).padStart(4, "0")}`);

const issues = (block: unknown) => {
  const parsed = blockSchema.safeParse(block);
  return parsed.success ? [] : parsed.error.issues.map((issue) => ({ code: issue.code, path: issue.path.join(".") }));
};

describe("the feed rules", () => {
  it("know Ticketmaster and only Ticketmaster for now", () => {
    expect(EVENT_FEED_PROVIDERS).toEqual(["ticketmaster"]);
    expect(isEventFeedProvider("ticketmaster")).toBe(true);
    expect(isEventFeedProvider("eventim")).toBe(false);
    expect(isEventFeedProvider("")).toBe(false);
    expect(FEED_PROVIDER_NAMES.ticketmaster).toBe("Ticketmaster");
    expect([EVENT_FEED_NAME_MAX, EVENT_FEED_HIDDEN_MAX, MAX_EVENT_DATES]).toEqual([120, 100, 100]);
  });

  it("take ids of 1–64 Latin letters, digits, '-' and '_'", () => {
    for (const id of ["K8vZ917Gku7", "vvG1fZ9pQkG-7_x", "1", "a".repeat(64)]) expect(EVENT_FEED_ID.test(id)).toBe(true);
    for (const id of ["", "a".repeat(65), "with space", "ümlaut", "a/b", "a.b"]) expect(EVENT_FEED_ID.test(id)).toBe(false);
  });

  it("key a feed by provider and id", () => {
    expect(feedKey(feed)).toBe("ticketmaster:K8vZ917Gku7");
    expect(feedKey({ provider: "ticketmaster", id: "1" })).not.toBe(feedKey({ provider: "ticketmaster", id: "2" }));
  });

  it("tell whether a page has a block that names a feed", () => {
    expect(hasFeedBlock([])).toBe(false);
    expect(hasFeedBlock([{ type: "events" }, { type: "link" }])).toBe(false);
    expect(hasFeedBlock([{ type: "link", feed }])).toBe(false);
    expect(hasFeedBlock([{ type: "link" }, { type: "events", feed }])).toBe(true);
  });
});

describe("an events block's feed", () => {
  it("lets a block with a feed have no own show", () => {
    expect(issues({ ...base, feed, items: [] })).toEqual([]);
    expect(issues({ ...base, feed, items: [show(0)] })).toEqual([]);
  });

  it("still asks a block without a feed for one show, at `items`", () => {
    expect(issues({ ...base, items: [] })).toEqual([{ code: "custom", path: "items" }]);
    expect(issues({ ...base, items: [show(0)] })).toEqual([]);
  });

  it("refuses an unknown provider, an id with a space, an empty name and a name over 120 characters", () => {
    expect(issues({ ...base, feed: { ...feed, provider: "eventim" }, items: [] })).toEqual([{ code: "invalid_value", path: "feed.provider" }]);
    expect(issues({ ...base, feed: { ...feed, id: "K8v Z917" }, items: [] })).toEqual([{ code: "invalid_format", path: "feed.id" }]);
    expect(issues({ ...base, feed: { ...feed, id: "" }, items: [] })).toEqual([{ code: "invalid_format", path: "feed.id" }]);
    expect(issues({ ...base, feed: { ...feed, name: "" }, items: [] })).toEqual([{ code: "too_small", path: "feed.name" }]);
    expect(issues({ ...base, feed: { ...feed, name: "   " }, items: [] })).toEqual([{ code: "too_small", path: "feed.name" }]);
    expect(issues({ ...base, feed: { ...feed, name: "N".repeat(EVENT_FEED_NAME_MAX + 1) }, items: [] })).toEqual([{ code: "too_big", path: "feed.name" }]);
    expect(issues({ ...base, feed: { ...feed, name: "N".repeat(EVENT_FEED_NAME_MAX) }, items: [] })).toEqual([]);
  });

  it("stores the artist's name trimmed", () => {
    const parsed = blockSchema.parse({ ...base, feed: { ...feed, name: "  Nachtfalter " }, items: [] }) as BlockOf<"events">;
    expect(parsed.feed?.name).toBe("Nachtfalter");
  });

  it("hides at most 100 shows, each by a valid id", () => {
    expect(issues({ ...base, feed: { ...feed, hidden: ids(EVENT_FEED_HIDDEN_MAX) }, items: [] })).toEqual([]);
    expect(issues({ ...base, feed: { ...feed, hidden: ids(EVENT_FEED_HIDDEN_MAX + 1) }, items: [] })).toEqual([{ code: "too_big", path: "feed.hidden" }]);
    expect(issues({ ...base, feed: { ...feed, hidden: ["bad id"] }, items: [] })).toEqual([{ code: "invalid_format", path: "feed.hidden.0" }]);
  });

  it("holds 100 own shows and not 101, with or without a feed", () => {
    const hundred = Array.from({ length: MAX_EVENT_DATES }, (_, index) => show(index));
    const more = [...hundred, show(MAX_EVENT_DATES)];
    expect(issues({ ...base, items: hundred })).toEqual([]);
    expect(issues({ ...base, feed, items: hundred })).toEqual([]);
    expect(issues({ ...base, items: more })).toEqual([{ code: "too_big", path: "items" }]);
    expect(issues({ ...base, feed, items: more })).toEqual([{ code: "too_big", path: "items" }]);
  });

  it("is a field of the events block only: a page with a connected block parses as it was stored", () => {
    const profile = { username: "nachtfalter", displayName: "Nachtfalter", bio: "", avatar: { src: "none:", alt: "" }, locale: "de" as const };
    const block = { ...base, feed: { ...feed, hidden: ["G5v0001"] }, items: [] };
    const page = pageSchema.parse({ profile, blocks: [block] });
    expect(page.blocks[0]).toEqual(block);
  });
});

describe("a show's source", () => {
  it("parses on an item, with a known provider and a valid id", () => {
    expect(eventItemSchema.safeParse({ ...show(0), source: { provider: "ticketmaster", id: "G5v0001" } }).success).toBe(true);
    expect(issues({ ...base, items: [{ ...show(0), source: { provider: "ticketmaster", id: "G5v0001" } }] })).toEqual([]);
    expect(issues({ ...base, items: [{ ...show(0), source: { provider: "eventim", id: "G5v0001" } }] })).toEqual([{ code: "invalid_value", path: "items.0.source.provider" }]);
    expect(issues({ ...base, items: [{ ...show(0), source: { provider: "ticketmaster", id: "G5 0001" } }] })).toEqual([{ code: "invalid_format", path: "items.0.source.id" }]);
  });
});

describe("a provider's show (public.event_feeds.items)", () => {
  const synced = { ...show(0), id: "G5v0001", time: "20:00", timezone: "Europe/Berlin", country: "DE", name: "Nachtfalter live" };

  it("parses with an id, a time zone and a country", () => {
    expect(feedShowSchema.parse(synced)).toEqual(synced);
    expect(feedShowSchema.safeParse({ ...synced, timezone: "America/Argentina/Buenos_Aires" }).success).toBe(true);
    expect(feedShowSchema.safeParse({ ...synced, timezone: undefined, country: undefined, name: undefined, time: undefined }).success).toBe(true);
  });

  it("needs a valid id, a zone name and a two-letter country", () => {
    const { id: _id, ...noId } = synced;
    expect(feedShowSchema.safeParse(noId).success).toBe(false);
    expect(feedShowSchema.safeParse({ ...synced, id: "G5 0001" }).success).toBe(false);
    expect(feedShowSchema.safeParse({ ...synced, timezone: "Europe/Berlin; drop" }).success).toBe(false);
    expect(feedShowSchema.safeParse({ ...synced, timezone: `Europe/${"B".repeat(64)}` }).success).toBe(false);
    expect(feedShowSchema.safeParse({ ...synced, country: "de" }).success).toBe(false);
    expect(feedShowSchema.safeParse({ ...synced, country: "DEU" }).success).toBe(false);
    expect(feedShowSchema.safeParse({ ...synced, date: "2027-02-30" }).success).toBe(false);
  });

  it("keeps the venue's zone out of a typed show, so only a synced show can end at local midnight (ADR 0104)", () => {
    expect(Object.keys(eventItemSchema.parse({ ...show(0), timezone: "Pacific/Kiritimati" }))).not.toContain("timezone");
    expect(issues({ ...base, items: [{ ...show(0), timezone: "Pacific/Kiritimati" }] })).toEqual([]);
    expect((blockSchema.parse({ ...base, items: [{ ...show(0), timezone: "Pacific/Kiritimati" }] }) as BlockOf<"events">).items[0]).not.toHaveProperty("timezone");
  });

  it("stores a zone of a shape the end rule does not trust; that show keeps ADR 0097's 36 hours (feedShowEnd)", () => {
    for (const timezone of ["PST", "Etc/GMT+13", "Mars/Olympus_Mons"]) expect(feedShowSchema.safeParse({ ...synced, timezone }).success, timezone).toBe(true);
  });

  it("carries no picture and no source: a provider's show never brings either into the page", () => {
    const parsed = feedShowSchema.parse({ ...synced, image: { src: "https://cdn.example.com/a.jpg", alt: "" }, source: { provider: "ticketmaster", id: "x" } });
    expect(Object.keys(parsed)).not.toContain("image");
    expect(Object.keys(parsed)).not.toContain("source");
  });

  it("keeps the provider's two words, and drops any other value while keeping the show (ADR 0104, follow-up \"An offsale state\")", () => {
    expect(feedShowSchema.parse({ ...synced, providerStatus: "offsale" })).toEqual({ ...synced, providerStatus: "offsale" });
    expect(feedShowSchema.parse({ ...synced, providerStatus: "rescheduled" })).toEqual({ ...synced, providerStatus: "rescheduled" });
    for (const providerStatus of ["onsale", "OFFSALE", "cancelled", "soldout", "", 1, null, { code: "offsale" }]) {
      const parsed = feedShowSchema.safeParse({ ...synced, providerStatus });
      expect(parsed.success, JSON.stringify(providerStatus)).toBe(true);
      expect(parsed.data?.providerStatus, JSON.stringify(providerStatus)).toBeUndefined();
    }
    // Never a status of the page: the show's own status is unchanged and still only one of the block's three.
    expect(feedShowSchema.parse({ ...synced, providerStatus: "offsale" }).status).toBe("onsale");
  });

  it("is no key of a page's item: a stored item's provider word and a stored offsale mark are dropped", () => {
    expect(eventItemSchema.parse({ ...show(0), providerStatus: "offsale" })).not.toHaveProperty("providerStatus");
    expect(eventItemSchema.parse({ ...show(0), source: { provider: "ticketmaster", id: "G5v0001", offsale: true } }).source).toEqual({ provider: "ticketmaster", id: "G5v0001" });
    expect(issues({ ...base, items: [{ ...show(0), source: { provider: "ticketmaster", id: "G5v0001", offsale: true } }] })).toEqual([]);
  });
});
