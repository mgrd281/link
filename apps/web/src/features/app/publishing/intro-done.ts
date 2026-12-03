"use client";

import { useSyncExternalStore } from "react";

/*
 * Home's offer of manual publishing is done on this device for this account (ADR 0098): dismissed, or the mode switched
 * on or off anywhere. localStorage, a per-viewer convenience; nothing else of the feature is kept in the browser. Small
 * and in the first load: Home's lazy wrapper asks it before it loads the card, so a card that will not show reserves
 * no room, and Settings' switch marks it without loading the card.
 */

/** The storage key, per account. */
export const introKey = (accountId: string) => `linkyo.app.publishingIntro.${accountId}`;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Done before. Storage that cannot be read answers no: the offer then shows, and dismissing it still hides it here. */
function readDone(accountId: string): boolean {
  try {
    return window.localStorage.getItem(introKey(accountId)) !== null;
  } catch {
    return false;
  }
}

/**
 * The offer is done for good on this device: dismissed, or the mode switched on or off anywhere (Settings' switch
 * calls this too). Storage that cannot keep it forgets it with the page.
 */
export function rememberIntroDone(accountId: string): void {
  try {
    window.localStorage.setItem(introKey(accountId), "1");
  } catch {
    // Nothing to keep it in: the card is hidden for as long as Home is open (publishing-intro.tsx).
  }
  for (const listener of listeners) listener();
}

/** Whether the offer is done on this device (true on the server, where there is no storage: nothing to show there). */
export function useIntroDone(accountId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => readDone(accountId),
    () => true,
  );
}
