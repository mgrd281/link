"use client";

import { useSyncExternalStore } from "react";

// By their full names: next.config.ts takes the one this build never makes out of it (./other-store.ts).
import { DeferredAccountStore } from "@/features/account/deferred-store";
import { LocalAccountStore } from "@/features/account/local-store";
import { supabaseEnabled } from "@/lib/supabase/config";

import { browserLoginContext } from "./login-context";
import type { AccountStore, Site } from "./types";

/**
 * The app's account store: real accounts when Supabase is configured (ADR 0030), otherwise the
 * demo that keeps everything in this browser. Real accounts load their store and Supabase's client
 * for whoever holds a session or is about to open one (`./deferred-store.ts`), so a visitor without an
 * account loads neither (ADR 0008, 0137). Of the two stores a build carries only its own.
 */
export const accountStore: AccountStore = supabaseEnabled
  ? new DeferredAccountStore()
  : new LocalAccountStore(() => (typeof window === "undefined" ? null : window.localStorage), browserLoginContext);

/** Starts loading the real accounts' code ahead of a step that will need it; the demo has nothing to load. */
export const warmAccount = (): void => {
  if (accountStore instanceof DeferredAccountStore) accountStore.warm();
};

/** The editor's change from the last moment, handed over before everything must be saved (`./pending-edits.ts`). */
export { handOverPendingEdits, registerPendingEdits } from "./pending-edits";

/** Current session and site; `loading` during server render and hydration. */
const subscribe = (listener: () => void) => accountStore.subscribe(listener);
const getSnapshot = () => accountStore.getSnapshot();
const getServerSnapshot = () => accountStore.getServerSnapshot();

export function useAccount() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** The signed-in account and site. Only call below `<AppGate>` (it guarantees a session). */
export function useSignedIn() {
  const snapshot = useAccount();
  if (snapshot.status !== "signedIn") throw new Error("useSignedIn() outside <AppGate>");
  return { account: snapshot.account, site: snapshot.site, update: (fn: (site: Site) => Site) => accountStore.updateSite(fn) };
}
