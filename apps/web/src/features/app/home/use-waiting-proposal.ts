"use client";

import { useEffect, useState } from "react";

import { browserSupabase } from "@/lib/supabase/browser";
import { supabaseEnabled } from "@/lib/supabase/config";

export interface WaitingProposal {
  id: string;
  aiAssisted: boolean;
}

/** The newest delivered, not yet used proposal of the signed-in account (`my_proposals()`), or null. */
async function waitingProposal(): Promise<WaitingProposal | null> {
  const { data, error } = await browserSupabase().rpc("my_proposals");
  if (error || !Array.isArray(data)) return null;
  const first = data[0] as { id?: unknown; aiAssisted?: unknown } | undefined;
  return first && typeof first.id === "string" ? { id: first.id, aiAssisted: first.aiAssisted === true } : null;
}

/**
 * Real accounts with the page service: the proposal from our team that waits for an answer. `undefined` until the read
 * has answered (what shows only once must wait for it), `null` for none, for a failed read, and at once in the demo.
 */
export function useWaitingProposal(): WaitingProposal | null | undefined {
  const [proposal, setProposal] = useState<WaitingProposal | null | undefined>(supabaseEnabled ? undefined : null);
  useEffect(() => {
    if (!supabaseEnabled) return;
    let live = true;
    const answer = (found: WaitingProposal | null) => {
      if (live) setProposal(found);
    };
    waitingProposal().then(answer, () => answer(null));
    return () => {
      live = false;
    };
  }, []);
  return proposal;
}
