import type { Block, Page } from "@linkyo/blocks";
import { selfTitle } from "@linkyo/blocks/project";
import type { BookingHours, BookingOffer } from "@linkyo/blocks/booking";
import { withBookingOffer } from "@linkyo/blocks/booking-merge";

import { bookingWords } from "./page-words";

/**
 * A fictional offer for the directions' sample page (`/<locale>/directions/<direction>?page=booking`, bookings switched
 * on only): three services of the sample singer, one free video call, voice coaching in two lengths at two places, and a
 * long title on request at the visitor's place, with weekly hours in Berlin. It shows the booking block and the derived
 * action in every template without an account; the rows lead to the sample's (non-existent) booking route.
 */

type Lang = "de" | "en" | "ar";

const TITLES: Readonly<Record<Lang, { block: string; services: readonly [string, string, string] }>> = {
  de: { block: "Termine", services: ["Kennenlernen per Video", "Stimmcoaching", "Bühnenvorbereitung mit Probe vor Ort und Besprechung im Studio danach"] },
  en: { block: "Appointments", services: ["Video intro call", "Voice coaching", "Stage preparation with a rehearsal on site and a debrief at the studio"] },
  ar: { block: "المواعيد", services: ["مكالمة تعارف بالفيديو", "تدريب الصوت", "التحضير للمسرح مع بروفة في المكان وجلسة مراجعة في الاستوديو بعدها"] },
};

const PLACES = { studio: "a0000000-0000-4000-8000-000000000001", video: "a0000000-0000-4000-8000-000000000002", visit: "a0000000-0000-4000-8000-000000000003" };
const SERVICES = ["b0000000-0000-4000-8000-000000000001", "b0000000-0000-4000-8000-000000000002", "b0000000-0000-4000-8000-000000000003"] as const;

function offerOf(lang: Lang): BookingOffer {
  const [intro, coaching, stage] = TITLES[lang].services;
  return {
    pageAction: true,
    places: [
      { id: PLACES.studio, kind: "studio", label: "Studio" },
      { id: PLACES.video, kind: "video", label: "Video" },
      { id: PLACES.visit, kind: "visit", label: "" },
    ],
    services: [
      { id: SERVICES[0], title: intro, currency: "EUR", options: [{ id: "c0000000-0000-4000-8000-000000000001", minutes: 30, placeId: PLACES.video, priceMode: "free", priceCents: null }] },
      {
        id: SERVICES[1],
        title: coaching,
        currency: "EUR",
        options: [
          { id: "c0000000-0000-4000-8000-000000000002", minutes: 60, placeId: PLACES.studio, priceMode: "fixed", priceCents: 6900 },
          { id: "c0000000-0000-4000-8000-000000000003", minutes: 90, placeId: PLACES.studio, priceMode: "fixed", priceCents: 9900 },
          { id: "c0000000-0000-4000-8000-000000000004", minutes: 60, placeId: PLACES.video, priceMode: "fixed", priceCents: 6900 },
        ],
      },
      { id: SERVICES[2], title: stage, currency: "EUR", options: [{ id: "c0000000-0000-4000-8000-000000000005", minutes: 120, placeId: PLACES.visit, priceMode: "on_request", priceCents: null }] },
    ],
  };
}

/** The sample's weekly hours, which are its opening hours too (`sampleOpening` in ./opening.ts gives them dates). */
export const SAMPLE_HOURS: BookingHours = {
  timeZone: "Europe/Berlin",
  days: [
    ...[1, 2, 3, 4, 5].map((weekday) => ({ weekday, ranges: [[540, 780], [840, 1080]] as [number, number][] })),
    { weekday: 6, ranges: [[600, 840]] },
  ],
};

/** The booking block's id on the sample page. */
export const SAMPLE_BOOKING_ID = "sample-booking";

/**
 * The sample page with its booking block (titled, with the hours) before its first titled section, drawn through
 * `withBookingOffer` as the page loader draws a real page.
 */
export async function withSampleBooking(page: Page, locale: string, now: Date): Promise<Page> {
  const lang: Lang = locale === "ar" || locale === "en" ? locale : "de";
  const block: Block = { id: SAMPLE_BOOKING_ID, type: "booking", visible: true, highlight: false, title: TITLES[lang].block, hours: true };
  const at = page.blocks.findIndex((candidate) => candidate.type === "header" || selfTitle(candidate) !== null);
  const blocks = at < 0 ? [...page.blocks, block] : [...page.blocks.slice(0, at), block, ...page.blocks.slice(at)];
  return withBookingOffer({ ...page, blocks }, offerOf(lang), { username: page.profile.username, hosts: [], hours: { ...SAMPLE_HOURS, opening: true }, now, words: await bookingWords(lang) });
}
