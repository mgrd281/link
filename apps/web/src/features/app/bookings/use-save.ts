"use client";

import { toast } from "@linkyo/ui";
import { useState } from "react";

import { haptic } from "@/lib/haptics";

import { useBookings } from "./context";
import { errorCode } from "./types";
import { useBookingWords } from "./words";

/**
 * Saves one change of Zeiten or Optionen with the settings' revision. A refusal is said in a toast; when another tab
 * saved first (`conflict`), the place is read again, so the next try starts from what is stored.
 */
export function useSave() {
  const words = useBookingWords();
  const { revision, setRevision, refresh } = useBookings();
  const [busy, setBusy] = useState(false);
  const run = async (work: (revision: number) => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      const next = await work(revision);
      if (typeof next === "number") setRevision(next);
      haptic();
      if (done) toast({ title: done });
      refresh();
      return true;
    } catch (error) {
      if (errorCode(error) === "conflict") refresh();
      toast({ title: words.errorText(error), tone: "danger" });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
