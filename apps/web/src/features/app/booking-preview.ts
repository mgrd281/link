"use client";

import type { Page } from "@linkyo/blocks";
import { useEffect, useMemo, useState } from "react";

import { bookingsEnabled } from "@/lib/flags";

type Merge = (page: Page) => Page;

/**
 * The page as visitors will see it with bookings (ADR 0110 §7): the derived action and the booking block's rows, merged
 * in by bookings/preview-merge.ts, which loads only with the flag on and only for the signed-in account's own page.
 */
export function useBookingMerge(page: Page, account: string): Page {
  const [merge, setMerge] = useState<Merge | null>(null);
  useEffect(() => {
    if (!bookingsEnabled) return undefined;
    let stop: (() => void) | undefined;
    let live = true;
    void import("./bookings/preview-merge").then((module) => {
      if (live) stop = module.watchMerge(account, (next) => setMerge(() => next));
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [account]);
  return useMemo(() => (merge ? merge(page) : page), [merge, page]);
}
