"use client";

import { useEffect, useState } from "react";

import { accountStore } from "@/features/account/store";
import type { InForce } from "@/features/moderation/types";
import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

/*
 * The Linkyo team's decisions in force on the signed-in account (ADR 0092), as the dashboard reads them:
 * `my_moderation()` lists them (lifted decisions and dismissals are not listed). The media kit's editor reads whether
 * the kit is hidden (media-kit/moderation.ts); "View my page" reads whether the page or the project it shows is, so
 * it never offers a QR code that leads visitors to "not found" (ADR 0101, desktop-qr-owner.ts).
 */

/** The team's answer and whether it is in. `answer` is `my_moderation()`'s data as it came: read it with the helpers below. */
export interface MyModeration {
  answer: unknown;
  known: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The decisions in an answer (`InForce`, read field by field): the objects of its list. Anything else holds none. */
const decisionsIn = (answer: unknown): Record<string, unknown>[] => (Array.isArray(answer) ? answer.filter(isRecord) : []);

/** The decisions that take the whole page off the web. */
const PAGE_GONE: readonly unknown[] = ["unpublish", "suspend"] satisfies InForce["action"][];
const BLOCK_HIDDEN: InForce["action"] = "hide_block";

/** True when the answer holds a decision in force that takes the whole page off the web: `unpublish` or `suspend`. */
export const pageHiddenIn = (answer: unknown): boolean => decisionsIn(answer).some((decision) => PAGE_GONE.includes(decision.action));

/** True when the answer holds a `hide_block` decision for this block id. Anything else reads as not hidden. */
export const blockHiddenIn = (answer: unknown, blockId: string): boolean =>
  decisionsIn(answer).some((decision) => decision.action === BLOCK_HIDDEN && decision.blockId === blockId);

/** The answer of an account the team cannot have decided on: the demo, and builds without real accounts. */
const NOTHING_HIDDEN: MyModeration = { answer: [], known: true };

/**
 * The team's decisions on this account, asked once per visit (each screen that uses it asks when it opens) and never
 * retried once answered. The demo and builds without Supabase answer at once with nothing hidden. A failed read counts
 * as nothing hidden: the team's decision is applied by the database to what visitors see either way.
 *
 * `enabled: false` asks nothing while the answer would change nothing on the screen ("View my page" while its QR box
 * cannot show: a paused page, the box switched off), so a database without `my_moderation()` yet (production runs ahead
 * of the hosted database, build plan §1) is not asked in vain; the answer stays unknown until it is enabled.
 */
export function useMyModeration({ enabled = true }: { enabled?: boolean } = {}): MyModeration {
  const [state, setState] = useState<MyModeration>(() => (!supabaseEnabled || accountStore.demo ? NOTHING_HIDDEN : { answer: null, known: false }));
  const { known } = state;
  useEffect(() => {
    if (!enabled || known || !supabaseEnabled || accountStore.demo) return;
    let live = true;
    void browserSupabase()
      .rpc("my_moderation")
      .then(
        ({ data, error }) => {
          if (live) setState(error ? NOTHING_HIDDEN : { answer: data, known: true });
        },
        () => {
          if (live) setState(NOTHING_HIDDEN);
        },
      );
    return () => {
      live = false;
    };
  }, [enabled, known]);
  return state;
}
