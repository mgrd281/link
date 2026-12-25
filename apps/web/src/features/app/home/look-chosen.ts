"use client";

import { useSyncExternalStore } from "react";

/*
 * Somebody chose the look of this account's page, on this device: Home's step "Design wählen" is then done, also when the
 * choice is Nocturne, which every page starts with. The stored theme cannot tell the two apart (`{ template: "nocturne" }`
 * either way), and a key of its own there would count as an unpublished change. localStorage, like Home's other marks per
 * account (publishing/intro-done.ts): on another device the preset look asks once more where the page's kind starts with it
 * or there is none (progress.ts), any other look never does.
 */

/** The storage key, per account. */
export const lookChosenKey = (accountId: string) => `linkyo.app.lookChosen.${accountId}`;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Chosen before, on this device. Storage that cannot be read answers no: the step then goes by the theme alone. */
export function lookChosen(accountId: string): boolean {
  try {
    return window.localStorage.getItem(lookChosenKey(accountId)) !== null;
  } catch {
    return false;
  }
}

/**
 * A tap (or Space, Enter) on a template, a colour or a typeface in Design, any change there, a tap on a look in the welcome
 * flow, or its look step passed.
 */
export function rememberLookChosen(accountId: string): void {
  if (lookChosen(accountId)) return;
  try {
    window.localStorage.setItem(lookChosenKey(accountId), "1");
  } catch {
    // Nothing to keep it in: the step goes by the theme alone.
  }
  for (const listener of listeners) listener();
}

export function useLookChosen(accountId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => lookChosen(accountId),
    () => false,
  );
}
