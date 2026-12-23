"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { AccountStore } from "@/features/account/types";

import { loadBookingsClient } from "./client";
import type { BookingsClient, BookingsState, CalendarData, Offer, OwnerLocale } from "./types";

/*
 * What the dashboard outside Buchungen reads of bookings (plan B6 items 4 and 6): Home's task and card, the setup
 * sheet, the editor's booking fields and the previews. One read for all of them, `my_bookings_state()` first (Home reads
 * only that, ADR 0110 §14 "Performance"); the offer and the week only for those who draw the page (`want("offer")`).
 * Never imported by first-load code: every door loads it lazily, and only with the flag on.
 *
 * The values belong to one account (`account`). Signing out and in again is a soft navigation, so this module outlives
 * it: what one account read is never handed to another (a shared salon tablet, an agency switching accounts). The
 * account store is imported lazily like in `client.ts`, so this chunk adds nothing to a first load.
 */

export interface BookingsLive {
  /** The account these values were read for; null before the first read. */
  account: string | null;
  client: BookingsClient | null;
  state: BookingsState | null;
  offer: Offer | null;
  calendar: CalendarData | null;
  failed: boolean;
}

const EMPTY: BookingsLive = { account: null, client: null, state: null, offer: null, calendar: null, failed: false };
let live: BookingsLive = EMPTY;
let lang: OwnerLocale | null = null;
let offerWanted = false;
let reading: Promise<void> | null = null;
let store: AccountStore | null = null;
let attaching: Promise<void> | null = null;
const listeners = new Set<() => void>();

const signedInAccount = (): string | null => {
  const snapshot = store?.getSnapshot();
  return snapshot?.status === "signedIn" ? snapshot.account.id : null;
};

/** What a screen may show: the values of the signed-in account, or nothing (not one frame of another account's rows). */
const current = (): BookingsLive => (live.account !== null && live.account === signedInAccount() ? live : EMPTY);

const notify = () => {
  for (const listener of listeners) listener();
};

const emit = (next: Partial<BookingsLive>) => {
  live = { ...live, ...next };
  notify();
};

/** Another account signed in, or none: forget the last one's values; the screens still open read for the new one. */
function accountChanged(): void {
  const now = signedInAccount();
  // The store also speaks for every change of the page: nothing to do while the account stays.
  if (live.account === now) return;
  if (live !== EMPTY) {
    live = EMPTY;
    notify();
  }
  if (listeners.size === 0) {
    lang = null;
    offerWanted = false;
  } else if (now && lang) {
    void refreshBookings();
  }
}

/** Loads the account store once and follows it from then on. */
function attach(): Promise<void> {
  attaching ??= import("@/features/account/store").then(({ accountStore }) => {
    store = accountStore;
    accountStore.subscribe(accountChanged);
  });
  return attaching;
}

async function read(): Promise<void> {
  await attach();
  // A switch of account while reading throws the answer away and reads for the new one.
  for (let tries = 0; tries < 3; tries += 1) {
    const owner = signedInAccount();
    if (!lang || !owner) return;
    const mine = live.account === owner ? live : EMPTY;
    try {
      const client = await loadBookingsClient(lang);
      const [state, offer, calendar] = await Promise.all([client.state(), offerWanted ? client.offer() : Promise.resolve(mine.offer), offerWanted ? client.calendar() : Promise.resolve(mine.calendar)]);
      if (signedInAccount() !== owner) continue;
      emit({ account: owner, client, state, offer, calendar, failed: false });
    } catch {
      if (signedInAccount() !== owner) continue;
      // A failed read keeps what this account showed before, and never another account's values.
      live = live.account === owner ? live : { ...EMPTY, account: owner };
      emit({ failed: true });
    }
    return;
  }
}

/** Reads everything again: after a save of the setup sheet or the editor, on focus. Calls in flight are joined. */
export function refreshBookings(): Promise<void> {
  reading ??= read().finally(() => {
    reading = null;
  });
  return reading;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * The same read outside React (the previews' merge): `onChange` with every new value of `account` (EMPTY while another
 * account is signed in); answers the unsubscribe.
 */
export function watchBookings(account: string, locale: OwnerLocale, onChange: (value: BookingsLive) => void): () => void {
  if (lang !== locale) live = EMPTY;
  lang = locale;
  offerWanted = true;
  const value = () => {
    const now = current();
    return now.account === account ? now : EMPTY;
  };
  const listener = () => onChange(value());
  listeners.add(listener);
  void refreshBookings();
  if (value().state) onChange(value());
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Buchungen reads the state itself (on open, after every answer and cancellation, on its timer). Taken before such a
 * read, this hands the result to the screens outside it, so Home shows no answered request until its own read is back.
 * Nothing happens before the first read of `account`, or once another account is signed in.
 */
export function stateSink(): (state: BookingsState) => void {
  const owner = signedInAccount();
  return (state) => {
    if (owner && owner === signedInAccount() && current().state) emit({ state });
  };
}

/**
 * A dashboard screen in `locale` opens: it shows what this account read before, if anything, and reads again. The
 * module outlives the screens, and bookings change elsewhere meanwhile (answered in Buchungen, booked by a visitor).
 * `withOffer` also reads the offer and the week (the previews and the editor), which Home does not need.
 */
export function openBookings(locale: OwnerLocale, withOffer: boolean): void {
  if (lang !== locale) live = EMPTY;
  lang = locale;
  if (withOffer) offerWanted = true;
  void refreshBookings();
}

/** The live state for a dashboard screen, read when the screen opens and again when the window gets focus. */
export function useBookingsLive(locale: OwnerLocale, withOffer = false): BookingsLive {
  const value = useSyncExternalStore(subscribe, current, () => EMPTY);
  useEffect(() => {
    openBookings(locale, withOffer);
    const wake = () => {
      if (document.visibilityState === "visible") void refreshBookings();
    };
    window.addEventListener("focus", wake);
    return () => window.removeEventListener("focus", wake);
  }, [locale, withOffer]);
  return value;
}
