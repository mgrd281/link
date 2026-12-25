// A local stand-in for Ticketmaster's Discovery API, version 2 (ADR 0104), for the real-mode e2e suite and unit tests
// only. It is never reached from Vercel: the app takes a base address other than Ticketmaster's own only on a loopback
// address and only off Vercel (features/event-feeds/server/config.ts). Every artist, venue and address here is made up.
//
// Isolated per test, like the Messages API mock: a `@real` test's artists come from its own `tag` (e2e/real.ts, 16 hex
// characters), so the desktop and mobile workers never share an artist and there is no reset.
//
//   GET  /discovery/v2/attractions.json?keyword=   401 without apikey=tm-local-test. A keyword holding a tag finds that
//                                                  tag's six artists, tm<tag>a … tm<tag>f ("Nachtfalter <tag>",
//                                                  "Mondkapelle <tag>", …); with other words beside the tag, only those
//                                                  whose name holds them. Without a tag: the three fixed artists
//                                                  (tmfix1 … tmfix3) whose name holds the keyword.
//   GET  /discovery/v2/attractions/:id.json        the artist; 404 for an id this stand-in does not know.
//   GET  /discovery/v2/events.json?attractionId=   the artist's events, dated from this stand-in's clock (see EVENTS):
//                                                  +5, +12 twice (a matinee and an evening show in one city), +40 days,
//                                                  one cancelled, one with its tickets on another host, one two days
//                                                  back. An unknown artist has none (200, no `_embedded`), as the API.
//   POST /__tm/:id/fail    { status, count }       the next `count` answers naming that artist (its lookup and its
//                                                  events) are `status`. 404 is the artist the API no longer knows,
//                                                  answered as the API does: its events are an empty page (200, no
//                                                  `_embedded`) and only its next `count` lookups are 404.
//   POST /__tm/:id/shows   [{ days, city, … }]     replaces that artist's events (see `event` for the fields; `timezone`
//                                                  names the venue's zone, so a test can end a show at its venue).
//   GET  /__tm/:id/calls                           { count } of requests that named that artist.
//
// The events embed their artist without a page address, as a trimmed embed: a show whose only ticket address is on
// another host has nothing to link to and is left out (rule 5 of spec §5.2; the fallback to the artist's page is
// covered by ticketmaster.test.ts with the hand-written fixtures).

export const port = Number(process.env.MOCK_TICKETMASTER_PORT ?? 54397);

const BASE = "/discovery/v2";
const KEY = "tm-local-test";
const DAY_MS = 86_400_000;

/** A test's tag (e2e/real.ts): 16 lower-case hex characters. */
const TAG = /^[0-9a-f]{16}$/;
/** An artist made from a tag: tm<tag> and its letter. */
const TAGGED = /^tm([0-9a-f]{16})([a-f])$/;
const LETTERS = ["a", "b", "c", "d", "e", "f"];
const NAMES = ["Nachtfalter", "Mondkapelle", "Abendrot", "Nordlicht", "Sturmvogel", "Funkenflug"];
const FIXED = [
  { id: "tmfix1", name: "Nachtfalter", genre: "Rock" },
  { id: "tmfix2", name: "Mira Sonnfeld", genre: "Comedy" },
  { id: "tmfix3", name: "Kollektiv Ostwind", genre: "Pop" },
];

/** Requests per artist id, failures waiting per artist id, and events that replaced an artist's own. */
const calls = new Map();
const failures = new Map();
const replaced = new Map();
/** Every API request as { path, query }, for unit tests that run this handler in-process. */
export const requests = [];

const slugOf = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The artist behind an id, or null. */
function artistOf(id) {
  const tagged = TAGGED.exec(id);
  if (tagged) {
    const index = LETTERS.indexOf(tagged[2]);
    return { id, name: `${NAMES[index]} ${tagged[1]}`, genre: index % 2 === 0 ? "Rock" : "Pop", number: 400100 + index };
  }
  const fixed = FIXED.findIndex((artist) => artist.id === id);
  return fixed < 0 ? null : { ...FIXED[fixed], number: 400000 + fixed };
}

