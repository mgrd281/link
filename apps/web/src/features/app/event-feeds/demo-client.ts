import { ticketmasterArtist } from "@linkyo/blocks/event-feeds";
import { EVENT_FEED_ID, isEventFeedProvider, type EventFeedProvider } from "@linkyo/blocks/rules";

import type { DemoFeed, LocalAccountStore } from "@/features/account/local-store";
import { FEEDS_PER_ACCOUNT, SYNC_NOW_GAP_SECONDS } from "@/features/event-feeds/limits";
import type { FeedArtist, FeedResult, FeedState } from "@/features/event-feeds/types";

import type { FeedClient } from "./client";
import { SAMPLE_ARTISTS, sampleArtist, sampleFeed } from "./sample";

/**
 * Tour dates in the demo (ADR 0104, spec §12.3): the feed client answered in the browser, from the fictional sample
 * provider (`sample.ts`). Nothing leaves the browser: no request to our routes, none to Ticketmaster. The connected
 * artists live in the demo store's own record of the account (`LocalAccountStore.eventFeeds`), so its storage handling,
 * its export and its account deletion cover them; there is no storage key of its own.
 *
 * It behaves as the routes do where the creator can tell: the same refusals (`invalid`, `invalidLink`, `notFound`,
 * `tooMany`, `tooSoon` within five minutes of the last read), and a connect that could not be stored is a refusal,
 * never a success. The search knows only the sample artists. "Update now" moves one show's time, so it visibly changes
 * something; how often a feed was read is kept for the session only.
 */

/** What the demo client needs of the demo store. */
export type DemoFeedStore = Pick<LocalAccountStore, "eventFeeds" | "setEventFeeds">;

const QUERY_MIN = 2;
const QUERY_MAX = 200;
const RESULTS_MAX = 10;
/** Something typed as an address: a scheme, `www.`, or a host followed by a path (as the lookup route reads it). */
const LOOKS_LIKE_LINK = /^(?:[a-z][a-z\d+.-]*:\/\/|www\.|[^\s/]+\.[a-z]{2,}\/)/i;

/** Case, accents, hyphens and spacing folded: "Kollektiv-Ostwind" finds "Kollektiv Ostwind". */
const fold = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A stored entry the client can use (a demo store edited by hand may hold anything). */
function usable(feed: unknown): feed is DemoFeed {
  if (typeof feed !== "object" || feed === null) return false;
  const { provider, id, name, url, connectedAt } = feed as Record<string, unknown>;
  return (
    typeof provider === "string" &&
    isEventFeedProvider(provider) &&
    typeof id === "string" &&
    EVENT_FEED_ID.test(id) &&
    typeof name === "string" &&
    (url === null || typeof url === "string") &&
    typeof connectedAt === "string"
  );
}

const key = (provider: string, id: string): string => `${provider}:${id}`;

/** A sample artist as the lookup route answers one. */
const asResult = ({ provider, id, name, url, genre, upcoming }: FeedArtist): FeedArtist => ({ provider, id, name, url, genre, upcoming });

