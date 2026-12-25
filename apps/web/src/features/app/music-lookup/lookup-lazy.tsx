"use client";

import type { BlockOf } from "@linkyo/blocks";
import { Skeleton } from "@linkyo/ui";
import dynamic from "next/dynamic";

import { accessToken } from "@/lib/supabase/access-token";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * The smart music link (ADR 0123) at the top of the music block's sheet: the panel loads the first time a music
 * sheet shows it (`next/dynamic`), so neither the dashboard's first load nor any other sheet carries it. Until it is
 * in, a grey placeholder of its height holds its place, so the form below does not jump. What the panel needs of the
 * dashboard (demo or real accounts, the session's token) is read here and handed down, so the panel's chunk imports
 * none of the first load's modules.
 */

type Music = BlockOf<"music">;

function LookupSkeleton() {
  return (
    <div className="grid gap-4 rounded-lg border border-line p-4">
      <Skeleton className="h-6 w-1/2" />
      <div className="grid gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <Skeleton className="h-12 w-full rounded-md" />
      <Skeleton className="h-10 w-32 rounded-md" />
    </div>
  );
}

const MusicLookupPanel = dynamic(() => import("./panel"), { ssr: false, loading: () => <LookupSkeleton /> });

export function MusicLookupLazy({ block, onChange }: { block: Music; onChange: (block: Music) => void }) {
  return <MusicLookupPanel block={block} onChange={onChange} demo={!supabaseEnabled} accessToken={accessToken} />;
}
