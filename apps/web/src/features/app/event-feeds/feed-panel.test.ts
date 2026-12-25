import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { feedView } from "@linkyo/blocks/event-feeds";
import { MAX_EVENT_DATES } from "@linkyo/blocks/rules";
import { DIRECTIONAL } from "@linkyo/ui";
import { Unlink } from "lucide-react";
import { describe, expect, it } from "vitest";

import type { FeedState } from "@/features/event-feeds/types";
import { shownPage } from "@/features/publishing/release";

import type { MyModeration } from "../moderation-state";
import { DISCONNECT_ICON, feedNote, freshOnPage, holdsFeed, shownAbove, shownOnPage, syncedCount } from "./feed-panel";
import { livePage, type LivePage } from "./live-page";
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

describe("freshOnPage: the new shows the panel marks (ADR 0104, follow-up)", () => {
  const state = feed();
  const [first, second, third, fourth, fifth] = state.items;
  const ids = (shows: readonly { id: string }[]) => shows.map((show) => show.id);

  it("marks a new show the merged list puts on the page, in the order of the page", () => {
    const fresh = feed({ fresh: [fourth?.id ?? "", first?.id ?? ""] });
    expect(ids(freshOnPage(fresh, feedView(events("e1", nachtfalter), fresh, NOW), true))).toEqual([first?.id, fourth?.id]);
    expect(freshOnPage(state, feedView(events("e1", nachtfalter), state, NOW), true)).toEqual([]);
  });

  it("never marks one that is hidden, a duplicate of an own show, past the page's cap, or over", () => {
    if (!first || !second || !third || !fourth || !fifth) throw new Error("the sample artist has at least five shows");
    const all = feed({ fresh: ids(state.items) });
    // Hidden: the second. A duplicate: the third, typed in as an own show on its day and in its city.
    const own = { date: third.date, city: third.city, venue: "Eigene Halle", url: "https://example.com/own", status: "onsale" as const };
    const block = events("e1", { ...nachtfalter, hidden: [second.id] }, { items: [own] });
    const marked = ids(freshOnPage(all, feedView(block, all, NOW), true));
    expect(marked).not.toContain(second.id);
    expect(marked).not.toContain(third.id);
    expect(marked).toEqual(ids(state.items).filter((id) => id !== second.id && id !== third.id));
    // Past the cap: own shows fill the page before the fourth.
    const many = Array.from({ length: MAX_EVENT_DATES }, (_, index) => ({ date: first.date, city: `Stadt ${String(index)}`, venue: "Halle", url: `https://example.com/own/${String(index)}`, status: "onsale" as const }));
    expect(freshOnPage(all, feedView(events("e1", nachtfalter, { items: many }), all, NOW), true)).toEqual([]);
    // Over: a show of yesterday has left the page.
    const ended = feed({ items: [{ ...first, date: new Date(NOW.getTime() - 2 * DAY).toISOString().slice(0, 10) }], fresh: [first.id] });
    expect(freshOnPage(ended, feedView(events("e1", nachtfalter), ended, NOW), true)).toEqual([]);
    // Another artist's block shows none of them.
    expect(freshOnPage(all, feedView(events("e1", { ...nachtfalter, id: "sample-mira-sonnfeld" }), all, NOW), true)).toEqual([]);
  });
});

