"use client";

import type { Block, BlockOf } from "@linkyo/blocks";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

import { useMyModeration } from "../moderation-state";
import { useSite } from "../site-context";
import type { FeedResult } from "@/features/event-feeds/types";

import type { FeedClient } from "./client";
import { loadFeedClient, useEventFeeds, type EventFeedsValue } from "./feed-context";
import { feedHint, type FeedHint } from "./feed-hint";
import { livePage, type LivePage } from "./live-page";
import { PanelSkeleton } from "./panel-skeleton";

/**
 * Tour dates in the events form (ADR 0104, spec §3.1): the panel that connects an artist, loaded the first time an
 * events sheet shows it (`next/dynamic`), so neither the dashboard's first load nor any other sheet carries it. Until
 * it is in, a placeholder of its height holds its place, so the form below does not jump. What the panel needs of the
 * dashboard is read here and handed down, so the panel's chunk imports none of the first load's modules.
 */

type Events = BlockOf<"events">;

export interface FeedPanelProps {
  block: Events;
  onChange: (block: Events) => void;
  /** What a pasted artist link told the Add sheet (`feed-hint.ts`). */
  hint?: FeedHint | undefined;
  /** The page's blocks, and where a new block will go (its create index), for "an earlier block shows these dates". */
  blocks: readonly Block[];
  at: number | undefined;
  /**
   * The page visitors get now (`livePage`: publishing's `shownPage` and the team's decisions in force). A synced row
   * says what the page does with it only for a show that page shows (`shownOnPage`).
   */
  live: LivePage;
  /** The account's connected artists; null outside the dashboard's own editor (the team area's prepare mode). */
  feeds: EventFeedsValue | null;
  /** The feed client, which the team area's prepare mode asks itself. */
  loadFeedClient: () => Promise<FeedClient>;
}

/**
 * The feeds until the provider's engine is in: nothing read, nothing to connect (the panel waits). It lives here, not
 * in the provider, because only this chunk reads it (ADR 0104, Budgets).
 */
const unavailable = (): Promise<FeedResult<never>> => Promise.resolve({ ok: false, error: "unavailable" });
const READING: EventFeedsValue = {
  available: false,
  loaded: false,
  failed: false,
  sample: false,
  feeds: [],
  feedFor: () => undefined,
  lookup: unavailable,
  connect: unavailable,
  refresh: unavailable,
  reload: () => undefined,
  markFor: () => null,
};

const FeedPanel = dynamic(() => import("./feed-panel"), { ssr: false, loading: () => <PanelSkeleton /> });

export function FeedPanelLazy({ block, onChange }: Pick<FeedPanelProps, "block" | "onChange">) {
  const { doc, site, editing } = useSite();
  const feeds = useEventFeeds();
  // The hint is attached to the block the sheet opened with; every draft after it is a new object without one.
  const [hint] = useState(() => feedHint(block));
  // The team's decisions on the account (ADR 0092), asked only in the creator's own editor (the team area's prepare
  // mode has no feeds: `feeds` null) and once the block names an artist; until the answer is in, no row claims the page.
  const moderation = useMyModeration({ enabled: feeds !== null && block.feed !== undefined });
  const live = useMemo(() => livePage(doc, site.release, moderation), [doc, site.release, moderation]);
  return (
    <FeedPanel
      block={block}
      onChange={onChange}
      hint={hint}
      blocks={doc.blocks}
      at={editing?.mode === "create" ? editing.index : undefined}
      live={live}
      feeds={feeds === undefined ? READING : feeds}
      loadFeedClient={loadFeedClient}
    />
  );
}
