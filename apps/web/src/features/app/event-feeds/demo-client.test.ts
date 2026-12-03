import { describe, expect, it } from "vitest";

import { LocalAccountStore, STORAGE_KEY, type DemoFeed, type StorageLike } from "@/features/account/local-store";
import type { CodeRequest } from "@/features/account/types";
import { FEEDS_PER_ACCOUNT } from "@/features/event-feeds/limits";

import { createDemoFeedClient, type DemoFeedStore } from "./demo-client";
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
    expect(store.eventFeeds()).toEqual([{ provider: "ticketmaster", id: "sample-nachtfalter", name: "Nachtfalter", url: "https://example.com/artists/nachtfalter", connectedAt: NOW.toISOString() }]);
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
