import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UPSTREAM_TIMEOUT_MS } from "../limits";
import type { FeedArtist } from "../types";

import { FeedUnavailable, providerFor } from "./provider";
import { createTicketmaster, feedHash, foldName, normalizeArtist, normalizeShows, TICKET_LINK_HOSTS } from "./ticketmaster";

/**
 * The Discovery API client (ADR 0104, spec §5.2). `fetch` is a stub in every test (the global one throws), the
 * fixtures are written by hand with fictional data, and nothing here reaches app.ticketmaster.com.
 */

const BASE = "http://127.0.0.1:55301/discovery/v2";
const KEY = "tm-secret-key-123";
const NOW = new Date("2027-03-01T12:00:00.789Z");
const signal = new AbortController().signal;

const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(import.meta.dirname, "__fixtures__", name), "utf8"));

interface Call {
  url: URL;
  init: RequestInit;
}

let calls: Call[] = [];
let warnings: unknown[][] = [];

/** A fetch stub that records each request and answers with `answer(url)`. */
function stub(answer: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  return (input: URL, init: RequestInit) => {
    calls.push({ url: input, init });
    return Promise.resolve(answer(input, init));
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const client = (answer: (url: URL, init: RequestInit) => Response | Promise<Response>) => createTicketmaster({ base: BASE, key: KEY, fetch: stub(answer) });

beforeEach(() => {
  calls = [];
  warnings = [];
  vi.stubGlobal("fetch", () => {
    throw new Error("a test reached the global fetch");
  });
  vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
    warnings.push(args);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NACHTFALTER: FeedArtist = {
  provider: "ticketmaster",
  id: "K8vZ9Tf0001",
  name: "Nachtfalter",
  url: "https://www.ticketmaster.com/nachtfalter-tickets/artist/1000001",
  genre: "Rock",
  upcoming: 12,
};
const ARTIST_URL = NACHTFALTER.url ?? "";

describe("search", () => {
  it("asks for at most 10 artists by relevance, in every locale, with the key", async () => {
    await client(() => json(fixture("attractions.json"))).search("Nachtfalter", { signal });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(`${call?.url.origin ?? ""}${call?.url.pathname ?? ""}`).toBe(`${BASE}/attractions.json`);
    expect(Object.fromEntries(call?.url.searchParams ?? [])).toEqual({ keyword: "Nachtfalter", size: "10", locale: "*", sort: "relevance,desc", apikey: KEY });
  });

  it("sends no cookie and no header but Accept, never cached, never redirected", async () => {
    await client(() => json(fixture("attractions.json"))).search("Nachtfalter", { signal });
    const init = calls[0]?.init;
    expect(init).toMatchObject({ method: "GET", cache: "no-store", redirect: "error", credentials: "omit", headers: { Accept: "application/json" } });
    expect(Object.keys(init?.headers ?? {})).toEqual(["Accept"]);
  });

  it("rebuilds each artist: an id we can store, a clean name, an https ticket address, the genre word and the count", async () => {
    expect(await client(() => json(fixture("attractions.json"))).search("Nachtfalter", { signal })).toEqual([
      NACHTFALTER,
      // "Undefined" genre: the segment's word instead.
      { provider: "ticketmaster", id: "K8vZ9Tf0002", name: "Nachtfalter Tribute Band", url: "https://www.ticketmaster.de/artist/nachtfalter-tribute-band-tickets/1000002", genre: "Music", upcoming: 3 },
      // Control and bidi characters out, whitespace collapsed; http is no address; both words "Undefined"; no _total.
      { provider: "ticketmaster", id: "K8vZ9Tf0003", name: "Nachtfalter Kinder chor", url: null, genre: null, upcoming: null },
      // A page on another host is no address. (The id with a space and the artist without a name are left out.)
      { provider: "ticketmaster", id: "K8vZ9Tf0005", name: "Mondfalter", url: null, genre: "Comedy", upcoming: 2 },
    ]);
  });

  it("answers no artist for a 404 or an answer without attractions, and keeps each id once", async () => {
    expect(await client(() => new Response("", { status: 404 })).search("Nachtfalter", { signal })).toEqual([]);
    expect(await client(() => json({ page: { totalElements: 0 } })).search("Nachtfalter", { signal })).toEqual([]);
    const twice = { _embedded: { attractions: [fixture("attraction.json"), fixture("attraction.json")] } };
    expect(await client(() => json(twice)).search("Nachtfalter", { signal })).toEqual([NACHTFALTER]);
  });

  it("cuts long names and genres to their limits", () => {
    const long = normalizeArtist({ id: "K8vLong", name: "N".repeat(130), classifications: [{ genre: { name: "G".repeat(50) } }] });
    expect(long?.name).toHaveLength(120);
    expect(long?.genre).toHaveLength(40);
    // Never half a surrogate pair at the cut.
    expect(normalizeArtist({ id: "K8vLong", name: `${"N".repeat(119)}🦋` })?.name).toBe("N".repeat(119));
    for (const raw of [null, [], "K8vZ9Tf0001", { id: "K8vZ9Tf0001" }, { id: "K8vZ9Tf0001", name: " \t " }, { id: 7, name: "Seven" }]) expect(normalizeArtist(raw)).toBeNull();
  });
});

describe("artist", () => {
  it("reads one attraction by id", async () => {
    const tm = client(() => json(fixture("attraction.json")));
    expect(await tm.artist("K8vZ9Tf0001", { signal })).toEqual(NACHTFALTER);
    expect(`${calls[0]?.url.pathname ?? ""}?${calls[0]?.url.searchParams.toString() ?? ""}`).toBe(`/discovery/v2/attractions/K8vZ9Tf0001.json?locale=*&apikey=${KEY}`);
  });

  it("answers null for a 404, another artist's answer, and an id we would not store (without asking)", async () => {
    expect(await client(() => new Response("", { status: 404 })).artist("K8vZ9Tf0001", { signal })).toBeNull();
    expect(await client(() => json(fixture("attraction.json"))).artist("K8vZ9Tf0002", { signal })).toBeNull();
    calls = [];
    const tm = client(() => json(fixture("attraction.json")));
    expect(await tm.artist("../events", { signal })).toBeNull();
    expect(await tm.artist("", { signal })).toBeNull();
    expect(calls).toEqual([]);
  });
});

/** The fixture's events at NOW, after every rule (§5.2), in date and time order. */
const EXPECTED_SHOWS: FeedShow[] = [
  // Time TBA (no time); the name only repeats the artist's (left out).
  { id: "Z7Tf00002", date: "2027-03-05", timezone: "Europe/Vienna", city: "Wien", venue: "Saal Morgenrot", country: "AT", url: "https://www.ticketmaster.at/event/nachtfalter-wien-tickets/900002", status: "onsale" },
  // No specific time; a time zone and a country code we cannot use are left out; a Live Nation address is a ticket address.
  { id: "Z7Tf00014", date: "2027-03-08", name: "Nachtfalter im Park", city: "Graz", venue: "Stadtpark", url: "https://www.livenation.de/event/nachtfalter-im-park/900014", status: "onsale" },
  // The first of two events with one id.
  {
    id: "Z7Tf00001",
    date: "2027-03-12",
    time: "20:00",
    timezone: "Europe/Berlin",
    name: "Nachtfalter – Live 2027",
    city: "Leipzig",
    venue: "Halle am Fluss",
    country: "DE",
    url: "https://www.ticketmaster.de/event/nachtfalter-live-2027-leipzig-tickets/900001",
    status: "onsale",
  },
  // A ticket address on another host: the artist's page instead. "offsale" stays on sale with the provider's word kept
  // (ADR 0104, follow-up "An offsale state": the page links to it without promising tickets).
  {
    id: "Z7Tf00006",
    date: "2027-03-20",
    time: "21:00",
    timezone: "Europe/Zurich",
    name: "Nachtfalter – Seebühne",
    city: "Zürich",
    venue: "Seebühne",
    country: "CH",
    url: ARTIST_URL,
    status: "onsale",
    providerStatus: "offsale",
  },
  // Two shows on one day in one city, with their own ids: both, by time.
  {
    id: "Z7Tf00011",
    date: "2027-03-25",
    time: "15:00",
    timezone: "Europe/Berlin",
    name: "Nachtfalter – Matinee",
    city: "Hamburg",
    venue: "Hafenbühne",
    country: "DE",
    url: "https://www.ticketmaster.de/event/nachtfalter-hamburg-matinee-tickets/900011",
    status: "onsale",
  },
  // "rescheduled": the date is the new one; the provider's word is kept for the events sheet.
  {
    id: "Z7Tf00012",
    date: "2027-03-25",
    time: "20:00",
    timezone: "Europe/Berlin",
    city: "Hamburg",
    venue: "Hafenbühne",
    country: "DE",
    url: "https://www.ticketmaster.de/event/nachtfalter-hamburg-abend-tickets/900012",
    status: "onsale",
    providerStatus: "rescheduled",
  },
  // Plain http is no ticket address: the artist's page instead.
  { id: "Z7Tf00016", date: "2027-03-27", time: "19:00", timezone: "Europe/Zurich", city: "Bern", venue: "Kornhalle", country: "CH", url: ARTIST_URL, status: "onsale" },
];

describe("shows", () => {
  it("asks for the artist's events from a day back, in date order, 100 at most, without test, TBA or TBD events", async () => {
    await client(() => json(fixture("events.json"))).shows("K8vZ9Tf0001", { now: NOW, signal });
    const url = calls[0]?.url;
    expect(url?.pathname).toBe("/discovery/v2/events.json");
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      attractionId: "K8vZ9Tf0001",
      sort: "date,asc",
      size: "100",
      page: "0",
      locale: "*",
      startDateTime: "2027-02-28T12:00:00Z",
      includeTBA: "no",
      includeTBD: "no",
      includeTest: "no",
      apikey: KEY,
    });
  });

  it("keeps only upcoming shows with a fixed date and a ticket address, each id once, and the provider's total", async () => {
    // Left out: cancelled (…03), postponed (…04), date TBA (…05) and TBD (…17), an id with a space, ended (…09, before
    // NOW), the second …01, a date that is not YYYY-MM-DD (…15).
    expect(await client(() => json(fixture("events.json"))).shows("K8vZ9Tf0001", { now: NOW, signal })).toEqual({ items: EXPECTED_SHOWS, total: 15 });
  });

  it("leaves out a show on another host when there is no artist page to link instead", () => {
    const events = (fixture("events.json") as { _embedded: { events: unknown[] } })._embedded.events;
    expect(normalizeShows(events, "Nachtfalter", NOW, null).map((show) => show.id)).toEqual(["Z7Tf00002", "Z7Tf00014", "Z7Tf00001", "Z7Tf00011", "Z7Tf00012"]);
    expect(normalizeShows("not a list", "Nachtfalter", NOW)).toEqual([]);
  });

  describe("the venue's time zone (ADR 0104: a show leaves when its day has ended there)", () => {
    const event = (id: string, localDate: string, timezone?: unknown) => ({
      id,
      name: "Nachtfalter",
      url: `https://www.ticketmaster.de/event/nachtfalter-tickets/${id}`,
      dates: { start: { localDate }, ...(timezone === undefined ? {} : { timezone }), status: { code: "onsale" } },
      _embedded: { venues: [{ name: "Lagunenbühne", city: { name: "Ort" }, country: { countryCode: "DE" } }] },
    });
    const ids = (events: unknown[], at: Date) => normalizeShows(events, "Nachtfalter", new Date(at), null).map((show) => show.id);

    it("drops a show in Kiritimati (UTC+14) at 10:00 UTC on its day, and one in UTC−12 only 36 hours after its date", () => {
      const events = [event("Z7Kiri001", "2027-03-01", "Pacific/Kiritimati"), event("Z7Gmt1201", "2027-03-01", "Etc/GMT+12")];
      expect(ids(events, new Date("2027-03-01T09:59:59.999Z"))).toEqual(["Z7Kiri001", "Z7Gmt1201"]);
      expect(ids(events, new Date("2027-03-01T10:00:00.000Z"))).toEqual(["Z7Gmt1201"]);
      expect(ids(events, new Date("2027-03-02T11:59:59.999Z"))).toEqual(["Z7Gmt1201"]);
      expect(ids(events, new Date("2027-03-02T12:00:00.000Z"))).toEqual([]);
    });

    it("stores only a zone the end rule trusts, and keeps the show without it (36 hours)", () => {
      const events = [
        event("Z7Mars001", "2027-03-01", "Mars/Olympus_Mons"),
        event("Z7Pst0001", "2027-03-01", "PST"),
        event("Z7Num0001", "2027-03-01", 14),
        event("Z7Berl001", "2027-03-01", "Europe/Berlin"),
      ];
      const shows = normalizeShows(events, "Nachtfalter", new Date("2027-03-01T12:00:00Z"), null);
      expect(shows.map((show) => [show.id, show.timezone ?? null])).toEqual([
        ["Z7Mars001", null],
        ["Z7Pst0001", null],
        ["Z7Num0001", null],
        ["Z7Berl001", "Europe/Berlin"],
      ]);
      for (const show of shows.slice(0, 3)) expect(show).not.toHaveProperty("timezone");
      // At 23:00 UTC Berlin's 1 March is over; the three without a zone stay until 12:00 UTC on the 2nd.
      expect(ids(events, new Date("2027-03-01T23:00:00Z"))).toEqual(["Z7Mars001", "Z7Pst0001", "Z7Num0001"]);
    });

    it("changes the feed's hash when a show leaves, so the cache and its pages are refreshed", () => {
      const events = [event("Z7Kiri001", "2027-03-01", "Pacific/Kiritimati"), event("Z7Berl001", "2027-03-02", "Europe/Berlin")];
      const before = feedHash(normalizeShows(events, "Nachtfalter", new Date("2027-03-01T09:00:00Z"), null));
      const after = feedHash(normalizeShows(events, "Nachtfalter", new Date("2027-03-01T11:00:00Z"), null));
      expect(after).not.toBe(before);
    });
  });

  describe("the provider's status code (ADR 0104, follow-up \"An offsale state\")", () => {
    const event = (id: string, status: unknown) => ({
      id,
      name: "Nachtfalter",
      url: `https://www.ticketmaster.de/event/nachtfalter-tickets/${id}`,
      dates: { start: { localDate: "2027-03-10" }, timezone: "Europe/Berlin", ...(status === undefined ? {} : { status }) },
      _embedded: { venues: [{ name: "Halle am Fluss", city: { name: "Leipzig" }, country: { countryCode: "DE" } }] },
    });
    const read = (status: unknown) => normalizeShows([event("Z7Code001", status)], "Nachtfalter", NOW, null)[0] ?? null;

    it("keeps offsale and rescheduled in any letter case as the show's providerStatus, every show on sale", () => {
      for (const code of ["offsale", "OFFSALE", "OffSale", " offsale "]) expect(read({ code }), code).toMatchObject({ status: "onsale", providerStatus: "offsale" });
      for (const code of ["rescheduled", "RESCHEDULED", "Rescheduled"]) expect(read({ code }), code).toMatchObject({ status: "onsale", providerStatus: "rescheduled" });
    });

    it("still leaves out a cancelled or postponed show, in any letter case", () => {
      for (const code of ["canceled", "CANCELED", "Cancelled", "postponed", "POSTPONED"]) expect(read({ code }), code).toBeNull();
    });

    it("passes on no other word: onsale, an unknown code, a code that is no string, or none", () => {
      for (const status of [{ code: "onsale" }, { code: "ONSALE" }, { code: "presale" }, { code: "" }, { code: 42 }, { code: null }, "offsale", undefined]) {
        const show = read(status);
        expect(show, JSON.stringify(status)).toMatchObject({ id: "Z7Code001", status: "onsale" });
        expect(show, JSON.stringify(status)).not.toHaveProperty("providerStatus");
      }
    });
  });

  it("keeps the first 100 of 120 shows in date order, with the provider's total of 120", async () => {
    const events = Array.from({ length: 120 }, (_, index) => {
      const day = new Date(Date.UTC(2027, 3, 1) + (119 - index) * 86_400_000).toISOString().slice(0, 10);
      return {
        id: `Z7Many${String(index).padStart(3, "0")}`,
        name: "Nachtfalter",
        url: `https://www.ticketmaster.de/event/nachtfalter-tickets/${String(index)}`,
        dates: { start: { localDate: day, localTime: "20:00:00" }, status: { code: "onsale" } },
        _embedded: { venues: [{ name: "Halle am Fluss", city: { name: "Leipzig" }, country: { countryCode: "DE" } }] },
      };
    });
    const result = await client(() => json({ _embedded: { events }, page: { totalElements: 120 } })).shows("K8vZ9Tf0001", { now: NOW, signal });
    expect(result?.items).toHaveLength(100);
    expect(result?.total).toBe(120);
    expect(result?.items[0]?.date).toBe("2027-04-01");
    expect(result?.items[99]?.date).toBe("2027-07-09");
    // Without the provider's count, the count of shows kept.
    expect((await client(() => json({ _embedded: { events: events.slice(0, 3) } })).shows("K8vZ9Tf0001", { now: NOW, signal }))?.total).toBe(3);
  });

  it("answers no shows for an artist without events, and null for a 404 or an id we would not store", async () => {
    expect(await client(() => json({ page: { totalElements: 0 } })).shows("K8vZ9Tf0001", { now: NOW, signal })).toEqual({ items: [], total: 0 });
    expect(await client(() => new Response("", { status: 404 })).shows("K8vZ9Tf0001", { now: NOW, signal })).toBeNull();
    calls = [];
    expect(await client(() => json(fixture("events.json"))).shows("K8v/../x", { now: NOW, signal })).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("HTTP answers", () => {
  const code = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return "no error";
    } catch (error) {
      return error instanceof FeedUnavailable ? error.code : "another error";
    }
  };

  it("maps 401 and 403 to unauthorized, 429 to rateLimited, and 5xx or other 4xx to upstream", async () => {
    for (const [status, expected] of [
      [401, "unauthorized"],
      [403, "unauthorized"],
      [429, "rateLimited"],
      [400, "upstream"],
      [500, "upstream"],
      [502, "upstream"],
      [503, "upstream"],
    ] as const) {
      const tm = client(() => json({ fault: { faultstring: "x" } }, status));
      expect(await code(() => tm.search("Nachtfalter", { signal })), String(status)).toBe(expected);
      expect(await code(() => tm.artist("K8vZ9Tf0001", { signal })), String(status)).toBe(expected);
      expect(await code(() => tm.shows("K8vZ9Tf0001", { now: NOW, signal })), String(status)).toBe(expected);
    }
  });

  it("maps a body that does not parse, a body that is not an object and a network error to upstream", async () => {
    expect(await code(() => client(() => new Response("<html>", { status: 200 })).search("Nachtfalter", { signal }))).toBe("upstream");
    expect(await code(() => client(() => json(["an", "array"])).shows("K8vZ9Tf0001", { now: NOW, signal }))).toBe("upstream");
    expect(await code(() => client(() => json("text")).artist("K8vZ9Tf0001", { signal }))).toBe("upstream");
    expect(await code(() => client(() => Promise.reject(new TypeError("fetch failed"))).search("Nachtfalter", { signal }))).toBe("upstream");
  });

  it("gives up after UPSTREAM_TIMEOUT_MS as timeout", async () => {
    vi.useFakeTimers();
    const tm = client(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
    );
    const outcome = code(() => tm.shows("K8vZ9Tf0001", { now: NOW, signal }));
    let settled = false;
    void outcome.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toBe("timeout");
  });

  it("logs one line per failure with the provider and the code only", async () => {
    await code(() => client(() => json({}, 429)).search("Nachtfalter", { signal }));
    expect(warnings).toEqual([["event_feed_failed", { provider: "ticketmaster", code: "rateLimited" }]]);
  });

  it("never puts the key, the apikey parameter or the search term in an error or a log line", async () => {
    const query = "Geheimer Suchbegriff";
    const answers: ((url: URL) => Response | Promise<Response>)[] = [
      () => json({}, 401),
      () => json({}, 429),
      () => json({}, 500),
      () => new Response("{", { status: 200 }),
      // A network error whose own message names the address: it must not come through.
      (url) => Promise.reject(new TypeError(`fetch failed: ${url.href}`)),
    ];
    const thrown: unknown[] = [];
    for (const answer of answers) {
      try {
        await client(answer).search(query, { signal });
      } catch (error) {
        thrown.push(error);
      }
    }
    expect(thrown).toHaveLength(answers.length);
    const said = [
      ...thrown.flatMap((error) => (error instanceof Error ? [error.message, error.stack ?? "", String(error), JSON.stringify(error), String(error.cause)] : [String(error)])),
      ...warnings.map((args) => JSON.stringify(args)),
    ].join("\n");
    for (const secret of [KEY, "apikey", query, encodeURIComponent(query), "Geheimer+Suchbegriff", "Suchbegriff"]) expect(said).not.toContain(secret);
  });
});

describe("links", () => {
  const tm = client(() => json({}));
  const ARTISTS: FeedArtist[] = [
    NACHTFALTER,
    { provider: "ticketmaster", id: "K8vZ9Tf0002", name: "Nachtfalter Tribute Band", url: "https://www.ticketmaster.de/artist/nachtfalter-tribute-band-tickets/1000002", genre: "Music", upcoming: 3 },
    { provider: "ticketmaster", id: "K8vZ9Tf0005", name: "Mondfalter", url: null, genre: "Comedy", upcoming: 2 },
  ];

  it("reads an artist link of every Ticketmaster country site, and nothing else", () => {
    expect(tm.fromLink("https://www.ticketmaster.de/artist/nachtfalter-tickets/123456")).toEqual({ query: "nachtfalter", artistId: "123456" });
    expect(tm.fromLink("https://www.ticketmaster.com/nachtfalter-tickets/artist/123456")).toEqual({ query: "nachtfalter", artistId: "123456" });
    expect(tm.fromLink("https://www.ticketmaster.ch/artist/mira-sonnfeld-tickets/654321")).toEqual({ query: "mira sonnfeld", artistId: "654321" });
    expect(tm.fromLink("https://www.ticketmaster.de/event/nachtfalter-tickets/900001")).toBeNull();
    expect(tm.fromLink("https://faketicketmaster.de/artist/nachtfalter-tickets/123456")).toBeNull();
    expect(tm.fromLink("Nachtfalter")).toBeNull();
  });

  it("matches the result whose address carries the link's id, in either address form", () => {
    expect(tm.linkMatch(ARTISTS, { query: "something else", artistId: "1000001" })).toBe("K8vZ9Tf0001");
    expect(tm.linkMatch(ARTISTS, { query: "", artistId: "1000002" })).toBe("K8vZ9Tf0002");
    // A longer number that starts with the id is another artist.
    expect(tm.linkMatch(ARTISTS, { query: "", artistId: "100000" })).toBeNull();
  });

  it("else matches the only result whose folded name equals the link's name", () => {
    expect(tm.linkMatch(ARTISTS, { query: "nachtfalter", artistId: "999999" })).toBe("K8vZ9Tf0001");
    expect(tm.linkMatch(ARTISTS, { query: "mondfälter", artistId: "999999" })).toBe("K8vZ9Tf0005");
    expect(tm.linkMatch(ARTISTS, { query: "nachtfalter tribute band", artistId: "999999" })).toBe("K8vZ9Tf0002");
  });

  it("matches nothing when two results share the name, or nothing fits", () => {
    const twins: FeedArtist[] = [
      { ...NACHTFALTER, url: null },
      { ...NACHTFALTER, id: "K8vZ9Tf0009", url: "https://www.ticketmaster.com/artist/1000009" },
    ];
    expect(tm.linkMatch(twins, { query: "nachtfalter", artistId: "999999" })).toBeNull();
    expect(tm.linkMatch(ARTISTS, { query: "", artistId: "999999" })).toBeNull();
    expect(tm.linkMatch([], { query: "nachtfalter", artistId: "1000001" })).toBeNull();
  });

  it("folds case, accents, ß and everything but letters and digits", () => {
    expect(foldName("AC/DC")).toBe(foldName("ac dc"));
    expect(foldName("Mira Sonnfeld")).toBe("mirasonnfeld");
    expect(foldName("Straße Süd")).toBe("strassesud");
    expect(foldName("فرقة النجوم")).toBe("فرقةالنجوم");
  });

  it("treats Ticketmaster's country sites and sister shops as ticket hosts, and look-alikes not", () => {
    for (const host of ["www.ticketmaster.de", "ticketmaster.co.uk", "www.ticketmaster.com.au", "www.livenation.de", "www.ticketweb.com", "www.universe.com"]) expect(TICKET_LINK_HOSTS.test(host), host).toBe(true);
    for (const host of ["faketicketmaster.de", "ticketmaster.de.example.com", "tickets.example.com", "ticketmaster.example"]) expect(TICKET_LINK_HOSTS.test(host), host).toBe(false);
  });
});

describe("feedHash", () => {
  it("is SHA-256 hex, the same for the same shows whatever the key order, and changes with any field", () => {
    const [show] = EXPECTED_SHOWS;
    if (!show) throw new Error("no show");
    const hash = feedHash([show]);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const reordered = Object.fromEntries(Object.entries(show).reverse()) as typeof show;
    expect(feedHash([reordered])).toBe(hash);
    expect(feedHash([{ ...show, venue: "Saal Abendrot" }])).not.toBe(hash);
    expect(feedHash([{ ...show, time: "20:00" }])).not.toBe(hash);
    expect(feedHash([])).not.toBe(hash);
  });

  it("hashes every show without the provider's word exactly as before the word existed, and changes with the word alone", () => {
    // The key order of feedHash before ADR 0104's follow-up "An offsale state", written out: no stored feed's hash moves.
    const before = (show: FeedShow) => ({
      id: show.id,
      date: show.date,
      ...(show.time === undefined ? {} : { time: show.time }),
      ...(show.timezone === undefined ? {} : { timezone: show.timezone }),
      ...(show.name === undefined ? {} : { name: show.name }),
      city: show.city,
      venue: show.venue,
      ...(show.country === undefined ? {} : { country: show.country }),
      url: show.url,
      status: show.status,
    });
    const plain = EXPECTED_SHOWS.map(({ providerStatus: _word, ...show }) => show);
    expect(feedHash(plain)).toBe(createHash("sha256").update(JSON.stringify(plain.map(before))).digest("hex"));
    const [show] = plain;
    if (!show) throw new Error("no show");
    const hash = feedHash([show]);
    expect(feedHash([{ ...show, providerStatus: "offsale" }])).not.toBe(hash);
    expect(feedHash([{ ...show, providerStatus: "rescheduled" }])).not.toBe(feedHash([{ ...show, providerStatus: "offsale" }]));
    expect(feedHash([{ ...show, providerStatus: undefined }])).toBe(hash);
    // The word is read last, whatever the key order it came in.
    const marked = { providerStatus: "offsale" as const, ...show };
    expect(feedHash([marked])).toBe(feedHash([{ ...show, providerStatus: "offsale" }]));
  });
});

describe("providerFor", () => {
  it("is the Ticketmaster client with a key and an allowed base, and null otherwise", () => {
    expect(providerFor("ticketmaster", { TICKETMASTER_API_KEY: "tm-local-test" })?.id).toBe("ticketmaster");
    expect(providerFor("ticketmaster", { TICKETMASTER_API_KEY: "tm-local-test", TICKETMASTER_API_BASE: BASE })?.id).toBe("ticketmaster");
    expect(providerFor("ticketmaster", {})).toBeNull();
    expect(providerFor("ticketmaster", { TICKETMASTER_API_KEY: " " })).toBeNull();
    expect(providerFor("ticketmaster", { TICKETMASTER_API_KEY: "tm-local-test", TICKETMASTER_API_BASE: BASE, VERCEL: "1" })).toBeNull();
    expect(providerFor("ticketmaster", { TICKETMASTER_API_KEY: "tm-local-test", TICKETMASTER_API_BASE: "https://proxy.example.com/discovery/v2" })).toBeNull();
  });
});
