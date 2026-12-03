"use client";

import type { BlockOf } from "@linkyo/blocks";
import { Skeleton } from "@linkyo/ui";
import dynamic from "next/dynamic";
import { useState } from "react";

import { feedHint, type FeedHint } from "./feed-hint";

/**
 * Tour dates in the events form (ADR 0104, spec §3.1): the panel that connects an artist, loaded the first time an
 * events sheet shows it (`next/dynamic`), so neither the dashboard's first load nor any other sheet carries it. Until
 * it is in, a placeholder of its height holds its place, so the form below does not jump.
 */

type Events = BlockOf<"events">;

export interface FeedPanelProps {
  block: Events;
  onChange: (block: Events) => void;
  /** What a pasted artist link told the Add sheet (`feed-hint.ts`). */
  hint?: FeedHint | undefined;
}

/** The panel's search state in grey: title (unless the panel already shows its own), lead, field and button. */
export function PanelSkeleton({ title = true }: { title?: boolean }) {
  return (
    <div className="grid gap-4">
      {title ? <Skeleton className="h-6 w-1/2" /> : null}
      <div className="grid gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="flex items-end gap-2">
        <Skeleton className="h-12 flex-1 rounded-md" />
        <Skeleton className="h-10 w-24 rounded-md" />
      </div>
    </div>
  );
}

const FeedPanel = dynamic(() => import("./feed-panel"), { ssr: false, loading: () => <PanelSkeleton /> });

export function FeedPanelLazy({ block, onChange }: Omit<FeedPanelProps, "hint">) {
  // The hint is attached to the block the sheet opened with; every draft after it is a new object without one.
  const [hint] = useState(() => feedHint(block));
  return <FeedPanel block={block} onChange={onChange} hint={hint} />;
}
