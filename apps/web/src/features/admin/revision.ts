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
  refresh: (opening) => {
    // What opens with the console asks by itself, in the same moment.
    if (!opening) changed();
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

/**
 * One question for all who ask it in the same moment: the number in the shell and the screen below it open together, and
 * read again together. An answer that is on its way since before is nobody else's: something may have changed after it.
 */
export function atOnce<Args extends readonly string[], T>(read: (...args: Args) => Promise<T>): (...args: Args) => Promise<T> {
  const asked = new Map<string, Promise<T>>();
  return (...args) => {
    const key = args.join(" ");
    const under = asked.get(key);
    if (under) return under;
    const answer = read(...args);
    asked.set(key, answer);
    queueMicrotask(() => asked.delete(key));
    return answer;
  };
}

/** A reason to read again: put it among the dependencies of the read. */
export const useRevision = (): number => useSyncExternalStore(subscribe, current, current);