export function createDemoFeedClient(store: DemoFeedStore, now: () => Date = () => new Date()): FeedClient {
  /** When each feed was last read in this session, and how often "update now" ran (it moves a show's time). */
  const reads = new Map<string, { at: number; revision: number }>();
  const stored = (): DemoFeed[] => (store.eventFeeds() as unknown[]).filter(usable);

  /** The feed as the dashboard reads it: the sample shows at `at`, read when this session last read it (else at connect). */
  function state(feed: DemoFeed, at: Date): FeedState {
    const read = reads.get(key(feed.provider, feed.id));
    const sample = sampleFeed(feed.id, at, read?.revision ?? 0);
    if (sample.status === "gone") return { ...sample, name: feed.name, url: feed.url };
    const connected = Date.parse(feed.connectedAt);
    const syncedAt = read ? new Date(read.at).toISOString() : Number.isNaN(connected) ? null : new Date(connected).toISOString();
    return { ...sample, syncedAt };
  }

  return {
    list: () => {
      const at = now();
      return Promise.resolve({ ok: true, value: { available: true, feeds: stored().map((feed) => state(feed, at)) } });
    },

    lookup: (query, provider = "ticketmaster") => {
      const q = query.trim();
      if (!isEventFeedProvider(provider) || q.length < QUERY_MIN || q.length > QUERY_MAX) return Promise.resolve({ ok: false, error: "invalid" });
      let search = q;
      let linked: string | null = null;
      if (LOOKS_LIKE_LINK.test(q)) {
        const link = ticketmasterArtist(/^[a-z][a-z\d+.-]*:\/\//i.test(q) ? q : `https://${q}`);
        if (!link) return Promise.resolve({ ok: false, error: "invalidLink" });
        if (link.query === "") return Promise.resolve({ ok: true, value: { artists: [], match: null } });
        search = link.query;
        linked = fold(link.query);
      }
      const wanted = fold(search);
      const artists = wanted === "" ? [] : SAMPLE_ARTISTS.filter((artist) => fold(artist.name).includes(wanted)).slice(0, RESULTS_MAX);
      // A pasted link names its artist by the one result whose name is the link's name (sample ids are not the link's).
      const named = linked === null ? [] : artists.filter((artist) => fold(artist.name) === linked);
      return Promise.resolve({ ok: true, value: { artists: artists.map(asResult), match: named.length === 1 ? (named[0]?.id ?? null) : null } });
    },

    connect: (provider: EventFeedProvider, id: string): Promise<FeedResult<FeedState>> => {
      if (!isEventFeedProvider(provider) || !EVENT_FEED_ID.test(id)) return Promise.resolve({ ok: false, error: "invalid" });
      const artist = sampleArtist(id);
      if (!artist) return Promise.resolve({ ok: false, error: "notFound" });
      const feeds = stored();
      const wanted = key(provider, id);
      const known = feeds.some((feed) => key(feed.provider, feed.id) === wanted);
      if (!known && feeds.length >= FEEDS_PER_ACCOUNT) return Promise.resolve({ ok: false, error: "tooMany", max: FEEDS_PER_ACCOUNT });
      const at = now();
      const entry: DemoFeed = { provider, id, name: artist.name, url: artist.url, connectedAt: at.toISOString() };
      store.setEventFeeds(known ? feeds.map((feed) => (key(feed.provider, feed.id) === wanted ? entry : feed)) : [...feeds, entry]);
      // Read back: a write that did not land (no storage, a full one) is never answered as connected.
      const saved = stored().find((feed) => key(feed.provider, feed.id) === wanted && feed.connectedAt === entry.connectedAt);
      if (!saved) return Promise.resolve({ ok: false, error: "failed" });
      reads.set(wanted, { at: at.getTime(), revision: 0 });
      return Promise.resolve({ ok: true, value: state(saved, at) });
    },

    sync: (provider, id, reason) => {
      const feed = stored().find((candidate) => key(candidate.provider, candidate.id) === key(provider, id));
      if (!feed) return Promise.resolve({ ok: false, error: "notFound" });
      const at = now();
      const read = reads.get(key(provider, id));
      const last = read?.at ?? Date.parse(feed.connectedAt);
      const wait = Number.isNaN(last) ? 0 : last + SYNC_NOW_GAP_SECONDS * 1000 - at.getTime();
      if (wait > 0) return Promise.resolve({ ok: false, error: "tooSoon", retryAfter: Math.ceil(wait / 1000) });
      // The sample is always current: a refresh on open only stamps the read; "update now" moves one show's time.
      const changed = reason === "button" && sampleArtist(id) !== undefined;
      reads.set(key(provider, id), { at: at.getTime(), revision: (read?.revision ?? 0) + (changed ? 1 : 0) });
      return Promise.resolve({ ok: true, value: { feed: state(feed, at), changed } });
    },
  };
}