describe("holdsFeed: only the block that shows the feed's dates marks new shows", () => {
  const later = new Date(NOW.getTime() + 2 * DAY).toISOString();
  const earlier = new Date(NOW.getTime() - 2 * DAY).toISOString();

  it("is true for the first shown block that names the artist, false for a copy below it", () => {
    const first = events("e1", nachtfalter);
    const copy = events("e2", nachtfalter);
    expect(holdsFeed([link, first, copy], first, undefined, NOW)).toBe(true);
    expect(holdsFeed([link, first, copy], copy, undefined, NOW)).toBe(false);
    expect(holdsFeed([link], events("e3"), undefined, NOW)).toBe(false);
  });

  it("is false for a block switched off or out of its schedule, alone or above a block that shows the dates", () => {
    const off = events("e1", nachtfalter, { visible: false });
    const soon = events("e1", nachtfalter, { schedule: { from: later } });
    const over = events("e1", nachtfalter, { schedule: { until: earlier } });
    const shown = events("e2", nachtfalter);
    for (const block of [off, soon, over]) {
      expect(holdsFeed([block], block, undefined, NOW)).toBe(false);
      expect(holdsFeed([block, shown], block, undefined, NOW)).toBe(false);
      // That block shows none above the one that does, so the panel lists its rows, unmarked.
      expect(shownAbove([block, shown], block, undefined, NOW)).toBe(false);
      expect(holdsFeed([block, shown], shown, undefined, NOW)).toBe(true);
    }
    // Within its schedule it holds the feed.
    expect(holdsFeed([events("e1", nachtfalter, { schedule: { from: earlier, until: later } })], events("e1", nachtfalter, { schedule: { from: earlier, until: later } }), undefined, NOW)).toBe(true);
  });

  it("reads the draft and places a new block where it will go", () => {
    const saved = events("e1", nachtfalter);
    expect(holdsFeed([saved], { ...saved, visible: false }, undefined, NOW)).toBe(false);
    expect(holdsFeed([{ ...saved, visible: false }], saved, undefined, NOW)).toBe(true);
    const added = events("new", nachtfalter);
    expect(holdsFeed([saved], added, 0, NOW)).toBe(true);
    expect(holdsFeed([saved], added, 1, NOW)).toBe(false);
  });

  it("leaves freshOnPage with nothing to mark in a block that does not hold the feed", () => {
    const all = feed({ fresh: feed().items.map((show) => show.id) });
    const off = events("e1", nachtfalter, { visible: false });
    const view = feedView(off, all, NOW);
    expect(view.shown.length).toBeGreaterThan(0);
    expect(freshOnPage(all, view, holdsFeed([off], off, undefined, NOW))).toEqual([]);
    const soon = events("e1", nachtfalter, { schedule: { from: later } });
    expect(freshOnPage(all, feedView(soon, all, NOW), holdsFeed([soon, events("e2", nachtfalter)], soon, undefined, NOW))).toEqual([]);
  });
});

describe("shownOnPage: the synced shows the page visitors get shows now (ADR 0104, follow-up \"An offsale state\")", () => {
  const state = feed();
  const ids = state.items.map((show) => show.id);
  const on = (blocks: readonly Block[], block: BlockOf<"events">, current: FeedState = state, offline = false) =>
    [...shownOnPage({ blocks, offline }, block, current, feedNote(current, feedView(block, current, NOW), NOW), NOW)].sort();

  it("is every show the live block's merge shows, without those it hides", () => {
    const saved = events("e1", nachtfalter);
    expect(on([saved], saved)).toEqual([...ids].sort());
    const first = ids[0] ?? "";
    const hiding = events("e1", { ...nachtfalter, hidden: [first] });
    expect(on([hiding], saved)).not.toContain(first);
    // The draft shows it again, the live page does not yet: it is not on the page.
    expect(on([hiding], saved).length).toBe(ids.length - 1);
  });

  it("is none for a block the live page lacks, that names another artist or does not hold the feed", () => {
    const draft = events("e1", nachtfalter);
    expect(on([], draft)).toEqual([]);
    expect(on([events("e1")], draft)).toEqual([]);
    expect(on([events("e1", { ...nachtfalter, id: "sample-mira-sonnfeld" })], draft)).toEqual([]);
    expect(on([events("e1", nachtfalter, { visible: false })], draft)).toEqual([]);
    expect(on([events("e0", nachtfalter), events("e1", nachtfalter)], draft)).toEqual([]);
  });

  it("is none while no visitor gets the page or the feed is gone, never read or stale", () => {
    const saved = events("e1", nachtfalter);
    expect(on([saved], saved, state, true)).toEqual([]);
    expect(on([saved], saved, feed({ status: "gone" }))).toEqual([]);
    expect(on([saved], saved, feed({ syncedAt: null }))).toEqual([]);
    expect(on([saved], saved, feed({ syncedAt: new Date(NOW.getTime() - 15 * DAY).toISOString() }))).toEqual([]);
    // An error within the stale days leaves the stored shows on the page.
    expect(on([saved], saved, feed({ status: "error", syncedAt: new Date(NOW.getTime() - DAY).toISOString() }))).toEqual([...ids].sort());
  });
});

