"use client";

import type { Page } from "@linkyo/blocks";
import type { BookingContext, BookingHours, BookingOffer } from "@linkyo/blocks/booking";
import { withBookingOffer } from "@linkyo/blocks/booking-merge";

import { bookingWords } from "@/features/bookings/page-words";

import { watchBookings, type BookingsLive } from "./live";
import type { Offer, OwnerLocale } from "./types";

/*
 * The creator sees what visitors see (ADR 0110 §7, plan B6 item 6): the editor's, Design's and "Meine Seite"'s previews
 * draw the page through the same `withBookingOffer` as the page loader, with the account's own offer: the derived
 * action "Termin buchen", the booking block's rows and its hours. A page that is only not public yet is drawn as it will
 * be once it is. Loaded by `useBookingMerge` (booking-preview.ts) only with the flag on, and only for the signed-in
 * account's own page (never in the team area's previews of someone else's).
 */

type Merge = (page: Page) => Page;

/** The offer as `booking_offer_for()` would hand it out, or null while visitors could not book. */
export function previewOffer(live: Pick<BookingsLive, "state" | "offer">): BookingOffer | null {
  const { state, offer } = live;
  if (!state || !offer || !state.settings.enabled) return null;
  if (state.reasons.some((reason) => reason !== "not_public")) return null;
  // A paid option waits for the phone number and the words on how to pay; an older price that is not fixed is never offered.
  const bookable = (option: Offer["services"][number]["options"][number]) => option.priceMode === "free" || (option.priceMode === "fixed" && state.paid.reason === null);
  const services = offer.services
    .map((service) => ({ ...service, options: service.options.filter(bookable) }))
    .filter((service) => service.active && service.options.length > 0)
    .map((service) => ({ id: service.id, title: service.title, currency: service.currency, options: service.options.map(({ id, minutes, placeId, priceMode, priceCents }) => ({ id, minutes, placeId, priceMode, priceCents })) }));
  if (services.length === 0) return null;
  return { pageAction: state.settings.pageAction, services, places: offer.places.map(({ id, kind, label }) => ({ id, kind, label })) };
}

/** The weekly hours a block with `hours: true` draws, grouped by weekday; null while the page's target is hidden. */
export function previewHours(live: Pick<BookingsLive, "state" | "calendar">): BookingHours | null {
  const { state, calendar } = live;
  if (!state || !calendar || state.reasons.includes("hidden") || calendar.hours.length === 0) return null;
  const days = new Map<number, [number, number][]>();
  for (const range of [...calendar.hours].sort((a, b) => a.weekday - b.weekday || a.start - b.start)) days.set(range.weekday, [...(days.get(range.weekday) ?? []), [range.start, range.end]]);
  return { timeZone: state.settings.timeZone, days: [...days].map(([weekday, ranges]) => ({ weekday, ranges })) };
}

const wordsByLocale = new Map<string, BookingContext["words"]>();

/**
 * Watches the signed-in account's offer and hands out the merge for its pages (`onMerge`), anew with every change.
 * Nothing for another account's page. Answers the unsubscribe.
 */
export function watchMerge(account: string, onMerge: (merge: Merge | null) => void): () => void {
  let stopped = false;
  let stop: (() => void) | undefined;
  void import("@/features/account/store").then(({ accountStore }) => {
    const signedIn = accountStore.getSnapshot();
    if (stopped || signedIn.status !== "signedIn" || signedIn.account.id !== account) return;
    const lang = (document.documentElement.lang || "de").slice(0, 2) as OwnerLocale;
    let latest: BookingsLive | null = null;
    const publish = () => {
      if (!latest || stopped) return;
      const offer = previewOffer(latest);
      const hours = previewHours(latest);
      onMerge((page) => {
        const locale = page.profile.locale;
        const words = wordsByLocale.get(locale);
        if (!words) {
          void bookingWords(locale).then((loaded) => {
            wordsByLocale.set(locale, loaded);
            publish();
          });
          return page;
        }
        return withBookingOffer(page, offer, { username: page.profile.username, hosts: [window.location.host], hours, words });
      });
    };
    stop = watchBookings(account, lang, (value) => {
      latest = value;
      publish();
    });
  });
  return () => {
    stopped = true;
    stop?.();
  };
}
