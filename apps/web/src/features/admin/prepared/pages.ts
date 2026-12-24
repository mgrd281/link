"use client";

import { useSyncExternalStore } from "react";

import type * as PageStore from "./store";
import type { Prepared } from "./store";

type Store = typeof PageStore;

/*
 * The door to the team's pages. This file comes with every screen of the console (session.tsx); the store behind it, with
 * its queue and the reading of the answers, is loaded the first time a screen shows prepared pages.
 */
const LOADING: Prepared = { status: "loading" };
const FAILED: Prepared = { status: "failed" };

let store: Store | null = null;
let under: Promise<Store> | null = null;
/** The store's file did not come: said like a list that could not be read, and asked for again by the same button. */
let failed = false;
let leave: (() => void) | null = null;
const listeners = new Set<() => void>();

const tell = () => {
  for (const listener of [...listeners]) listener();
};
/** The store reads its list for as long as a screen shows it. */
const join = () => {
  if (store && listeners.size > 0) leave ??= store.subscribe(tell);
};

function load(): Promise<Store> {
  under ??= import("./store").then(
    (loaded) => {
      store = loaded;
      failed = false;
      join();
      tell();
      return loaded;
    },
    (error: unknown) => {
      under = null;
      failed = true;
      tell();
      throw error;
    },
  );
  return under;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (store) join();
  else load().catch(() => undefined);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    leave?.();
    leave = null;
  };
}
const nothing = () => () => undefined;
const now = () => store?.current() ?? (failed ? FAILED : LOADING);
const start = () => LOADING;

/** The team's pages. Read where they are shown (`wanted`); everywhere else nothing is loaded and nothing is asked. */
export function usePrepared(wanted: boolean): Prepared {
  return useSyncExternalStore(wanted ? subscribe : nothing, wanted ? now : start, start);
}

/** The store, once it is here: always, when the pages are the team's (`prepared` is "team"). */
export const teamStore = (): Store | null => store;

/** Reads the list once more. */
export const refreshPrepared = (): Promise<void> =>
  load().then(
    (loaded) => loaded.refreshPrepared(),
    () => undefined,
  );
