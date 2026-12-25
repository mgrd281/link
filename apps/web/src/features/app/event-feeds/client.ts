"use client";

import type { FeedShow } from "@linkyo/blocks/event-feeds";
import { isEventFeedProvider, type EventFeedProvider } from "@linkyo/blocks/rules";

import type { FeedApiError, FeedArtist, FeedErrorCode, FeedResult, FeedState, LookupResult } from "@/features/event-feeds/types";

/**
 * Tour dates (ADR 0104): how the dashboard talks to the feeds. One interface, two clients: the live one asks our own
 * routes (`/api/event-feeds/*`, bearer from the session), the demo one (`demo-client.ts`) answers in the browser from
 * the sample provider. Neither throws: every failure is a `FeedResult` refusal, and a refusal never claims a change.
 */
export interface FeedClient {
  /** The account's connected artists, and whether connecting works at all (`available`: false is "coming soon"). */
  list(): Promise<FeedResult<{ available: boolean; feeds: FeedState[] }>>;
  /** The artist search: a name, or a provider's artist link (whose artist comes back as `match`). */
  lookup(query: string, provider?: EventFeedProvider): Promise<FeedResult<LookupResult>>;
  /** Connects an artist: its first shows are read and kept for this account. */
  connect(provider: EventFeedProvider, id: string): Promise<FeedResult<FeedState>>;
  /** Reads a connected artist's shows again: "button" is "update now", "open" the dashboard's refresh of an older feed. */
  sync(provider: EventFeedProvider, id: string, reason: "button" | "open"): Promise<FeedResult<{ feed: FeedState; changed: boolean }>>;
}