describe("livePage: the page visitors get, by publishing's own rule and the team's decisions (ADR 0098, ADR 0092)", () => {
  const state = feed();
  const all = [...state.items.map((show) => show.id)].sort();
  const profile = { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" } as Page["profile"];
  const page = (blocks: Block[], visibility?: Page["profile"]["visibility"]): Page => ({ profile: { ...profile, ...(visibility ? { visibility } : {}) }, blocks });
  /** The team's answer as `my_moderation()` lists it. */
  const decided = (...decisions: { action: string; blockId?: string }[]): MyModeration => ({
    answer: decisions.map(({ action, blockId }) => ({ action, blockId: blockId ?? null, blockLabel: null, ground: "terms", reason: "…", decidedAt: "2026-12-01T10:00:00Z" })),
    known: true,
  });
  const NOTHING = decided();
  const saved = events("e1", nachtfalter);
  /** The rows the sheet says are on the page, for the block the sheet edits (`saved`). */
  const on = (live: LivePage, block: BlockOf<"events"> = saved) => [...shownOnPage(live, block, state, feedNote(state, feedView(block, state, NOW), NOW), NOW)].sort();

  it("is the saved page without a release, and exactly what publishing shows visitors with one", () => {
    expect(livePage(page([link, saved]), undefined, NOTHING)).toEqual({ blocks: [link, saved], offline: false });
    expect(on(livePage(page([saved]), undefined, NOTHING))).toEqual(all);
    // The same blocks as publishing's shownPage for every pair (a block switched off since publishing, one deleted
    // from the working copy, duplicate ids, two blocks naming the artist, one the release hides and the working copy
    // shows): the sheet reads that rule itself, never a copy of it.
    const off = events("e1", nachtfalter, { visible: false });
    const pairs: [Page, Page][] = [
      [page([saved]), page([saved])],
      [page([off]), page([saved])],
      [page([]), page([saved])],
      [page([link]), page([saved, link])],
      [page([off, saved]), page([saved])],
      [page([events("e0", nachtfalter, { visible: false }), saved]), page([events("e0", nachtfalter), saved])],
      [page([saved]), page([off])],
    ];
    for (const [working, published] of pairs) {
      expect(livePage(working, { page: published }, NOTHING).blocks).toEqual(shownPage(working, { page: published }).blocks);
    }
  });

  it("follows hide wins: a block switched off and saved is off the page before any publish, one switched on waits for it", () => {
    const published = { page: page([saved]) };
    expect(on(livePage(page([saved]), published, NOTHING))).toEqual(all);
    expect(on(livePage(page([events("e1", nachtfalter, { visible: false })]), published, NOTHING))).toEqual([]);
    // Switched on again but not published: the release still hides it.
    expect(on(livePage(page([saved]), { page: page([events("e1", nachtfalter, { visible: false })]) }, NOTHING))).toEqual([]);
    // A published block the working copy no longer has stays on the page until a publish.
    expect(on(livePage(page([]), published, NOTHING))).toEqual(all);
    // Hiding an earlier holder hands the dates to the next block that names the feed.
    const twice = page([events("e0", nachtfalter), saved]);
    expect(on(livePage(twice, { page: twice }, NOTHING))).toEqual([]);
    expect(on(livePage(page([events("e0", nachtfalter, { visible: false }), saved]), { page: twice }, NOTHING))).toEqual(all);
  });

  it("drops a block the team hid, as public_page() does, so no row of it is on the page and the next block holds the feed", () => {
    expect(livePage(page([link, saved]), undefined, decided({ action: "hide_block", blockId: "e1" })).blocks).toEqual([link]);
    expect(on(livePage(page([saved]), undefined, decided({ action: "hide_block", blockId: "e1" })))).toEqual([]);
    expect(on(livePage(page([saved]), { page: page([saved]) }, decided({ action: "hide_block", blockId: "e1" })))).toEqual([]);
    // Another block hidden changes nothing here.
    expect(on(livePage(page([link, saved]), undefined, decided({ action: "hide_block", blockId: "l1" })))).toEqual(all);
    // The team hid the earlier block naming the artist: this one holds the feed on the page.
    expect(on(livePage(page([events("e0", nachtfalter), saved]), undefined, decided({ action: "hide_block", blockId: "e0" })))).toEqual(all);
  });

  it("is offline for a paused page, a page the team took off the web, and until the team's answer is in", () => {
    const live = (moderation: MyModeration, visibility?: Page["profile"]["visibility"]) => livePage(page([saved], visibility), undefined, moderation);
    expect(live(NOTHING, { paused: true })).toEqual({ blocks: [], offline: true });
    expect(live(decided({ action: "unpublish" }))).toEqual({ blocks: [], offline: true });
    expect(live(decided({ action: "suspend" }))).toEqual({ blocks: [], offline: true });
    // Unknown counts as hidden: the sheet claims nothing until the answer is in. A failed read answers nothing decided.
    expect(live({ answer: null, known: false })).toEqual({ blocks: [], offline: true });
    // Paused in the working copy also pauses a published page (visibility is a live setting).
    expect(livePage(page([saved], { paused: true }), { page: page([saved]) }, NOTHING).offline).toBe(true);
    for (const moderation of [decided({ action: "unpublish" }), { answer: null, known: false }, decided({ action: "hide_block", blockId: "e1" })]) {
      expect(on(livePage(page([saved]), undefined, moderation))).toEqual([]);
    }
  });
});

describe("Disconnect's icon", () => {
  it("is a broken chain link that never mirrors", () => {
    expect(DISCONNECT_ICON).toBe(Unlink);
    // It points nowhere: the same in Arabic as in German.
    expect(DIRECTIONAL.has(DISCONNECT_ICON)).toBe(false);
  });
});
