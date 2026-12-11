import type { FeedShow } from "@linkyo/blocks/event-feeds";

import type { FeedArtist, FeedState } from "@/features/event-feeds/types";

/**
 * The demo's sample provider (ADR 0104, spec §12.3): three fictional artists and their shows, so the tour-dates panel
 * works in the demo without any request. Everything is made up: the names, the venues, and every address is on
 * example.com. The shows are derived from the clock (the first five days ahead, then every 9 to 13 days), so they never
 * end; "update now" moves one show's time (`revision`), so a refresh visibly changes something.
 */

/** One stop of a sample tour: the days since the stop before (the first counts from today), and the place. */
interface SampleStop {
  gap: number;
  city: string;
  venue: string;
  country: "DE" | "AT" | "CH";
  time: string;
}

export interface SampleArtist extends FeedArtist {
  provider: "ticketmaster";
  url: string;
  tour: readonly SampleStop[];
}

const ZONES = { DE: "Europe/Berlin", AT: "Europe/Vienna", CH: "Europe/Zurich" } as const;

/** The artist's sample address (example.com only). */
const artistUrl = (slug: string): string => `https://example.com/artists/${slug}`;

function artist(id: string, name: string, genre: string, tour: readonly SampleStop[]): SampleArtist {
  const slug = id.replace(/^sample-/, "");
  return { provider: "ticketmaster", id, name, url: artistUrl(slug), genre, upcoming: tour.length, tour };
}

/** The three sample artists. The genre is the provider's own word, shown as given (as Ticketmaster's would be). */
export const SAMPLE_ARTISTS: readonly SampleArtist[] = [
  artist("sample-nachtfalter", "Nachtfalter", "Musik", [
    { gap: 5, city: "Hamburg", venue: "Halle am Fluss", country: "DE", time: "20:00" },
    { gap: 9, city: "Leipzig", venue: "Speicher Nordlicht", country: "DE", time: "20:00" },
    { gap: 11, city: "Wien", venue: "Saal Morgenrot", country: "AT", time: "19:30" },
    { gap: 13, city: "Zürich", venue: "Studio Weststrand", country: "CH", time: "20:00" },
    { gap: 10, city: "Köln", venue: "Remise Funkenflug", country: "DE", time: "20:30" },
    { gap: 12, city: "Graz", venue: "Bühne Lichtung", country: "AT", time: "20:00" },
    { gap: 9, city: "Basel", venue: "Halle Silberdistel", country: "CH", time: "19:30" },
  ]),
  artist("sample-mira-sonnfeld", "Mira Sonnfeld", "Comedy", [
    { gap: 5, city: "Graz", venue: "Kino Mondsichel", country: "AT", time: "19:30" },
    { gap: 12, city: "München", venue: "Saal Morgenrot", country: "DE", time: "20:00" },
    { gap: 10, city: "Bern", venue: "Studio Weststrand", country: "CH", time: "20:00" },
    { gap: 13, city: "Dresden", venue: "Bühne Lichtung", country: "DE", time: "19:30" },
    { gap: 9, city: "Linz", venue: "Halle am Fluss", country: "AT", time: "20:00" },
  ]),
  artist("sample-kollektiv-ostwind", "Kollektiv Ostwind", "Musik", [
    { gap: 5, city: "Berlin", venue: "Speicher Nordlicht", country: "DE", time: "21:00" },
    { gap: 11, city: "Salzburg", venue: "Remise Funkenflug", country: "AT", time: "20:00" },
    { gap: 9, city: "Luzern", venue: "Halle Silberdistel", country: "CH", time: "20:00" },
    { gap: 12, city: "Bremen", venue: "Kino Mondsichel", country: "DE", time: "20:30" },
  ]),
];

/** The sample artist with this id, if any. */
export const sampleArtist = (id: string): SampleArtist | undefined => SAMPLE_ARTISTS.find((candidate) => candidate.id === id);

const DAY_MS = 86_400_000;

/** Today's UTC day plus `days`, as YYYY-MM-DD. */
function dayAfter(now: Date, days: number): string {
  const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** The first show's times, one step further on every "update now". */
const FIRST_TIMES = ["20:00", "20:30", "21:00", "19:30"] as const;

/**
 * A sample artist's shows at `now` (none for an id that is no sample artist): the first five days ahead, then every
 * 9 to 13 days, so none has ended at any `now`. The same `now` (to the UTC day) and `revision` give the same shows;
 * each `revision` moves the first show's time on by one step.
 */
export function sampleShows(artistId: string, now: Date, revision = 0): FeedShow[] {
  const found = sampleArtist(artistId);
  if (!found) return [];
  const slug = found.id.replace(/^sample-/, "");
  let days = 0;
  return found.tour.map((stop, index) => {
    days += stop.gap;
    const step = FIRST_TIMES.indexOf(stop.time as (typeof FIRST_TIMES)[number]);
    const time = index === 0 && revision > 0 ? FIRST_TIMES[((step < 0 ? 0 : step) + revision) % FIRST_TIMES.length] : stop.time;
    return {
      id: `${found.id}-${String(index + 1)}`,
      date: dayAfter(now, days),
      time,
      timezone: ZONES[stop.country],
      city: stop.city,
      venue: stop.venue,
      country: stop.country,
      url: `https://example.com/tickets/${slug}/${String(index + 1)}`,
      // A provider's show is always on sale here: Linkyo never claims what is left (ADR 0104, spec §14 D4).
      status: "onsale",
    };
  });
}

/**
 * A sample artist's feed as the dashboard reads a real one: its shows at `now`, read just now. An id that is no sample
 * artist (a demo store edited by hand) reads as a feed the provider no longer knows.
 */
export function sampleFeed(artistId: string, now: Date, revision = 0): FeedState {
  const found = sampleArtist(artistId);
  if (!found) return { provider: "ticketmaster", id: artistId, name: artistId, url: null, items: [], total: null, status: "gone", lastError: "notFound", syncedAt: null, fresh: [] };
  const items = sampleShows(artistId, now, revision);
  // No show is new here: the demo client works that out from what the feed has listed before (`demo-client.ts`).
  return { provider: found.provider, id: found.id, name: found.name, url: found.url, items, total: items.length, status: "ok", lastError: null, syncedAt: now.toISOString(), fresh: [] };
}
