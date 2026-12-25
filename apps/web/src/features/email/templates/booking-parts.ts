import { stripLinks, type StripLanguage } from "@/features/bookings/strip-links";
import { formatterIn, type Day } from "@/lib/time/zoned-core";
import { bookingLocale, zoneLabel } from "@/features/bookings/format";

import { clockTime, type EmailLocale, type EmailT } from "./render";

/**
 * The pieces every booking e-mail shares (ADR 0110 §10, §11, §13): reading the outbox row's snapshot without trusting
 * its shape, the From name, the dates in a zone and the add-to-calendar addresses. Nothing here reads the clock: a row
 * rendered twice gives the same subject and body (the outbox searches TEM by the subject, MAIL-1).
 */

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
export const recordAt = (value: unknown, key: string): Json | null => (isRecord(value) && isRecord(value[key]) ? value[key] : null);
export function textAt(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null;
  const found = value[key];
  return typeof found === "string" && found.trim() !== "" ? found : null;
}
export function numberAt(value: unknown, key: string): number | null {
  if (!isRecord(value)) return null;
  const found = value[key];
  return typeof found === "number" && Number.isFinite(found) ? found : null;
}
export function dateAt(value: unknown, key: string): Date | null {
  const found = textAt(value, key);
  if (found === null) return null;
  const at = new Date(found);
  return Number.isNaN(at.getTime()) ? null : at;
}

export const LOCALES: readonly EmailLocale[] = ["de", "en", "ar"];
export const localeOf = (value: string | null): EmailLocale | null => (LOCALES.find((locale) => locale === value) ?? null);

/** A creator's text (or a visitor's name) as plain text, every address in it replaced (§10). */
export const plain = (text: string, locale: EmailLocale): string => stripLinks(text, locale satisfies StripLanguage).replace(/\s+/g, " ").trim();

// eslint-disable-next-line no-control-regex, no-misleading-character-class -- a From name must not hold a control, invisible or joining mark: each is stripped alone.
const FROM_UNSAFE = /[@<>"'`\\\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u2028\u2029\u200b-\u200f\ufe00-\ufe0f\u202a-\u202e\u2060-\u2069\ufeff]/g;
/** Words that would make a From name look like Linkyo's own staff (§10): de, en and ar, any case. */
const IMPERSONATION = /linkyo|(?<!\p{L})(?:support|admin|administrator|team|sicherheit|security|kundendienst|الدعم|دعم|الإدارة|مسؤول|فريق|الأمان|أمان)(?!\p{L})/iu;
/** The longest name a From name carries before " über Linkyo". */
export const FROM_NAME_MAX = 40;

function cleanName(raw: string): string {
  return raw.replace(FROM_UNSAFE, "").replace(/\s+/g, " ").trim();
}

/**
 * The name the From line and the invite's ORGANIZER carry: the display name with `@ < > " ' \``, CR, LF and other control
 * characters removed, spaces collapsed, at most 40 characters; a name that names Linkyo, support, admin, team or
 * security, or that held an address, falls back to the username (and that, if it fails too, to "Linkyo" alone).
 */
export function senderName(displayName: string | null, username: string | null): string | null {
  const pick = (raw: string | null): string | null => {
    if (raw === null) return null;
    const stripped = stripLinks(raw, "en");
    if (stripped !== raw) return null;
    const clean = cleanName(raw);
    if (clean === "" || IMPERSONATION.test(clean)) return null;
    const graphemes = Array.from(new Intl.Segmenter("und", { granularity: "grapheme" }).segment(clean), (part) => part.segment);
    return graphemes.slice(0, FROM_NAME_MAX).join("").trim();
  };
  return pick(displayName) ?? pick(username);
}

/** The pinned formatter locale of an e-mail (Gregorian, Latin digits, 24 hours). */
export const formatLocale = (locale: EmailLocale): string => bookingLocale(locale);

/** "Mi., 21. Dez." in the zone: the subject's date. */
export function shortDay(at: Date, locale: EmailLocale, zone: string): string {
  return formatterIn(formatLocale(locale), zone, { weekday: "short", day: "numeric", month: "short" }).format(at);
}

/** "Mittwoch, 21. Dezember 2026" in the zone. */
export function longDay(at: Date, locale: EmailLocale, zone: string): string {
  return formatterIn(formatLocale(locale), zone, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(at);
}

/** The same for a calendar day ("2026-12-21"), which no zone may move. */
export const dayWords = (day: Day, locale: EmailLocale): string => longDay(new Date(`${day}T12:00:00Z`), locale, "UTC");

/** "21. Dezember 2026": a calendar day after "bis zum". */
export const dateWords = (day: Day, locale: EmailLocale): string =>
  formatterIn(formatLocale(locale), "UTC", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));

/** "09:30" on a 24-hour clock in every language (the e-mails do not know an English reader's region). */
export const clock = (at: Date, locale: EmailLocale, zone: string): string => clockTime(at, locale, zone);
export const zoneName = (at: Date, locale: EmailLocale, zone: string): string => zoneLabel(formatLocale(locale), zone, at);
/** The same inside parentheses: "Mitteleuropäische Zeit, UTC+1". */
export const zoneInside = (at: Date, locale: EmailLocale, zone: string): string => zoneName(at, locale, zone).replace(/ \(([^()]*)\)$/, `${locale === "ar" ? "،" : ","} $1`);

/** "24 Stunden", "2 Tage", "30 Minuten" (ICU plurals in each language). */
export function span(t: EmailT, minutes: number): string {
  if (minutes % 1440 === 0) return t("email.booking.span.days", { count: minutes / 1440 });
  if (minutes % 60 === 0) return t("email.booking.span.hours", { count: minutes / 60 });
  return t("email.booking.span.minutes", { count: minutes });
}

/** A zone name the runtime knows, else Berlin. */
export function zoneOr(zone: string | null, fallback = "Europe/Berlin"): string {
  if (zone === null) return fallback;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return fallback;
  }
}

const compact = (at: Date) => at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const query = (values: Record<string, string>) =>
  Object.entries(values)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");

/**
 * Add-to-calendar addresses (ADR 0110 §13.2): Google, Outlook.com and Microsoft 365, plain navigations the visitor
 * starts. They carry title, time and place only, never the manage link or the reference (a query string would hand
 * the token to the provider).
 */
export function calendarLinks(event: { title: string; start: Date; end: Date; location: string }): { google: string; outlook: string; office: string } {
  const outlook = query({ path: "/calendar/action/compose", rru: "addevent", subject: event.title, startdt: event.start.toISOString(), enddt: event.end.toISOString(), location: event.location });
  return {
    google: `https://calendar.google.com/calendar/render?${query({ action: "TEMPLATE", text: event.title, dates: `${compact(event.start)}/${compact(event.end)}`, location: event.location })}`,
    outlook: `https://outlook.live.com/calendar/0/action/compose?${outlook}`,
    office: `https://outlook.office.com/calendar/0/action/compose?${outlook}`,
  };
}

/** The hosts the add-to-calendar links go to (the e-mails' link allowlist). */
export const CALENDAR_HOSTS = ["calendar.google.com", "outlook.live.com", "outlook.office.com"] as const;
