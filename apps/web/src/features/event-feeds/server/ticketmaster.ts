import "server-only";

import { createHash } from "node:crypto";

import { feedShowSchema } from "@linkyo/blocks";
import { feedShowEnded, ticketmasterArtist, venueZone } from "@linkyo/blocks/event-feeds";
import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { EVENT_FEED_ID, EVENT_FEED_NAME_MAX, MAX_EVENT_DATES } from "@linkyo/blocks/rules";

import { UPSTREAM_TIMEOUT_MS } from "../limits";
import type { FeedArtist, FeedProblem } from "../types";

import type { FeedProvider, FeedShows } from "./provider";
import { FeedUnavailable } from "./unavailable";

/**
 * Ticketmaster's Discovery API, version 2 (ADR 0104): artists ("attractions") by name or id, and an artist's upcoming
 * events. Only our server calls it, with plain `fetch` to one fixed host (no address from a user is ever fetched), the
 * key as the `apikey` query parameter, no cookies and no header but `Accept`. A request gives up after
 * UPSTREAM_TIMEOUT_MS. Nothing from the answer is used as it comes: artists and shows are rebuilt field by field,
 * checked against the block schema, and anything doubtful is left out.
 *
 * The key never leaves this file: an error carries its code only, and the one log line is
 * `console.warn("event_feed_failed", { provider, code })`, never the address, the key, the search term or a username.
 * The API facts (paths, parameters, field names, status codes) follow Ticketmaster's documentation; the fixtures in
 * __fixtures__ are written by hand with fictional data in its shape.
 *
 * An event's `dates.status.code` is one of the words the documentation lists ("onsale", "offsale", "canceled",
 * "postponed", "rescheduled") without defining them, and says nothing about how many tickets are left. It is read in
 * any letter case: cancelled and postponed shows are left out; "offsale" and "rescheduled" are kept as the show's
 * `providerStatus` (ADR 0104, follow-up "An offsale state"); every other word, or none, is a show like any other.
 * `status` is "onsale" for every show kept.
 */

/** Hosts a ticket or artist link may point at: Ticketmaster's country sites and its sister ticket shops. */
export const TICKET_LINK_HOSTS = /(^|\.)(ticketmaster|livenation|ticketweb|universe)\.[a-z]{2,3}(\.[a-z]{2})?$/;

/** Artists a search answers at most. */
const SEARCH_SIZE = 10;
/** The provider's genre word, at most this long. */
const GENRE_MAX = 40;
const CITY_MAX = 80;
const VENUE_MAX = 120;
const SHOW_NAME_MAX = 120;

type Fetch = (input: URL, init: RequestInit) => Promise<Response>;

export interface TicketmasterOptions {
  /** The base address without a trailing slash (config.ts `ticketmasterBase`). */
  base: string;
  key: string;
  /** Tests pass a stub; the default is the global fetch. */
  fetch?: Fetch;
}

type Json = Record<string, unknown>;

const record = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null);
const first = (value: unknown): Json | null => (Array.isArray(value) ? record(value[0]) : null);

/** Bidirectional controls (they could reorder what a name shows); dropped from every text. */
const BIDI_CONTROLS = /[؜‎‏‪-‮⁦-⁩]/g;

/** A provider text as we show it: bidi and control characters out, whitespace collapsed, trimmed. "" for a non-string. */
const clean = (value: unknown): string =>
  typeof value === "string"
    ? value
        .replace(BIDI_CONTROLS, "")
        .replace(/\p{Cc}/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
    : "";

/** At most `max` UTF-16 units (as the schema counts), never half a surrogate pair. */
function cut(value: string, max: number): string {
  if (value.length <= max) return value;
  const head = value.slice(0, max);
  return (/[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head).trim();
}

/** The text when it fits `max`, else "" (a city or venue cut short would be wrong, not shorter). */
const within = (value: string, max: number): string => (value.length <= max ? value : "");

/** Case, accents, ß and everything but letters and digits folded away: "AC/DC" and "ac dc" are one name. */
export const foldName = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** An https address on a ticket host, as written; null for anything else. */
function ticketUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || !TICKET_LINK_HOSTS.test(url.hostname)) return null;
  return url.href;
}

