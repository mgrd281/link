"use client";

import { useSyncExternalStore } from "react";

import { withTeam } from "./live";

/*
 * What the console reads outside the stores of live.ts and live-customers.ts (the queues, a customer's invites, the
 * reports) reads it in a hook of its own. The number here grows with every `refreshLive()`, so "Neu laden" anywhere, and
 * every change, reads those again as well; the demo, which has nothing to refresh, says itself that something changed.
 */
let revision = 0;
const listeners = new Set<() => void>();

export function changed(): void {
  revision += 1;
  for (const listener of [...listeners]) listener();
}

withTeam({
  refresh: () => {
    changed();
    return Promise.resolve();
  },
  // Every hook starts anew with the screen it stands on.
  forget: () => undefined,
});

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => revision;

/** A reason to read again: put it among the dependencies of the read. */
export const useRevision = (): number => useSyncExternalStore(subscribe, current, current);
