"use client";

import { useSyncExternalStore } from "react";

import { wasAbsent } from "./absent";
import type * as PageStore from "./store";
import type { Prepared } from "./store";

type Store = typeof PageStore;

/*
 * The door to the team's pages. This file comes with every screen of the console (session.tsx); the store behind it, with
 * its queue and the reading of the answers, is loaded the first time a screen shows prepared pages.
 */
const LOADING: Prepared = { status: "loading" };
/** Until the store is here: a database that had no prepared pages the last time is shown as one. */
const FIRST: Prepared = wasAbsent() ? { status: "missing" } : LOADING;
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
const now = () => store?.current() ?? (failed ? FAILED : FIRST);
const start = () => LOADING;

/** The team's pages. Read where they are shown (`wanted`); everywhere else nothing is loaded and nothing is asked. */
export function usePrepared(wanted: boolean): Prepared {
  return useSyncExternalStore(wanted ? subscribe : nothing, wanted ? now : start, start);
}

/** The last change of a page of the team (`wanted`) is not stored, and is not going to be without somebody's doing. */
export function useUnsaved(slug: string, wanted: boolean): boolean {
  const unsaved = () => {
    const state = wanted ? store?.savesOf(slug).state : undefined;
    return state !== undefined && state !== "saved" && state !== "saving";
  };
  return useSyncExternalStore(wanted ? subscribe : nothing, unsaved, () => false);
}

/** How long a sign-out waits before it asks. */
const MOMENT = 5_000;
/** Before a sign-out: stores what was typed on the team's pages. False when some of it is not stored, or not yet. */
export async function storedInTime(): Promise<boolean> {
  if (!store) return true;
  return Promise.race([store.storeAll(), new Promise<boolean>((resolve) => setTimeout(resolve, MOMENT, false))]);
}
/** The member leaves all the same: nothing waits for what is not stored any more. */
export const giveUp = (): void => {
  store?.dropAll();
};

/** The store, once it is here: always, when the pages are the team's (`prepared` is "team"). */
export const teamStore = (): Store | null => store;

/** Reads the list once more. */
export const refreshPrepared = (): Promise<void> =>
  load().then(
    (loaded) => loaded.refreshPrepared(),
    () => undefined,
  );
