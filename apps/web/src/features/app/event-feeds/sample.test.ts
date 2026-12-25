import { feedShowSchema } from "@linkyo/blocks";
import { feedShowEnded } from "@linkyo/blocks/event-feeds";
import { EVENT_FEED_ID } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { SAMPLE_ARTISTS, sampleArtist, sampleFeed, sampleShows } from "./sample";

const DAY = 86_400_000;
const NOW = new Date("2026-12-03T10:00:00.000Z");
const daysBetween = (a: string, b: string): number => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY;

/** Every 7 hours and 13 minutes over two years, and the edges of a UTC day, a leap day and the clock changes. */
const MOMENTS: Date[] = [
  ...Array.from({ length: 2_500 }, (_, index) => new Date(Date.UTC(2026, 0, 1) + index * (7 * 3_600_000 + 13 * 60_000))),
  new Date("2026-12-31T23:59:59.999Z"),
  new Date("2027-01-01T00:00:00.000Z"),
  new Date("2028-02-29T12:00:00.000Z"),
  new Date("2027-03-28T01:30:00.000Z"),
  new Date("2027-10-31T00:59:59.999Z"),
];

describe("the demo's sample provider (ADR 0104, spec §12.3)", () => {
  it("has three fictional artists with 4 to 9 shows each, on example.com only", () => {
    expect(SAMPLE_ARTISTS.map((artist) => artist.name)).toEqual(["Nachtfalter", "Mira Sonnfeld", "Kollektiv Ostwind"]);
    for (const artist of SAMPLE_ARTISTS) {
      expect(artist.id).toMatch(EVENT_FEED_ID);
      expect(artist.id).toMatch(/^sample-/);
      expect(new URL(artist.url).hostname).toBe("example.com");
      const shows = sampleShows(artist.id, NOW);
      expect(shows.length).toBeGreaterThanOrEqual(4);
      expect(shows.length).toBeLessThanOrEqual(9);
      expect(artist.upcoming).toBe(shows.length);
      for (const show of shows) {
        expect(new URL(show.url).hostname).toBe("example.com");
        expect(show.url).toMatch(/^https:\/\/example\.com\/tickets\/[a-z-]+\/\d+$/);
        expect(show.id).toMatch(EVENT_FEED_ID);
        // Every show is one a provider could hand over: it passes the stored shape.
        expect(feedShowSchema.safeParse(show).success).toBe(true);
        // On sale, as every synced show is: the demo never shows "few left" or "sold out" under a provider's name.
        expect(show.status).toBe("onsale");
        // No provider's word either: the demo never says "not on sale" or "rescheduled" (ADR 0104, follow-up "An offsale state").
        expect(show).not.toHaveProperty("providerStatus");
      }
      // Nor after "update now".
      for (const revision of [1, 2, 5]) for (const later of sampleShows(artist.id, NOW, revision)) expect(later).not.toHaveProperty("providerStatus");
    }
  });

  it("uses only its own made-up venues", () => {
    const venues = new Set(SAMPLE_ARTISTS.flatMap((artist) => sampleShows(artist.id, NOW).map((show) => show.venue)));
    expect([...venues].sort()).toEqual(
      ["Bühne Lichtung", "Halle Silberdistel", "Halle am Fluss", "Kino Mondsichel", "Remise Funkenflug", "Saal Morgenrot", "Speicher Nordlicht", "Studio Weststrand"].sort(),
    );
  });

  it("starts five days ahead and then every 9 to 13 days, in date order", () => {
    for (const artist of SAMPLE_ARTISTS) {
      const shows = sampleShows(artist.id, NOW);
      expect(shows[0]?.date).toBe("2026-12-08");
      for (let index = 1; index < shows.length; index += 1) {
        const gap = daysBetween(shows[index - 1]?.date ?? "", shows[index]?.date ?? "");
        expect(gap).toBeGreaterThanOrEqual(9);
        expect(gap).toBeLessThanOrEqual(13);
      }
    }
  });

  it("never has an ended show, at any moment (by the synced shows' rule: the end of the day at the venue)", () => {
    for (const now of MOMENTS) {
      for (const artist of SAMPLE_ARTISTS) {
        for (const show of sampleShows(artist.id, now)) expect(feedShowEnded(show, now), `${artist.id} ${show.date} at ${now.toISOString()}`).toBe(false);
      }
    }
  });

  it("is the same for the same moment, and for any moment of the same UTC day", () => {
    for (const artist of SAMPLE_ARTISTS) {
      expect(sampleShows(artist.id, new Date(NOW))).toEqual(sampleShows(artist.id, NOW));
      expect(sampleShows(artist.id, new Date("2026-12-03T00:00:00.000Z"))).toEqual(sampleShows(artist.id, new Date("2026-12-03T23:59:59.999Z")));
      expect(sampleFeed(artist.id, NOW)).toEqual(sampleFeed(artist.id, new Date(NOW)));
    }
    expect(sampleShows("sample-nachtfalter", new Date("2026-12-04T00:00:00.000Z"))[0]?.date).toBe("2026-12-09");
  });

  it("moves only the first show's time on each update, the same way every time", () => {
    const before = sampleShows("sample-nachtfalter", NOW);
    const after = sampleShows("sample-nachtfalter", NOW, 1);
    expect(after[0]?.time).not.toBe(before[0]?.time);
    expect(after.slice(1)).toEqual(before.slice(1));
    expect({ ...after[0], time: before[0]?.time }).toEqual(before[0]);
    expect(sampleShows("sample-nachtfalter", NOW, 1)).toEqual(after);
    expect(sampleShows("sample-nachtfalter", NOW, 4)).toEqual(before);
  });

  it("reads as a feed the dashboard knows: read now, every show counted", () => {
    const feed = sampleFeed("sample-mira-sonnfeld", NOW);
    expect(feed).toMatchObject({ provider: "ticketmaster", id: "sample-mira-sonnfeld", name: "Mira Sonnfeld", status: "ok", lastError: null, syncedAt: NOW.toISOString() });
    expect(feed.total).toBe(feed.items.length);
    expect(feed.url).toBe(sampleArtist("sample-mira-sonnfeld")?.url);
  });

  it("knows no other artist: no shows, and a feed the provider no longer knows", () => {
    expect(sampleArtist("K8vZ917abc")).toBeUndefined();
    expect(sampleShows("K8vZ917abc", NOW)).toEqual([]);
    expect(sampleFeed("K8vZ917abc", NOW)).toMatchObject({ id: "K8vZ917abc", items: [], status: "gone", lastError: "notFound", syncedAt: null });
  });
});
