"use client";

import { useSyncExternalStore } from "react";

/*
 * "Later" on the cards of the second step. Kept in this page's memory only and for one account: another account or a
 * full load asks again, so a member meets the card until it is done and is never kept from working by it.
 */

let skippedFor: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (next === skippedFor) return;
  skippedFor = next;
  for (const listener of listeners) listener();
}

export function subscribeSkip(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isSkipped = (accountId: string): boolean => skippedFor === accountId;

/** The member goes on without the second step for now. The gate allows it only while it is no must. */
export function skipForNow(accountId: string): void {
  set(accountId);
}

/** The database asked for the second step: "later" ends here and the gate shows its card. */
export function askAgain(): void {
  set(null);
}

export function useSkipped(accountId: string): boolean {
  return useSyncExternalStore(
    subscribeSkip,
    () => isSkipped(accountId),
    () => false,
  );
}
