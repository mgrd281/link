import { BOOKING_ACTION_ID, type ContactKind } from "./rules";
import type { Block, BlockOf, Page } from "./schema";

/**
 * Appointments on the creator page (ADR 0110 §7): the booking block's rows and the derived "Termin buchen" action,
 * computed at render from the live offer and never written into the page. One pure function, `withBookingOffer`
 * (./booking-merge, `@linkyo/blocks/booking-merge`), applied by the page loader after `public_page_extras()` (and by the dashboard's previews, so the creator sees what
 * visitors see):
 *
 * - **No offer** (bookings off, paused, the gate closed, hidden, the page not public): every way into the flow leaves
 *   the page. Link blocks and section actions whose address is the account's booking route go, a `barAction` that
 *   named such a link is unset (the bar then falls back as it does when unset), a contact band's primary that pointed
 *   there falls back to its next way (and a band with no other way goes), and booking blocks are not drawn, except
 *   that one with `hours: true` keeps its hours list while the hours are there. A page without any of these comes out
 *   as the very same object.
 * - **An offer:** the first shown booking block gets its rows (the services it names, or every active one); with
 *   `pageAction` on and no own link to the route, a transient link "Termin buchen" (`BOOKING_ACTION_ID`) is put first
 *   among the opening section's links while that section holds fewer than `HERO_LINKS`; with a full section it is only
 *   the bar's action (`bookingBarLink`). An unset `barAction` becomes it.
 * - **One booking entry per kind:** the hero action (derived or the creator's own link) or the block's foot action
 *   ("Alle freien Termine"), never both; the block's rows once; the compact bar once.
 *
 * What the renderer draws of a booking block travels on the block as `live` (`bookingView`), set here and nowhere else:
 * the schema strips unknown keys, so a stored page can never carry one, and every call recomputes it. A booking block
 * without it is not drawn (`blocksShownNow`, ./events).
 *
 * Nothing here imports Zod (the schema types are type-only), so creator pages use it without the schemas in their
 * JavaScript. Published as `@linkyo/blocks/booking` only, never from the package's index; this file keeps what every
 * page reads (the constants, the readers, `bookingView`, `bookingBarLink`), the merge has its own file.
 */

type Link = BlockOf<"link">;
type Booking = BlockOf<"booking">;

// The derived action's block id and the flow's address segment live in rules.ts: the merge (booking-merge.ts) and the
// dashboard's lazy chunks read them there, so this file, on the dashboard's first load, exports only what it needs.
export { BOOKING_ACTION_ID, BOOKING_PATH } from "./rules";

// ─── The offer, as SQL builds it ─────────────────────────────────────────────────────────────

