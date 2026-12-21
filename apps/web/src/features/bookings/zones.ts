/**
 * Time zone names for bookings (ADR 0110 §6). Stored names are the IANA primary ones: Node's ICU still answers legacy
 * ids for some zones (`Intl` resolves "Europe/Kyiv" to "Europe/Kiev", "Asia/Kolkata" to "Asia/Calcutta"), and a
 * browser may report either, so every name is mapped here before anything is saved; the save functions check
 * `pg_timezone_names` again. Comparisons use offsets, never names (`sameClock`). Pure: the same on the server and in
 * the browser.
 */
import { isTimeZone, offsetMinutes } from "@/lib/time/zoned-core";

/**
 * ICU's canonical id → the IANA primary name, for the ids where they differ (CLDR keeps the older spelling).
 * scripts/check-zone-parity.mjs proves that Postgres knows every primary name here.
 */
export const ZONE_ALIASES: Readonly<Record<string, string>> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/** The longest name the database stores (`booking_settings.time_zone`, `bookings.visitor_time_zone`). */
const MAX_LENGTH = 64;
const SHAPE = /^[A-Za-z0-9_+\-/]+$/;

/**
 * The IANA primary name of a zone this platform knows, or null: for anything a browser or a form may send (the
 * visitor's zone is unchecked input, EG15). Case and surrounding spaces do not matter; offsets ("+01:00") are not zones.
 */
export function canonicalZone(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  if (trimmed === "" || trimmed.length > MAX_LENGTH || !SHAPE.test(trimmed) || !isTimeZone(trimmed)) return null;
  const resolved = new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).resolvedOptions().timeZone;
  return ZONE_ALIASES[resolved] ?? resolved;
}

/** Whether two zones show the same clock at every one of the instants (an unknown zone never does). */
export function sameClock(a: string, b: string, at: readonly Date[]): boolean {
  if (!isTimeZone(a) || !isTimeZone(b)) return false;
  return at.every((instant) => offsetMinutes(a, instant) === offsetMinutes(b, instant));
}