const artistUrl = (artist) => `https://www.ticketmaster.de/artist/${slugOf(artist.name.split(" ")[0])}-tickets/${String(artist.number)}`;

/** An artist as the API's attraction. */
const attraction = (artist) => ({
  id: artist.id,
  name: artist.name,
  type: "attraction",
  url: artistUrl(artist),
  locale: "de",
  classifications: [{ primary: true, segment: { id: "seg", name: "Music" }, genre: { id: "gen", name: artist.genre } }],
  upcomingEvents: { _total: eventsOf(artist).length, ticketmaster: eventsOf(artist).length },
});

/** YYYY-MM-DD, `days` from this stand-in's clock (UTC). */
const day = (days) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

const ZONES = { DE: "Europe/Berlin", AT: "Europe/Vienna", CH: "Europe/Zurich" };

/**
 * One event. `days` from today (a fraction is hours: -10 / 24 is the UTC date of ten hours ago), `time` (HH:MM, or
 * none), `city`, `venue`, `country` (DE, AT or CH), `timezone` (the venue's IANA zone; the country's unless given),
 * `status` (the API's code: onsale, cancelled, …), `host` (where its tickets are: Ticketmaster's German site unless
 * given) and `n` (its number within the artist).
 */
function event(artist, { n, days, time = "20:00", city, venue = "Halle am Fluss", country = "DE", timezone, status = "onsale", host = "www.ticketmaster.de" }) {
  const id = `${artist.id}-e${String(n)}`;
  return {
    name: artist.name,
    type: "event",
    id,
    url: `https://${host}/event/${id}`,
    locale: "de",
    dates: {
      start: { localDate: day(days), ...(time ? { localTime: `${time}:00` } : {}), dateTBD: false, dateTBA: false, timeTBA: false, noSpecificTime: !time },
      timezone: timezone ?? ZONES[country] ?? "Europe/Berlin",
      status: { code: status },
    },
    _embedded: {
      venues: [{ name: venue, type: "venue", id: `${id}-v`, city: { name: city }, country: { name: country, countryCode: country } }],
      attractions: [{ id: artist.id, name: artist.name, type: "attraction" }],
    },
  };
}

/** An artist's events unless a test replaced them: four to show and three the app must leave out. */
const EVENTS = [
  { n: 1, days: 5, time: "20:00", city: "Hamburg", venue: "Halle am Fluss" },
  { n: 2, days: 12, time: "15:00", city: "Wien", venue: "Saal Morgenrot", country: "AT" },
  { n: 3, days: 12, time: "20:00", city: "Wien", venue: "Saal Morgenrot", country: "AT" },
  { n: 4, days: 40, time: "19:30", city: "Zürich", venue: "Studio Weststrand", country: "CH" },
  { n: 5, days: 20, city: "Köln", venue: "Remise Funkenflug", status: "cancelled" },
  { n: 6, days: 30, city: "Leipzig", venue: "Speicher Nordlicht", host: "tickets.example.com" },
  // Two days back has ended everywhere, under the 36-hour rule and at any venue; yesterday's may still run until today
  // 12:00 UTC (a show without a zone, or one in UTC−12).
  { n: 7, days: -2, city: "Rostock", venue: "Kino Mondsichel" },
];

