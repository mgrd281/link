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

/**
 * The team's decision on the kit: `hidden`, and `known` once it is in (at once for the demo, which has no team
 * decisions, and without real accounts). Read once per visit, never retried; a failed read counts as not hidden.
 */
export function useKitModeration(): { hidden: boolean; known: boolean } {
  const [answer, setAnswer] = useState<boolean | null>(() => (!supabaseEnabled || accountStore.demo ? false : null));
  useEffect(() => {
    if (!supabaseEnabled || accountStore.demo) return;
    let live = true;
    void browserSupabase()
      .rpc("my_moderation")
      .then(
        ({ data, error }) => {
          if (live) setAnswer(!error && kitHiddenIn(data));
        },
        () => {
          if (live) setAnswer(false);
        },
      );
    return () => {
      live = false;
    };
  }, []);
  return { hidden: answer === true, known: answer !== null };
}

/** Whether the team hid the kit (`useKitModeration`): false until its answer is in. */
export const useKitHidden = (): boolean => useKitModeration().hidden;
