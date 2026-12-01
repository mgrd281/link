"use client";

import { useEffect, useState } from "react";

import { accountStore } from "@/features/account/store";
import { MEDIA_KIT_TARGET } from "@/features/moderation/types";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

/*
 * Whether the Linkyo team has hidden this creator's media kit (ADR 0095, P2): `my_moderation()` lists the
 * decisions in force on the signed-in account, and a hidden kit is a `hide_block` decision for the kit's own id.
 * Brands then cannot open it, even while its owner keeps it switched on, so the editor says so.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** True when `my_moderation()`'s answer holds a decision in force that hides the kit. Anything else reads as not hidden. */
export const kitHiddenIn = (answer: unknown): boolean =>
  Array.isArray(answer) && answer.some((decision) => isRecord(decision) && decision.action === "hide_block" && decision.blockId === MEDIA_KIT_TARGET);

/** Real accounts only (the demo has no team decisions); read once per visit of the editor, never retried. */
export function useKitHidden(): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!supabaseEnabled || accountStore.demo) return;
    let live = true;
    void browserSupabase()
      .rpc("my_moderation")
      .then(({ data, error }) => {
        if (live && !error) setHidden(kitHiddenIn(data));
      });
    return () => {
      live = false;
    };
  }, []);
  return hidden;
}
