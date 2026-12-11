import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { describe, expect, it } from "vitest";

import { LocalAccountStore, STORAGE_KEY, type DemoFeed, type DemoSeenShow, type StorageLike } from "@/features/account/local-store";
import type { CodeRequest } from "@/features/account/types";
import { FEEDS_PER_ACCOUNT, FRESH_DAYS } from "@/features/event-feeds/limits";

import { createDemoFeedClient, freshIn, noteSeen, seenOf, type DemoFeedStore } from "./demo-client";
import { SAMPLE_ARTISTS, sampleShows } from "./sample";

const NOW = new Date("2026-12-03T10:00:00.000Z");
const MINUTE = 60_000;

function memory(): StorageLike & { data: Map<string, string>; full: boolean } {
  const data = new Map<string, string>();
  return {
    data,
    full: false,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new DOMException("full", "QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
  };
}

const signUp: CodeRequest = { email: "mila@example.com", locale: "de", signUp: { username: "mila" } };

/** A signed-in demo account, as the dashboard has it, and a clock the test moves. */
async function demo() {
  const storage = memory();
  const store = new LocalAccountStore(() => storage);
  const sent = await store.requestCode(signUp);
  await store.verifyCode({ ...signUp, code: sent.ok ? (sent.demoCode ?? "") : "" });
  const clock = { now: NOW };
  const client = createDemoFeedClient(store, () => clock.now);
  return { storage, store, clock, client };
}

describe("the demo feed client: the search (ADR 0104, spec §12.3)", () => {
  it("answers sample artists only", async () => {
    const { client } = await demo();
    const names = async (query: string) => {
      const found = await client.lookup(query);
      return found.ok ? found.value.artists.map((artist) => artist.name) : found.error;
    };
    expect(await names("Nachtfalter")).toEqual(["Nachtfalter"]);
    expect(await names("  nacht ")).toEqual(["Nachtfalter"]);
    expect(await names("kollektiv-ostwind")).toEqual(["Kollektiv Ostwind"]);
    expect(await names("SONNFELD")).toEqual(["Mira Sonnfeld"]);
    // A real artist, or anything else: nothing (the panel then says the demo knows only the samples).
    expect(await names("Rammstein")).toEqual([]);
    expect(await names("The 1975")).toEqual([]);
    for (const artist of SAMPLE_ARTISTS) {
      const found = await client.lookup(artist.name);
      expect(found.ok && found.value.artists).toEqual([
        { provider: "ticketmaster", id: artist.id, name: artist.name, url: artist.url, genre: artist.genre, upcoming: artist.upcoming },
      ]);
    }
  });

  it("refuses what the route refuses: too short or too long, and links that are no artist link", async () => {
    const { client } = await demo();
    expect(await client.lookup("n")).toEqual({ ok: false, error: "invalid" });
    expect(await client.lookup("x".repeat(201))).toEqual({ ok: false, error: "invalid" });
    expect(await client.lookup("https://www.ticketmaster.de/event/nachtfalter-tickets/123")).toEqual({ ok: false, error: "invalidLink" });
    expect(await client.lookup("https://example.com/nachtfalter")).toEqual({ ok: false, error: "invalidLink" });
  });

  it("reads a pasted artist link: its name is searched, and the one sample artist of that name is the match", async () => {
    const { client } = await demo();
    expect(await client.lookup("https://www.ticketmaster.de/artist/nachtfalter-tickets/123456")).toEqual({
      ok: true,
      value: { artists: [expect.objectContaining({ id: "sample-nachtfalter" })], match: "sample-nachtfalter" },
    });
    expect(await client.lookup("ticketmaster.at/kollektiv-ostwind-tickets/artist/987654")).toMatchObject({ ok: true, value: { match: "sample-kollektiv-ostwind" } });
    // A real artist's link: nothing found, nothing matched.
    expect(await client.lookup("https://www.ticketmaster.de/artist/rammstein-tickets/123456")).toEqual({ ok: true, value: { artists: [], match: null } });
    // A link with no name in its address finds nothing.
    expect(await client.lookup("https://www.ticketmaster.de/artist/123456")).toEqual({ ok: true, value: { artists: [], match: null } });
  });
});

describe("the demo feed client: connected artists live in the demo store", () => {
  it("stores a connect through the demo store; the export lists it and deleting the account removes it", async () => {
    const { client, store, storage } = await demo();
    const connected = await client.connect("ticketmaster", "sample-nachtfalter");
    expect(connected.ok).toBe(true);
    if (!connected.ok) return;
    expect(connected.value).toMatchObject({ provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter", status: "ok", syncedAt: NOW.toISOString() });
    expect(connected.value.items).toEqual(sampleShows("sample-nachtfalter", NOW));
    expect(store.eventFeeds()).toEqual([
      {
        provider: "ticketmaster",
        id: "sample-nachtfalter",
        name: "Nachtfalter",
        url: "https://example.com/artists/nachtfalter",
        connectedAt: NOW.toISOString(),
        seen: sampleShows("sample-nachtfalter", NOW).map((show) => ({ id: show.id, date: show.date, firstSeenAt: NOW.toISOString(), atConnect: true })),
      },
    ]);
    // One storage key for everything: the demo store's own.
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
    expect(await client.list()).toEqual({ ok: true, value: { available: true, feeds: [connected.value] } });
    expect((JSON.parse(await store.exportData()) as { eventFeeds: DemoFeed[] }).eventFeeds.map((feed) => feed.id)).toEqual(["sample-nachtfalter"]);
    await store.deleteAccount();
    expect((JSON.parse(storage.data.get(STORAGE_KEY) ?? "{}") as { eventFeeds: unknown }).eventFeeds).toEqual({});
    expect(await client.list()).toEqual({ ok: true, value: { available: true, feeds: [] } });
  });

  it("connects an artist once: connecting it again replaces it", async () => {
    const { client, store, clock } = await demo();
    await client.connect("ticketmaster", "sample-nachtfalter");
    clock.now = new Date(NOW.getTime() + 10 * MINUTE);
    await client.connect("ticketmaster", "sample-mira-sonnfeld");
    await client.connect("ticketmaster", "sample-nachtfalter");
    expect(store.eventFeeds().map((feed) => [feed.id, feed.connectedAt])).toEqual([
      ["sample-nachtfalter", clock.now.toISOString()],
      ["sample-mira-sonnfeld", clock.now.toISOString()],
    ]);
  });

  it("never claims a connect that was not stored: a full storage, or none at all, is a refusal", async () => {
    const { client, store, storage } = await demo();
    storage.full = true;
    expect(await client.connect("ticketmaster", "sample-nachtfalter")).toEqual({ ok: false, error: "failed" });
    expect(store.eventFeeds()).toEqual([]);
    storage.full = false;
    // Storage that throws on every read and write: the store's own handling answers (nothing stored, nothing thrown).
    const throwing: StorageLike = {
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      removeItem: () => undefined,
    };
    const broken = createDemoFeedClient(new LocalAccountStore(() => throwing), () => NOW);
    expect(await broken.connect("ticketmaster", "sample-nachtfalter")).toEqual({ ok: false, error: "failed" });
    expect(await broken.list()).toEqual({ ok: true, value: { available: true, feeds: [] } });
    expect(await createDemoFeedClient(new LocalAccountStore(() => null), () => NOW).connect("ticketmaster", "sample-nachtfalter")).toEqual({ ok: false, error: "failed" });
  });

  it("refuses an artist it does not know, a malformed id, and a sixth artist", async () => {
    const { client } = await demo();
    expect(await client.connect("ticketmaster", "K8vZ917abc")).toEqual({ ok: false, error: "notFound" });
    expect(await client.connect("ticketmaster", "has space")).toEqual({ ok: false, error: "invalid" });
    const held: DemoFeed[] = Array.from({ length: FEEDS_PER_ACCOUNT }, (_, index) => ({
      provider: "ticketmaster",
      id: `other-${String(index)}`,
      name: `Other ${String(index)}`,
      url: null,
      connectedAt: NOW.toISOString(),
    }));
    let kept = held;
    const full: DemoFeedStore = {
      eventFeeds: () => kept,
      setEventFeeds: (next) => {
        kept = next;
      },
    };
    expect(await createDemoFeedClient(full, () => NOW).connect("ticketmaster", "sample-nachtfalter")).toEqual({ ok: false, error: "tooMany", max: FEEDS_PER_ACCOUNT });
    expect(kept).toBe(held);
  });

  it("leaves out entries a hand-edited demo store holds that are no connection", async () => {
    const odd = [{ provider: "eventim", id: "x", name: "X", url: null, connectedAt: "" }, { provider: "ticketmaster", id: "bad id" }, null] as unknown as DemoFeed[];
    const client = createDemoFeedClient({ eventFeeds: () => odd, setEventFeeds: () => undefined }, () => NOW);
    expect(await client.list()).toEqual({ ok: true, value: { available: true, feeds: [] } });
  });
});

describe("the demo feed client: update now", () => {
  it("answers tooSoon within five minutes of the last read, like the route", async () => {
    const { client, clock } = await demo();
    await client.connect("ticketmaster", "sample-nachtfalter");
    clock.now = new Date(NOW.getTime() + 2 * MINUTE);
    expect(await client.sync("ticketmaster", "sample-nachtfalter", "button")).toEqual({ ok: false, error: "tooSoon", retryAfter: 180 });
    expect(await client.sync("ticketmaster", "sample-nachtfalter", "open")).toEqual({ ok: false, error: "tooSoon", retryAfter: 180 });
  });

  it("moves one show's time on 'update now' and says so; a refresh on open only stamps the read", async () => {
    const { client, clock } = await demo();
    const connected = await client.connect("ticketmaster", "sample-nachtfalter");
    const before = connected.ok ? connected.value.items : [];
    clock.now = new Date(NOW.getTime() + 5 * MINUTE);
    const pressed = await client.sync("ticketmaster", "sample-nachtfalter", "button");
    expect(pressed.ok && pressed.value.changed).toBe(true);
    const after = pressed.ok ? pressed.value.feed.items : [];
    expect(after[0]?.time).not.toBe(before[0]?.time);
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(pressed.ok && pressed.value.feed.syncedAt).toBe(clock.now.toISOString());
    // The list shows the same: the move holds for the session.
    const listed = await client.list();
    expect(listed.ok && listed.value.feeds[0]?.items).toEqual(after);
    clock.now = new Date(clock.now.getTime() + 6 * MINUTE);
    const opened = await client.sync("ticketmaster", "sample-nachtfalter", "open");
    expect(opened.ok && opened.value.changed).toBe(false);
    expect(opened.ok && opened.value.feed.items).toEqual(after);
  });

  it("knows only connected artists", async () => {
    const { client } = await demo();
    expect(await client.sync("ticketmaster", "sample-nachtfalter", "button")).toEqual({ ok: false, error: "notFound" });
  });

  it("reads a feed connected in an earlier session as read at its connect", async () => {
    const { client, store } = await demo();
    store.setEventFeeds([{ provider: "ticketmaster", id: "sample-mira-sonnfeld", name: "Mira Sonnfeld", url: null, connectedAt: "2026-11-20T08:00:00.000Z" }]);
    const listed = await client.list();
    expect(listed.ok && listed.value.feeds[0]).toMatchObject({ id: "sample-mira-sonnfeld", syncedAt: "2026-11-20T08:00:00.000Z", status: "ok" });
    // Long ago: the refresh on open goes through at once.
    const opened = await client.sync("ticketmaster", "sample-mira-sonnfeld", "open");
    expect(opened.ok && opened.value.feed.syncedAt).toBe(NOW.toISOString());
  });
});

describe("the demo feed client: new shows (ADR 0104, follow-up)", () => {
  const DAY = 86_400_000;
  const show = (id: string, date: string): FeedShow => ({ id, date, city: "Kiel", venue: "Bühne Lichtung", url: `https://example.com/tickets/${id}`, status: "onsale" });
  const entry = (id: string, date: string, firstSeenAt: Date, atConnect: boolean): DemoSeenShow => ({ id, date, firstSeenAt: firstSeenAt.toISOString(), atConnect });

  it("records the tour as seen at the connect, and never marks a sample show new, however long the demo runs", async () => {
    const { client, store, clock } = await demo();
    const connected = await client.connect("ticketmaster", "sample-nachtfalter");
    expect(connected.ok && connected.value.fresh).toEqual([]);
    for (const days of [1, 6, 12, 40]) {
      clock.now = new Date(NOW.getTime() + days * DAY);
      for (const reason of ["button", "open"] as const) {
        const read = await client.sync("ticketmaster", "sample-nachtfalter", reason);
        expect(read.ok && read.value.feed.fresh).toEqual([]);
        clock.now = new Date(clock.now.getTime() + 6 * MINUTE);
      }
      const listed = await client.list();
      expect(listed.ok && listed.value.feeds[0]?.fresh).toEqual([]);
    }
    // The sample's ids never change, only its dates follow the clock: every entry is still the connect's, dated as listed.
    const [feed] = store.eventFeeds();
    const listed = sampleShows("sample-nachtfalter", clock.now);
    expect(feed?.seen).toEqual(listed.map((item) => ({ id: item.id, date: item.date, firstSeenAt: NOW.toISOString(), atConnect: true })));
  });

  it("marks a show a read after the connect listed first, for FRESH_DAYS, in the order of the shows", async () => {
    const { client, store, clock } = await demo();
    await client.connect("ticketmaster", "sample-mira-sonnfeld");
    const [feed] = store.eventFeeds();
    if (!feed) throw new Error("the connect stored the feed");
    const tour = sampleShows("sample-mira-sonnfeld", NOW);
    // As if the sample had listed its 2nd and 4th show only after the connect, two days ago.
    const twoDaysAgo = new Date(NOW.getTime() - 2 * DAY);
    const seen = (feed.seen ?? []).map((item) => (item.id === tour[1]?.id || item.id === tour[3]?.id ? { ...item, firstSeenAt: twoDaysAgo.toISOString(), atConnect: false } : item));
    store.setEventFeeds([{ ...feed, seen }]);
    const listed = await client.list();
    expect(listed.ok && listed.value.feeds[0]?.fresh).toEqual([tour[1]?.id, tour[3]?.id]);
    // Five days later they are a week old: no longer new.
    clock.now = new Date(NOW.getTime() + 5 * DAY + 1);
    const later = await client.list();
    expect(later.ok && later.value.feeds[0]?.fresh).toEqual([]);
  });

  it("reads an entry from before the list was kept as all seen at the connect, and records it so at the next read", async () => {
    const { client, store, clock } = await demo();
    store.setEventFeeds([{ provider: "ticketmaster", id: "sample-kollektiv-ostwind", name: "Kollektiv Ostwind", url: null, connectedAt: "2026-11-20T08:00:00.000Z" }]);
    const listed = await client.list();
    expect(listed.ok && listed.value.feeds[0]?.fresh).toEqual([]);
    const opened = await client.sync("ticketmaster", "sample-kollektiv-ostwind", "open");
    expect(opened.ok && opened.value.feed.fresh).toEqual([]);
    expect(store.eventFeeds()[0]?.seen?.map((item) => [item.id, item.atConnect, item.firstSeenAt])).toEqual(
      sampleShows("sample-kollektiv-ostwind", clock.now).map((item) => [item.id, true, NOW.toISOString()]),
    );
  });

  it("writes nothing when a read changes nothing it keeps", async () => {
    const { client, store, clock } = await demo();
    await client.connect("ticketmaster", "sample-nachtfalter");
    let writes = 0;
    const counting = createDemoFeedClient(
      {
        eventFeeds: () => store.eventFeeds(),
        setEventFeeds: (next) => {
          writes += 1;
          store.setEventFeeds(next);
        },
      },
      () => clock.now,
    );
    clock.now = new Date(NOW.getTime() + 10 * MINUTE);
    expect((await counting.sync("ticketmaster", "sample-nachtfalter", "button")).ok).toBe(true);
    expect(writes).toBe(0);
    // A day on, the listed dates move: the record follows them once.
    clock.now = new Date(NOW.getTime() + DAY);
    expect((await counting.sync("ticketmaster", "sample-nachtfalter", "open")).ok).toBe(true);
    expect(writes).toBe(1);
  });

  it("leaves out entries of a hand-edited list it cannot use", () => {
    const feed = {
      provider: "ticketmaster",
      id: "sample-nachtfalter",
      name: "Nachtfalter",
      url: null,
      connectedAt: NOW.toISOString(),
      seen: [entry("ok-1", "2026-12-10", NOW, false), { id: "bad id", date: "2026-12-10", firstSeenAt: NOW.toISOString(), atConnect: false }, { id: "x2", date: "soon", firstSeenAt: NOW.toISOString(), atConnect: false }, { id: "x3", date: "2026-12-10", firstSeenAt: "yesterday", atConnect: false }, { id: "x4", date: "2026-12-10", firstSeenAt: NOW.toISOString(), atConnect: "no" }, null],
    } as unknown as DemoFeed;
    expect(seenOf(feed)).toEqual([entry("ok-1", "2026-12-10", NOW, false)]);
    expect(seenOf({ ...feed, seen: undefined })).toBeUndefined();
    expect(seenOf({ ...feed, seen: "all" } as unknown as DemoFeed)).toBeUndefined();
  });

  describe("noteSeen", () => {
    const earlier = new Date(NOW.getTime() - 3 * DAY);

    it("adds an id never listed, first seen now, at the connect or not", () => {
      expect(noteSeen([], [show("a1", "2026-12-20")], NOW, true)).toEqual([entry("a1", "2026-12-20", NOW, true)]);
      expect(noteSeen([entry("a1", "2026-12-20", earlier, true)], [show("a1", "2026-12-20"), show("a2", "2026-12-24")], NOW, false)).toEqual([
        entry("a1", "2026-12-20", earlier, true),
        entry("a2", "2026-12-24", NOW, false),
      ]);
    });

    it("keeps an id listed before as it was, only its date follows the listing", () => {
      expect(noteSeen([entry("a1", "2026-12-20", earlier, false)], [show("a1", "2026-12-28")], NOW, true)).toEqual([entry("a1", "2026-12-28", earlier, false)]);
    });

    it("keeps an id the read no longer lists until its date has passed, as the sweep does", () => {
      const seen = [entry("gone", "2026-12-01", earlier, false), entry("yday", "2026-12-02", earlier, false), entry("today", "2026-12-03", earlier, true), entry("later", "2026-12-30", earlier, false)];
      expect(noteSeen(seen, [], NOW, false).map((item) => item.id)).toEqual(["yday", "today", "later"]);
      // A show whose old date passed but that is listed again (moved) is kept, with its new date: never new again.
      expect(noteSeen([entry("moved", "2026-11-30", earlier, true)], [show("moved", "2027-01-15")], NOW, false)).toEqual([entry("moved", "2027-01-15", earlier, true)]);
    });

    it("lists each id once", () => {
      expect(noteSeen([], [show("a1", "2026-12-20"), show("a1", "2026-12-21")], NOW, false)).toEqual([entry("a1", "2026-12-21", NOW, false)]);
    });
  });

  describe("freshIn", () => {
    it("answers the listed ids first seen after the connect in the last FRESH_DAYS, in the order of the shows", () => {
      const edge = new Date(NOW.getTime() - FRESH_DAYS * DAY);
      const seen = [
        entry("b", "2026-12-20", NOW, false),
        entry("a", "2026-12-10", edge, false),
        entry("old", "2026-12-11", new Date(edge.getTime() - 1), false),
        entry("connect", "2026-12-12", NOW, true),
        entry("unlisted", "2026-12-13", NOW, false),
      ];
      const items = [show("a", "2026-12-10"), show("old", "2026-12-11"), show("connect", "2026-12-12"), show("b", "2026-12-20")];
      expect(freshIn(seen, items, NOW)).toEqual(["a", "b"]);
      expect(freshIn([], items, NOW)).toEqual([]);
    });
  });
});
