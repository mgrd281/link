import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handle, requests } from "../../../../e2e/mocks/ticketmaster.handler.mjs";

import { readShows, type FeedProvider } from "./provider";
import { createTicketmaster } from "./ticketmaster";
import { FeedUnavailable } from "./unavailable";

/**
 * The Discovery API client (ADR 0104) against the local stand-in the real-mode e2e suite uses
 * (e2e/mocks/ticketmaster.handler.mjs), on an ephemeral loopback port: the stand-in answers in the shapes the client
 * reads, its artists follow a test's tag, and its controls act on one artist only. Nothing here leaves the machine.
 */

const KEY = "tm-local-test";
const TAG = "0123456789abcdef";
const OTHER = "fedcba9876543210";
const signal = new AbortController().signal;

interface Recorded {
  path: string;
  query: Record<string, string>;
}

let server: Server;
let origin = "";
let tm: FeedProvider;

const control = (path: string, body?: unknown) =>
  fetch(`${origin}/__tm/${path}`, body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) }).then(async (response) => ({
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  }));
const callsOf = async (id: string) => (await control(`${id}/calls`)).body.count;
/** YYYY-MM-DD, `days` from now (UTC), as the stand-in dates its shows. */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  server = createServer((req, res) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  tm = createTicketmaster({ base: `${origin}/discovery/v2`, key: KEY, fetch: (input, init) => fetch(input, init) });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  requests.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("the Ticketmaster stand-in", () => {
  it("refuses a request without the test key, as the API does (401 → unauthorized)", async () => {
    const stranger = createTicketmaster({ base: `${origin}/discovery/v2`, key: "not-the-key", fetch: (input, init) => fetch(input, init) });
    await expect(stranger.search(`Nachtfalter ${TAG}`, { signal })).rejects.toEqual(new FeedUnavailable("unauthorized"));
  });

  it("finds a tag's six artists, and with a name beside the tag only that one", async () => {
    const all = await tm.search(TAG, { signal });
    expect(all.map((artist) => artist.id)).toEqual(["a", "b", "c", "d", "e", "f"].map((letter) => `tm${TAG}${letter}`));
    const one = await tm.search(`Nachtfalter ${TAG}`, { signal });
    expect(one).toEqual([
      { provider: "ticketmaster", id: `tm${TAG}a`, name: `Nachtfalter ${TAG}`, url: "https://www.ticketmaster.de/artist/nachtfalter-tickets/400100", genre: "Rock", upcoming: 7 },
    ]);
    // Another test's tag finds only its own; no tag, only the fixed artists; the search went out as the client sends it.
    expect((await tm.search(`Nachtfalter ${OTHER}`, { signal })).map((artist) => artist.id)).toEqual([`tm${OTHER}a`]);
    expect((await tm.search("Sonnfeld", { signal })).map((artist) => artist.name)).toEqual(["Mira Sonnfeld"]);
    expect(await tm.search("Niemand", { signal })).toEqual([]);
    expect((requests as Recorded[]).at(-1)).toEqual({ path: "/attractions.json", query: { keyword: "Niemand", size: "10", locale: "*", sort: "relevance,desc", apikey: KEY } });
  });

  it("answers an artist's shows as the app keeps them: four, none cancelled, on another host or ended", async () => {
    const id = `tm${TAG}b`;
    expect(await tm.artist(id, { signal })).toMatchObject({ id, name: `Mondkapelle ${TAG}` });
    expect(await tm.artist(`tm${TAG}z`, { signal })).toBeNull();
    const shows = await tm.shows(id, { now: new Date(), signal });
    expect(shows?.items.map((show) => [show.date, show.time, show.city])).toEqual([
      [day(5), "20:00", "Hamburg"],
      [day(12), "15:00", "Wien"],
      [day(12), "20:00", "Wien"],
      [day(40), "19:30", "Zürich"],
    ]);
    // The name only repeats the artist's, so the page shows the city; every link stays on Ticketmaster.
    expect(shows?.items.every((show) => show.name === undefined && show.url.startsWith("https://www.ticketmaster.de/event/"))).toBe(true);
    expect(shows?.total).toBe(7);
    // Its lookup and its events; the unknown id counts for itself.
    expect(await callsOf(id)).toBe(2);
  });

  it("dates a show in the zone a test names, so the app drops it when its day has ended at the venue", async () => {
    const id = `tm${TAG}e`;
    // Ten hours ago's UTC date: over in Kiritimati (UTC+14) since 10:00 UTC on that date, never over in Pago Pago (UTC−11).
    const shows = [
      { days: -10 / 24, time: "", city: "Kiritimati", venue: "Lagunenbühne", country: "KI", timezone: "Pacific/Kiritimati" },
      { days: -10 / 24, time: "", city: "Pago Pago", venue: "Hafenhalle", country: "AS", timezone: "Pacific/Pago_Pago" },
      { days: 5, city: "Hamburg", venue: "Halle am Fluss" },
    ];
    expect((await control(`${id}/shows`, shows)).status).toBe(200);
    const items = (await tm.shows(id, { now: new Date(), signal }))?.items ?? [];
    expect(items.map((show) => [show.date, show.city, show.timezone])).toEqual([
      [day(-10 / 24), "Pago Pago", "Pacific/Pago_Pago"],
      [day(5), "Hamburg", "Europe/Berlin"],
    ]);
    expect((await control(`${id}/shows`, [{ days: 1, city: "Bremen", timezone: 1 }])).status).toBe(400);
  });

  it("passes on the provider's offsale and rescheduled, drops a cancelled show, and keeps every show on sale (ADR 0104, follow-up)", async () => {
    // Funkenflug: the one artist of the tag no other case here touches.
    const id = `tm${TAG}f`;
    const shows = [
      { days: 6, city: "Hamburg", venue: "Halle am Fluss", status: "onsale" },
      { days: 8, city: "Bremen", venue: "Kino Mondsichel", status: "offsale" },
      { days: 10, city: "Kiel", venue: "Speicher Nordlicht", status: "rescheduled" },
      { days: 12, city: "Köln", venue: "Remise Funkenflug", status: "cancelled" },
    ];
    expect((await control(`${id}/shows`, shows)).status).toBe(200);
    const items = (await tm.shows(id, { now: new Date(), signal }))?.items ?? [];
    expect(items.map((show) => [show.date, show.city, show.status, show.providerStatus ?? null])).toEqual([
      [day(6), "Hamburg", "onsale", null],
      [day(8), "Bremen", "onsale", "offsale"],
      [day(10), "Kiel", "onsale", "rescheduled"],
    ]);
    // Every kept show still links to the provider's page.
    expect(items.every((show) => show.url === `https://www.ticketmaster.de/event/${id}-e${String(items.indexOf(show) + 1)}`)).toBe(true);
    expect(items[0]).not.toHaveProperty("providerStatus");
  });

  it("replaces one artist's shows and fails one artist's next answers, leaving the others alone", async () => {
    const id = `tm${TAG}c`;
    const other = `tm${TAG}d`;
    expect((await control(`${id}/shows`, [{ days: 7, city: "Bremen", venue: "Kino Mondsichel" }])).status).toBe(200);
    expect((await tm.shows(id, { now: new Date(), signal }))?.items.map((show) => [show.date, show.city])).toEqual([[day(7), "Bremen"]]);
    expect((await tm.shows(other, { now: new Date(), signal }))?.items).toHaveLength(4);

    expect((await control(`${id}/fail`, { status: 500, count: 2 })).status).toBe(200);
    await expect(tm.shows(id, { now: new Date(), signal })).rejects.toEqual(new FeedUnavailable("upstream"));
    await expect(tm.artist(id, { signal })).rejects.toEqual(new FeedUnavailable("upstream"));
    expect((await tm.shows(other, { now: new Date(), signal }))?.items).toHaveLength(4);
    expect((await tm.shows(id, { now: new Date(), signal }))?.items).toHaveLength(1);

    // 404: the API no longer knows the artist. As the API, its events are an empty page and only the lookup is 404,
    // so the job tells "gone" from "no shows now" only by asking about the artist (readShows).
    await control(`${id}/fail`, { status: 404, count: 1 });
    expect(await tm.shows(id, { now: new Date(), signal })).toEqual({ items: [], total: 0 });
    expect(await tm.artist(id, { signal })).toBeNull();
    expect((await tm.artist(id, { signal }))?.id).toBe(id);
    await control(`${id}/fail`, { status: 404, count: 1 });
    let asked = 0;
    const more = () => {
      asked += 1;
      return Promise.resolve(true);
    };
    expect(await readShows(tm, id, { now: new Date(), signal }, more)).toBeNull();
    expect(asked).toBe(1);
    // Used up by that lookup: the artist's shows are back, and nobody asks about the artist.
    expect((await readShows(tm, id, { now: new Date(), signal }, more))?.items).toHaveLength(1);
    expect(asked).toBe(1);
    expect((await control(`${id}/fail`, { status: 200, count: 1 })).status).toBe(400);
  });
});
