"use client";

import { useEffect, useSyncExternalStore } from "react";

import { loadBookingsClient } from "./client";
import type { BookingsClient, BookingsState, CalendarData, Offer, OwnerLocale } from "./types";

/*
 * What the dashboard outside Buchungen reads of bookings (plan B6 items 4 and 6): Home's task and card, the setup
 * sheet, the editor's booking fields and the previews. One read for all of them, `my_bookings_state()` first (Home reads
 * only that, ADR 0110 §14 "Performance"); the offer and the week only for those who draw the page (`want("offer")`).
 * Never imported by first-load code: every door loads it lazily, and only with the flag on.
 */

export interface BookingsLive {
  client: BookingsClient | null;
  state: BookingsState | null;
  offer: Offer | null;
  calendar: CalendarData | null;
  failed: boolean;
}

const EMPTY: BookingsLive = { client: null, state: null, offer: null, calendar: null, failed: false };
let live: BookingsLive = EMPTY;
let lang: OwnerLocale | null = null;
let offerWanted = false;
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = (next: Partial<BookingsLive>) => {
  live = { ...live, ...next };
  for (const listener of listeners) listener();
};

async function read(): Promise<void> {
  if (!lang) return;
  try {
    const client = live.client ?? (await loadBookingsClient(lang));
    const [state, offer, calendar] = await Promise.all([client.state(), offerWanted ? client.offer() : Promise.resolve(live.offer), offerWanted ? client.calendar() : Promise.resolve(live.calendar)]);
    emit({ client, state, offer, calendar, failed: false });
  } catch {
    emit({ failed: true });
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

/** The same read outside React (the previews' merge): `onChange` with every new value; answers the unsubscribe. */
export function watchBookings(locale: OwnerLocale, onChange: (value: BookingsLive) => void): () => void {
  if (lang !== locale) live = { ...EMPTY };
  lang = locale;
  offerWanted = true;
  const listener = () => onChange(live);
  listeners.add(listener);
  void refreshBookings();
  if (live.state) onChange(live);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The live state for a dashboard screen in `locale`, read when the first screen asks and again when the window gets
 * focus. `withOffer` also reads the offer and the week (the previews and the editor), which Home does not need.
 */
export function useBookingsLive(locale: OwnerLocale, withOffer = false): BookingsLive {
  const value = useSyncExternalStore(
    subscribe,
    () => live,
    () => EMPTY,
  );
  useEffect(() => {
    const fresh = lang !== locale || (withOffer && !offerWanted);
    if (lang !== locale) live = { ...EMPTY };
    lang = locale;
    if (withOffer) offerWanted = true;
    if (fresh || !live.state) void refreshBookings();
    const wake = () => {
      if (document.visibilityState === "visible") void refreshBookings();
    };
    window.addEventListener("focus", wake);
    return () => window.removeEventListener("focus", wake);
  }, [locale, withOffer]);
  return value;
}
