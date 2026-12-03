import type { Block, Page } from "@linkyo/blocks";
import { feedHolder, withEventFeeds, withoutStoredSources } from "@linkyo/blocks/event-feeds";
import type * as Feeds from "@linkyo/blocks/event-feeds";
import { feedKey, type EventFeedProvider } from "@linkyo/blocks/rules";

import { FEED_STALE_DAYS, STALE_REFRESH_HOURS } from "@/features/event-feeds/limits";
import type { FeedResult, FeedState } from "@/features/event-feeds/types";

import type { AccessToken, FeedClient } from "./client";
import type { DemoFeedStore } from "./demo-client";
import type { EventFeedsValue, FeedMark } from "./feed-context";

/**
 * Tour dates in the dashboard (ADR 0104): what `EventFeedsProvider` loads once the feeds are wanted (the page names
 * one, an events sheet opens, a preview asks), so the dashboard's first load carries only the provider. It reads the
 * account's connected artists through the feed client (live: our routes; demo: the sample provider in the browser),
 * keeps them, reads old ones again once, and merges them into the preview with the blocks package's merge (in this
 * chunk too; `createFeedEngine` takes it as an argument for the tests). It never throws and never claims a change a
 * client refused.
 *
 * It imports nothing of the dashboard's first load (no account store, no session): the provider hands both in. A chunk
 * loaded later that reaches back into the first load's modules makes the bundler cut those into more, smaller chunks,
 * and the first load grows (ADR 0104, Budgets).
 */

/** The parts of the blocks package's merge the preview and the page list need. */
export type Merge = Pick<typeof Feeds, "withEventFeeds" | "withoutStoredSources" | "feedHolder">;

const HOUR = 3_600_000;
const age = (feed: FeedState, now: Date): number => (feed.syncedAt === null ? Infinity : now.getTime() - Date.parse(feed.syncedAt));

/** A feed creator pages show: not gone, read within FEED_STALE_DAYS (as public_event_feeds hands them out). */
export const shownFeed = (feed: FeedState, now: Date): boolean => feed.status !== "gone" && age(feed, now) <= FEED_STALE_DAYS * 24 * HOUR;

/**
 * The page as visitors see it, with the feeds merged in: stored sources dropped and each feed joined to its block,
 * like the creator page (`toPublicPage`), and a block that names a feed but is left with no show taken out.
 */
export function mergedPreview(page: Page, feeds: readonly FeedState[], merge: Merge, now: Date): Page {
  const merged = merge.withEventFeeds({ ...page, blocks: page.blocks.map(merge.withoutStoredSources) }, feeds.filter((feed) => shownFeed(feed, now)), now);
  return { ...merged, blocks: merged.blocks.filter((block) => block.type !== "events" || block.feed === undefined || block.items.length > 0) };
}

/** The named feeds the dashboard reads again when it opens: older than STALE_REFRESH_HOURS (or never read), not gone. */
export function staleFeeds(feeds: readonly FeedState[], blocks: readonly Block[], now: Date): FeedState[] {
  const named = new Set(blocks.flatMap((block) => (block.type === "events" && block.feed ? [feedKey(block.feed)] : [])));
  return feeds.filter((feed) => named.has(feedKey(feed)) && feed.status !== "gone" && age(feed, now) > STALE_REFRESH_HOURS * HOUR);
}

/**
 * An events block's mark in the page list (spec §3.3): none for a block that names no artist, or whose artist's dates
 * an earlier block shows (`feedHolder`); "check" (`problem`) when this account has not connected the artist (pending),
 * or its dates are not on the page (gone, failing, read too long ago); else the provider's plain mark. Until the feeds
 * are read, and while connecting is off, the plain mark: nothing is known to be wrong.
 */
export function feedMark(
  block: Block,
  blocks: readonly Block[],
  list: { available: boolean; feeds: readonly FeedState[] } | null,
  merge: Pick<Merge, "feedHolder">,
  now: Date,
): FeedMark | null {
  if (block.type !== "events" || block.feed === undefined) return null;
  const ref = block.feed;
  const holder = merge.feedHolder(blocks, ref, now);
  const at = (id: string | null) => blocks.findIndex((candidate) => candidate.id === id);
  if (holder !== null && holder !== block.id && at(holder) < at(block.id)) return null;
  if (!list?.available) return { provider: ref.provider, problem: false };
  const feed = list.feeds.find((held) => feedKey(held) === feedKey(ref));
  return { provider: ref.provider, problem: feed?.status !== "ok" || !shownFeed(feed, now) };
}

const upsert = (feeds: readonly FeedState[], feed: FeedState): FeedState[] =>
  feeds.some((held) => feedKey(held) === feedKey(feed)) ? feeds.map((held) => (feedKey(held) === feedKey(feed) ? feed : held)) : [...feeds, feed];

const isDemoStore = (store: object): store is DemoFeedStore => "eventFeeds" in store && "setEventFeeds" in store;

/**
 * The demo's feed client in a demo build, our routes' with real accounts; each in a chunk of its own. The account store
 * and the session's token come from the provider (`loadFeedClient` in feed-context.tsx), which the team area's editors
 * (no EventFeedsProvider) also use through the events form's panel, to search and to learn whether connecting works.
 */
