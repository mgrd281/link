import type { Block, BlockOf } from "@linkyo/blocks";
import { feedView } from "@linkyo/blocks/event-feeds";
import { MAX_EVENT_DATES } from "@linkyo/blocks/rules";
import { DIRECTIONAL } from "@linkyo/ui";
import { Unlink } from "lucide-react";
import { describe, expect, it } from "vitest";

import type { FeedState } from "@/features/event-feeds/types";

import { DISCONNECT_ICON, feedNote, shownAbove, syncedCount } from "./feed-panel";
import { sampleFeed } from "./sample";

/**
 * The events form's panel (ADR 0104, spec §3.2): which one note a connected artist shows, and when an earlier events
 * block on the page already shows the artist's dates (the panel then offers only "Trennen").
 */

const NOW = new Date("2026-12-03T10:00:00.000Z");
const DAY = 86_400_000;
const nachtfalter = { provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter" } as const;

function events(id: string, feed?: BlockOf<"events">["feed"], patch: Partial<BlockOf<"events">> = {}): BlockOf<"events"> {
  return { id, type: "events", visible: true, items: [], ...(feed ? { feed } : {}), ...patch } as BlockOf<"events">;
}
const link = { id: "l1", type: "link", visible: true, title: "Shop", url: "https://example.com/shop" } as unknown as Block;
const feed = (patch: Partial<FeedState> = {}): FeedState => ({ ...sampleFeed("sample-nachtfalter", NOW), syncedAt: NOW.toISOString(), ...patch });

describe("feedNote: one note at a time, the most important first", () => {
  const block = events("e1", nachtfalter);
  const note = (state: FeedState) => feedNote(state, feedView(block, state, NOW), NOW);

  it("says nothing for a fresh feed with shows", () => {
    expect(note(feed())).toBeNull();
    expect(syncedCount(feedView(block, feed(), NOW))).toBe(feed().items.length);
  });

  it("puts gone before stale, stale before error, and error before an empty feed", () => {
    const old = new Date(NOW.getTime() - 15 * DAY).toISOString();
    expect(note(feed({ status: "gone", syncedAt: old }))).toEqual({ key: "gone" });
    expect(note(feed({ status: "error", syncedAt: old }))).toEqual({ key: "stale", date: new Date(old) });
    const yesterday = new Date(NOW.getTime() - DAY).toISOString();
    expect(note(feed({ status: "error", syncedAt: yesterday, items: [] }))).toEqual({ key: "error", date: new Date(yesterday) });
    expect(note(feed({ items: [] }))).toEqual({ key: "emptyFeed" });
    // Never read: the provider did not answer.
    expect(note(feed({ syncedAt: null }))).toEqual({ key: "failed" });
  });

  it("names the provider's whole count when the page shows only the next dates", () => {
    const shows = (length: number) =>
      Array.from({ length }, (_, index) => ({
        id: `show-${String(index)}`,
        date: new Date(NOW.getTime() + (index + 1) * DAY).toISOString().slice(0, 10),
        city: `Stadt ${String(index)}`,
        venue: "Halle",
        url: `https://example.com/e/${String(index)}`,
        status: "onsale" as const,
      }));
    // The provider lists more than Linkyo keeps (a full list).
    expect(note(feed({ items: shows(MAX_EVENT_DATES), total: 140 }))).toEqual({ key: "capped", total: 140, max: MAX_EVENT_DATES });
    // A count from before some shows ended is no overflow.
    expect(note(feed({ items: shows(30), total: 34 }))).toBeNull();
    // More than the page's cap (MAX_EVENT_DATES).
    const over = feed({ items: shows(MAX_EVENT_DATES + 10), total: null });
    const view = feedView(block, over, NOW);
    expect(view.capped).toBe(10);
    expect(syncedCount(view)).toBe(MAX_EVENT_DATES + 10);
    expect(feedNote(over, view, NOW)).toEqual({ key: "capped", total: MAX_EVENT_DATES + 10, max: MAX_EVENT_DATES });
  });
});

describe("shownAbove: an earlier events block already shows these dates", () => {
  it("is true for a copy below the first block that names the artist, false for the first itself", () => {
    const first = events("e1", nachtfalter);
    const copy = events("e2", nachtfalter);
    const blocks = [link, first, copy];
    expect(shownAbove(blocks, first, undefined, NOW)).toBe(false);
    expect(shownAbove(blocks, copy, undefined, NOW)).toBe(true);
    // Another artist, or none: never.
    expect(shownAbove(blocks, events("e2", { ...nachtfalter, id: "sample-mira-sonnfeld" }), undefined, NOW)).toBe(false);
    expect(shownAbove(blocks, events("e2"), undefined, NOW)).toBe(false);
  });

  it("lets a block switched off give way to the next one", () => {
    const off = events("e1", nachtfalter, { visible: false });
    const copy = events("e2", nachtfalter);
    expect(shownAbove([off, copy], copy, undefined, NOW)).toBe(false);
  });

  it("places a new block where it will go, and reads the draft rather than the saved block", () => {
    const saved = events("e1", nachtfalter);
    const fresh = events("new", nachtfalter);
    expect(shownAbove([saved], fresh, 1, NOW)).toBe(true);
    expect(shownAbove([saved], fresh, 0, NOW)).toBe(false);
    // The saved block switched off in the draft: the draft is what counts.
    expect(shownAbove([saved, events("e2", nachtfalter)], events("e2", nachtfalter), undefined, NOW)).toBe(true);
    expect(shownAbove([saved, events("e2", nachtfalter)], { ...saved, visible: false }, undefined, NOW)).toBe(false);
  });
});

describe("Disconnect's icon", () => {
  it("is a broken chain link that never mirrors", () => {
    expect(DISCONNECT_ICON).toBe(Unlink);
    // It points nowhere: the same in Arabic as in German.
    expect(DIRECTIONAL.has(DISCONNECT_ICON)).toBe(false);
  });
});
