import "server-only";

import type { FeedShow } from "@linkyo/blocks/event-feeds";
import type { EventFeedProvider } from "@linkyo/blocks/rules";

import type { FeedArtist } from "../types";

import { ticketmasterBase } from "./config";
import { createTicketmaster } from "./ticketmaster";

export { FeedUnavailable } from "./unavailable";

/**
 * Tour dates from ticket providers (ADR 0104): one interface for every provider, so Eventim or Bandsintown later is a
 * new implementation, a row in EVENT_FEED_PROVIDERS and FEED_PROVIDER_NAMES, and the SQL check (skill
 * linkyo-event-feeds). Only our server talks to a provider; every method throws only FeedUnavailable. (Named
 * FeedProvider here: `EventFeedProvider` is the provider id type of @linkyo/blocks/rules.)
 */

/** A provider's upcoming shows of one artist: at most MAX_EVENT_DATES, and how many it has in all. */
export interface FeedShows {
  items: FeedShow[];
  total: number;
}

export interface FeedProvider {
  readonly id: EventFeedProvider;
  /** At most 10 artists for a typed name. */
  search(query: string, options: { signal: AbortSignal }): Promise<FeedArtist[]>;
  /** One artist by id; null when the provider does not know it. */
  artist(id: string, options: { signal: AbortSignal }): Promise<FeedArtist | null>;
  /**
   * The artist's upcoming shows: not ended at `now` at their venue (feedShowEnded from @linkyo/blocks/event-feeds;
   * without a zone, ADR 0097's 36 hours), in date order, at most MAX_EVENT_DATES; null when unknown.
   */
  shows(id: string, options: { now: Date; signal: AbortSignal }): Promise<FeedShows | null>;
  /** A pasted address at this provider that names an artist: what to search for, and the id to match. */
  fromLink(url: string): { query: string; artistId: string } | null;
  /**
   * Which result a pasted link names: the one whose provider address carries the id, else the only one whose folded
   * name equals the link's name, else none (two equal names are not a match).
   */
  linkMatch(artists: readonly FeedArtist[], link: { query: string; artistId: string }): string | null;
}

/**
 * An artist's shows as the job and "Jetzt aktualisieren" store them: `shows`, and, only when that lists none at all,
 * whether the provider still knows the artist. The Discovery API answers the events of an artist it no longer knows
 * with an empty page (200), not a 404; only the artist lookup answers 404 (ADR 0104, Sync). `more` is asked before
 * that second call and takes it from the day's quota: false, or a lookup that fails, keeps the empty list (the next
 * read asks again), so a call the quota has no room for is never made. null: the provider does not know the artist.
 */
export async function readShows(provider: FeedProvider, id: string, options: { now: Date; signal: AbortSignal }, more: () => Promise<boolean>): Promise<FeedShows | null> {
  const shows = await provider.shows(id, options);
  if (shows === null || shows.items.length > 0 || shows.total > 0) return shows;
  if (!(await more())) return shows;
  try {
    return (await provider.artist(id, { signal: options.signal })) === null ? null : shows;
  } catch {
    return shows;
  }
}

type Env = Readonly<Record<string, string | undefined>>;

/** How each provider is made from the environment: null while it is not configured. */
const FACTORIES: Readonly<Record<EventFeedProvider, (env: Env) => FeedProvider | null>> = {
  ticketmaster: (env) => {
    const key = env.TICKETMASTER_API_KEY?.trim() ?? "";
    const base = ticketmasterBase(env);
    return key !== "" && base !== null ? createTicketmaster({ base, key }) : null;
  },
};

/** The configured provider, or null: no key, a refused base address, or a provider this server does not know. */
export function providerFor(id: EventFeedProvider, env: Env = process.env): FeedProvider | null {
  const make = Object.hasOwn(FACTORIES, id) ? FACTORIES[id] : undefined;
  return make ? make(env) : null;
}