function eventsOf(artist) {
  const own = replaced.get(artist.id) ?? EVENTS;
  return own.map((spec, index) => event(artist, { n: index + 1, ...spec }));
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json;charset=utf-8" });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });

/**
 * Counts a request that names an artist, and answers its waiting failure, if any (true when it answered). A waiting
 * 404 answers the events as an unknown artist's, an empty page, and is used up only by a lookup (`events` false).
 */
function named(res, id, { events }) {
  calls.set(id, (calls.get(id) ?? 0) + 1);
  const failure = failures.get(id);
  if (!failure || failure.count <= 0) return false;
  if (failure.status === 404 && events) {
    json(res, 200, { page: page(0) });
    return true;
  }
  failure.count -= 1;
  if (failure.status === 404) json(res, 404, { errors: [{ code: "DIS1004", detail: "Resource not found", status: "404" }] });
  else json(res, failure.status, { fault: { faultstring: "mock: failure", detail: { errorcode: "mock.failure" } } });
  return true;
}

const page = (total) => ({ size: 100, totalElements: total, totalPages: total > 0 ? 1 : 0, number: 0 });

function search(keyword) {
  const words = keyword.toLowerCase().split(/\s+/).filter(Boolean);
  const tag = words.find((word) => TAG.test(word));
  const rest = words.filter((word) => word !== tag);
  const pool = tag ? LETTERS.map((letter) => artistOf(`tm${tag}${letter}`)) : FIXED.map((artist) => artistOf(artist.id));
  const wanted = tag && rest.length === 0 ? pool : pool.filter((artist) => rest.length > 0 && rest.every((word) => artist.name.toLowerCase().includes(word)));
  return wanted.slice(0, 10).map(attraction);
}

export async function handle(req, res) {
  const url = new URL(req.url ?? "/", "http://mock.local");
  const path = url.pathname;

  // Test controls, by artist id.
  const control = /^\/__tm\/([A-Za-z0-9_-]{1,64})\/(fail|shows|calls)$/.exec(path);
  if (control) {
    const [, id, what] = control;
    if (what === "calls" && req.method === "GET") return json(res, 200, { count: calls.get(id) ?? 0 });
    if (req.method !== "POST") return json(res, 405, { error: "method" });
    const body = await readBody(req);
    if (what === "fail") {
      const status = Number(body?.status);
      const count = Number(body?.count ?? 1);
      if (!Number.isInteger(status) || status < 400 || status > 599 || !Number.isInteger(count) || count < 0) return json(res, 400, { error: "status, count" });
      failures.set(id, { status, count });
      return json(res, 200, { ok: true });
    }
    const shows = Array.isArray(body) ? body : body?.shows;
    const bad = (show) => typeof show?.days !== "number" || typeof show?.city !== "string" || (show.timezone !== undefined && typeof show.timezone !== "string");
    if (!Array.isArray(shows) || shows.some(bad)) return json(res, 400, { error: "shows" });
    replaced.set(id, shows);
    return json(res, 200, { ok: true });
  }

  if (!path.startsWith(`${BASE}/`) || req.method !== "GET") return json(res, 404, { errors: [{ code: "DIS1004", detail: "Resource not found", status: "404" }] });
  requests.push({ path: path.slice(BASE.length), query: Object.fromEntries(url.searchParams) });
  if (url.searchParams.get("apikey") !== KEY) return json(res, 401, { fault: { faultstring: "Invalid ApiKey", detail: { errorcode: "oauth.v2.InvalidApiKey" } } });

  if (path === `${BASE}/attractions.json`) {
    const found = search(url.searchParams.get("keyword") ?? "");
    return json(res, 200, found.length > 0 ? { _embedded: { attractions: found }, page: page(found.length) } : { page: page(0) });
  }

  const one = /^\/discovery\/v2\/attractions\/([A-Za-z0-9_-]{1,64})\.json$/.exec(path);
  if (one) {
    const id = one[1];
    if (named(res, id, { events: false })) return;
    const artist = artistOf(id);
    return artist ? json(res, 200, attraction(artist)) : json(res, 404, { errors: [{ code: "DIS1004", detail: "Resource not found", status: "404" }] });
  }

  if (path === `${BASE}/events.json`) {
    const id = url.searchParams.get("attractionId") ?? "";
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return json(res, 400, { errors: [{ code: "DIS1001", detail: "attractionId", status: "400" }] });
    if (named(res, id, { events: true })) return;
    const artist = artistOf(id);
    const events = artist ? eventsOf(artist) : [];
    return json(res, 200, events.length > 0 ? { _embedded: { events }, page: page(events.length) } : { page: page(0) });
  }

  return json(res, 404, { errors: [{ code: "DIS1004", detail: "Resource not found", status: "404" }] });
}
