import type { Page } from "@linkyo/blocks";

import type { AvailabilityRows, EngineOption } from "@/features/bookings/slots";
import { CHILI_BOOKING_URL, CHILI_HOURS, CHILI_OFFER, CHILI_PHONE_SHOWN, CHILI_VISIT_KM, chiliAr, chiliDe, chiliEn, chiliServiceUrl, type ChiliPlace, type ChiliTreatmentId } from "@/features/previews/chili";
import type { Day } from "@/lib/time/zoned";

import type { FlowLang } from "./visitor/flow";

/**
 * Booking previews: `/<locale>/p/<slug>/termin` for a real business's prepared page, so its owner can see his own
 * treatments and hours in Linkyo's booking steps before he decides (Chili Massage, features/previews/chili.ts). Unlike
 * the example flows (./examples.ts) nothing here is invented (ADR 0110 owner decision 24):
 * - the services, lengths and prices are his listing's (`CHILI_OFFER`), named as his page names them; only a price
 *   whose length his listing states is offered (the €99 Hot Stone, the Brazilian lymphatic massage and the €99 lymphatic
 *   drainage name none, so they are listed as `unstated` and never given a length);
 * - the times are his opening hours (`CHILI_HOURS`) and nothing else: no bookings, no closed days, no cap, because we
 *   do not know his calendar (the steps say so);
 * - no payment line, no cancellation terms, no phone or note field: his public sources state none;
 * - his own booking link stays on his page (`withExampleFlowLink` never touches it), and step 3 hands over to the
 *   chosen treatment's own entry there: his free times for the studio, the address first for a home visit.
 * Reached only from Linkyo's preview note, and only while bookings are switched on.
 *
 * `offer` has the shape `booking_offer_for` answers and `rows` the shape `booking_availability` answers, as in the
 * example flows, so the steps are the flow's own; nothing is stored and nothing reaches the database.
 */

export const PREVIEW_FLOW_SLUGS = ["chilimassage"] as const;
export type PreviewFlowSlug = (typeof PREVIEW_FLOW_SLUGS)[number];

export const isPreviewFlow = (slug: string): slug is PreviewFlowSlug => (PREVIEW_FLOW_SLUGS as readonly string[]).includes(slug);

/** The booking preview's address: `/<locale>/p/<slug>/termin`. */
export const previewFlowHref = (slug: PreviewFlowSlug, locale: string) => `/${locale}/p/${slug}/termin`;

/** A price his listing gives without a length: listed under the cards, never bookable here. */
export interface UnstatedPrice {
  title: string;
  prices: { place: ChiliPlace; cents: number }[];
}

export interface PreviewFlow {
  slug: PreviewFlowSlug;
  /** The offer as `booking_offer_for` answers it (raw, read by `readFlowOffer`). */
  offer: Record<string, unknown>;
  /** The availability rows of the local dates `fromDay` to `toDay`, as `booking_availability` answers them. */
  rows: (fromDay: Day, toDay: Day) => AvailabilityRows;
  /** Where he is booked today (his page's own booking link), linked from every step's banner. */
  outside: string;
  /** Each option's own address there, by option id (the page's price links): step 3 hands over to it. */
  links: Record<string, string>;
  /** That site's name as his page says it ("Auf yipi"). */
  site: string;
  /** What his listing prices without a length, in the page's order. */
  unstated: UnstatedPrice[];
  /**
   * Each option's entry on his own booking site, by option id, as his listing names it ("90 min Limpodrenage"): step 3
   * says that it is already chosen there, since the preview's titles are his page's and an entry there may carry another name or another price.
   */
  entries: Record<string, string>;
  /** The flow's legal frame: his studio's name and the number his listing gives (no address or e-mail is public). */
  legal: { name: string; address: string; email: string; phone: string };
}

/**
 * Linkyo's own defaults (the booking settings' defaults, supabase/migrations/20261220100000_bookings.sql), not his:
 * he has not said how soon before or how far ahead he takes bookings.
 */
const MIN_NOTICE_MINUTES = 120;
const MAX_DAYS_AHEAD = 60;
const STEP_MINUTES = 30;
const TIME_ZONE = "Europe/Berlin";

/** His studio as his Google listing and his page's map give it. */
const STUDIO = "Wexstraße 36, 20355 Hamburg";
const NB = "\u00A0";
/** How far he travels, in each language (yipi `maxTravelDistanceKm`). */
const VISIT_AREA: Record<FlowLang, string> = {
  de: `bis ${String(CHILI_VISIT_KM)}${NB}km`,
  en: `within ${String(CHILI_VISIT_KM)}${NB}km`,
  ar: `في نطاق ${String(CHILI_VISIT_KM)}${NB}كم`,
};

/**
 * A service's line under its title: the lymphatic drainage keeps his wellness note (his own words on the Brazilian
 * entry, shortened for this booking preview); Lomi Lomi its page descriptor. No benefit, no claim.
 */
