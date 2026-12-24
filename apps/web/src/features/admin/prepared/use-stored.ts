"use client";

import { useCallback } from "react";

import { useSite } from "@/features/app/site-context";

import { adminStore } from "../store";
import type { PreparedDraft } from "../types";
import { pageOf, saver } from "./store";

/**
 * What every panel of the Settings tab calls before it acts: stores what was typed last, waits until the page is stored,
 * and answers it as it now is; null when something is not stored (the save line says what). The editor holds a change
 * back for a moment, so an action that only looked at the queue would go out without the last sentence.
 */
export function useStored(slug: string): () => Promise<PreparedDraft | null> {
  const { flush } = useSite();
  return useCallback(async () => {
    flush();
    if (!pageOf(slug)) return adminStore.draft(slug) ?? null;
    return (await saver.settled(slug)) ? (pageOf(slug) ?? null) : null;
  }, [flush, slug]);
}
