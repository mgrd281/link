import { feedShowSchema } from "@linkyo/blocks";
import type { EventFeed, FeedShow } from "@linkyo/blocks/event-feeds";
import { EVENT_FEED_ID, EVENT_FEED_NAME_MAX, EVENT_FEED_PROVIDERS, MAX_EVENT_DATES } from "@linkyo/blocks/rules";
import * as z from "zod";

import type { FeedErrorCode, FeedState } from "./types";

/**
 * Tour dates from ticket providers (ADR 0104): what comes back from public.event_feeds, parsed before anything shows
 * it. Feeds are our own rows, written only by the server, but a page never trusts a database answer it did not check:
 * a show that does not pass `feedShowSchema` is dropped, a feed with an unknown provider or id is dropped whole.
 * Used by the routes and by loadPublicPage (server code); the dashboard reads the routes' answers through types.ts.
 */

/**
 * The columns GET /api/event-feeds and the sync route read. Every one is in the migration's column grant to
 * `authenticated` (owners and the team read under RLS; rows.test.ts compares the two), never the job's bookkeeping.
 */
export const FEED_COLUMNS = "provider, external_id, name, url, items, upstream_total, status, last_error, synced_at";

const FEED_ERROR_CODES = ["rateLimited", "upstream", "timeout", "unauthorized", "notFound", "quota"] as const satisfies readonly FeedErrorCode[];

/** A count the provider gave, or null for anything else. */
const total = z.number().int().nonnegative().nullable().optional().catch(null);
/** A time as Postgres hands it out ("…+00:00", microseconds), as ISO; null when it is no time. */
const time = z
  .string()
  .nullable()
  .optional()
  .catch(null)
  .transform((value) => {
    if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return null;
    return new Date(value).toISOString();
  });
const feedId = z.string().regex(EVENT_FEED_ID);

/** The shows that pass the schema, each id once, at most MAX_EVENT_DATES (the table holds no more). */
function parseShows(raw: unknown): FeedShow[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const shows: FeedShow[] = [];
  for (const item of raw) {
    const parsed = feedShowSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    shows.push(parsed.data);
    if (shows.length === MAX_EVENT_DATES) break;
  }
  return shows;
}

const feedSchema = z.object({ provider: z.enum(EVENT_FEED_PROVIDERS), id: feedId, items: z.unknown(), total, syncedAt: time });

/**
 * public_event_feeds() as feeds to merge: an array of {provider, id, items, total, syncedAt}. A feed with an unknown
 * provider or an id that is not one is dropped, and so is each show that does not pass `feedShowSchema`. Each feed
 * once (the first). Anything that is not an array gives [].
 */
export function parseFeeds(raw: unknown): EventFeed[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const feeds: EventFeed[] = [];
  for (const entry of raw) {
    const parsed = feedSchema.safeParse(entry);
    if (!parsed.success) continue;
    const { provider, id } = parsed.data;
    const key = `${provider}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    feeds.push({ provider, id, items: parseShows(parsed.data.items), total: parsed.data.total ?? null, syncedAt: parsed.data.syncedAt });
  }
  return feeds;
}

const stateSchema = z.object({
  provider: z.enum(EVENT_FEED_PROVIDERS),
  id: feedId,
  name: z.string().trim().min(1).max(EVENT_FEED_NAME_MAX),
  url: z.string().regex(/^https:\/\//).max(2048).nullable().optional().catch(null),
  items: z.unknown(),
  total,
  status: z.enum(["ok", "error", "gone"]),
  lastError: z.enum(FEED_ERROR_CODES).nullable().optional().catch(null),
  syncedAt: time,
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The new shows of an account's feeds by feed (`freshByFeed`): `provider:id` to show ids. */
export type FreshShows = ReadonlyMap<string, readonly string[]>;

const freshKey = (provider: string, id: string) => `${provider}:${id}`;

/**
 * What server/fresh.ts reads (ADR 0104, "Follow-up: new shows"): event_feed_seen's show id with its feed's provider and
 * artist id, through the foreign key. Every column is in the migrations' column grants to `authenticated` (rows.test.ts).
 */
export const SEEN_COLUMNS = "show_id, event_feeds!inner(provider, external_id)";

const seenSchema = z.object({ show_id: feedId, event_feeds: z.object({ provider: z.enum(EVENT_FEED_PROVIDERS), external_id: feedId }) });

/**
 * The rows of SEEN_COLUMNS (the new shows of an account, as server/fresh.ts selects them) by feed: `provider:id` to the
 * show ids, each once. A row that does not parse is dropped; anything that is not an array gives an empty map.
 */
export function freshByFeed(raw: unknown): Map<string, string[]> {
  const byFeed = new Map<string, string[]>();
  if (!Array.isArray(raw)) return byFeed;
  for (const row of raw) {
    const parsed = seenSchema.safeParse(row);
    if (!parsed.success) continue;
    const key = freshKey(parsed.data.event_feeds.provider, parsed.data.event_feeds.external_id);
    const ids = byFeed.get(key) ?? [];
    if (!ids.includes(parsed.data.show_id)) ids.push(parsed.data.show_id);
    byFeed.set(key, ids);
  }
  return byFeed;
}

/**
 * One feed of an account as the dashboard reads it, from either shape: a table row (FEED_COLUMNS, snake case) or the
 * object event_feed_connect answers ({provider, id, name, url, items, total, status, lastError, syncedAt}). Null when
 * it is neither (unknown provider, a bad id, no name, an unknown status); a show that does not pass the schema is
 * dropped, an unknown error code reads as null. `fresh` holds the account's new shows (`freshByFeed`); the feed keeps
 * those of its own that it still lists, in the order of its shows.
 */
export function toFeedState(raw: unknown, fresh: FreshShows = new Map()): FeedState | null {
  if (!isRecord(raw)) return null;
  const shaped =
    "external_id" in raw
      ? {
          provider: raw.provider,
          id: raw.external_id,
          name: raw.name,
          url: raw.url,
          items: raw.items,
          total: raw.upstream_total,
          status: raw.status,
          lastError: raw.last_error,
          syncedAt: raw.synced_at,
        }
      : raw;
  const parsed = stateSchema.safeParse(shaped);
  if (!parsed.success) return null;
  const { provider, id, name, url, status, lastError, syncedAt } = parsed.data;
  const items = parseShows(parsed.data.items);
  const isNew = new Set(fresh.get(freshKey(provider, id)) ?? []);
  return {
    provider,
    id,
    name,
    url: url ?? null,
    items,
    total: parsed.data.total ?? null,
    status,
    lastError: lastError ?? null,
    syncedAt,
    fresh: items.filter((show) => isNew.has(show.id)).map((show) => show.id),
  };
}