const DESCRIPTIONS: Partial<Record<ChiliTreatmentId, Record<FlowLang, string>>> = {
  "lomi-lomi": { de: "Hawaiianisch", en: "Hawaiian", ar: "من هاواي" },
  // Short enough for the card's two lines at 320 px: a cut-off note would lose its "keine". The title already ends in
  // "– Wellness", so the line does not say it again.
  lymph: {
    de: "Keine medizinische Lymphdrainage.",
    en: "Not medical lymphatic drainage.",
    ar: "ليس تصريفًا لمفاويًا طبيًا.",
  },
};

const PAGES: Record<FlowLang, Page> = { de: chiliDe, en: chiliEn, ar: chiliAr };

/** A treatment's title as his page in that language names it (its price row `treatment-<id>`). */
function titleOf(lang: FlowLang, id: ChiliTreatmentId): string {
  const block = PAGES[lang].blocks.find((item) => item.id === `treatment-${id}`);
  return block?.type === "link" ? block.title : "";
}

/** A stable id of the preview's parts, the same in every language: `9<kind>000000-0000-4000-8000-<index>`. */
const idOf = (kind: "a" | "b" | "c", index: number) => `9${kind}000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;

const PLACES: readonly ChiliPlace[] = ["studio", "visit"];
const placeId = (place: ChiliPlace) => idOf("a", PLACES.indexOf(place));

/** The booking preview of a slug in a language, or null. */
export function previewFlow(slug: string, lang: FlowLang, displayName: string, avatar: string | null): PreviewFlow | null {
  if (!isPreviewFlow(slug)) return null;
  const treatments = Object.keys(CHILI_OFFER) as ChiliTreatmentId[];
  let optionIndex = 0;
  const entries: Record<string, string> = {};
  const links: Record<string, string> = {};
  const services = treatments.flatMap((id, index) => {
    const offer = CHILI_OFFER[id];
    if (offer.stated.length === 0) return [];
    return [
      {
        id: idOf("b", index),
        title: titleOf(lang, id),
        description: DESCRIPTIONS[id]?.[lang] ?? null,
        currency: "EUR",
        minNoticeMinutes: MIN_NOTICE_MINUTES,
        maxDaysAhead: MAX_DAYS_AHEAD,
        options: offer.stated.map(([minutes, place, euros]) => {
          const optionId = idOf("c", optionIndex++);
          const entry = offer.entries?.[minutes];
          if (entry !== undefined) entries[optionId] = entry;
          links[optionId] = chiliServiceUrl(id, place, minutes);
          return { id: optionId, minutes, placeId: placeId(place), priceMode: "fixed", priceCents: euros * 100, approval: "auto" };
        }),
      },
    ];
  });
  const engine: EngineOption[] = services.flatMap((service) =>
    service.options.map((option) => ({ id: option.id, serviceId: service.id, minutes: option.minutes, before: 0, after: 0, minNoticeMinutes: MIN_NOTICE_MINUTES, maxDaysAhead: MAX_DAYS_AHEAD, approval: "auto" as const })),
  );
  const hours = Object.entries(CHILI_HOURS).flatMap(([weekday, ranges]) => ranges.map(([start, end]) => ({ weekday: Number(weekday), start, end })));
  const unstated = treatments.flatMap((id): UnstatedPrice[] => {
    const prices = PLACES.flatMap((place) => {
      const euros = CHILI_OFFER[id].unstated?.[place];
      return euros === undefined ? [] : [{ place, cents: euros * 100 }];
    });
    return prices.length > 0 ? [{ title: titleOf(lang, id), prices }] : [];
  });
  return {
    slug,
    offer: {
      displayName,
      avatar,
      timeZone: TIME_ZONE,
      // No cancellation terms, payment note or policy: his public sources state none (questions for the handover).
      rules: { cancelUntilMinutes: 0, policy: null, paymentNote: null },
      fields: { phone: "off", note: false },
      services,
      // The places' names are Linkyo's ("Studio", "Hausbesuch"); the details his.
      places: PLACES.map((place) => ({ id: placeId(place), kind: place, label: "", detail: place === "studio" ? STUDIO : VISIT_AREA[lang], sendsLinkSelf: false, travel: false })),
      legal: { name: displayName, address: "", email: "" },
    },
    rows: () => ({
      timeZone: TIME_ZONE,
      holidayRegion: null,
      slotStepMinutes: STEP_MINUTES,
      dailyCap: null,
      hours,
      overrides: [],
      timeOff: [],
      holidays: [],
      bookings: [],
      counts: [],
      options: engine,
    }),
    outside: CHILI_BOOKING_URL,
    links,
    site: "yipi",
    unstated,
    entries,
    legal: { name: displayName, address: "", email: "", phone: CHILI_PHONE_SHOWN },
  };
}