const API_ERRORS: ReadonlySet<string> = new Set<FeedApiError>([
  "invalid",
  "invalidLink",
  "unauthorized",
  "rateLimited",
  "accountQuota",
  "unavailable",
  "quota",
  "notFound",
  "tooMany",
  "inactive",
  "failed",
  "tooSoon",
  "busy",
]);
const STATUSES: ReadonlySet<string> = new Set<FeedState["status"]>(["ok", "error", "gone"]);
const ERROR_CODES: ReadonlySet<string> = new Set<FeedErrorCode>(["rateLimited", "upstream", "timeout", "unauthorized", "notFound", "quota"]);
const SHOW_STATUSES: ReadonlySet<string> = new Set<FeedShow["status"]>(["onsale", "few", "soldout"]);

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const optional = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** A show as the routes answer it (rows.ts parsed it on the server); anything else is left out. */
function asShow(raw: unknown): FeedShow | null {
  if (!isObject(raw)) return null;
  const { id, date, city, venue, url, status } = raw;
  if (typeof id !== "string" || typeof date !== "string" || typeof city !== "string" || typeof venue !== "string" || typeof url !== "string") return null;
  if (typeof status !== "string" || !SHOW_STATUSES.has(status)) return null;
  const time = optional(raw.time);
  const name = optional(raw.name);
  const timezone = optional(raw.timezone);
  const country = optional(raw.country);
  // The provider's word, only as one of the two Linkyo passes on (FeedShow.providerStatus); anything else is dropped.
  const providerStatus = raw.providerStatus === "offsale" || raw.providerStatus === "rescheduled" ? raw.providerStatus : undefined;
  return {
    id,
    date,
    city,
    venue,
    url,
    status: status as FeedShow["status"],
    ...(time !== undefined ? { time } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(country !== undefined ? { country } : {}),
    ...(providerStatus !== undefined ? { providerStatus } : {}),
  };
}

/** A connected artist as the routes answer it, or null when the answer is something else. */
export function asFeedState(raw: unknown): FeedState | null {
  if (!isObject(raw)) return null;
  const { provider, id, name, status } = raw;
  if (typeof provider !== "string" || !isEventFeedProvider(provider) || typeof id !== "string" || typeof name !== "string") return null;
  if (typeof status !== "string" || !STATUSES.has(status) || !Array.isArray(raw.items)) return null;
  const lastError = text(raw.lastError);
  const items = raw.items.flatMap((item) => asShow(item) ?? []);
  return {
    provider,
    id,
    name,
    url: text(raw.url),
    items,
    total: count(raw.total),
    status: status as FeedState["status"],
    lastError: lastError !== null && ERROR_CODES.has(lastError) ? (lastError as FeedErrorCode) : null,
    syncedAt: text(raw.syncedAt),
    fresh: freshIds(raw.fresh, items),
  };
}

/** The new shows' ids (ADR 0104, "Follow-up: new shows"): those of the feed's own shows, each once; [] from an older server. */
function freshIds(raw: unknown, items: readonly FeedShow[]): string[] {
  if (!Array.isArray(raw)) return [];
  const isNew = new Set(raw.filter((value): value is string => typeof value === "string"));
  return items.filter((show) => isNew.has(show.id)).map((show) => show.id);
}

function asArtist(raw: unknown): FeedArtist | null {
  if (!isObject(raw)) return null;
  const { provider, id, name } = raw;
  if (typeof provider !== "string" || !isEventFeedProvider(provider) || typeof id !== "string" || typeof name !== "string") return null;
  return { provider, id, name, url: text(raw.url), genre: text(raw.genre), upcoming: count(raw.upcoming) };
}

/** A refusal: the route's own words when it gave known ones, else by its status (404: no such route, a demo build). */
function refusal(status: number, body: unknown, headers: Headers): FeedResult<never> {
  const said = isObject(body) ? text(body.error) : null;
  const error: FeedApiError = said !== null && API_ERRORS.has(said) ? (said as FeedApiError) : status === 401 ? "unauthorized" : status === 404 ? "unavailable" : "failed";
  const header = Number(headers.get("Retry-After"));
  const retryAfter = (isObject(body) ? count(body.retryAfter) : null) ?? (Number.isFinite(header) && header > 0 ? header : null);
  const max = isObject(body) ? count(body.max) : null;
  return { ok: false, error, ...(retryAfter !== null ? { retryAfter } : {}), ...(max !== null ? { max } : {}) };
}

/** The signed-in session's access token, or null (`accessToken` in lib/supabase, which the provider hands in). */
export type AccessToken = () => Promise<string | null>;

/** One request to our own route with the session's bearer; `read` turns a 2xx answer into the value (null: not one). */
async function call<T>(accessToken: AccessToken, path: string, init: RequestInit, read: (body: Json) => T | null): Promise<FeedResult<T>> {
  try {
    const token = await accessToken();
    if (!token) return { ok: false, error: "unauthorized" };
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(path, { ...init, headers, cache: "no-store" });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok || !isObject(body) || body.ok !== true) return refusal(response.status, body, response.headers);
    const value = read(body);
    return value === null ? { ok: false, error: "failed" } : { ok: true, value };
  } catch {
    // No connection, or the session could not be read.
    return { ok: false, error: "failed" };
  }
}

const post = (body: object): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

/**
 * The client of real accounts: our own routes, with the signed-in session's bearer. The token comes in as an argument
 * (`loadFeedClient` in feed-engine.ts, from the provider), so this chunk imports nothing of the dashboard's first load
 * (ADR 0104, Budgets).
 */
export function createLiveFeedClient(accessToken: AccessToken): FeedClient {
  return {
    list: () =>
      call(accessToken, "/api/event-feeds", { method: "GET" }, (body) =>
        Array.isArray(body.feeds) ? { available: body.available === true, feeds: body.feeds.flatMap((feed) => asFeedState(feed) ?? []) } : null,
      ),
    lookup: (query, provider = "ticketmaster") =>
      call(accessToken, `/api/event-feeds/lookup?${new URLSearchParams({ provider, q: query }).toString()}`, { method: "GET" }, (body) =>
        Array.isArray(body.artists) ? { artists: body.artists.flatMap((artist) => asArtist(artist) ?? []), match: text(body.match) } : null,
      ),
    connect: (provider, id) => call(accessToken, "/api/event-feeds", post({ provider, id }), (body) => asFeedState(body.feed)),
    sync: (provider, id, reason) =>
      call(accessToken, "/api/event-feeds/sync", post({ provider, id, reason }), (body) => {
        const feed = asFeedState(body.feed);
        return feed ? { feed, changed: body.changed === true } : null;
      }),
  };
}