export async function loadFeedClient(store: { demo: boolean }, token: AccessToken): Promise<FeedClient> {
  if (store.demo && isDemoStore(store)) return (await import("./demo-client")).createDemoFeedClient(store);
  return (await import("./client")).createLiveFeedClient(token);
}

/** The feed client as the engine gets it: how to load it (`loadFeedClient`), and whether it is the demo's sample. */
export interface FeedSource {
  load: () => Promise<FeedClient>;
  sample: boolean;
}

/** What the provider tells the engine whenever it changes. */
export interface FeedView {
  account: string;
  blocks: readonly Block[];
  /** The events block whose sheet is open, or null. */
  sheet: string | null;
  /** The feeds are wanted (`EventFeedsProvider`): only then are they read. */
  wanted: boolean;
}

export interface FeedSnapshot {
  value: EventFeedsValue;
  /** The preview's merge, once the feeds are read. */
  merge: ((page: Page) => Page) | null;
}

export interface FeedEngine {
  subscribe: (listener: () => void) => () => void;
  snapshot: () => FeedSnapshot;
  see: (view: FeedView) => void;
}

/** The provider's engine: the account store and the session's token are all it takes from the first load. */
export function startFeedEngine(store: { demo: boolean }, token: AccessToken): FeedEngine {
  return createFeedEngine({ feedHolder, withEventFeeds, withoutStoredSources }, { load: () => loadFeedClient(store, token), sample: store.demo });
}

/** Feeds refreshed on open in this tab, so each is read again at most once a session (account and feed). */
const refreshedOnOpen = new Set<string>();

export function createFeedEngine(merge: Merge, source: FeedSource, clock: () => Date = () => new Date()): FeedEngine {
  const listeners = new Set<() => void>();
  let client: Promise<FeedClient> | null = null;
  const feeds = () => (client ??= source.load());
  let view: FeedView | null = null;
  let account: string | null = null;
  let held: { available: boolean; feeds: FeedState[] } | null = null;
  let loading = false;
  // A failed read is tried again when an events sheet opens (not when one closes).
  let failed: { sheet: string | null } | null = null;

  /** Takes a feed a client answered with into the list, if it still belongs to the account shown. */
  const keep = (owner: string | null, feed: FeedState) => {
    if (owner !== account || !held) return;
    held = { ...held, feeds: upsert(held.feeds, feed) };
    publish();
  };

  const refresh: EventFeedsValue["refresh"] = async (provider: EventFeedProvider, id: string, reason) => {
    const owner = account;
    const result = await (await feeds()).sync(provider, id, reason);
    if (result.ok) keep(owner, result.value.feed);
    return result;
  };

  /** The panel's "try again" after a failed read (nothing while a read runs or the feeds are in). */
  const reload = () => {
    if (view?.wanted && !held && !loading) read(view.sheet);
  };

  function build(): FeedSnapshot {
    const list = held;
    return {
      value: {
        available: list?.available ?? false,
        loaded: list !== null,
        failed: list === null && failed !== null && !loading,
        sample: source.sample,
        feeds: list?.feeds ?? [],
        feedFor: (ref) => list?.feeds.find((feed) => feed.provider === ref.provider && feed.id === ref.id),
        lookup: async (query, provider) => (await feeds()).lookup(query, provider),
        connect: async (provider, id) => {
          const owner = account;
          const result = await (await feeds()).connect(provider, id);
          if (result.ok) keep(owner, result.value);
          return result;
        },
        refresh,
        reload,
        markFor: (block, blocks, now) => feedMark(block, blocks, list, merge, now),
      },
      merge: list ? (page) => mergedPreview(page, list.feeds, merge, clock()) : null,
    };
  }

  let snapshot = build();
  function publish() {
    snapshot = build();
    for (const listener of listeners) listener();
  }

  /** Feeds the page names and that were read long ago are read again once, quietly (a refusal changes nothing). */
  function refreshStale() {
    if (!held?.available || !view) return;
    for (const feed of staleFeeds(held.feeds, view.blocks, clock())) {
      const key = `${String(account)}:${feedKey(feed)}`;
      if (refreshedOnOpen.has(key)) continue;
      refreshedOnOpen.add(key);
      void refresh(feed.provider, feed.id, "open");
    }
  }

  function read(sheet: string | null) {
    loading = true;
    // A panel that showed the failure shows the wait again.
    if (failed !== null) publish();
    const owner = account;
    void feeds()
      .then((feedClient) => feedClient.list())
      .catch((): FeedResult<never> => ({ ok: false, error: "failed" }))
      .then((result) => {
        if (owner !== account) return;
        loading = false;
        if (!result.ok) {
          failed = { sheet };
          publish();
          return;
        }
        held = { available: result.value.available, feeds: result.value.feeds };
        failed = null;
        publish();
        refreshStale();
      });
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => snapshot,
    see: (next) => {
      view = next;
      // Another account (signed out and in): nothing of the last one is kept.
      if (next.account !== account) {
        account = next.account;
        held = null;
        loading = false;
        failed = null;
        publish();
      }
      const retry = failed === null || (next.sheet !== null && failed.sheet !== next.sheet);
      if (next.wanted && !held && !loading && retry) read(next.sheet);
      refreshStale();
    },
  };
}