export const PLACE_KINDS = ["studio", "visit", "video", "phone"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export const PRICE_MODES = ["fixed", "from", "free", "on_request"] as const;
export type PriceMode = (typeof PRICE_MODES)[number];

export interface OfferOption {
  id: string;
  minutes: number;
  placeId: string;
  priceMode: PriceMode;
  priceCents: number | null;
}

export interface OfferService {
  id: string;
  title: string;
  currency: string;
  options: OfferOption[];
}

export interface OfferPlace {
  id: string;
  kind: PlaceKind;
  label: string;
}

/** What the page needs of `booking_offer_for()`'s answer (supabase/migrations/20261220100000_bookings.sql). */
export interface BookingOffer {
  pageAction: boolean;
  services: OfferService[];
  places: OfferPlace[];
}

/** The weekly hours in the account's zone: weekday 1 (Monday) to 7, each with its ranges in minutes after midnight. */
export interface BookingHours {
  timeZone: string;
  days: { weekday: number; ranges: [number, number][] }[];
  /**
   * These hours are the studio's opening hours as well, and the page knows the next real days (SQL's `opening`): the
   * week says whether it is open right now (apps/web features/bookings/opening.ts).
   */
  opening?: true | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isMinute = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1440;
const known = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);

/**
 * The offer as `public_page_extras()` hands it out, or null: anything that does not read as one (and an offer without
 * a single service with an option at a known place) counts as none, so a bad answer never draws a dead row.
 */
export function readBookingOffer(raw: unknown): BookingOffer | null {
  if (!isRecord(raw) || !Array.isArray(raw.services) || !Array.isArray(raw.places)) return null;
  const places = raw.places.flatMap((place): OfferPlace[] =>
    isRecord(place) && isText(place.id) && known(PLACE_KINDS, place.kind) ? [{ id: place.id, kind: place.kind, label: typeof place.label === "string" ? place.label : "" }] : [],
  );
  const placeIds = new Set(places.map((place) => place.id));
  const services = raw.services.flatMap((service): OfferService[] => {
    if (!isRecord(service) || !isText(service.id) || !isText(service.title) || !Array.isArray(service.options)) return [];
    const options = service.options.flatMap((option): OfferOption[] => {
      if (!isRecord(option) || !isText(option.id) || !isText(option.placeId) || !placeIds.has(option.placeId)) return [];
      if (typeof option.minutes !== "number" || !Number.isInteger(option.minutes) || option.minutes < 1 || !known(PRICE_MODES, option.priceMode)) return [];
      const cents = typeof option.priceCents === "number" && Number.isInteger(option.priceCents) && option.priceCents >= 0 ? option.priceCents : null;
      if ((option.priceMode === "fixed" || option.priceMode === "from") && cents === null) return [];
      return [{ id: option.id, minutes: option.minutes, placeId: option.placeId, priceMode: option.priceMode, priceCents: cents }];
    });
    if (options.length === 0) return [];
    return [{ id: service.id, title: service.title, currency: isText(service.currency) ? service.currency : "EUR", options }];
  });
  if (services.length === 0) return null;
  return { pageAction: raw.pageAction !== false, services, places };
}

/** The weekly hours as `public_page_extras()` hands them out, or null (also for a day or range that is not one). */
export function readBookingHours(raw: unknown): BookingHours | null {
  if (!isRecord(raw) || !isText(raw.timeZone) || !Array.isArray(raw.days)) return null;
  const days: BookingHours["days"] = [];
  for (const day of raw.days) {
    if (!isRecord(day) || typeof day.weekday !== "number" || !Number.isInteger(day.weekday) || day.weekday < 1 || day.weekday > 7 || !Array.isArray(day.ranges)) return null;
    const ranges: [number, number][] = [];
    for (const range of day.ranges) {
      if (!Array.isArray(range) || !isMinute(range[0]) || !isMinute(range[1]) || range[0] >= range[1]) return null;
      ranges.push([range[0], range[1]]);
    }
    if (ranges.length > 0) days.push({ weekday: day.weekday, ranges });
  }
  return days.length > 0 ? { timeZone: raw.timeZone, days } : null;
}

/** A run of weekdays (1 Monday … 7 Sunday) that share the same ranges: "Mo–Fr 9–13 und 14–20". */
export interface HoursGroup {
  from: number;
  to: number;
  ranges: [number, number][];
}

// ─── What the block draws ────────────────────────────────────────────────────────────────────

/** A row's price: the lowest amount (with "ab" when options differ or a price is a "from"), free, or on request. */
export type RowPrice = { kind: "amount"; cents: number; currency: string; from: boolean } | { kind: "free" } | { kind: "request" };

/** One service as a row of the block: its durations, price, kinds of place and where the row leads. */
export interface BookingRow {
  id: string;
  title: string;
  /** Every duration the service offers, shortest first. */
  minutes: number[];
  price: RowPrice;
  /** The kinds of place it is offered at, in the offer's order. */
  places: PlaceKind[];
  href: string;
}

/** The week a block with `hours: true` lists: its zone (an IANA id) and the merged groups of days. */
export interface BookingWeek {
  zone: string;
  groups: HoursGroup[];
  /** The week has the line that says whether the studio is open right now (`BookingHours.opening`). */
  opening?: true | undefined;
}

/** What a booking block draws: its rows, the hours (merged) and the foot action's address (null: not drawn). */
export interface BookingView {
  rows: BookingRow[];
  hours: BookingWeek | null;
  all: string | null;
}

type ShownBooking = Booking & { live?: BookingView | null | undefined };

/** What withBookingOffer computed for a booking block, or null (not computed here, or nothing to draw). */
export function bookingView(block: Block): BookingView | null {
  if (block.type !== "booking") return null;
  return (block as ShownBooking).live ?? null;
}

// ─── Addresses ───────────────────────────────────────────────────────────────────────────────

/** Where the derived action and the rows lead, and the words the derived action carries (in the page's language). */
export interface BookingContext {
  username: string;
  /** Linkyo's own hosts ("link-web-one.vercel.app"), where `/<username>/termin` is the account's booking route. */
  hosts: readonly string[];
  /** The account's own domains (ADR 0125), where `/termin` alone is. */
  domains?: readonly string[] | undefined;
  /**
   * The language the page is shown in when it is not its main one (ADR 0124): the ways into the flow name it
   * (`?lang=en`, ADR 0110 §2), so the visitor stays in the language they were reading.
   */
  language?: string | undefined;
  /** The weekly hours as SQL hands them out (`readBookingHours`), drawn by a block with `hours: true`. */
  hours: BookingHours | null;
  now?: Date | undefined;
  words: {
    /** "Termin buchen". */
    action: string;
    /** "Buchen": the compact bar's label. */
    bar: string;
    /** The derived link's second line ("Freie Zeiten ansehen"). */
    subtitle: string;
    /** The contact kinds' words, for a contact way that becomes the band's primary. */
    kinds: Readonly<Record<ContactKind, string>>;
  };
}

// ─── What the merge left beside the page ─────────────────────────────────────────────────────

/** The bar-only derived action (an opening section already full), carried beside the page, never among its blocks. */
type BookingPage = Page & { bookingBar?: Link | undefined };

/**
 * The derived action when it is only the bar's (the opening section already holds `HERO_LINKS` links), or null. The
 * Poster's bar asks here when the profile's `barAction` names it and no block on the page carries that id.
 */
export function bookingBarLink(page: Page): Link | null {
  const bar = (page as BookingPage).bookingBar;
  return bar !== undefined && page.profile.barAction === BOOKING_ACTION_ID ? bar : null;
}
