"use client";

import type { Page } from "@linkyo/blocks";
import { useEffect, useMemo, useState } from "react";

import { bookingsEnabled } from "@/lib/flags";

type Merge = (page: Page) => Page;

/**
 * The page as visitors will see it with bookings (ADR 0110 §7): the derived action and the booking block's rows, merged
 * in by bookings/preview-merge.ts, which loads only with the flag on and only for the signed-in account's own page. The
 * dashboard's phone preview reads it in its renderer's lazy chunk (preview-renderer.tsx), "Meine Seite" directly.
 */
export function useBookingMerge(page: Page, account: string): Page {
  const [merge, setMerge] = useState<Merge | null>(null);
  useEffect(() => {
    if (!bookingsEnabled) return undefined;
    const watching = import("./bookings/preview-merge").then((merge) => merge.watchMerge(account, (next) => setMerge(() => next)));
    return () => {
      void watching.then((stop) => {
        stop();
      });
    };
  }, [account]);
  return useMemo(() => (merge ? merge(page) : page), [merge, page]);
}
