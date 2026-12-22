import "server-only";

import { createTranslator } from "next-intl";

import { holdsLink } from "@/features/bookings/strip-links";
import { buildCalendar } from "@/lib/ics";

/**
 * The creator's bookings as a calendar to subscribe to (ADR 0110 §13; plan B7 item 1): the file behind
 * `/api/booking-feed/<token>`. The database decides what is in it (`booking_feed()`: everything upcoming and the last
 * 30 days, requests as tentative, never a cancelled booking), this module writes it.
 *
 * Whoever has the address reads the file, and it ends up on a calendar service's servers. So it never holds a way to
 * reach the visitor or to change the booking: no e-mail, phone, address, note, reference or manage link, no organizer
 * and no attendee. An event says "Buchung" and nothing more, until the creator switches on the service and first name.
 */

const LOCALES = ["de", "en", "ar"] as const;
export type FeedLocale = (typeof LOCALES)[number];

const STATUSES = ["requested", "confirmed", "completed", "no_show"] as const;

export interface FeedEvent {
  /** The booking's id, the event's UID: the same one its e-mailed invite has. */
  id: string;
  sequence: number;
  status: (typeof STATUSES)[number];
  start: Date;
  end: Date;
  updatedAt: Date;
  service: string | null;
  firstName: string | null;
}

export interface FeedData {
  /** The creator's language. */
  locale: FeedLocale;
  /** Whether the creator lets the feed name the service and the visitor's first name. */
  names: boolean;
  events: readonly FeedEvent[];
}

export type FeedWords = (key: "feedTitle" | "feedEvent") => string;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;
const date = (value: unknown): Date | null => {
  const at = typeof value === "string" ? new Date(value) : null;
  return at === null || Number.isNaN(at.getTime()) ? null : at;
};

function readEvent(value: unknown): FeedEvent | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const status = STATUSES.find((known) => known === value.status);
  const start = date(value.start);
  const end = date(value.end);
  const updatedAt = date(value.updatedAt);
  const { sequence } = value;
  if (
    id === null ||
    !UUID.test(id) ||
    status === undefined ||
    start === null ||
    end === null ||
    end <= start ||
    updatedAt === null
  )
    return null;
  if (typeof sequence !== "number" || !Number.isInteger(sequence) || sequence < 0) return null;
  return {
    id,
    sequence,
    status,
    start,
    end,
    updatedAt,
    service: text(value.service),
    // The database hands out the first word; a word may also end at a no-break space, which an owner pastes unseen.
    firstName: text(value.firstName)?.split(/\s+/u)[0] ?? null,
  };
}

/** `booking_feed()`'s answer, or null for no such feed. A row that is no booking is left out; the rest still shows. */
export function readFeed(value: unknown): FeedData | null {
  if (!isRecord(value) || !Array.isArray(value.events)) return null;
  return {
    locale: LOCALES.find((locale) => locale === value.locale) ?? "de",
    names: value.names === true,
    events: value.events.map(readEvent).filter((event) => event !== null),
  };
}

const MESSAGES = {
  de: () => import("@/messages/de.json"),
  en: () => import("@/messages/en.json"),
  ar: () => import("@/messages/ar.json"),
} as const;

/** The feed's two words in the creator's language (messages `booking.ics`), read without a request. */
export async function feedWords(locale: FeedLocale): Promise<FeedWords> {
  const messages = (await MESSAGES[locale]()).default;
  const t = createTranslator({ locale, messages, namespace: "booking.ics" });
  return (key) => t(key);
}

/** Whether a first name may stand in the feed: a visitor may have typed an address or a phone number as their name. */
const isName = (name: string): boolean => /\p{L}/u.test(name) && !name.includes("@") && !holdsLink(name);

function summaryOf(event: FeedEvent, names: boolean, t: FeedWords): string {
  if (!names || event.service === null) return t("feedEvent");
  return event.firstName !== null && isName(event.firstName)
    ? `${event.service} · ${event.firstName}`
    : event.service;
}

/** The feed as a calendar file. Nothing in it reads the clock, so the same bookings give the same file and ETag. */
export function buildFeed(data: FeedData, t: FeedWords): string {
  return buildCalendar({
    prodId: "-//Linkyo//Bookings Feed//EN",
    method: "PUBLISH",
    calscale: true,
    name: t("feedTitle"),
    refresh: "PT1H",
    events: data.events.map((event) => ({
      uid: event.id,
      stamp: event.updatedAt,
      start: event.start,
      end: event.end,
      sequence: event.sequence,
      status: event.status === "requested" ? "TENTATIVE" : "CONFIRMED",
      summary: summaryOf(event, data.names, t),
    })),
  });
}
