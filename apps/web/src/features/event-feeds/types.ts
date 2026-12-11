import type { FeedShow } from "@linkyo/blocks/event-feeds";
import type { EventFeedProvider } from "@linkyo/blocks/rules";

/**
 * Tour dates from ticket providers (ADR 0104): the shapes the routes answer and the dashboard reads. Types only (no
 * server import, no Zod), so the dashboard's client code may import this file; rows.ts parses into these shapes.
 */

/** An artist as a provider lists it (lookup results). */
export interface FeedArtist {
  provider: EventFeedProvider;
  id: string;
  name: string;
  /** The artist's page at the provider (https, a ticket host), or null. */
  url: string | null;
  /** "Musik", "Comedy": the provider's own word, shown as given (at most 40 characters). */
  genre: string | null;
  /** How many upcoming shows the provider lists, when it says. */
  upcoming: number | null;
}

/** Why a provider could not be read: never the artist's fault, so the feed keeps its shows. */
export type FeedProblem = "rateLimited" | "upstream" | "timeout" | "unauthorized";

/** A feed's last failure as event_feed_failed records it: a provider problem, an unknown artist or our spent quota. */
export type FeedErrorCode = FeedProblem | "notFound" | "quota";

/** One connected artist of the signed-in account, as GET /api/event-feeds and the connect and sync routes answer it. */
export interface FeedState {
  provider: EventFeedProvider;
  id: string;
  name: string;
  url: string | null;
  items: FeedShow[];
  /** How many upcoming shows the provider has (it may be more than the 100 kept). */
  total: number | null;
  /** "error" after three failures in a row; "gone" when the provider no longer knows the artist. */
  status: "ok" | "error" | "gone";
  lastError: FeedErrorCode | null;
  /** The last successful read (ISO), or null. */
  syncedAt: string | null;
  /**
   * The ids of `items` that are new: a read after the connect listed them for the first time in the last FRESH_DAYS
   * (event_feed_seen; ADR 0104, "Follow-up: new shows"). In the order of `items`, each once; [] when none or unknown.
   * The dashboard marks only those the merged list shows (`freshOnPage`); nothing is ever sent from it.
   */
  fresh: string[];
}

/** GET /api/event-feeds/lookup: at most 10 artists, and the one a pasted artist link names, if any. */
export interface LookupResult {
  artists: FeedArtist[];
  match: string | null;
}

/** Every refusal the feed routes answer with (`{ ok: false, error }`). */
export type FeedApiError =
  | "invalid"
  | "invalidLink"
  | "unauthorized"
  | "rateLimited"
  | "accountQuota"
  | "unavailable"
  | "quota"
  | "notFound"
  | "tooMany"
  | "inactive"
  | "failed"
  | "tooSoon"
  | "busy";

/** What a feed client hands back: the value, or the refusal with its wait (seconds) or limit. */
export type FeedResult<T> = { ok: true; value: T } | { ok: false; error: FeedApiError; retryAfter?: number; max?: number };
