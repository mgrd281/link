"use client";

import type { Block, Page } from "@linkyo/blocks";
import { hasFeedBlock, type EventFeedProvider } from "@linkyo/blocks/rules";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { accountStore } from "@/features/account/store";
import type { FeedResult, FeedState, LookupResult } from "@/features/event-feeds/types";
import { accessToken } from "@/lib/supabase/access-token";

import { useSite, type Editing } from "../site-context";
import type { FeedClient } from "./client";
import type { FeedEngine, FeedSnapshot } from "./feed-engine";

/**
 * Tour dates in the dashboard (ADR 0104): the signed-in account's connected artists, for the events sheet's panel and
 * for the preview. Mounted inside SiteProvider, around its children. It is on the dashboard's first load, so it only
 * decides when the feeds are wanted (the page names one, an events sheet opens, a preview asks) and then loads the
 * rest: the engine (`feed-engine.ts`: reading, connecting, refreshing) and the merge, by dynamic import.
 *
 * What those chunks need of the first load (the account store, the session's token) goes in from here as arguments:
 * a later chunk that imports a first-load module makes the bundler split the first load into more, smaller chunks,
 * which costs more than the code itself (ADR 0104, Budgets).
 */

export interface EventFeedsValue {
  /** Whether connecting works here (false: "coming soon", or the feeds are not read yet). */
  available: boolean;
  /** The feeds were read for this account (until then `available` is false and `feeds` empty). */
  loaded: boolean;
  /** Reading them failed (no connection, a refusal); `reload` tries again. */
  failed: boolean;
  /** The demo: the feeds come from the fictional sample provider, never from Ticketmaster. */
  sample: boolean;
  feeds: readonly FeedState[];
  feedFor(ref: { provider: string; id: string }): FeedState | undefined;
  lookup(query: string, provider?: EventFeedProvider): Promise<FeedResult<LookupResult>>;
  connect(provider: EventFeedProvider, id: string): Promise<FeedResult<FeedState>>;
  refresh(provider: EventFeedProvider, id: string, reason: "button" | "open"): Promise<FeedResult<{ feed: FeedState; changed: boolean }>>;
  /** Reads the feeds again after a failed read. */
  reload(): void;
  /** The page list's mark of a block (spec §3.3), or null: see `feedMark` in feed-engine.ts. */
  markFor(block: Block, blocks: readonly Block[], now: Date): FeedMark | null;
}

/** An events block's mark in the page list: the provider's name, and whether its dates need a look ("prüfen"). */
export interface FeedMark {
  provider: EventFeedProvider;
  problem: boolean;
}

interface Context {
  /** Undefined until the engine is in and has a snapshot. */
  value: EventFeedsValue | undefined;
  merge: FeedSnapshot["merge"];
  /** A preview shows a page that names a feed: read them. */
  want: () => void;
}

const FeedsContext = createContext<Context | null>(null);

/**
 * The account's connected artists: null outside the dashboard's own editor (the team area has none), undefined while
 * the engine is not in yet (the panel shows them as being read: `READING` in feed-panel-lazy.tsx).
 */
export function useEventFeeds(): EventFeedsValue | null | undefined {
  const context = useContext(FeedsContext);
  return context ? context.value : null;
}

/** The events block whose sheet is open (a new one too), or null. */
export function openEventsSheet(editing: Editing, blocks: readonly Block[]): string | null {
  const block = editing?.mode === "create" ? editing.block : editing ? blocks.find((candidate) => candidate.id === editing.id) : undefined;
  return block?.type === "events" ? block.id : null;
}

const none = () => null;
const idle = () => () => undefined;

/**
 * The feed client (the demo's or our routes'), which the engine picks in its own chunk: from here it gets only the
 * account store and the session's token. The team area's editors (no EventFeedsProvider) get it through the events
 * form's panel, to search and to learn whether connecting works.
 */
export const loadFeedClient = (): Promise<FeedClient> => import("./feed-engine").then((engine) => engine.loadFeedClient(accountStore, accessToken));

const loadEngine = () => import("./feed-engine").then((engine) => engine.startFeedEngine(accountStore, accessToken));

export function EventFeedsProvider({ children }: { children: ReactNode }) {
  const { account, doc, editing } = useSite();
  const [asked, setAsked] = useState(false);
  const [engine, setEngine] = useState<FeedEngine | null>(null);
  const sheet = openEventsSheet(editing, doc.blocks);
  const wanted = asked || sheet !== null || hasFeedBlock(doc.blocks);
  useEffect(() => {
    if (wanted && !engine) void loadEngine().then(setEngine, () => undefined);
  }, [engine, wanted]);
  useEffect(() => {
    engine?.see({ account: account.id, blocks: doc.blocks, sheet, wanted });
  }, [account.id, doc.blocks, engine, sheet, wanted]);
  const snapshot = useSyncExternalStore(engine?.subscribe ?? idle, engine?.snapshot ?? none, none);
  const want = useCallback(() => setAsked(true), []);
  const context = useMemo<Context>(() => ({ value: snapshot?.value, merge: snapshot?.merge ?? null, want }), [snapshot, want]);
  return <FeedsContext.Provider value={context}>{children}</FeedsContext.Provider>;
}

/**
 * The page with its connected artists' shows merged in, for the preview (spec §8): blocks that name a feed and are
 * left with no show are taken out. The page itself outside the provider and until the feeds are read; a page that
 * names a feed asks for them.
 */
export function useFeedMerge(page: Page): Page {
  const context = useContext(FeedsContext);
  const named = hasFeedBlock(page.blocks);
  const want = context?.want;
  useEffect(() => {
    if (named) want?.();
  }, [named, want]);
  const merge = context?.merge ?? null;
  return useMemo(() => (merge && named ? merge(page) : page), [merge, named, page]);
}