/** A classification word, unless the provider left it "Undefined". */
function word(value: unknown): string | null {
  const text = cut(clean(value), GENRE_MAX);
  return text !== "" && text.toLowerCase() !== "undefined" ? text : null;
}

/** An attraction as an artist: an id we can store, a name, and the optional address, genre and upcoming count. */
export function normalizeArtist(raw: unknown): FeedArtist | null {
  const item = record(raw);
  if (!item) return null;
  const { id } = item;
  if (typeof id !== "string" || !EVENT_FEED_ID.test(id)) return null;
  const name = cut(clean(item.name), EVENT_FEED_NAME_MAX);
  if (name === "") return null;
  const classification = first(item.classifications);
  const total = record(item.upcomingEvents)?._total;
  return {
    provider: "ticketmaster",
    id,
    name,
    url: ticketUrl(item.url),
    genre: word(record(classification?.genre)?.name) ?? word(record(classification?.segment)?.name),
    upcoming: typeof total === "number" && Number.isInteger(total) && total >= 0 ? total : null,
  };
}

/** A show with its fields in one fixed order (the order feedHash reads them in); absent fields stay absent. */
function ordered(show: FeedShow): FeedShow {
  return {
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
    // Last and only when present: the hash of every show without it is the one it was before the key existed.
    ...(show.providerStatus === undefined ? {} : { providerStatus: show.providerStatus }),
  };
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const COUNTRY = /^[A-Z]{2}$/;
const SKIPPED_STATUSES = new Set(["canceled", "cancelled", "postponed"]);
/** The provider's words a kept show carries on (FeedShow.providerStatus), by the lower-case code. */
const PROVIDER_STATUSES = new Map<string, NonNullable<FeedShow["providerStatus"]>>([
  ["offsale", "offsale"],
  ["rescheduled", "rescheduled"],
]);

/**
 * One event as a show (§5.2 of the spec), or null when it is not one to show: cancelled or postponed, no fixed date,
 * no usable address, an id we cannot store, or anything the schema refuses.
 */
function normalizeShow(raw: unknown, artistName: string, artistUrl: string | null): FeedShow | null {
  const event = record(raw);
  const dates = record(event?.dates);
  const start = record(dates?.start);
  if (!event || !dates || !start) return null;
  // 1. Not a show to list. The code in any letter case.
  const code = record(dates.status)?.code;
  const status = typeof code === "string" ? code.trim().toLowerCase() : "";
  if (SKIPPED_STATUSES.has(status)) return null;
  const providerStatus = PROVIDER_STATUSES.get(status);
  if (start.dateTBA === true || start.dateTBD === true) return null;
  const date = start.localDate;
  if (typeof date !== "string" || !LOCAL_DATE.test(date)) return null;
  // 2. The time, unless it is not fixed yet.
  const localTime = start.localTime;
  const time = typeof localTime === "string" && LOCAL_TIME.test(localTime) && start.timeTBA !== true && start.noSpecificTime !== true ? localTime.slice(0, 5) : undefined;
  // 3. Where. The venue's zone only when the end rule trusts it (venueZone: an IANA name this runtime knows, or an
  // Etc/GMT offset); any other one is not stored, and the show then ends by ADR 0097's 36 hours.
  const zone = dates.timezone;
  const timezone = typeof zone === "string" && feedShowSchema.shape.timezone.safeParse(zone).success && venueZone(zone) !== null ? zone : undefined;
  const venue = first(record(event._embedded)?.venues);
  const countryCode = record(venue?.country)?.countryCode;
  // 4. The show's own name, unless it only repeats the artist's (the page then shows the city).
  const showName = cut(clean(event.name), SHOW_NAME_MAX);
  const named = showName !== "" && foldName(showName) !== foldName(artistName);
  // 5. A ticket address on a ticket host, else the artist's page, else nothing to link to.
  const url = ticketUrl(event.url) ?? artistUrl;
  // 7. An id we can store and match.
  const { id } = event;
  if (url === null || typeof id !== "string" || !EVENT_FEED_ID.test(id)) return null;
  const show: FeedShow = {
    id,
    date,
    ...(time === undefined ? {} : { time }),
    ...(timezone === undefined ? {} : { timezone }),
    ...(named ? { name: showName } : {}),
    city: within(clean(record(venue?.city)?.name), CITY_MAX),
    venue: within(clean(venue?.name), VENUE_MAX),
    ...(typeof countryCode === "string" && COUNTRY.test(countryCode) ? { country: countryCode } : {}),
    url,
    // 6. Every show kept links to the provider's page, which states the real situation (spec §14 D4). The provider's
    // "offsale" or "rescheduled" rides along as providerStatus: the page then drops the ticket promise (offsale) or
    // changes nothing (rescheduled), and the events sheet names the word (ADR 0104, follow-up "An offsale state").
    status: "onsale",
    ...(providerStatus === undefined ? {} : { providerStatus }),
  };
  // 8. The schema has the last word.
  return feedShowSchema.safeParse(show).success ? ordered(show) : null;
}

const byDateAndTime = (a: FeedShow, b: FeedShow): number => {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const left = a.time ?? "";
  const right = b.time ?? "";
  return left === right ? 0 : left < right ? -1 : 1;
};

/**
 * The events of one artist as shows: each through the rules of normalizeShow, then those that ended at their venue by
 * `now` out (feedShowEnded: local midnight after the date in the venue's zone; without one, ADR 0097's 36 hours), each
 * id once (the first), in date and time order, at most MAX_EVENT_DATES. `artistUrl` stands in for a ticket address on
 * a host we do not link to; without it such a show is left out.
 */
export function normalizeShows(events: unknown, artistName: string, now: Date, artistUrl: string | null = null): FeedShow[] {
  const seen = new Set<string>();
  const shows: FeedShow[] = [];
  for (const raw of Array.isArray(events) ? events : []) {
    const show = normalizeShow(raw, artistName, artistUrl);
    if (show === null || feedShowEnded(show, now) || seen.has(show.id)) continue;
    seen.add(show.id);
    shows.push(show);
  }
  return shows.sort(byDateAndTime).slice(0, MAX_EVENT_DATES);
}

/** SHA-256 (hex) of the shows with their fields in a fixed order: equal shows, equal hash, whatever order keys came in. */
export function feedHash(items: readonly FeedShow[]): string {
  return createHash("sha256").update(JSON.stringify(items.map(ordered))).digest("hex");
}

/** ISO without milliseconds, as the API takes `startDateTime` ("2027-02-28T12:00:00Z"). */
const isoSeconds = (at: Date): string => `${at.toISOString().slice(0, 19)}Z`;

const DAY_MS = 86_400_000;

/** A pasted link names this artist when its id is in the artist's address (`/artist/<id>/…` or a final `/<id>`). */
function addressNames(url: string | null, artistId: string): boolean {
  if (url === null) return false;
  let path: string;
  try {
    path = new URL(url).pathname.replace(/\/+$/, "");
  } catch {
    return false;
  }
  return path.endsWith(`/${artistId}`) || path.includes(`/artist/${artistId}/`);
}

export function createTicketmaster(options: TicketmasterOptions): FeedProvider {
  const { base, key } = options;
  const fetcher: Fetch = options.fetch ?? ((input, init) => fetch(input, init));

  const fail = (code: FeedProblem): FeedUnavailable => {
    console.warn("event_feed_failed", { provider: "ticketmaster", code });
    return new FeedUnavailable(code);
  };

  /** One GET: the parsed body, or null for a 404. Throws FeedUnavailable only. */
  async function get(path: string, params: Readonly<Record<string, string>>, signal: AbortSignal): Promise<unknown> {
    const url = new URL(`${base}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set("apikey", key);
    const timer = new AbortController();
    const timeout = setTimeout(() => {
      timer.abort();
    }, UPSTREAM_TIMEOUT_MS);
    const gaveUp = () => timer.signal.aborted || signal.aborted;
    try {
      let response: Response;
      try {
        response = await fetcher(url, {
          method: "GET",
          cache: "no-store",
          redirect: "error",
          credentials: "omit",
          headers: { Accept: "application/json" },
          signal: AbortSignal.any([signal, timer.signal]),
        });
      } catch {
        throw fail(gaveUp() ? "timeout" : "upstream");
      }
      if (!response.ok) void response.body?.cancel().catch(() => undefined);
      if (response.status === 404) return null;
      if (response.status === 401 || response.status === 403) throw fail("unauthorized");
      if (response.status === 429) throw fail("rateLimited");
      if (!response.ok) throw fail("upstream");
      try {
        return (await response.json()) as unknown;
      } catch {
        throw fail(gaveUp() ? "timeout" : "upstream");
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  /** A body we asked for that is not an object: the provider answered something else. */
  const body = (value: unknown): Json => {
    const parsed = record(value);
    if (!parsed) throw fail("upstream");
    return parsed;
  };

  return {
    id: "ticketmaster",

    async search(query, { signal }) {
      const answer = await get("attractions.json", { keyword: query, size: String(SEARCH_SIZE), locale: "*", sort: "relevance,desc" }, signal);
      if (answer === null) return [];
      const found = record(body(answer)._embedded)?.attractions;
      const seen = new Set<string>();
      const artists: FeedArtist[] = [];
      for (const raw of Array.isArray(found) ? found : []) {
        const artist = normalizeArtist(raw);
        if (!artist || seen.has(artist.id)) continue;
        seen.add(artist.id);
        artists.push(artist);
      }
      return artists.slice(0, SEARCH_SIZE);
    },

    async artist(id, { signal }) {
      if (!EVENT_FEED_ID.test(id)) return null;
      const answer = await get(`attractions/${encodeURIComponent(id)}.json`, { locale: "*" }, signal);
      if (answer === null) return null;
      const artist = normalizeArtist(body(answer));
      return artist?.id === id ? artist : null;
    },

    async shows(id, { now, signal }): Promise<FeedShows | null> {
      if (!EVENT_FEED_ID.test(id)) return null;
      const answer = await get(
        "events.json",
        {
          attractionId: id,
          sort: "date,asc",
          size: String(MAX_EVENT_DATES),
          page: "0",
          locale: "*",
          // A day back, so a show whose day has not ended at its venue (without a zone: everywhere on Earth) is not
          // missed; ended ones are dropped below (normalizeShows).
          startDateTime: isoSeconds(new Date(now.getTime() - DAY_MS)),
          includeTBA: "no",
          includeTBD: "no",
          includeTest: "no",
        },
        signal,
      );
      if (answer === null) return null;
      const parsed = body(answer);
      const events = record(parsed._embedded)?.events;
      const list: unknown[] = Array.isArray(events) ? (events as unknown[]) : [];
      // The artist's own name and page, as the events carry them: for rule 4 (a name that only repeats the artist's)
      // and rule 5 (the artist's page when a ticket address is on another host).
      const own = list
        .flatMap((event) => {
          const attractions = record(record(event)?._embedded)?.attractions;
          return Array.isArray(attractions) ? (attractions as unknown[]) : [];
        })
        .map(normalizeArtist)
        .find((artist) => artist?.id === id);
      const items = normalizeShows(list, own?.name ?? "", now, own?.url ?? null);
      const total = record(parsed.page)?.totalElements;
      return { items, total: typeof total === "number" && Number.isInteger(total) && total >= 0 ? total : items.length };
    },

    fromLink(url) {
      return ticketmasterArtist(url);
    },

    linkMatch(artists, link) {
      const byId = artists.find((artist) => addressNames(artist.url, link.artistId));
      if (byId) return byId.id;
      const wanted = foldName(link.query);
      if (wanted === "") return null;
      const named = artists.filter((artist) => foldName(artist.name) === wanted);
      return named.length === 1 ? (named[0]?.id ?? null) : null;
    },
  };
}
