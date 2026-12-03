import type { Block, BlockOf, Page } from "@linkyo/blocks";
import * as merge from "@linkyo/blocks/event-feeds";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { FeedResult, FeedState } from "@/features/event-feeds/types";

import type { FeedClient } from "./client";
import { openEventsSheet, useEventFeeds, useFeedMerge } from "./feed-context";
import { createFeedEngine, feedMark, mergedPreview, shownFeed, staleFeeds, type FeedView } from "./feed-engine";
import { sampleFeed } from "./sample";

/**
 * Tour dates in the dashboard's preview (ADR 0104, spec §8): the page outside the provider is shown as it is, and
 * the merge shows the connected artists' shows as creator pages do. Rendered in Node (no effects run): the provider
 * hands its view to the engine (`feed-engine.ts`), which is tested here on its own, with a fake client.
 */

const NOW = new Date("2026-12-03T10:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (ms: number): string => new Date(NOW.getTime() + ms).toISOString();

const profile = { username: "mila", displayName: "Mila", bio: "", avatarUrl: "", links: [] } as unknown as Page["profile"];
const nachtfalter = { provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter" } as const;

function events(id: string, items: BlockOf<"events">["items"], feed?: BlockOf<"events">["feed"]): BlockOf<"events"> {
  return { id, type: "events", visible: true, title: "Tour", items, ...(feed ? { feed } : {}) } as BlockOf<"events">;
}
const link = { id: "l1", type: "link", visible: true, title: "Shop", url: "https://example.com/shop" } as unknown as Block;
const ownShow = { date: "2026-12-20", city: "Kassel", venue: "Eigenes Haus", url: "https://example.com/own", status: "onsale" } as BlockOf<"events">["items"][number];

const feed = (patch: Partial<FeedState> = {}): FeedState => ({ ...sampleFeed("sample-nachtfalter", NOW), ...patch });

/** Renders a component that calls the hook and hands back what it answered. */
function answer<T>(hook: () => T): T {
  const box: { value?: T } = {};
  function Probe() {
    box.value = hook();
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return box.value as T;
}

describe("useFeedMerge and useEventFeeds outside the provider", () => {
  it("answers the very page it was given, and no feeds", () => {
    const page: Page = { profile, blocks: [link, events("e1", [], nachtfalter)] };
    expect(answer(() => useFeedMerge(page))).toBe(page);
    expect(answer(() => useEventFeeds())).toBeNull();
  });
});

describe("mergedPreview: the preview shows the page as visitors see it", () => {
  it("merges a connected artist's shows into the block that names it", () => {
    const page: Page = { profile, blocks: [link, events("e1", [ownShow], nachtfalter)] };
    const merged = mergedPreview(page, [feed()], merge, NOW);
    const block = merged.blocks[1];
    expect(block?.type).toBe("events");
    if (block?.type !== "events") return;
    expect(block.items).toHaveLength(feed().items.length + 1);
    expect(block.items.filter((item) => item.source !== undefined)).toHaveLength(feed().items.length);
    expect(block.items.some((item) => item.city === "Kassel" && item.source === undefined)).toBe(true);
    expect(merged.blocks[0]).toBe(link);
  });

  it("drops a block that names a feed but is left with no show", () => {
    const page: Page = { profile, blocks: [events("e1", [], nachtfalter), link] };
    // The feed not loaded, gone, or read too long ago: the block has nothing to show.
    expect(mergedPreview(page, [], merge, NOW).blocks).toEqual([link]);
    expect(mergedPreview(page, [feed({ status: "gone" })], merge, NOW).blocks).toEqual([link]);
    expect(mergedPreview(page, [feed({ syncedAt: at(-15 * DAY) })], merge, NOW).blocks).toEqual([link]);
    expect(mergedPreview(page, [feed({ syncedAt: null })], merge, NOW).blocks).toEqual([link]);
    // An artist with no upcoming show.
    expect(mergedPreview(page, [feed({ items: [] })], merge, NOW).blocks).toEqual([link]);
  });

  it("keeps the own shows of a block whose feed is not shown", () => {
    const page: Page = { profile, blocks: [events("e1", [ownShow], nachtfalter)] };
    const merged = mergedPreview(page, [feed({ status: "gone" })], merge, NOW);
    expect(merged.blocks).toEqual([events("e1", [ownShow], nachtfalter)]);
  });

  it("leaves blocks without a feed as they are, an empty one too", () => {
    const empty = events("e2", []);
    const page: Page = { profile, blocks: [empty, events("e1", [], nachtfalter)] };
    expect(mergedPreview(page, [], merge, NOW).blocks).toEqual([empty]);
  });

  it("drops a stored source, as creator pages do (only the merge marks a synced show)", () => {
    const faked = { ...ownShow, source: { provider: "ticketmaster", id: "x" } } as BlockOf<"events">["items"][number];
    const page: Page = { profile, blocks: [events("e1", [faked], nachtfalter)] };
    const block = mergedPreview(page, [], merge, NOW).blocks[0];
    expect(block?.type === "events" && block.items).toEqual([ownShow]);
  });

  it("shows a feed while creator pages do: not gone, read within 14 days", () => {
    expect(shownFeed(feed(), NOW)).toBe(true);
    expect(shownFeed(feed({ status: "error", syncedAt: at(-14 * DAY) }), NOW)).toBe(true);
    expect(shownFeed(feed({ syncedAt: at(-14 * DAY - 1) }), NOW)).toBe(false);
    expect(shownFeed(feed({ status: "gone" }), NOW)).toBe(false);
    expect(shownFeed(feed({ syncedAt: null }), NOW)).toBe(false);
  });
});

describe("staleFeeds: what the dashboard reads again on open", () => {
  it("reads named feeds older than eight hours (or never read) again, never a gone one or one the page does not name", () => {
    const blocks: Block[] = [events("e1", [], nachtfalter), events("e2", [], { provider: "ticketmaster", id: "sample-mira-sonnfeld", name: "Mira" })];
    const old = feed({ syncedAt: at(-9 * HOUR) });
    const fresh = feed({ id: "sample-mira-sonnfeld", syncedAt: at(-7 * HOUR) });
    expect(staleFeeds([old, fresh], blocks, NOW)).toEqual([old]);
    expect(staleFeeds([feed({ syncedAt: null, status: "error" })], blocks, NOW)).toHaveLength(1);
    expect(staleFeeds([feed({ syncedAt: at(-9 * HOUR), status: "gone" })], blocks, NOW)).toEqual([]);
    expect(staleFeeds([feed({ id: "sample-kollektiv-ostwind", syncedAt: at(-9 * HOUR) })], blocks, NOW)).toEqual([]);
  });
});

describe("openEventsSheet: when the feeds are read", () => {
  it("names the events block whose sheet is open, a new one too, and nothing else", () => {
    const blocks: Block[] = [link, events("e1", [])];
    expect(openEventsSheet({ mode: "edit", id: "e1" }, blocks)).toBe("e1");
    expect(openEventsSheet({ mode: "edit", id: "l1" }, blocks)).toBeNull();
    expect(openEventsSheet({ mode: "edit", id: "missing" }, blocks)).toBeNull();
    expect(openEventsSheet({ mode: "create", block: events("new", []) }, blocks)).toBe("new");
    expect(openEventsSheet({ mode: "create", block: link }, blocks)).toBeNull();
    expect(openEventsSheet(null, blocks)).toBeNull();
  });
});

describe("feedMark: the page list's mark of an events block (spec §3.3)", () => {
  const first = events("e1", [], nachtfalter);
  const copy = events("e2", [ownShow], nachtfalter);
  const blocks = [link, first, copy];
  const list = (feeds: FeedState[], available = true) => ({ available, feeds });

  it("marks a connected artist with the provider, and nothing else", () => {
    expect(feedMark(first, blocks, list([feed()]), merge, NOW)).toEqual({ provider: "ticketmaster", problem: false });
    expect(feedMark(link, blocks, list([feed()]), merge, NOW)).toBeNull();
    expect(feedMark(events("e3", [ownShow]), blocks, list([feed()]), merge, NOW)).toBeNull();
  });

  it("gives a block whose artist an earlier block shows no mark at all", () => {
    expect(feedMark(copy, blocks, list([feed({ status: "gone" })]), merge, NOW)).toBeNull();
    // The earlier block switched off: this one shows the dates, and is marked.
    expect(feedMark(copy, [link, { ...first, visible: false }, copy], list([feed()]), merge, NOW)).toEqual({ provider: "ticketmaster", problem: false });
  });

  it("asks for a look when the artist is not connected here, gone, failing or read too long ago", () => {
    expect(feedMark(first, blocks, list([]), merge, NOW)?.problem).toBe(true);
    expect(feedMark(first, blocks, list([feed({ status: "gone" })]), merge, NOW)?.problem).toBe(true);
    expect(feedMark(first, blocks, list([feed({ status: "error" })]), merge, NOW)?.problem).toBe(true);
    expect(feedMark(first, blocks, list([feed({ syncedAt: at(-15 * DAY) })]), merge, NOW)?.problem).toBe(true);
    expect(feedMark(first, blocks, list([feed({ syncedAt: null })]), merge, NOW)?.problem).toBe(true);
  });

  it("knows of nothing wrong before the feeds are read or while connecting is off", () => {
    expect(feedMark(first, blocks, null, merge, NOW)).toEqual({ provider: "ticketmaster", problem: false });
    expect(feedMark(first, blocks, list([], false), merge, NOW)).toEqual({ provider: "ticketmaster", problem: false });
  });
});

describe("the feed engine: when the feeds are read, and what the provider shows", () => {
  const page = (blocks: Block[]): FeedView => ({ account: "acc-1", blocks, sheet: null, wanted: true });
  /** A client whose answers the test sets, counting what it was asked. */
  function fake(list: () => Promise<FeedResult<{ available: boolean; feeds: FeedState[] }>>) {
    const client = {
      list: vi.fn(list),
      lookup: vi.fn(() => Promise.resolve({ ok: true as const, value: { artists: [], match: null } })),
      connect: vi.fn((_provider: string, id: string) => Promise.resolve({ ok: true as const, value: feed({ id, syncedAt: NOW.toISOString() }) })),
      sync: vi.fn((_provider: string, id: string) => Promise.resolve({ ok: true as const, value: { feed: feed({ id, syncedAt: NOW.toISOString() }), changed: false } })),
    } satisfies FeedClient;
    return client;
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("reads nothing until wanted, then once; the preview merges only after the read", async () => {
    const client = fake(() => Promise.resolve({ ok: true, value: { available: true, feeds: [feed()] } }));
    const engine = createFeedEngine(merge, { load: () => Promise.resolve(client), sample: false }, () => NOW);
    const seen = vi.fn();
    engine.subscribe(seen);
    expect(engine.snapshot().value).toMatchObject({ loaded: false, available: false, feeds: [] });
    expect(engine.snapshot().merge).toBeNull();
    engine.see({ ...page([link]), wanted: false });
    await settle();
    expect(client.list).not.toHaveBeenCalled();
    const blocks = [events("e1", [], nachtfalter)];
    engine.see(page(blocks));
    engine.see(page(blocks));
    await settle();
    expect(client.list).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalled();
    const { value, merge: merged } = engine.snapshot();
    expect(value).toMatchObject({ loaded: true, available: true });
    expect(value.feedFor(nachtfalter)?.id).toBe("sample-nachtfalter");
    const shown = merged?.({ profile, blocks }).blocks[0];
    expect(shown?.type === "events" && shown.items.length).toBe(feed().items.length);
  });

  it("tries a failed read again when an events sheet opens, not when one closes", async () => {
    let answer: FeedResult<{ available: boolean; feeds: FeedState[] }> = { ok: false, error: "failed" };
    const client = fake(() => Promise.resolve(answer));
    const engine = createFeedEngine(merge, { load: () => Promise.resolve(client), sample: false }, () => NOW);
    engine.see(page([events("e1", [], nachtfalter)]));
    await settle();
    expect(engine.snapshot().value.loaded).toBe(false);
    engine.see(page([events("e1", [], nachtfalter)]));
    await settle();
    expect(client.list).toHaveBeenCalledTimes(1);
    answer = { ok: true, value: { available: true, feeds: [] } };
    engine.see({ ...page([events("e1", [], nachtfalter)]), sheet: "e1" });
    await settle();
    expect(client.list).toHaveBeenCalledTimes(2);
    expect(engine.snapshot().value.loaded).toBe(true);
  });

  it("says a read failed, and reads again on the panel's retry (once at a time)", async () => {
    let answer: FeedResult<{ available: boolean; feeds: FeedState[] }> = { ok: false, error: "failed" };
    const client = fake(() => Promise.resolve(answer));
    const engine = createFeedEngine(merge, { load: () => Promise.resolve(client), sample: false }, () => NOW);
    expect(engine.snapshot().value.failed).toBe(false);
    engine.see(page([events("e1", [], nachtfalter)]));
    await settle();
    expect(engine.snapshot().value).toMatchObject({ loaded: false, failed: true });
    answer = { ok: true, value: { available: true, feeds: [] } };
    engine.snapshot().value.reload();
    // While it reads, the panel waits again.
    expect(engine.snapshot().value.failed).toBe(false);
    engine.snapshot().value.reload();
    await settle();
    expect(client.list).toHaveBeenCalledTimes(2);
    expect(engine.snapshot().value).toMatchObject({ loaded: true, failed: false });
    // Once the feeds are in, a retry reads nothing.
    engine.snapshot().value.reload();
    await settle();
    expect(client.list).toHaveBeenCalledTimes(2);
  });

  it("takes a connect and an update into the list; a refusal changes nothing", async () => {
    const client = fake(() => Promise.resolve({ ok: true, value: { available: true, feeds: [] } }));
    const engine = createFeedEngine(merge, { load: () => Promise.resolve(client), sample: false }, () => NOW);
    engine.see(page([]));
    await settle();
    const connected = await engine.snapshot().value.connect("ticketmaster", "sample-nachtfalter");
    expect(connected.ok).toBe(true);
    expect(engine.snapshot().value.feeds.map((held) => held.id)).toEqual(["sample-nachtfalter"]);
    client.sync.mockResolvedValueOnce({ ok: false, error: "tooSoon", retryAfter: 120 } as never);
    const before = engine.snapshot();
    expect(await engine.snapshot().value.refresh("ticketmaster", "sample-nachtfalter", "button")).toEqual({ ok: false, error: "tooSoon", retryAfter: 120 });
    expect(engine.snapshot()).toBe(before);
  });

  it("reads an old named feed again once, on open, and forgets everything of another account", async () => {
    const old = feed({ id: "sample-mira-sonnfeld", syncedAt: at(-9 * HOUR) });
    const client = fake(() => Promise.resolve({ ok: true, value: { available: true, feeds: [old] } }));
    const engine = createFeedEngine(merge, { load: () => Promise.resolve(client), sample: false }, () => NOW);
    const blocks = [events("e1", [], { provider: "ticketmaster", id: "sample-mira-sonnfeld", name: "Mira" })];
    engine.see(page(blocks));
    await settle();
    expect(client.sync).toHaveBeenCalledTimes(1);
    expect(client.sync).toHaveBeenCalledWith("ticketmaster", "sample-mira-sonnfeld", "open");
    engine.see(page([...blocks]));
    await settle();
    expect(client.sync).toHaveBeenCalledTimes(1);
    engine.see({ ...page(blocks), account: "acc-2" });
    expect(engine.snapshot().value).toMatchObject({ loaded: false, feeds: [] });
    expect(engine.snapshot().merge).toBeNull();
    await settle();
    expect(client.list).toHaveBeenCalledTimes(2);
  });
});
